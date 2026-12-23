/**
 * The changelog's development half. Not part of the app and not shipped.
 *
 *   node tools/changelog.mjs write           rewrite CHANGELOG.md
 *   node tools/changelog.mjs check A B       may commit B be published over A?
 *   node tools/changelog.mjs versions        every numbered version, oldest first
 *   node tools/changelog.mjs notes 2.6       one version's notes, as markdown
 *
 * The text lives in v2/js/changelog.js and nowhere else. `check` is what the
 * pre-push hook and CI run; it reads both commits out of git rather than the
 * working tree, because what matters is what is being pushed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = 'v2/js/changelog.js';

/** 2.6 < 2.6.1 < 2.10. */
export function compareVersions(a, b) {
    const x = a.split('.').map(Number);
    const y = b.split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const diff = (x[i] || 0) - (y[i] || 0);
        if (diff) return diff;
    }
    return 0;
}

const bullets = (entry) => entry.en.map((line) => `- ${line}`).join('\n');

export function toMarkdown(changelog) {
    const sections = changelog.map((entry) =>
        `## ${entry.version ? `${entry.version} (${entry.date})` : entry.date}\n\n${bullets(entry)}\n`);
    return '# Changelog\n\n'
        + `<!-- Generated from ${SOURCE} by \`node tools/changelog.mjs write\`. Edit that file, not this one. -->\n\n`
        + sections.join('\n');
}

/**
 * Why `head` may not be published over `base`, as a list of sentences.
 * Each side is `{ changelog, worker, markdown }`; `changelog` is null for a
 * commit that predates it.
 */
export function releaseProblems(base, head) {
    if (!head.changelog) return [`${SOURCE} is missing.`];
    const problems = [];
    const now = head.changelog[0].version;
    const before = base.changelog?.[0].version;
    if (!now || (before && compareVersions(now, before) <= 0)) {
        problems.push(`v2/ changed but ${SOURCE} has no new version (still ${before || 'unnumbered'}).`);
    }
    if (head.worker === base.worker) {
        problems.push(`v2/ changed but VERSION in v2/sw.js did not (${head.worker}): installed apps would keep the old files.`);
    }
    if (head.markdown !== toMarkdown(head.changelog)) {
        problems.push('CHANGELOG.md is out of date: run `node tools/changelog.mjs write`.');
    }
    return problems;
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function show(commit, path) {
    try { return git('show', `${commit}:${path}`); } catch { return null; }
}

async function snapshot(commit) {
    const source = show(commit, SOURCE);
    return {
        changelog: source && (await import(`data:text/javascript,${encodeURIComponent(source)}`)).CHANGELOG,
        worker: show(commit, 'v2/sw.js')?.match(/const VERSION = '([^']+)'/)?.[1],
        markdown: show(commit, 'CHANGELOG.md')
    };
}

async function main([command, ...args]) {
    if (command === 'check' && args.length === 2) {
        const [base, head] = args;
        if (!git('diff', '--name-only', base, head, '--', 'v2').trim()) {
            console.log('changelog: the app did not change, nothing to add');
            return;
        }
        const next = await snapshot(head);
        const problems = releaseProblems(await snapshot(base), next);
        if (problems.length) {
            console.error(problems.map((p) => `changelog: ${p}`).join('\n'));
            console.error('See .claude/skills/changelog/SKILL.md');
            process.exitCode = 1;
            return;
        }
        console.log(`changelog: ${next.changelog[0].version} is ready to publish`);
        return;
    }

    const { CHANGELOG } = await import(new URL(`../${SOURCE}`, import.meta.url));
    if (command === 'write') {
        writeFileSync(new URL('../CHANGELOG.md', import.meta.url), toMarkdown(CHANGELOG));
        console.log('wrote CHANGELOG.md');
    } else if (command === 'versions') {
        console.log(CHANGELOG.filter((e) => e.version).map((e) => e.version).reverse().join('\n'));
    } else if (command === 'notes' && CHANGELOG.some((e) => e.version === args[0])) {
        console.log(bullets(CHANGELOG.find((e) => e.version === args[0])));
    } else {
        console.error(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
        process.exitCode = 2;
    }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main(process.argv.slice(2));
