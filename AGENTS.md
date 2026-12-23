# AGENTS.md

Guidance for working in this repository. Read this before changing anything.

## What this is

A **static web client** for the Nova S Pro table tennis robot. No build step, no
package manager, no framework, no server. It talks to the robot over Bluetooth
Web Bluetooth API and keeps all user data in `localStorage`.

**Do not add a build step, a bundler, or npm dependencies.** The whole app is
`index.html` + `css/style.css` + plain ES modules loaded directly by the
browser. Adding tooling would break the "download the files and host them
anywhere" property that is the point of this project.

**The app lives in `v2/`, and that directory is the whole of it.** Everything
else in the repository — `tests/`, `tools/`, `AGENTS.md`, `images/`, the sample
CSV — is not part of the app and is not published. This is not so much an
architecture decision as the cheapest possible deploy: Cloudflare Pages serves
a configured output directory at the domain root, so pointing it at `v2/` with
**no build command** publishes the app and nothing else. The alternative was a
copy script whose file list had to be kept in step with the repository by hand.

`v2/` rather than the root because the root cannot be the publish directory
while it also holds the tests. What that cost: `1.3/` — a frozen older release
that was *already* an app in a subdirectory — had to go. It is recoverable from
git history, or from the `archive/1.3` tag.

## Running it

ES modules need HTTP; `file://` will not work.

```bash
python3 -m http.server 8123 --bind 127.0.0.1
# open http://127.0.0.1:8123/v2/                      <- the app
# open http://127.0.0.1:8123/tests/integration.html   <- the suite
```

Deployed: <https://nova.tenisdemesa.ar/> — the published app.
This repository's own deployment is Cloudflare Pages, output directory `v2/`
(see Deployment). There is no working GitHub Pages mirror: it was configured
once and never published to, and the workflow that would have done it is gone.

## Layout

```
v2/                 THE APP. Nothing outside this directory is part of it.
  index.html          markup for every screen and modal; inline onclick handlers
  converter.html      standalone tool, unrelated to the app runtime
  callback.html       standalone sign-in handoff; imports js/account.js only
  manifest.webmanifest  install metadata; every path relative, see Installing
  sw.js               service worker: precache + offline. Hand-written, see Installing
  css/style.css       all styling, one file, CSS custom properties per theme
  fonts/              self-hosted DM Sans + JetBrains Mono woff2, see Design
  icons/              PWA icon set; *.svg are the sources for tools/make-icons.sh
  js/
    main.js           entry point (loaded by index.html); wires window.* bindings
    packets.js        wire format: 0x81/0x84, split, reports, DONE  <- read this
    state.js          app state + localStorage + drill CSV import/export
    constants.js      factory drills, physics constants, BLE identifiers
    ball.js           the ball array: layout, RPM maths, limits   <- read this
    presets.js        ball preset model, expansion, file formats   <- read this
    presetUi.js       preset picker + preset editor UI
    stats.js          training history: session log + selectors    <- read this
    statsUi.js        the statistics screen
    settingsUi.js     full-screen settings view (themes, presets, data)
    pwa.js            service worker registration, install prompt, theme colour
    editor.js         drill editor: renders ball cards, handles edits
    runner.js         plays a drill: countdown, overlay states, repeat
    cue.js            the drill's ears: synthesised countdown/end/goal cues
    trainingPrefs.js  nova_training_prefs: cues, countdown, session goal, remote
    trainingClock.js  real training time + session goal (run-state listener)
    remote.js         optional F9 / MediaPlayPause key for the run screen
    screenLock.js     the wake lock, held while any owner (ai, run) wants it
    sets.js           series with rest: the schedule, the clamps, the clock
    robotPosition.js  the nine-square robot grid and its ball compensation
    playback.js       the one funnel: stars, mirror, square, table trim
    ui.js             drill lists, tabs, the row tap, session summary
    changelog.js      what changed per version, en + es; owns APP_VERSION
    changelogUi.js    the What's new screen, opened from About
    rowDrag.js        reordering rows by the grip: finger, mouse, arrow keys
    favourites.js     the editor star and the cross-category Favourites view
    recent.js         the recently played list: run hook, rename/delete follow
    bluetooth.js      Web Bluetooth transport; packets.js owns the bytes
    cloud.js          share-code upload/download
    account.js        sign-in (redirect + PKCE) and authenticated fetch
    sync.js           cloud backup: which keys travel, and which never do
    i18n.js           translation runtime: t(), applyI18n(), language state
    aiTerms.js        the assistant's vocabulary + parseUtterance()  <- read this
    aiMatch.js        deterministic preset matching
    aiCompile.js      intent + preset -> real steps, via makeBall()
    aiStore.js        nova_ai_drills, the IA category, and the draft
    aiConfig.js       BYOK storage, endpoint building, key redaction
    aiClient.js       OpenAI-compatible transport + the bounded agent loop
    aiAgent.js        the tools the model may call
    aiVoice.js        speech in/out and the wake word (the lock is screenLock.js)
    aiUi.js           the assistant panel
    locales/
      en.js           English dictionary, and the source of truth for the keys
      es.js           Espanol
    utils.js          toast, log, clamp, MD5, the drill-name fold
images/             README screenshots. The app never loads any of these.
tools/
  make-icons.sh      regenerates v2/icons/*.png. Not part of the build
  changelog.mjs      CHANGELOG.md, release notes and the push check
  run-checks.sh      both test gates in one command, on $PORT (default 8123)
  #   serving THIS checkout; a server already on the port is reused only when
  #   it serves this tree, and $CHROME picks the browser - see "Tests"
  check-app.mjs      boots the real v2/index.html over CDP
  a11y-audit.mjs     by-hand accessibility audit (contrast, target size, names,
  #   closed-modal focusables) per screen and per theme. NOT a deploy gate
  screenshots.mjs    regenerates images/*.png for the README
  live-check.mjs     one live call against a real endpoint, BYOK
  sw-probe.mjs       drives a real browser and the real service worker over
  #   CDP, reporting what each URL actually rendered. The suite runs the
  #   worker against a fake CacheStorage, which cannot tell you that a page
  #   came back as the wrong document - see "The worker must not swallow
  #   the callback"
  #   check-app.mjs audits 13 screens at two widths for boxes past the edge,
  #   and separately the session setup, the run overlay in all six states at
  #   three viewports (the finished card includes its goal line), the editor's
  #   ⋯ menu at two widths, the Spanish editor and Training note at 320px
tests/              node unit tests + a browser integration page
nova_drills_v2_example.csv   a sample of the shared drill CSV, for reference
```

Paths inside this document are written relative to `v2/` - `js/ball.js` means
`v2/js/ball.js`. That is the one place the shorthand is allowed to mislead, so
the commands above spell it out.

## The ball array — the single most important thing to understand

Everything (localStorage, the CSV export, the Bluetooth packet, the editor)
speaks the same flat array. Defined in `js/ball.js` as `B`:

| idx | field | notes |
| --- | --- | --- |
| 0 | top motor RPM | derived from speed/spin |
| 1 | bottom motor RPM | derived from speed/spin |
| 2 | height | -50 (down) .. 100 (up) |
| 3 | drop | -10 (backhand) .. 10 (forehand); **lateral placement** |
| 4 | frequency | 0 (30 bpm) .. 100 (90 bpm) — *not* bpm |
| 5 | reps | 1 .. 200 |
| 6 | active | 1 = played, 0 = skipped. **undefined means 1** |
| 7 | speed | 0 .. 10, editor-facing |
| 8 | spin | 0 .. 10, editor-facing |
| 9 | type | `'top'` or `'back'` — the only non-numeric slot |
| 10 | scatter | +/- on the drop point, single-variant steps only |

Rules that have bitten people before:

- **`A[6] === undefined` means active, not inactive.** `runner.js`,
  `renderEditor()` and `normalizeBall()` all default to 1. Do not "fix" this
  to a plain truthiness check.
- **Indexes 7-9 are optional.** Older `localStorage` data stores raw RPMs only
  and `normalizeBall()` reverse-calculates speed/spin/type on first read.
  **Every factory ball in `constants.js` now carries 7-9**, and the push is why:
  speed 2 / spin 6 clamps the backspin top wheel at `RPM_MIN`, so
  reverse-calculating `[400, 4283]` would show spin 5.5 instead of the 6 the
  drill was built with. Stripping those indexes silently weakens the ball.
- **The factory library is built from six validated balls**, not from the old
  `+50` / `+55` / `+60` rally balls, which were reported as not working
  directly. The six are the tuned Basic level-1 recipes: a `-43` two-bounce
  backspin push, a `30` drive and a `20` loop, each at both sides. Levels 2 and
  3 are the same shot with more speed, spin and pace - **never a higher arc**.
  Combined, complex and random drills are sequences of those same recipes, so
  no drill reintroduces a shot that was not validated. `constants.js` defines
  the six in one `BALLS` table and the drills as `one(id)` / `seq(ids)`.
  Existing installs migrate on load: `migrateLegacyFactoryDrills()` replaces a
  factory level only when every ball in it is still on the old `>= 40` arc, so
  a level the user tuned low and every custom drill are left alone. Without
  that, `custom_drills` would keep the old library forever.
- **Drop and scatter share 20 units.** `abs(drop) + scatter <= 10`, enforced by
  `maxScatterFor()`.
- **Spin is capped by speed** via `SPIN_LIMITS` — at speed 10 the table takes
  no spin at all. Always clamp through `maxSpinFor()` / `normalizeSpin()`.
- **A drill level is `Array<step>`; a step is `Array<ball>`.** More than one
  ball in a step = variants, and the runner picks one at random per
  repetition. Steps are the user-visible "Ball 1, Ball 2, ..." in the editor.

Do the maths in `js/ball.js` (`calculateRPMs`, `makeBall`, `normalizeBall`).
It used to be copy-pasted into three modules; that is why there is one now.

## Ball presets

A preset is a named ball recipe plus up to two variation axes:

- `placements` → lateral position, writes the **drop**
- `depths` → how deep it lands, writes the **height**

`buildPresetBalls()` takes the cross-product (placement is the inner loop, so
the order reads BH → Center → FH within each depth). An empty axis falls back
to the preset's own `drop`/`height`, so a preset always yields >= 1 ball.

The editor inserts them three ways, see `insertPresetIntoDrill()` in
`editor.js`:

- `single` — 1 step, 1 ball
- `variants` — 1 step holding every combination (random pick per repetition)
- `sequence` — one step per combination, in order

Placement labels are **from the receiver's point of view**, right-handed
receiver, matching the app's own factory convention (`push(b)` is drop -5,
`push(f)` is drop +5). The default three come from `standardPlacements(0)` and
`standardDepths(50)`, which re-anchor on whatever drop/height you are editing
rather than snapping back to fixed values. The shipped rally presets are
anchored on `drop: 0`, so their BH / Center / FH axis really is -5 / 0 / +5;
built on the old `-5` the placement labelled "FH" sat on the centre line.

`MAX_STEPS_PER_DRILL` (20) is enforced on insert only — the manual "+" button
in the editor is not capped, as before.

**The sheet is a view of the store, not a snapshot.** It listens for
`presets-updated` and redraws, which is also how a preset deleted from behind
it leaves the list instead of staying there with buttons that toast "preset not
found". Two more things it says out loud, because a disabled button and a
`title` are both invisible on a phone:

- each insert button states its own result (`+ Ball · 1`, `Variants · 1 step, 6
  random`, `Sequence · 6 steps`) and the card subtitle counts **combinations**.
  Nine variant cards in one step are not nine balls in a row — `variants` is
  ONE step the runner picks from at random on each repetition, and the old
  "+1 ball" toast described it wrongly;
- a banner at the top of the list gives the reason when nothing can insert (no
  drill open, drill full, or fewer free slots than the widest expansion), and
  the buttons are gated **per mode**: `single` and `variants` need one step, so
  a drill with two slots left still takes them. Gating all three on the
  expansion size disabled the two that fitted.

`presetDisplayName()` labels an untouched built-in in the current language; the
stored name stays English because the exports carry it and the name field
writes it. See Translations for the rule.

**A preset id never enters an `on*="…"` attribute.** The cards used to carry
`onclick="openPresetEditor('${p.id}')"`, and `normalizePreset()` accepts **any
string** as an id while `parsePresetsJSON`/`parsePresetsCSV` feed a shared file
straight into it - so a preset file someone was sent ran script on the origin
that holds the user's AI key, the moment the sheet opened. The card carries
`data-preset-id` (escaped, which is right for markup) and one delegated click
listener on `#preset-list` reads the id back and dispatches on `data-preset-act`
(`edit` / `single` / `variants` / `sequence`). The rule for the sweep: a stored,
imported, model- or device-supplied string is fine as **text** and fine in an
**escaped attribute**, and never as a JavaScript literal inside an attribute.
The values that are provably safe where they already are: drill keys
(`drillKeyName()` folds them to ASCII), AI drill keys (`ai_` + a clock stamp) and
session ids (`normalize()` keeps them numeric) - everything else gets `esc()` or
a data attribute.

**The preset editor's number cards are the drill editor's cards.** Same
`.editor-field` / `.field-header` / `.field-line` / `.field-steps` markup, same
`− / +` pairs, and a tap anywhere on the card focuses its input. Two reasons it
matters more here than it looks: a phone's decimal keypad has no minus key, so
the steppers are the only way to build a serve from scratch (`-35` base height);
and each press goes through `handlePresetField()`, the one place that knows speed
caps spin and drop caps scatter, then re-reads the input from the model - the
handler normalises, so writing back the number it was given would show a spin the
preset cannot store. The steppers are `<button>`s and there is still exactly one
`<input>` per card: the suite indexes `.editor-field input` by position (speed,
spin, height, drop, bpm, reps, then scatter), and that order is the order coaches
read.

**The numbers line up even when a hint wraps, and the disabled Sequence button
is flat.** Two defects the phone found, both one rule: `.field-header` takes the
card's spare height (`flex: 1 1 auto`) so the row's three inputs sit on one line
whatever their hints do - measured 13px apart before, because "Velocidad" +
"0-10" wraps at 375px and the grid stretches every card to the tallest; and
`.btn-preset-add.solid:disabled` clears the mint fill, because `.solid`
out-specified the first `:disabled` rule and the disabled Sequence button read as
the live default between two flat neighbours, on the banner that says all three
do nothing. The narrow-screen tracking rule needed `.field-label` added to its
selector for the same reason: the ball card's caption is a `<span>`, not a
`<label>`, so "Velocidad" stayed 3px wider than its card at 320px.
`check-app.mjs` measures both. The axis counts are words with their own plural
(`preset.placementCount` / `preset.depthCount`): a brand-new preset used to
summarise itself as "3 posiciones x 1 profundidades".

**Every field explains its abbreviation.** `field.bpmHint` - "balls per minute" /
"pelotas por minuto" - is the BPM card's hint, its `title` and part of the
field's accessible name in BOTH editors. It is the one hint that may wrap
(`.range-hint.wrap`): at 320px the phrase is wider than the card, and `nowrap`
painted it out of the header.

**Existing installs do not get new defaults for free**: a stored library is a
full copy and `loadPresets()` does not overwrite it. `migrateLegacyPresets()`
replaces a built-in only when it is byte-identical to a signature in
`LEGACY_PRESETS` — an id lists more than one, because a recipe shipped in more
than one shape (the positive-height serves, the first serve band, the backspin
"Topspin loop", the high rally arcs). A preset the user retuned is never
matched, and names are preserved because a rename is not a retune.
**The axis labels are part of the signature, not a detail it preserves.** They
are stored user data: the preset editor writes one on every keystroke and only
the read-only chips translate them. Matching on numbers alone replaced a
built-in whose only edit was "Rev. / Centro / Der." — labels, height and recipe
— with the shipped default, so a renamed axis now disqualifies the preset from
migration and the labels win over the recipe fix.
`preset_loop` is in that table for a reason: its `type` was corrected to `top`
in `DEFAULT_PRESETS` while the migration only knew about serves, so every
existing install — and every old export — still played backspin for a preset
called "Topspin loop".

### Serve presets are two-bounce balls

A negative height is not an error. It is what a serve is: the head points
down, the ball bounces on the robot's half, clears the net and bounces again.
The shipped serve presets are stored as `back` ("under" means backspin) and
come from the validated two-bounce recipe in the factory library (push = speed
2 / spin 6 / back / -43), not from the pre-fix rally numbers, which were speed
4-6 with spin 1-3.5 — written for a ball launched up at +25…+55 and simply
given a minus sign.

Each preset carries **its own half of the band**, not the whole -35/-40/-45:

| preset | base height | depths |
| --- | --- | --- |
| Short under / Short sidespin | -35 | Short -35, Mid -37 |
| Long under / Long sidespin | -45 | Mid -43, Long -45 |

Two reasons. A preset named "short" that expands to -45 is playing a long
serve, and shipping both presets with the identical band made short and long
the same three balls at different speeds. And the matcher scores a serve
against the depth **label** (`aiMatch.depthDistance`), so with all three labels
on every preset the depth term voted for everything and only the pace decided —
which sent every "saque corto" to the long preset. Each band claims only the
words it can answer, keeps a mid entry so "medio" still matches, and expands to
3 placements x 2 depths = 6, which is what the sheet says.

**These numbers are starting points and still need a real-table test.** They
are derived from the factory recipe, not measured on a table.

Changing only a preset's base `height` is not enough: `buildPresetBalls()` reads
the depth axis, so a leftover positive axis still fed rally balls from a preset
named "serve". `standardDepths()` returns the serve band whenever the base
height is already negative, which is what the "Use Short / Mid / Long" button
writes — and that button cannot reach the band from a fresh preset (+50), so
the preset editor also has **"Use serve short / mid / long"**, which writes
`SERVE_DEPTHS` and a negative base together. That is the only way to build a
serve from scratch on a phone, where the decimal keypad has no minus key.

`aiMatch` keeps the halves of the library apart in **both** directions
(`inRolePool()`): a serve preset is not a candidate for a rally intent, and a
rally ball is not a candidate for a serve. The first half was always there —
without it a plain "drive f" matched a neutral-drop sidespin serve on speed and
inherited its negative height. The second was invisible while the serves were
fast; once they moved onto the slow two-bounce recipe, a 5-speed drive was
closer to the role's nominal 4.5 than any serve, so "saque corto" selected a
Fast drive.

## Robot position

The manufacturer's nine-square grid, in `js/robotPosition.js`, drawn the way its
own app draws it: the robot's half of the table with the back edge at the top,
the net at the bottom, and the player under it. Numbers and names are from the
**player's** end of the table:

```
9 8 7   back edge (8 = standard position, the calibrated origin)
6 5 4   middle
3 2 1   near the net
─────   the net
  vos
```

This numbering is the manufacturer's, and it is what ships. An earlier version
of this app numbered the same picture the other way up — a phone keypad with the
back edge at the bottom — so its square `n` was the manufacturer's `10 - n`, and
"2" meant back-centre. **The renumbering changed which number names a square,
never which square a ball is compensated for.** The test for that: the back-right
square was 3 and is now 7, and both are the player's right column on the back
row, so both get the same `drop` of -4 and no depth change
(`tests/presets.test.mjs`).

Because the old numbers mean the opposite corners, the stored square lives under
a **new key**, `nova_robot_square`. `getRobotPosition()` reads that first; if it
is absent and `nova_robot_position` holds a valid 1-9, it converts once
(`10 - n`), writes the new key, and only then removes the old one. A store that
refuses the write keeps the old key, and the next read converts the same value to
the same square — the migration cannot be half-applied. A refused write also
cannot revert the grid: `setRobotPosition()` keeps the tapped square in module
state *before* persisting, which is the difference between "remembered next
time" and "the tap did nothing".

Both keys are **local-only** in `sync.js`, like `nova_run_setup`: the square is a
fact about the table the phone is standing at, not content, and restoring
somebody else's would silently re-aim and re-scale every drill. An older backup
that still carries `nova_robot_position` is ignored rather than converted, for
the same reason — the device's own old value is the one that is migrated.

Where the robot stands changes where the same packet lands, and the robot has
no position sensor: `packBall()` sends a head angle, a lateral angle, wheel
speeds and a frequency, nothing about the board. So the compensation is done
here, at playback, and **the stored drill is never rewritten**:

