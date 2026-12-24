import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYBACK_DOCK_MODULES, classifyAdEvidence, classifySourceHealth, SOURCE_HEALTH, networkBucket, routeIdentity, RoutePreferenceStore, routeSafetyPenalty, createRouteRecovery, createRemoteInteractionController } from './playback-policy.js';
function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), data };
}
test('ad guard skips only a confirmed independent ad segment', () => {
  assert.equal(classifyAdEvidence({ confirmedAd: true, independentSegment: true, confidence: 0.99 }).action, 'skip-independent-ad');
  assert.equal(classifyAdEvidence({ suspectedAd: true, confidence: 0.8 }).action, 'keep-and-downrank');
  assert.equal(classifyAdEvidence({ confirmedAd: true, independentSegment: false, confidence: 1 }).action, 'keep-and-downrank');
  assert.equal(classifyAdEvidence({}).action, 'keep');
});
test('source health distinguishes config reachability from sample playback', () => {
  assert.equal(classifySourceHealth({ status: 'online', candidateSites: 0 }), SOURCE_HEALTH.CONFIG_REACHABLE);
  assert.equal(classifySourceHealth({ status: 'online', samplePlaybackStatus: 'sample-verified' }), SOURCE_HEALTH.CONFIG_REACHABLE);
  assert.equal(classifySourceHealth({ status: 'online', candidateSites: 2, samplePlaybackStatus: 'not-tested' }), SOURCE_HEALTH.CANDIDATE);
  assert.equal(classifySourceHealth({ status: 'online', mediaSampleStatus: 'byte-range-readable' }), SOURCE_HEALTH.MEDIA_SAMPLE_READABLE);
  assert.equal(classifySourceHealth({ status: 'online', samplePlaybackStatus: 'first-frame-verified', firstFrameStatus: 'verified' }), SOURCE_HEALTH.VERIFIED_FIRST_FRAME);
  assert.equal(classifySourceHealth({ status: 'requires_spider_jar' }), SOURCE_HEALTH.REQUIRES_PLUGIN);
  assert.equal(classifySourceHealth({ status: 'offline' }), SOURCE_HEALTH.UNREACHABLE);
  assert.equal(classifySourceHealth({ risk: { suspectedAd: true } }), SOURCE_HEALTH.SUSPECTED_AD);
  assert.equal(classifySourceHealth({ risk: { confirmedGambling: true } }), SOURCE_HEALTH.CONFIRMED_GAMBLING);
  assert.equal(classifySourceHealth({ risk: { hardcodedWatermark: true } }), SOURCE_HEALTH.HARDCODED_WATERMARK);
  assert.equal(classifySourceHealth({ risk: { playbackAnomaly: true } }), SOURCE_HEALTH.PLAYBACK_ANOMALY);
});
test('route safety penalty down-ranks suspected and confirmed dirty sources without skipping content', () => {
  assert.equal(routeSafetyPenalty({}), 0);
  assert.equal(routeSafetyPenalty({suspectedAd:true}), 1);
  assert.equal(routeSafetyPenalty({reportedWatermark:true}), 1);
  assert.equal(routeSafetyPenalty({reportedInappropriatePromotion:true}), 1);
  assert.equal(routeSafetyPenalty({confirmedGambling:true}), 3);
  assert.equal(routeSafetyPenalty({hardcodedWatermark:true}), 3);
  assert.equal(routeSafetyPenalty({playbackAnomaly:true}), 3);
});

