# VELA Shared Contracts

This directory is the cross-platform wire contract for Windows and Android TV. JSON Schema is authoritative for serialized data. TypeScript interfaces are convenience types for the Vite/Tauri side; Android must validate/map the same JSON shapes with Kotlin serialization or an equivalent JSON Schema validator.

## Contract version

Current schema version: `1.0.0`.

Every persisted or synchronized document carries `schemaVersion`. Additive optional fields may be introduced within a compatible minor revision. Renaming/removing fields, changing field meaning, or changing enum semantics requires a major version. Unknown fields should be ignored by readers where safe; unknown enum values must be handled as unsupported rather than crashing.

## Documents

- `schemas/media-item.schema.json`: movie, series, variety, anime, sports and short-drama metadata.
- `schemas/route.schema.json`: one playable route, including optional request headers.
- `schemas/live-channel.schema.json`: live channel, group and route pool.
- `schemas/source-config.schema.json`: source adapter configuration.
- `schemas/playback-session-event.schema.json`: ordered playback lifecycle events.
- `schemas/sync-envelope.schema.json`: cross-device change envelope for favorites, history, source settings and session state.

## Stable identifiers

IDs are opaque strings, not array indexes or display names. A content ID should be stable across source refreshes when a reliable external ID exists; otherwise use a deterministic source-scoped identity. Route IDs are stable only within their source definition. Device IDs are generated once per installation.

## Playback event ordering

A session gets a fresh ID for every play request, route switch or engine switch. Events carry `sessionId`, `deviceId`, `sequence` and `occurredAt`. Consumers ignore events from older sessions and duplicate/out-of-order sequence numbers. A first-frame event is valid only when video width and height are both greater than zero. A session is not considered visually playing merely because a URL resolved or prepare completed.

Playback events are primarily diagnostic and for current-device UI state. Do not blindly replay remote PLAY/PAUSE events onto another device; cross-device resume is represented by watch-history checkpoints and requires explicit user action.

## Sync rules

- Favorites: last-write-wins by entity revision and timestamp; deletion is a tombstone.
- Watch history: merge by content/episode identity, retaining the latest position checkpoint and completion state. Do not let an older checkpoint overwrite a newer one.
- Source configs: sync non-secret settings only. Passwords, API tokens, cookies and authorization headers remain in the OS secure store. Sync only an opaque `credentialRef` if a future authenticated sync service can securely map it per device.
- Playback sessions: sync diagnostic summaries and optional resume checkpoints, not a command to take over another device's active player.
- Every message is idempotent by `messageId`; duplicate delivery must not create duplicate favorites/history rows.
- Deletions use `operation: DELETE` tombstones and must be retained long enough for offline devices to observe them.

## Security and privacy

Do not put passwords, access tokens, cookies or raw authorization headers in shared source configuration, logs, diagnostics or sync envelopes. A route may carry headers in memory for playback, but secrets must be redacted from logs and excluded from cross-device sync by default.

## Transport

These schemas define payloads only. They do not imply that a cloud sync server exists. Until a sync service is implemented, export/import can use the same versioned JSON documents locally. Any future transport must authenticate devices, encrypt data in transit and define conflict resolution before enabling automatic sync.