- **Lateral** is geometry: one column off-centre shifts every landing by the
  same amount, so `applyRobotPosition()` adds the opposite `drop`. The shift can
  consume the scatter at the edge of the table (`makeBall()` clamps it): that is
  the table, not a lost setting.
- **Longitudinal** is a first-pass approximation, not a measured projectile
  model. Moving toward the net scales the height's magnitude (keeping its sign,
  so a two-bounce serve never becomes a lofted one) and trims speed. The table
  is `ROW_PROFILE`; after a real-table session, tune that one table rather than
  the call sites. Square 8 is byte-for-byte the stored ball.
- **Applied once per run**, in `startSequence()` and the editor's Test button,
  not per iteration. Tapping a square mid-drill changes the next run, not the
  ball in flight.
- **`normalizePosition()` refuses, it does not clamp.** `0`, `10`, `'junk'`,
  `true` and `[]` all mean the standard square, because `Number(null)` and
  `Number([])` are 0 and that is exactly how "never chosen" used to read as
  square 1.
- **A custom drill has only level 1**, so `resolveDrillLevel()` falls back to
  it. This also fixes the old trap where the level selector was hidden for
  custom tabs but its global value still made playback look for an empty level
  3 and do nothing.

The grid lives in the session-setup `<details>` on the main screen, because it
is a physical setup you change between drills. The name under it and the
`Pos n` in the collapsed summary are translated; the numbers are the model and
the DOM only mirrors them. Each cell's accessible name is built in
`renderRobotPosition()` from **the number and the translated name**
(`"7 · Fondo, derecha"`), because the visible label is the number and a
voice-control user says "7" (WCAG 2.5.3). Do not move it back to
`data-i18n-attr`: one attribute cannot carry both halves. The standard square
carries a small dot, and `position.hint` names 8 in words.

### Difficulty stars

The same `level` control is rendered as 1/2/3 stars and is visible for every
category. For a factory drill it selects one of the three hand-tuned stored
levels. For a custom or AI drill it becomes the star modifier in
`applyStarLevel()`: +0.5 speed, +0.5 spin and +6 bpm per star, with
`SPIN_LIMITS` still winning. Height and drop do not move — a star is the same
ball played a little harder, not a different shot. The modifier is applied at
playback and Test, so one saved drill covers all three stars.

The control is a `role="radiogroup"` of three real `<button role="radio">` with
`aria-checked`, not `<div>`s: a div has no tab stop, no Enter/Space and no
selected state in the tree, so the only way to change difficulty was a pointing
device and colour was the only signal. `window.setLevel()` repaints the class
and `aria-checked` together, so a programmatic change is visible to a screen
reader too. A one-line hint underneath says what a star does, because "+0.5
speed" is not something a player should have to infer from a glyph.

**`resolveDrillLevel()` has one contract, and it is easy to break: `stars` is
never non-1 for a factory drill.** A factory drill's levels are hand-tuned
balls, so when a level has been emptied by hand it falls back to another stored
level with `stars: 1`; falling back with the requested level as stars would put
"the same ball, harder" on top of a library ball, which is the one thing the
design reserves for custom drills. `normalizeDrills()` handles the other legacy
shape: a custom drill that an old build stored only at level 2/3 is moved to
level 1 (its base ball) and the old levels are cleared, so the star control's
default level can play it.

**A custom drill has ONE stored level, and the importer had to be taught that.**
`importCustomDrills()` used to write every imported ball into levels 1, 2 AND 3.
Those are not three difficulties, they are one ball three times, and they made
`resolveDrillLevel()` report a stored level for every star - so `stars` stayed 1
and the star control did **nothing** to any imported drill. The importer now
writes level 1 only, and `normalizeDrills()` collapses a custom drill whose
levels 2/3 are **byte-identical** copies of level 1 (compared as JSON) for the
drills already on people's phones. Exact copies only: a level a user really
tuned is somebody's work and is kept, and factory drills are never touched. This
is why the CSV export is still read from level 1 alone - nothing about the file
changed.

Stars, mode, reps, time, pause and the mirror are persisted together under
`nova_run_setup` (`normalizeRunSetup()` clamps every field; a broken entry is the
defaults and nothing throws). Stars and mode used to be session state, so a
player who set three stars and reloaded got an easier drill with no explanation.

### Playback modifiers

Four things change a ball between the stored drill and the packet, and
`js/playback.js` is the only place that does them: **stars → mirror → square →
calibration**. The order is not taste:

- **Stars first**, because they are a property of the shot ("the same ball,
  harder"): they move speed, spin and pace, and every later step reads those.
- **Mirror next**, because it is a property of the PLAYER. It negates `drop`
  before the table geometry moves it, so a mirrored drill aims at the mirrored
  point *from wherever the robot stands*, instead of mirroring a compensated
  value that was computed for a right-hander.
- **Then the square**, which is geometry.
- **Calibration last**, because it is the only step that describes a mismatch
  between this app's model and this table, and the mismatch is measured on the
  shot that was actually requested.

`playbackBall(storedBall, ctx)` and `getPlaybackContext({ stars })` are the
whole API. The runner resolves one context per run and the editor's Test
resolves one per test, so **Test and the run cannot disagree about which ball
they are playing** - they used to be two copies of the same chain, and copies
drift. Every step returns a COPY through `makeBall()`/`normalizeBall()`; the
stored drill is never rewritten, and with the defaults (one star, no mirror,
square 8, zero trim) the result is byte-for-byte the stored ball, legacy
raw-RPM arrays included.

The **mirror** (`nova_run_setup.mirror`, "Zurdo (espejo)") negates index 3.
Height, speed, spin, pace and rotation are symmetric, and scatter needs no work:
it is clamped against `maxScatterFor(drop)` and `|drop|` does not change, so the
same scatter still fits on the other side. Mirroring twice is the identity.
**Drill names and preset axis labels stay right-handed**, because they are
stored data: a mirrored factory drill is still called "Push(B)", and the row's
own hint says the names do not change.

The **trim** (`nova_calibration`, `{lateral, depth}`) is a property of the
TABLE, not of the person: local-only in `sync.js`, like the square, because
restoring somebody else's would silently re-aim and re-scale every drill.
`lateral` is in drop units (±3, half-unit steps); `depth` moves the height 3
units per notch **away from the table line** for longer and toward it for
shorter - which is why it is `height + sign(height) × 3 × depth` and not a flat
addition: a two-bounce serve gets LOWER as it gets longer (short -35, long -45).
The result never crosses zero, so a shortened serve stays a serve and height 0
stays a horizontal ball; drop is clamped to ±10 and the scatter re-clamped
through `maxScatterFor()`. **These numbers are a first pass and are meant to be
tuned on a real table** - `DEPTH_HEIGHT_UNITS` is the one constant to change.

The collapsed summary carries a `Zurdo`/`Lefty` and a `Cal` marker **only while
they are doing something**: a marker that is always there is a marker nobody
reads, and a forgotten trim is the whole reason the marker exists. The run
header names the stars and the square only; the editor's context line adds
`Zurdo` when the mirror is on, because it is the line that explains why Test
may not match the form.

## Training history

`nova_stats` is two lifetime counters and always was. `js/stats.js` adds a log
of **sessions** on top of it, and `js/statsUi.js` renders the statistics
screen.

**A session is one robot connection**: handshake completes → link drops. Every
drill started in between folds into that one entry, so the history reads as
"14 drills last Tuesday" rather than 14 near-identical rows. `bluetooth.js`
opens the session on handshake-ready and seals it in `onDisconnect()`, which is
the single funnel for both expected and unexpected disconnects.

Rules that have bitten people before:

- **The open session is written to `nova_active_session` on every drill**, not
  held in memory. A reload, a crash or a phone locking mid-session must not
  lose the training that actually happened; `initStats()` seals anything left
  open on the next start, ending it at `lastActivity` so a tab left shut
  overnight does not read as an all-nighter.
- **Session ids are not `Date.now()`.** Disconnect/reconnect inside one
  millisecond produced two sessions with the same id, and `deleteSession()`
  then deleted *both*. `nextId()` nudges the id forward instead. There is a
  check for this; it was a real bug.
- **Nothing in `stats.js` throws.** Stats are the least important data the app
  holds, so a full or hand-edited `localStorage` costs the history and nothing
  else. It must never break a drill run.
- **Every entry is treated as hostile input.** `normalize()` drops records
  without a numeric `startedAt` and clamps a negative drill count.
- **The totals, the chart and the ranking are all derived** from the stored
  log on every render (`getTotals`, `getDailySeries`, `getDrillRanking`,
  `getWeekTotals`, `getStreak`). Do not cache or denormalise them: deleting one
  session has to move the totals and the ranking too, and a second copy of the
  numbers is how that breaks.
- **A session with no drills is not stored.** `sealActive()` drops it, so
  connecting and disconnecting without playing leaves no empty row in the
  history and no 0/0/0:00 "session complete" summary. The same happens when a
  stale `nova_active_session` left by a reload turns out to be empty.
- **The open session has its own selector, `getActiveSession()`.** It is
  deliberately not folded into `getTotals()`: the lifetime counters are what
  Settings and the reset copy talk about, and a session that has not been
  sealed yet must not move them. The statistics screen reads it *before* its
  empty branch — a first-time user who is connected and training has zero
  finished sessions, and "no training recorded yet" is the one answer that
  screen must never give while the robot is throwing balls.
- **`getStreak()` walks `getDailySeries()` buckets**, not fixed 86400000
  subtractions, so a 23- or 25-hour DST day neither creates a gap nor counts a
  day twice. Today without training does not break yesterday's run; the streak
  is lost once a whole day has gone by.
- **A bucket is a local midnight, built with `setDate`, not `today - i * 86400000`.**
  A local day is 23 or 25 hours long across a DST change, so subtracting fixed
  milliseconds from midnight landed at 23:00 the day before in spring (14 March
  had no day number at all; every bar before it printed a day early) and at
  01:00 in autumn (a session in the first hour of the oldest day fell before
  `first` and was dropped, costing a day of streak). `getDailySeries(days, now)`,
  `getWeekTotals(days, now)` and `getStreak(days, now)` take an injectable clock
  so `tests/stats.test.mjs` can stand on both transitions under
  `TZ=America/New_York` without moving the real one.
- **`activeMs` is real training time, not connected duration.** `js/trainingClock.js`
  listens to `run-state-changed` and counts only while the state is `running`;
  it banks each running stretch on leave plus `visibilitychange` hidden,
  `pagehide` and `session-ending` (fired by `bluetooth.js` just before sealing),
  moving its anchor so a double flush never double counts. `noteSessionTime()`
  stores it on the open session; older sessions have no `activeMs` at all and
  read as unknown, never as 0 minutes. `getWeekTotals()` derives `activeMs` and
  `activeMsKnown` from the same daily buckets; connected duration is unchanged.
  The live card's tick event updates only its two numbers in place.
- **The session goal is stored on the session.** `nova_training_prefs.goalMin`
  is 0 (off) or 5..120 in steps of 5. `trainingClock.js` compares the live time
  with it, persists `goalReachedMin` on the open session before announcing, and
  fires `cue.js#goalReached()` + the toast once at the crossing. Raising it
  after a fire may fire again at the new value; lowering it below time already
  trained marks it reached silently. It never pauses or stops the drill.
- `MAX_SESSIONS` (500) is ~100 KB, deliberately a fraction of the ~5 MB
  budget that has to stay free for drills and presets.

`resetStats()` in `state.js` clears the counters **and** the history — one
"reset statistics", not two knobs that can disagree.

### The statistics screen

`#stats-view` is a full screen at `z-index: 160`: above Settings (150), below
modals (200), reached from a **row in Settings** rather than the hamburger
menu, per the rule that non-drill-action surfaces belong in Settings.

**It has two ways in, and they are not the same route.** The Settings row, and
the running totals in the footer of the drill list. `openStatsView(from)`
records which, and `applyBackLabel()` points the back button at whatever is
actually underneath — "Settings" from the row, "Drill" from the footer.
Closing needs no such care (it just uncovers whatever is there), but a button
labelled "Settings" sitting over the drill list promises a screen you cannot
get to from there. Set the `data-i18n` / `data-i18n-attr` keys as well as the
text: `applyI18n()` re-walks them on every language change, so an attribute
left pointing at the other key puts the wrong label back on the next switch.
Do not add a second Escape listener for the footer route — see below.

**What the screen says, and where it comes from.** Above the tiles there is a
live card during a session ("Training now · 3 drills · 120 balls" + live
training time, and "12 of 30 min" while a goal is set, from
`getActiveSession()` and `getLiveTrainingMs()`), then a facts strip: last
training (`getTotals().lastAt`, formatted with the app language), sessions and
balls this week (`getWeekTotals(7)`), training time this week when at least one
session has `activeMs`, and the current streak (`getStreak()`). All derived from
the same log, never stored counters. Session rows label the connected duration
and training time separately; the summary modal does the same ("Connected" pill
plus "Training time"). `training-time-tick` repaints only the live card's
numbers, not the whole screen.

The 14-day chart draws the count **on** each non-empty bar: the `title` it used
to carry is hover-only, and this screen is read on a phone at arm's length.
Today's bar and day number are accented, and the range line under the axis
names the month(s) and says "today"/"hoy" — a word does not fit the 16px
column. Every date and number on the screen goes through `getLang()`:
`toLocaleDateString(undefined, …)` follows the *browser*, so a Spanish app on
an English phone showed "Nov 20 05:10 PM".

The list shows at most `LIST_LIMIT` (50) of the 500 kept, so the footer says
both when the list is capped. Deleting one session asks first, the same as
"delete all": a session is a whole sitting of training, not a row.

**"Most played" keys are storage, names are resolved.** `cust_*` comes from
`userCustomDrills`, `ai_*` from `getAiDrills()`, factory keys from
`drillDisplayName()`, and a deleted drill falls back to its key. Never rename
or translate the stored key: it is the join key for the ranking and for
`byDrill`.

**The session-summary modal is built from the same session**, not from a
second set of numbers: `showSessionSummary()` reads `getActiveSession()`, or
the session sealed in the last minute, shows its counts and its top three
drills from `byDrill`, and returns early on 0 drills / 0 balls. That is why an
idle connect/disconnect is not celebrated.

Two traps here, both of which cost a debugging round:

- **`openStatsView()` must remove `hidden`, `closeStatsView()` must put it
  back.** `.stats-view` declares no `display` of its own, so without the
  attribute it falls back to `display: block` and keeps covering the screen
  beneath. This is the same bug that hit `closeSettings()`.
- **Escape is handled in exactly one place, `settingsUi.js`.** It cannot live
  in `statsUi.js`: Settings *imports* that module, so a listener there is
  registered first, closes Statistics, and then Settings sees a closed
  Statistics and closes itself too — one keypress, both screens. The same goes
  for `aiUi.js`. The order in that one handler **is** the z-order: assistant
  170, Statistics 160, Settings 150. The editor's `⋯` menu is above all three,
  so it is the handler's *first* check and it `return`s: it dispatches
  `editor-dismiss` and `editor.js` closes the menu and restores the focus. A
  second listener on `document` cannot be ordered reliably against that one —
  module evaluation order decides who wins, and this module is imported from
  `main.js` after `editor.js` only by luck.

`--danger` is a *fill* colour and text on it is `--on-accent`, not white —
white is 3.9:1 on the danger red. Destructive **labels** use `--danger-ink`,
which is a lighter red that does clear AA as text. See Design.

## The AI assistant ("Coach")

A voice-first assistant that turns a spoken sentence into a playable drill. It
is BYOK - no key ships, and **none is needed**: Tier 0 answers `push b, drive f`
on the device with no network at all. That is the whole reason it belongs in
this app rather than being a step backwards from it.

### The one architectural decision

**The model never writes ball numbers.** It writes an *intent* in the user's own
vocabulary, and the same two pure functions turn that into a real array whether
the intent came from the deterministic tier or from the model:

```
utterance ─▶ parseUtterance() ─▶ intent[] ─▶ matchPreset() ─▶ compile() ─▶ steps
              (deterministic)    (vocabulary)  (deterministic)   (deterministic)
                   │
                   └─ not understood ─▶ the model ─▶ intent[]  (same shape)
```

`compile()` never builds an array by hand - everything goes through
`makeBall()`, so `SPIN_LIMITS`, `maxScatterFor()` and the `active === 1` default
cannot be violated. Rules that have bitten people before:

- **Two tiers, and the cheap one is the floor.** Tier 0 needs no key, no
  network and no model. Tier 1 is only entered for what Tier 0 could not read,
  and a Tier 0 result is never a dead end - there is always a one-tap "ask the
  AI". The panel says which tier answered.
- **Below full coverage, Tier 0's answer is not shipped.** It is escalated to
  the model silently: the coverage percentage and the dropped words were on
  screen for one build and read as noise. "understood 40%, never heard: haceme,
  fuertes, largos" describes the *vocabulary's* limits, not anything the user
  did or can act on. The measurement is still taken and `novaAiTrace()` still
  reports it - it is a debugging instrument, not something to put in front of
  somebody mid-session.
- **Typed input gets Tier 0. Spoken input never does.** Once there is a
  transcript, the deterministic tier has nothing to add that a model cannot do
  better and a great deal to lose: it answers from *part* of the sentence,
  confidently, under a badge claiming it was read on this device. Speaking is
  imprecise by nature, so the sentences that trigger it are exactly the ones a
  keyword parser reads worst. A typed sentence is something meant; a spoken one
  is something to be interpreted. With no text model configured, speech says
  so and builds nothing - it does not silently fall back to the guess.
- **They cannot drift.** `aiTerms.js` holds the vocabulary once; the parser
  matches on it and `systemPrompt()` renders it into the model tier's prompt.
- **`aiTerms`, `aiMatch`, `aiCompile` and `aiClient` import cleanly under bare
  Node** - no `document`, no `window`, no `localStorage` at module scope, and
  `aiClient` takes its `fetch` **by injection**. That is what makes
  `tests/ai-client.test.mjs` possible with no browser and no network. Do not
  reach for a global in those four files.
- **"saque" and "push" are the same word here.** The factory key `push(b)` is
  labelled "Saque(Rev.)" in Spanish, but a serve and a rally push are opposite
  ends of the table. One vocabulary entry, two readings, and a fixed rule: a
  **depth word means serve**, no depth word means rally push. The speed
  difference (4.5 vs 1.5) is the point of telling them apart.
- **A serve height is the ROBOT'S HEAD HEIGHT, not a direction of travel.**
  This was wrong here for a while and it is worth stating precisely, because
  the fix that followed from the wrong version of it nearly broke preset
  matching. `height` is where the head launches from; **0 is a horizontal
  ball**, which would need real speed and topspin to dip over the net - a
  backspin cut at 0 would never reach the far half at all. So a serve is
  negative because it is launched from below the table line: the ball bounces
  on the robot's side, clears the net and bounces on the far side.
  `SERVE_HEIGHTS` is `{ short: -35, mid: -40, long: -45 }` - the robot's own
  numbers. The scale is -50 (down) .. 100 (up): **100 is very high** and `0`
  is flat, which is the same horizontal ball. **A longer serve is lower and
  harder**, so the numbers descend; the long one is not at the -50 floor of the
  ball array's range, it is 5 above it.
- **A serve's HEIGHT is never the preset's, even though a preset's is
  otherwise.** This is the exception to "a preset owns speed, spin, type and
  height", and it was found by using it: `saque cortado corto al reves` came
  out at **+5** and the long one at **+75**, because `SERVE_HEIGHTS` was being
  overridden by the match and every preset's depth axis is positive. The band
  is what "serve" means, and it is not the preset's to override. The preset
  still supplies everything that makes it that serve - speed, spin, type and
  the lateral drop.
- **Sidespin is a NAME, not a machine setting.** The robot can only spin top or
  back; sidespin exists only by turning its head by hand. `rotation: 'side'`
  compiles to a backspin ball - correctly, mechanically, that is the only gear
  there is - but the step says so, in words and as a chip, because a drill that
  quietly plays backspin where the user asked for sidespin is a drill that does
  not do what it says. `intent.side` is the lateral target and is what names
  WHICH way the head has to be turned. Note that "corte con side" parses as
  **back**, not side: "corte" wins, and a test sentence has to be one that
  really means sidespin.
- **A preset whose NAME says "sidespin" is a manual-head ball, and the chip is
  the guarantee.** The array cannot express sidespin at all, so a sidespin
  preset is stored as `back` and is byte-for-byte a plain cut; the name is the
  only field that separates them. `hasSideSpinName()` (aiMatch.js) reads that
  name - one of only two name readers in the matcher, the other being
  `roleFromName()`, see "The model invents things" - and `renderDraft()` shows
  the manual-head chip when either the INTENT or the CHOSEN PRESET's name
  promises sidespin.
  This shipped broken: "saque cortado largo a la derecha" matched "Long
  sidespin serve" and the card said so with no chip. **Refusing the preset in
  the matcher was tried first and is worse** - the shipped under serves spin
  1-1.5 where a cut wants 3.5, so with the sidespin presets gone the long cut
  scored past `MATCH_THRESHOLD` and matched "Heavy backspin push" at speed 1.5
  inside a serve. The preset was the right ball; the missing chip was the bug.
- **Three example chips under the empty panel, and the suite parses them.**
  Tier 0 reads Spanish, but the panel only advertised `push b` / `drive f` -
  English abbreviations the Spanish UI itself calls (Rev.)/(Der.). The chips
  fill the composer and submit through `submitAiText()`, so there is one route
  from words to a drill; `tests/ai.test.mjs` parses all six strings in both
  languages and fails the build below 100% coverage, so a chip cannot rot into
  a sentence the vocabulary does not read. The placeholder is short enough for
  the 320px composer; the whole sentences live on the chips.
- **`preset_loop` is stored as `type: 'top'`, and the name was the honest
  one.** It was `'back'`, so it both played the wrong rotation and made the
  matcher read it as a backspin preset - which is how a backspin serve chose
  "Topspin loop" over the sidespin serve the sentence actually meant.
- **A serve is scored against its DEPTH LABEL, not its ball height.**
  Correcting the sign above nearly broke preset matching: at the time every
  preset was a rally shot with a positive height, so `depthDistance` comparing
  -35 against +50 saturated its term (`|50 - (-35)| / 60` clamps to 1) and
  pushed every preset past `MATCH_THRESHOLD`. Correcting the sign made serves
  stop matching presets entirely. `Short` / `Mid` / `Long` in `preset.depths`
  are the words the sentence actually uses, so those are the comparison; a
  preset with no depth axis is neutral rather than disqualified. The shipped
  serve presets are negative now, but the rule stays because a user's own
  presets may still be rally-shaped.
- **Intensity is a speed, never a scatter.** "fuerte" moves `speed` by at most
  +/-2. Scatter stays the explicit "con dispersion", so a drill can never
  surprise you mid-rally.
- **A request verb sits where the count wants to be.** `readCount()` only looks
  at the START of a clause, so "haceme diez tops" parsed with `reps: null` and
  "diez" reported as a word nobody read, while "diez tops" read as ten - and
  the draft silently played the drill at the robot's default repetitions.
  `stripRequestVerbs()` runs before the count, from one list
  (`REQUEST_VERBS`) that also feeds `FILLER`. **The voseo forms are the point**
  of that list: the audience says "haceme", "decime", "armame", and the table
  used to carry only the Peninsular "hazme".
- **The adjective has to be in the table in the form the coach says it.** With
  only `corto` / `largo` / `fuerte` singular, "dos cortes cortos" built a push
  at MID depth, dropped "cortos" and reported 50% coverage - which offline is a
  drill that does the wrong thing in silence ("cortes fuertes" lost the
  intensity the same way). The plurals and diminutives are in `depth` and
  `intensity` now. What role a depth word then produces is the documented one
  rule and not a new exception: **any depth word makes the `serve/push` entry a
  serve, `corte` included**, so "cortes cortos" is a short SERVE while the push
  reading is the one with no depth word ("corte al revés"). A short push
  therefore cannot be asked for in words at all - a vocabulary gap, pinned by
  `tests/ai.test.mjs` rather than left to be rediscovered.
- **A connector only breaks where the next part names a shot.** "push b, drive
  f" is two steps; "a la derecha y fuerte" is one step with two modifiers. That
  rule is what makes the example sentence come out as three shots, not five.

### The rule that matters most in this feature

**Model output is untrusted input and is rendered with `textContent`, never
`innerHTML`.** This is the one place where the app's re-render-from-the-model
pattern becomes dangerous: everywhere else the model is the user's own drills
and presets, and here part of it is text from a remote server. No `innerHTML`,
no `insertAdjacentHTML`, no `data-i18n-html` on any node that can hold model
text, and no model string inside a template literal in a `render()`. `t()` does
not escape its parameters, so a dictionary value is trusted chrome and a model
value never goes through it.

**AI-generated names are the most hostile name source in the app.** The key is
`ai_` + the clock + a random suffix, *never* derived from the model's text - see
"Drill names are free text" below for why that is not a style preference. The
name itself is stored as typed and rendered with `textContent`.

### `nova_ai_drills` is its own key on purpose

It is not a `custom-ia` set inside `userCustomDrills`, because
`importCustomDrills()` rebuilds `custom_data` from scratch: AI drills there
would be **silently deleted by importing any CSV**, including one the user just
exported. It is also not in the shared drill CSV, whose column set is a
compatibility surface. The IA tab (`#view-ia`, `ui.js`) exists to keep "my
drills" and "the machine's drills" separable, with a one-tap **Move to Custom
A/B/C** - which is how an AI drill becomes permanently yours *and* CSV-
exportable, because from that moment it is an ordinary custom drill.

Three things about that tab, each of which made the feature look broken:

- **Saving a drill from the panel updates it with no reload.** `saveAiDraft()`
  dispatches `ai-drills-updated`, and `ui.js` listens and re-renders the lists.
  It did not, so the record was in `nova_ai_drills` and the tab still said
  "nothing here yet" - at the exact moment the user had been told it was saved.
  It appeared after a page load, which is not a thing anybody does to check.
- **The empty state has a button.** Text alone is a dead end: the only route to
  the assistant *panel* is the unlabeled microphone in the header, which is a
  thing you have to already know about.
- **"Move to:" plus A/B/C, and the titles say "Personal A/B/C".** Three bare
  letters are not a destination; the Spanish title used to read "Mover a A".
  "Clear the IA category" has its own `.ia-clear` text-button style - it wore
  `.btn-swap .btn-drill-add`, a 40px CIRCLE, so the sentence spilled across
  three lines over a circular arc.

**The IA row's body goes through `openDrill()`, never `openEditor()`.** The
editor is driven entirely by `currentDrills` and an AI drill lives in
`nova_ai_drills`, so opening the key directly gave an editor holding **one
default ball** - the drill looked empty, and Test and Save then worked on that
ball. `openDrill()` borrows the same scratch copy the assistant's panel makes and
`closeEditor()` deletes it again, which is also why favourites (which always went
through `openDrill()`) never had the bug. The editor titles an `ai_` key with the
record's own name; the key is a clock stamp and must never be shown. Saving from
there writes back through `updateAiDrillSteps()` and nowhere else, so an edited
AI drill stays out of `custom_drills` and out of the shared CSV. `saveDrillChanges()`
refuses, says so and closes when `currentDrills[key]` is missing rather than
throwing on `currentDrills[key].random` - the scratch copy is the one thing that
can be gone and it used to fail with no toast at all. The play disc on
that row is `handleDrillClick()`, the same one every other row has: connected it
plays, disconnected it connects first instead of answering "not connected".

**"Open in editor" belongs to the draft that opened it.** The record it
materialises is remembered as a pair, `materialisedKey` + `materialisedFor`, and
`materialisedFor` is the draft **object**: both `setDraft()` call sites build a
fresh plan and `update_draft` edits that one in place, so identity means "the
same draft, possibly edited". The key alone outlived the draft, so the second
sentence reused the first draft's record, wrote its own steps into it, and the
earlier drill silently played another drill's balls under its old name - while
Save then minted a second copy of whatever was on screen. Reopening the SAME
draft still reuses its record (that is the reason the reuse exists); saving a
materialised draft updates it through `updateAiDrillSteps()` / `renameAiDrill()`
rather than persisting again; a record deleted from the IA tab is forgotten
instead of opened on a key whose Save writes nowhere; and saving or discarding
ends the pair.

**Deleting an AI drill retires its favourite.** `deleteAiDrillRow()` and
`clearIaCategory()` in `ui.js` dispatch `drills-updated` with `{removed}` - a key
for one, an array of keys for the bulk clear - because `favourites.js` prunes on
that detail. They were the only explicit deletes in the app that did not, so a
deleted AI drill left a ghost key that was skipped at render time and would have
come back with a restore.

### The BYOK surface

Settings has an **AI assistant** section above Presets. Two slots, and
"same model for text and voice" is a **mode**, not a copy and not a shared
pointer - both of those have a failure mode. `voice.mode: 'follow-text'` resolves
the text slot at *call time* and the row shows what you are following with a
Detach button, so it can never silently change under you. No model id is
hardcoded; "Fetch model list" asks the endpoint and fills a `<datalist>`, while
the field stays free text for self-hosted proxies.

The key lives in `localStorage` under `nova_ai_config` and is sent **only** as
an `Authorization` header to the one base URL you typed. `redact()` exists
because that is a promise kept in more than one place, and a key in a console is
a key in a screenshot: **every** error path in `aiClient.js` scrubs the key it
*actually sent*, not only the stored one. There is a session-only option, and
the settings copy says out loud - in both languages - that `localStorage` is
readable by any script on the origin, which is fine on your own phone and not
fine on a shared machine.

### The path in, on first contact

The setup path is the feature's front door, and every part of it has been broken
at least once in a way no test could see:

- **"Set up the model" closes the assistant BEFORE it opens Settings.** Settings
  is z-index 150 and the panel 170, so opening Settings underneath it changed
  nothing on screen; the only way to find the setup screen was to press back.
  The suite clicked the CTA and asserted `hidden` and the open group, never
  which screen was on top - and its comment encoded the opposite of the
  z-order. `aiOpenModelSetup()` now calls `closeAiView()` first, which is also
  what closing means: the screen lock is given back, the microphone released
  and any turn aborted.
- **`openSettings()` unhides the view BEFORE it renders.** The render ends in
  `revealPendingGroup()`, which calls `scrollIntoView()` on the group another
  screen asked for; on a `display:none` subtree that call is a silent no-op
  (measured `scrollTop: 0`, the AI group 468px down the page). `.settings-group`
  carries `scroll-margin-top: 74px` so the group lands under the sticky header
  instead of behind it.
- **A base URL is the provider's unless one was typed.** `defaultConfig()` had
  `''` while OpenRouter was already selected, so the field rendered blank and
  "Fetch models" refused before the user had touched anything - and autofill
  only ran on `change`, which selecting the already-selected provider never
  fires. `normalizeSlot()` repairs an empty URL from
  `PROVIDERS[provider].baseUrl` on the way in, so a config saved by the old
  version fixes itself. `custom` stays empty: a self-hosted endpoint is typed
  in full, which is the only way it can be right.
- **No inert controls on an empty panel.** "Ask the AI" called
  `aiAskModel()` with nothing to ask about and returned silently - the biggest
  button in the panel, doing nothing. It is rendered only when there is a user
  sentence to ask about; the setup row is the empty panel's call to action.
- **The microphone is disabled with a visible reason when no text model is set
  up, and the wake word will not arm.** Spoken input never gets a Tier 0 guess,
  so a recording made without a model can only end in a refusal AFTER the
  gesture, and an armed mic is one collecting sentences nothing reads. The
  reason is a line under the composer, not only a `title` - a tooltip is
  nothing at all on a phone.
- **A key is explained once, in a sentence**, at the top of the group, and the
  closed row says "Configured" / "Not set up". It used to return the raw model
  id (`deepseek/deepseek-chat`), which is gibberish to the person the row is
  for. The red storage warning and "Clear API key" appear only once a key
  exists, and the note under the field says "Saved on this device" **only while
  there is a key**: it used to print that next to an empty field, under a group
  that said "Not set up". Jargon: "service", not "endpoint"; the budget message
  says to pick a faster model, because no control in this app raises a token
  limit; "Use a different voice model", not "Detach" - and that long label
  forced `.ai-toggle-row` to wrap rather than crush the sentence next to it.
- **The one string on this screen that a hostile `/models` response can reach is
  the `Following: {model}` line, and it is escaped.** The id is only trimmed and
  sliced by `normalizeSlot()` and it arrives from `GET /models`; `t()` does not
  escape its parameters, so `t('settingsAi.following', { model: c.text.model })`
  rendered an `<img onerror>` inside `body.innerHTML`. The closed row was fixed
  first and the claim written down before the open one was, which is how it
  survived a review: **both** are now `esc()`ed, and
  `tests/integration.html` injects a model id and asserts no element appears.

### What the draft card says

The card is the front door of the feature, and it read like machine output:

- **A draft is named from the sentence that built it** (`draftNameFrom()` in
  aiStore.js: first ~40 characters, cut on a word), so the title is not "Step 1"
  directly above a first step labelled "Step 1 — ...". The fallback is
  `drill.newDrill`, never the English literal `'Draft'` the store used to write
  into a Spanish user's list. That name reaches the CSV `Name` column through
  `asciiSlug()`, which strips the comma - the stored name is never folded.
- **Every step label names the shot, first**: "Saque corto al revés", "Drive
  fuerte a la derecha". The role used to be pushed only when nothing else was
  named, so `push b, drive f` read "Step 2 — a la derecha" for a forehand
  DRIVE - the one word that says what the shot is, missing. The depth is
  lowercased in prose only; `axis.*` keeps its capital for the chips.
- **The numbers are labelled**: "Vel. 5 · Efecto 3 · TOP · 60 bpm", not four
  bare ones. The chip says "sin preset" / "no preset": it means no preset
  matched and the app built the ball, not that a model invented it.
- **A preset is named the way the sheet names it, in the app's language.**
  `meta.presetName` is STORED data and the eight shipped presets are stored in
  English, so a Spanish panel showed "Heavy backspin push" on the chip, in the
  trace and in the sentence it speaks. `presetLabel()` resolves the id through
  `presetDisplayName()`, and the trace keeps the id + stored name and renders at
  draw time, so switching language redraws it too. Matching still reads the
  stored name (`hasSideSpinName()` looks for the English word on purpose).
- **One filled action, and which one depends on what works.** Play needs a
  robot; with none connected Play is disabled and Save is the primary. A dead
  green Play as the main control on a couch was the old behaviour.
- **The card is built from `meta`, and a hole in it is skipped.** `meta` is per
  INTENT and `steps` is per VARIANT - one intent with three depths is three
  steps and one meta - so a card per step would triple the list. It used to be
  an unguarded `draft.meta.forEach`, and `setDraft()` accepts any `{steps}`
  while `update_draft`'s `add` op deliberately leaves a `null` hole (there is no
  label to invent): an extended draft threw here and `openAiView()` never unhid
  the panel. A step without meta is skipped, never guessed at.

