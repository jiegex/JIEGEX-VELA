# JIEGEX-VELA Development Plan

## Phase 1 — Shared foundation

- [x] Confirm Android native UI direction: Kotlin + Jetpack Compose for TV.
- [x] Confirm Android Media3 primary engine and libmpv compatibility path.
- [x] Create isolated feature branch.
- [x] Establish shared media, route, queue and player contracts.
- [x] Add monotonically increasing playback session primitive (full coordinator state machine remains pending).
- [x] Add SourceManager adapter registry and validated stream route resolver.
- [x] Define deep-space blue design tokens.
- [ ] Add playback coordinator, engine selection, serialized switching and route fallback.
- [ ] Add source persistence/registry configuration and M3U adapter migration.

## Phase 2 — UI reconstruction

- Rebuild the Vite desktop UI around the approved JIEGEX-VELA home layout.
- Keep live TV entry points and current channel groups.
- Add remote-friendly focus behavior and keyboard navigation.
- Add native Android TV Compose screens using the same design tokens and product navigation model.

## Phase 3 — Source engine

- Add M3U and Xtream adapters first.
- Add CMS JSON and UZ compatibility adapters behind explicit capability boundaries.
- Add content matching and route aggregation.
- Add diagnostics and route health telemetry.

## Phase 4 — Native playback

- Integrate mpv with the Windows Tauri shell.
- Integrate Media3 with Android TV.
- Add libmpv compatibility adapter only after the Media3 baseline is stable.
- Validate surface lifecycle, headers, first-frame detection, route switching and resource release on devices.

## Phase 5 — Product features and release

- Add watch history, favorites, episode queue, continue watching and settings.
- Add sports/live playback resilience and configurable fallback thresholds.
- Reserve short-drama portrait playback and adaptive next-item preloading.
- Build and test Windows installers and Android TV APKs.

## Release rule

Do not claim Windows or Android TV playback compatibility until the corresponding native build and real-device playback tests pass.
