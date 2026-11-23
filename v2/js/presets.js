import { B, LIMITS, makeBall, freqToBpm, maxSpinFor, maxScatterFor } from './ball.js';
import { t } from './i18n.js';
import { clamp } from './utils.js';

const STORAGE_KEY = 'nova_ball_presets';

/** A drill sequence is documented as holding 20 balls; keep inserts inside that. */
export const MAX_STEPS_PER_DRILL = 20;

/**
 * A preset is a named ball recipe plus up to two variation axes:
 *
 *   placements -> lateral position, writes the drop  (-10 backhand .. 10 forehand)
 *   depths     -> how deep it lands, writes the height (-50 .. 100)
 *
 * Both axes are optional. With an axis empty the preset's own drop/height is
 * used, so a preset always expands to at least one ball.
 *
 * Placement labels are named from the RECEIVER's point of view for a
 * right-handed receiver, matching the app's own factory convention (see
 * constants.js: push(b) uses drop -5, push(f) uses drop +5) - so backhand is
 * a negative drop and forehand positive.
 */
/**
 * Three placements spaced 5 apart, anchored so the ball the user started from
 * is kept in the set (a ball dropped at +3 yields -2 / +3 / +8).
 */
export function standardPlacements(baseDrop = 0) {
    const step = 5;
    const center = clamp(baseDrop, -10 + step, 10 - step);
    return [
        { label: 'BH', drop: center - step },
        { label: 'Center', drop: center },
        { label: 'FH', drop: center + step }
    ];
}

/**
 * The three heights a two-bounce serve is played at.
 *
 * A serve is the one place a negative height is normal: the head points down,
 * the ball bounces on the robot's side, clears the net and bounces again. The
 * band descends with distance - a longer serve is launched lower and harder -
 * so Short is the least negative and Long the most.
 *
 * This is the same band `aiTerms.js` uses for a spoken serve, deliberately:
 * a preset and a compiled serve must not disagree about what "short" means.
 */
export const SERVE_DEPTHS = [
    { label: 'Short', height: -35 },
    { label: 'Mid', height: -40 },
    { label: 'Long', height: -45 }
];

/** Same idea on the height axis: three depths spaced 20 apart. */
export function standardDepths(baseHeight = 50) {
    // A negative height is a 2-bounce serve, and spacing that axis 20 apart
    // produced -50 / -30 / -10 - the last one above the table, which is a
    // serve that is no longer a serve. Use the serve band instead.
    if (baseHeight < 0) return SERVE_DEPTHS.map(d => ({ ...d }));

    const step = 20;
    const center = clamp(baseHeight, -50 + step, 100 - step);
    return [
        { label: 'Short', height: center - step },
        { label: 'Mid', height: center },
        { label: 'Long', height: center + step }
    ];
}

const mk = (id, name, speed, spin, type, height, drop, bpm, depths = null) => ({
    id, name, builtIn: true,
    speed, spin, type, height, drop, bpm, reps: 1, scatter: 0,
    placements: standardPlacements(drop),
    // Fresh objects every time: a preset is edited in place by the preset
    // editor, and a shared band constant would leak those edits into the
    // defaults of every other preset built from it.
    depths: (depths || standardDepths(height)).map(d => ({ label: d.label, height: d.height }))
});

/**
 * A serve's depth axis, split in two.
 *
 * `SERVE_DEPTHS` is the whole -35 / -40 / -45 band and it means "which serve
 * am I playing", one ball at each depth. A preset is narrower than that on
 * purpose: a preset called "Short" that expands to -45 is playing a long
 * serve, and shipping both presets with the identical band made short and
 * long the same three balls at different speeds (drills review, P6).
 *
 * The two bands do not overlap and, more importantly, **each preset carries
 * only the depth words its name claims**: the short serve has no "Long" entry
 * and the long serve has no "Short" one. That is what the matcher scores a
 * serve against - the depth LABEL, not the height (`aiMatch.depthDistance`) -
 * so a "saque corto" can find a short serve even though the long preset is
 * numerically closer to the role's nominal speed. With both labels on both
 * presets the depth term voted for everything and the pace decided, which
 * sent every short serve to the long preset.
 *
 * Two entries, not three: 3 placements x 2 depths = 6 balls per serve preset.
 */
