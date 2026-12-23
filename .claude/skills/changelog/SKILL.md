---
name: changelog
description: Add the changelog entry and version bump that every push to main needs. Use before pushing or merging anything to main in this repository, when asked to release, publish or deploy the app, when asked what changed, or when the pre-push hook or CI says the changelog is missing.
---

# Changelog

Pushing to `main` publishes the app, so every push that changes `v2/` carries
one new entry. A push that only touches docs, tests or tools needs none.

1. See what is going out: `git fetch && git diff origin/main --stat -- v2`,
   then read the commits and the diff.
2. Add an entry at the top of `CHANGELOG` in `v2/js/changelog.js`:
   - `version`: raise the middle number for something new (2.6 → 2.7), add or
     raise the last one for fixes only (2.6 → 2.6.1).
   - `date`: today, `YYYY-MM-DD`.
   - `en` and `es`: the same lines in the same order. The Spanish is rioplatense
     voseo and uses the glossary in `AGENTS.md`, "One word per concept".
   If the top entry has not been pushed yet, extend it instead of adding another.
3. Bump `VERSION` in `v2/sw.js` if this push has not done it already.
4. Run `node tools/changelog.mjs write` to regenerate `CHANGELOG.md`.
5. Run `tools/run-checks.sh`, commit it all together, then push. The app's
   version number, the "What's new" screen and the GitHub release follow from
   the entry; do not edit them by hand or create the release yourself.

## Writing the lines

They are read by players, on a phone. Say what they can do now or what stopped
going wrong, and where to find it ("Settings → Drills"). One sentence each, most
useful first, about six at most. No file names, no internals, no refactors. If
nothing is visible to a player, one line such as "Small fixes and improvements."
is enough.

## The guard

`.githooks/pre-push` refuses the push when an entry is missing. It needs
`git config core.hooksPath .githooks` once per clone; set it if it is not set.
If it refuses, write the entry. Do not use `--no-verify`.
