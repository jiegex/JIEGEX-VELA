# VELA Opera Channel — Desktop & Big-Screen Module Contract

Status: isolated implementation track; not merged into `main`.
Branch: `feat/opera-channel-desktop`

## Product decision

- Mobile: keep the Short Drama entry and its portrait-first experience.
- Windows / desktop / Android TV / TV boxes / projection and other large screens: replace the Short Drama entry with **Opera (戏曲)**.
- Do not remove the short-drama catalogue or playback capability. It remains available to mobile clients.
- Keep the existing six-slot navigation structure where the platform navigation already supports it; this is a platform-specific label/route substitution, not a global redesign.

## First-wave genres

The Opera catalogue must include these genres as first-class categories:

1. 京剧
2. 豫剧
3. 秦腔
4. 蒲剧
5. 越剧
6. 黄梅戏

Plan for later expansion (not a launch blocker): 评剧、晋剧、河北梆子、川剧、粤剧 and other regional opera forms.

河南豫剧 should be easy to discover, but must not suppress or misclassify other regional genres.

## Big-screen experience

- Use landscape layouts and remote-control / keyboard focus navigation.
- Organize content by genre, classic full-length performances, famous performers, and selected excerpts.
- Prefer full-length performances and naturally landscape source material.
- Preserve source aspect ratio; never stretch portrait material to fill a television.
- Reuse the existing VELA video playback path and playback controls. Do not fork or replace Media3 / libmpv.
- Reuse existing visual primitives and backgrounds. No separate real-time blur renderer, second video decoder, or expensive background effect is required.
- Keep the interface restrained and content-led; no decorative animation requirement.

## Data and source boundaries

- Keep opera catalogue metadata and source-provider logic isolated from live-TV M3U manifests, VOD catalogue data, and the short-drama catalogue.
- Proposed catalogue contract: a dedicated opera catalogue endpoint/file (for example `opera.json`) with genre, title, performer, work type, language/region, artwork, duration, source candidates, and attribution/licensing metadata.
- The exact public path and schema must be aligned with the repository's existing catalogue conventions before implementation; do not publish an unverified endpoint.
- Add only sources that are legally usable and verified for reachability, playback success, stability, and quality. Record primary/backup candidates and provenance.
- Do not put personal NAS paths, credentials, tokens, or private cloud-drive configuration into public catalogue files.

## Integration and safety

- Keep this module on its own feature branch until implementation and checks are complete.
- Do not change the protected Media3 / libmpv playback core, existing IPTV source files, or unrelated home-page modules as part of this work.
- Do not merge into `main` merely because the page renders. Require catalogue validation, navigation/focus checks, player handoff tests, and CI checks for the affected paths.
- Integrate the desktop/big-screen entry only after the current navigation work is reconciled with the mainline. Avoid creating a new dependency on an unmerged UI branch.
- Mobile short-drama navigation must remain intact.
- Test only the affected device/navigation/content paths after changes; reuse valid same-commit checks rather than rerunning unrelated suites.

## Acceptance checklist

- [ ] Six first-wave genres are represented as independent categories.
- [ ] Opera entry appears on Windows and large-screen builds, not mobile builds.
- [ ] Mobile Short Drama entry remains unchanged.
- [ ] Remote / keyboard navigation works across genre, title, and playback actions.
- [ ] Landscape and portrait source videos retain correct aspect ratio.
- [ ] Playback uses the existing player interface without core-player modifications.
- [ ] Empty, unavailable, and failed sources have clear states and do not break the page.
- [ ] Every published source has provenance and passes the agreed playback/stability checks.
- [ ] No private NAS/cloud credentials or paths are exposed.
- [ ] Relevant CI checks pass before PR review and merge.