const SHORT_SERVE_BAND = [
    { label: 'Short', height: -35 },
    { label: 'Mid', height: -37 }
];

const LONG_SERVE_BAND = [
    { label: 'Mid', height: -43 },
    { label: 'Long', height: -45 }
];

/**
 * A rally preset's depth axis: ten units either side of its own arc.
 *
 * `standardDepths()` spaced the axis 20 apart, so a loop at 20 expanded to
 * 0 / 20 / 40 - a flat ball at table height at one end. Ten either side keeps
 * the whole axis on the factory library's arcs and still gives Short / Mid /
 * Long enough range to be a variation rather than a rounding error.
 */
const rallyBand = (height) => [
    { label: 'Short', height: height - 10 },
    { label: 'Mid', height },
    { label: 'Long', height: height + 10 }
];

/** Shipped starter library. Anything here can be edited, renamed or deleted. */
export const DEFAULT_PRESETS = [
    // The four serves come from the validated two-bounce recipe in the
    // factory library (push = speed 2 / spin 6 / back / height -43), not from
    // the pre-fix rally numbers. Those were 4-6 / 1-3.5, written for a ball
    // launched up at +25..+55 and simply given a minus sign, so a "short under
    // serve" played twice the validated pace with a quarter of the spin. See
    // the AGENTS.md note: these numbers still need a real-table test.
    //
    // "Under" is BACKSPIN, so these are 'back', not 'top': the old library had
    // them as topspin, which meant a preset named "under" played the opposite
    // rotation (and made the matcher read it as a topspin preset).
    //
    // A short serve is -35: the head points down, the ball bounces on the
    // robot's half and again on the receiver's. The long one is -45, the same
    // shape hit harder. A serve from near the net is the other method - slow
    // and flat - and that comes from the robot position, not from the preset.
    mk('preset_short_under', 'Short under serve', 2, 5, 'back', -35, 0, 60, SHORT_SERVE_BAND),
    mk('preset_long_under', 'Long under serve', 3, 5.5, 'back', -45, 0, 60, LONG_SERVE_BAND),
    mk('preset_short_side', 'Short sidespin serve', 2.5, 4, 'back', -35, 0, 66, SHORT_SERVE_BAND),
    mk('preset_long_side', 'Long sidespin serve', 3, 5, 'back', -45, 0, 60, LONG_SERVE_BAND),
    // The rally presets sit on the factory library's own arcs (drive 30, loop
    // 20, the two pushes 30/35) and are anchored on drop 0, so their BH /
    // Center / FH axis is really -5 / 0 / +5. Anchored on -5 the placement
    // labelled "FH" sat on the centre line (F5). The old 55 and 60 heights
    // with +-20 depth axes reaching 75/80 are the arcs the same release
    // removed from the factory library because they floated high.
    mk('preset_heavy_push', 'Heavy backspin push', 1.5, 4, 'back', 35, 0, 45, rallyBand(35)),
    mk('preset_safe_push', 'Safe push', 1.5, 1, 'top', 30, 0, 40, rallyBand(30)),
    mk('preset_fast_drive', 'Fast drive', 5, 3, 'top', 30, 0, 72, rallyBand(30)),
    // 'top', not 'back'. The name has always said Topspin and a loop IS a
    // topspin ball; stored as backspin it both played the wrong rotation and
    // made the matcher treat it as a backspin preset, so a backspin serve
    // matched it over the sidespin serve the sentence actually meant.
    mk('preset_loop', 'Topspin loop', 4, 3.5, 'top', 20, 0, 60, rallyBand(20))
];

