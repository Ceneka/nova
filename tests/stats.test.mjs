/**
 * The training-history buckets, across a daylight-saving change.
 *
 * `getDailySeries()` is what the chart draws, what "this week" sums and what
 * the streak walks, so a wrong day boundary is three wrong numbers on one
 * screen. It used to build its buckets as `today - i * 86400000`, which is not
 * local midnight on the far side of a DST change: in spring one day had no
 * stamp at all (every bar before it printed a day early), and in autumn the
 * oldest bucket started at 01:00, so the `startedAt < first` guard silently
 * dropped a session from the first hour of that day.
 *
 * `node --test` gives each file its own process, so setting the timezone here
 * does not leak into the other suites. The first test proves the timezone
 * really took effect - without it these dates never see a DST boundary and the
 * whole file would pass by luck on a UTC runner.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const S = await import('../v2/js/stats.js');

/** One session per local calendar day, starting at `hour:minute`. */
function seedDailySessions({ from, days, hour, minute = 0 }) {
    const list = [];
    for (let i = 0; i < days; i++) {
        const d = new Date(from[0], from[1] - 1, from[2] + i, hour, minute);
        const at = d.getTime();
        list.push({
            id: at,
            startedAt: at,
            endedAt: at + 20 * 60 * 1000,
            lastActivity: at + 20 * 60 * 1000,
            drills: 1,
            balls: 10,
            byDrill: { 'push(b)': 1 }
        });
    }
    store.clear();
    localStorage.setItem('nova_sessions', JSON.stringify(list));
    S.initStats();
    return list;
}

const localDay = (ts) => {
    const d = new Date(ts);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
};

test('this process really is in America/New_York', () => {
    // 2:00 -> 3:00 on 14 March 2027, and back on 7 November 2027.
    assert.equal(new Date(2027, 2, 17, 12).getTimezoneOffset(), 240, 'EDT in March');
    assert.equal(new Date(2027, 10, 8, 12).getTimezoneOffset(), 300, 'EST in November');
});

test('every bucket is a local midnight across the spring-forward day', () => {
    // 14 consecutive days ending Wednesday 17 March 2027. The transition is
    // Sunday the 14th, so the old arithmetic lost that date entirely.
    seedDailySessions({ from: [2027, 3, 4], days: 14, hour: 20 });
    const now = new Date(2027, 2, 17, 12).getTime();
    const series = S.getDailySeries(14, now);

    assert.equal(series.length, 14);
    const days = series.map(b => localDay(b.dayStart));
    assert.deepEqual(days, Array.from({ length: 14 }, (_, i) => [2027, 3, 4 + i]),
        'a stamp per calendar day, 4..17 March, with no gap and no duplicate');
    for (const b of series) {
        const d = new Date(b.dayStart);
        assert.equal(d.getHours(), 0, `bucket ${b.dayStart} starts at local midnight`);
        assert.equal(d.getMinutes(), 0);
    }
    assert.deepEqual(series.map(b => b.sessions), Array(14).fill(1),
        'each day keeps its own session');
    assert.deepEqual(series.map(b => b.drills), Array(14).fill(1),
        'and its drills, so the chart counts what it labels');
});

test('the oldest bucket keeps a session in its first hour across fall-back', () => {
    // 30 consecutive days of training at 00:30, ending Monday 8 November 2027
    // - the day after the clocks went back. The old first bucket started at
    // 01:00, so 10 October's session was before `first` and was dropped.
    seedDailySessions({ from: [2027, 10, 10], days: 30, hour: 0, minute: 30 });
    const now = new Date(2027, 10, 8, 12).getTime();

    const series = S.getDailySeries(30, now);
    assert.equal(series[0].sessions, 1, 'the first hour of the oldest day counts');
    assert.deepEqual(localDay(series[0].dayStart), [2027, 10, 10]);
    assert.equal(series.reduce((n, b) => n + b.sessions, 0), 30);
    assert.equal(S.getStreak(30, now), 30, 'thirty days of training is a 30-day streak');
    assert.equal(S.getWeekTotals(7, now).sessions, 7, 'and the week window is seven local days');
});

test('a session on the transition days still lands in its own bucket', () => {
    // One session on each side of both changes, at 00:30 and 23:30, because
    // those are the hours the old stamps mislabelled.
    store.clear();
    const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
    const list = [
        at(2027, 3, 13, 23, 30),
        at(2027, 3, 14, 0, 30),
        at(2027, 3, 14, 23, 30),
        at(2027, 3, 15, 0, 30),
        at(2027, 11, 6, 23, 30),
        at(2027, 11, 7, 0, 30)
    ].map(ts => ({ id: ts, startedAt: ts, drills: 1, balls: 1, byDrill: {} }));
    localStorage.setItem('nova_sessions', JSON.stringify(list));
    S.initStats();

    const now = at(2027, 3, 17, 12);
    const spring = S.getDailySeries(5, now);
    assert.deepEqual(spring.map(b => [localDay(b.dayStart), b.sessions]), [
        [[2027, 3, 13], 1],
        [[2027, 3, 14], 2],
        [[2027, 3, 15], 1],
        [[2027, 3, 16], 0],
        [[2027, 3, 17], 0]
    ]);

    const autumn = S.getDailySeries(3, at(2027, 11, 8, 12));
    assert.deepEqual(autumn.map(b => [localDay(b.dayStart), b.sessions]), [
        [[2027, 11, 6], 1],
        [[2027, 11, 7], 1],
        [[2027, 11, 8], 0]
    ]);
});
