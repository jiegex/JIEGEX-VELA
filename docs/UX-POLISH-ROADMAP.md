# VELA UX Polish Roadmap

> Status: approved follow-up experience plan. This document is independent of PR #34 and does not modify playback/business code. The work is separately scheduled and must not block the PR #34 merge.

## Product principle

Design for the first few seconds of an ordinary household user's experience: open VELA, immediately understand what is playing, see readable choices, and never have to manage technical details. Keep the Apple TV-inspired visual language restrained: full-screen content, quiet translucent surfaces, clear focus states, and simple navigation.

## P0 — Live TV first entry and default playback

- If a previously watched channel has a successful playback record, resume that channel on the next entry.
- On first use, attempt CCTV-1 by default. If it cannot play, fall back to a known playable channel without leaving the user on a black screen.
- Put timely/popular programme recommendations in a small, optional area at the top of the channel drawer. Recommendations must never steal automatic playback or interrupt channel resumption.
- Keep the startup path deterministic and make fallback quiet; do not rapidly cycle through channels.

## P0 — Uninterrupted full-screen viewing

- Open live TV in full-screen presentation by default.
- Reserve a safe area so the Dock never covers small status text in the lower-left corner.
- Present the channel-switch drawer as a translucent, frosted overlay above the video; do not resize or push the video canvas.
- After a channel is selected successfully, automatically fade the drawer away.
- Make Back navigation layered: close the source picker first, then the channel drawer, then playback controls, and only then leave the page. Preserve focus and avoid accidental page exits.

## P1 — Readable channel list and EPG

- Keep category order: Favorites / CCTV / Satellite TV / International / Sports / Events (收藏 / 央视 / 卫视 / 国际 / 体育 / 赛事).
- Use a single-column, full-width channel list and show each channel's full recognizable name.
- Give source count, favorite star, and disclosure arrow separate aligned areas so they never overlap.
- Show the current programme and, when available, the next programme with its time. If EPG data is missing, omit the unavailable detail cleanly rather than showing empty placeholders.

## P0 — VOD first-screen content presentation

- Build the first screen around a prominent Hero Banner followed by a rounded poster wall.
- When content is loading, show a restrained skeleton state; when no data exists, show a clear empty state; when an image fails, show a consistent fallback cover. Never leave a large unexplained black poster area when data has loaded.
- Move “Refresh rankings”, “Ranking settings”, and “Add CMS source” into one settings entry in the upper-right corner. Keep operational/admin actions out of the primary browsing surface.

## P1 — Mainstream cloud-drive binding and gentle playback recovery

- Let ordinary users bind only the providers they personally use, on their own Windows/Android/TV device: Aliyun, Quark, Baidu, 115, Google Drive, and OneDrive.
- Do not require or expose the developer's private X220 NAS configuration to ordinary users. Provider credentials remain in secure local device storage and are not sent through X220 or public configuration.
- Preserve the agreed first-frame / stalled-playback thresholds:
  - Live TV: 15s / 10s
  - Short drama: 20s / 12s
  - VOD: 25s / 12s
  - Private X220 cloud: 25s / 15s
- Prefer gentle retries on the current source, then a controlled backup-source switch; probe a failed source after its cooldown before restoring it to candidates. Avoid black flashes, rapid source hopping, and noisy error panels.

## Delivery and acceptance principles

1. This roadmap is a separate UX workstream; it does not alter the PR #34 playback implementation or block its merge.
2. Implement in small, reviewable changes after the stable baseline is accepted.
3. Validate remote-control focus, Back-key hierarchy, low-memory Android TV boxes, and Windows portable behavior.
4. Test with both available and missing EPG, posters, CMS data, and cloud-provider credentials.
5. Keep private X220 credentials, hostnames, and routing configuration out of public application defaults and this roadmap.