/**
 * Every built-in preset as it has shipped at some point, as a signature.
 *
 * A stored library is a full copy of the defaults and `loadPresets()` does not
 * overwrite it, so an existing install keeps whatever shipped the day it first
 * ran. These signatures are deliberately exact: a preset that still matches
 * every value is one nobody edited, so replacing it is safe. A preset the user
 * moved, retuned or renamed is left alone - their edits win.
 *
 * **The axis labels are part of the signature.** They are stored user data
 * (the preset editor writes one on every keystroke, and only the read-only
 * chips translate them), so a preset whose axis says "Rev. / Centro / Der." is
 * somebody's edit even when every number is still the old recipe. Matching on
 * numbers alone replaced "Corto / Medio / Largo" with BH / Center / FH and the
 * old height along with them - the rename is the one thing the migration was
 * supposed to preserve, so a mismatch here wins over the recipe fix.
 *
 * An id may hold more than one signature, because a recipe can have shipped in
 * more than one shape and each of those was still "nobody has touched this":
 *
 *   - the four serves before the negative-height fix (positive heights, and
 *     `type: 'top'` for the two "under" ones);
 *   - the serve-band build that followed it, which flipped the sign but kept
 *     the positive-height pace and gave all four the same -35/-40/-45 axis;
 *   - `preset_loop` as a BACKSPIN ball. That is F1 from the drills review: the
 *     type was corrected to 'top' in the code, but the migration only knew
 *     about the serves, so every existing install carried "Topspin loop" as
 *     backspin forever - and an export/import put it back on a fresh one.
 *
 * `preset_short_under` has two accepted pre-fix heights because the first
 * report of the problem changed only the base height (30 -> -30) and left the
 * positive depth axis behind. That is still the unmodified old recipe.
 */
const PLACEMENT_LABELS = ['BH', 'Center', 'FH'];
// Every legacy signature below shipped with the three rally depth labels; the
// two-entry serve bands are the CURRENT shapes, which are never migrated.
const RALLY_LABELS = rallyBand(0).map(d => d.label);             // Short, Mid, Long

const LEGACY_PRESETS = {
    preset_short_under: [
        { speed: 4, spin: 1.5, type: 'top', bpm: 60, heights: [30, -30], depths: [10, 30, 50], drops: [-5, 0, 5], depthLabels: RALLY_LABELS },
        { speed: 4, spin: 1.5, type: 'back', bpm: 60, heights: [-35], depths: [-35, -40, -45], drops: [-5, 0, 5], depthLabels: RALLY_LABELS }
    ],
    preset_long_under: [
        { speed: 5, spin: 1, type: 'top', bpm: 60, heights: [55], depths: [35, 55, 75], drops: [-5, 0, 5], depthLabels: RALLY_LABELS },
        { speed: 5, spin: 1, type: 'back', bpm: 60, heights: [-45], depths: [-35, -40, -45], drops: [-5, 0, 5], depthLabels: RALLY_LABELS }
    ],
    preset_short_side: [
        { speed: 5, spin: 3, type: 'back', bpm: 66, heights: [25], depths: [5, 25, 45], drops: [-5, 0, 5], depthLabels: RALLY_LABELS },
        { speed: 5, spin: 3, type: 'back', bpm: 66, heights: [-35], depths: [-35, -40, -45], drops: [-5, 0, 5], depthLabels: RALLY_LABELS }
    ],
    preset_long_side: [
        { speed: 6, spin: 3.5, type: 'back', bpm: 60, heights: [55], depths: [35, 55, 75], drops: [-5, 0, 5], depthLabels: RALLY_LABELS },
        { speed: 6, spin: 3.5, type: 'back', bpm: 60, heights: [-45], depths: [-35, -40, -45], drops: [-5, 0, 5], depthLabels: RALLY_LABELS }
    ],
    // The rally presets only ever shipped once each, at the high arcs and on
    // the -5 anchor that put "FH" on the centre line.
    preset_heavy_push: [
        { speed: 1.5, spin: 4, type: 'back', bpm: 45, heights: [45], depths: [25, 45, 65], drops: [-10, -5, 0], depthLabels: RALLY_LABELS }
    ],
    preset_safe_push: [
        { speed: 1.5, spin: 1, type: 'top', bpm: 40, heights: [40], depths: [20, 40, 60], drops: [-10, -5, 0], depthLabels: RALLY_LABELS }
    ],
    preset_fast_drive: [
        { speed: 5, spin: 3, type: 'top', bpm: 72, heights: [55], depths: [35, 55, 75], drops: [-10, -5, 0], depthLabels: RALLY_LABELS }
    ],
    preset_loop: [
        { speed: 4, spin: 3.5, type: 'back', bpm: 60, heights: [60], depths: [40, 60, 80], drops: [-10, -5, 0], depthLabels: RALLY_LABELS },
        { speed: 4, spin: 3.5, type: 'top', bpm: 60, heights: [60], depths: [40, 60, 80], drops: [-10, -5, 0], depthLabels: RALLY_LABELS }
    ]
};

