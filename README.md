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
