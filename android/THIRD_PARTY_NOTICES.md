# Android TV third-party playback notices

## Media3

Android playback uses AndroidX Media3 artifacts under their published Apache License 2.0 terms.

## libmpv fallback runtime — distribution BLOCKED pending license verification

The current fallback extracts native libraries from the upstream mpv-android 2025-12-27 `app-api29-universal-release.apk` asset:

- Upstream project: https://github.com/mpv-android/mpv-android
- Release/tag: https://github.com/mpv-android/mpv-android/releases/tag/2025-12-27
- Exact asset size: 70,121,244 bytes
- SHA-256: `3603923ac687e5685b6c0b59d1a77c0f853739522cee02c52ff1d81835c756c7`

The upstream Android wrapper is MIT-licensed, but that does **not** establish the license of the bundled native libmpv and transitive native dependencies. mpv documents that its default build is GPL-2.0-or-later and that an LGPL-2.1-or-later build requires excluding GPL-only files with `-Dgpl=false`; the linked FFmpeg build and other dependencies must also be checked. The exact pinned upstream source scripts were inspected at tag `2025-12-27`: `buildscripts/scripts/mpv.sh` does not pass `-Dgpl=false` (mpv's Meson default is `gpl=true`), and `buildscripts/scripts/ffmpeg.sh` passes `--enable-{gpl,version3}`. This is direct evidence that the selected prebuilt native payload is not an LGPL-only build.

Therefore this fallback is a confirmed P0 distribution/compliance blocker. Gradle now refuses `assembleRelease` while this GPL-enabled native payload remains selected. Debug builds remain available for engineering tests only. Do not release or distribute the combined VELA APK until the exact native payload's licenses, build flags, source correspondence, notices, and applicable relinking/source obligations are verified. A separate process or wrapper is not asserted to solve the licensing boundary.

Official references:
- https://github.com/mpv-player/mpv/blob/master/Copyright
- https://github.com/mpv-player/mpv/blob/master/LICENSE.GPL
- https://github.com/mpv-player/mpv/blob/master/LICENSE.LGPL

## YouTube

The GPL-licensed NewPipe Extractor dependency and its stream-extraction implementation have been removed from the Android application. YouTube search and popular-video browsing now use the official YouTube Data API v3 adapter; playback is delegated to the official YouTube IFrame Player API and does not extract direct media URLs.

Configure a restricted `YOUTUBE_API_KEY` Gradle property or environment variable to enable public Data API requests. User-account/private-data functionality is not enabled until an official Google OAuth 2.0 client configuration and consent flow are supplied and reviewed. Do not place an OAuth client secret in the Android application.

Official references:
- https://developers.google.com/youtube/v3
- https://developers.google.com/youtube/iframe_api
- https://developers.google.com/identity/protocols/oauth2