const sameNumbers = (a, b) => Array.isArray(a)
    && Array.isArray(b)
    && a.length === b.length
    && a.every((v, i) => Number(v) === Number(b[i]));

/** The labels an axis shipped with. A renamed one is user data, not a recipe. */
const sameLabels = (axis, expected) => Array.isArray(axis)
    && axis.length === expected.length
    && axis.every((entry, i) => entry && String(entry.label) === expected[i]);

function matchesLegacySignature(preset, sig) {
    return preset
        && Number(preset.speed) === sig.speed
        && Number(preset.spin) === sig.spin
        && preset.type === sig.type
        && Number(preset.bpm) === sig.bpm
        && sig.heights.includes(Number(preset.height))
        && sameNumbers((preset.depths || []).map(d => d.height), sig.depths)
        && sameNumbers((preset.placements || []).map(p => p.drop), sig.drops)
        && sameLabels(preset.placements, PLACEMENT_LABELS)
        && sameLabels(preset.depths, sig.depthLabels);
}

/**
 * Refresh the unmodified built-ins in a stored library. Returns how many were
 * updated, so callers can decide whether to write the store back.
 * Names are preserved: a renamed built-in is still the same recipe.
 */
export function migrateLegacyPresets(list = getPresets()) {
    let changed = 0;
    for (const preset of list) {
        if (!preset || !preset.builtIn) continue;
        const signatures = LEGACY_PRESETS[preset.id];
        if (!signatures || !signatures.some(sig => matchesLegacySignature(preset, sig))) continue;

        const next = DEFAULT_PRESETS.find(p => p.id === preset.id);
        if (!next) continue;

        const name = preset.name;
        Object.assign(preset, clonePreset(next), { name, builtIn: true });
        changed++;
    }
    return changed;
}

// --- STORE -----------------------------------------------------------------

let presets = null;

export const clonePreset = (p) => ({
    id: p.id,
    name: p.name,
    builtIn: !!p.builtIn,
    speed: p.speed,
    spin: p.spin,
    type: p.type,
    height: p.height,
    drop: p.drop,
    bpm: p.bpm,
    reps: p.reps,
    scatter: p.scatter,
    placements: (p.placements || []).map(pl => ({ label: pl.label, drop: pl.drop })),
    depths: (p.depths || []).map(d => ({ label: d.label, height: d.height }))
});

/** Parse a number, falling back only when the value is genuinely missing. */
const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
};

