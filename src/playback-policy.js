/**
 * Stage 3 playback policy primitives.
 * No IP geolocation, remote telemetry, remote code execution, or implicit ad skipping.
 */
export const PLAYBACK_DOCK_MODULES = Object.freeze([
  Object.freeze({ id: 'live', label: '电视直播' }),
  Object.freeze({ id: 'sports', label: '体育赛事' }),
  Object.freeze({ id: 'vod', label: '影视点播' }),
  Object.freeze({ id: 'cloud', label: '家庭云港' }),
]);
const cleanId = value => String(value ?? '').normalize('NFKC').trim().slice(0, 240);
const validId = value => cleanId(value).length > 0;
export function routeIdentity(channelId, routeId) {
  const channel = cleanId(channelId), route = cleanId(routeId);
  if (!channel || !route) throw new TypeError('频道标识和线路标识都必须提供');
  return JSON.stringify([channel, route]);
}
export function classifyAdEvidence(evidence = {}) {
  const independent = evidence.independentSegment === true;
  const confirmed = evidence.confirmedAd === true;
  const confidence = Number.isFinite(evidence.confidence) ? evidence.confidence : 0;
  if (independent && confirmed && confidence >= 0.98) return Object.freeze({ action: 'skip-independent-ad', rankPenalty: 0, reason: 'confirmed-independent-ad-segment' });
  if (evidence.suspectedAd === true || confidence > 0) return Object.freeze({ action: 'keep-and-downrank', rankPenalty: 1, reason: 'ad-evidence-not-conclusive' });
  return Object.freeze({ action: 'keep', rankPenalty: 0, reason: 'no-ad-evidence' });
}
export const SOURCE_HEALTH = Object.freeze({
  VERIFIED_FIRST_FRAME: 'first-frame-verified', MEDIA_SAMPLE_READABLE: 'media-byte-sample-readable', CANDIDATE: 'candidate-unverified',
  CONFIG_REACHABLE: 'config-reachable-no-playback-sample', UNREACHABLE: 'interface-unreachable',
  REQUIRES_PLUGIN: 'requires-local-plugin-not-enabled', SUSPECTED_AD: 'suspected-ad-downranked',
  CONFIRMED_GAMBLING: 'confirmed-gambling-promotion', HARDCODED_WATERMARK: 'hardcoded-watermark',
  PLAYBACK_ANOMALY: 'playback-anomaly',
});
export function classifySourceHealth(record = {}) {
  const risk = record.risk || {};
  if (risk.confirmedGambling === true) return SOURCE_HEALTH.CONFIRMED_GAMBLING;
  if (risk.hardcodedWatermark === true) return SOURCE_HEALTH.HARDCODED_WATERMARK;
  if (risk.playbackAnomaly === true) return SOURCE_HEALTH.PLAYBACK_ANOMALY;
  if (risk.suspectedAd === true) return SOURCE_HEALTH.SUSPECTED_AD;
  if (record.requires_spider_jar === true || record.status === 'requires_spider_jar') return SOURCE_HEALTH.REQUIRES_PLUGIN;
  if (record.samplePlaybackStatus === 'first-frame-verified' && record.firstFrameStatus === 'verified') return SOURCE_HEALTH.VERIFIED_FIRST_FRAME;
  if (record.mediaSampleStatus === 'byte-range-readable') return SOURCE_HEALTH.MEDIA_SAMPLE_READABLE;
  if (record.status === 'online' && Number(record.candidateSites || 0) === 0) return SOURCE_HEALTH.CONFIG_REACHABLE;
  if (record.status === 'unavailable' || record.status === 'offline' || (record.httpStatus !== undefined && record.httpStatus !== null && Number(record.httpStatus) === 0)) return SOURCE_HEALTH.UNREACHABLE;
  return SOURCE_HEALTH.CANDIDATE;
}
/** Lower scores are preferred; only verified severe flags are strongly down-ranked. */
export function routeSafetyPenalty(record = {}) {
  const status = classifySourceHealth({ risk: record });
  if ([SOURCE_HEALTH.CONFIRMED_GAMBLING, SOURCE_HEALTH.HARDCODED_WATERMARK, SOURCE_HEALTH.PLAYBACK_ANOMALY].includes(status)) return 3;
  if (status === SOURCE_HEALTH.SUSPECTED_AD || record.userReportedIssue || record.reportedInappropriatePromotion || record.reportedWatermark || record.reportedPlaybackAnomaly) return 1;
  return 0;
}
/** Uses only locally available transport/operator labels. Never resolves an IP. */
export function networkBucket({ transport, operatorLabel } = {}) {
  const operator = cleanId(operatorLabel).toLocaleLowerCase('en-US');
  if (operator) return 'operator:' + operator.replace(/[^a-z0-9._-]+/g, '-').slice(0, 80);
  const kind = cleanId(transport).toLocaleLowerCase('en-US');
  if (['wifi', 'ethernet'].includes(kind)) return kind;
  return 'general/unknown';
}
function readStore(storage, key) {
  try {
    const raw = storage?.getItem?.(key), value = raw ? JSON.parse(raw) : {};
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
/** Local-only route memory and reversible precise blocklist. Storage is injected; no sync exists. */
export class RoutePreferenceStore {
  constructor({ storage = null, key = 'vela.route-policy.v1', bucket = 'general/unknown', preferenceTtlMs = 300_000 } = {}) {
    this.storage = storage; this.key = key; this.bucket = cleanId(bucket) || 'general/unknown'; this.preferenceTtlMs = Math.max(0, Number(preferenceTtlMs) || 0);
    this.state = readStore(storage, key); this.state.preferences ||= {}; this.state.blocked ||= {};
  }
  persist() {
    if (!this.storage?.setItem) return false;
    try { this.storage.setItem(this.key, JSON.stringify(this.state)); return true; } catch { return false; }
  }
  rememberSuccess(channelId, routeId, { manual = false, bucket = this.bucket, at = Date.now() } = {}) {
    const id = routeIdentity(channelId, routeId);
    if (this.state.blocked[id]) return false;
    const key = JSON.stringify([cleanId(channelId), cleanId(bucket) || 'general/unknown']);
    const pinned = manual === true || (this.state.preferences[key]?.routeId === cleanId(routeId) && this.state.preferences[key]?.manual === true);
    this.state.preferences[key] = { routeId: cleanId(routeId), manual: pinned, at: Math.max(0, Number(at) || 0) };
    this.persist(); return true;
  }
  preferredRoute(channelId, { bucket = this.bucket } = {}) {
    const key = JSON.stringify([cleanId(channelId), cleanId(bucket) || 'general/unknown']);
    const item = this.state.preferences[key];
    if (!item || !validId(item.routeId)) return null;
    if (item.manual !== true && this.preferenceTtlMs > 0 && Date.now() - Number(item.at || 0) > this.preferenceTtlMs) return null;
    return this.state.blocked[routeIdentity(channelId, item.routeId)] ? null : item.routeId;
  }
  isManuallyPinned(channelId, { bucket = this.bucket } = {}) {
    const key = JSON.stringify([cleanId(channelId), cleanId(bucket) || 'general/unknown']);
    return this.state.preferences[key]?.manual === true;
  }
  blockRoute(channelId, routeId, reason, { at = Date.now() } = {}) {
    const id = routeIdentity(channelId, routeId), safeReason = cleanId(reason);
    if (!safeReason) throw new TypeError('拉黑原因不能为空');
    this.state.blocked[id] = { channelId: cleanId(channelId), routeId: cleanId(routeId), reason: safeReason, at: Math.max(0, Number(at) || 0) };
    this.persist(); return true;
  }
  unblockRoute(channelId, routeId) {
    const id = routeIdentity(channelId, routeId);
    if (!this.state.blocked[id]) return false;
    delete this.state.blocked[id]; this.persist(); return true;
  }
  isBlocked(channelId, routeId) { return Boolean(this.state.blocked[routeIdentity(channelId, routeId)]); }
  blockedRoutes() { return Object.values(this.state.blocked).map(item => ({ ...item })); }
  orderRoutes(channelId, routeIds, { bucket = this.bucket, manualRouteId = null } = {}) {
    const available = [...new Set((routeIds || []).map(cleanId).filter(Boolean))].filter(id => !this.isBlocked(channelId, id));
    if (manualRouteId && available.includes(cleanId(manualRouteId))) return [cleanId(manualRouteId), ...available.filter(id => id !== cleanId(manualRouteId))];
    const preferred = this.preferredRoute(channelId, { bucket });
    return preferred && available.includes(preferred) ? [preferred, ...available.filter(id => id !== preferred)] : available;
  }
}
/** Recovery advances only for hard route failures; buffering and suspicion are not failures. */
export function createRouteRecovery({ primaryRouteId, cooldownMs = 90_000 } = {}) {
  let session = 0, lastFailureSession = -1, lastStableAt = 0, manualLock = false, activeRouteId = primaryRouteId || null;
  return Object.freeze({
    begin(nextActiveRouteId = primaryRouteId) { session += 1; lastFailureSession = -1; activeRouteId = nextActiveRouteId || null; manualLock = false; return session; },
    selectManually(routeId) { activeRouteId = cleanId(routeId); manualLock = true; return activeRouteId; },
    reportFailure({ sessionId, routeId, kind } = {}) {
      if (sessionId !== session || !validId(routeId) || routeId !== activeRouteId) return { advance: false, reason: 'stale-session-or-route' };
      if (manualLock) return { advance: false, reason: 'manual-route-has-priority' };
      if (!['http-error', 'decoder-error', 'first-frame-timeout', 'confirmed-unplayable'].includes(kind)) return { advance: false, reason: 'non-terminal-signal' };
      if (lastFailureSession === session) return { advance: false, reason: 'failure-already-handled' };
      lastFailureSession = session; return { advance: true, preservePosition: true, failedRouteId: routeId };
    },
    activate(routeId) { activeRouteId = cleanId(routeId); return activeRouteId; },
    reportStable({ at = Date.now() } = {}) { lastStableAt = Math.max(0, Number(at) || 0); return lastStableAt; },
    canProbePrimary({ at = Date.now() } = {}) { return !manualLock && activeRouteId !== primaryRouteId && lastStableAt > 0 && at - lastStableAt >= cooldownMs; },
    get state() { return { session, activeRouteId, manualLock, lastStableAt }; }
  });
}
/** Remote bursts coalesce into one delayed reconnect instead of thrashing the player. */
export function createRemoteInteractionController({
  schedule = (fn, delay) => setTimeout(fn, delay), cancel = handle => clearTimeout(handle),
  onAction = () => {}, onFade = () => {}, onReveal = () => {}, onRestoreFocus = () => {},
  repeatWindowMs = 180, reconnectPauseMs = 120, idleFadeMs = 2_500,
} = {}) {
  let repeatHandle = null, idleHandle = null, lastActionAt = -Infinity, queuedAction = null, focusedId = null;
  const resetIdle = () => {
    if (idleHandle !== null) cancel(idleHandle);
    idleHandle = schedule(() => { idleHandle = null; onFade(); }, idleFadeMs);
  };
  return Object.freeze({
    rememberFocus(stableId) { focusedId = cleanId(stableId); },
    restoreFocus() { if (focusedId) onRestoreFocus(focusedId); return focusedId; },
    interact() { onReveal(); resetIdle(); },
    keyAction(action, now = Date.now()) {
      this.interact();
      const burst = now - lastActionAt <= repeatWindowMs; lastActionAt = now;
      if (!burst) { onAction(action); return 'immediate'; }
      queuedAction = action;
      if (repeatHandle !== null) cancel(repeatHandle);
      repeatHandle = schedule(() => { repeatHandle = null; const next = queuedAction; queuedAction = null; if (next !== null) onAction(next); }, reconnectPauseMs);
      return 'coalesced';
    },
    destroy() {
      if (repeatHandle !== null) cancel(repeatHandle);
      if (idleHandle !== null) cancel(idleHandle);
      repeatHandle = null; idleHandle = null; queuedAction = null;
    }
  });
}
