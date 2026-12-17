# VELA VOD source catalogue

`sources/vod.json` is generated daily by `scripts/build_vod_sources.py`.

- The configured upstream endpoints are treated as untrusted input.
- Only declarative HTTP(S) source metadata is retained.
- Entries that explicitly require cookies or login are excluded.
- Remote JARs, JavaScript, parser extensions and shell code are never executed.
- A temporarily unreachable upstream does not erase its last-known-good source metadata.
- A source being reachable does not guarantee that every title or stream can play.

The generated JSON is committed to the repository so it can be served as a static asset. Cloudflare must expose the repository's built/static asset directory at `/sources/vod.json`; this repository currently has no Worker routing configuration, so the public `workers.dev` URL cannot be confirmed from source code alone.
