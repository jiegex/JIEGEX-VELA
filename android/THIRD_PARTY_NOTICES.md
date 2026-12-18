# Android TV third-party native playback notices

## libmpv fallback runtime

The Android fallback runtime is extracted at build time from the upstream **mpv-android 2025-12-27** `app-api29-universal-release.apk` asset:

- Upstream project: https://github.com/mpv-android/mpv-android
- Release/tag: https://github.com/mpv-android/mpv-android/releases/tag/2025-12-27
- Build source: https://github.com/mpv-android/mpv-android/tree/2025-12-27
- Upstream app wrapper license: MIT (see upstream `LICENSE`)
- The selected API-29 flavor has `minSdkVersion 21`; it is selected specifically to preserve Android 5.0 support.
- The build extracts native shared libraries only for `arm64-v8a` and `armeabi-v7a`, then checks the ELF class and machine type before packaging.
- The exact upstream asset `app-api29-universal-release.apk` is pinned to 70,121,244 bytes and SHA-256 `3603923ac687e5685b6c0b59d1a77c0f853739522cee02c52ff1d81835c756c7` (GitHub release asset digest).

The upstream release bundles libmpv and its native dependencies. Their individual licenses and corresponding source obligations are governed by the upstream project's third-party license notices and source tree. Do not remove the license and source references when redistributing a build containing the fallback runtime.

The fallback is configured for software video decoding with bounded demuxer buffers (12 MiB forward / 4 MiB back) and two decoder threads. Media3 remains the default playback engine.

## NewPipe Extractor

The YouTube search, browse and stream-extraction module uses:

- Project: https://github.com/TeamNewPipe/NewPipeExtractor
- Version: `v0.27.1`
- License: GNU General Public License v3.0 or later (GPL-3.0-or-later)
- The extractor does not require Google Mobile Services. Its Java NIO APIs are enabled through core-library desugaring for the API 21 minimum.

When distributing the application, preserve the NewPipe Extractor license and comply with the GPL source and corresponding-license obligations for the combined application.
