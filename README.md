# JIEGEX · VELA

> 产品体验的永久根本原则：每轮开工前必读 [docs/00-永久核心根本-体验内功与普通人优先.md](docs/00-永久核心根本-体验内功与普通人优先.md)。复杂留给系统，简单留给用户。

A TV-first personal entertainment client for Android TV, browser-based big screens and Windows browsers.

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

GitHub Actions runs shared-contract tests, the Web production build and Android debug APK assembly. A successful CI build does not replace physical testing. N1 and F8 playback, decoder compatibility, real first-frame behavior, remote-control navigation and long-duration stability still require device validation.

## Current limitations

- The native Android app is still being iterated; the full finished TV home experience is not yet feature-complete.
- Global public movie rankings require a stable metadata provider/API credential. The current VOD catalogue only indexes supported source metadata.
- Android can mount a standard WebDAV endpoint. To access Baidu Netdisk, Google Drive and OneDrive together, those accounts still need to be mounted in OpenList on the X220/NAS first; the Windows OpenList server setup is not part of this Android client change.
- The permanent `jiegex/jieiptv/logos/` library still needs its own PR because that repository enforces PR-only changes.
