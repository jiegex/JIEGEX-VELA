# JIEGEX · VELA

A calm, TV-first entertainment interface for the big screen.

## Current features

- TV-oriented home screen with clear category navigation.
- Live TV section reads the public M3U playlist from the separate `jiegex/jieiptv` repository.
- Live channels are grouped using the playlist's group metadata (CCTV, satellite, Hong Kong/Macao, sports, basketball and football).
- HLS playback uses HLS.js in compatible browsers, with native HLS playback where the browser provides it.
- Keyboard focus styles and basic remote/keyboard navigation support.
- The VELA repository does not copy or modify the IPTV playlist.

## Live playlist

VELA reads this URL at runtime:

```
https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u
```

The playlist is maintained independently in `jiegex/jieiptv`. Channel availability depends on the upstream stream and the viewer's network. A listed channel is not a guarantee that its stream is currently online.

## Development

```bash
npm install
npm run dev
npm run build
```

## Playback notes

- Web playback depends on browser codec, HLS and CORS support.
- Some streams may fail because of upstream availability, geo/network restrictions, or missing CORS headers.
- Native Android TV playback (Media3/libmpv) remains a separate planned integration; this web interface does not yet provide a native APK.

## Roadmap

1. Connect and validate movie/series source adapters.
2. Add detail pages, episode navigation and watch history.
3. Improve remote-control focus management and player error recovery.
4. Build the Android TV application and evaluate native playback engines.


## Android TV native playback (foundation)

A native Android TV project is scaffolded under `android/`. The first milestone is intentionally a minimal debug screen rather than the final home UI:

- Media3 ExoPlayer renders video through a dedicated `SurfaceView`.
- Each play request receives a new `sessionId` and generation guard so callbacks from an older playback cannot affect the current session.
- Optional live first-frame protection switches to the next route after 6 seconds without a rendered frame; player errors also advance to the next route.
- Remote Back stops/releases the active player first; a second Back exits the screen.
- Paste one playback URL per line to test primary and fallback routes; HTTP and HTTPS are accepted for legacy IPTV compatibility (prefer HTTPS where available).

Build locally with JDK 17 and Gradle 8.9:

```sh
gradle -p android :app:assembleDebug
```

The generated debug APK is not yet a release build. Device testing is still required for codec compatibility, remote navigation, live-stream startup and route failover.
