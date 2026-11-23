/**
 * Zero-dependency smoke tests for the preset engine.
 * Run with:  node --test tests/
 *
 * The app is a static site, so this is the only automated check in the repo.
 * It covers the parts where a silent off-by-one would be hard to spot by eye:
 * the RPM round-trip, the placement x depth matrix, and CSV/JSON round-trips.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

// presets.js persists through localStorage; give it a stub before first use.
const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const { B, makeBall, calculateRPMs, reverseCalculate, normalizeBall, freqToBpm, bpmToFreq, maxScatterFor, maxSpinFor, applyStarLevel } =
    await import('../v2/js/ball.js');

const P = await import('../v2/js/presets.js');
const R = await import('../v2/js/robotPosition.js');
const { DEFAULT_DRILLS } = await import('../v2/js/constants.js');
const S = await import('../v2/js/state.js');

const preset = (over = {}) => P.normalizePreset({
    id: 'p_test', name: 'Test', speed: 4, spin: 1.5, type: 'top',
    height: 50, drop: 0, bpm: 60, reps: 1, scatter: 0,
    placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
    depths: [{ label: 'Short', height: 30 }, { label: 'Mid', height: 50 }, { label: 'Long', height: 70 }],
    ...over
});

test('speed/spin survive a round-trip through the motor RPMs', () => {
    for (const [speed, spin, type] of [[4, 1.5, 'top'], [1.5, 4, 'back'], [7.5, 5, 'back'], [2, 2, 'top']]) {
        const rpm = calculateRPMs(speed, spin, type);
        const back = reverseCalculate(rpm.top, rpm.bot);
        assert.equal(back.speed, speed, `speed ${speed}`);
        assert.equal(back.spin, spin, `spin ${spin}`);
        assert.equal(back.type, type, `type ${type}`);
    }
});

test('spin is clamped to what the table allows at that speed', () => {
    const ball = makeBall({ speed: 10, spin: 5, type: 'top' });
    assert.equal(ball[B.SPIN], 0, 'speed 10 allows no spin at all');
    assert.equal(makeBall({ speed: 7, spin: 9, type: 'top' })[B.SPIN], 6, 'speed 7 caps at 6');
});

test('bpm and frequency are inverses', () => {
    for (const bpm of [30, 45, 60, 77, 90]) {
        assert.equal(freqToBpm(bpmToFreq(bpm)), bpm);
    }
});

test('scatter never pushes the drop point past the table edge', () => {
    assert.equal(maxScatterFor(0), 10);
    assert.equal(maxScatterFor(-8), 2);
    assert.equal(makeBall({ drop: -8, scatter: 9 })[B.SCATTER], 2);
    assert.equal(normalizeBall([400, 400, 0, -9, 0, 1, 1, 4, 1, 'top', 5])[B.SCATTER], 1);
});

test('a ball with no active flag still plays', () => {
    // Older stored drills omit index 6; the editor and the runner both treat
    // that as "enabled", so saving one must not silently disable it.
    const bare = [400, 400, 0, 0, 0, 1, undefined, 4, 1, 'top'];
    assert.equal(normalizeBall(bare)[B.ACTIVE], 1);
    assert.equal(normalizeBall([...bare])[B.ACTIVE], 1);
    assert.equal(normalizeBall([400, 400, 0, 0, 0, 1, 0, 4, 1, 'top'])[B.ACTIVE], 0);
    assert.equal(normalizeBall([400, 400, 0, 0, 0, 1, 1, 4, 1, 'top'])[B.ACTIVE], 1);
});

test('normalizing a legacy raw-RPM ball fills in the editor fields', () => {
    // Exactly the shape constants.js stores for the factory drills:
    // [top, bot, height, drop, freq, reps, active]
    const pushB = normalizeBall([1547, 2915, 50, -5, 10, 1, 1]);
    assert.equal(pushB[B.SPEED], 2);
    assert.equal(pushB[B.SPIN], 2);
    assert.equal(pushB[B.TYPE], 'back');
    assert.equal(pushB[B.HEIGHT], 50);
    assert.equal(pushB[B.DROP], -5);
    assert.equal(freqToBpm(pushB[B.FREQ]), 36);
});

test('a preset expands to placements x depths, placement fastest', () => {
    const balls = P.buildPresetBalls(preset());
    assert.equal(balls.length, 9);
    assert.equal(P.presetBallCount(preset()), 9);

    assert.deepEqual(balls.map(b => b[B.DROP]), [-5, 0, 5, -5, 0, 5, -5, 0, 5]);
    assert.deepEqual(balls.map(b => b[B.HEIGHT]), [30, 30, 30, 50, 50, 50, 70, 70, 70]);

    // The base recipe must survive into every expansion.
    for (const b of balls) {
        assert.equal(b[B.SPEED], 4);
        assert.equal(b[B.SPIN], 1.5);
        assert.equal(b[B.TYPE], 'top');
        assert.equal(freqToBpm(b[B.FREQ]), 60);
    }
});

test('an empty axis falls back to the preset drop/height', () => {
    const bare = preset({ placements: [], depths: [] });
    const balls = P.buildPresetBalls(bare);
    assert.equal(balls.length, 1);
    assert.equal(balls[0][B.DROP], 0);
    assert.equal(balls[0][B.HEIGHT], 50);
});

test('a one-sided preset varies only that axis', () => {
    const flat = preset({ depths: [] });
    const balls = P.buildPresetBalls(flat);
    assert.equal(balls.length, 3);
    assert.deepEqual(balls.map(b => b[B.HEIGHT]), [50, 50, 50]);
});

test('sequence mode emits one single-variant step per ball', () => {
    const steps = P.buildSequenceSteps(preset());
    assert.equal(steps.length, 9);
    assert.ok(steps.every(s => s.length === 1), 'no step should hold variants');
});

test('variant mode emits a single multi-variant step', () => {
    const step = P.buildVariantStep(preset());
    assert.equal(step.length, 9);
    assert.ok(step.every(b => b[B.ACTIVE] === 1));
});

test('standard axes are anchored on the ball you started from', () => {
    assert.deepEqual(P.standardPlacements(0), [
        { label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }
    ]);
    // a ball dropped at +3 keeps +3 in the set instead of snapping to centre
    assert.deepEqual(P.standardPlacements(3).map(p => p.drop), [-2, 3, 8]);
    // ...and the whole set stays on the table
    assert.ok(P.standardPlacements(10).every(p => p.drop >= -10 && p.drop <= 10));
    assert.ok(P.standardDepths(-50).every(d => d.height >= -50 && d.height <= 100));
});

test('a preset built from an editor ball keeps that ball exactly', () => {
    const ball = makeBall({ speed: 6, spin: 2, type: 'back', height: 35, drop: -4, bpm: 55, reps: 3, scatter: 1 });
    const p = P.presetFromBall(ball, 'My serve');

    assert.equal(p.name, 'My serve');
    assert.equal(P.buildSingleBall(p).join('|'), ball.join('|'));
    assert.equal(p.placements.length, 0, 'starts as a single fixed point');
});

test('normalizePreset repairs junk instead of throwing', () => {
    const p = P.normalizePreset({
        name: 'x'.repeat(80), speed: 99, spin: 99, type: 'nope',
        height: 999, drop: -999, bpm: 0, reps: 0, scatter: 99,
        placements: [{ label: 'a'.repeat(40), drop: 40 }, null, 'nope'],
        depths: [{ label: 'd', height: -900 }]
    });

    assert.equal(p.name.length, 30);
    assert.equal(p.speed, 10);
    assert.equal(p.type, 'top');
    assert.equal(p.height, 100);
    assert.equal(p.drop, -10);
    assert.equal(p.bpm, 30);
    assert.equal(p.reps, 1);
    assert.equal(p.scatter, 0, 'drop -10 leaves no room to scatter');
    assert.equal(p.placements.length, 1, 'null entries dropped');
    assert.equal(p.placements[0].label.length, 12);
    assert.equal(p.depths[0].height, -50);
});

test('normalizePreset rejects non-objects', () => {
    for (const junk of [null, undefined, 42, 'nope', [], {}]) {
        assert.equal(P.normalizePreset(junk), null);
    }
});

test('CSV round-trips the whole library', () => {
    P.setPresets(P.DEFAULT_PRESETS.map(P.clonePreset));
    const csv = P.serializePresetsToCSV();
    const back = P.parsePresetsCSV(csv);

    assert.equal(back.length, P.getPresets().length);
    assert.deepEqual(
        back.map(p => P.buildPresetBalls(p).map(b => b.join('|'))),
        P.getPresets().map(p => P.buildPresetBalls(p).map(b => b.join('|')))
    );
});

test('CSV tolerates quotes and semicolons in names', () => {
    P.setPresets([preset({ name: 'Serve "A"; low' })]);
    const back = P.parsePresetsCSV(P.serializePresetsToCSV());
    assert.equal(back[0].name, 'Serve "A"; low');
});

test('JSON round-trips and is sniffed by parsePresetsAuto', () => {
    P.setPresets(P.DEFAULT_PRESETS.map(P.clonePreset));
    const back = P.parsePresetsAuto(P.serializePresetsToJSON());
    assert.equal(back.length, P.DEFAULT_PRESETS.length);
    assert.equal(P.parsePresetsAuto(P.serializePresetsToCSV()).length, P.DEFAULT_PRESETS.length);
});

test('parsePresetsAuto rejects junk', () => {
    assert.throws(() => P.parsePresetsAuto('not;a;preset;file\n1;2;3'));
    assert.throws(() => P.parsePresetsAuto('{"nope":1}'));
});

test('a corrupt store falls back to the shipped library', () => {
    store.set('nova_ball_presets', '{not json');
    P.loadPresets();
    assert.equal(P.getPresets().length, P.DEFAULT_PRESETS.length);
});

test('a store holding junk entries keeps the good ones', () => {
    store.set('nova_ball_presets', JSON.stringify([{ name: 'keep' }, 42, null]));
    P.loadPresets();
    assert.deepEqual(P.getPresets().map(p => p.name), ['keep']);
});

test('an existing library refreshes untouched built-in serves, never edits', () => {
    // The old shipped short serve, including the half-fixed state that only
    // changed the base height (-30) and left the positive depth axis.
    const oldShort = preset({
        id: 'preset_short_under', name: 'My short serve', builtIn: true,
        speed: 4, spin: 1.5, type: 'top', height: -30, bpm: 60,
        placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
        depths: [{ label: 'Short', height: 10 }, { label: 'Mid', height: 30 }, { label: 'Long', height: 50 }]
    });
    const editedLong = preset({
        id: 'preset_long_under', name: 'Long under serve', builtIn: true,
        speed: 9, spin: 1, type: 'top', height: 55, bpm: 60,
        placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
        depths: [{ label: 'Short', height: 35 }, { label: 'Mid', height: 55 }, { label: 'Long', height: 75 }]
    });
    const mine = preset({ id: 'mine', name: 'Mine', builtIn: false });

    store.set('nova_ball_presets', JSON.stringify([oldShort, editedLong, mine]));
    P.loadPresets();

    const short = P.getPresetById('preset_short_under');
    assert.equal(short.name, 'My short serve', 'a renamed built-in keeps its name');
    assert.equal(short.type, 'back');
    assert.equal(short.speed, 2, 'and gets the validated two-bounce pace');
    assert.deepEqual(short.depths.map(d => d.height), [-35, -37], 'and the short half of the band');

    const long = P.getPresetById('preset_long_under');
    assert.equal(long.speed, 9, 'a hand-edited built-in is left alone');
    assert.equal(long.type, 'top');

    assert.ok(P.getPresetById('mine'), 'a custom preset survives');
});

test('an old preset export cannot put the positive serves back', () => {
    P.setPresets(P.DEFAULT_PRESETS.map(P.clonePreset));
    const oldShort = preset({
        id: 'preset_short_under', name: 'Short under serve', builtIn: true,
        speed: 4, spin: 1.5, type: 'top', height: 30, bpm: 60,
        placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
        depths: [{ label: 'Short', height: 10 }, { label: 'Mid', height: 30 }, { label: 'Long', height: 50 }]
    });

    P.mergePresets([oldShort]);
    const p = P.getPresetById('preset_short_under');
    assert.equal(p.type, 'back');
    assert.deepEqual(p.depths.map(d => d.height), [-35, -37]);
});

test('the stored backspin Topspin loop recovers its topspin', () => {
    // F1: `preset_loop.type` was corrected to 'top' in the shipped library, but
    // the migration only knew about the serves. Every install that predated the
    // fix - and every old export - kept a backspin ball under a name that says
    // Topspin, and the matcher scored it as a backspin preset.
    const legacyLoop = preset({
        id: 'preset_loop', name: 'Topspin loop', builtIn: true,
        speed: 4, spin: 3.5, type: 'back', height: 60, bpm: 60,
        placements: [{ label: 'BH', drop: -10 }, { label: 'Center', drop: -5 }, { label: 'FH', drop: 0 }],
        depths: [{ label: 'Short', height: 40 }, { label: 'Mid', height: 60 }, { label: 'Long', height: 80 }]
    });

    store.set('nova_ball_presets', JSON.stringify([legacyLoop]));
    P.loadPresets();
    const stored = P.getPresetById('preset_loop');
    assert.equal(stored.type, 'top', 'a stored legacy loop is repaired on load');
    assert.deepEqual(stored.depths.map(d => d.height), [10, 20, 30], 'and moved onto the factory loop arc');

    // ...and the same recipe arriving as an import, which is how the user's own
    // export would put it back.
    P.setPresets(P.DEFAULT_PRESETS.map(P.clonePreset));
    P.mergePresets([legacyLoop]);
    assert.equal(P.getPresetById('preset_loop').type, 'top', 'an imported legacy loop is repaired too');
});

test('an existing install refreshes untouched rally defaults, never an edited one', () => {
    const oldDrive = preset({
        id: 'preset_fast_drive', name: 'Fast drive', builtIn: true,
        speed: 5, spin: 3, type: 'top', height: 55, bpm: 72,
        placements: [{ label: 'BH', drop: -10 }, { label: 'Center', drop: -5 }, { label: 'FH', drop: 0 }],
        depths: [{ label: 'Short', height: 35 }, { label: 'Mid', height: 55 }, { label: 'Long', height: 75 }]
    });
    // Same recipe, but the user moved the height: their edit must win.
    const tunedLoop = preset({
        id: 'preset_loop', name: 'Topspin loop', builtIn: true,
        speed: 4, spin: 3.5, type: 'top', height: 42, bpm: 60,
        placements: [{ label: 'BH', drop: -10 }, { label: 'Center', drop: -5 }, { label: 'FH', drop: 0 }],
        depths: [{ label: 'Short', height: 22 }, { label: 'Mid', height: 42 }, { label: 'Long', height: 62 }]
    });

    store.set('nova_ball_presets', JSON.stringify([oldDrive, tunedLoop]));
    P.loadPresets();

    const drive = P.getPresetById('preset_fast_drive');
    assert.equal(drive.height, 30, 'an untouched high-arc drive is refreshed');
    assert.deepEqual(drive.depths.map(d => d.height), [20, 30, 40]);
    assert.deepEqual(drive.placements.map(p => p.drop), [-5, 0, 5], 'and its FH is really the forehand');

    assert.equal(P.getPresetById('preset_loop').height, 42, 'a preset the user tuned is untouched');
});

test('a preset whose axis labels were renamed is user-edited, never migrated', () => {
    // Labels are stored user data: the preset editor writes one on every
    // keystroke, and only the read-only chips translate them. The signature
    // compared numbers alone, so a built-in whose only edit was "Rev. / Centro
    // / Der." was replaced wholesale - its labels, its height and its recipe.
    const renamed = preset({
        id: 'preset_long_under', name: 'Long under serve', builtIn: true,
        speed: 5, spin: 1, type: 'top', height: 55, bpm: 60,
        placements: [{ label: 'Rev.', drop: -5 }, { label: 'Centro', drop: 0 }, { label: 'Der.', drop: 5 }],
        depths: [{ label: 'Corto', height: 35 }, { label: 'Medio', height: 55 }, { label: 'Largo', height: 75 }]
    });

    store.set('nova_ball_presets', JSON.stringify([renamed]));
    P.loadPresets();

    const kept = P.getPresetById('preset_long_under');
    assert.deepEqual(kept.placements.map(p => p.label), ['Rev.', 'Centro', 'Der.'],
        'the renamed placement labels survive');
    assert.deepEqual(kept.depths.map(d => d.label), ['Corto', 'Medio', 'Largo'],
        'and the renamed depth labels');
    assert.equal(kept.height, 55, 'and the recipe they belong to is left alone');
    assert.equal(kept.type, 'top', 'including the old rotation');

    // The same recipe arriving as an import follows the same rule: it replaces
    // the stored copy, and the migration must not then overwrite it.
    const copied = JSON.parse(JSON.stringify(renamed));
    P.setPresets(P.DEFAULT_PRESETS.map(P.clonePreset));
    P.mergePresets([copied]);
    const viaMerge = P.getPresetById('preset_long_under');
    assert.deepEqual(viaMerge.placements.map(p => p.label), ['Rev.', 'Centro', 'Der.']);
    assert.deepEqual(viaMerge.depths.map(d => d.label), ['Corto', 'Medio', 'Largo']);
});

test('the shipped rally presets sit on the factory arcs, anchored on centre', () => {
    const arcs = {
        preset_fast_drive: [30, [20, 30, 40]],
        preset_loop: [20, [10, 20, 30]],
        preset_heavy_push: [35, [25, 35, 45]],
        preset_safe_push: [30, [20, 30, 40]]
    };
    for (const [id, [height, depths]] of Object.entries(arcs)) {
        const p = P.DEFAULT_PRESETS.find(x => x.id === id);
        assert.equal(p.height, height, `${id} base height`);
        assert.deepEqual(p.depths.map(d => d.height), depths, `${id} depth axis`);
        // Anchored on 0: "FH" at +5 is the forehand (F5). Anchored on -5 the
        // whole set shifted a column and "FH" landed on the centre line.
        assert.equal(p.drop, 0, `${id} base drop`);
        assert.deepEqual(p.placements.map(pl => pl.drop), [-5, 0, 5], `${id} placements`);
    }
});

test('the two serve bands are disjoint and each claims its own depth words', () => {
    // P6: short and long used to expand to the SAME -35/-40/-45, so the two
    // presets were the same three balls at different speeds. Each band is now
    // the half its name claims, and it carries only the depth words it can
    // honestly answer - the matcher scores a serve against the LABEL.
    const short = P.DEFAULT_PRESETS.find(p => p.id === 'preset_short_under');
    const long = P.DEFAULT_PRESETS.find(p => p.id === 'preset_long_under');

    assert.deepEqual(short.depths.map(d => d.height), [-35, -37]);
    assert.deepEqual(long.depths.map(d => d.height), [-43, -45]);
    assert.deepEqual(short.depths.map(d => d.label), ['Short', 'Mid']);
    assert.deepEqual(long.depths.map(d => d.label), ['Mid', 'Long']);

    const shortHeights = P.buildPresetBalls(P.normalizePreset(short)).map(b => b[B.HEIGHT]);
    const longHeights = P.buildPresetBalls(P.normalizePreset(long)).map(b => b[B.HEIGHT]);
    assert.ok(shortHeights.every(h => h > -41), 'the short preset contains no long serve');
    assert.ok(longHeights.every(h => h < -41), 'the long preset contains no short serve');
    assert.equal(shortHeights.length, 6, '3 placements x 2 depths');
});

test('presetDisplayName translates the label, never the stored name', () => {
    // English is the default language in this suite, so the dictionary value
    // for a shipped preset IS its shipped name - the point here is that a
    // rename falls through and a custom preset is never relabelled.
    const shipped = P.DEFAULT_PRESETS.find(p => p.id === 'preset_short_under');
    assert.equal(P.presetDisplayName(shipped), 'Short under serve');

    const renamed = { ...shipped, name: 'Mi saque cortito' };
    assert.equal(P.presetDisplayName(renamed), 'Mi saque cortito');

    const custom = { ...shipped, id: 'preset_mine', name: 'Mío', builtIn: false };
    assert.equal(P.presetDisplayName(custom), 'Mío');

    // The record itself is untouched by any of this: the helper is a label,
    // never a rename.
    assert.equal(shipped.name, 'Short under serve');
    assert.equal(P.clonePreset(shipped).name, 'Short under serve');
});

test('every shipped preset id has a display name in both languages', async () => {
    const { es } = await import('../v2/js/locales/es.js');
    const { en } = await import('../v2/js/locales/en.js');
    for (const p of P.DEFAULT_PRESETS) {
        assert.equal(en.preset.builtin[p.id], p.name, `${p.id} keeps its English name`);
        assert.ok(es.preset.builtin[p.id] && es.preset.builtin[p.id] !== p.name,
            `${p.id} has a Spanish label`);
    }
});

test('merge skips name clashes and refreshes built-ins', () => {
    P.setPresets([preset({ id: 'preset_short_under', name: 'Short under serve' }), preset({ id: 'mine', name: 'Mine' })]);

    const result = P.mergePresets([
        preset({ id: 'preset_short_under', name: 'Short under serve', speed: 9 }), // built-in refresh
        preset({ id: 'theirs', name: 'Mine' }),                                       // name clash
        preset({ id: 'fresh', name: 'Fresh' })                                         // new
    ]);

    assert.deepEqual(result, { added: 1, updated: 1 });
    assert.equal(P.getPresetById('preset_short_under').speed, 9);
    assert.equal(P.getPresetById('mine').name, 'Mine', 'the clashing one is untouched');
    assert.ok(P.getPresetById('fresh'));
});

test('add/update/delete round-trip through the store', () => {
    P.setPresets([]);
    assert.equal(P.getPresets().length, 0, 'an empty library is allowed, not silently repopulated');

    const added = P.addPreset(preset({ id: 'ignored' }));
    assert.notEqual(added.id, 'ignored', 'a new preset gets a fresh id');
    assert.equal(P.getPresets().length, 1);

    assert.equal(P.updatePreset(added.id, { bpm: 75 }).bpm, 75);
    assert.equal(P.updatePreset('missing', { bpm: 75 }), null);
    assert.equal(P.deletePreset(added.id), true);
    assert.equal(P.deletePreset(added.id), false);

    P.resetPresetsToDefaults();
    assert.equal(P.getPresets().length, P.DEFAULT_PRESETS.length);
});

test('the factory library is built from the validated slow-feed balls', () => {
    // From the user's own tuned library. The push is a two-bounce ball and the
    // drive/loop are low; the same recipe at level 1 carries its editor fields
    // because spin 6 at speed 2 clamps the backspin wheel.
    const push = DEFAULT_DRILLS['push(b)'][1][0][0];
    assert.equal(push[B.SPEED], 2);
    assert.equal(push[B.SPIN], 6);
    assert.equal(push[B.TYPE], 'back');
    assert.equal(push[B.HEIGHT], -43);
    assert.equal(freqToBpm(push[B.FREQ]), 36);

    const drive = DEFAULT_DRILLS['drive(f)'][1][0][0];
    assert.equal(drive[B.SPEED], 3);
    assert.equal(drive[B.SPIN], 1);
    assert.equal(drive[B.TYPE], 'top');
    assert.equal(drive[B.HEIGHT], 30);
    assert.equal(freqToBpm(drive[B.FREQ]), 64);

    const loop = DEFAULT_DRILLS['loop(b)'][1][0][0];
    assert.equal(loop[B.SPEED], 2.5);
    assert.equal(loop[B.SPIN], 4);
    assert.equal(loop[B.HEIGHT], 20);

    // The combined drills use the same validated push, not the old +50 ball.
    const comboPush = normalizeBall(DEFAULT_DRILLS['push(f)-drive(f)'][1][0][0].slice());
    assert.equal(comboPush[B.SPEED], 2);
    assert.equal(comboPush[B.SPIN], 6);
    assert.equal(comboPush[B.HEIGHT], -43);

    // Level 2 is the same shot, a little harder - never a higher arc.
    const comboPush2 = normalizeBall(DEFAULT_DRILLS['push(f)-drive(f)'][2][0][0].slice());
    assert.equal(comboPush2[B.SPEED], 2.5);
    assert.equal(comboPush2[B.SPIN], 6.5);
    assert.equal(comboPush2[B.HEIGHT], -43);
});

test('an existing install migrates only untouched high-ball factory levels', () => {
    const old = {
        'push(b)': {
            1: [[[1547, 2915, 50, -5, 10, 1, 1]]],
            2: [[[1205, 3257, 50, -5, 20, 1, 1]]],
            3: [[[863, 3599, 50, -5, 30, 1, 1]]]
        },
        'loop(b)': {
            1: [[[1520, 3572, 50, -5, 10, 1, 1]]],                 // old high
            2: [[[400, 4283, 20, -5, 10, 1, 1, 2.5, 4, 'back']]],   // tuned low
            3: []
        },
        'cust_A_mine': { 1: [[[1547, 2915, 50, -5, 10, 1, 1]]] }
    };

    assert.equal(S.migrateLegacyFactoryDrills(old), true);
    assert.equal(old['push(b)'][1][0][0][B.HEIGHT], -43, 'old basic level replaced');
    assert.equal(old['push(b)'][1][0][0][B.SPEED], 2);
    assert.equal(old['push(b)'][3][0][0][B.HEIGHT], -43, 'old level 3 replaced too');
    assert.equal(old['loop(b)'][1][0][0][B.HEIGHT], 20);
    assert.equal(old['loop(b)'][2][0][0][B.HEIGHT], 20, 'a low level the user tuned is kept');
    assert.equal(old['cust_A_mine'][1][0][0][B.HEIGHT], 50, 'custom drills are never touched');
});

test('the shipped library expands to something sane', () => {
    for (const p of P.DEFAULT_PRESETS) {
        const clean = P.normalizePreset(p);
        assert.ok(clean, `${p.name} survives normalization`);
        assert.equal(clean.spin, P.DEFAULT_PRESETS.find(d => d.id === p.id).spin,
            `${p.name} is already within the spin limit`);

        const balls = P.buildPresetBalls(clean);
        // Every shipped preset still varies on both axes; a serve claims two
        // depths (its own half of the band) and everything else three.
        const depths = p.depths.length;
        assert.equal(balls.length, 3 * depths, `${p.name} yields 3 x ${depths}`);
        for (const b of balls) {
            assert.ok(b[B.HEIGHT] >= -50 && b[B.HEIGHT] <= 100, `${p.name} height in range`);
            assert.ok(b[B.DROP] >= -10 && b[B.DROP] <= 10, `${p.name} drop in range`);
            assert.ok(b[B.TOP] >= 400 && b[B.BOT] >= 400, `${p.name} rpm in range`);
        }
    }
});

test('the serve presets use the negative two-bounce band', () => {
    // A serve is the one ball that is supposed to be launched down. The old
    // library stored "Short under serve" at +30 and "Long under serve" at +55,
    // so the sequence and variants modes fed rally balls from a preset with
    // "serve" in its name. Changing only the base height would not have fixed
    // that: buildPresetBalls() reads the depth axis.
    for (const id of ['preset_short_under', 'preset_long_under', 'preset_short_side', 'preset_long_side']) {
        const p = P.DEFAULT_PRESETS.find(x => x.id === id);
        assert.equal(p.type, 'back', `${id} is backspin`);
        for (const d of p.depths) {
            assert.ok(d.height < 0, `${id} ${d.label} is launched down (${d.height})`);
        }
        for (const b of P.buildPresetBalls(P.normalizePreset(p))) {
            assert.ok(b[B.HEIGHT] < 0, `${id} plays a two-bounce ball`);
        }
    }
});

test('standardDepths never puts a serve back above the table', () => {
    const negative = P.standardDepths(-35);
    assert.deepEqual(negative.map(d => d.height), [-35, -40, -45]);
    assert.deepEqual(negative.map(d => d.label), ['Short', 'Mid', 'Long']);
    // Positive heights keep the original 20-unit spacing.
    assert.deepEqual(P.standardDepths(50).map(d => d.height), [30, 50, 70]);
});

test('a star is the same ball, a little faster and with more spin', () => {
    const base = makeBall({ speed: 4, spin: 1.5, type: 'top', height: -35, drop: -5, bpm: 60, reps: 2 });

    assert.equal(applyStarLevel(base, 1).join('|'), base.join('|'), 'level 1 is untouched');

    const two = applyStarLevel(base, 2);
    const three = applyStarLevel(base, 3);
    assert.equal(two[B.SPEED], 4.5);
    assert.equal(two[B.SPIN], 2);
    assert.equal(freqToBpm(two[B.FREQ]), 66);
    assert.equal(three[B.SPEED], 5);
    assert.equal(three[B.SPIN], 2.5);
    assert.equal(freqToBpm(three[B.FREQ]), 72);

    // The shot is the same shot: no target or trajectory change.
    for (const b of [two, three]) {
        assert.equal(b[B.HEIGHT], base[B.HEIGHT]);
        assert.equal(b[B.DROP], base[B.DROP]);
        assert.equal(b[B.REPS], base[B.REPS]);
        assert.equal(b[B.TYPE], base[B.TYPE]);
    }

    // SPIN_LIMITS still wins at the top of the table.
    const fast = makeBall({ speed: 10, spin: 0, type: 'top' });
    assert.equal(applyStarLevel(fast, 3)[B.SPIN], 0);
});

test('the robot grid is the manufacturer numbering, back edge at the top', () => {
    // 9 8 7 across the back edge, 6 5 4 in the middle, 3 2 1 beside the net, all
    // from the PLAYER's left to right. Row 0 is the back edge.
    assert.deepEqual(
        [9, 8, 7, 6, 5, 4, 3, 2, 1].map(n => [R.positionRow(n), R.positionCol(n)]),
        [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]]
    );
    assert.equal(R.DEFAULT_POSITION, 8, 'the standard square is back-centre');
    assert.equal(R.STORAGE_KEY, 'nova_robot_square');
});

test('robot position 8 is the calibrated origin', () => {
    const ball = makeBall({ speed: 4, spin: 1.5, type: 'back', height: -35, drop: -5, bpm: 60, reps: 1 });
    assert.equal(R.normalizePosition(8), 8);
    assert.equal(R.normalizePosition('junk'), R.DEFAULT_POSITION);
    assert.equal(R.applyRobotPosition(ball, 8).join('|'), ball.join('|'));
});

test('a value that is not a square falls back instead of clamping', () => {
    // 0 is the one that used to read as square 1 - "never chosen" silently
    // becoming the back-left corner. Out of range is not the nearest square.
    for (const junk of [0, '0', 10, 99, -3, true, false, [], {}, NaN, Infinity, '', null, undefined]) {
        assert.equal(R.normalizePosition(junk), R.DEFAULT_POSITION, `normalizePosition(${String(junk)})`);
    }
    // A numeric string is still a number the app wrote itself.
    assert.equal(R.normalizePosition('3'), 3);
    assert.equal(R.normalizePosition(3.4), 3);
});

test('the old keypad numbering is migrated once, as 10 - n', () => {
    const cases = [[2, 8], [7, 3], [3, 7], [1, 9], [9, 1], [5, 5]];
    for (const [old, now] of cases) {
        store.clear();
        R.forgetRobotPosition();
        localStorage.setItem('nova_robot_position', String(old));
        assert.equal(R.getRobotPosition(), now, `old ${old} means square ${now}`);
        assert.equal(localStorage.getItem('nova_robot_square'), String(now));
        assert.equal(localStorage.getItem('nova_robot_position'), null, 'the old key is consumed');
    }

    // Junk under the old key is a default and is not migrated into a square.
    store.clear();
    R.forgetRobotPosition();
    localStorage.setItem('nova_robot_position', 'garbage');
    assert.equal(R.getRobotPosition(), R.DEFAULT_POSITION);
    assert.equal(localStorage.getItem('nova_robot_position'), null);

    // A new key always wins, so a leftover old one is not applied on top of it.
    store.clear();
    R.forgetRobotPosition();
    localStorage.setItem('nova_robot_square', '7');
    localStorage.setItem('nova_robot_position', '2');
    assert.equal(R.getRobotPosition(), 7);

    store.clear();
    R.forgetRobotPosition();
});

test('the physical square a number names is unchanged by the renumbering', () => {
    // The old back-right square was number 3 and the new back-right square is
    // number 7; it is the same piece of table, so it must get the same
    // compensation: standing on the player's right means aiming left, with no
    // depth change on the back row.
    const ball = makeBall({ speed: 4, spin: 1.5, type: 'top', height: 50, drop: 0, bpm: 60, reps: 1 });
    const backRight = R.applyRobotPosition(ball, 7);
    assert.equal(backRight[B.DROP], -4, 'standing right means aiming left');
    assert.equal(backRight[B.HEIGHT], ball[B.HEIGHT]);
    assert.equal(backRight[B.SPEED], ball[B.SPEED]);

    // The old near-net left square was number 7 and the new one is number 3:
    // the near-net row lowers and slows the ball, and the left column aims right.
    const nearNetLeft = R.applyRobotPosition(ball, 3);
    assert.equal(nearNetLeft[B.DROP], 4);
    assert.equal(nearNetLeft[B.HEIGHT], 35, 'height 50 x the near-net scale 0.7');
    assert.equal(nearNetLeft[B.SPEED], 3, 'speed 4 minus the near-net 1.0');
});

test('moving the robot sideways compensates the drop, not the drill', () => {
    const ball = makeBall({ speed: 4, spin: 1.5, type: 'top', height: 50, drop: 0, bpm: 60, reps: 1 });

    const left = R.applyRobotPosition(ball, 9);    // back left
    const right = R.applyRobotPosition(ball, 7);   // back right
    assert.equal(left[B.DROP], 4, 'standing left means aiming right');
    assert.equal(right[B.DROP], -4, 'standing right means aiming left');

    // Back row: only the lateral term applies.
    assert.equal(left[B.HEIGHT], ball[B.HEIGHT]);
    assert.equal(left[B.SPEED], ball[B.SPEED]);
});

test('moving the robot toward the net lowers and slows the same ball', () => {
    const ball = makeBall({ speed: 4, spin: 1.5, type: 'back', height: -35, drop: 0, bpm: 60, reps: 1 });
    const near = R.applyRobotPosition(ball, 2); // near net, centre

    assert.ok(near[B.HEIGHT] > ball[B.HEIGHT], 'less downward for a two-bounce serve');
    assert.equal(near[B.HEIGHT], -24.5);
    assert.equal(near[B.SPEED], 3);
    assert.equal(near[B.DROP], 0, 'centre stays centre');
    // The sign is preserved: it is still a two-bounce serve, never a lofted one.
    assert.ok(near[B.HEIGHT] < 0);
});

test('every robot square produces a legal ball', () => {
    for (let pos = 1; pos <= R.POSITION_COUNT; pos++) {
        const near = R.applyRobotPosition(
            makeBall({ speed: 9, spin: 1, type: 'top', height: -50, drop: 9, bpm: 90, reps: 1 }),
            pos
        );
        assert.ok(near[B.HEIGHT] >= -50 && near[B.HEIGHT] <= 100, `pos ${pos} height`);
        assert.ok(near[B.DROP] >= -10 && near[B.DROP] <= 10, `pos ${pos} drop`);
        assert.ok(near[B.SPEED] >= 0 && near[B.SPEED] <= 10, `pos ${pos} speed`);
        assert.ok(near[B.SPIN] <= maxSpinFor(near[B.SPEED]), `pos ${pos} spin`);
        assert.ok(near[B.TOP] >= 400 && near[B.BOT] >= 400, `pos ${pos} rpm`);
    }
});

// --- the setup panel's model -------------------------------------------------

test('the run setup survives a reload, and hostile input is repaired', () => {
    store.delete('nova_run_setup');
    assert.deepEqual(S.loadRunSetup(),
        { stars: 1, mode: 'reps', reps: 10, time: 60, pause: 0, sets: 1, rest: 30, mirror: false });

    S.setLevel(3);
    S.setMode('time');
    S.saveRunSetup({ reps: 25, time: 120, pause: 1.5, sets: 3, rest: 45 });
    assert.deepEqual(JSON.parse(store.get('nova_run_setup')),
        { stars: 3, mode: 'time', reps: 25, time: 120, pause: 1.5, sets: 3, rest: 45, mirror: false },
        'stars, mode, the three numbers and the series all travel together');

    // A stored setup from before sets existed has neither field: it loads as
    // one set with a rest that nothing reaches, not as a broken run.
    store.set('nova_run_setup', JSON.stringify({ stars: 2, reps: 12, pause: 1 }));
    assert.deepEqual(S.loadRunSetup(),
        { stars: 2, mode: 'reps', reps: 12, time: 60, pause: 1, sets: 1, rest: 30, mirror: false });

    // A hand-edited entry is clamped to what the run accepts, never trusted.
    store.set('nova_run_setup', JSON.stringify({ stars: 99, mode: 'nope', reps: -4, time: 'x', pause: 9 }));
    assert.deepEqual(S.loadRunSetup(),
        { stars: 3, mode: 'reps', reps: 1, time: 60, pause: 5, sets: 1, rest: 30, mirror: false });
    store.set('nova_run_setup', JSON.stringify({ sets: 99, rest: -5 }));
    assert.deepEqual(S.loadRunSetup(),
        { stars: 1, mode: 'reps', reps: 10, time: 60, pause: 0, sets: 10, rest: 5, mirror: false },
        'the series are clamped by the same table the panel and the runner use');
    store.set('nova_run_setup', 'not json at all');
    assert.deepEqual(S.loadRunSetup(),
        { stars: 1, mode: 'reps', reps: 10, time: 60, pause: 0, sets: 1, rest: 30, mirror: false });

    // The setters normalise too: the star control can only say 1, 2 or 3.
    assert.equal(S.setLevel('junk'), 1);
    assert.equal(S.setLevel(2.4), 2);
    assert.equal(S.setMode('sideways'), 'reps');
    assert.equal(S.runMode, 'reps');

    S.setLevel(1);
    store.delete('nova_run_setup');
});

test('an emptied factory level falls back with no star modifier', () => {
    store.clear();
    S.initData();
    const drill = S.currentDrills['push(b)'];
    const levelThree = drill[3];

    drill[3] = [];
    const emptied = S.resolveDrillLevel('push(b)', 3);
    // It still plays something, from a stored hand-tuned level, and NOT with
    // the "same ball, more pace" modifier reserved for custom drills.
    assert.equal(emptied.level, 1);
    assert.equal(emptied.stars, 1);
    assert.equal(emptied.stored, false);
    assert.ok(Array.isArray(emptied.steps) && emptied.steps.length > 0);

    drill[3] = levelThree;
    const stored = S.resolveDrillLevel('push(b)', 3);
    assert.deepEqual([stored.level, stored.stars, stored.stored], [3, 1, true]);
});

test('a custom drill stored only above level 1 is moved to level 1', () => {
    store.clear();
    store.set('custom_data', JSON.stringify({
        'custom-a': [{ name: 'Mine', key: 'cust_A_mine' }],
        'custom-b': [], 'custom-c': []
    }));
    store.set('custom_drills', JSON.stringify({
        'cust_A_mine': {
            1: [],
            2: [[[400, 4283, 20, 0, 50, 1, 1, 2, 4, 'back']]],
            3: [],
            random: false
        }
    }));

    S.initData();

    assert.equal(S.currentDrills['cust_A_mine'][1].length, 1, 'level 1 is reachable');
    assert.equal(S.currentDrills['cust_A_mine'][2].length, 0, 'and the old level is cleared');
    // The repair is persisted, not only in memory: a reload must not undo it.
    assert.equal(JSON.parse(store.get('custom_drills'))['cust_A_mine'][1].length, 1);

    const resolved = S.resolveDrillLevel('cust_A_mine', 1);
    assert.deepEqual([resolved.level, resolved.stars, resolved.stored], [1, 1, true]);
    assert.ok(resolved.steps.length > 0);

    store.clear();
});

test('a custom drill copied into levels 2 and 3 is collapsed to level 1', () => {
    // What every import made before this fix: the same balls written into all
    // three levels. resolveDrillLevel() then saw a "stored" level for each
    // star, so `stars` was always 1 and the star control did nothing at all on
    // an imported drill.
    store.clear();
    const step = [[400, 4283, 20, 0, 50, 1, 1, 2, 4, 'back']];
    const copy = () => JSON.parse(JSON.stringify(step));
    store.set('custom_data', JSON.stringify({
        'custom-a': [{ name: 'Copied', key: 'cust_A_copied' }],
        'custom-b': [], 'custom-c': []
    }));
    store.set('custom_drills', JSON.stringify({
        'cust_A_copied': { 1: copy(), 2: copy(), 3: copy(), random: false }
    }));

    S.initData();

    const drill = S.currentDrills['cust_A_copied'];
    assert.deepEqual([drill[2].length, drill[3].length], [0, 0], 'the copies are gone');
    assert.equal(drill[1].length, 1, 'and the ball itself is untouched');

    // The repair is persisted, and it gives the star control back.
    assert.deepEqual(JSON.parse(store.get('custom_drills'))['cust_A_copied'][2], []);
    const at3 = S.resolveDrillLevel('cust_A_copied', 3);
    assert.deepEqual([at3.level, at3.stars], [1, 3]);

    store.clear();
});

test('a custom level that is not a copy is left alone', () => {
    // A drill whose level 2 was really tuned is somebody's work. The collapse
    // above compares exact bytes, so this one keeps its level - and keeps
    // playing it, which is what resolveDrillLevel() already supported.
    store.clear();
    const base = [[[400, 4283, 20, 0, 50, 1, 1, 2, 4, 'back']]];
    const tuned = [[[900, 4500, 60, -5, 50, 1, 1, 6, 1, 'top']]];
    store.set('custom_data', JSON.stringify({
        'custom-a': [{ name: 'Tuned', key: 'cust_A_tuned' }],
        'custom-b': [], 'custom-c': []
    }));
    store.set('custom_drills', JSON.stringify({
        'cust_A_tuned': { 1: base, 2: tuned, 3: base, random: false }
    }));

    S.initData();

    const drill = S.currentDrills['cust_A_tuned'];
    assert.equal(drill[2].length, 1, 'the tuned level survives');
    assert.deepEqual(drill[2], tuned);
    assert.deepEqual(drill[3], [], 'the level that WAS a copy is still collapsed');

    store.clear();
});

test('the shared CSV importer writes a custom drill at one stored level', () => {
    store.clear();
    S.initData();

    // showToast() and the menu close are the only DOM this path touches.
    const realDoc = globalThis.document;
    globalThis.document = { getElementById: () => null };
    let imported;
    try {
        imported = S.importCustomDrills(
            'Set;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps\n'
            + 'A;1;Imported;5;1;top;50;0;60;2\n'
            + 'A;2;Imported;5;1;top;30;-5;60;2\n'
        );
    } finally {
        globalThis.document = realDoc;
    }

    assert.equal(imported, true);
    const key = S.userCustomDrills['custom-a'].find(d => d.name === 'Imported').key;
    const drill = S.currentDrills[key];
    assert.equal(drill[1].length, 2, 'both steps are on the base level');
    assert.deepEqual([drill[2].length, drill[3].length], [0, 0], 'and nowhere else');

    // Which is what makes the star control a modifier instead of a level picker.
    const at3 = S.resolveDrillLevel(key, 3);
    assert.deepEqual([at3.level, at3.stars], [1, 3]);

    store.clear();
});
