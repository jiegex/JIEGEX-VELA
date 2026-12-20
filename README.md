# JIEGEX · VELA

A TV-first personal entertainment product with native Android TV and Windows clients, a supported browser client, and an iOS (iPhone/iPad) client on the planned platform roadmap.

## Platform scope

VELA has four active product and quality-assurance targets:

- **Android TV** — primary television experience; native Android player and remote-control UX.
- **Windows** — installable/portable desktop client.
- **iOS (iPhone and iPad)** — native client target; implementation and signing/build foundation are not yet complete.
- **Web** — supported browser experience and the shared internal pre-release QA surface.

Web is not a disposable test page and does not replace native clients. It provides browser access to supported VELA features and lets the team validate responsive layouts, shared API/data contracts, content states, and navigation before device acceptance. Browser capabilities must be distinguished from native-only capabilities such as platform-specific playback integrations.

## Current foundation

- Live M3U playback with duplicate-channel merging and HTTPS-first route ordering.
- Unified football/basketball group, persistent browser favorites and high-contrast keyboard focus.
- Browser HLS.js playback with device-aware low-latency buffering based on browser memory and CPU hints.
- Android TV native player under `android/`: Media3 hardware decoding, SurfaceView default rendering, TextureView option and libmpv software fallback.
- CMS VOD poster wall using poster/rating metadata when supplied by the configured CMS source.
- Native YouTube search/browse page using NewPipe Extractor.
- Generic WebDAV/OpenList mounts with Android Keystore-encrypted credentials, directory browsing, authenticated playback and offline download queue.
- Daily generated VOD source metadata catalogue under `sources/vod.json`, copied to `public/sources/vod.json` for static hosting.

## Live playlist

The Web client reads:

```
https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u
```

The playlist remains maintained independently in `jiegex/jieiptv`. A listed channel is not a guarantee that its stream is currently online or playable from every ISP/region.

## Android compatibility

- `minSdk 21` (Android 5.0+).
- Native ABI filters: `arm64-v8a` and `armeabi-v7a`.
- Java 17 / Gradle 8.9 build.
- Runtime capability tiering uses `ActivityManager` low-RAM state, available/total memory, CPU core count, Android API level and supported ABI. It does not use model-name allow/deny lists.

## Playback policy

- Default mode is adaptive smart buffering; 16 MiB is a balanced starting target, not a fixed memory ceiling.
- Live playback uses shorter buffer windows; VOD uses deeper preloading. Loading is reduced again when available system memory falls.
- Media3 playback success is determined by `Player.Listener.onRenderedFirstFrame()`, not `STATE_READY` or audio start.
- If Media3 produces no video frame within four seconds, the client advances through alternate routes and then tries libmpv software decoding.
- MPV uses `hwdec=no`, adaptive demux cache and `framedrop=vo`. MPV readiness is reported separately as video-output readiness because its Android bridge does not expose Media3's exact first-frame callback.
- SurfaceView remains the default for hardware overlay compatibility; TextureView is available as a fallback option.

The byte target is only one part of memory use. Decoder surfaces, frame queues, codec buffers and the Android system also consume memory; actual playback behavior must be measured on hardware.

## VOD source catalogue

Run locally:

```sh
python3 scripts/build_vod_sources.py
```

The daily workflow reads the user-specified upstream configurations, keeps only standard declarative HTTP(S) CMS/API entries, excludes explicit cookie/login requirements and executable CSP/JAR plugin entries, and preserves last-known-good metadata when an upstream temporarily fails. It never executes remote scripts or JARs.

A reachable source configuration is not proof that its individual API endpoints or media streams work. The generated catalogue is metadata, not a guarantee of direct playback. The Worker route in `worker/index.js` maps `/vod.json` and `/sources/vod.json` on `vela.jiegex.workers.dev` to the built `/sources/vod.json` static asset through the `ASSETS` binding. This confirms the routing implementation in the repository; it does not by itself prove that the asset is present in a particular deployed build or that the public endpoint is currently serving it.

## Build and validation

Web:

```sh
npm install
npm test
npm run build
```

Android TV:

```sh
gradle -p android :app:assembleDebug
```

Windows portable:

```sh
npm run build:windows
```

iOS (planned native client):

- Requires macOS with a compatible Xcode toolchain for native builds, signing, simulator execution, and TestFlight preparation.
- iPhone and iPad layouts must cover portrait/landscape, safe areas, touch targets, navigation, live/VOD behavior, and app lifecycle.
- Use platform-native playback integration (AVFoundation/HLS where applicable) behind the shared VELA source/route contract.
- Simulator checks are useful but do not replace real iPhone/iPad playback, audio, network, and lifecycle acceptance.

GitHub Actions runs shared-contract tests, the Web production build and Android debug APK assembly. A successful CI build does not replace physical testing. N1 and F8 playback, decoder compatibility, real first-frame behavior, audio, remote-control navigation and long-duration stability still require device validation.

## Tiered QA policy

- **Tier 1 — fast contract checks:** shared contracts, unit tests, Web build, responsive browser smoke checks.
- **Tier 2 — platform packaging:** Windows portable packaging and Android/iOS build jobs when their required toolchains are available.
- **Tier 3 — targeted runtime checks:** platform-specific playback, source switching, navigation, lifecycle, and failure recovery.
- **Tier 4 — device acceptance:** real Android TV boxes, Windows machines, iPhones/iPads, real networks, audio output, and long-duration playback.

Run the smallest risk-appropriate tier for routine changes. Do not interpret browser or simulator success as proof of native hardware playback. Keep real-device and real-network acceptance explicitly recorded.

## Scope boundaries

- The separate **小V家庭 AI 实验室 is paused**. Preserve its existing plans and assets; do not schedule implementation or consume VELA engineering/test capacity unless the owner explicitly resumes it.
- Do not change the stable Android Media3/libmpv playback core, IPTV source manifests, source routing/failover, or established TV/desktop UX merely to add iOS/Web coverage.
- Do not put personal NAS credentials, cloud tokens, or private mount configuration into public source files or browser-delivered configuration.

## Current limitations

- The native Android app is still being iterated; the full finished TV home experience is not yet feature-complete.
- The iOS native client is a planned target, not a completed or device-validated deliverable.
- Global public movie rankings require a stable metadata provider/API credential. The current VOD catalogue only indexes supported source metadata.
- Android can mount a standard WebDAV endpoint. To access Baidu Netdisk, Google Drive and OneDrive together, those accounts still need to be mounted in OpenList on the X220/NAS first; the Windows OpenList server setup is not part of this Android client change.
- The permanent `jiegex/jieiptv/logos/` library still needs its own PR because that repository enforces PR-only changes.
