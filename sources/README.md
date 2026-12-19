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

## Short-drama catalogue

- `sources/short-drama.json` is an independent source manifest for the VELA short-drama category; `public/sources/short-drama.json` is its static build asset.
- The VELA Worker exposes it at `/short-drama.json` and `/sources/short-drama.json` with JSON and CORS headers.
- It is deliberately separate from `sources/vod.json`; short-drama providers and locally added CMS endpoints cannot silently modify the general VOD source list.
- The initial provider allowlist is empty. Do not populate it with scraped, login-gated, cookie-bound, DRM-bypassing, or unlicensed endpoints. Add only public endpoints with documented permission.
- A provider must be reachable, return valid catalogue/detail data, and pass a real sample-playback check before it is marked `online` with `samplePlaybackStatus: "sample-verified"`.
- Record provenance, rights basis, last verification time, response status/latency, playback result, and a rollback copy when onboarding a source. A healthy API response alone is not proof that a stream plays.
- Existing live, sports, VOD, and KTV manifests remain unchanged by this addition.
