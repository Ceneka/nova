# Nova Drill | Tenisdemesa.ar

A pretty web client for the Nova S Pro table tennis robot. 
This tool can be used as a replacement for the original app, removing the requirements for server connectivity and user login.

An independent, actively developed continuation of the original
[**olanga/nova**](https://github.com/olanga/nova). See
[Credits](#credits) and [What this fork adds](#what-this-fork-adds).

Repository: **[Ceneka/nova](https://github.com/Ceneka/nova)** · App:
**<https://nova.tenisdemesa.ar/>** · Introduced on
[tenisdemesa.ar/nova](https://tenisdemesa.ar/nova) · What's new:
**[CHANGELOG.md](CHANGELOG.md)**

| Main | Editor | Countdown |
| :---: | :---: | :---: |
| <img src="./images/main.png" width="300"> | <img src="./images/editor.png" width="300"> | <img src="./images/countdown.png" width="300"> |

## Usage

**Online/Offline:**

  * Visit: <https://nova.tenisdemesa.ar/> (the published app)
  * Self hosting: https is required

**Local:**

  * Download the `v2/` folder and host it anywhere (e.g., `python3 -m http.server`).
    That folder *is* the app: no build step, no dependencies, nothing to install.

**Requirements:**

  * Chrome, Cromite or any other Chromium-based browser on Android (and a desktop Chromium with Web Bluetooth). On iPhone, open the app in the **Bluefy** browser, which supports Web Bluetooth; that should work, but we have not tested it on a real iPhone.

**At the table:**

  * Tap **Connect** once — or skip it. Pressing ▶ on a drill with no robot
    connected brings the link up and then starts that drill, so the first ball
    is one tap away. After the first handshake the app remembers the robot and
    reconnects without the device picker.
  * Open **Session setup** (the collapsed line under the status row) to tell the
    app where the robot stands, how many difficulty stars you want, and whether
    the drill runs on repetitions or time. Sets and their rest live here too.
  * The run screen is built to be read from two metres away: large counts, a
    state line that names what is happening, and big controls — **PAUSE**,
    **START NOW** during the countdown, **REPEAT** when the drill finishes. A
    dropped link ends the run instead of freezing it. The phone is kept awake
    while a drill plays, and the sound and vibration cues (Settings → Training)
    tick the countdown and mark the end.

## Install as an app

The site is a **Progressive Web App**. Open the menu → **Settings** →
**Install app**, or use your browser's own *Add to Home screen*.

Installed, it runs in its own window with no browser chrome, and **it works
with no internet connection at all** — the whole app is cached on the device
the first time you open it. That is the point at a table, where the wifi is
whatever the hall happens to have. Drills, presets and history still live in
`localStorage`, so installing changes nothing about your data.

A new version is picked up automatically on the next launch. Settings also
shows whether the offline copy is ready yet.

## Features

**General**

  * **Fully customizable drills** Add and remove drills and balls. Share, export and import settings.
  * **Data Persistence:** Settings and drills saved to browser local storage.
  * **Themes:** 4 options, all dark — one shared shell in four accent colours.
  * **Languages:** English and Spanish, switchable in Settings. The Spanish is rioplatense — *tocá*, *elegí*, *probá*, *acá* — and uses one word per concept. The first visit follows your browser's language; after that the app remembers your choice.
  * **Settings screen:** themes, language, the preset library, training history, drill defaults and data resets live in one place, behind the menu.
  * **Statistics:** a stored history of every session you have trained, with totals, a 14-day chart, your most-played drills, and per-session delete. The screen also shows the session in progress, when you last trained, this week's sessions, balls and training time, and your current streak.
  * **Built for the table:** the drill list folds the run settings into one line, the run screen is readable from two metres, sound and vibration cues announce the countdown and the end, and the phone's screen is held awake while a drill plays.
  * **Countdown length:** 0–5 seconds in Settings → Training; 0 starts the drill immediately.
  * **Training time and session goal:** real training time per session and week, and an optional per-session goal (5–120 min) that chimes once when reached.
  * **Bluetooth remote:** opt-in F9 / media play-pause control; one press pauses or resumes, two quick presses stop the drill.
  * **Favourites:** star a drill in the editor, then use the ★ in the drill list to see only your favourites across every category.
  * **AI assistant:** say or type a drill in plain words and it builds one. Works with no key and no signal for the common commands; add your own model in Settings for everything else.
  * **Installable:** add it to the home screen and it opens like a normal app — no browser, and no signal needed.


**Drill Management**

  * **Edit & Create:** Modify pre-programmed or custom drills (Groups A, B, C).
  * **Sharing:** Import/export via CSV or share online specific drills using codes.
  * **Randomization:** Randomize ball sequences or configure multiple variants of a single ball.
  * **Scatter:** Randomize drop point (DP) of a single ball. Configured DP +/- scatter value.
  * **Drag-and-Drop Management:** Hold a drill by its grip to reorder the list, or drop it on another custom set's tab to move it there. Works with a finger, a mouse or the arrow keys.
  * **Tap to Start:** Tapping a drill starts it, on the ▶ or anywhere on the row. The pencil, or a press and hold, opens the editor. Settings → Drills can make the row open the editor instead.
  * **Controls:** Set the count or the time, the pause between balls, and sets with a rest between them. **START NOW** skips the countdown; the run screen has pause/resume, stop, and REPEAT when the drill finishes.
  * **Difficulty stars:** one, two or three stars. On a factory drill each star selects one of its three hand-tuned stored levels; on a custom or AI drill each extra star adds 0.5 speed, 0.5 spin and 6 balls/minute at playback, so one saved drill covers all three.
  * **Robot position:** a nine-square grid drawn the way the manufacturer's app draws it — the back edge at the top as `9 8 7`, then `6 5 4`, then `3 2 1` by the net, with **8** the standard position. The app compensates every ball for the square, so moving the robot changes how a drill lands without rewriting the drill.
  * **Left-handed mirror and table calibration:** two playback modifiers in Session setup. The mirror swaps backhand and forehand for a left-handed player; the calibration shifts every ball shorter/longer and left/right to suit this table. Both are applied when the ball is sent and never rewrite the stored drill. The trim stays on the phone — it corrects THIS table.
  * **One tap to play:** pressing ▶ with no robot connected connects first and then starts that drill. A remembered robot reconnects without the picker.


**Editor Tools**

  * **Drill Editor:** Tap the pencil on a drill row to open it, or press and hold the row. Supports renaming a custom drill, deletion, "save as", and testing entire sequences.
  * **Ball Editor:** Add/remove balls, adjust the sequence, and test single balls without saving. Every ball field has a **− / +** stepper, which is also the only way to reach a negative height on a phone whose keypad has no minus key.
  * **Undo a delete:** Removing a ball offers **Deshacer / Undo** in the toast. It belongs to the drill it was deleted from, so it cannot drop the ball into a different drill.
  * **Ball Presets:** Library of named ball recipes ("Short under serve", "Fast drive", …). Add one into any drill with its placement and depth variations expanded, or save a ball you have tuned by hand as a new preset.


## Ball Presets

A preset is a named ball recipe plus up to two variation axes:

  * **Placement** (the Drop value) — where the ball goes sideways. Labelled from the receiver's point of view for a right-handed receiver, so backhand is a negative drop and forehand positive. The default set is **BH / Center / FH** at drop -5 / 0 / +5.
  * **Depth** (the Height value) — how far the ball carries. The default set is **Short / Mid / Long**.

Both axes are optional and fully editable: rename the labels, change the
values, add or remove rows, or leave one axis empty to pin that value.

The top of the drill editor has an "Add from preset" button, repeated at the
bottom of the list where you add balls. Each preset offers three ways in:

| Action | Result |
| --- | --- |
| **+ Ball** | One ball, exactly as configured in the preset. |
| **Variants** | One step holding every placement × depth combination. The robot picks one at random on each repetition. |
| **Sequence** | One step per combination, in order (Short→BH, Short→Center, Short→FH, Mid→BH, …). |

Each button states its own shape (`+ Ball · 1`, `Variants · 1 step, 6 random`,
`Sequence · 6 steps`), because "9 balls" above three buttons read as three ways
to add nine balls.

So "Fast drive" with its default axes becomes a 3 × 3 = 9 ball set, and
"Short under serve" a 3 × 2 = 6 ball set — a serve claims only the short half
of the depth band, so it cannot expand into a long serve. Either way you can
train the same ball to backhand, centre and forehand without touching a single
number.

A starter library of 8 serve and rally presets ships with the app; edit, rename
or delete any of them. Presets can be exported and imported as their own JSON
or CSV file (Settings → Presets) so a library can move between devices. This is
separate from the drill CSV below, which is unchanged and still shared with
other apps.

Presets are stored per browser in `localStorage`, and are not affected by
"Factory Reset" of drills alone.

## The AI assistant

Tap the microphone in the header, or just type. Either way you describe the
drill and the app builds it:

```
Saque corto a la derecha, cortado, luego cortado largo al revés
y luego un top al medio fuerte
```

  * "push b, drive f" → two steps
  * "3Push b" → one step, three repetitions
  * "loop f fuerte, push b suave" → two steps, one strong and one soft
  * "preset Safe push a la derecha" → that preset, by name

It reuses **your own presets** wherever one fits and tells you which, and says
plainly when it did not find one and made the ball up. You see the whole
drill before anything is saved, can play it straight away, and can open it in
the normal editor to tweak a ball by hand.

### It works without a key

That is the point. The commands above are parsed on your device by a
deterministic parser — no network, no account, no key, and nothing leaves the
phone. An API key is **optional** and only widens what it understands: add one
in **Settings → AI assistant** and anything the local parser cannot read goes
to your own model instead.

### Your key, your endpoint

Settings has two slots, a text model and a voice model, either pointing at any
OpenAI-compatible endpoint (OpenRouter, OpenAI, or your own). "Use the text
model for voice too" is a switch with a visible state — the row shows exactly
which model you are following, with a button to break the link.

  * The key is stored in this browser only and is sent **only** as an
    `Authorization` header to the one base URL you type. It never appears in a
    log, a toast, an export, an error message or a share code.
  * There is a **session-only** option that keeps it in memory and forgets it
    when the tab closes.
  * `localStorage` is readable by any script on the site, which is fine on your
    own phone and not fine on a shared machine. Use the session-only option
    there.

### The IA tab

Drills the assistant builds live in their own **IA** tab, separate from Custom
A/B/C. That is deliberate: importing a CSV cannot touch them, and they are not
in the exported drill file until you want them to be. Each row has a one-tap
**Move to A / B / C**, and from that moment it is an ordinary custom drill of
yours — editable, shareable and included in every export.

### Voice

Speaking and being spoken to are on by default, and the text field is always
there, because a microphone you can miss is a microphone that gets abandoned.
Browser speech recognition is Chrome and Safari only and is **cloud-backed, so
it does not work offline** — which is the opposite of everything else in this
app, and is exactly why the no-key parser above exists. Point the voice slot at
your own endpoint for a better model, or for Firefox.

Talking over the assistant cancels its reply, so you can interrupt it.

### "Hey Nova"

Turn on **Settings → AI assistant → Wake word** and the microphone stays open
while the assistant is on screen. Say *"hey nova"* and the rest of the sentence
is treated as the drill:

  * "hey nova, saque corto a la derecha" → one short serve to the forehand
  * "hey nova" on its own just wakes it up, and it waits for the drill

The wake phrases are yours to change — *"hey nova"*, *"ok nova"* and *"nova"*
ship as defaults, comma separated in Settings. Anything you say that does not
start with one of them is ignored, so it does not answer to half the room.

**Keep the screen on** is a separate switch, and it is on by default, because a
browser stops listening once the screen sleeps. A wake word without it is dead
about fifteen seconds after you stop touching the phone. It is given back the
moment you close the assistant, so it never leaves your phone awake by itself.

Being straight about the limits: this works while Nova is on screen. A browser
stops the microphone when the app is closed or the screen is off, so it is not a
hands-free wake word the way a smart speaker is — for that, keep the tab open.

## Custom Drills (CSV)

Drills can be imported via CSV. Each category (A, B, C) holds 100 drills; each drill holds 20 balls. Variant balls (pseudo-randomness) share the same ball number.

**CSV Format:** `Set;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps`

**Example:**

```csv
A;1;Drill A2;7.5;5;top;50;-5;60;1
A;2;Drill A2;7.5;5;back;50;-5;30;1
B;1;Drill B1;7.5;5;top;50;-5;60;1
B;1;Drill B1;7.5;5;back;50;5;60;1
```

## Technical Parameters

| Parameter | Description | Range | Step |
| :--- | :--- | :--- | :--- |
| **Spin type** |top/back | - | - |
| **Speed** | ball speed | 0 - 10 | 0.5 |
| **Spin** | ball spin | 0 - 10 | 0.5 |
| **Height** | Ball height | -50 (down) to 100 (up) | 1 |
| **Drop** | Lateral placement | -10 (backhand) to 10 (forehand) | 0.5 |
| **bpm** | balls/minute | 30 - 90 | 1 |
| **Reps** | Repetitions | 1 - 200 | 1 |

Drop is labelled from the receiver's point of view for a right-handed
receiver: backhand is negative, forehand positive. A **negative height is a
serve**, not an error — the head points down, the ball bounces on the robot's
half, clears the net and bounces again.

**Session setup** holds the rest of the numbers: reps or time (1–200 reps, or
1–600 s), the pause between balls (0–5 s, in 0.1 s steps), sets (1–10) and the
rest between them (5–300 s, offered only while there is more than one set). A
star picks a harder version of the same ball — a factory drill's own hand-tuned
level, or on a custom or AI drill +0.5 speed, +0.5 spin and 6 bpm per extra
star. Height and drop never move: a harder star is the same shot, not a
different one.


## What this fork adds

Work done here on top of the original, most of it driven by things the
upstream app could not do or did not get right:

  * **A new look** — the app now shares the visual system of [tenisdemesa.ar](https://tenisdemesa.ar): a dark, low-chroma shell with one bright neon accent, the same DM Sans / JetBrains Mono pairing and the same micro-label treatment. The four themes are now four accent hues over one shared set of surfaces rather than three light themes and one dark one, so the app and the site it ships inside read as one thing.
  * **Ball presets** — a library of named ball recipes dropped into any drill with placement and depth variations expanded, in their own JSON/CSV format so they cannot break the shared drill CSV.
  * **Settings as a full screen** — themes, language, presets, statistics and data resets moved out of the hamburger menu, which now carries only drill actions.
  * **Translations** — English and Spanish, with a hand-rolled i18n layer rather than a dependency, so the app still installs from a plain file download with no build step. The Spanish is rioplatense voseo with one word per concept — *ejercicio*, *pelota*, *saque*, *revés/derecha*, *serie* for a set and *ronda* for a round — because the app is read at a table and two words for one thing is a thing to work out mid-session. Your drills, presets and shared CSV stay in the language you typed them in; only the interface around them is translated.
  * **Training history** — sessions logged per robot connection, with totals, a 14-day chart, a most-played ranking, and the ability to delete a single session or all of them. The statistics screen also states the session in progress, when you last trained, this week's sessions and balls, and your current streak, all derived from the same log.
  * **A run screen for the table** — big numbers and states, sets with a rest between them, START NOW, pause/resume, REPEAT when it finishes, a terminal "lost the connection" card, and the screen held awake until the run ends. Sound and vibration cues tick the countdown and mark the end, and are switched in Settings → Training.
  * **Playback modifiers** — the robot's nine-square position grid (manufacturer numbering, 8 = standard), the difficulty stars, a left-handed mirror and a per-table calibration, applied when a ball is sent. None of them rewrites the stored drill: the same drill can be played from any square, by either hand, on any table.
  * **Favourites** — a star in the editor and a ★ filter in the drill list, across every category, kept in their own storage key so importing a CSV cannot lose them.
  * **One tap to a drill** — pressing ▶ while disconnected connects and then plays; the robot is remembered, so later connections skip the picker.
  * **Fixes** — connecting silently doing nothing, the 20-drill category cap, the Settings back button, preset field overflow, and three identical-looking preset entry points in the editor.
  * **An AI assistant** — a spoken or typed sentence becomes a drill, in English or Spanish. The common commands are parsed on the device with no key, no account and no network; your own model is optional and only widens what it understands. Drills it builds live in their own tab until you move one into Custom A/B/C.
  * **Installable PWA** — a web manifest, a service worker and a real icon set, so the app installs to the home screen and opens offline.
  * **Continuous deployment** — pushing to `main` runs the test suites, and the site is published by Cloudflare Pages. There is still no build step.

The drill CSV format, the ball array and the Bluetooth packet format are
unchanged, so drills remain interchangeable with the original app.

## Credits

This project is an independent continuation of the original
[**olanga/nova**](https://github.com/olanga/nova) and is not affiliated with or
endorsed by its author. The drill CSV format documented above is theirs, and
is deliberately kept compatible.

Upstream documentation that still applies:

  * [Wiki — general information](https://github.com/olanga/nova/wiki/General-information)
  * [Wiki — Spinsight measurements with Nova S Pro](https://github.com/olanga/nova/wiki/Spinsight-measurements-with-Nova-S-Pro)

Spinsight measurements are based on findings by
[smee](https://github.com/smee/nova-s-custom-drills) and plunder.

The visual system — the palette, the type pairing, the micro-labels — is
[tenisdemesa.ar](https://tenisdemesa.ar)'s, so that the app looks like it
belongs on the site that introduces it.

## Design

The whole interface is built on CSS custom properties in `v2/css/style.css`.
There is no preprocessor and no build step, so a theme is a block of
declarations and nothing else:

| Token | What it is |
| --- | --- |
| `--bg` / `--surface` / `--card-bg` / `--input-bg` | the four dark surfaces, darkest to lightest |
| `--text` / `--text-light` | body copy and muted labels |
| `--border` | the hairline everything is divided by |
| `--primary` | the neon accent, and the theme's identity |
| `--accent-fill` / `--accent-line` | the "this one is on" pill, the way the site draws it |
| `--on-accent` | text that sits **on** `--primary` or `--danger` |
| `--danger` / `--danger-ink` | destructive fill, and destructive text |
| `--spin-top` / `--spin-back` | topspin is amber, backspin is blue, in every theme |

Two rules that are easy to break by accident:

  * **`--primary` and `--danger` are fills.** Text on them is `--on-accent`,
    a near-black. White is only 3.9:1 on the danger red, so a white label on a
    red button fails AA without looking wrong.
  * **Never hardcode a colour in JS.** A hex in a template string pins one
    theme's value and silently stops following the other three. That is how
    topspin ended up blue in every theme for a while.

`tests/integration.html` re-checks contrast for the preset and statistics
screens in all four themes on every push, so a bad pair fails the build rather
than shipping.

### Fonts

DM Sans and JetBrains Mono, self-hosted under `v2/fonts/` as four `woff2`
subsets (latin and latin-ext for each). Both are
[SIL Open Font License 1.1](https://openfontlicense.org/).

They are committed and served from the app rather than pulled from a CDN
deliberately: this app's whole reason for existing is working with no signal
at a table, and a webfont that only arrives over the network is a webfont
that falls back to the system stack at exactly the wrong moment.
`v2/sw.js` precaches all four, so an installed copy is typed correctly offline too.

## Development

No build step — it is plain ES modules. Serve the folder over HTTP:

```bash
python3 -m http.server 8123
```

```bash
node --test tests/*.test.mjs              # unit tests, no dependencies
tools/run-checks.sh                       # both gates, one command
```

The PWA icons are committed like every other asset. `v2/icons/*.svg` are the
sources; regenerate the PNGs with `tools/make-icons.sh` after editing one
(needs ImageMagick). `v2/sw.js` is also hand-written, not generated — when you
add or remove a file the app loads, update its `PRECACHE` list. The integration
suite fails if you forget.

Every push to `main` that changes the app carries a changelog entry, written
once in `v2/js/changelog.js`: it is the app's **About → What's new** screen,
[CHANGELOG.md](CHANGELOG.md) and the GitHub release notes. Run
`git config core.hooksPath .githooks` once per clone to have a push without one
refused. [AGENTS.md](AGENTS.md), "Releasing", has the steps.

Pushing to `main` runs both suites (`.github/workflows/ci.yml`). Cloudflare
Pages publishes the `v2/` folder with **no build command at all** — it serves
that directory at the domain root, so there is nothing to compile, nothing to
copy, and no list of files to keep up to date. `tests/`, `tools/` and
`AGENTS.md` stay off the public site because they are not in `v2/`, not
because anything had to remember to exclude them.

The assistant's core (`aiTerms`, `aiMatch`, `aiCompile`, `aiClient`) imports
cleanly under bare Node and `aiClient` takes its `fetch` **by injection**, so
the whole model tier is tested against a fake endpoint with no browser, no
network and no key.

Browser integration checks: open `tests/integration.html` (the page title
turns into `PASS(n)` / `FAIL(n)`). See [AGENTS.md](AGENTS.md) for the
architecture, the ball-array layout and the conventions to follow.


