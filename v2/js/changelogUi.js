/**
 * The "What's new" screen: js/changelog.js, in the app's language.
 *
 * Built on open and never again: nothing can change the language while a modal
 * covers Settings.
 */
import { CHANGELOG } from './changelog.js';
import { t, getLang } from './i18n.js';

/** `new Date('2026-12-23')` is UTC midnight - the day before, in Argentina. */
function formatDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(getLang(),
        { day: 'numeric', month: 'long', year: 'numeric' });
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

export function renderChangelog(body) {
    body.replaceChildren(...CHANGELOG.map((entry) => {
        const section = el('section', 'changelog-entry');
        const head = el('h3', 'changelog-head');
        if (entry.version) {
            head.append(el('span', 'changelog-version', t('changelog.version', { version: entry.version })), ' ');
        }
        head.append(el('span', 'changelog-date', formatDate(entry.date)));
        const list = el('ul', 'changelog-list');
        list.append(...(entry[getLang()] || entry.en).map((line) => el('li', '', line)));
        section.append(head, list);
        return section;
    }));
}

window.openChangelog = () => {
    const modal = document.getElementById('changelog-modal');
    if (!modal) return;
    const body = document.getElementById('changelog-body');
    renderChangelog(body);
    modal.classList.add('open');
    body.scrollTop = 0;
};

window.closeChangelog = () => {
    document.getElementById('changelog-modal')?.classList.remove('open');
};
