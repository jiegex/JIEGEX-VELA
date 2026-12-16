# JIEGEX-VELA Development Plan

## Phase 1 — Shared foundation

- [x] Confirm Android native UI direction: Kotlin + Jetpack Compose for TV.
- [x] Confirm Android Media3 primary engine and libmpv compatibility path.
- [x] Create isolated feature branch.
- [x] Establish shared media, route, queue and player contracts.
- [x] Add monotonically increasing playback session primitive (full coordinator state machine remains pending).
- [x] Add SourceManager adapter registry and validated stream route resolver.
- [x] Define deep-space blue design tokens.
- [x] Add versioned JSON Schemas for media items, routes, live channels, source configs, playback events and sync envelopes.
- [x] Add TypeScript wire-contract definitions and cross-device sync/security rules.
- [x] Parse-check all six JSON Schema files as valid JSON.
- [ ] Add playback coordinator, engine selection, serialized switching and route fallback.
- [ ] Add source persistence/registry configuration and M3U/CMS JSON adapters.

## Phase 2 — Android TV playback-first implementation

- Create the native Kotlin + Jetpack Compose for TV application shell.
- Implement the Android-native player adapter with Media3 as the primary engine.
- Connect the shared playback lifecycle semantics to Android session IDs and stale-callback rejection.
- Implement M3U import and CMS JSON source loading.
- Validate movie VOD playback and football live route fallback on a real Android TV device.
- Add libmpv compatibility only after the Media3 baseline is stable.

## Phase 3 — UI reconstruction and feature parity

- Rebuild the Vite desktop UI around the approved JIEGEX-VELA home layout.
- Keep live TV entry points and current channel groups.
- Add remote-friendly focus behavior and keyboard navigation.
- Add native Android TV Compose screens using the same design tokens and product navigation model.

## Phase 4 — Windows desktop client

- Add the Tauri desktop shell around the Vite UI.
- Integrate mpv behind the Windows native player adapter.
- Validate video-surface composition, headers, first-frame detection, route switching and resource release.
- Build and test Windows installers.

## Phase 5 — Product features and release

- Add watch history, favorites, episode queue, continue watching and settings.
- Add sports/live playback resilience and configurable fallback thresholds.
- Reserve short-drama portrait playback and adaptive next-item preloading.
- Complete automated tests and real-device verification for both platforms.

## Release rule

Do not claim Windows or Android TV playback compatibility until the corresponding native build and real-device playback tests pass.
