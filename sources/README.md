# VELA VOD source catalogue

`sources/vod.json` is generated daily by `scripts/build_vod_sources.py`.

- The configured upstream endpoints are treated as untrusted input.
- Only declarative HTTP(S) source metadata is retained.
- Entries that explicitly require cookies or login are excluded.
- TVBox type-3/CSP entries that depend on executable plugin/JAR code are excluded from the native CMS list; they are not treated as direct-play sources.
- Remote JARs, JavaScript, parser extensions and shell code are never executed.
- A temporarily unreachable upstream does not erase its last-known-good source metadata.
- A source configuration being reachable does not guarantee that its individual API endpoints, titles or streams can play; client-side playback checks remain mandatory.

The generated JSON is committed to the repository so it can be served as a static asset. Cloudflare must expose the repository's built/static asset directory at `/sources/vod.json`; this repository currently has no Worker routing configuration, so the public `workers.dev` URL cannot be confirmed from source code alone.

## KTV catalogue

- `sources/ktv.json` is the independent VELA KTV catalog contract.
- `public/sources/ktv.json` is the matching static asset included in the Vite build.
- The VELA Worker exposes it at `/ktv.json` and `/sources/ktv.json` with JSON and CORS headers.
- The initial catalog is intentionally empty; no unlicensed or fabricated tracks are included. Add only content with documented distribution rights.
- Song records may independently reference original audio, accompaniment, timed lyrics, cover art, language, artist, category, duration and rights/provenance metadata.

## Repository ownership boundary

- VELA application, CMS/VOD source metadata and safe source-import logic belong in this repository.
- IPTV live playlists and IPTV candidate inventories are maintained only in [jiegex/jieiptv](https://github.com/jiegex/jieiptv).
- Do not copy IPTV M3U files or duplicate a live-source inventory under this repository.
- Playlist reachability does not establish channel-stream playback. Mainland playback verification must be recorded separately before any IPTV source is promoted to a default list.

## Audited source exclusions

- `sources/vod-excluded.json` preserves public CMS candidates removed from the runtime catalogue after metadata endpoints were reachable but sampled playback URLs were not usable as direct media.
- The current exclusions are 红牛 (sample endpoints returned HTML), 厂长 (sample endpoints returned HTML), and DD (sample media hosts closed connections).
- Excluded candidates are not proxied, shown in the VOD browse wall, or treated as playable. Reconsider only after fresh media-byte and real first-frame verification.
- The active public CMS list contains five B-grade, byte-readable candidates. B is browse-only; it is not a claim of first-frame playback verification.
