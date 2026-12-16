# VELA Shared Contracts

This directory is the cross-platform wire contract for Windows and Android TV. JSON Schema is authoritative for serialized data. TypeScript interfaces are convenience types for the Vite/Tauri side; Android must validate/map the same JSON shapes with Kotlin serialization or an equivalent JSON Schema validator.

## Contract version

Current schema version: `1.0.0`. Every exported file and every sync envelope MUST carry `schemaVersion` at its root. Readers must reject unsupported major versions with a clear migration error; additive optional fields may be introduced in a compatible minor revision. Renaming/removing fields, changing field meaning, or changing enum semantics requires a major version. Unknown fields should be ignored where safe; unknown enum values must be handled as unsupported rather than crashing.

## Documents

- `schemas/media-item.schema.json`: movie, series, variety, anime, sports and short-drama metadata.
- `schemas/route.schema.json`: one playable route, including optional request headers.
- `schemas/live-channel.schema.json`: live channel, group and route pool.
- `schemas/source-config.schema.json`: source adapter configuration.
- `schemas/playback-session-event.schema.json`: ordered playback lifecycle events.
- `schemas/sync-envelope.schema.json`: cross-device change envelope for favorites, history, source settings and session state.
- `schemas/watch-history.schema.json`: normalized cross-source watch progress record.
- `schemas/favorite.schema.json`: soft-deletable favorite record.

## Time, identity and deletion rules (mandatory)

- Persisted/synchronized entity changes use `updatedAtMs`: a UTC Unix epoch timestamp in **integer milliseconds**. Do not serialize this field as an ISO date string, seconds, or floating-point number. TypeScript uses `number`; Kotlin uses `Long`.
- Every synchronized entity/tombstone carries `isDeleted: boolean`. Deletion is a soft delete; never immediately erase a synced row. A delete must be propagated as a tombstone so an offline device cannot resurrect it.
- Resolve conflicts by the greatest `updatedAtMs` (last-write-wins). If timestamps tie, compare `revision`, then `deviceId`, then `messageId` lexicographically for a deterministic result. A tombstone participates in the same ordering and wins only when it is the newest version. Devices should generate timestamps from UTC wall-clock time and keep local revisions monotonic.
- Retain tombstones until all known devices have acknowledged them, or until a documented device-expiry policy guarantees an offline device can no longer sync. Do not purge tombstones solely because they are old.
- `operation` and `isDeleted` must agree: `DELETE` means `isDeleted: true`; `UPSERT` means `isDeleted: false`.

## Watch-history matching and resume

- Every watch-history record MUST contain `matchKey`, generated from normalized title, release year and episode index: `normalizedTitle_year_episodeIndex`, e.g. `哪吒之魔童闹海_2025_1`.
- Normalize titles consistently on both platforms (Unicode NFKC, trim, lowercase Latin, collapse whitespace and punctuation to a stable separator). The same normalization algorithm and test vectors must be shared by Kotlin and TypeScript.
- Preserve original `sourceId` and `vodId` as provenance, but never use them as the only cross-source identity. If source IDs differ, use `matchKey` to find the same work/episode on another source.
- Store `title`, `year`, `episodeIndex`, `positionMs`, `durationMs`, `updatedAtMs` and `isDeleted`. Resume should select a matching playable route from the available sources and seek to the latest valid checkpoint; it must not assume the original source is still available.
- For movies use episodeIndex `0`; for episodic content use a stable 1-based episode index. Missing year must be represented explicitly as the four-digit value `0000` in the key (while the numeric `year` field is `0`), not omitted.

## Stable identifiers

IDs are opaque strings, not array indexes or display names. A content ID should be stable across source refreshes when a reliable external ID exists; otherwise use a deterministic source-scoped identity. Route IDs are stable only within their source definition. Device IDs are generated once per installation.

## Playback event ordering

A session gets a fresh ID for every play request, route switch or engine switch. Events carry `sessionId`, `deviceId`, `sequence` and `occurredAtMs` (UTC Unix epoch milliseconds). Consumers ignore events from older sessions and duplicate/out-of-order sequence numbers. A first-frame event is valid only when video width and height are both greater than zero. A session is not considered visually playing merely because a URL resolved or prepare completed.

Playback events are primarily diagnostic and for current-device UI state. Do not blindly replay remote PLAY/PAUSE events onto another device; cross-device resume is represented by watch-history checkpoints and requires explicit user action.

## Sync rules

- Favorites and watch history: last-write-wins by `updatedAtMs`, then deterministic tie-breakers above; deletion is a tombstone.
- Source configs: sync non-secret settings only. Passwords, API tokens, cookies and authorization headers remain in the OS secure store. Sync only an opaque `credentialRef` if a future authenticated sync service can securely map it per device.
- Playback sessions: sync diagnostic summaries and optional resume checkpoints, not a command to take over another device's active player.
- Every message is idempotent by `messageId`; duplicate delivery must not create duplicate favorites/history rows.
- Never resurrect a tombstoned entity from an older offline update.

## Security and privacy

Do not put passwords, access tokens, cookies or raw authorization headers in shared source configuration, logs, diagnostics or sync envelopes. A route may carry headers in memory for playback, but secrets must be redacted from logs and excluded from cross-device sync by default.

## Transport

These schemas define payloads only. They do not imply that a cloud sync server exists. Until a sync service is implemented, export/import can use the same versioned JSON documents locally. Any future transport must authenticate devices, encrypt data in transit and define conflict resolution before enabling automatic sync.
