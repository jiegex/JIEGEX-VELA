/**
 * VELA scene-audio policy shared by platform adapters.
 *
 * This module deliberately does not process media itself. Native/browser adapters
 * must apply a profile only when the active engine reports the required capability.
 * Original audio remains the mandatory fallback.
 */

export const AUDIO_MODES = Object.freeze({
  ORIGINAL: 'original',
  CINEMA: 'cinema',
  LIVE: 'live',
  CLEAR_VOICE: 'clear-voice',
  KTV: 'ktv'
});

export const CONTENT_SCENES = Object.freeze({
  LIVE: 'live',
  NEWS: 'news',
  SPORTS: 'sports',
  MOVIE: 'movie',
  DRAMA: 'drama',
  SHORT_DRAMA: 'short-drama',
  KTV: 'ktv',
  UNKNOWN: 'unknown'
});

const MODE_BY_SCENE = Object.freeze({
  [CONTENT_SCENES.LIVE]: AUDIO_MODES.ORIGINAL,
  [CONTENT_SCENES.NEWS]: AUDIO_MODES.ORIGINAL,
  [CONTENT_SCENES.SPORTS]: AUDIO_MODES.LIVE,
  [CONTENT_SCENES.MOVIE]: AUDIO_MODES.CINEMA,
  [CONTENT_SCENES.DRAMA]: AUDIO_MODES.CLEAR_VOICE,
  [CONTENT_SCENES.SHORT_DRAMA]: AUDIO_MODES.CLEAR_VOICE,
  [CONTENT_SCENES.KTV]: AUDIO_MODES.KTV,
  [CONTENT_SCENES.UNKNOWN]: AUDIO_MODES.ORIGINAL
});

const VALID_MODES = new Set(Object.values(AUDIO_MODES));
const VALID_SCENES = new Set(Object.values(CONTENT_SCENES));

/** Metadata wins; title heuristics are intentionally conservative. */
export function detectContentScene({ category = '', title = '' } = {}) {
  const explicit = String(category).trim().toLowerCase();
  if (VALID_SCENES.has(explicit)) return explicit;

  const text = String(title).toLowerCase();
  if (/\b(ktv|karaoke)\b|卡拉ok|点歌/.test(text)) return CONTENT_SCENES.KTV;
  if (/\b(nba|cba|football|soccer|tennis|sports?)\b|体育|赛事|球赛|网球/.test(text)) return CONTENT_SCENES.SPORTS;
  if (/新闻|news|财经|时政/.test(text)) return CONTENT_SCENES.NEWS;
  if (/短剧|微短剧/.test(text)) return CONTENT_SCENES.SHORT_DRAMA;
  if (/电影|movie|film/.test(text)) return CONTENT_SCENES.MOVIE;
  if (/电视剧|剧集|连续剧|drama|series/.test(text)) return CONTENT_SCENES.DRAMA;
  if (/直播|live/.test(text)) return CONTENT_SCENES.LIVE;
  return CONTENT_SCENES.UNKNOWN;
}

/**
 * Resolve a requested/recommended mode against real engine capabilities.
 * A passthrough route always wins over DSP requests to protect the source bitstream.
 */
export function resolveAudioProfile({
  scene = CONTENT_SCENES.UNKNOWN,
  requestedMode = null,
  autoScene = true,
  capabilities = {}
} = {}) {
  const safeScene = VALID_SCENES.has(scene) ? scene : CONTENT_SCENES.UNKNOWN;
  const recommendedMode = MODE_BY_SCENE[safeScene];
  const requested = VALID_MODES.has(requestedMode)
    ? requestedMode
    : (autoScene ? recommendedMode : AUDIO_MODES.ORIGINAL);

  if (requested === AUDIO_MODES.ORIGINAL) {
    return Object.freeze({
      scene: safeScene,
      recommendedMode,
      requestedMode: requested,
      effectiveMode: AUDIO_MODES.ORIGINAL,
      processingEnabled: false,
      reason: 'original-audio'
    });
  }

  if (capabilities.passthrough === true) {
    return Object.freeze({
      scene: safeScene,
      recommendedMode,
      requestedMode: requested,
      effectiveMode: AUDIO_MODES.ORIGINAL,
      processingEnabled: false,
      reason: 'passthrough-protected'
    });
  }

  if (requested === AUDIO_MODES.KTV &&
      capabilities.separateVocalAccompaniment !== true) {
    return Object.freeze({
      scene: safeScene,
      recommendedMode,
      requestedMode: requested,
      effectiveMode: AUDIO_MODES.ORIGINAL,
      processingEnabled: false,
      reason: 'ktv-stems-unavailable'
    });
  }

  if (capabilities.processing !== true) {
    return Object.freeze({
      scene: safeScene,
      recommendedMode,
      requestedMode: requested,
      effectiveMode: AUDIO_MODES.ORIGINAL,
      processingEnabled: false,
      reason: 'processing-unavailable'
    });
  }

  return Object.freeze({
    scene: safeScene,
    recommendedMode,
    requestedMode: requested,
    effectiveMode: requested,
    processingEnabled: true,
    reason: 'supported'
  });
}
