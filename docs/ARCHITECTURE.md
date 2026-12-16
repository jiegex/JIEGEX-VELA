# JIEGEX-VELA Architecture

## Product direction

JIEGEX-VELA is a television-first media application with a Windows desktop client and a native Android TV client. The two clients share product concepts, visual tokens and platform-neutral TypeScript data contracts, but they do not share a WebView-based playback surface.

## Platform clients

### Windows

- Tauri is the preferred desktop shell.
- Vite remains the desktop UI and rapid-preview layer.
- mpv is the primary native playback engine, integrated behind a native adapter.
- An external-player handoff may be offered as a fallback.
- Video-surface composition and overlay stacking must be validated on real Windows systems.

### Android TV

- Kotlin with Jetpack Compose for TV is the native UI direction.
- AndroidX Media3 is the primary playback engine.
- libmpv is an optional compatibility engine for formats or streams Media3 cannot handle.
- Android Intent handoff to an installed external player is an optional fallback.
- D-pad focus, Back handling, Surface lifecycle and decoder release must be tested on real TV devices.

## Shared core boundaries

- `packages/vela-contract`: platform-neutral media, route, queue and player contracts.
- `packages/playback-core`: session lifecycle, engine selection, route fallback and diagnostics.
- `packages/source-engine`: source registry, source adapters, content matching and stream resolution.
- `packages/storage`: history, favorites, source configuration and playback settings.

The shared TypeScript contracts define behavior and data shape. They are not imported directly as Kotlin interfaces; Android implements equivalent native contracts and adapters.

## Playback lifecycle

1. Create a new monotonically increasing session ID for every new play, route switch or engine switch.
2. Resolve the selected route and its permitted request headers.
3. Serialize engine transitions: show transition mask, suspend remote focus actions, release the old engine, attach the new surface, then prepare the new engine.
4. Accept callbacks only when their session ID matches the active session.
5. Treat first-frame notification plus a non-zero video size as the minimum rendering signal. Continue observing for immediate fatal decoder errors or stalled output.
6. Release player, surface and listeners deterministically when leaving playback.

A successful HTTP response alone is not proof that a media route is playable. Health checks must use protocol-aware probing where possible and actual playback telemetry where available.

## Source engine boundary

A source adapter discovers content and resolves playable routes. A player engine consumes a resolved route and renders it. These responsibilities must not be mixed.

Planned adapters: M3U, Xtream, CMS JSON, UZ JavaScript compatibility and permitted web-page resolvers. UZ JavaScript execution requires an isolated runtime and a compatibility layer; browser APIs, Node modules and arbitrary native dependencies are not assumed to work. Web sniffing is a fallback and cannot guarantee extraction from every site.

Only sources and streams the user is authorized to access may be used. Do not bypass DRM, authentication, paywalls or access controls.

## Content and queue model

Movies, series, variety, anime, sports, live channels and short drama share a normalized content model. A playback queue is flat; episodes are adjacent queue items rather than recursively nested next-source objects. Short drama reserves portrait media metadata and adaptive next-item preloading without forcing portrait behavior on other content.

## UI direction

The interface uses the JIEGEX-VELA deep-space blue visual system. TV navigation is D-pad-first, with clear focus indication and restrained transitions. Windows supports mouse and keyboard. The live TV groups currently supplied by the separate `jiegex/jieiptv` repository remain a read-only input; this project must not modify that repository.

## Verification gates

No platform is considered supported solely because the UI builds. Each release needs:
- Type and unit checks for shared contracts and playback state.
- Windows packaging and mpv integration checks.
- Android APK build, TV launcher/remote navigation and Media3 playback checks.
- Real-device tests for first frame, route switching, audio/video release, buffering and surface recreation.
