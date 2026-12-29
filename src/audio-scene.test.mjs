import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_MODES,
  CONTENT_SCENES,
  detectContentScene,
  resolveAudioProfile
} from './audio-scene.js';

test('scene detection prefers explicit metadata and recognizes common VELA content', () => {
  assert.equal(detectContentScene({ category: 'movie', title: 'NBA Finals' }), CONTENT_SCENES.MOVIE);
  assert.equal(detectContentScene({ title: 'NBA 总决赛直播' }), CONTENT_SCENES.SPORTS);
  assert.equal(detectContentScene({ title: '央视新闻直播' }), CONTENT_SCENES.NEWS);
  assert.equal(detectContentScene({ title: '热门微短剧' }), CONTENT_SCENES.SHORT_DRAMA);
  assert.equal(detectContentScene({ title: '家庭 KTV 点歌' }), CONTENT_SCENES.KTV);
  assert.equal(detectContentScene({ title: '未知节目' }), CONTENT_SCENES.UNKNOWN);
});

test('automatic scene recommendations use original audio for ordinary live and news', () => {
  for (const scene of [CONTENT_SCENES.LIVE, CONTENT_SCENES.NEWS]) {
    const result = resolveAudioProfile({ scene, autoScene: true, capabilities: { processing: true } });
    assert.equal(result.recommendedMode, AUDIO_MODES.ORIGINAL);
    assert.equal(result.effectiveMode, AUDIO_MODES.ORIGINAL);
    assert.equal(result.processingEnabled, false);
  }
});

test('sports, movies and drama receive distinct recommendations when supported', () => {
  const capabilities = { processing: true };
  assert.equal(resolveAudioProfile({ scene: CONTENT_SCENES.SPORTS, capabilities }).effectiveMode, AUDIO_MODES.LIVE);
  assert.equal(resolveAudioProfile({ scene: CONTENT_SCENES.MOVIE, capabilities }).effectiveMode, AUDIO_MODES.CINEMA);
  assert.equal(resolveAudioProfile({ scene: CONTENT_SCENES.DRAMA, capabilities }).effectiveMode, AUDIO_MODES.CLEAR_VOICE);
});

test('unsupported processing safely falls back to original audio', () => {
  const result = resolveAudioProfile({ scene: CONTENT_SCENES.MOVIE, capabilities: { processing: false } });
  assert.equal(result.effectiveMode, AUDIO_MODES.ORIGINAL);
  assert.equal(result.processingEnabled, false);
  assert.equal(result.reason, 'processing-unavailable');
});

test('passthrough protects the original audio bitstream even when processing exists', () => {
  const result = resolveAudioProfile({
    scene: CONTENT_SCENES.MOVIE,
    capabilities: { processing: true, passthrough: true }
  });
  assert.equal(result.effectiveMode, AUDIO_MODES.ORIGINAL);
  assert.equal(result.reason, 'passthrough-protected');
});

test('KTV never pretends to provide vocal/accompaniment separation without separate stems', () => {
  const unavailable = resolveAudioProfile({
    scene: CONTENT_SCENES.KTV,
    capabilities: { processing: true, separateVocalAccompaniment: false }
  });
  assert.equal(unavailable.effectiveMode, AUDIO_MODES.ORIGINAL);
  assert.equal(unavailable.reason, 'ktv-stems-unavailable');

  const available = resolveAudioProfile({
    scene: CONTENT_SCENES.KTV,
    capabilities: { processing: true, separateVocalAccompaniment: true }
  });
  assert.equal(available.effectiveMode, AUDIO_MODES.KTV);
});

test('manual mode is honored only when the engine supports it', () => {
  const manual = resolveAudioProfile({
    scene: CONTENT_SCENES.NEWS,
    requestedMode: AUDIO_MODES.CINEMA,
    autoScene: false,
    capabilities: { processing: true }
  });
  assert.equal(manual.effectiveMode, AUDIO_MODES.CINEMA);
});
