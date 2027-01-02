# VELA Virtual Test Lab

This lab is a repeatable pre-device validation layer. It does not replace real-device acceptance.

## Environment profiles

| Profile | Target to model | Virtual checks | Real-device gate |
|---|---|---|---|
| web-desktop | Chromium, 1920x1080 | static build, route/catalog contract, startup smoke | Windows desktop app on user's PC |
| web-tv-1080p | 1920x1080, 16:9, remote/keyboard focus | layout overflow, navigation and focus checks when browser harness is available | Phicomm N1 / TV |
| web-tv-720p | 1280x720, 16:9 | small-screen layout and clipping | older TV/box |
| web-mobile | 390x844 portrait and 844x390 landscape | responsive layout, touch target and overflow checks | physical phone |
| android-legacy-22 | API 22 / Android 5.1 class / 32-bit ARM | manifest, minSdk, ABI packaging and static compatibility checks | Kaiboer F8 |
| android-tv-api25 | API 25 / Android 7.1.2 class / 32-bit ARM | manifest, ABI packaging, launch contract | Phicomm N1 |
| android-modern-arm64 | API 34+ / 64-bit ARM | manifest, ABI packaging, build and media integration checks | current Android TV hardware |\n| android-tv-lowmem-avd | API 35 ARM64 TV emulator, 1536 MB RAM / 2 cores, landscape | install, launch, DPAD traversal, focus presence and process memory evidence | Phicomm N1 / Kaiboer F8 physical remotes and actual low-RAM devices |
| network-degraded | high latency, jitter, packet loss, intermittent DNS | retry/fallback state-machine tests with deterministic fixtures | mainland/overseas network runs |
| media-edge-cases | slow first frame, 404/403, invalid playlist, expired URL, audio-only | parser, source-selection and playback-session tests | real codecs, DRM/provider rules and hardware decoder |

## Automated fault and remote-control runs\n\n- `fault-server.mjs` injects HTTP 404, HTTP 504, bounded request timeout, delayed first response and mid-stream connection termination. The Node test suite runs on both Ubuntu and Windows runners.\n- `android-tv-remote-smoke.sh` installs the universal debug APK in a low-memory TV AVD, sends DPAD/center/back key events, checks that the activity remains alive and a focused UI node remains available, and stores `dumpsys meminfo` evidence. This is a navigation smoke test, not a codec or physical-remote playback test.\n\n## Resource scheduling

1. **Tier 1 — cheap, every change:** Node contract/unit tests, Python compile checks, static web build, manifest and ABI metadata checks. Run in parallel.
2. **Tier 2 — moderate, relevant changes only:** Windows portable package build/smoke; Android Gradle build; route/catalog integration. Do not rebuild native media payloads unless native inputs changed or cache validation fails.
3. **Tier 3 — expensive, gated:** native LGPL libmpv/FFmpeg rebuild, long soak tests, multi-network playback matrix. Run after Tier 1/2 are green, preferably one heavy native build at a time.
4. Cache by lockfile, Gradle/NDK versions, native source hashes and ABI. Never treat a cache hit as proof: verify required libraries and their ABI signatures.
5. Retry only transient infrastructure failures. Do not retry deterministic test or compile failures without a code change.

## Acceptance rules

- A virtual pass means only that the tested software contract passed in that environment.
- Hardware decode, audio DSP, HDMI/audio routing, remote-control behavior, thermal throttling, real network source availability and long-duration playback require physical devices.
- Keep test evidence per profile: commit SHA, workflow run, OS/API/browser, ABI, result, logs and artifact hash.
- Do not put personal NAS addresses, tokens, cloud credentials or private source URLs in fixtures or public workflow logs.
- Do not alter the stable Media3/libmpv playback core merely to satisfy a visual test.

## Current known device anchors

- Phicomm N1: Android 7.1.2, API 25, 32-bit ARM class, Bluetooth remote.
- Kaiboer F8: Android ~5.1, API 22, 32-bit ARM class.
- Windows: portable ZIP/unzip-and-run target.\n- iOS: macOS/Xcode readiness is checked on a macOS runner; an iPhone/iPad Simulator build remains blocked until an iOS project/target and signing configuration exist. No iOS app implementation is implied by this lab.
- User's current network path may be overseas; do not label it as a mainland-network result.
