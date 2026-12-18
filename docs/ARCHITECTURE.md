# JIEGEX-VELA Architecture

## Product and runtime truth

JIEGEX-VELA is a TV-first multi-platform media product. This document describes the code that exists in this repository, not a proposed future framework.

### Android TV

- Native host/UI: Kotlin Android Activity with programmatically composed Android Views (LinearLayout, FrameLayout, ListView, Dialog, SurfaceView and TextureView). The current implementation is not Jetpack Compose.
- Default playback: AndroidX Media3 / ExoPlayer, including HLS and DASH modules.
- Compatibility playback: libmpv JNI runtime packaged for arm64-v8a and armeabi-v7a. The exact upstream binary, build options, licenses and corresponding-source obligations must be tracked.
- Networking: OkHttp, Android platform trust store, legacy TLS compatibility with normal certificate-chain and hostname verification.
- Source and persistence: Kotlin SourceManager with SharedPreferences JSON persistence; WebDAV credentials are encrypted using Android Keystore.
- QR source transfer: short-lived local HTTP pairing server, explicit confirmation on TV, bounded input validation.

### Windows desktop

- Host: Electron main process.
- Renderer: Vite-built browser UI using JavaScript/TypeScript and web platform APIs.
- Security: contextIsolation, sandbox, nodeIntegration disabled; external navigation is restricted to HTTP(S).
- Playback: current repository demonstrates browser-side playback dependencies; a Windows native mpv adapter is not present in the current Electron main/preload implementation and must not be claimed as delivered until implemented and tested.

### Preview web

- Build: Vite static output, hosted through Cloudflare Workers static assets.
- Playback: browser-native capabilities and hls.js where supported.
- Preview is a functional UI and web-playback test target, not a substitute for Android native decoder, Windows native integration, DRM or remote-control tests.

## Shared TypeScript contracts

- packages/vela-contract: platform-neutral media, route, queue and player data contracts.
- packages/playback-core: playback session identity and state semantics.
- packages/source-engine: source adapter registry and stream route resolution.
- shared-contracts: JSON Schemas and cross-platform wire contracts.
- Android Kotlin implements equivalent native models/adapters; TypeScript interfaces are not imported as Android runtime contracts.

## Playback lifecycle invariants

1. Every new playback, route switch and engine switch receives a new session/generation identity.
2. Every asynchronous callback validates the identity before mutating UI or playback state.
3. Engine transitions are serialized: pause/stop old engine, detach old surface, release decoder, attach new surface, then prepare.
4. Media3 video success requires onRenderedFirstFrame. STATE_READY, isPlaying or HTTP success is insufficient.
5. libmpv VIDEO_RECONFIG plus PLAYBACK_RESTART is reported as video-output readiness, not as Media3's exact first-frame callback.
6. release is idempotent and detaches listeners, surfaces, callbacks, animators, worker tasks and native decoder resources.
7. Network and parsing work stays off the main thread; callbacks return to the UI thread only after session/dialog validity checks.

## Source management boundary

Android SourceManager owns Android source configuration and preserves user-defined sources when installing built-in endpoints. TypeScript source-engine provides platform-neutral adapter contracts and route resolution. Source discovery and metadata parsing are separate from playback rendering.

Sources may carry supported User-Agent, Referer and authorization metadata. Secrets must never be logged. Only user-authorized sources may be used; no DRM, paywall or authentication bypass is permitted.

## Security and compliance boundary

- No credentials or API tokens in source control, static catalogues, logs or screenshots.
- WebDAV credentials use Android Keystore-backed encryption.
- Electron renderer remains unprivileged.
- Global cleartext networking is a risk and must be narrowed to explicitly allowed user-source cases.
- Current Android dependency NewPipe Extractor is GPL-3.0-or-later; current mpv native bundle also requires per-library license and source-obligation verification. This is an unresolved release blocker for a closed-source core. See docs/05-第三方服务与许可证红线.md.
- YouTube must migrate to the approved Google OAuth 2.0 + YouTube Data API + official embedded player boundary; unofficial extraction is not equivalent to official authorization.

## UI and product baseline

- Home hierarchy: Hero 75%, Dock 15%, auxiliary content 10%.
- Six Dock items in fixed order: 电视直播、影视点播、体育赛事、YouTube、家庭云盘、KTV.
- Mouse dead zone: 15px.
- Dock idle hide: 3.5s; pointer-leave hide: 1.2s; playback controls hide: 2.5s.
- See docs/01 through docs/06 for normative module, interaction, visual, playback, compliance and release requirements.

## Verification

A green build proves compilation and automated checks only. Supported status additionally requires device validation on Android TV, Windows desktop and preview web, with separate results recorded for each platform.
