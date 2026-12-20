import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const matrix = JSON.parse(readFileSync(new URL('./matrix.json', import.meta.url), 'utf8'));
assert.equal(matrix.schemaVersion, 1);
assert.ok(Array.isArray(matrix.profiles) && matrix.profiles.length >= 10);
const ids = matrix.profiles.map((p) => p.id);
assert.equal(new Set(ids).size, ids.length, 'profile ids must be unique');
for (const profile of matrix.profiles) {
  assert.ok(profile.id && profile.kind && profile.priority, 'profile metadata is required');
  if (profile.kind === 'browser') {
    assert.ok(profile.viewport?.width > 0 && profile.viewport?.height > 0, profile.id);
  }
  if (profile.kind === 'ios-toolchain') {\n    assert.equal(profile.runner, 'macos-14', profile.id);\n    assert.equal(profile.requiresXcodeProject, true, profile.id);\n    assert.ok(profile.targets?.includes('iPhone Simulator') && profile.targets?.includes('iPad Simulator'), profile.id);\n  }\n  if (profile.kind === 'android-emulator') {\n    assert.ok(profile.api >= 21 && profile.ramMb > 0 && profile.cores > 0, profile.id);\n    assert.equal(profile.orientation, 'landscape', profile.id);\n    assert.equal(profile.input, 'dpad-keyevents', profile.id);\n  }\n  if (profile.kind === 'android-contract') {
    assert.ok(profile.api >= 21, profile.id + ' must respect minSdk 21');
    assert.ok(['armeabi-v7a', 'arm64-v8a'].includes(profile.abi), profile.id);
  }
}
for (const required of ['android-legacy-22','android-tv-api25','android-modern-arm64','windows-portable','network-degraded','media-edge-cases','android-tv-lowmem-avd','ios-simulator-readiness']) {
  assert.ok(ids.includes(required), 'missing required profile: ' + required);
}
console.log('VELA virtual test matrix valid:', profilesSummary());
function profilesSummary() { return matrix.profiles.map((p) => p.id).join(', '); }
