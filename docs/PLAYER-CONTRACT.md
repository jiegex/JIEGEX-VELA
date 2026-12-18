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
