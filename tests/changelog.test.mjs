/**
 * The changelog is read by players in the app and by everyone on GitHub, and a
 * push to main publishes it. Run with: node --test tests/changelog.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CHANGELOG, APP_VERSION } from '../v2/js/changelog.js';
import { compareVersions, releaseProblems, toMarkdown } from '../tools/changelog.mjs';

test('every entry says the same things in both languages', () => {
    for (const entry of CHANGELOG) {
        assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(entry.en.length > 0, entry.date);
        assert.equal(entry.en.length, entry.es.length, entry.date);
        for (const line of [...entry.en, ...entry.es]) assert.ok(line.trim(), entry.date);
    }
});

test('newest first, with a rising version', () => {
    assert.ok(APP_VERSION);
    for (let i = 1; i < CHANGELOG.length; i++) {
        const [newer, older] = [CHANGELOG[i - 1], CHANGELOG[i]];
        assert.ok(newer.date >= older.date, `${newer.date} after ${older.date}`);
        if (older.version) assert.ok(compareVersions(newer.version, older.version) > 0, newer.version);
    }
});

test('CHANGELOG.md is what the app says', () => {
    assert.equal(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), toMarkdown(CHANGELOG),
        'run: node tools/changelog.mjs write');
});

test('versions compare as numbers', () => {
    assert.ok(compareVersions('2.10', '2.9') > 0);
    assert.ok(compareVersions('2.6.1', '2.6') > 0);
    assert.equal(compareVersions('2.6', '2.6.0'), 0);
});

test('a push that changes the app needs a new version and a new worker cache', () => {
    const at = (version, worker) => {
        const changelog = [{ version, date: '2026-12-23', en: ['a'], es: ['a'] }];
        return { changelog, worker, markdown: toMarkdown(changelog) };
    };
    assert.deepEqual(releaseProblems(at('2.6', 'v42'), at('2.7', 'v43')), []);
    assert.deepEqual(releaseProblems({ changelog: null, worker: 'v41' }, at('2.6', 'v42')), []);
    assert.match(releaseProblems(at('2.6', 'v42'), at('2.6', 'v43')).join(), /no new version/);
    assert.match(releaseProblems(at('2.6', 'v42'), at('2.7', 'v42')).join(), /sw\.js/);
    assert.match(releaseProblems(at('2.6', 'v42'), { ...at('2.7', 'v43'), markdown: 'old' }).join(), /CHANGELOG\.md/);
});