### The tools, and what they deliberately cannot do

**No tool writes a ball array and no tool writes `currentDrills`.**
`persist_draft` is the single funnel into storage and it is the user's decision,
not the model's. A model that names a tool which does not exist has it reported
back rather than executed. `CONFIRM` in `aiAgent.js` is the one list of which
tools need a yes, so a tool cannot quietly become destructive by omission.
`delete_preset`, `update_preset` on a non-AI preset and clearing the IA category
all ask every time; playing a draft is deliberately free.

The loop is capped at **8 tool rounds and 150 seconds**, both abortable - a
model that calls a tool forever would otherwise hold a spinner forever. The
per-request watchdog is 90s, and **the two caps have to be the right way round**:
they were 30s inside a 45s total, so the *first* request of a reasoning model
could eat two thirds of the whole budget before the agent made one tool call,
and what the user saw was "The request was cancelled or timed out" from a model
that was working correctly. `MAX_ROUNDS` is the cap that means something about
the agent rather than about one HTTP round trip.

Streaming is the default: a voice assistant that waits for the whole answer
before it says anything feels broken, so `readSse()` parses the stream by hand
(~30 lines, no SDK) and buffers across chunk boundaries, because a split in the middle of a
tool call's JSON otherwise loses the call silently.

### Two things only a live call finds

Both of these were found against a real endpoint and are now unit-tested, but
they are worth knowing before you "simplify" either one away:

- **`max_tokens` is a THINKING budget, not a reply budget.** Since ~2025 a lot
  of models behind an OpenAI-compatible endpoint are reasoning models, and they
  emit `reasoning` deltas *alongside* `content` deltas that are present but
  **empty**. The first live turn against `deepseek/deepseek-v4.1-flash`
  reported `completion_tokens: 700, reasoning_tokens: 700,
  finish_reason: "length"` and returned **no content and no tool call at all** -
  so the user got a silent empty bubble that looked exactly like a model with
  nothing to say. Hence `DEFAULT_MAX_TOKENS = 2048`, and a hard check: a turn
  cut off with nothing to show is retried once at double the budget and then
  **fails loudly** rather than returning an empty string.
- **The API speech-in path has TWO wire formats, and picking the wrong one is
  a 404, not an error.** OpenAI's `/audio/transcriptions` takes
  `multipart/form-data` with a `file` part and must NOT set `Content-Type`
  (the browser adds the boundary). OpenRouter's takes `application/json` with
  base64 in `input_audio: {data, format}`. The shape is chosen by provider.
  Two corollaries: the JSON body **must be `JSON.stringify`'d** (a plain
  object handed to `fetch` gets coerced, and the endpoint answers "expected
  object, received array", which looks like a bad model id and is not one), and
  **OpenRouter does not list transcription models in `GET /models`** - that
  endpoint covers chat models only, so "it is not in the list" is not evidence
  a transcription model does not work.

### What the model is told, and what is spoken

**The reply is READ ALOUD, so structure becomes nonsense in the air.** The model
wrote a markdown table and the app read the column header out loud followed by
fragments with no meaning between them - which sounds broken rather than
absent, and is worse than saying nothing. Two defences, and the second is the
one that matters:

- The prompt says so explicitly: one or two short sentences, no markdown, no
  tables, no lists, no headings, do not restate the drill because the panel
  already shows every step and number, and never end with a numbered menu of
  next steps.
- **`plainForSpeech()` strips structure anyway.** A prompt is a suggestion to a
  model trying to be helpful, and a helpful assistant reaches for a table. The
  stripper removes fences, table rows, headings, list markers, emphasis and
  link syntax, and returns `''` when that leaves nothing - so `speak()` says
  nothing rather than dictating a table. This is the guarantee; the prompt is
  the request.

### The model invents things, and the app does not have to believe it

