# VELA Platform & QA Matrix

## Product platform contract

| Platform | Product role | Primary validation | Status note |
|---|---|---|---|
| Android TV | Primary television client | Remote navigation, Media3/libmpv, first frame, source switching, long playback | Existing native work; hardware acceptance remains required |
| Windows | Portable desktop client | Packaging, startup, keyboard/mouse navigation, playback and recovery | Existing client work; real-machine acceptance required |
| iOS | Native iPhone/iPad client | Xcode build/signing, touch UX, AVFoundation/HLS, lifecycle, real-device playback | Planned; not yet implemented/validated |
| Web | Supported browser client and internal QA surface | Responsive layouts, API/data contracts, content states, browser playback, navigation | Existing Web foundation |

## Web is both product and test surface

The browser client must remain usable as a supported VELA entry point. It is also the fastest shared pre-release environment for checking responsive presentation, data/API contracts, page navigation, empty/error states, and content loading. It is not a substitute for Android, Windows, or iOS native clients, and browser playback success is not evidence of native decoder or hardware behavior.

Keep the deployed Cloudflare entry points and their existing contracts stable while testing. Treat browser-only capabilities as browser capabilities; do not promise native-only functions on Web unless implemented and verified there.

## Viewport matrix

| Surface | Viewports/orientation | Key checks |
|---|---|---|
| Web desktop | 1920×1080, 1366×768 | Dock, live sidebar, poster grids, keyboard focus, overflow |
| Web TV | 1920×1080, 1280×720 | Remote/keyboard focus behavior, safe margins, readability |
| Web tablet | Portrait and landscape | Responsive navigation, grids, touch targets |
| Web phone | Portrait and landscape | Video-first live page, compact channel drawer, compact Dock, safe areas, Back/Home |
| iOS iPhone | Portrait and landscape | Native app layout, safe areas, touch controls, playback and lifecycle |
| iOS iPad | Portrait and landscape | Adaptive split/navigation layouts, multitasking/resizing where supported |
| Android TV | API 22 / API 25 / modern ARM64 profiles | Compatibility and remote navigation, then real N1/F8 device checks |
| Windows | Portable x64 | Install/run/startup, navigation, playback and recovery |

## Tiered execution

1. **Tier 1 — contract and Web:** shared-contract tests, unit tests, Web production build, viewport smoke checks.
2. **Tier 2 — package/build:** Windows portable package, Android APK build, iOS Xcode build/simulator when macOS/Xcode is available.
3. **Tier 3 — targeted runtime:** changed platform's navigation, playback, source switching, lifecycle, and failure recovery.
4. **Tier 4 — real-device acceptance:** real Android TV boxes, Windows hardware, iPhone/iPad, actual network conditions, audio output, and sustained playback.

Use risk-based selection. A change isolated to Web should not automatically trigger a full multi-hour device soak; a playback-core change must trigger the relevant native playback gates. Record which tier ran and which hardware/network checks remain outstanding.

## iOS implementation checklist

- Establish the native iOS project and supported deployment target after checking the intended device baseline.
- Build responsive iPhone/iPad layouts with portrait/landscape and safe-area support.
- Implement native playback adaptation using AVFoundation for supported stream formats, behind the shared VELA source/route contract.
- Cover live tune/switch/fallback, VOD start/seek, audio, foreground/background transitions, interruptions, and recovery.
- Configure signing/provisioning and a repeatable archive/TestFlight path.
- Run simulator checks, then verify on real iPhone and iPad devices before release claims.

## Non-regression boundaries

- Preserve Android Media3/libmpv and the established TV experience.
- Preserve Windows portable behavior.
- Preserve existing source manifests and routing/failover unless a demonstrated defect is handled in a separately scoped change.
- Never put private NAS credentials, cloud tokens, or personal mount settings into public client configuration.
- The separate 小V家庭 AI 实验室 is paused and excluded from VELA's active capacity plan until explicitly resumed.