export function normalizePreset(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string') return null;

    const speed = clamp(num(raw.speed, 5), ...LIMITS.speed);
    const drop = clamp(num(raw.drop, 0), ...LIMITS.drop);
    const height = clamp(num(raw.height, 50), ...LIMITS.height);

    const placements = (Array.isArray(raw.placements) ? raw.placements : [])
        .filter(pl => pl && typeof pl === 'object')
        .map(pl => ({
            label: String(pl.label ?? '').slice(0, 12) || 'Spot',
            drop: clamp(num(pl.drop, 0), ...LIMITS.drop)
        }));

    const depths = (Array.isArray(raw.depths) ? raw.depths : [])
        .filter(d => d && typeof d === 'object')
        .map(d => ({
            label: String(d.label ?? '').slice(0, 12) || 'Depth',
            height: clamp(num(d.height, 50), ...LIMITS.height)
        }));

    return {
        id: typeof raw.id === 'string' && raw.id ? raw.id : generateId(),
        name: String(raw.name).slice(0, 30),
        builtIn: !!raw.builtIn,
        speed,
        spin: clamp(num(raw.spin, 0), 0, maxSpinFor(speed)),
        type: raw.type === 'back' ? 'back' : 'top',
        height,
        drop,
        bpm: clamp(num(raw.bpm, 60), ...LIMITS.bpm),
        reps: clamp(num(raw.reps, 1), ...LIMITS.reps),
        scatter: clamp(num(raw.scatter, 0), 0, maxScatterFor(drop)),
        placements,
        depths
    };
}