Three cases, all from one real drill ("saque cortado corto al reves, cortado
largo al drive y dos tops fuertes largos al medio"):

- **A preset the MODEL named used to be taken on trust.** It matched a cut to
  "Topspin loop" - the one ball in the library whose spin is not backspin -
  because a model that picks a preset takes its speed and spin wholesale.
  `agreesOnRotation()` now refuses a preset that spins the other way, whoever
  named it. Back and top are different balls; quietly swapping one for the
  other produces a drill that does something the user did not ask for and will
  not notice until the robot does it.
- **The model said "side" on a plain cut**, and the app then told the user to
  turn a motor by hand for no reason. The prompt now says sidespin is only for
  an actual sidespin, and spells out that a cut is BACK and a top is TOP.
- **It treated a rally shot as a serve.** "dos tops fuertes largos" became a
  serve because a depth word was in the sentence. The prompt now says **only
  "saque" is a serve** and nothing else is. (The deterministic parser was
  already right, which is the shape of this whole feature: the model tier adds
  reach, and the deterministic tier is the one that does not need supervising.)
- **A preset whose NAME names another stroke used to win on the numbers.** The
  matcher is geometric - type, spin, speed, height, drop - and two rally presets
  can be a few hundredths of the score apart while being different shots.
  "haceme diez tops cortos al revés" (a topspin loop) matched "Fast drive", and
  the panel's chip then contradicted the step label printed under it ("Loop top
  ..."). `roleFromName()` (aiTerms.js) reads a stroke out of a preset name in
  either language from the parser's own vocabulary, and `nameRoleDistance()` is
  a fifth weighted term: 0 when the name agrees, 1 when it names another
  stroke, and **neutral when it names none** - so a renamed library still
  matches geometrically, and this can never become a lookup.

**The reply is capped at the SOURCE, not only at the speaker.** `plainForSpeech()`
removed the markdown; `shortReply()` then keeps the first 260 characters,
which is the part the complaint was actually about - a table of a drill that is
already rendered in full three lines above it, plus a menu of next steps. It
cuts on a sentence boundary where there is one, and on a word boundary where
there is not, because a spoken reply that stops mid-word is the failure this
exists to prevent.

**And a qualified name in a file that imports names is a runtime error nobody
sees.** `V.shortReply(...)` in `aiUi.js` - which imports `shortReply` - threw
on EVERY model reply and the turn was swallowed, and the suite stayed green
because no test drove the model path with a text response through that line.
The model tier is the one place a typo costs everything and shows nothing.

**Editing a precached file means bumping `VERSION`, even for a comment.** The
service worker serves `aiUi.js` out of the precache, so a UI change is
invisible until the cache name moves - which looks exactly like the change not
working. Check `caches.keys()` before believing the browser is running your
code.

**The cap is applied to the STREAMING PREVIEW too, and that was the whole
miss.** The reply is painted as it arrives, so capping only the final text
left the user watching a markdown table being drawn row by row - and then, a
moment later, a short bubble. Both halves of the complaint were true at once,
and the long one was the live preview. The suite checks every prefix of a long
reply, not only the finished one, because "the end is capped" and "what you
watched being drawn is capped" are different promises.

Two traps in that regex, both found by the suite: **`\s?!`
is not "space then ! or ?"** - the `?` binds to `\s` as a quantifier and the
branch only ever matched `!`, so every question mark was invisible; and **no
digits**, or "1. Probarlo" reads as a sentence and the cut lands inside the
numbered menu instead of before it.

### Voice

**The microphone records when a voice model is configured, and listens when one
is not** - the opposite of what this used to do, when the browser won whenever
it existed and the voice slot was a stored key that nothing called. Two
conditions, and the second is the one that bites:

- The voice slot must be **detached** (`voice.mode === 'own'`) with its own
  model. It defaults to `follow-text`, and `resolveVoiceSlot()` then returns
  the *text* slot - so "is a voice model configured" is true for anybody who
  ever configured a chat model. Routing on that POSTs audio to a model that
  answers in text: a baffling failure for someone who set up a key to talk to
  the assistant, and worse than useless because it silently replaces a working
  free microphone with a bill. A chat model cannot transcribe, and only the
  user knows which one can.
- The browser must be able to record at all.

**The wake word cannot coexist with the API microphone, and the UI says so.**
Browser recognition runs continuously and raises an event on a phrase; a clip
is recorded on demand. There is no event to hang a wake word on. The toggle is
disabled with the reason in the row, and the setting itself is kept, so
detaching the voice model brings it straight back.

**The gesture is hold-to-talk OR two taps, and neither can send an empty
clip.** A press shorter than `MIN_HOLD_MS` (300) does not stop the recording -
it counts as a tap, the clip keeps going, and the next tap ends it. Without
that, a quick flick started and stopped a recording inside one gesture, before
`MediaRecorder` produced any data, and the endpoint received an empty body.
Sliding off the button is a **cancel**, not a release: a recording whose end the
user cannot reach is worse than one they abandoned.

The clock is a seam (`setNowFactory`). `performance.now()` is the obvious way to
measure a press and the wrong way to test one - under `--virtual-time-budget`
timers fire immediately and the clock barely moves, so every gesture reads as a
flick and the gesture is untestable at all.

The transcription prompt is seeded with `voicePhrases()` - the same seeding the
browser recogniser gets - which is the biggest accuracy win for exactly the
words a general-purpose transcriber gets wrong.

Speech OUT stays on `speechSynthesis` and reports `none` for the API path,
because there is no API TTS here, OpenRouter is not a speech service, and the
browser voice is free and works offline. A path that does not exist is reported
as absent rather than offered.

**A spoken reply can be stopped, because for a long time it could not.** A
model turn may run to 150 seconds and `speechSynthesis` talks until it is
finished, so the only interrupt was starting to listen - which in the API path
means starting a *recording*. `stopAi()` covers all three timers at once (the
speech, the in-flight turn, an open recording), and the `#ai-stop` control
appears whenever any of them is running. Two rules make it honest:

- **`speaking` is set on the `speak()` call, not on `onstart`.** Some engines
  fire `onstart` late, and a cancelled utterance may never fire it at all. Since
  `speaking` is what puts the stop control on screen, waiting meant a reply the
  user could not interrupt was also one they could not see they could not
  interrupt.
- **`speak()` takes an `onDone` callback that re-renders.** Speech has no
  length the panel knows about, so without it the control either never appears
  or appears forever - and a button that outlives the thing it stops teaches
  you that buttons here lie.

Browser `SpeechRecognition` is the fallback path (Chrome and Safari only, **not
Baseline, not Firefox** - and Chrome's engine is cloud-backed, so it does not
work offline, which is the opposite of everything else here). `phrases` is
seeded with the app's own vocabulary, which is the single biggest accuracy win
for exactly the words that trip it up. `speechSynthesis` for replies, with
barge-in: starting to talk cancels the answer mid-sentence.

**Neither the MCP browser nor headless Chrome has a microphone**, so the panel
*always* has a text field - not a send button that expands - and the recognition
object is built through one seam, `setRecognitionFactory()`. A microphone you
can miss is a microphone that gets abandoned. Live voice gets tested by a person,
on a phone, with real keys.

### The wake word, and why the screen lock is not a separate feature

`holdScreenLock()` and the wake word are the same feature. **Chrome suspends
`SpeechRecognition` when the page is hidden or the screen locks**, so a wake
word in a page with no screen lock is dead about fifteen seconds after you stop
touching it - which is exactly how long a phone takes to dim at a table. So:

- **The lock is taken while the panel is open and given back the moment it
  closes.** An app that leaves a phone awake by itself is a flat battery.
- **The lock is released BY the browser** whenever the page is hidden, so
  holding it is not a one-shot: `js/screenLock.js` re-acquires on
  `visibilitychange`. Without that it works exactly once.
- **Turning the lock off turns the wake word off with it**, and the settings
  copy says so rather than letting somebody wonder.

**A running drill holds the same lock, under its own owner.** The machinery
lives in `js/screenLock.js` and `holdScreenLock(owner, wants)` holds the lock
while ANY owner wants it (`ai`, `run`), releasing only when the last one lets
go. One shared boolean was the trap: the panel closing used to release the lock
held by a drill that was still playing. A drill is a bounded hold - it ends with
the last ball or with PARAR - which is what makes this the same promise rather
than the flat-battery case. It is not a nicety: a phone propped on a chair dims
in 15-30 s, and a hidden page also throttles the one-second clock Time mode runs
on, so the drill overruns its own timer while nobody is looking.

Rules that have bitten people before:

- **A test that swaps the fake `navigator.wakeLock` must let the real request
  settle first.** `acquireScreenLock()` shares ONE in-flight request, so a real
  `request('screen')` started by an earlier `openAiView()` (about a second of
  virtual time) was still pending when the suite installed the fake: the next
  open returned the old promise, the fake's `request` was never called, and
  `held` was false at the assertion. It failed roughly once in ten runs.
  `tests/integration.html` awaits `LOCK.acquireScreenLock()` and then
  `LOCK.releaseScreenLock()` before defining the fake - no sleep, no guessing.
- **Arming is a tap, and the state is visible in words.** One tap means "the
  microphone is open from now on"; tapping again closes it. Anything that makes
  you re-trigger the wake word by hand is not a wake word. An armed mic that is
  only signalled by a blinking icon is a mic somebody does not know is live, so
  there is a line of text under the composer saying so.
- **A wake phrase matches only at the START.** A wake word that fires mid
  sentence answers to *"dame un nova al medio"*. `matchWakePhrase()` is a pure
  function precisely so this is testable exhaustively without a microphone.
- **Match the phrase BEFORE stripping fillers, not after.** `hey` is both a
  filler *and* the first word of the shipped phrase "hey nova", so a
  strip-then-match matcher silently degraded every "hey nova" to "nova" and the
  specific phrase could never fire. Filler stripping is the fallback, capped at
  two words.
- **The remainder is handed back as the ORIGINAL tokens, not the folded ones.**
  Folding is lossy, and the transcript is the user's own words: returning
  "saque al reves" for something said as "saque al revés" is a small lie about
  what was heard.
- **The engine ending a session is the NORMAL path, not an error path.** Chrome
  stops continuous recognition on its own after a pause, so `arm()` restarts it
  on every `onend`. A permission refusal is the one case that disarms instead.
- **A wake word on its own means "I am here", not "do something"** - it is
  acknowledged and the assistant waits, rather than compiling an empty drill.

### AI drills count toward the training history

Yes, deliberately. A session is one robot connection and every drill folds into
it; a draft played from the panel goes through the same `noteSessionDrill()` a
saved drill does. Excluding it would make the history a lie about what you
actually did. `startSequence()` is what made this possible - it is the
in-memory entry point the assistant calls, and `startDrillSequence()` is now a
thin wrapper over it.

## The account and cloud backup

`js/account.js` and `js/sync.js`, the `Account & backup` group in Settings, and
`v2/callback.html`. The accounts belong to [tenisdemesa.ar](https://tenisdemesa.ar)
— they are the site's own `users` table, reused, not a second account system
living inside a PWA.

**The rule that governs all of it: signing in is optional and gates nothing.**
Not a drill, not the editor, not Bluetooth, not Tier 0. A user who never signs
in loses the backup and nothing else, and the copy on that group must never
imply otherwise. If a change ever makes an account required to use the app, it
has broken the property the whole thing is for.

The group's copy says that out loud, in both languages: `account.signInDesc`
starts with "Optional: the app works without an account" / "Opcional: la app
funciona sin cuenta" and warns that it takes you to tenisdemesa.ar and brings
you back, because tapping Sign in is otherwise a silent jump to a tournament
site. `account.signedOutShort` is "No account" / "Sin cuenta", **not "no
session"**: in this app a session is one robot connection, and the note would
read as "you have not trained". The backup button says "Back up" / "Respaldar",
not `action.save` — this screen also saves settings. `account.restoreConfirm`
names everything the bundle replaces (drills, presets, history, language and
theme) and says what is lost, and `restoreDone` does not report a key count:
`applyBundle()` writes storage keys, and "13 things" was never a number a user
could act on. The restore description carries `danger-text`, matching the
reset rows it sits beside.

### Why a redirect and not a password box

The app is a static PWA on `nova.tenisdemesa.ar`; the accounts are on
`tenisdemesa.ar`. Shipping a password field to a client to POST to somebody
else's login endpoint is how credentials end up somewhere they should not be.
So sign-in is a redirect to the site's own login — which it already has, Google
included — and the site hands back a one-time code:

1. `startSignIn()` mints a PKCE verifier into `sessionStorage` and navigates to
   `/api/nova/auth/start` with the **challenge**.
2. That endpoint uses the site's existing session, or bounces through `/login`
   first, and redirects to `callback.html?code=…&state=…`.
3. `completeSignIn()` exchanges code + verifier for a token pair.

**The verifier never leaves the device**, so an intercepted redirect URL is not
a login. `state` is compared against the copy stored in step 1 and consumed
either way, so a callback this browser did not start is refused and a replayed
one cannot be reused. `callback.html` is standalone — it imports
`js/account.js` and nothing else, and carries its own copy of two strings
rather than pulling in the dictionary, because it is a one-shot handoff.

### The worker must not swallow the callback

`callback.html` and `converter.html` are **documents in their own right**, not
routes into the app. Every other navigation is answered with the app shell,
because the app is a single document — `/`, `/index.html` and `/settings` are
the same page. Handing one of these two the shell sends the user into the drill
list instead.

This shipped broken and it cost the whole sign-in: the authorization code came
back, the browser arrived at `/callback.html?code=…`, the worker answered with
`index.html`, and the code was never redeemed. It reads like a server fault
because the server did everything right — the user just landed on a perfectly
working app. `converter.html` was broken the same way for as long as it has
existed and nobody noticed, which is the better argument for fixing it.

Three things about it are easy to get wrong again:

- **Match the last path segment, not the whole path.** `/callback.html` exactly
  meant that any prefix at all — the `/v2/` the tests run under, or a
  subdirectory someone self-hosted into — served the shell again. The suite
  caught that one, because the harness sees `/v2/callback.html`.
- **Cloudflare Pages strips `.html` and 308s to `/callback`**, so the worker has
  to recognise the extensionless URL too. It preserves the query string, so the
  code survives the hop.
- **The callback IS precached**, network-first with a cache fallback. Being in
  the list only matters with no signal, where rendering “signing you in…” and
  failing is better than a browser error page. It used to be deliberately
  excluded on the grounds that a sign-in needs the network — true, and not a
  reason to withhold the offline rendering.

`tools/sw-probe.mjs` is what proves this. It drives a real browser and the real
worker over CDP and reports what each URL actually rendered; the integration
suite runs the same worker against a fake CacheStorage, which is faster but
cannot tell you that a page came back as the wrong document.

### The API never gets the AI key

`collectBundle()` walks `SYNC_KEYS`, a fixed list, and
`applyBundle()` writes only keys on that list. That is the whole safety
argument, and it is why it must never become "upload everything in
`localStorage`": `nova_ai_config` holds a BYOK API key that is by definition
never sent to us. `LOCAL_ONLY_KEYS` restates the excluded keys next to it so
the pairing is visible, and `tests/account.test.mjs` fails if the key ever
appears in a bundle.

The same test pins the second invariant: a restore is a server response and is
treated as hostile — it cannot write a key the app does not know about, and it
does not *delete* one the backup did not carry, because an older backup
restoring onto a newer app would otherwise quietly reset what the newer
version added.

**A restore reloads the page, and that is not laziness.** The drill lists, the
preset library and the stats totals are all read from `localStorage` once at
start-up and held in memory; writing the values back without reloading restores
the data and leaves the screen showing what was there before.

### Why the sync is not a sync

Last write wins, one opaque blob per user. A real merge would need the server to
understand the drill format, and that format is a compatibility surface this
app owns and versions by itself. The server bounds the payload size and checks
it is an object; it does not re-implement the app's normalisers, which would
drift out of step with the format they normalise.

## Translations

English and Spanish. **No i18n library** — `js/i18n.js` is ~200 lines, because
the rule at the top of this file forbids npm and a build step, and an app you
download and host anywhere cannot carry a toolchain.

Three ways to reach a string:

| Where | How |
| --- | --- |
| `index.html` | `<span data-i18n="menu.settings">Settings</span>` |
| attributes | `data-i18n-attr="placeholder:preset.name;aria-label:a11y.back"` |
| code | `showToast(t('toast.drillDeleted'))` |

`applyI18n()` walks the first two; it runs in `main.js` before anything else
renders, and again on every `locale-changed`. The English text stays in
`index.html` so the page reads correctly even if the module never loads.

**The app's name is written in four places and nothing ties them together:**
`app.title` in *both* dictionaries, the `<title>` fallback text in
`index.html`, `manifest.webmanifest`'s `name`, and `settings.foot`. Change one
and the app is called something different in the tab, under its own icon, and
in its About box — so the suite asserts they all agree. `short_name` and the
`apple-mobile-web-app-title` are deliberately *not* the full name: a launcher
truncates them around 12 characters. The name is a brand, so it is identical
in `en.js` and `es.js` and must not be translated.

**`js/locales/en.js` is the source of truth for the key set.** A value is a
string, or `{one, other}` for anything that counts — English and Spanish share
the `n === 1` rule, so one split covers both. `t('key', { n, name })` fills
`{name}` holes and picks the plural form.

Rules that have bitten people before:

- **`t()` never throws.** A missing key falls back to English, then to the key
  itself, and warns once. A half-translated build must degrade to English
  words, not to a blank button.
- **`js/locales/es.js` must carry exactly the keys `en.js` has.** The
  integration suite walks both and fails the build on a gap. This is the whole
  point: a partial translation would otherwise ship silently.
- **Adding a locale file means editing `PRECACHE` in `sw.js` too**, or it 404s
  the first time the phone loses signal. The import-graph check catches it.
- **The `window.setLang` / `window.t` bindings are guarded by
  `typeof window !== 'undefined'`.** That guard is load-bearing:
  `tests/presets.test.mjs` imports `presets.js` under bare Node, and
  `presets.js` reaches `i18n.js` through `describePreset()`.
- **`switching language only redraws what is open.** `setLang()` fires
  `locale-changed`; `main.js` owns the drill list and connection card, and
  `settingsUi.js`, `statsUi.js`, `editor.js` and `presetUi.js` each listen for
  themselves. `editor.js` in particular is a `<div>`-heavy screen that stays
  open across the change.

### What is deliberately NOT translated

**Stored user data.** Drill names, preset names, preset axis labels and share
codes all round-trip through `localStorage`, the CSV export and the
share-code server. Translating them would make a file exported in Spanish
unreadable in English and would mean migrating data already on devices. So the
data stays as the user typed it and only the chrome around it moves. Two places
that needed care:

- **Factory drill keys are storage** — they are the `custom_drills` object
  keys and the `Set` column of the shared CSV. `drillDisplayName()` composes
  the *label* from tokens (`push(b)` → `Saque (Rev.)`) and returns custom keys
  verbatim. `ui.js`, `editor.js` and `statsUi.js` each used to have their own
  copy of this; they now share the one in `i18n.js`, which is why switching
  language re-labels all three at once. The suite asserts the English output
  is byte-for-byte what it always was, for all 34 factory drills.
- **Preset axis labels are stored inside the preset.** `standardPlacements()`
  and `standardDepths()` still write the canonical English `BH` / `Center` /
  `FH`, and `axisLabel()` translates them **for the read-only chips only** —
  never for the axis `<input>`, which writes back to the model on `oninput`
  and would otherwise rewrite a user's saved label to "Rev." on first
  keystroke.
- **The eight shipped presets are named in English and that is storage.**
  `presetDisplayName()` returns `t('preset.builtin.<id>')` for a `builtIn`
  preset whose name is still the shipped one, and the stored name otherwise.
  Cards, chips and toasts use it; the name `<input>`, the exports,
  `describePreset()` and the assistant matching do not. A renamed built-in
  falls through to the user's name, because the name no longer matches what
  shipped.

**The language picker is in Settings**, not the hamburger menu, for the same
reason themes are: it is a setting, not a mid-session action. The first visit
picks the language from `navigator.languages`; any later choice is stored in
`nova_lang` and always wins, so a trip through an English browser cannot undo
it.

### One word per concept

The Spanish is **rioplatense voseo** — "tocá", "elegí", "probá", "acá" — and it
uses one word for each concept. A new string that reaches for a synonym is a
bug even when the synonym is correct Spanish: the app is read at a table, and
nobody should have to work out that "posición" and "lateral" are one axis.

| Concept | Spanish | Not |
| --- | --- | --- |
| drill | **ejercicio** | drill, rutina |
| ball | **pelota** | bola (Peninsular, and it means other things) |
| serve | **saque** | — |
| backspin | **cortado** / **corte** | backspin |
| topspin | **top** | liftado |
| sidespin | **efecto lateral** | sidespin, sideways, "lateral" alone |
| forehand stroke | **drive** | golpe (any hit), derecha (a side) |
| the two sides | **revés** / **derecha** | BH / FH |
| the ball's lateral axis | **lateral** | drop, posición |
| the robot's square | **posición del robot** / `Pos {n}` | — |
| depth | **profundidad** | — |
| difficulty | **dificultad**, **estrellas** | nivel |
| drill sets | **Personal A/B/C** | banco, a bare letter |
| one pass through the sequence (the run unit) | **ronda** | serie, vuelta |
| a block separated by a rest (the run header) | **serie** | ronda |
| settings | **Ajustes** | configuración |
| here | **acá** | aquí |

Three consequences that are easy to undo by accident:

- **The Spanish factory label carries a space before the side token**
  (`drill.side.b` is `" (Rev.)"`, so `push(b)` reads "Saque (Rev.)") and
  `drill.stroke.drive` is "Drive", not "Golpe". The English tokens must stay
  byte-for-byte, because the suite pins all 34 labels.
- **"Serie" is the SET, "ronda" is the round.** The run screen prints both at
  once (the unit under the count and `Serie 1/3` in the header), so they cannot
  share a word: `run.unitSeries` is `rondas` in Spanish, `run.setsLabel` and
  `run.setsDone` keep "serie". English was already `rounds` vs `sets`, and the
  suite pins the pair.
- **The spin capsule says TOP / CORTE in Spanish** (`unit.back`), while the
  stored ball type is still `'back'`: "BACK" reads as "atrás". So does
  everything that PRINTS a rotation: `describePreset()`'s sheet line and the
  assistant's per-step numbers both go through `t('unit.' + type)` now, and
  `presets.js` carries no display string of its own.

A label that grows costs layout, and the failure is silent. `Personal A` needs
70px in the 64px tab a 320px phone gives it, which is why `.tab-btn` drops to
0.7rem with 2px of padding below 360px; "Pelota 1 de 20" plus its switch no
longer fitted the editor card's header, so `.group-title` wraps instead of
letting the switch paint over the "D" of "Dispersión". Both were measured at
320, not guessed. The same arithmetic is why the narrow-screen rule that
tightens the field-header tracking must name **both** `.field-header label` and
`.field-header .field-label`: when the ball card became a `<label>` the header's
text became a `<span>`, and a selector that names only the element that no
longer exists is a rule that silently stops applying - "Velocidad" spills its
card and "Efecto ≤6" wraps at 320px in Spanish. `tools/check-app.mjs` measures
it, and names the offending field.

The assistant reads **"corte" as the push stroke**, not only as a rotation (see
the header of `js/aiTerms.js`): a bare "corte al revés" is a backspin push, and
the same depth-word rule still turns "corte corto" into a serve (`cortes
cortos`, `cortes largos` and `cortes fuertes` too - the plural adjectives are
read, the role follows the one rule).

## The screens, and what each tap does

The app is used one-handed at a table, so every screen has one obvious primary
action and everything else is one deliberate step behind it. That is the rule
the layout below is built on, not decoration.

- **Main screen.** A compact status row (dot, state, Connect) and a collapsed
  `<details>` holding the run settings. The summary line always states the next
  run (`Pos 8 · ★★ · Reps 10 · Pause 0.0s`) so the card is never a mystery box,
  and `updateSetupSummary()` redraws it after an edit or a language switch. From
  ~500px up it keeps its `.setup-title`; below that the title would leave the
  line 215px for a 265px string, so it is visually hidden and survives as the
  summary's `aria-label` — the values are the part that has to be readable. The
  settings used to be permanently open and pushed the first drill below the
  fold on every visit.
- **Tabs.** Two rows: the three factory groups, then Custom A/B/C and IA. Seven
  items in a 3x3 grid left two holes; this costs ~96px instead of ~220px and
  keeps every name on screen. The per-tab dot-grid icons went with the grid:
  seven copies of the same decoration were not an affordance.
- **A drill row.** Play disc = run it (the only control that needs a robot, so
  it is the only thing that dims when disconnected; tapping it while
  disconnected connects first and then plays - see "One tap to a drill"). Row
  body = run it too, or edit it when the user chose that in Settings → Drills -
  see "What a tap on a row does". Pencil = edit it. Grip = reorder, on every device.
  A custom set also carries a "+" at the end of its list to create a drill, and
  an empty set says what that "+" is for instead of showing a lone plus.
- **The ball editor.** One card per step: a header (number against the cap,
  on/off, scatter) and a body with rotation, six fields, their `− / +` pairs and
  two controls - `Test`, and one `⋯` that holds Variant, Duplicate, Save as
  preset and Delete. The colours are the semantic ones only: amber top, blue
  back, danger ink for destructive text. It used to be five separately coloured
  buttons per ball (a blue clone, a red delete, a filled star) beside the six
  fields, which is what made the screen read as a control panel rather than a
  form. See "The editor card" below for what each of those does.
- **Preset sheet.** Inserting closes the sheet, so the balls that just arrived
  are visible. Leaving it open hid the result behind the thing that produced it.
  The three insert modes stay on every card (single, variants, sequence) and are
  checked by the suite; only Sequence is filled, because it is the default.

## The run screen

`#run-overlay` is the only screen a player uses from two metres away, with a
paddle in one hand, so it is built for that: a header with the drill name, the
star level and `Pos N`; a `clamp()`-sized number with a unit word under it; and a
state line big enough to read without walking over. Every label there is
`>= 0.95rem` for that reason, and in landscape (`max-height: 500px`) the layout
becomes two columns - number left, buttons right - because the old card measured
434px tall in a 430px viewport.

**The units are honest, not decoration.** In reps mode the number counts
repetitions of the whole sequence, not balls: one step of a five-ball drill is
five balls and one "round". Time mode is `mm:ss`, and the end card shows the
number of balls the robot actually reported throwing.

**"Round" and "set" are two numbers on the screen at once, and Spanish said the
same word for both.** The unit under the count is `run.unitSeries` and the
header's `Serie 1/3` is `run.setsLabel`, so "40 SERIES" over "Serie 1/3" read as
one quantity written two ways. English was always `round`/`rounds`, and the
Spanish unit is now **`rondas`** - a set stays a *serie*, because that is the
block the rest separates and the word the setup already uses (`Cantidad`,
`Series`, `Descanso`). Do not "fix" this by renaming the set.

**The states are classes on `#run-ui`** (`run-countdown`, `run-running`,
`run-paused`, `run-rest`, `run-finished`, `run-lost`), and the CSS decides which
controls exist. Paused is a state, not a caption: the ring dims, the label says
EN PAUSA, and SEGUIR becomes the filled primary while PARAR drops to secondary -
a paused drill used to look exactly like a running one two metres away. `PARAR`
is present whenever there is anything to stop, and `stopRun()` always closes the
overlay.

**A finished run stays on screen.** It used to vanish on the last ball, leaving
no LISTO, no count and no way to go again. `startSequence()` snapshots
`{steps, label, key, random, stars, mode, reps, time, pause, sets, rest}`; REPEAT
replays that snapshot through `startSequence()` (not `startDrillSequence()`,
because an AI draft has no key), and `stopRun()` deliberately does **not** clear
it. The snapshot is the rehearsal: stars and the series are read once at the
start. **The robot square, the mirror and the table trim are not** - they are
facts about the table the phone is standing at, so REPEAT re-reads them (a tap on
a square changes the next run, and REPEAT is a next run); the header's `Pos N`
re-reads them too, so the badge and the balls cannot disagree.
`activeDrillParams` is cleared when the last ball is played so
`isDrillRunning()` is honest while the card is up - `aiUi.js` disables its Play
button on it, and re-enables it on the `run-state-changed` event `setRunState()`
dispatches, because the panel sits under the overlay and nothing else tells it
the run ended.

**A link drop keeps the finished card's numbers.** `loseRun()` accepts
`finished` and turns the card terminal - a REPEAT there would count down and send
nothing into a dead link - but it no longer blanks it: the ball total, its unit
and the "N series" line are what the card is for, and the run really did send
those balls. Any other state still shows the dash, because there is no total to
keep.

**Series with rest are their own state.** `js/sets.js` turns `{sets, rest}` into
the segments a run plays - work, rest, work, ... - and the last set has no rest
after it, because a rest after the final ball is a drill that will not end. The
rest is `run-rest`, not a flavour of running: the robot is not fed, PAUSE is
hidden (there is nothing to pause), and the only controls are SEGUIR YA and
PARAR. PARAR ends the whole run, never just the rest - a mis-tap that only
skipped the rest resumes feeding after the player has walked away. The rest
number is the same `clamp()`-sized count as a round, with "DESCANSO"/"REST"
above it and "Serie 2 de 3 a continuación" under it; the header says which set
is playing, and the finished card says the ball total and "3 series".

Three things about that state are easy to undo:

- **SEGUIR YA is the secondary control, not a second primary.** It used to be a
  mint fill stacked on PARAR's red one, two full-width primaries that read as a
  choice between two alarms - and a rest is not a decision: the number is the
  instruction. SKIP REST is now the outline treatment CERRAR uses; PARAR keeps
  the running state's danger fill and doubled size, because stopping is the one
  thing you may have to do in a hurry.
- **The empty ring paints nothing.** The progress arc is the WORK clock and is
  set to the full 565 offset during a rest, but `stroke-linecap: round` still
  paints one round dot for a zero-length dash - a stray mint pixel above the
  count. `.run-rest .progress` is `visibility: hidden` for that reason.
- **A rest fits a 320x568 dialog.** The card is capped at 90vh, which is 511px
  there, and the rest state needed 537: the bottom of PARAR was cut by the
  dialog's own edge, and the tooling could not see it because "nothing past the
  viewport" ignores anything inside a scroller. `@media (max-height: 640px)`
  trims the ring (its clamp is height-aware - at 320 `52vw` is 166px and used
  to lose to a 190px floor) and the padding around it. **No label shrinks**:
  the 0.95rem floor is the reason the ring gives way instead.

**The countdown length is a preference, 0..5 seconds (default 4).** Settings →
Training's stepper writes `nova_training_prefs.countdown`; `startSequence()`
reads it for every run (drill, REPEAT, AI draft) and passes it to the ring via
`--countdown-duration` (`.run-countdown .progress`). The 3-2-1 ticks stay. A
countdown of 0 still enters `countdown` synchronously and then calls
`beginDrillExecution()` immediately - no interval and no 800 ms `GO` wait - so
`js/recent.js` still records the drill on the countdown → running transition.

**The finished card can carry a session-goal line.** With a goal set and a
known `activeMs`, `#run-goal` shows "12 of 30 min" / "12 de 30 min" (one short
line, `>= 0.95rem`); it is hidden in every other state, especially the rest
card, which has no spare height. `paintRunGoal()` reads the session after
`trainingClock` has banked the final stretch.

**The Bluetooth remote key is opt-in.** `js/remote.js` listens on `document` in
capture phase; `main.js` wires it to the runner's exported functions. Off by
default, and with the setting off or neither the run overlay nor Settings on
screen the key is untouched (no preventDefault). It matches `F9` /
`MediaPlayPause` (keyCode 120 / 179 only when `key` is empty or
`Unidentified`), ignores `e.repeat` and events within 150 ms, maps one press to
start-now / pause-resume / skip-rest / repeat (nothing on lost), and a second
press within 600 ms to `stopRun()`. While Settings is open and the toggle is
on, the key only shows "Remote detected" / "Control detectado".

**The robot is fed in packets, and the common case is one gapless packet.**
`js/packets.js` is the pure wire format: a `0x81` packet has mode 1 (play a
repetition count 1..255) or mode 3 (endless) and up to **9** ball entries; a
`0x84` replaces the balls for the next repetition; a 4-byte `80 01 00 0N` is
stop/pause/continue. When pause is 0 and the drill has at most 9 active steps:

- **reps mode** sends one `0x81` mode 1 with `min(255, rounds left)`; a run
  longer than 255 continues with another packet on DONE.
- **time mode** sends one `0x81` mode 3 endless; the set/finish stop ends it.
- **a static drill** (no random order with >1 step, no step with >1 variant, no
  scatter) lets the robot repeat the packet. **A dynamic drill** sends `0x84`
  with a freshly drawn round (fresh shuffle, variants, scatter) after the last
  ball of each repetition - the report's packet-cumulative count reaching the
  sum of that round's ball reps (minimum 1) - except after the packet's last
  repetition. `drawRound()` is the one round-drawing function, still through
  `playbackBall()`/`activePlayback` and the scatter walk.

**Everything else plays one packet per round, or splits the round.** Pause > 0
uses one packet per round and corrects the configured pause by the measured
last-report-to-DONE delay (clamped 0..400 ms, default 100) + 100 ms, never below
0. More than 9 active steps are **not refused**: `splitPackets()` splits each
round into consecutive packets of at most 9, as even as possible (`10 -> 5+5`,
`19 -> 7+6+6`), each sent on the previous DONE with no added pause; the
configured pause still applies only between rounds. These drills are not
gapless (the robot restarts each packet) and that is accepted. The editor keeps
its 20-step cap; its Test drill uses the same builder and split, never counts
in the statistics or starts/ends a run, and is abandoned if a run starts, the
link drops, or another test begins. More than 9 active balls in the editor show
one quiet line (`editor.packetLimit`, not a tooltip) saying the robot takes 9 at
a time; adding/removing/toggling rebuilds the card list with it, field edits
leave it and its node untouched.

**Pause is native, and a stop has its own DONE.** PAUSE while a packet is in
flight sends `80 01 00 02`; RESUME sends `80 01 00 03` and nothing is replayed
or recounted. Between packets only the app timer stops; RESUME sends the next
packet. A DONE arriving while paused is remembered and processed on RESUME. A
stop sent while a packet was in flight is answered by a MSG_DONE: that DONE is
swallowed inside a ~1.5 s window so it can never end or advance the next
packet, and a new packet wanted inside the window (skip rest, quick REPEAT +
START NOW) waits for it, max 1.2 s, before sending. Ball reports arriving in
that window for the stopped packet still count.

**Ball counts come from reports, not from what was queued.** Every 11-byte ball
report carries the packet-cumulative throw count and the 0-based repetition
index in the packet. `handleBallReport()` adds the count delta to
`appStats.balls`, `ballsPlayed` and `noteSessionBalls()`, updates the footer,
and redraws a finished card if a late report lands; the remaining-rounds number,
`run.unitSeries` and the ring follow the reported repetition index. The old
up-front `balls.length` count is gone. If DONE arrives for a packet with zero
reports, its planned throws are counted instead (each ball's reps, minimum 1,
times the packet's repetitions), so a DONE-only robot never ends on 0 balls. If
a gapless packet gets no report for ~10 s of active time (paused time does not
count; `setReportTimeout()` is the seam), the connection is marked "no reports"
(resets on ready), the packet is stopped, and the run continues one packet per
round; the stopped packet's stop DONE is swallowed.

**A rest only falls on a packet boundary.** The robot owns the repetitions
inside one packet, so "rest after 20 balls" is really "rest after the rounds in
`Count`": the app stops sending and waits, and `Count` is the granularity. With
a gapless packet a reps set is one packet (up to 255 rounds), so its rest comes
after that packet's DONE; time mode ends its endless (or per-round) packet with
a stop at the work→rest boundary, never during the rest itself. A split drill
finishes the round's last packet before the pause/rest. The rest countdown does
not drive the progress ring: a ring draining over a rest is exactly what a
finished drill looks like. The screen lock stays held through the rest; only
`stopRun()` gives it back.

A run of sets is **one** drill in the training history (`noteSessionDrill()`
fires once, in `beginDrillExecution()`, not per set) with every set's balls
counted. REPEAT replays all the sets with the same rest.

**A dropped link is terminal, not frozen.** `bluetooth.js` dispatches
`robot-link-lost` from `onDisconnect()` when the teardown was not expected, and
`runner.js` listens: timers stop, the overlay says "Se cortó la conexión con el
robot", and only CERRAR is offered. It is an event and not an import because
`bluetooth.js` already imports `runner.js`. `stopRun()` sends the stop packet
only when there is a write channel and catches the rejection, because
`sendPacket()` rejects with no link - that used to surface as an uncaught
promise on every stop. The send queue is self-healing for the same reason: a
rejected chain used to poison every later packet.

**The countdown skip is a visible control.** "EMPEZAR YA / START NOW" sits in the
overlay. It used to be an invisible tap on the number that started the robot,
which is exactly the sort of tap somebody discovers by accident. It only works
during the countdown (`runState === 'countdown'`), so it cannot restart a
finished card. **Nothing binds a tap on `#run-display`**: the binding outlived
the doc that said it was gone, and the suite now fails if `main.js` grows one
back.

**The header names the level that played, and for a factory drill that is not
`stars`.** A factory level is a hand-tuned stored ball, so `resolveDrillLevel()`
promises `stars: 1` for it by contract - and the header printed `activeStars`,
so a drill started at ★★ played level 2 and said "★". `startSequence()` takes a
separate `level` (defaulting to `stars`, which is right for a custom or AI drill,
where the level IS the star modifier) and `startDrillSequence()` passes
`resolved.stars > 1 ? resolved.stars : resolved.level`. The snapshot carries it,
so REPEAT does not downgrade the badge either.

**The countdown ring is a CSS animation, not a transition.** It used to be set
from `requestAnimationFrame` - offset 0, then a 4s transition to 565 - and it
never ran: the overlay was `display: none` in the before-change style, and a
transition does not start on an element that was not rendered. The ring jumped
straight to empty and sat there for four seconds, then snapped full when the
work clock began. `.run-countdown .progress { animation: ring-drain 4s linear
forwards }` starts with the state itself, so the first frame is a FULL ring
(the work clock also starts full, which is why it drains rather than fills).
`tests/integration.html` pins the animation name; the motion was measured in a
browser.

**A dimmed number still has to be readable.** Paused and lost dim the RING
(`.countdown-circle svg { opacity }`), not the whole circle: `opacity: .5` on
the circle dimmed `#run-display` with it, to 2.25:1 paused and 1.89:1 lost - both
below large text's 3:1, on the one screen that is read from two metres away. The
number uses `--text-dim` (3.36:1 on `--surface`), dimmer than running's
`--primary` and legible.

**A toast moves out of the overlay's way.** `#toast` is z-index 300 and was
pinned near the bottom, which is exactly where PAUSA, PARAR and CERRAR are: at
320x568 the "Desconectado" toast covered the bottom 8px of CERRAR. It is
`#run-overlay.open ~ #toast { top: 14px; bottom: auto }` - a sibling rule, so
**`#toast` must stay AFTER `#run-overlay` in `index.html`**, and it moves a toast
that was already on screen when the overlay opened (a failed Connect, then a
drill started inside the toast's 2.5s). A class toggled in `showToast()` cannot
do that: it decides before the overlay exists.

### Cues, and the screen staying awake

`js/cue.js` is Web Audio oscillators and nothing else: ticks on 3-2-1, a higher
go, a two-tone at the end, and a rest start with the same ticks over its last
three seconds. No audio files, so there is nothing to precache; one shared
`AudioContext`, created and resumed on the play tap (`primeCues()` in
`startSequence()`), because the beats happen seconds later when the gesture is
gone. `navigator.vibrate` is optional (Android; Web Bluetooth already excludes
iOS). **Every path fails silently** - headless Chrome is one of the devices this
has to survive - and both channels skip while `speechSynthesis.speaking`, so a
cue never lands under the assistant's voice.

Preferences are `nova_training_prefs`
`{ sound, vibrate, countdown, goalMin, remote }`, read and normalised in
`js/trainingPrefs.js` and re-exported through `js/cue.js`. Local only: it
describes this phone, not the training, so it is deliberately not in
`SYNC_KEYS` - a backup restored onto another device should not turn somebody's
sound on or change their countdown. The `goalReached()` cue is three rising
tones + a longer buzz, gated by the same sound/vibrate switches.

The screen lock this screen takes is covered in the wake-word section above:
owner `run`, held from the countdown until the overlay closes.

## The main screen: three surfaces, three weights

The screen a user lands on has one job - get to a drill - and the layout now
says so. It used to open with a connection card about 300px tall (one Connect
button, a level picker, a reps/time switch and three number fields, all
permanently open) above seven tabs in a 3x3 grid, so the first drill started
more than half a page down. Measured on a 430x932 phone, the drill list began
at ~650px; it now begins at ~300px.

- **The connection row is one row.** A state dot, the word for the state, and
  the Connect/Disconnect button. `updateDrillButtonStates()` drives all three
  from `bleState`; the dot is `aria-hidden` because the words say the same
  thing and colour alone is not a state.
- **Run settings live in a native `<details>`.** The summary is a sentence -
  `Pos 8 · ★★ · Reps 10 · Pause 0.0s`, or `Pos 8 · ★★ · 3×10 reps · Rest 45s`
  once there is more than one set - rebuilt by `updateSetupSummary()` in
  `main.js` on `input`, on `change` and on `locale-changed`, so a collapsed row
  never describes the last run. **It reads the fields through the same clamp the
  change handler writes back** (`normalizeRunSetup()`), because the alternative
  is a row that promises the typed `9s` while the blur rewrites the field to
  `5.0` and the run plays 5. The pause gives up its slot to the rest when sets
  are on: all three do not fit at 375px (~55 characters in the values'
  monospace), and the rest is the one that changes the shape of the session. At
  320px the longest form (`10×200 reps · Desc. 300s`) wraps to two lines, which
  the row allows - it never ellipsises a value. Each label is glued to its
  number with a non-breaking space, so the narrowest phone wraps a whole value
  instead of splitting "Pausa" from "0.0s". Native `<details>` again: keyboard
  support, the open state in the accessibility tree, and no listener to keep
  working.
  The panel has the nine-square **robot position** grid, the **left-handed
  mirror** and the **table trim** (two 44px steppers), the **difficulty
  stars** (a radiogroup of real buttons, with a one-line hint), the
  **reps/time** switch (also real buttons, same radio shape) and the two
  number rows: Count/Time + Pause, then **Series + Rest**. Each pill is itself
  the `<label>` (`<label class="control-pill" for="input-reps">`), so a tap
  anywhere on it focuses the field, and the number inside is 44px tall; the pill
  walked its vertical padding down to 2px to pay for that, because Count, Pause,
  Sets and Rest were 24px targets - the shortest in the app, on the screen a
  thumb uses one-handed at the table. The rest field is
  not shown at all while there is a single set - a rest after the only set is
  not a rest - and the hint under it says a set is the Count above, because the
  robot's own repetitions are per packet and that is the granularity a rest can
  have. `#grp-difficulty` is deliberately never hidden for the custom and IA
  tabs: for those drills it is the modifier applied at playback, not a stored
  factory level. See "Robot position", "Difficulty stars", "Playback
  modifiers" and "The run screen" above. The mirror and the trim sit under the
  grid rather than after the stars because they are the same kind of thing as
  the square - where and how the robot plays, not how hard - and the stars'
  hint check in the suite is scoped to `#grp-difficulty` so a second
  `.setup-hint` above it cannot answer for it.
- **The tabs are two rows: three factory drills, then four user categories.**
  Seven pills in a 3x3 grid left two holes and cost ~220px; the two-row strip
  is ~96px and every cell is used. The seven identical dot icons are gone -
  they were decoration duplicated seven times, and the label was always doing
  the work. They are a real tablist: `<button role="tab" aria-selected
  aria-controls>` inside `role="tablist"`, 44px tall, one roving tab stop, and
  the arrow keys/Home/End move within the strip. `switchTab()` owns
  `aria-selected`; a tab that does not say it is selected is a tab strip only a
  sighted user can read.
- **The "Drill Selection" row carries the ★ filter.** Favourites is a
  cross-category view, **not an eighth tab** - the 3+4 strip is deliberate and
  an eighth cell would leave a hole. The toggle is `aria-pressed`; while it is
  on, no tab claims to be selected and the label says "Favorites". That label is
  the one node whose text depends on state, so `data-i18n` is on it only while
  the list is unfiltered: `applyI18n()` then owns the first paint (a Spanish
  phone must not open on "Drill Selection"), and it cannot relabel a filtered
  list.
- **The hamburger and the menu rows are buttons.** `aria-expanded`, `aria-
  controls="theme-menu"`, an `aria-label`; `ui.js` watches `#theme-menu`'s class
  with a MutationObserver rather than trusting the four call sites that close
  the menu (two of them are in `state.js`) to keep the attribute honest. The
  dropdown is still **inside** the sticky header - see Conventions.
- **A drill row is play, name, edit.** The green disc is a real `<button>`
  (`handleDrillClick`). Two small chips can follow the
  ball count in the row's meta line: **"Last"** for the drill just played (it
  used to be a 6px dot painted at `right: 12px`, which is exactly where the
  pencil sits, so it read as a green blob on the edit glyph) and **★** for a
  favourite. Both are words/glyphs rather than colour alone, which is what
  survives 2m and colour blindness. The body of the row is
  another `<button>` that starts the drill as well, and the pencil beside it is a
  third one that opens the editor. This is the fix for "a tap starts a drill and
  I cannot get to the editor": both actions have a visible control. Rows are containers
  rather than buttons, because a button cannot contain a button. The name wraps
  to as many as three lines rather than ellipsising: combined drills differ in
  their LAST stroke, so on a phone the ellipsis made several rows read the same.

### What a tap on a row does

`nova_drill_tap` (`getDrillTap()` in `state.js`), the first row of Settings →
Drills. `play` is the default: mid-session, starting is the only action anybody
wants, and a tap that misses the disc must not open the editor. `edit` makes the
body open the editor and leaves only the disc to start it. The default was
`edit` for a while and a player complained. Rules:

- **The hold is a shortcut, never the only way in.** In `play` a 500ms press
  opens the editor, and the pencil is a real 44px button with a 22px glyph beside
  the body. In `edit` it is only a mark, because the body is already the editor.
  A long press nobody is told about is how editing got lost the first time.
- **The click that ends a hold is swallowed**, or it would start the robot
  behind the editor it just opened. The flag is reset on `pointerdown`, and a
  keyboard click (`detail === 0`) is never swallowed.
- **`wireRowBody()` is the one implementation**, for ordinary, favourite and AI
  rows alike. It travels in a backup: it is a habit, not a fact about the phone.

### Reordering, and the grip

`js/rowDrag.js`, on Pointer Events. It replaced HTML5 drag-and-drop, whose grip
was hidden behind `@media (hover: none)`, so phones had no way to reorder at all.

- **A finger has to rest 150ms before it drags.** The grips are the column a
  right thumb scrolls with; `touch-action: none` would turn those scrolls into
  silent reorders. It is `pan-y`, plus a non-passive `touchmove` that holds the
  page still once the drag has started.
- **The dragged row is never re-inserted; its neighbours move around it.**
  `insertBefore()` on an attached node drops the pointer capture and the focus.
- **Dropping a custom drill on another set's tab moves it** (`moveDrillToSet()`).
  That mints a new key, so it dispatches `drill-renamed` like a rename does, and
  so does moving an AI drill into a set - both used to lose the favourite.
- The grip is a button and Up/Down move the row, because a drag is not
  something a keyboard can do.

### One tap to a drill, and one to reconnect

Pressing ▶ with no robot used to be a dead end: a toast, then Connect, then the
system picker, then ▶ again - three taps and a dialog for the first ball of
every session. The play disc is a user gesture, which is exactly what
`connectDevice()` needs, so `handleDrillClick()` (in `ui.js`, bound to
`window` by `main.js`) spends the tap bringing the link up and remembers the
drill it was for. `connection-changed` starts that drill when the handshake
finishes.

- **The pending drill is deliberately forgettable**: replaced by another play
  tap, dropped on a failed or cancelled connection, dropped on a disconnect, and
  dropped after `PENDING_MS` (120s, `setPendingStartTimeout()` is the seam).
  A drill that starts by itself ten minutes later is a robot firing a ball at
  somebody who left the table - and the row's "starting" state has to come back
  off with it, or a failed connect leaves a row looking like it is running.
- **It lives in `ui.js`, not `main.js`.** A `window.*` handler cannot be driven
  by the suite without booting the whole app (and `main.js` registers the
  service worker, which under `--virtual-time-budget` never settles when it
  succeeds). `main.js` only binds it.
- **Web Bluetooth is checked before the tap does anything.** Every iOS browser
  lacks it; "Pick your robot…" for a picker that cannot open is a dead spinner.
  The same guard is at the top of `connectDevice()`.

**Reconnect skips the picker.** `nova_last_robot` remembers the device **id**
once the handshake completes - not when the device was picked, because a device
that never authorised is not a robot to reconnect to. `connectDevice()` then
tries `navigator.bluetooth.getDevices()` and `gatt.connect()` on that device
before it ever opens the picker; `watchAdvertisements()` is called when it
exists and raced against `ADVERTISE_WAIT`, but it only ever *shortens* the wait
(a robot that is already connected is not advertising, so not hearing it is not
evidence it is off).

Three rules, all of which are "fall through to the picker, never to an error":

- no `getDevices` API, no stored id, or a device the browser no longer has →
  the picker, immediately.
- the remembered device fails to connect (off, out of range, held by another
  tab) → the picker, not a failure toast. `linkDevice()` therefore returns its
  error instead of reporting it; only the picked device's failure is fatal.
- the whole attempt is inside the existing GATT/handshake watchdogs, so a
  remembered robot that hangs ends where it always did.

### The editor card

A ball card is a form with one toolbar, not five coloured buttons:

- the ball header carries `Ball 3 of 20` (`MAX_STEPS_PER_DRILL`, which is a
  warning and not a cap — the `+` is deliberately uncapped), the active switch
  and (single-variant steps only) scatter;
- the body is the six fields in the same order as always - speed, spin,
  height, drop, bpm, reps - and the tests index them, so **do not reorder
  them**;
- each field is a card you can tap anywhere on. The card **is** the `<label>`,
  wrapping its number, so a tap on the padding or the hint focuses the input
  natively; it used to be a `div[onclick]`, which was a click-only affordance
  and invisible to a keyboard and a screen reader. Anything interactive — the
  input, the steppers — keeps its own behaviour, and the number carries an
  explicit `aria-label` because the card's text also holds the range hint.
  The ball title above the cards is a real `<button>` too: it is the only way
  to rename a custom drill, and `disabled` when the drill is a factory one;
- the toolbar is `Test` plus one `⋯` list holding Variant, Duplicate, Save as
  preset and Delete. There is no second blue, no filled red delete and no
  inline red field for backspin: rotation is stated by the TOP/BACK capsule,
  which is the only place in the card where colour means something. Delete
  keeps `--danger-ink` as text, never a filled block.

Rules that have bitten people before:

- **The `− / +` are `<button>`s, never extra `<input>`s.** `.editor-field
  input` is indexed by position (2 = height, 3 = drop) by the suite and the
  order is the order coaches read. They take their step, floor and ceiling from
  the input's own `step`/`min`/`max` and then call the same handler typing
  does, so a stepper cannot walk past `maxSpinFor()` or out of `-50..100`. They
  are also the only way to reach a negative height on a phone, whose decimal
  keypad has no minus.
- **A drop or scatter edit patches the controls that depend on it; it never
  re-renders.** `change` fires during the blur that precedes the next tap, so
  the old `renderEditor()` replaced the DOM under the user's finger: the tap
  was swallowed, focus fell to `<body>` and the list jumped to the top.
  Speed → spin already worked this way and is the model to copy: set the
  dependent control's `max`/`value` in place. `renderEditor()` is for
  structural changes only.
- **The `⋯` menu's direction is decided when it opens** (`onBallMenuToggle`),
  from the menu's measured height against the `#editor-body` scrollport. It was
  upward-only, so a card near the top of the scrollport opened 186px of menu
  entirely above the visible area, with no hit-test point in it. Opening one
  closes the others, a tap outside closes it, and Escape closes it through the
  single handler above. **Choosing the bigger side is not enough when neither
  side fits**: at 320px the scrollport is ~261px and the list is 194px, so a
  toolbar low in the card opens down and the fourth action ("Eliminar") lands
  outside the only scroller that could bring it back - unreachable, not merely
  cut. The handler therefore scrolls `#editor-body` by the overflow (clamped by
  the browser at both ends) after it picks a direction. `scrollIntoView` is not
  a substitute: `block: 'nearest'` on a rect outside the scrollport is a no-op
  for the amount that matters, and the amount has to be exact.
- **A menu action that re-renders restores the focus** to the same step's `⋯`
  summary (or to the card a handler names), and `scrollIntoView`s it when the
  step is new. Without that a keyboard or switch-access user was dropped on
  `<body>`, outside the modal.
- **`Test drill` is the drill you are about to play.** It goes through
  `stepsForTest()`, which draws one variant per step at random and applies the
  same Fisher-Yates shuffle the runner does when the order toggle is on
  (`runner.js`, `drawRound`). It used to fire variant 1 in stored order,
  which proved the one thing the user already knew. The order toggle is called
  `Random order` / `Orden aleatorio` because the variants are random either
  way; its checkbox is visually hidden, not `display:none`, or it would leave
  the tab order. A Test longer than 9 steps splits with `packets.js` and sends
  the next packet on DONE; the quiet `#editor-ball-limit-note` line appears
  above 9 active balls (rebuilt on add/remove/toggle, not on field edits).
- **Both Test controls are disabled without a robot and the reason is a line of
  text** (`editor.connectToTest`), not a title: the per-ball one already was
  disabled, the footer one used to answer with a toast, and a dim button on a
  phone explains nothing. `updateEditorConnection()` drives all three from
  `bleState`.
- **Both Test controls walk the scatter**, through one helper (`walkedScatter()`
  in `editor.js`), after `ballForRobot()`. The single-ball Test used to fire the
  nominal drop, so the one control that shows you ONE ball was the one control
  that never showed you the scatter - the ball you test is the ball you get.
  (`runner.js` repeats the same walk inline; it is the same arithmetic, and
  unifying it is a change to that file's chain.)
- **The × asks before discarding.** `editorDirty` is set by every edit and
  cleared by `openEditor`/`closeEditor`; `requestCloseEditor()` is what the ×
  calls, and `closeEditor()` stays the unconditional primitive that Save,
  Delete and the tests use. Deleting a ball is the opposite trade — immediate,
  with a `Bola eliminada · Deshacer` toast (`showToast(text, { label, onClick })`,
  the only action the toast carries).
- **The Undo belongs to the drill it was deleted from.** The toast outlives the
  editor, and `tempDrillData` is a module variable every `openEditor()` replaces:
  the closure used to splice into whatever drill was open when it was tapped, so
  delete → close → open a factory drill → Undo inserted the ball into that
  factory drill. It captures the key and the array, refuses unless both are
  still the same, and `closeEditor()` removes the action entirely (the text
  stays - the ball really was deleted).
- **Save never throws on a record that is gone.** `currentDrills` is the
  editor's whole model, so a key with no record means the drill no longer
  exists; `saveDrillChanges()` says so and closes instead of dying on
  `currentDrills[key].random` with no toast.
- **A rename dispatches `drill-renamed` `{from, to}`.** The key is storage and a
  rename mints a new one, so anything holding the old key has to be told; the
  favourite is the only thing that does. `drills-updated` carries
  `{removed: key}` on a delete for the same reason.

The modal footer is still four controls because they are four different jobs,
but only Save is filled; Delete is a borderless red glyph and Test drill is an
outline. At 365px and below Save takes its own full-width row: in Spanish the
four `nowrap` labels pushed `Guardar` 41px past the edge of a 320px screen,
where `.modal`'s `overflow: hidden` clipped it unreachably.

**Inserting a preset closes the sheet.** It used to stay open on top of the
editor, so the balls you had just added were behind it and the insert looked
like it had done nothing. The listener is in `editor.js` (the `preset-insert`
event) rather than `presetUi.js`: the editor owns the outcome.

## Favourites

`js/favourites.js` + `nova_favourites`: a star in the editor header, and a ★
toggle in the "Drill Selection" row that swaps the list for a cross-category
favourites view.

- **A list of keys, in its own storage key.** Not a `custom-ia`-style set inside
  `custom_data`, for the same reason AI drills are not: `importCustomDrills()`
  rebuilds `custom_data` from scratch, so anything kept there is one CSV import
  away from deletion - including one the user just exported. A key also means a
  favourite follows the drill when it is edited.
- **Never in the shared drill CSV.** That column set is a frozen compatibility
  surface, and "I like this" is not a property of a ball.
- **Hostile input, and nothing throws.** A hand-edited, truncated or non-array
  value reads as "no favourites"; a full `localStorage` costs the favourite and
  nothing else. `tests/favourites.test.mjs` pins this - a favourite is the
  smallest thing the app keeps, and it must never cost somebody their drills.
- **Unknown keys are skipped when rendering, never deleted on read.** The drill
  can come back (a restore, a re-import), and a list that prunes itself cannot
  survive one. Keys are compared, never interpolated into a selector.
- **A rename moves the favourite; a delete retires it.** Both events come from
  `editor.js` (`drill-renamed` and `drills-updated` with `{removed}`) because
  this module cannot import the editor. Without the first, the star stayed on
  the dead key: the renamed drill was missing from the Favourites view while its
  editor showed a lit star, and tapping it wrote the ghost back. A key that no
  longer resolves is still kept for a restore - only an explicit delete prunes,
  and `removed` is a key or an array of them (`ui.js`'s bulk "clear the IA
  category" deletes every AI drill in one event).
- **Every row with a key is marked as the one that ran.** The favourites view
  does not empty the tab views, so a favourite drill has TWO `.btn-drill` rows
  and the hidden one comes first in document order. `updateLastPlayedHighlight()`
  and `startDrill()` mark all of them: only one can be visible, and taking the
  first match left the visible row as the only row in the app that never showed
  it ran.
- **The star re-resolves on `drills-updated`.** The editor title is the only
  handle this module has on the open drill, and a rename changes it.
- **The 201st favourite is refused, not stored and trimmed on reload.** `read()`
  caps at `MAX` (200) in insertion order, so accepting one more meant the newest
  was the one that disappeared next time - after a toast said it was added.
  `toggleFavourite()` returns `null` and the caller explains the limit.
- **The editor does not know the star exists.** `favourites.js` resolves the
  open drill from the title the editor already renders (`drillDisplayName(key)`,
  or the custom name) using the `drill-editor-state` event, and hides the star
  when a title resolves to two drills. That is why the editor module is
  untouched, and why a drill whose title nobody can tell apart does not get a
  star that might hit the wrong one.
- **AI drills work too.** Their owning store is `nova_ai_drills`, so a favourite
  row opens them by borrowing the same scratch `currentDrills` copy the
  assistant's panel makes, and plays them through `window.playAiDrill`.
- **The star is `--primary`, not `--spin-top`.** Amber means topspin everywhere
  else in the editor; a gold star next to a blue BACK capsule reads as a
  rotation setting.

## Recently played

`js/recent.js` + `nova_recent_drills`: the sibling of Favourites, reached from
a clock toggle next to the ★ in the "Drill Selection" row. It swaps the list
for a cross-category view, newest first, holding at most 20 drill keys with no
duplicates. It is not an eighth tab, the two filters are mutually exclusive,
picking a tab leaves either view, and while one is on no tab claims to be
selected and the row label says "Recently played" / "Jugados recién" (with the
same `data-i18n` handling Favourites documents).

- **A list of keys, stored like favourites.** `read()` treats malformed,
  truncated or non-array storage as empty and never throws; a full
  `localStorage` costs only this list. Unknown keys are skipped at render, never
  pruned on read; a rename (`drill-renamed`) moves the key in place and a delete
  (`drills-updated` with `removed`, a key or an array) drops it. The key is
  local-only: it is in `LOCAL_ONLY_KEYS` in `sync.js` and pinned by
  `tests/account.test.mjs`, and the drill CSV is unchanged.
- **Recorded when the run really starts playing.** `recent.js` listens to
  `run-state-changed`: the first `running` after a `countdown` records the key.
  A countdown cancelled with STOP therefore records nothing, and pausing,
  resuming or starting the next set after a rest does not record it again.
  `state.js`'s `setLastPlayed()` dispatches `last-played-set` just before a
  keyed run enters countdown; a draft with no key never calls it, so it records
  nothing. `runner.js` is not involved and needs no knowledge of this module.
- **Rows are shared with favourites.** `ui.js` draws both filtered lists with
  one renderer (`renderSpecialList()` -> `createButton()`): play disc, name,
  ball count, pencil, ★ chip, "Last" chip and AI drills through `openDrill()`,
  without the reorder grip. The visible list is not reordered while the run
  overlay is open; it refreshes when the run closes (`closed`).
- **Empty state:** one sentence saying the drills you play will show up here.

## Design

The visual system is [tenisdemesa.ar](https://tenisdemesa.ar)'s, so the app
and the site that introduces it read as one thing. A dark, low-chroma shell
with one bright neon accent, DM Sans for the interface and JetBrains Mono for
anything numeric, and micro-labels at ~10px uppercase with wide tracking.

`css/style.css` is the only stylesheet and it is hand-written. There is no
preprocessor, so a theme is a block of declarations and nothing else:

| Token | What it is |
| --- | --- |
| `--bg` / `--surface` / `--card-bg` / `--input-bg` | the four dark surfaces |
| `--text` / `--text-light` | body copy, muted labels |
| `--text-dim` | de-emphasised text that still has to be read (3.36:1 on `--surface`) |
| `--border` | the hairline everything is divided by |
| `--control-line` | the boundary of a control whose outline *is* its affordance |
| `--primary` | the neon accent, and the theme's identity |
| `--accent-fill` / `--accent-line` | the "this one is on" pill |
| `--on-accent` | text that sits **on** `--primary` or `--danger` |
| `--danger` / `--danger-ink` | destructive fill, and destructive text |
| `--spin-top` / `--spin-back` | topspin is amber, backspin is blue, in every theme |

Rules that have bitten people before:

- **All four themes are dark now**, and they share every neutral; only
  `--primary`, `--accent-fill` and `--accent-line` differ. The **ids** are
  unchanged (`standard`, `ocean`, `forest`, `night`) so a stored
  `nova_theme_pref` still resolves — the *look* changed, the key did not.
- **`--primary` and `--danger` are fills, not text colours.** Text on them is
  `--on-accent`, a near-black. White is 3.9:1 on the danger red, so a white
  label on a red button fails AA without looking wrong. This replaces the old
  note that `--danger` "falls under 4.5:1 as text in three of the four
  themes", which is now true of all four.
- **De-emphasis is a colour, not `opacity` on a container.** `opacity: .5` on
  `.countdown-circle` dimmed the number inside it along with the ring and took
  `#run-display` to 2.25:1 (paused) and 1.89:1 (lost), and `#run-unit` with it.
  `--text-dim` exists for exactly that "still has to be read" case; the ring
  dims on its own via `.countdown-circle svg`. `tools/a11y-audit.mjs` measures
  through opacity, so it saw it; the suite could not.
- **Never hardcode a colour in JS.** A hex in a template string pins one
  theme's value and silently stops following the other three. That is how
  topspin rendered blue in every theme for a while: `editor.js` and
  `presetUi.js` each wrote an inline `background` that disagreed with the
  stylesheet, and the inline one won. Colour the control from CSS
  (`.sc-opt:first-child` / `:last-child`) and let the template emit classes.
  `settingsUi.js`'s `THEMES` swatches are the one deliberate exception — they
  are a *picture* of a theme, not a themed value.
- **`--control-line` is not `--border`, and the difference is measurable.**
  `--border` is a divider (1.24:1 on `--surface`); a control whose *only* cue
  is its outline needs 3:1 (WCAG 1.4.11), so `#5e6e75` gives 3.15:1 on
  `--surface`, 3.38 on `--card-bg` and 3.44 on `--input-bg`. It is
  theme-independent, like the other neutrals, and it is for **inputs, the
  robot grid, the stars, the mode/tab switches, the rotation capsule, the
  theme cards and toggle tracks** — the controls that were 1.09–1.42:1 and
  therefore invisible rectangles. **Do not put it on labelled buttons**
  (`.btn-modal`, `.btn-action`, `.settings-btn`, …): their text names them,
  and a 3:1 outline on every button turns the app into a wireframe. A selected
  option is `border-color: var(--primary)`, not `--accent-line`: the accent
  at 1.45–1.92:1 was a state you could not see.
- **A closed modal is hidden with `visibility: hidden`, not opacity.** Opacity
  leaves the whole subtree in the keyboard tab order and the accessibility
  tree — 57 controls across the closed overlays were tabbable, Enter activated
  invisible buttons, and Tab could lose focus for a dozen presses. The
  transition is `opacity .25s, visibility 0s linear .25s` on the closed state
  and `visibility` with no delay on `.open`, so the fade-out survives and the
  fade-in does not start from an invisible box. This is the whole mechanism;
  there is no JS and no `inert`, so a modal closed by a class removal, by
  `closeEditor()` or by a stray Escape is hidden the same way.
- **No `outline: none` on a focus state, anywhere.** Five field rules
  overrode the global `:focus-visible` ring and Count/Pause replaced it with
  nothing at all. Fields also get a plain `:focus` ring, not only
  `:focus-visible`: Chrome's heuristic covers text inputs but not `number`
  ones, and nearly every field here is a number.
- **No text below 10px.** The micro-label floor is `0.65rem` (10.4px). The
  suite fails the build on any preset-UI text under 10px, and the app is read
  at a table.
- **`body` carries `text-rendering: geometricPrecision`, and it is about the
  micro-copy.** At `auto`, Blink rounds each glyph's raster origin to a whole
  device pixel while the advances stay fractional, so at 10.4px the space
  between two letters alternates between nothing and more than half an
  x-height: measured at DPR 4, "Dónde" rendered with gaps of 4/1/9/3 device px,
  and the screenshots read "Dón de es tá", "n orm al", "vis to des de".
  `geometricPrecision` is Blink's unhinted, subpixel-positioned mode - the same
  string measures exactly the same width (359px in both), and the gaps become
  5/5/5/5. Raising the size does not fix it on its own (12px `auto` was still
  3/5/6/8), which is why this is one inherited declaration and not a font-size
  change. The small type looks very slightly softer for it, which is the trade.
- **The setup panel's explanations are `0.75rem`, not the 0.65rem floor.** The
  position hint and every `.setup-hint` (mirror, calibration, stars, sets) are
  sentences that explain a control, read from where the phone is propped a
  metre or two away - not captions you already know the meaning of. The
  micro-label floor is for the labels. The panel grows by 15px at 320 and 30px
  at 375 and still does not overflow horizontally (`scrollWidth ===
  clientWidth` at both).
- **A control with no text is named by `aria-label`, not by `title`.** A
  tooltip does not exist on a phone. The × (`modal-close`) is a real
  `<button>`; the editor title is one too (it is the only way to rename a
  custom drill, and it was a `div[onclick]`), with `disabled` set for a
  factory drill whose name is storage.
- **No `div[onclick]` control is left in the app**, and the suite scans
  `index.html` and the editor/preset/settings/UI templates for one. The ball
  field card is a `<label>` wrapping its number, so tapping anywhere on the
  card focuses the field without a click-only handler; the segmented switches
  and the modal category pickers are `role="radio"` buttons whose
  `aria-checked` follows the `.active` class.
- **Every field is named programmatically** — a `<label for>` + `id`, or an
  `aria-label` where there is no visible label (the preset axis rows, the
  preset name). A sibling `<label>` with no `for` is not a name: it announces
  "edit text, blank" and does not focus the field when tapped.
- **Every × in a modal is a real `<button class="modal-close">`.** They were
  `<div tabIndex="-1">`s of 20×22px, which made the only way out of the editor
  without saving invisible to a keyboard and to a screen reader. 40×40 with a
  translated `aria-label` (`data-i18n-attr="aria-label:action.close"`); the
  glyph stays small, the hit area does not. A `<button>` is also the only way
  the suite's 40px sweep can see the control at all.
- **44px is the floor for a control a thumb uses at the table**, 40px for
  Settings chrome that has no room (`.modal-close`, `.settings-back`,
  `.btn-connect`). The ball toggle, the reorder grip (`.btn-swap`), the
  scatter field, the editor title, the preset edit/axis-delete buttons, the
  editor header share/favourite icons and every modal footer button are 44.
  The ball header wraps below ~350px rather than letting the 44px switch
  overlap the word "Dispersión".
- **The suite re-checks contrast in all four themes** for the preset and
  statistics screens, and pins `--control-line` at ≥3:1 on every surface in
  all four. It also enforces 32px minimum tap targets in the preset UI and
  40px in Statistics. Changes elsewhere are checked by the metrics audit
  (`scratchpad/swarm/metrics/audit.mjs`), not by the build.

**Fonts are self-hosted under `fonts/`** — four `woff2` subsets, DM Sans and
JetBrains Mono, latin and latin-ext, both SIL OFL 1.1. They are committed and
precached by `sw.js` rather than pulled from a CDN because the whole point of
this app is working with no signal, and a webfont that only arrives over the
network falls back to the system stack at exactly the wrong moment. Adding a
weight means adding a file to `PRECACHE` too.

`converter.html` is standalone and has no `data-theme`, so it carries the
`standard` palette inline rather than reading `css/style.css`. It is a copy,
not a shared import — if you change a token, change it there too.

## Installing (PWA)

The app installs to the home screen and runs offline. Four files, and the
rules that go with them:

- `manifest.webmanifest`, `sw.js`, `icons/` and `js/pwa.js`. `js/pwa.js`
  registers the worker and owns the Install row that `settingsUi.js` renders;
  it imports nothing from the app, so the test page can load it on its own.
- **The worker is at the site root, the module is not.** `js/pwa.js` resolves
  it with `new URL('../sw.js', import.meta.url)`. A relative `'./sw.js'` looks
  right in `index.html` and silently looks for `/tests/sw.js` the moment
  anything in a subdirectory imports it.
- **`PRECACHE` in `sw.js` is a hand-maintained list and the integration suite
  walks the real import graph to check it.** This is the one that bites: a
  module missing from the list installs perfectly, opens perfectly, and then
  fails the first time the phone loses signal. Adding `js/foo.js` and
  importing it anywhere turns the check red until you add it. It has already
  caught `js/pwa.js` once.
- **Every path in the manifest is relative** (`./`, `icons/...`). The app is
  published under a path prefix, and an absolute `start_url` would launch the
  installed app at the domain root and 404.

Cross-origin requests are never answered or cached - `js/cloud.js` and
`js/account.js` both point at `tenisdemesa.ar`, and a cached "code not found"
is worse than none.

`sw.js` self-updates: `VERSION` is the cache name, so a deploy installs a whole
new shell, `skipWaiting()` + `clients.claim()` mean it reaches an open page
rather than sitting in the waiting state until every tab is closed. Bump
`VERSION` by hand; nothing generates it.

### Testing the PWA, and two things that will waste an hour

A **real registration cannot be tested in the headless suite**: under
`--virtual-time-budget` a *successful* registration never settles and the page
hangs, while a failed one rejects immediately. (It is the virtual clock, not
headless - over CDP against a real browser the same worker activates,
precaches the whole shell, and the app boots with the network switched off.) So
`tests/integration.html` evaluates the real `sw.js` through `new Function` with
a fake `self`/`caches`/`Request`/`fetch` and drives its own `install`,
`activate` and `fetch` handlers. That covers the logic; the browser half is
what happens the first time anyone opens the app.

Two more headless traps in the same file, both of which hang rather than fail:

- `img.decode()` and `createImageBitmap()` never settle. Use an `img.onload`
  promise and draw that to a canvas.
- A navigation `Request` cannot be constructed - `mode: 'navigate'` is reserved
  for the browser - so the fake passes a plain `{method, mode, url}` as
  `event.request`.

The maskable icon is checked for real, by reading its pixels: a launcher may
crop 10% off every edge, so the artwork has to stay inside the middle 80% of
the canvas or it gets cut in half on a real home screen. That check finds
artwork by **brightness**, not by hue, and it has to stay that way. It used to
skip any pixel whose blue or green was low, which was a way of saying "not the
orange ball" and only held while the ball was the one warm thing on the icon -
redraw the mark in the same family with a different accent and its warm half
counts as background, and the check keeps passing while measuring nothing.

### The icon

`icons/icon.svg` and `icons/icon-maskable.svg` are the **sources**; the PNGs are
committed and regenerated with `tools/make-icons.sh` (ImageMagick with the
librsvg delegate, because its own MSVG renderer flattens the gradients). The
two SVGs carry the same `<defs>` and the same artwork group, and **an edit to
one is an edit to the other** - only the wrapper differs: `icon.svg` is
full-bleed and untransformed, the maskable wraps the mark in
`translate(256 256) scale(0.75) translate(-256 -256)` with the glow inside the
scale so it stays behind the ball.

The mark is tenisdemesa.ar's *style* - the dark low-chroma ground, one neon
accent, monoline round caps, one warm counter-colour - and not its picture.
A table in perspective with a net, and an amber ball leaving it on a dashed
mint trajectory. The table surface is a dark fill so the far edge, net and
near edge read as one object instead of three floating bars. Things that are
load-bearing rather than taste:

- **A double hyphen inside an XML comment is a parse error**, so no CSS token
  (`--primary`) can be named in a comment. rsvg fails with no useful line.
- **The ball has one diagonal seam, not two parallel strokes and not a ring.**
  Two short straight lines read as scratches; a centred downward arc reads as
  a smile at every size. The diagonal on the lower-right face is the one that
  reads as a ping pong ball at 32px.
- **`pathLength="100"` on the trail is arithmetic, not decoration.** With
  `stroke-dasharray="14 8"` the last dash finishes at the ball no matter how
  long the cubic really is. The old fixed `stroke-dashoffset` had to be
  recomputed by hand every time the path moved; this cannot drift.
- **The maskable's scale is bounded by the near table bar, not the ball.** Its
  corners are the furthest point of anything drawn. At `scale(0.75)` the
  measured extent is ~76% of the radius, inside the 80% the suite enforces;
  `0.80` overshot at ~83%. The suite says so out loud.


## Conventions

- **ES modules with relative paths, no extensions issue, no aliases.**
- **Handlers are exposed on `window`** because `index.html` uses inline
  `onclick="..."`. Keep new handlers consistent with their neighbours.
- **Cross-module talk goes through `CustomEvent`s on `document`**, not direct
  imports. `presetUi.js` and `editor.js` are deliberately decoupled this way
  (`preset-insert`, `drill-editor-state`, `presets-updated`, `drills-updated`,
  `connection-changed`, `stats-updated`, `run-state-changed`) — keep it that way
  rather than adding an import cycle.
- **Storage keys**: `custom_drills`, `custom_data`, `drill_order`,
  `user_defaults`, `nova_stats`, `nova_theme_pref`, `nova_last_played`,
  `nova_ball_presets`, `nova_sessions`, `nova_active_session`, `nova_lang`,
  `nova_ai_drills`, `nova_ai_config`, `nova_robot_square`, `nova_run_setup`,
  `nova_calibration`, `nova_training_prefs`, `nova_favourites`,
  `nova_last_robot`, `nova_drill_tap`, `nova_recent_drills`, plus the account
  trio `nova_account`, `nova_last_sync`, `nova_api_base`.
  `nova_robot_position` is the pre-renumbering square: read once, converted to
  `nova_robot_square`, then removed — see "Robot position".
  `nova_favourites` travels in a backup (it is user content); `nova_last_robot`
  is a Bluetooth device id and stays on the phone - `LOCAL_ONLY_KEYS` in
  `sync.js` says so, and `tests/account.test.mjs` pins it.
  `nova_recent_drills` is local-only too: recent play history belongs to THIS
  phone, not to the backup, and `tests/account.test.mjs` pins that as well.
  `nova_calibration` is the table trim and stays on the phone too: it corrects
  THIS table with THIS robot head — see "Playback modifiers".
  `factoryReset()` wipes all of them (it calls `localStorage.clear()`; the key
  list here is documentation, not a second implementation).
  `nova_api_base` is developer-only — there is no UI that writes it.
  `nova_training_prefs` is `{ sound, vibrate, countdown, goalMin, remote }`;
  local-only on purpose — see "The run screen" — and is pinned by
  `tests/account.test.mjs`, like the square.
- **Styling**: CSS custom properties (`--primary`, `--surface`, `--danger`,
  …) so all four themes work for free. Never hardcode a colour in JS — see
  Design for the tokens and the rules behind them.
- **Modals** all share `.modal-overlay` at `z-index: 200`; a nested modal must
  appear **later in `index.html`** to stack on top. Toasts are `z-index: 300`.
  A closed overlay is `visibility: hidden` and not merely transparent — see
  Design.
- **`#theme-menu` lives INSIDE `<header>`, and that is load-bearing.** The
  header is `position: sticky`, so it is the containing block for the
  absolutely-positioned dropdown and the menu follows the page down. It used to
  be a sibling of the header inside `.container`, which does not scroll — so
  `top: 58px` meant 58px from the top of the *document*, and scrolled down the
  menu opened ~170px above the viewport while the hamburger that opens it stayed
  on screen. Tapping it appeared to do nothing. The suite checks the real
  `index.html` for the relationship, and `tools/check-app.mjs` checks the
  geometry on the real page. Note `right: 30px` on `.theme-menu`: the header has
  a `-15px` margin and is therefore 30px wider than `.container`, and the menu
  has to be pushed back to keep its right edge on the same pixel.
- **The header title is the only thing in the flow; the two controls float.**
  The title stays genuinely centred and `.ai-open-wrap` is `position: absolute`
  over the header's right margin. Reserving a grid column for the buttons looks
  like the tidier fix and is not: `1fr auto 1fr` leaves the title 208px for
  219px of text at 430px, and 98px at 320px, so it clips at every width. The
  name therefore has a short form (`.brand-short`, below 460px) - the
  breakpoint is arithmetic, not taste: the clear space is `viewport/2 - 210px`,
  so under ~453px the full name and two 40px buttons cannot both fit. They
  overlapped by 7px on a 375px iPhone SE before this.
- **`box-sizing` is content-box here, and width + padding therefore overflows.**
  It is not global in this file, deliberately, and `.modal-overlay` already
  carries an explicit `box-sizing: border-box` with a comment saying why. The
  trap is any element with a width AND horizontal padding: it renders
  `padding` wider than it asked for, and the moment its parent is the viewport
  width the right-hand side is off-screen and unreachable. Found on a 430px
  phone, all of it invisible to `documentElement.scrollWidth` - the offending
  boxes are inside `position: fixed` overlays, which do not widen the document,
  so the document stayed an honest 430px while 32px of every settings row sat
  off screen:
  - `.settings-shell` **+32px** - Settings, Statistics and the assistant panel
  - `.about-site` **+30px** - the About box, clipped by `.modal`'s overflow
  - `#dl-code` and `#save-name` **up to 100px** - no width rule at all, so they
    took the UA default of ~20 characters, which at their inline 1.6rem and
    1.2rem font sizes is 350px and 262px inside a 255px modal
  - `.mode-switch` and `input[type=number]`, +8 and +4

  **The test that finds this class is an element RECT against the viewport**,
  per screen, in `tools/check-app.mjs` - not `scrollWidth`, which is blind to
  fixed overlays, and not a parent-relative comparison, which wrongly flags the
  full-bleed main header, which spans the viewport on purpose via negative
  margins. Twelve screens at two widths.
- **Settings is a list of `<details>` groups, not one column.** It had reached
  2.8 phone screens of 29 always-visible rows, and the AI section alone was
  sixteen flat siblings with nothing to say which four were the text model and
  which three were behaviour toggles. Each section is a native `<details>`
  with a 64px summary; **none** starts open, and each one costs exactly one row.
  Native rather than a div + class because it brings keyboard support, the open
  state in the a11y tree, and no JavaScript to keep working.
  **Nothing starting open is the end of a three-step retreat** (two groups, then
  one, then none), and every step was measured, not judged: Language stopped
  when Training pushed the opening screen to 1.11 of a 430x932 phone, and
  Appearance stopped when the Account group made it ten - 1053px of content on
  a 932px screen (`tools/check-app.mjs`, "settings lands in one screen"), so the
  last group and the footer were below the fold before the user had touched
  anything. The reason it costs nothing is the rule below: **a closed row has to
  be readable on its own**, so the answer you would have opened it for is
  already in the row - the theme by name, the language by name, "Not set up" /
  "Configured", the session count, the last backup date. With all ten closed the
  body measures 798px of 932 (0.86 screens), and the suite asserts both halves:
  no group open, and every group carrying a note.
  Two rules that are load-bearing:
  - **The open state is read from the live DOM at the START of `renderSettings`,
    not from a `toggle` listener.** `toggle` is queued as a task, so after a
    click it has not run yet when the re-render that follows synchronously
    executes - the state was always one render stale, and the group a user had
    just opened snapped shut. The suite checks this by opening a group that is
    NOT open by default; testing one of the defaults proves nothing,
    because the `open` attribute restores it either way.
  - **Every closed group carries a status note** ("8 in your library",
    "Not set up", "Ready offline"). A collapsed row you cannot read is just a
    row, and the list still has to be scannable. Drills and Data used to render
    an empty note - two blank rows among nine look like missing data, which is
    why they now say what a tap on a drill does ("Tap to edit" / "Tap to start") and
    "Erases everything" (`settings.dataNote`). The Account note shows the **last backup time**, not
    "signed in": the timestamp is what a returning user scans for, and it is
    compact (`21/11`) because the note is capped at 45% of the row.
  - **The Drills group is where a user looks for their drills**, so it carries
    Import/Export CSV rows next to Save-as-default. They call the *same*
    `exportCustomDrills()` and `#csv-input` click the hamburger does - one
    implementation, two doors - and the menu rows stay, because they are drill
    actions reached mid-session.
  - **The language row has no title.** The group is already called "Idioma";
    a row titled "Idioma" under it is the same word twice, so the row is the
    description plus the switch.
  `.settings-section-title` is deliberately NOT reused for the summary -
  `statsUi.js` uses it too, and restyling it there would be an unasked-for
  change. Pixel claims are measured in `tools/check-app.mjs`, not the suite,
  because the harness page has no `<meta name="viewport">` and its inner height
  is not a phone's.
- **The hamburger menu carries only drill actions** (download / export /
  import drills, Settings, About). Anything that is not an action you reach
  for mid-session belongs in the Settings screen (`js/settingsUi.js`), which is
  a full screen at `z-index: 150` — deliberately *below* the modals, so the
  preset sheet still opens over it. Add new settings there, not to the menu.
- `setTheme(name, { closeMenu = true })` — pass `closeMenu: false` when the
  caller is Settings, which must stay open so themes can be compared.
- **The site is linked from every place that names it**, and every one of those
  is `target="_blank" rel="noopener noreferrer"`: the About box (`.about-site`),
  the header brand (`index.html`, `.brand-link`, styled to look like plain
  heading text because it sits in the app's own header), the Settings footer
  (`footHtml()` in `settingsUi.js`, which wraps the domain inside the one
  `settings.foot` dictionary value rather than rebuilding the line — that string
  is the fourth copy of the app name and the suite checks it), and the bottom of
  `converter.html`, which is a standalone page with no way back otherwise. The
  domain is never translated; it is a domain.
- Re-rendering is done by rebuilding `innerHTML` from the model, so **every
  input must write to the model on `input`/`change`** or its value is lost on
  the next render. This bit the preset name field once already.
- `onchange` (not `oninput`) for fields where typing must not re-render, e.g.
  anything accepting `-`.

## The shared drill CSV is a compatibility surface

`exportCustomDrills()` / `importCustomDrills()` in `state.js` produce a format
other apps consume. **Do not change the column set, the order, the `;`
separator, or the `Set;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps` header.**

Ball presets deliberately have their **own** JSON/CSV format
(`js/presets.js`) and their own rows in Settings, so neither can break the
other.
`tests/integration.html` asserts the drill export is byte-for-byte what the
pre-refactor code produced — if you touch it, that check is your canary.

One intentional behaviour change: the importer now clamps the BPM column to
30-90 (it previously stored out-of-range values that the editor clamped later
anyway). In-range values round-trip exactly.

## Drill names are free text; the key and the CSV are not

A drill name is **whatever the user typed** — accents, commas, emoji. There is
no character filter on it, and there must not be one added back: the name goes
into `localStorage`, into the UI through `textContent`, and into the share
payload as JSON, all of which carry UTF-8 fine. (This was not always true. The
name field rejected anything outside `[A-Za-z0-9.\-#[]><+() ]`, so "Saque
Rápido" was refused with a toast.)

Two downstream places need a plainer string, and `asciiSlug()` in `js/utils.js`
is the only thing allowed to produce one:

| Where | Why |
| --- | --- |
| the storage key, via `drillKeyName()` | `updateLastPlayedHighlight()` interpolates the key into `.btn-drill[data-key="${key}"]`, so a `"` or `]` in it throws a `SyntaxError` on the next render — not at the point of the mistake |
| the CSV `Name` column, via `asciiSlug(drill.name, 'Drill')` | other apps split the row on `;`, and the file has only ever carried ASCII names |

Rules that have bitten people before:

- **Every place that mints a `cust_...` key goes through `drillKeyName()`** —
  create, save-as, rename, the share-code download in `main.js` and the CSV
  importer. All five take a name from outside the app (a prompt, a downloaded
  payload, another app's file), so all five are hostile by default.
- **The character class in `asciiSlug()` is the old validator's, on purpose.**
  It is what makes the export byte-for-byte unchanged for every name that was
  legal before the filter was lifted. Widening it is a compatibility change to
  a shared file, and the suite says so out loud.
- **The stored `name` is never folded.** Only the key and the CSV column are.
  A folded name that comes back through an import is the export talking, not
  the app mangling your data.

## Releasing

**Every push to `main` that changes `v2/` carries a new changelog entry.** A push
to `main` is a release: Cloudflare publishes it at once. The steps, and how to
write the lines, are in `.claude/skills/changelog/SKILL.md` - follow it whatever
agent you are, before the push.

- **`js/changelog.js` is the only place the text is written**, in both
  languages. The "What's new" screen (About), the version number (`APP_VERSION`,
  read by `footer.version` and `settings.foot`), `CHANGELOG.md` and the GitHub
  release all come from it. The version used to be typed in six places and sat
  at 2.5a through several releases.
- `CHANGELOG.md` is generated (`node tools/changelog.mjs write`) and committed;
  `tests/changelog.test.mjs` fails if the two differ.
- **`.githooks/pre-push` is the guard that matters**, because CI only runs after
  Cloudflare has published. It needs `git config core.hooksPath .githooks` once
  per clone; worktrees share it. It also refuses a push that forgot to bump
  `VERSION` in `sw.js`. CI repeats the check for GitHub merges.
- The `release` job creates the GitHub release after the tests pass.

## Deployment

The site is served by **Cloudflare Pages**, which builds from the branch
itself: **no build command**, output directory **`v2`**. Leave the build
command field blank (or `exit 0`).

**The output directory is served at the domain root.** This is the whole
reason the layout works, and it is worth knowing before anyone "helpfully"
adds a build step: Cloudflare serves what is in the output directory at the
apex, so `v2/` never appears in a URL. The service worker's scope is `/`, and
`manifest.webmanifest`'s `"./"` is correct as written. The folder name is a
repository label, not a URL segment.

**What ships is whatever is in `v2/`.** `index.html`, `css/`, `js/`, `icons/`,
`fonts/`, `manifest.webmanifest`, `sw.js` and `converter.html`. Nothing else
does, and nothing has to remember to exclude it — `tests/`, `tools/`,
`AGENTS.md`, `images/` and the sample CSV are simply not in that directory.
There is no file list anywhere to fall out of step with the repository.

Two of those files are not optional extras. Without `sw.js` and the manifest
the site still works in a tab, but it can never be installed and never opens
offline, which is most of what it is for. `fonts/` is not optional either: it
is precached, and a shipped-but-empty `fonts/` silently leaves the app on the
system font stack.

The `site` job in `.github/workflows/ci.yml` asks two questions about `v2/`
directly, because the directory *is* the artifact: every local `src=`/`href=`
in `v2/index.html` resolves inside `v2/`, and every entry in `v2/sw.js`'s
`PRECACHE` exists there. Both name the offending file and exit non-zero, so an
incomplete shell fails the build instead of shipping a site that opens fine
online and dies the first time it is offline. These were the checks the copy
script ran against its output; they got simpler when the output stopped being
a copy.

### The tests are not a deploy gate any more

Apart from the changelog hook above, they are `.github/workflows/ci.yml`, and they are the *only* thing that runs
them: Cloudflare publishes a branch that fails its tests, and nothing else in
this repository would notice. There is no build step, no bundler and no test
runner in production, so what these two commands catch is the export-format
regression, a half-translated dictionary, and a settings group that renders
empty — none of which breaks a page load, and therefore none of which
anything else would see. Keep them.

`node --test tests/*.test.mjs` (fifteen suites - the changelog, the preset engine, the playback
funnel that turns a stored ball into a packet, the wire packets/reports/split,
the sets/rest schedule, training history, session training time, training
preferences, the training clock and session goal, the remote key, favourites,
recently played, the assistant's core, the model tier against a fake endpoint,
and the account / backup invariants; the live counterpart is
`tools/live-check.mjs`) and the browser checks in `tests/integration.html`.
`tools/run-checks.sh` runs both in one command and starts the server if it is
not already up.

**Share codes are served by this project's own site, with a legacy fallback.**
`js/cloud.js` now points at `https://tenisdemesa.ar/api/nova/share` — the Next
app in `~/L/tdm-scrapper/web`, which reuses the site's `users` table. Codes
already handed out live in the original author's PocketBase at
`nova.varandal.de`, and people have them written down, so `downloadLegacy()`
still reads them — but only after the new API has answered 404. Nothing new is
ever written to that instance. The old note here said the feature "does not
belong in this repo"; it does not belong in the *browser*, and now it does not
belong on somebody else's *server* either.

## Tests

```bash
node --test tests/*.test.mjs            # 264 unit tests, no dependencies
# or, both gates plus the browser suite, in one command:
tools/run-checks.sh
PORT=8361 tools/run-checks.sh           # default 8123; see below
```

Browser integration (1439 checks, needs the HTTP server above):

```bash
google-chrome --headless --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --window-size=430,932 --user-data-dir=$(mktemp -d) \
  --virtual-time-budget=20000 --dump-dom http://127.0.0.1:8123/tests/integration.html \
  | grep -o '<title>[^<]*'        # -> <title>PASS(n) or FAIL(n)
```

`--user-data-dir` must be throwaway. The page drives the real importer and the
real editor, both of which write to `localStorage`, so a second run against a
warm profile starts from the previous run's drills and fails checks that have
nothing to do with the change. `tools/run-checks.sh` gets this right for you:
it runs both gates, serves the checkout it lives in (so several worktrees can
run at once), and always uses a fresh profile.

Three environment knobs, and one refusal:

- `PORT` picks the HTTP port (default 8123). A server already answering there
  is **reused only when it serves this same tree** - the script compares a
  short list of files (`SENTINELS`: `index.html`, `runner.js`, `editor.js`,
  `aiTerms.js`, `style.css`) byte for byte. `index.html` alone was not enough:
  two checkouts that differ only in `js/` are identical by that test, so the
  suite could measure the other agent's modules and call it a pass. Anything
  else on the port is refused with a non-zero exit, because the old version of
  the script silently tested whatever happened to be there (often somebody
  else's checkout).
- `CHROME` picks the browser binary (default `google-chrome` on `PATH`).
- `LD_LIBRARY_PATH` is yours to set in a container: a downloaded Chromium
  usually needs its own shared libraries, and the path is machine-specific, so
  nothing in the repository hard-codes it. `ldd "$CHROME"` names what is
  missing.

### check-app.mjs is the real page, not the harness

`tools/check-app.mjs` boots the real `v2/index.html` over CDP. The integration
suite stubs the page chrome (the drill list, the menu); this does not, so a
missing element id or a module that throws on load is caught. Run it with a
Chrome already listening on `CDP_PORT` (default 9222).

Beyond the console and the 13 screens x 2 widths overflow sweep, it measures
the surfaces wave 1 added, because each of them has already shipped a layout bug
that only a real viewport found:

- **the open session setup** - the robot grid reads `9 8 7 / 6 5 4 / 3 2 1` in
  both the DOM and the layout, the net is drawn below the grid, 8 carries the
  standard dot, every square/star/mode button is >= 44px, and the summary line
  wraps rather than ellipsising at 375px;
- **the run overlay in all six states** - countdown, running, paused, rest,
  finished and lost, driven through a fake `navigator.bluetooth` injected with
  `Page.addScriptToEvaluateOnNewDocument`, at 375x667, 320x568 and 932x430
  landscape. Nothing may pass the viewport, every visible label must be
  >= 15.2px, the dialog must not need its own scroller, and STOP must be on
  screen for the four states that can stop. The rest state is why the last two
  rules exist: at 320x568 it measured 537px of content in a 509px dialog, so
  the bottom of PARAR was cut by the dialog's edge - and the "nothing past the
  viewport" rule could not see it, because the element is inside a scroller;
- **the editor's ⋯ menu near the top of the scrollport** - the case where
  opening upward puts the whole 186px list above the visible area - measured at
  375 AND at 320, because at 320 the list fits neither side and the fourth
  action landed 39px outside `#editor-body`;
- **the Spanish editor at 320px** - the footer controls and the field headers,
  which are the two places Spanish text and the four footer labels overflow
  first.

### The accessibility audit is by hand, not a gate

`tools/a11y-audit.mjs [url] [--verbose]` opens the real app in all four themes
and measures text contrast (4.5:1, or 3:1 for large text), control-boundary
contrast (3:1), tap targets (<44px warns, <32px fails), font size (<10.4px
fails), unnamed controls, and focusables left inside closed `.modal-overlay`s.
It seeds a training history and an AI drill so the empty screens have content
to measure, and freezes transitions so a fading modal is not read at 70%
opacity.

**Four of its rules now measure what the design actually asks for, because a
rule that fails by design teaches nothing.** The boundary rule (<3:1) FAILs
only the controls whose outline or fill IS their affordance - inputs, the robot
grid, the stars, the mode/tab switches, the rotation capsule, the theme cards
and the toggle tracks - and WARNs a labelled button, because Design above
forbids `--control-line` on one and applying 1.4.11 to `Guardar` can only be
satisfied by turning the app into a wireframe. The tap rule skips a visually
hidden input (`clip-path`, 1x1) whose `<label>` is the target, so the clipped
`#chk-drill-random` is not a "1x1px" failure while the 44px row it sits in is
clean. The tap rule also treats a **text-only link inside `header h1`** as
text-level: the wordmark is 43x24 on purpose (22px of type, 1px of padding, and
WCAG 2.5.8's own 24px floor - 2px of header height), it is not a thumb target,
and it WARNs under 44 instead of FAILing under 32. Widening `TAP_FAIL` to make
one deliberate choice go away would cost every other check its teeth. And the
closed-modal rule asks `checkVisibility({ checkVisibilityCSS: true })`, never a
rectangle: a closed overlay is `visibility: hidden`, which keeps layout, so
every control inside one has a non-zero rect - the rect version reported all 76
of them as debt the branch had already paid.

FAIL-level findings exit non-zero; warnings do not. **It is deliberately not in
CI** - it takes about a minute, and it is a measuring instrument, not an
invariant a deploy should fail on. `--verbose` prints every theme and screen
behind each rule; the compact summary groups by rule and says which themes and
screens it bites.

Open it in a normal browser to see each check. It drives the real editor, the
real importer, the real exporter, the real settings screen and the real
statistics screen; only the surrounding page chrome (the drill list, the menu)
is stubbed, because the app modules expect those ids to exist.

It also enforces the UI rules that are easy to break by eye: no horizontal
overflow, every control at least 32-40px tall, no icon relying on the SVG
default paint, and WCAG AA contrast for the preset and statistics UI in all
four themes. The last block is the accessibility debt the metrics audit found:
a closed modal is `visibility: hidden` (so `checkVisibility({checkVisibilityCSS:
true})` is false for its controls, which is what "not in the tab order" means),
every field has a programmatic label, `--control-line` clears 3:1 on every
surface in all four themes and the grid/stars/fields/tracks actually use it, a
focused number field draws a 2px ring, and no `index.html`-or-template control
is a `div[onclick]`.

The i18n block is the other half of it, and it is the part that stops a
translation rotting quietly: dictionary parity, every `data-i18n` key in the
real `index.html` resolving, every `{placeholder}` actually filled at a call
site, the English drill labels byte-identical to the pre-i18n output, and the
Settings screen genuinely redrawing in Spanish. Read the section on
Translations above before changing a string.

### Bluetooth is tested with a fake robot

`bluetooth.js` cannot be exercised with real hardware in CI, so
`tests/integration.html` installs a fake `navigator.bluetooth` whose robot
greets *while* `startNotifications()` is still pending, then walks the
auth handshake. It covers the happy path, the connect/handshake watchdogs, a
dismissed picker, a GATT failure, a device missing the write channel, and
rapid double-taps.

The same fake can run a simulated player (`simulatePlayer: true`): it parses
`0x81`/`0x84`, throws each ball `reps` times with a report after every throw,
obeys `80 01 00 01/02/03` (a stop is answered with MSG_DONE, optionally after
one extra report), and can simulate silent firmware (`playerReports: false`).
Other options check upper-case characteristic UUIDs, notification DataViews
with a byteOffset/byteLength slice, and `writeMode` for the write-method
preference. `runner.js` exposes `setReportTimeout()` as the seam for the 10 s
no-report fallback so the tests do not wait 10 s.

**Transport rules.** Characteristic UUIDs are compared case-insensitively
(iOS/Bluefy reports upper case); `onNotify()` reads only the DataView's
`byteOffset`/`byteLength`; ball reports are parsed by `packets.js` and handed to
`runner.handleBallReport()`; `MSG_DONE` is matched byte-aligned (never a nibble
substring). `sendPacket()` prefers `writeValueWithResponse` when
`properties.write`, else `writeValueWithoutResponse` when
`properties.writeWithoutResponse`, else `writeValue`, keeping the self-healing
queue. On iOS only (iPhone/iPad/iPod UA, or MacIntel with `maxTouchPoints > 1`)
`linkDevice()` waits 300 ms after `startNotifications()` before sending `0x07`,
and only does so if still in the `handshake` state; every other platform keeps
the immediate order.

The fake also answers `getDevices()`, carries an `id`, and can hang the picker
or refuse `watchAdvertisements()` - that is how the reconnect path is checked:
a remembered robot with no picker at all, a grant the browser has forgotten, a
remembered robot that is off, and a browser with no `getDevices` to begin with.
The pending "connect, then start" drill is checked in the same block: it starts
on ready, is replaced by a second tap, and is dropped on a failed connection and
on the timeout.

**Two ordering rules in `connectDevice()` are load-bearing.** Both were bugs
that presented as "nothing happens, click Connect again":

1. The `characteristicvaluechanged` listener is attached **before**
   `startNotifications()` is awaited. The robot pushes its serial the moment
   notifications switch on; a listener added after the await drops it.
2. `handshakeState` is set to `"handshake"` **before** `startNotifications()`.
   A packet handled while the state is still `"disconnected"` matches no
   branch and is thrown away.

`setConnectTimeouts()` exists so the watchdogs can be tested without a 10s
wait, and `setAdvertiseWait()` for the same reason - the reconnect path must not
add a second to every Connect. Do not remove either as "test-only cruft".

**The teardown flag is consumed where the EVENT arrives, not at the call site.**
`gattserverdisconnected` is delivered from a queued task (the spec fires it
after `disconnect()` returns), so `dropLink()`/`disconnectDevice()` only ever
SET `teardownExpected`, and `onDisconnect()` reads it into a local and clears
it. Resetting it synchronously made every teardown look unexpected: a failed
connect announced `robot-link-lost`, replaced the handshake explanation with
"Disconnected" in the one toast, and left the status row without its error.
The expected branch also only reports "Disconnected" from `ready` - a failure
that has already set `error` keeps it, because the queued event arrives after
`failConnect()` finished talking. Set the flag only when a `disconnect()` is
actually called; otherwise it leaks into the next session's real drop.

The fake takes `asyncDisconnect: true`, which fires the event on a later task
like real Chrome. The suite's default stays synchronous so the older checks
read as they always did, and the teardown block runs both timings.

**`sendPacket()` queues writes on one promise chain, and a rejected link poisons
it.** A packet that was queued for a link that has already gone leaves
`writeLock` rejected, so the *next* connection's first packet fails with the
previous error ("cannot read properties of null") and the connection dies for
no visible reason. The suite waits one turn before it tears the fake robot down
for exactly this reason. Fixing it belongs in `sendPacket`, not in a caller.

## Things that look like bugs but are not

- There is no `1.3/` any more. It was a frozen old release kept as a
  directory, which is what made a second app one URL away; it is the git
  `archive/1.3` tag now.
- `converter.html` is standalone and shares no code with the app.
- `normalizeDrills()` in `state.js` exists to upgrade pre-v2 stored drills
  whose steps were flat arrays instead of arrays-of-arrays.
- The MD5 in `utils.js` is a minified vendored implementation, used only for
  the BLE handshake. Leave it.
- Drill rows are separate controls, not one: the green play disc and the row's
  body both start the drill, the pencil opens the editor, and the grip reorders
  it. The body opening the editor instead is a setting - see "What a tap on a row
  does".
