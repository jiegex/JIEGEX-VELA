# JIEGEX-VELA Development Plan

## Delivery baseline

The repository currently contains:
- Android Kotlin native View application, Media3 primary playback, libmpv fallback path, SourceManager, WebDAV, QR source transfer and playback diagnostics.
- Electron desktop host with Vite renderer and browser playback layer.
- Vite static preview build for Cloudflare Workers.
- TypeScript shared contracts, playback session primitive and source-engine abstractions.

The repository does not currently prove a Jetpack Compose UI, a Windows native mpv integration, or official YouTube OAuth playback. Do not mark these as complete until code and tests exist.

## Phase A — architecture and compliance alignment

- [x] Align architecture documentation with Kotlin native View + Media3/libmpv, Electron + Vite, and TypeScript shared contracts.
- [x] Freeze six formal specifications 01–06.
- [ ] Remove or replace GPL-incompatible YouTube extraction dependency for closed-source distribution, or obtain an explicit product/legal decision to distribute the combined work under applicable GPL obligations.
- [ ] Verify every mpv native library license, build option, source offer and checksum.
- [ ] Replace unofficial YouTube extraction with Google OAuth 2.0, YouTube Data API and official embedded playback path.
- [ ] Narrow Android cleartext traffic policy and add dependency/SBOM/license scanning.

## Phase B — Android playback correctness

- [x] Preserve minSdk 21 and arm64-v8a + armeabi-v7a packaging constraints.
- [x] Add Media3 rendered-first-frame guard and route recovery logic.
- [x] Add runtime memory/performance tiers and dynamic buffer starting targets.
- [ ] Verify Media3 and libmpv transitions on real API 21 hardware and current Android TV hardware.
- [ ] Stress test repeated play/stop/route switch, Surface recreation, app backgrounding and low-memory conditions.
- [ ] Add tests for stale callback rejection, idempotent release and native observer lifecycle.
- [ ] Validate actual 32-bit ARM devices; APK payload presence alone is not a device compatibility claim.

## Phase C — source management and private media

- [x] Android SourceManager stores source definitions and preserves custom source configuration during default-source installation.
- [x] Built-in live, sports and VOD manifest endpoints are defined.
- [x] WebDAV credentials use Android Keystore-backed encryption.
- [ ] Add migration/recovery tests for credential key loss, app backup/restore and malformed source data.
- [ ] Verify QR pairing expiry, one-time confirmation, LAN exposure and request abuse limits on-device.
- [ ] Validate M3U, CMS JSON, VOD manifest, WebDAV and OpenList with authorized test sources.

## Phase D — Windows and preview

- [x] Electron host and Vite renderer build.
- [x] Renderer isolation settings are enabled.
- [x] Windows x64 portable package workflow exists.
- [ ] Implement and test Windows native mpv adapter if native playback is a release requirement.
- [ ] Validate Windows video surface, audio, seek, subtitle, headers, route fallback and release.
- [ ] Validate Cloudflare preview build and browser-only playback limitations.

## Phase E — home experience

- [ ] Implement final 75/15/10 immersive home composition across native Android and Electron/web.
- [ ] Implement six Dock items in fixed order: 电视直播、影视点播、体育赛事、YouTube、家庭云盘、KTV.
- [ ] Implement 15px pointer dead zone and 3.5s / 1.2s / 2.5s visibility timing with cancellable timers.
- [ ] Verify remote focus stability, last-row layout and one-primary-action Hero.
- [ ] Complete actual YouTube official OAuth and embedded player integration before marking YouTube done.

## Phase F — release gate

- [ ] Latest PR HEAD has all required GitHub Actions and Cloudflare preview checks green.
- [ ] No P0/P1 code, security, compatibility, supply-chain or license blocker.
- [ ] API 21 and both ARM ABI builds verified; real devices tested.
- [ ] Windows portable build and desktop playback limitations accurately recorded.
- [ ] Preview web acceptance completed.
- [ ] Docs 01–06 and architecture/plan remain aligned with shipped code.
- [ ] Product owner approval before merge.

## Merge rule

Do not merge solely because CI is green. PR #3 remains blocked until the GPL/YouTube boundary, native dependency integrity, branch divergence and real-device acceptance are resolved. No claim of complete Windows native playback or official YouTube OAuth is permitted before implementation evidence exists.
