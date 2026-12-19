# VELA Opera Channel — Lightweight Integration Contract

Status: isolated feature branch; not merged into `main`.
Branch: `feat/opera-channel-desktop`

## Scope

Keep this deliberately small. Reuse the existing VELA theme, design tokens, cards, typography, backgrounds, navigation shell, and playback interface. This is a content/module addition plus platform-specific navigation parameters—not a new visual system or player.

- Mobile: keep **短剧**.
- Windows / desktop / Android TV / TV boxes / projection / large screens: show **戏曲** in the corresponding navigation slot instead of 短剧.
- Keep the six-slot navigation structure and all other entries unchanged.
- Keep the existing short-drama catalogue and mobile capability intact.
- Do not redesign the homepage or introduce a second navigation framework.

## First-wave genres

京剧、豫剧、秦腔、蒲剧、越剧、黄梅戏。

豫剧 should be easy to discover. All six genres remain first-class categories. Later expansion may include 评剧、晋剧、河北梆子、川剧、粤剧 and other regional forms.

## Reuse and playback

- Reuse existing VELA page/card styles and CSS variables; only adjust text, route keys, category data, and small layout parameters if needed.
- Reuse the existing player handoff and controls. Do not modify Media3 / libmpv.
- Preserve each source video's aspect ratio; no stretching or forced crop.
- No second decoder, live blur renderer, custom animation system, or new heavyweight dependency.
- Desktop / TV layouts should work with keyboard and remote focus using existing interaction patterns.

## Data boundaries

- Keep opera metadata separate from live M3U, VOD, KTV, and short-drama data.
- `public/data/opera/genres.json` is the genre/navigation metadata.
- `public/sources/opera.json` is the source catalogue contract. Empty source arrays mean no source has been approved yet; never insert guessed or unverified stream URLs.
- Source records must carry provenance and licensing/usage notes, plus verification status. Only publish sources after reachability, playback, stability, and quality checks.
- Never include personal NAS paths, credentials, tokens, or private cloud-drive configuration.

## Integration order

1. Establish isolated data/config folders and reuse the existing theme.
2. Add the six genre categories and source-catalogue contract.
3. Wire the platform-specific navigation parameter into the current UI branch when its base is ready; avoid parallel edits to the same navigation files.
4. Validate catalogue loading, desktop/TV focus navigation, and player handoff.
5. Open a PR and merge only after affected checks pass.

## Acceptance

- [ ] Mobile still shows 短剧.
- [ ] Windows / desktop / TV / box builds show 戏曲 in the same navigation slot.
- [ ] Other navigation entries and visual theme are unchanged.
- [ ] Six genres are present as independent categories.
- [ ] Empty catalogue displays a clear empty state; no fake content or sources.
- [ ] Existing player is reused and source aspect ratio is preserved.
- [ ] No private configuration is published.
- [ ] Relevant checks pass before merge.