export function generateId() {
    return `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getPresets() {
    if (!presets) presets = DEFAULT_PRESETS.map(clonePreset);
    return presets;
}

export function getPresetById(id) {
    return getPresets().find(p => p.id === id) || null;
}

export function savePresetsToStorage() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(getPresets()));
    } catch (e) {
        console.error('Could not persist presets', e);
    }
}

/** Call once from initData(). A corrupt or absent store falls back to defaults. */
export function loadPresets() {
    let parsed = null;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) parsed = JSON.parse(raw);
    } catch (e) {
        console.error('Could not read presets', e);
    }

    if (!Array.isArray(parsed)) {
        presets = DEFAULT_PRESETS.map(clonePreset);
        savePresetsToStorage();
        return;
    }

    const clean = parsed.map(normalizePreset).filter(Boolean);
    presets = clean.length ? clean : DEFAULT_PRESETS.map(clonePreset);
    migrateLegacyPresets(presets);
    savePresetsToStorage();
}

/** Replaces the library outright. An empty list is honoured as "no presets". */
export function setPresets(list) {
    presets = (Array.isArray(list) ? list : []).map(normalizePreset).filter(Boolean);
    savePresetsToStorage();
    return presets;
}

export function addPreset(preset) {
    const clean = normalizePreset(preset);
    if (!clean) return null;
    clean.id = generateId();
    clean.builtIn = false;
    getPresets().push(clean);
    savePresetsToStorage();
    return clean;
}

export function updatePreset(id, patch) {
    const list = getPresets();
    const idx = list.findIndex(p => p.id === id);
    if (idx === -1) return null;
    const merged = normalizePreset({ ...list[idx], ...patch, id });
    if (!merged) return null;
    list[idx] = merged;
    savePresetsToStorage();
    return merged;
}

export function deletePreset(id) {
    const list = getPresets();
    const idx = list.findIndex(p => p.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    savePresetsToStorage();
    return true;
}

export function resetPresetsToDefaults() {
    presets = DEFAULT_PRESETS.map(clonePreset);
    savePresetsToStorage();
    return presets;
}

// --- PRESET -> BALLS --------------------------------------------------------

/**
 * Expand a preset into its full cross-product of placements x depths.
 * Placements are the inner loop so the result reads BH, Center, FH per depth,
 * which is the order a human would feed them.
 */
export function buildPresetBalls(preset) {
    const placements = preset.placements?.length
        ? preset.placements
        : [{ label: '', drop: preset.drop }];

    const depths = preset.depths?.length
        ? preset.depths
        : [{ label: '', height: preset.height }];

    const balls = [];
    for (const depth of depths) {
        for (const placement of placements) {
            balls.push(makeBall({
                speed: preset.speed,
                spin: preset.spin,
                type: preset.type,
                height: depth.height,
                drop: placement.drop,
                bpm: preset.bpm,
                reps: preset.reps,
                scatter: 0,
                active: 1
            }));
        }
    }
    return balls;
}

/** How many balls a full expansion produces. */
export function presetBallCount(preset) {
    const p = preset.placements?.length || 1;
    const d = preset.depths?.length || 1;
    return p * d;
}

/** One step whose variants the runner picks from at random. */
export function buildVariantStep(preset) {
    return buildPresetBalls(preset);
}

/** One step per ball, in order - a fixed BH / Center / FH pattern. */
export function buildSequenceSteps(preset) {
    return buildPresetBalls(preset).map(ball => [ball]);
}

/** The single ball a preset represents when no variation is wanted. */
export function buildSingleBall(preset) {
    return makeBall({
        speed: preset.speed,
        spin: preset.spin,
        type: preset.type,
        height: preset.height,
        drop: preset.drop,
        bpm: preset.bpm,
        reps: preset.reps,
        scatter: preset.scatter,
        active: 1
    });
}

/** Build a preset out of a ball currently sitting in the drill editor. */
export function presetFromBall(ball, name) {
    const speed = ball[B.SPEED] ?? 5;
    const spin = ball[B.SPIN] ?? 0;
    return normalizePreset({
        id: generateId(),
        name: name || 'Custom ball',
        builtIn: false,
        speed,
        spin,
        type: ball[B.TYPE] ?? 'top',
        height: ball[B.HEIGHT],
        drop: ball[B.DROP],
        bpm: freqToBpm(ball[B.FREQ]),
        reps: ball[B.REPS],
        scatter: ball[B.SCATTER] ?? 0,
        placements: [],
        depths: []
    });
}

/** "Speed 4 · Spin 1.5 · TOP · 60 bpm" - the card subtitle. */
export function describePreset(preset) {
    return t('preset.describe', {
        speed: preset.speed,
        spin: preset.spin,
        // The rotation label, not the stored value uppercased: Spanish says
        // TOP / CORTE, and a raw "BACK" reads as "atrás" next to a capsule
        // that says CORTE. Only `top` and `back` exist in the array.
        type: t(`unit.${preset.type === 'back' ? 'back' : 'top'}`),
        bpm: preset.bpm
    });
}

/**
 * The name to SHOW for a preset. Display only, never storage.
 *
 * The stored name is user data: it is what the exports carry, what the name
 * field edits and what the assistant matches on, so it stays exactly as the
 * library has it. The eight shipped presets are named in English, which reads
 * as half-translated chrome in an otherwise Spanish sheet, so a built-in that
 * still carries its shipped name is labelled from the dictionary - the same
 * "translate the label, not the record" rule as `axisLabel()` and
 * `drillDisplayName()`.
 *
 * A renamed built-in falls through to the user's name, because the name no
 * longer matches what shipped. Comparing against the CURRENT default also
 * means an install that stored the English defaults from an older build still
 * shows English until the next migration or rename - acceptable, and the same
 * limitation the signature migration has.
 *
 * @param {{id: string, name: string, builtIn?: boolean}} preset
 */
export function presetDisplayName(preset) {
    if (!preset) return '';
    const shipped = DEFAULT_PRESETS.find(d => d.id === preset.id);
    const untouched = !!preset.builtIn && !!shipped && preset.name === shipped.name;
    return untouched ? t(`preset.builtin.${preset.id}`) : preset.name;
}

// --- IMPORT / EXPORT --------------------------------------------------------
// Kept deliberately separate from the drill CSV in state.js, whose format is
// shared with other apps and must not change.

const CSV_HEADER = 'Name;Id;Speed;Spin;Type;BPM;Reps;Scatter;Height;Drop;Axis;Label;Value';

export function serializePresetsToJSON() {
    return JSON.stringify(getPresets().map(clonePreset), null, 2);
}

export function parsePresetsJSON(text) {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : (Array.isArray(data.presets) ? data.presets : null);
    if (!list) throw new Error('Not a preset file');
    return list.map(normalizePreset).filter(Boolean);
}

/**
 * Flat, human-readable CSV: one row per axis entry, grouped by Id.
 *   ...;Axis=PLACEMENT;Label=BH;Value=-5
 */
export function serializePresetsToCSV() {
    const esc = (v) => {
        const s = String(v ?? '');
        return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const lines = [CSV_HEADER];

    for (const p of getPresets()) {
        const base = [p.name, p.id, p.speed, p.spin, p.type, p.bpm, p.reps, p.scatter, p.height, p.drop];
        lines.push([...base, 'BASE', '', ''].map(esc).join(';'));
        for (const pl of p.placements) lines.push([...base, 'PLACEMENT', pl.label, pl.drop].map(esc).join(';'));
        for (const d of p.depths) lines.push([...base, 'DEPTH', d.label, d.height].map(esc).join(';'));
    }

    return lines.join('\n') + '\n';
}

export function parsePresetsCSV(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) throw new Error('Empty file');

    const split = (line) => {
        const out = [];
        let cur = '', inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuotes) {
                if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
                else if (ch === '"') inQuotes = false;
                else cur += ch;
            } else if (ch === '"') inQuotes = true;
            else if (ch === ';') { out.push(cur); cur = ''; }
            else cur += ch;
        }
        out.push(cur);
        return out.map(s => s.trim());
    };

    if (split(lines[0]).slice(1, 2).join('').toLowerCase() !== 'id') {
        throw new Error('Unrecognised CSV header');
    }

    const byId = new Map();
    for (const line of lines.slice(1)) {
        const c = split(line);
        if (c.length < 11) continue;

        let p = byId.get(c[1]);
        if (!p) {
            p = {
                id: c[1], name: c[0], speed: c[2], spin: c[3], type: c[4],
                bpm: c[5], reps: c[6], scatter: c[7], height: c[8], drop: c[9],
                placements: [], depths: []
            };
            byId.set(c[1], p);
        }

        const axis = (c[10] || '').toUpperCase();
        const value = Number(c[12]);
        if (axis === 'PLACEMENT') p.placements.push({ label: c[11] || 'Spot', drop: Number.isFinite(value) ? value : 0 });
        else if (axis === 'DEPTH') p.depths.push({ label: c[11] || 'Depth', height: Number.isFinite(value) ? value : 0 });
    }

    return [...byId.values()].map(normalizePreset).filter(Boolean);
}

/** Sniff the format so one file input can take both. */
export function parsePresetsAuto(text) {
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return parsePresetsJSON(trimmed);
    return parsePresetsCSV(trimmed);
}

/**
 * Merge an imported library into the current one.
 * Returns { added, updated } - built-ins are refreshed, user presets with a
 * clashing name are skipped so an import can never silently destroy work.
 */
export function mergePresets(incoming) {
    const list = getPresets();
    let added = 0, updated = 0;

    for (const raw of incoming) {
        const preset = normalizePreset(raw);
        if (!preset) continue;

        const byId = list.findIndex(p => p.id === preset.id);
        if (byId !== -1) {
            list[byId] = { ...preset, builtIn: list[byId].builtIn };
            updated++;
            continue;
        }

        const nameTaken = list.findIndex(p => p.name.toLowerCase() === preset.name.toLowerCase());
        if (nameTaken !== -1) continue;

        list.push(preset);
        added++;
    }

    // An old export of the shipped library would otherwise put the
    // positive-height serves, the high preset arcs or the backspin
    // "Topspin loop" back. Only untouched built-ins are refreshed - a preset
    // the user edited is not matched by the signature.
    migrateLegacyPresets(list);

    savePresetsToStorage();
    return { added, updated };
}
