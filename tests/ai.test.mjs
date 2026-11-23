/**
 * Unit tests for the assistant's deterministic core: the vocabulary and parser
 * in aiTerms.js, the matcher in aiMatch.js, the compiler in aiCompile.js and
 * the store in aiStore.js.
 *
 * Run with:  node --test tests/
 *
 * Zero dependencies, like tests/presets.test.mjs, and for the same reason:
 * these four modules import cleanly under bare Node. That is a hard
 * requirement of the design, not a convenience - it is what makes the whole of
 * Tier 0 testable with no browser, no key and no network.
 *
 * The localStorage stub is installed BEFORE any import, exactly as the preset
 * suite does, because aiStore.js and (through presets.js) the rest touch it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const { B, makeBall, normalizeBall, maxScatterFor, freqToBpm } = await import('../v2/js/ball.js');
const { DEFAULT_DRILLS } = await import('../v2/js/constants.js');
const { en } = await import('../v2/js/locales/en.js');
const { es } = await import('../v2/js/locales/es.js');
const { t } = await import('../v2/js/i18n.js');
const P = await import('../v2/js/presets.js');
const T = await import('../v2/js/aiTerms.js');
const M = await import('../v2/js/aiMatch.js');
const C = await import('../v2/js/aiCompile.js');
const A = await import('../v2/js/aiStore.js');

const library = P.DEFAULT_PRESETS.map(P.clonePreset);

// --- the ontology -----------------------------------------------------------

test('the intent ontology is exactly the four axes the ball array can express', () => {
    assert.deepEqual(T.ROLES, ['serve', 'push', 'drive', 'loop', 'block']);
    assert.deepEqual(T.ROTATIONS, ['top', 'back', 'side', 'flat']);
    assert.deepEqual(T.SIDES, ['bh', 'center', 'fh']);
    assert.deepEqual(T.DEPTHS, ['short', 'mid', 'long']);
});

test('a blank intent is neutral, not zero', () => {
    // 5 is the neutral point: intensity is a modifier on the role's own speed,
    // so 0 would mean "as slow as the table goes" and quietly halve every ball.
    assert.equal(T.emptyIntent().intensity, T.NEUTRAL_INTENSITY);
    assert.equal(T.NEUTRAL_INTENSITY, 5);
});

// --- Tier 0: the parser ----------------------------------------------------

test('the example sentence from the plan is exactly three shots', () => {
    const r = T.parseUtterance(
        'Saque corto a la derecha, cortado, luego cortado largo al revés y luego un top al medio fuerte'
    );
    assert.ok(r, 'the plan sentence must parse');
    assert.equal(r.intents.length, 3, JSON.stringify(r.intents.map(i => i.role)));
    assert.equal(r.unresolved, false, JSON.stringify(r.unknown));

    const [a, b, c] = r.intents;
    // {serve, back, short, fh} - and "cortado" modifies the serve already named
    // rather than becoming a shot of its own.
    assert.deepEqual([a.role, a.rotation, a.depth, a.side], ['serve', 'back', 'short', 'fh']);
    // {serve, back, long, bh} - no role word, so it inherits the serve before it.
    assert.deepEqual([b.role, b.rotation, b.depth, b.side], ['serve', 'back', 'long', 'bh']);
    // {loop, top, mid, center, high} - "un top" OPENS the shot, so it is a
    // loop; "al medio" is one idea and two axes.
    assert.deepEqual([c.role, c.rotation, c.depth, c.side], ['loop', 'top', 'mid', 'center']);
    assert.equal(c.intensity, T.INTENSITY.high);
});

test('a Spanish and an English spelling of one command give the same intents', () => {
    const es = T.parseUtterance('saque corto a la derecha');
    const en = T.parseUtterance('short serve to the forehand');
    assert.deepEqual(
        es.intents[0],
        en.intents[0],
        'the two languages are two spellings of one table, not two tables'
    );
    assert.equal(es.intents[0].role, 'serve');
    assert.equal(es.intents[0].depth, 'short');
    assert.equal(es.intents[0].side, 'fh');
});

test('accents do not stop a word matching', () => {
    // "reves" is stored folded and "revés" arrives raw. Folding only the
    // vocabulary - which this test exists to catch - makes the single most
    // common word in the table fail to match in half the shipped languages.
    const r = T.parseUtterance('cortado al revés');
    assert.equal(r.intents[0].side, 'bh');
    assert.equal(r.intents[0].rotation, 'back');
});

test('"saque" and "push" are one word with two readings, told by a depth word', () => {
    const serve = T.parseUtterance('saque corto');
    assert.equal(serve.intents[0].role, 'serve');

    const rally = T.parseUtterance('push b');
    assert.equal(rally.intents[0].role, 'push');

    // "push largo" is a serve, not a long rally push.
    assert.equal(T.parseUtterance('push largo').intents[0].role, 'serve');
    // An intensity word is not a depth word.
    assert.equal(T.parseUtterance('push b suave').intents[0].role, 'push');
});

test('"corte" is the push stroke, not a serve', () => {
    // The most natural way an Argentine player asks for a backspin push used
    // to come back as a SERVE: "corte" filled only the rotation slot, so the
    // role defaulted, and the ball was launched from below the table. The
    // word is now a role as well, and the depth-word rule is unchanged.
    const r = T.parseUtterance('corte al revés');
    assert.equal(r.intents[0].role, 'push');
    assert.equal(r.intents[0].rotation, 'back');
    assert.equal(r.intents[0].side, 'bh');

    // ...and it settles on the heavy backspin push, played UPWARD.
    const plan = C.buildPlan({ intents: r.intents, presets: library });
    assert.equal(plan.meta[0].presetId, 'preset_heavy_push');
    assert.ok(plan.steps[0][0][B.HEIGHT] > 0, `${plan.steps[0][0][B.HEIGHT]}`);

    // One rule, not two: a depth word still makes it a serve.
    assert.equal(T.parseUtterance('corte corto').intents[0].role, 'serve');
    assert.equal(T.parseUtterance('saque cortado corto').intents[0].role, 'serve');
    // The plural and the synonym behave the same way.
    assert.equal(T.parseUtterance('cortes a la derecha').intents[0].role, 'push');
    assert.equal(T.parseUtterance('empuje al revés').intents[0].role, 'push');
});

test('plural and diminutive adjectives are read, not dropped', () => {
    // "cortes" became a role word in this wave, and the adjective that makes it
    // the short-push drill had no plural in the table: the sentence parsed as a
    // PUSH at MID depth with "cortos" reported as a word nobody read (coverage
    // 50%), which offline is a drill that does the wrong thing in silence.
    const cases = [
        ['dos cortes cortos', 'short', null],
        ['cortes largos', 'long', null],
        ['cortes cortitos', 'short', null],
        ['cortes cortas', 'short', null],
        ['empujes cortos', 'short', null],
        ['cortes fuertes', null, T.INTENSITY.high],
        ['cortes suaves', null, T.INTENSITY.low]
    ];
    for (const [said, depth, intensity] of cases) {
        const r = T.parseUtterance(said);
        assert.ok(r, `${said} parsed to nothing`);
        assert.equal(r.intents[0].depth, depth, `${said} read depth ${r.intents[0].depth}`);
        assert.equal(r.intents[0].intensity, intensity ?? T.NEUTRAL_INTENSITY,
            `${said} read intensity ${r.intents[0].intensity}`);
        assert.equal(r.coverage, 100, `${said}: dropped ${JSON.stringify(r.dropped)}`);
    }

    // The role those land on is the ONE rule and not a new exception: a depth
    // word makes this entry a serve, "corte" included. So "corte corto" is a
    // short SERVE and a short PUSH cannot be asked for in words at all - the
    // push reading is the one with no depth word ("corte al revés"). Documented
    // in aiTerms.js and AGENTS.md; pinned here so a later change is deliberate.
    assert.equal(T.parseUtterance('cortes cortos').intents[0].role, 'serve');
    assert.equal(T.parseUtterance('corte corto').intents[0].role, 'serve');
    assert.equal(T.parseUtterance('cortes al revés').intents[0].role, 'push');
});

test('a leading request verb does not swallow the count', () => {
    // "haceme diez tops" used to come back with `reps: null` and "diez" listed
    // as a word nobody read: readCount() only looks at the START of the clause,
    // and the verb sits exactly where the number wants to be. The voseo forms
    // are the point - the app's own copy is rioplatense ("tocá", "elegí"), and
    // "decime" is the most natural way the audience asks.
    for (const said of [
        'diez tops',
        'hazme diez tops',
        'dame diez tops',
        'quiero diez tops',
        'haceme diez tops',
        'decime diez tops',
        'tirame diez tops',
        'mandame diez tops',
        'armame diez tops',
        'poneme diez tops',
        'necesito diez tops'
    ]) {
        const r = T.parseUtterance(said);
        assert.ok(r, `${said} parsed to nothing`);
        assert.equal(r.intents[0].reps, 10, `${said} lost the count`);
        assert.equal(r.coverage, 100, `${said}: dropped ${JSON.stringify(r.dropped)}`);
    }

    // The verb is cut in the FOLDED text and the rest keeps the user's accents,
    // and a sentence that starts with a shot is untouched.
    assert.equal(T.stripRequestVerbs('armá tres cortes'), 'tres cortes');
    assert.equal(T.stripRequestVerbs('haceme un corte con pelota'), 'un corte con pelota');
    assert.equal(T.stripRequestVerbs('saque corto'), 'saque corto');
    // A verb on each side of a connector is stripped per clause.
    const two = T.parseUtterance('haceme diez tops y dame tres cortes');
    assert.deepEqual(two.intents.map(i => i.reps), [10, 3]);
});

test('intentLabel() says the step in the user\'s language', () => {
    // It returned '' for EVERY intent: the label was stored as one resolved
    // string while `intentLabel()` read `p.label[lang]` - a property of a
    // string. Its only consumer is the assistant's `compose_drill` result, so
    // every step the model read back about its own drill had `"label": ""`.
    const back = T.parseUtterance('cortado largo al reves').intents[0];
    assert.equal(T.intentLabel(back, 'es'), 'cortado largo al reves');
    assert.equal(T.intentLabel(back, 'en'), 'backspin long backhand');

    // A side-only sentence still says something, in the requested language.
    const side = T.parseUtterance('push b').intents[0];
    assert.equal(T.intentLabel(side, 'es'), 'al reves');
    assert.equal(T.intentLabel(side, 'en'), 'backhand');

    // A role is named only when nothing more specific was said, and an unknown
    // value falls back to the value rather than to ''.
    assert.equal(T.intentLabel(T.parseUtterance('bloqueo').intents[0], 'es'), 'bloqueo');
    assert.equal(T.intentLabel(T.parseUtterance('bloqueo').intents[0], 'en'), 'block');
    // "al medio" is one idea and two axes (side + mid depth), so it reads back
    // as both - the same table that parsed it produces the words.
    assert.equal(T.intentLabel(T.parseUtterance('al medio').intents[0], 'es'), 'medio al medio');
    assert.equal(T.intentLabel(T.parseUtterance('al medio').intents[0], 'en'), 'mid the middle');
    assert.equal(T.intentLabel({ role: null, rotation: 'torpedo' }, 'es'), 'torpedo');
});

test('a ball word is filler, not a word nobody read', () => {
    // The app says "pelota" now, and a player says it too ("haceme un corte
    // con pelota"). Counting it as dropped would report an ordinary sentence as
    // half-understood and send it to the model for no reason.
    for (const said of [
        'corte al revés con pelota',
        'dos cortes al medio con pelotas',
        'push b, la pelota va al medio',
        'drive f con la bola'
    ]) {
        const r = T.parseUtterance(said);
        assert.ok(r, `${said} parsed to nothing`);
        assert.equal(r.coverage, 100, `${said}: dropped ${JSON.stringify(r.dropped)}`);
        assert.equal(r.unresolved, false, `${said}: unknown ${JSON.stringify(r.unknown)}`);
    }
});

test('a comma splits shots but not modifiers', () => {
    const two = T.parseUtterance('push b, drive f');
    assert.equal(two.intents.length, 2);
    assert.deepEqual([two.intents[0].role, two.intents[0].side], ['push', 'bh']);
    assert.deepEqual([two.intents[1].role, two.intents[1].side], ['drive', 'fh']);

    // ...but "a la derecha y fuerte" is one shot with two modifiers, not two
    // shots. A connector only breaks where the next part names a shot.
    const one = T.parseUtterance('drive a la derecha y fuerte');
    assert.equal(one.intents.length, 1);
    assert.equal(one.intents[0].side, 'fh');
    assert.equal(one.intents[0].intensity, T.INTENSITY.high);
});

test('a count is reps, and 3Push b needs no space', () => {
    const r = T.parseUtterance('3Push b');
    assert.equal(r.intents.length, 1);
    assert.equal(r.intents[0].role, 'push');
    assert.equal(r.intents[0].reps, 3);
    // and the other spellings of the same idea
    assert.equal(T.parseUtterance('push b x3').intents[0].reps, 3);
    assert.equal(T.parseUtterance('push b 3 veces').intents[0].reps, 3);
    assert.equal(T.parseUtterance('tres push b').intents[0].reps, 3);
});

test('a tempo is not a repetition', () => {
    const r = T.parseUtterance('push b 70 bpm');
    assert.equal(r.intents[0].bpm, 70);
    assert.equal(r.intents[0].reps, null);
});

test('"preset <name>" resolves against your own library', () => {
    const r = T.parseUtterance('preset Heavy backspin push a la derecha', { presets: library });
    assert.equal(r.intents[0].presetId, 'preset_heavy_push');
    // ...and the rest of the clause still says something about it
    assert.equal(r.intents[0].side, 'fh');
    assert.equal(r.intents[0].note, 'Heavy backspin push');
});

test('a name in another language still resolves', () => {
    // Stored preset names are never translated (AGENTS.md), so matching has to
    // be on the folded name rather than on a dictionary.
    const local = [P.normalizePreset({ id: 'mine', name: 'Saque Seguro', speed: 1.5, spin: 1, type: 'top', height: 40, drop: -5 })];
    assert.equal(T.parseUtterance('preset saque seguro', { presets: local }).intents[0].presetId, 'mine');
});

test('junk returns null instead of throwing', () => {
    for (const junk of ['empa/foo ??? ///', '', '   ', '???', null, undefined, 42, {}, []]) {
        assert.equal(T.parseUtterance(junk), null, JSON.stringify(junk));
    }
});

test('a partly understood sentence is not a dead end', () => {
    const r = T.parseUtterance('push b y luego un longitudinally squiggly thing');
    assert.ok(r, 'the first half still parsed');
    assert.equal(r.unresolved, true, 'and the assistant knows to offer the model tier');
    assert.ok(r.unknown.includes('thing'), JSON.stringify(r.unknown));
});

test('the parser cannot be pushed outside the ontology', () => {
    const r = T.parseUtterance('drive a la izquierda corto fuerte 9999 veces 999 bpm lateral plano');
    const i = r.intents[0];
    assert.ok(T.ROLES.includes(i.role));
    assert.ok(T.ROTATIONS.includes(i.rotation));
    assert.ok(T.SIDES.includes(i.side));
    assert.ok(T.DEPTHS.includes(i.depth));
    assert.ok(i.intensity >= 0 && i.intensity <= 10);
    // bpm and reps are left to makeBall()'s clamps; the parser does not bound
    // them itself, so the ONE place that clamps them is still the one place.
});

// --- the drop sign ----------------------------------------------------------

test('the drop sign matches the app\'s own factory data', () => {
    // The three sources this test exists to keep agreeing: constants.js, the
    // vocabulary, and the compiler. The wrong version was in three comments at
    // once, so it is asserted against the DATA rather than against a comment.
    const pushB = DEFAULT_DRILLS['push(b)'][1][0][0];
    const pushF = DEFAULT_DRILLS['push(f)'][1][0][0];
    assert.equal(pushB[B.DROP], -5, 'push(b) is the backhand side');
    assert.equal(pushF[B.DROP], +5, 'push(f) is the forehand side');

    assert.equal(C.SIDE_DROP.bh, pushB[B.DROP], 'backhand is a negative drop');
    assert.equal(C.SIDE_DROP.fh, pushF[B.DROP], 'forehand is a positive drop');
    assert.equal(C.SIDE_DROP.center, 0);

    // ...and end to end, through the words a user would actually say.
    assert.equal(C.compile(T.parseUtterance('corto al revés').intents[0])[0][0][B.DROP], -5);
    assert.equal(C.compile(T.parseUtterance('corto a la derecha').intents[0])[0][0][B.DROP], +5);
});

// --- the compiler -----------------------------------------------------------

test('the plan\'s compiler table', () => {
    const table = [
        // utterance,            speed, spin, type,  height, bpm
        // The two serves are NEGATIVE and that is the point: a service is
        // played down onto the receiver's half. They used to be 30 and 55 -
        // positive, above the table, which is a rally trajectory.
        ['saque corto', 4.5, 2.5, 'back', -35, 60],
        ['saque largo', 5.5, 3, 'back', -45, 60],
        ['push b', 1.5, 4, 'back', 45, 45],
        ['drive f', 5, 3, 'top', 55, 72],
        ['loop f', 4, 3.5, 'back', 60, 60],
        ['bloqueo', 2, 1, 'top', 70, 80]
    ];
    for (const [utterance, speed, spin, type, height, bpm] of table) {
        const intent = T.parseUtterance(utterance).intents[0];
        // Compile with no preset: the defaults table, not the matcher.
        const ball = C.compile(intent, null)[0][0];
        const where = `${utterance} -> ${ball.join(' ')}`;
        assert.equal(ball[B.SPEED], speed, `speed of ${utterance} in ${where}`);
        assert.equal(ball[B.SPIN], spin, `spin of ${utterance} in ${where}`);
        assert.equal(ball[B.TYPE], type, `type of ${utterance} in ${where}`);
        assert.equal(ball[B.HEIGHT], height, `height of ${utterance} in ${where}`);
        assert.equal(freqToBpm(ball[B.FREQ]), bpm, `bpm of ${utterance} in ${where}`);
    }
});

test('intensity moves the speed and nothing else', () => {
    const soft = C.compile(T.parseUtterance('drive b suave').intents[0], null)[0][0];
    const plain = C.compile(T.parseUtterance('drive b').intents[0], null)[0][0];
    const hard = C.compile(T.parseUtterance('drive b fuerte').intents[0], null)[0][0];

    assert.ok(soft[B.SPEED] < plain[B.SPEED], 'suave is slower');
    assert.ok(hard[B.SPEED] > plain[B.SPEED], 'fuerte is faster');
    // "fuerte" is a speed, never a scatter: a drill must not surprise you
    // mid-rally because a word was ambiguous.
    assert.equal(soft[B.SCATTER], 0);
    assert.equal(hard[B.SCATTER], 0);
    assert.equal(soft[B.HEIGHT], plain[B.HEIGHT]);
    assert.equal(hard[B.HEIGHT], plain[B.HEIGHT]);
});

test('intensity is bounded to +/-2', () => {
    const plain = C.compile({ role: 'drive', intensity: 5, side: 'bh' }, null)[0][0];
    const max = C.compile({ role: 'drive', intensity: 10, side: 'bh' }, null)[0][0];
    const min = C.compile({ role: 'drive', intensity: 0, side: 'bh' }, null)[0][0];
    assert.equal(max[B.SPEED] - plain[B.SPEED], 2);
    assert.equal(plain[B.SPEED] - min[B.SPEED], 2);
});

test('scatter stays opt-in and inside the table', () => {
    const ball = C.compile({ role: 'drive', side: 'fh', scatter: true }, null)[0][0];
    assert.ok(ball[B.SCATTER] > 0, '"con dispersion" is the one way to get scatter');
    assert.ok(Math.abs(ball[B.DROP]) + ball[B.SCATTER] <= 10);

    // An extreme drop leaves the scatter nothing to work with.
    const edge = C.compile({ role: 'drive', side: 'fh', drop: 10, scatter: true }, null);
    for (const b of (edge[0] || [])) {
        assert.ok(Math.abs(b[B.DROP]) + b[B.SCATTER] <= 10);
    }
    assert.equal(maxScatterFor(10), 0);
});

test('every compiled ball survives normalizeBall unchanged', () => {
    // The strongest single guarantee in the file: nothing this module emits
    // needs the editor to repair it. If makeBall() and normalizeBall() ever
    // disagree, this is where it shows.
    const sentences = [
        'saque corto a la derecha', 'saque largo al revés', 'push b', 'drive f fuerte',
        'loop f suave', 'bloqueo al medio', 'corto al revés con dispersion',
        'drive al medio 999 veces 999 bpm', 'loop fuerte lateral', 'saque plano'
    ];
    for (const s of sentences) {
        const intent = T.parseUtterance(s).intents[0];
        for (const step of C.compile(intent, null)) {
            for (const ball of step) {
                const before = ball.join('|');
                assert.equal(normalizeBall(ball.slice()).join('|'), before, `${s} -> ${before}`);
            }
        }
    }
});

test('no array is hand-built: spin is capped by speed on the way out', () => {
    // A hand-built array would let speed 10 keep its spin. makeBall() cannot.
    const impossible = C.compile({ role: 'drive', speed: 10, spin: 9, side: 'bh' }, null);
    for (const ball of impossible[0]) {
        assert.ok(ball[B.SPEED] <= 10);
        assert.ok(Math.abs(ball[B.TOP] - ball[B.BOT]) / 2 / 342 <= 10);
    }
    // ...and explicitly: the table takes no spin at all at speed 10.
    const flat = C.compile({ role: 'drive', intensity: 10, side: 'bh' }, null)[0][0];
    assert.ok(flat[B.SPIN] >= 0);
});

test('the active flag is 1, never undefined', () => {
    // The bug this guards: `undefined` means ON to the runner, so a compiler
    // that omitted it would be right by luck. It is written explicitly.
    const ball = C.compile(T.parseUtterance('push b').intents[0], null)[0][0];
    assert.equal(ball[B.ACTIVE], 1);
    assert.notEqual(ball[B.ACTIVE], undefined);
});

// --- the matcher ------------------------------------------------------------

test('a short serve finds a short serve preset, never a rally ball', () => {
    // The retune moved the serves onto the validated two-bounce recipe
    // (short_under 2/5, short_side 2.5/4). Both are backspin serves with a
    // Short depth and a negative height; the sidespin one sits nearer the
    // role's nominal speed of 4.5, so it is the one that wins now. Before the
    // retune the two scored identically and the ORDER of the library decided,
    // which is why this expected `preset_short_under`. What has not moved is
    // the half of the library: a serve sentence selects a serve preset.
    const intent = T.parseUtterance('saque corto a la derecha').intents[0];
    const m = M.matchPreset(intent, library);
    assert.ok(m, JSON.stringify(M.rankPresets(intent, library)));
    assert.equal(m.preset.id, 'preset_short_side', JSON.stringify(m.preset));
    assert.ok(M.isServePreset(m.preset), 'a two-bounce serve');
    assert.ok(m.preset.depths.some(d => d.label === 'Short'), 'and it claims the depth word');
});

test('a rally ball is never offered for a serve', () => {
    // The mirror of "a two-bounce serve is never offered as a rally stroke".
    // While the serves were fast this hole was invisible; once their speed is
    // the validated 2-3, a 5-speed drive is closer to the role's nominal 4.5
    // and carries a Short depth label too, so "saque corto" selected a Fast
    // drive and the readout named it.
    for (const said of ['saque corto a la derecha', 'saque largo al reves', 'saque cortado corto al reves']) {
        const intent = T.parseUtterance(said).intents[0];
        const ranked = M.rankPresets(intent, library, 20);
        assert.ok(ranked.length, `${said}: serve presets remain`);
        const rally = ranked.filter(r => !M.isServePreset(library.find(p => p.id === r.id)));
        assert.deepEqual(rally.map(r => r.id), [], `${said} ranking`);
        const plan = C.buildPlan({ intents: [intent], presets: library });
        assert.ok(plan.steps[0][0][B.HEIGHT] < 0, `${said} -> ${plan.steps[0][0][B.HEIGHT]}`);
    }
});

test('matching is geometric, not by name', () => {
    // Rename every preset into Spanish and the match is unchanged: the score
    // reads type, spin, speed, height, drop and the axis labels, never a name.
    const renamed = library.map(p => ({ ...p, name: 'preset sin nombre ' + p.id }));
    const a = M.matchPreset(T.parseUtterance('saque corto a la derecha').intents[0], library);
    const b = M.matchPreset(T.parseUtterance('saque corto a la derecha').intents[0], renamed);
    assert.equal(a.preset.id, b.preset.id);
});

test('"cortado" is carried by type and spin, not by the word', () => {
    // Every shipped preset is named in English, so a name-based matcher would
    // score identically here. The heavy backspin push is the only one that is
    // backspin AND actually loaded.
    const intent = { role: 'push', rotation: 'back', intensity: 5, side: 'bh' };
    const ranked = M.rankPresets(intent, library);
    assert.equal(ranked[0].id, 'preset_heavy_push');
    assert.ok(ranked[0].parts.rotation < ranked.find(r => r.id === 'preset_safe_push').parts.rotation);
});

test('an intent the library cannot serve is null, not a bad guess', () => {
    // A flat, very soft, forehand block is not a ball in this library. The
    // assistant has to be able to say "I did not find one", because
    // `usedFallback` is what the readout is built on.
    const intent = { role: 'block', rotation: 'flat', side: 'fh', depth: 'long', intensity: 0 };
    const m = M.matchPreset(intent, library);
    assert.equal(m, null, JSON.stringify(M.rankPresets(intent, library)));

    const plan = C.buildPlan({ intents: [intent], presets: library });
    assert.equal(plan.meta[0].usedFallback, true);
    assert.equal(plan.meta[0].presetId, null);
    // ...and it still produced a playable ball.
    assert.equal(plan.steps.length, 1);
});

test('a named preset the intent asked for is honoured over re-matching', () => {
    const intent = { role: 'block', rotation: 'flat', side: 'fh', depth: 'long', intensity: 0, presetId: 'preset_fast_drive' };
    const plan = C.buildPlan({ intents: [intent], presets: library });
    assert.equal(plan.meta[0].presetId, 'preset_fast_drive');
    assert.equal(plan.meta[0].usedFallback, false);
    assert.equal(plan.steps[0][0][B.SPEED], 5 - 2, 'the preset speed, less the soft modifier');

    // At neutral intensity the preset's own numbers come through untouched.
    const plain = C.buildPlan({ intents: [{ ...intent, intensity: 5 }], presets: library });
    assert.equal(plain.steps[0][0][B.SPEED], 5);
});

test('a two-bounce serve is never offered as a rally stroke', () => {
    // The serve presets are negative-height balls. A drive with no named
    // rotation has nothing to disagree with, and used to match a serve on
    // speed and a neutral drop - which then inherited the negative height.
    const intent = { role: 'drive', rotation: null, side: 'fh', depth: null, intensity: 7.5 };
    const ranked = M.rankPresets(intent, library, 20);
    assert.ok(ranked.length, 'rally presets remain');
    assert.ok(!ranked.some(r => M.isServePreset(library.find(p => p.id === r.id))),
        'no negative-height preset is a candidate');
    const plan = C.buildPlan({ intents: [{ ...intent, intensity: T.NEUTRAL_INTENSITY }], presets: library });
    assert.ok(plan.steps[0][0][B.HEIGHT] > 0, `${plan.steps[0][0][B.HEIGHT]}`);
});

test('a matched preset wins the depth and the side', () => {
    // The plan's own example: the preset's Long is height 55, not the nominal
    // 70, and that is the whole reason the preset is the source of truth.
    // A RALLY stroke. A serve is the documented exception and has its own test,
    // because "the preset owns the height" is precisely the rule that put serves
    // back above the table.
    const intent = T.parseUtterance('loop b largo').intents[0];
    const plan = C.buildPlan({ intents: [intent], presets: library });
    const m = M.matchPreset(intent, library);
    if (m) {
        assert.equal(plan.steps[0][0][B.HEIGHT], m.preset.depths.find(d => d.label === 'Long').height);
    }
    // With no preset, the nominal table is used instead.
    const bare = C.compile({ ...intent, presetId: null }, null);
    assert.equal(bare[0][0][B.HEIGHT], T.DEPTH_HEIGHT.long);
});

test('a serve still matches a preset, which the negative heights nearly broke', () => {
    // At the time every preset was a rally shot with a POSITIVE height, and a
    // serve is now -35 or -50. Scoring one number against the other saturated
    // the depth term and pushed every preset past MATCH_THRESHOLD: correcting
    // the sign made serves stop matching presets entirely. A serve is
    // therefore scored against its depth LABEL, which is the word the sentence
    // actually used. The shipped serves are negative now, but a user's own
    // presets can still be rally-shaped.
    const short = M.matchPreset(T.parseUtterance('saque corto a la derecha').intents[0], library);
    assert.ok(short, 'a short serve still finds a preset');
    const long = M.matchPreset(T.parseUtterance('saque largo a la derecha').intents[0], library);
    assert.ok(long, 'a long serve still finds a preset');
    assert.ok(short && long && short.preset.id !== long.preset.id,
       `short -> ${short?.preset.id}, long -> ${long?.preset.id}`);
});

test('a rename does not change how a serve is scored', () => {
    const renamed = library.map(p2 => ({ ...p2, name: 'preset sin nombre ' + p2.id }));
    const a = M.matchPreset(T.parseUtterance('saque largo a la derecha').intents[0], library);
    const b = M.matchPreset(T.parseUtterance('saque largo a la derecha').intents[0], renamed);
    assert.equal(a.preset.id, b.preset.id);
});

test('a matched preset cannot put a serve back above the table', () => {
    // Reported as "the serve put the height back to 5". It did: SERVE_HEIGHTS is
    // negative, but a matched preset owns the height everywhere else, and every
    // preset's depth axis is positive - so a short sidespin serve came out at
    // +5 and a long one at +75. The band is what "serve" means; it is not the
    // preset's to override. The preset still owns speed, spin, type and drop.
    for (const [utterance, expected] of [
        ['saque cortado corto al reves', -35],
        ['saque cortado largo a la derecha', -45]
    ]) {
        const intent = T.parseUtterance(utterance).intents[0];
        const plan = C.buildPlan({ intents: [intent], presets: library });
        const matched = plan.meta[0]?.presetName;
        assert.ok(matched, `${utterance} matched no preset at all`);
        assert.equal(plan.steps[0][0][B.HEIGHT], expected,
            `${utterance} via ${matched} -> ${plan.steps[0][0][B.HEIGHT]}`);
    }
});

test('a rally stroke keeps its positive height', () => {
    // The fix is for serves only. A drive or a loop is still played upward.
    const drive = C.buildPlan({ intents: [T.parseUtterance('drive f fuerte').intents[0]], presets: library });
    assert.ok(drive.steps[0][0][B.HEIGHT] > 0, `${drive.steps[0][0][B.HEIGHT]}`);
});

test('a preset whose NAME promises sidespin is flagged, so the step can say so', () => {
    // Reported against the shipped library: "saque cortado largo a la derecha"
    // matched "Long sidespin serve" and the step carried no manual-head chip,
    // because the chip was driven by the INTENT while the preset's stored type
    // is `back`. The two arrays are identical - sidespin is the head turned by
    // hand, not a gear the robot has - so the name is the only field that can
    // tell a manual-head preset from a plain cut.
    //
    // The rule chosen is to SURFACE it, not to refuse the preset. Refusing it
    // was tried first and the shipped library then matched "Heavy backspin
    // push" - a rally preset at speed 1.5 - inside a serve, because the under
    // serves spin 1-1.5 where a cut wants 3.5. The preset was the right ball;
    // the missing chip was the bug.
    const plain = T.parseUtterance('saque cortado largo a la derecha').intents[0];
    assert.equal(plain.rotation, 'back', 'a plain cut is not a sidespin ask');
    const plan = C.buildPlan({ intents: [plain], presets: library });
    assert.ok(plan.meta[0].presetName, 'it still matches a preset');
    assert.equal(M.hasSideSpinName(plan.meta[0].presetName), true,
        `aiUi.js must put the manual-head chip on ${plan.meta[0].presetName}`);
    // ...and mechanically the ball is still the backspin serve the sentence meant.
    assert.equal(plan.steps[0][0][B.TYPE], 'back');

    // The detector reads a name, not a preset object, so it works for the model
    // tier too - which is the other way a sidespin preset can arrive.
    assert.equal(M.hasSideSpinName('Long sidespin serve'), true);
    assert.equal(M.hasSideSpinName('Short side-spin serve'), true);
    assert.equal(M.hasSideSpinName('Long under serve'), false);
    assert.equal(M.hasSideSpinName(undefined), false);
    assert.equal(M.isSideSpinPreset({ name: 'Saque lateral' }), false, 'a stored name is not parsed for intent');

    // A sidespin SENTENCE still matches a sidespin preset and is flagged.
    const side = T.parseUtterance('saque lateral corto a la derecha').intents[0];
    assert.equal(side.rotation, 'side');
    const sm = M.matchPreset(side, library);
    assert.ok(sm, 'a sidespin serve still matches');
    assert.ok(M.hasSideSpinName(sm.preset.name), sm.preset.name);
});

test('"Topspin loop" is stored as topspin', () => {
    // The name has always said Topspin and a loop IS a topspin ball. Stored as
    // backspin it both played the wrong rotation AND made the matcher read it
    // as a backspin preset, so a backspin serve chose it over the sidespin
    // serve the sentence actually meant.
    const loop = library.find(p => p.id === 'preset_loop');
    assert.equal(loop.type, 'top', `preset_loop.type is ${loop.type}`);
});

test('a stroke can be read from a preset name, in either language, or not at all', () => {
    // The vocabulary is the parser's own, so a preset the user named in Spanish
    // reads as well as the shipped English ones - that is the whole reason this
    // reads `VOCAB.role` instead of a private word list.
    assert.equal(T.roleFromName('Topspin loop'), 'loop');
    assert.equal(T.roleFromName('Fast drive'), 'drive');
    assert.equal(T.roleFromName('Heavy backspin push'), 'push');
    assert.equal(T.roleFromName('Short under serve'), 'serve');
    assert.equal(T.roleFromName('Corte corto'), 'push');
    assert.equal(T.roleFromName('Saque al revés'), 'serve');
    // A name that names no stroke claims nothing. That is NEUTRAL, not a
    // mismatch: it is what keeps a library of renamed presets geometric.
    for (const name of ['Mi preset', 'pelota 3', 'preset sin nombre', '', null, undefined, 42, {}]) {
        assert.equal(T.roleFromName(name), null, String(name));
    }
});

test('a preset whose NAME says another stroke does not beat the right one', () => {
    // Reported from a screenshot: "haceme diez tops cortos al revés" is a
    // topspin loop, and the chip said "Fast drive" - while the step label next
    // to it said "Loop top ...". Both are `top`, both claim Short and the
    // backhand, and the drive was a tenth of the score closer on speed, so the
    // geometry alone picked the wrong STROKE. The name is the only field that
    // says which stroke the preset's author meant.
    const intent = T.parseUtterance('haceme diez tops cortos al revés').intents[0];
    assert.equal(intent.role, 'loop');

    const ranked = M.rankPresets(intent, library, 20);
    const loop = ranked.find(r => r.id === 'preset_loop');
    const drive = ranked.find(r => r.id === 'preset_fast_drive');
    assert.ok(loop && drive, JSON.stringify(ranked.map(r => r.id)));
    assert.equal(loop.parts.nameRole, 0, 'the loop is named after the stroke that was asked for');
    assert.equal(drive.parts.nameRole, 1, 'the drive is named after another one');
    assert.ok(loop.score < drive.score, JSON.stringify(ranked));
    assert.equal(M.matchPreset(intent, library).preset.id, 'preset_loop');
});

test('the name breaks a tie between two presets that are the same ball', () => {
    // The strongest form of the rule: identical numbers, so ONLY the name can
    // decide. The drive is first in the list, so the order cannot be what wins.
    const ball = {
        speed: 4, spin: 3.5, type: 'top', height: 30, drop: 0, bpm: 60,
        placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
        depths: [{ label: 'Short', height: 20 }, { label: 'Mid', height: 30 }, { label: 'Long', height: 40 }]
    };
    const loop = { ...ball, id: 'named_loop', name: 'Topspin loop' };
    const drive = { ...ball, id: 'named_drive', name: 'Fast drive' };
    const intent = T.parseUtterance('dos tops cortos al revés').intents[0];
    assert.equal(intent.role, 'loop');

    assert.equal(M.matchPreset(intent, [drive, loop]).preset.id, 'named_loop');
    // ...and with no stroke in either name the numbers decide, which here is
    // the order: the rule is neutral, never a second lookup.
    const anonymous = [{ ...drive, name: 'Mi preset' }, { ...loop, name: 'El otro' }];
    assert.equal(M.matchPreset(intent, anonymous).preset.id, 'named_drive');
    // An intent that never said what the shot was does not vote on names at all.
    const noRole = { ...T.emptyIntent(), side: 'bh' };
    const scored = M.scorePreset(noRole, loop);
    assert.equal(scored.relevant.nameRole, false);
    assert.equal(scored.parts.nameRole, 0);
});

test('a preset axis is narrowed by what the sentence asked for', () => {
    const preset = P.normalizePreset({
        id: 'axes', name: 'Axes', speed: 4, spin: 1, type: 'top', height: 50, drop: 0,
        placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
        depths: [{ label: 'Short', height: 30 }, { label: 'Mid', height: 50 }, { label: 'Long', height: 70 }]
    });
    // One side and one depth -> exactly one ball.
    const one = C.compile({ role: 'drive', side: 'fh', depth: 'long' }, { preset });
    assert.equal(one.length, 1);
    assert.equal(one[0][0][B.DROP], 5);
    assert.equal(one[0][0][B.HEIGHT], 70);

    // A side but no depth -> one placement at each depth, depth outermost.
    const all = C.compile({ role: 'drive', side: 'fh' }, { preset });
    assert.equal(all.length, 3);
    assert.deepEqual(all.map(s => s[0][B.HEIGHT]), [30, 50, 70]);

    // Neither -> the full 3x3, in the same order the preset editor uses.
    const full = C.compile({ role: 'drive' }, { preset });
    assert.equal(full.length, 9);
    assert.deepEqual(full.map(s => s[0][B.DROP]), [-5, 0, 5, -5, 0, 5, -5, 0, 5]);
});

test('variants and sequence are the same three modes the editor offers', () => {
    const preset = P.normalizePreset({
        id: 'axes', name: 'Axes', speed: 4, spin: 1, type: 'top', height: 50, drop: 0,
        placements: [{ label: 'BH', drop: -5 }, { label: 'Center', drop: 0 }, { label: 'FH', drop: 5 }],
        depths: [{ label: 'Short', height: 30 }, { label: 'Mid', height: 50 }, { label: 'Long', height: 70 }]
    });
    const variants = C.compile({ role: 'drive', variants: 'variants' }, { preset });
    assert.equal(variants.length, 1, 'one step');
    assert.equal(variants[0].length, 9, 'holding every combination');

    const sequence = C.compile({ role: 'drive', variants: 'sequence' }, { preset });
    assert.equal(sequence.length, 9, 'one step per combination');
    assert.ok(sequence.every(s => s.length === 1));
});

// --- the store --------------------------------------------------------------

test('a draft is named from the sentence that built it', () => {
    // The card titled itself "Step 1" directly above a first step labelled
    // "Step 1 — ...", because a Tier 0 draft had no name at all and the
    // fallback was `t('ai.step', { n: 1 })`.
    assert.equal(A.draftNameFrom('saque cortado corto al revés'), 'saque cortado corto al revés');
    assert.equal(A.draftNameFrom('  push b,   drive f  '), 'push b, drive f', 'whitespace is flattened');
    assert.equal(A.draftNameFrom(''), '');
    assert.equal(A.draftNameFrom(null), '');

    // Long sentences are cut on a WORD: a name that stops mid-word
    // ("saque cortado larg") reads as a fault rather than as a limit.
    const long = 'saque cortado corto al revés y después dos tops fuertes largos al medio';
    const name = A.draftNameFrom(long);
    assert.ok(name.length <= 40, `${name.length}: ${name}`);
    assert.ok(long.startsWith(name), `not a prefix: ${name}`);
    assert.ok(/[\p{L}\p{N},]$/u.test(name), `not cut on a boundary: ${name}`);
});

test('a drill with no name gets the app\'s own default, never "Draft"', () => {
    store.clear();
    A.loadAiDrills();
    const steps = C.buildPlan({ intents: T.parseUtterance('push b').intents }).steps;
    const saved = A.persistDrill({ name: '   ', steps });
    assert.ok(saved, 'it is saved');
    // Stored data is never translated, so the point is that the English
    // literal 'Draft' is not what an app in Spanish writes into a user's list.
    assert.notEqual(saved.name, 'Draft');
    assert.ok(saved.name && saved.name.trim().length > 0, saved.name);
    assert.equal(saved.name, t('drill.newDrill'));
});

test('every example chip is a sentence Tier 0 reads completely', () => {
    // Three tappable examples are the first thing a new user sees, and the only
    // thing teaching the grammar. They are dictionary values, so they can rot
    // into something the vocabulary does not read - this parses all six in both
    // languages and says so per string.
    for (const [lang, dict] of [['en', en], ['es', es]]) {
        for (const n of [1, 2, 3]) {
            const said = dict.ai[`example${n}`];
            assert.ok(typeof said === 'string' && said.trim().length > 3, `${lang} ai.example${n}`);
            const r = T.parseUtterance(said);
            assert.ok(r, `${lang}: "${said}" parsed to nothing`);
            assert.equal(r.coverage, 100,
                `${lang}: "${said}" reads ${r.coverage}% (dropped ${JSON.stringify(r.dropped)})`);
            const plan = C.buildPlan({ intents: r.intents, presets: library });
            assert.ok(plan.steps.length >= 1, `${lang}: "${said}" built no steps`);
        }
    }
});

test('an AI drill round-trips through localStorage', () => {
    store.clear();
    A.loadAiDrills();
    const steps = C.buildPlan({ intents: T.parseUtterance('push b, drive f').intents, presets: library }).steps;
    const saved = A.persistDrill({ name: 'Saque + drive', steps, source: 'voice' });

    assert.ok(saved, JSON.stringify(A.getAiDrills()));
    assert.equal(A.aiDrillCount(), 1);
    assert.equal(A.getAiDrill(saved.key).name, 'Saque + drive');
    assert.equal(A.getAiDrill(saved.key).source, 'voice');
    assert.deepEqual(A.getAiDrill(saved.key).steps, steps);

    // and a reload sees the same thing
    A.loadAiDrills();
    assert.equal(A.aiDrillCount(), 1);
});

test('a hostile drill name from "the model" cannot reach a key or a selector', () => {
    store.clear();
    A.loadAiDrills();
    const steps = C.buildPlan({ intents: T.parseUtterance('push b').intents }).steps;
    const hostile = '<img src=x onerror="window.__pwned=1">" ] 🔥 ' + 'x'.repeat(400);

    const saved = A.persistDrill({ name: hostile, steps });
    assert.ok(saved, 'it is still saved');

    // The KEY is the clock, never the model's text - that is the whole rule.
    assert.match(saved.key, /^ai_[0-9a-z]+_[0-9a-z]+$/);
    assert.ok(!saved.key.includes('img'));
    assert.ok(!saved.key.includes('pwned'));
    // so interpolating it into a [data-key="..."] selector cannot throw
    assert.doesNotThrow(() => document_keySelector(saved.key));

    // The NAME is kept as typed (it is the user's data, like any other), and
    // capped, and the panel renders it with textContent.
    assert.ok(saved.name.length <= 40);
    assert.ok(saved.name.includes('onerror'), 'the text is preserved, not mangled');
});

test('a corrupt AI store is empty, never a crash', () => {
    for (const junk of ['{not json', 'null', '"a string"', '{"a":1}', '[42, null, {"key":"k"}]']) {
        store.set('nova_ai_drills', junk);
        A.loadAiDrills();
        assert.ok(Array.isArray(A.getAiDrills()), `junk survived as an array: ${junk}`);
    }
    store.set('nova_ai_drills', '[{"key":"k","name":"n","steps":[["not a ball"]]}]');
    A.loadAiDrills();
    assert.equal(A.aiDrillCount(), 0, 'a step of junk balls is not a drill');
});

test('persistDrill is the only funnel, and it refuses an empty drill', () => {
    store.clear();
    A.loadAiDrills();
    assert.equal(A.persistDrill({ name: 'x', steps: [] }), null);
    assert.equal(A.persistDrill({ name: 'x', steps: 'nope' }), null);
    assert.equal(A.persistDrill({}), null);
    assert.equal(A.aiDrillCount(), 0);
});

test('drafts live in memory and ops cannot corrupt them', () => {
    store.clear();
    A.loadAiDrills();
    const plan = C.buildPlan({ intents: T.parseUtterance('push b, drive f').intents });
    A.setDraft({ ...plan, meta: [...plan.meta] });
    assert.equal(A.getDraft().steps.length, 2);
    assert.equal(A.aiDrillCount(), 0, 'a draft is never written by being built');

    A.applyDraftOps([{ op: 'remove', index: 0 }]);
    assert.equal(A.getDraft().steps.length, 1);
    A.applyDraftOps([{ op: 'add', step: plan.steps[0], index: 99 }]);
    assert.equal(A.getDraft().steps.length, 2);
    A.applyDraftOps([{ op: 'remove', index: 99 }, { op: 'nonsense' }, null, 'x']);
    assert.equal(A.getDraft().steps.length, 2, 'out-of-range and junk ops are no-ops');
    A.clearDraft();
    assert.equal(A.getDraft(), null);
});

test('moving to a custom set mints a folded key and leaves the IA store', () => {
    store.clear();
    A.loadAiDrills();
    const steps = C.buildPlan({ intents: T.parseUtterance('push b').intents }).steps;
    const saved = A.persistDrill({ name: 'Saque Rápido "A" 🔥', steps });

    const currentDrills = {};
    const userCustomDrills = { 'custom-a': [], 'custom-b': [], 'custom-c': [] };
    let savedData = null, savedDrills = false;
    const deps = {
        currentDrills,
        userCustomDrills,
        setCustomData: () => { savedData = JSON.stringify(userCustomDrills); },
        saveDrillsToStorage: () => { savedDrills = true; }
    };

    const key = A.moveToCustom(saved.key, 'custom-b', deps);
    assert.ok(key, 'the move happened');
    assert.match(key, /^cust_B_[A-Za-z0-9._#\-\[\]><+()_]+\d+$/);
    assert.doesNotThrow(() => document_keySelector(key));
    assert.equal(currentDrills[key][1].length, steps.length);
    assert.equal(userCustomDrills['custom-b'].length, 1);
    assert.equal(userCustomDrills['custom-b'][0].name, 'Saque Rápido "A" 🔥', 'the name moves verbatim');
    assert.ok(savedData && savedDrills, 'both stores were written');
    assert.equal(A.aiDrillCount(), 0, 'and it is no longer an AI drill');
    assert.equal(A.getAiDrill(saved.key), null);
});

test('a move that cannot happen is refused, not half-done', () => {
    store.clear();
    A.loadAiDrills();
    const steps = C.buildPlan({ intents: T.parseUtterance('push b').intents }).steps;
    const saved = A.persistDrill({ name: 'x', steps });
    const deps = {
        currentDrills: {}, userCustomDrills: { 'custom-a': [], 'custom-b': [], 'custom-c': [] },
        setCustomData: () => {}, saveDrillsToStorage: () => {}
    };
    assert.equal(A.moveToCustom(saved.key, 'custom-z', deps), null, 'unknown category');
    assert.equal(A.moveToCustom('missing', 'custom-a', deps), null, 'unknown key');
    assert.equal(A.moveToCustom(saved.key, 'custom-a', {}), null, 'missing deps');
    assert.equal(A.aiDrillCount(), 1, 'and the drill is still there');
});

test('a full IA category refuses new drills rather than evicting the old ones', () => {
    store.clear();
    A.loadAiDrills();
    const steps = C.buildPlan({ intents: T.parseUtterance('push b').intents }).steps;
    const list = Array.from({ length: A.MAX_AI_DRILLS }, (_, i) => A.persistDrill({ name: 'd' + i, steps }));
    assert.equal(list.filter(Boolean).length, A.MAX_AI_DRILLS);
    assert.equal(A.persistDrill({ name: 'one too many', steps }), null);
    assert.equal(A.aiDrillCount(), A.MAX_AI_DRILLS);
    A.clearAiDrills();
    assert.equal(A.aiDrillCount(), 0);
});

// --- helpers ----------------------------------------------------------------

/**
 * Exactly what ui.js does to a key, so "a hostile name cannot reach a
 * selector" is asserted against the real expression rather than in theory.
 */
function document_keySelector(key) {
    return `.btn-drill[data-key="${key}"]`;
}