test('unknown network uses a generic local bucket without IP geolocation', () => {
  assert.equal(networkBucket({}), 'general/unknown');
  assert.equal(networkBucket({ transport: 'other' }), 'general/unknown');
  assert.equal(networkBucket({ transport: 'wifi' }), 'wifi');
  assert.equal(networkBucket({ transport: 'cellular' }), 'general/unknown');
  assert.equal(networkBucket({ transport: 'cellular', operatorLabel: 'Example Carrier' }), 'operator:example-carrier');
});
test('route memory is local, bucketed, precise by channel plus route, and reversible', () => {
  const storage = memoryStorage(), store = new RoutePreferenceStore({ storage, bucket: 'wifi', preferenceTtlMs: 0 });
  store.rememberSuccess('cctv-1', 'route-a', { bucket: 'wifi', manual: false, at: 10 });
  assert.equal(store.preferredRoute('cctv-1', { bucket: 'wifi' }), 'route-a');
  assert.equal(store.preferredRoute('cctv-1', { bucket: 'cellular' }), null);
  store.blockRoute('cctv-1', 'route-a', '确认播放异常', { at: 11 });
  assert.equal(store.isBlocked('cctv-1', 'route-a'), true);
  assert.equal(store.preferredRoute('cctv-1', { bucket: 'wifi' }), null);
  assert.equal(store.isBlocked('cctv-2', 'route-a'), false);
  assert.equal(store.unblockRoute('cctv-1', 'route-a'), true);
  assert.equal(store.isBlocked('cctv-1', 'route-a'), false);
  const restored = new RoutePreferenceStore({ storage, bucket: 'wifi', preferenceTtlMs: 0 });
  assert.equal(restored.preferredRoute('cctv-1', { bucket: 'wifi' }), 'route-a');
});
test('automatic route preference expires to retry primary, but manual preference stays pinned', () => {
  const store = new RoutePreferenceStore({ storage: memoryStorage(), bucket: 'wifi', preferenceTtlMs: 100 });
  const old = Date.now() - 1_000;
  store.rememberSuccess('channel', 'backup', { at: old });
  assert.equal(store.preferredRoute('channel'), null);
  store.rememberSuccess('channel', 'manual-route', { manual: true, at: old });
  assert.equal(store.preferredRoute('channel'), 'manual-route');
});
test('manual selection wins over remembered preference and blocked routes never return', () => {
  const store = new RoutePreferenceStore({ storage: memoryStorage(), bucket: 'wifi' });
  store.rememberSuccess('channel', 'preferred', { manual: true });
  store.rememberSuccess('channel', 'preferred', { manual: false });
  assert.equal(store.isManuallyPinned('channel'), true);
  assert.deepEqual(store.orderRoutes('channel', ['other', 'preferred'], { manualRouteId: 'other' }), ['other', 'preferred']);
  store.blockRoute('channel', 'other', 'manual test');
  assert.deepEqual(store.orderRoutes('channel', ['other', 'preferred'], { manualRouteId: 'other' }), ['preferred']);
});
test('route recovery ignores buffering and stale callbacks, preserves position, then probes primary after cooldown', () => {
  const recovery = createRouteRecovery({ primaryRouteId: 'main', cooldownMs: 100 });
  const sessionId = recovery.begin('main'); recovery.activate('backup');
  assert.equal(recovery.reportFailure({ sessionId, routeId: 'backup', kind: 'buffering' }).advance, false);
  assert.equal(recovery.reportFailure({ sessionId: sessionId - 1, routeId: 'backup', kind: 'http-error' }).advance, false);
  assert.deepEqual(recovery.reportFailure({ sessionId, routeId: 'backup', kind: 'first-frame-timeout' }), { advance: true, preservePosition: true, failedRouteId: 'backup' });
  recovery.reportStable({ at: 1_000 });
  assert.equal(recovery.canProbePrimary({ at: 1_099 }), false);
  assert.equal(recovery.canProbePrimary({ at: 1_100 }), true);
  const next = recovery.begin('main'); recovery.selectManually('user-choice');
  assert.equal(recovery.reportFailure({ sessionId: next, routeId: 'user-choice', kind: 'http-error' }).reason, 'manual-route-has-priority');
});
test('four playback Dock modules stay in the agreed stable order', () => {
  assert.deepEqual(PLAYBACK_DOCK_MODULES.map(x => x.id), ['live', 'sports', 'vod', 'cloud']);
});
test('remote burst pauses and coalesces reconnect, restores original focus, and fades on idle', () => {
  let now = 0, nextId = 0;
  const timers = new Map(), actions = [], fades = [], reveals = [], restored = [];
  const schedule = (fn, delay) => { const id = ++nextId; timers.set(id, { fn, at: now + delay }); return id; };
  const cancel = id => timers.delete(id);
  const advance = ms => {
    now += ms;
    let due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at);
    while (due.length) { const [id, timer] = due[0]; timers.delete(id); timer.fn(); due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at); }
  };
  const remote = createRemoteInteractionController({ schedule, cancel, onAction: v => actions.push(v), onFade: () => fades.push(now), onReveal: () => reveals.push(now), onRestoreFocus: id => restored.push(id), repeatWindowMs: 180, reconnectPauseMs: 120, idleFadeMs: 250 });
  remote.rememberFocus('channel-card-7');
  assert.equal(remote.restoreFocus(), 'channel-card-7');
  assert.deepEqual(restored, ['channel-card-7']);
  assert.equal(remote.keyAction('channel-2', 0), 'immediate');
  assert.equal(remote.keyAction('channel-3', 40), 'coalesced');
  assert.equal(remote.keyAction('channel-4', 80), 'coalesced');
  assert.deepEqual(actions, ['channel-2']);
  advance(119); assert.deepEqual(actions, ['channel-2']);
  advance(1); assert.deepEqual(actions, ['channel-2', 'channel-4']);
  advance(250); assert.deepEqual(fades, [370]);
  assert.ok(reveals.length >= 3); remote.destroy();
});
test('route identity requires both stable identifiers', () => {
  assert.throws(() => routeIdentity('channel', ''), /都必须提供/);
  assert.equal(routeIdentity('channel', 'route'), JSON.stringify(['channel', 'route']));
});
