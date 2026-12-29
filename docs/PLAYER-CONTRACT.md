# VELA Player Contract

## Purpose

The player contract isolates product playback orchestration from platform engines. Windows mpv, Android Media3 and Android libmpv adapters implement equivalent behavior independently.

## Required operations

- `prepare(sessionId, route, startPositionMs?)`
- `play(sessionId)`
- `pause(sessionId)`
- `seekTo(sessionId, positionMs)`
- `setVolume(sessionId, volume)`
- `release(sessionId)`
- `getSnapshot()`

## Session rules

- Session IDs increase for every play, route change and engine change.
- Every asynchronous callback carries its originating session ID.
- Adapters and the coordinator discard stale callbacks.
- Release must be idempotent and must detach listeners/surfaces and release decoder resources.
- Engine changes are serialized; two decoders must not compete for the same output surface.

## Rendering success

A route is not marked as playing merely because preparation completed or an HTTP request returned successfully. The coordinator requires a first-frame event and a video size greater than zero for video playback, then continues monitoring for fatal errors and stalled output. Audio-only streams use a separate audio-ready signal.

## Route metadata

A route may carry HTTP headers, user agent and referer metadata. Adapters must pass only supported headers and must not log cookies, authorization values or other secrets.

## Platform mapping

| Platform | Primary engine | Compatibility path |
| --- | --- | --- |
| Windows | mpv | external player handoff |
| Android TV | Media3 | libmpv, then optional external player handoff |
| Vite preview | hls.js/native browser HLS | preview only; not a native-client substitute |


## Product-level decoder and aspect-ratio controls

The player coordinator may expose these application-level preferences without changing any decoder implementation:

- `setDecoderMode(sessionId, mode)`, where `mode` is `auto`, `hardware`, or `software`.
- `setAspectRatio(sessionId, mode)`, where `mode` is `original`, `fit`, `fill`, or `stretch`.

The platform adapter must report supported modes and the effective engine separately from the requested preference. Unsupported modes must be unavailable or clearly reported; never silently claim a change. A decoder-mode change is serialized with the active session and must not bind two engines to one surface. The existing recovery policy remains authoritative: classify the failure, attempt the existing route-recovery path, then use an already-shipped compatibility path where supported. Do not change Media3, libmpv, FFmpeg source, native ABI composition, decoder defaults, or the existing first-frame/session-generation contracts to add these controls.

Aspect-ratio changes are renderer/layout-only operations. They must not recreate the playback session, change routes, or modify decoder selection. `original` preserves source dimensions/aspect without cropping; `fit` scales proportionally inside the viewport; `fill` scales proportionally to cover and may crop; `stretch` fills the viewport without preserving aspect ratio.
