// Photo-mode toolbar DOM: JS markup inside Razor's `.journey-photo-root`
// (never diffed by Blazor). Read-only over the session; the actions live in
// listeners.ts and options.ts.
import { PHOTO_GRADES, gradesAvailable } from './grade.ts';
import { host, photoOf } from './session.ts';
import type { JourneyState } from '../State.ts';

const ICON = (name: string) =>
    `<svg class="hz-icon" aria-hidden="true" focusable="false"><use href="#hz-i-${name}"></use></svg>`;

// Docked toolbar (ISS-033): a top-right panel on desktop and landscape, a top
// sheet in portrait, so it never sits over the rider (play frame: left third,
// lower half). The first rows (title, Options, Capturer / Masquer / Quitter)
// are always there; « Options » folds the help, ambiances and zoom rows. The
// whole bar fades out while a drag or pinch is in progress (CSS on
// `data-photo="drag"`), so the subject is never hidden while framing.
function toolbarMarkup(grades: boolean) {
    const gradeButtons = grades
        ? `
            <div class="hz-photo-row hz-photo-grades" role="group" aria-label="Ambiance">
                <span class="hz-photo-label" aria-hidden="true">Ambiance</span>
                ${PHOTO_GRADES.map((grade) => `<button type="button" data-grade="${grade.id}" aria-pressed="false">${grade.label}</button>`).join('')}
            </div>`
        : '';
    return `
        <div class="hz-photo-guides" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <div class="hz-photo-flash" aria-hidden="true"></div>
        <section class="hz-photo-bar" aria-labelledby="hz-photo-title" aria-describedby="hz-photo-help">
            <div class="hz-photo-head">
                <h2 id="hz-photo-title" class="hz-photo-title" tabindex="-1">${ICON('photo')}Mode photo</h2>
                <button type="button" class="hz-photo-more-toggle" data-act="more" aria-expanded="false" aria-controls="hz-photo-more">${ICON('settings')}Options</button>
            </div>
            <div class="hz-photo-row hz-photo-main">
                <button type="button" class="is-primary" data-act="capture" aria-keyshortcuts="Enter C">${ICON('photo')}Capturer <kbd aria-hidden="true">⏎</kbd></button>
                <button type="button" data-act="hide" aria-keyshortcuts="H">Masquer <kbd aria-hidden="true">H</kbd></button>
                <button type="button" data-act="exit" aria-keyshortcuts="Escape">${ICON('back')}Quitter <kbd aria-hidden="true">Échap</kbd></button>
            </div>
            <div class="hz-photo-more" id="hz-photo-more">
                <p id="hz-photo-help" class="hz-photo-help">Cadrer : glisser ou ← ↑ → ↓ · zoom : molette, pincer ou + − · 0 pour recentrer</p>
                ${gradeButtons}
                <div class="hz-photo-row">
                    <button type="button" data-act="zoom-out" aria-label="Zoom arrière" aria-keyshortcuts="-">−</button>
                    <button type="button" data-act="zoom-in" aria-label="Zoom avant" aria-keyshortcuts="+">+</button>
                    <button type="button" data-act="recentre" aria-keyshortcuts="0">Recentrer</button>
                    <button type="button" data-act="guides" aria-pressed="false" aria-keyshortcuts="G">Repères <kbd aria-hidden="true">G</kbd></button>
                </div>
            </div>
            <p class="hz-photo-status" role="status" aria-live="polite" aria-atomic="true"></p>
        </section>
        <button type="button" class="hz-photo-show" data-act="show" aria-keyshortcuts="H" hidden>${ICON('photo')}Afficher les commandes <kbd aria-hidden="true">H</kbd></button>`;
}

export function mountToolbar(state: JourneyState) {
    const photo = photoOf(state),
        parent = host(state);
    if (!photo || !parent) return;
    let root = parent.querySelector<HTMLElement>(':scope > .journey-photo-root');
    const owned = !root;
    if (!root) {
        // Razor predates the root: own a temporary one
        root = document.createElement('div');
        root.className = 'journey-photo-root';
        parent.appendChild(root);
    }
    const layer = document.createElement('div');
    layer.className = 'hz-photo';
    layer.innerHTML = toolbarMarkup(gradesAvailable(state));
    root.appendChild(layer);
    // The markup above always contains these parts.
    const part = (selector: string) => layer.querySelector(selector) as HTMLElement;
    photo.dom = {
        root,
        owned,
        layer,
        title: part('.hz-photo-title'),
        bar: part('.hz-photo-bar'),
        show: part('.hz-photo-show'),
        status: part('.hz-photo-status'),
        flash: part('.hz-photo-flash'),
        guides: part('[data-act="guides"]'),
        hide: part('[data-act="hide"]'),
        capture: part('[data-act="capture"]') as HTMLButtonElement,
        more: part('[data-act="more"]'),
        moreBody: part('.hz-photo-more'),
        grades: [...layer.querySelectorAll<HTMLElement>('[data-grade]')],
    };
    renderToolbar(state);
}

export function unmountToolbar(state: JourneyState) {
    const photo = photoOf(state);
    const dom = photo?.dom;
    if (!photo || !dom) return;
    dom.layer.remove();
    if (dom.owned) dom.root.remove();
    photo.dom = null;
}

export function renderToolbar(state: JourneyState) {
    const photo = photoOf(state),
        dom = photo?.dom;
    if (!photo || !dom) return;
    dom.layer.dataset['guides'] = photo.guides ? 'on' : 'off';
    dom.guides.setAttribute('aria-pressed', photo.guides ? 'true' : 'false');
    dom.bar.hidden = !photo.ui;
    dom.show.hidden = photo.ui;
    dom.bar.dataset['expanded'] = photo.expanded ? 'true' : 'false';
    dom.more.setAttribute('aria-expanded', photo.expanded ? 'true' : 'false');
    dom.moreBody.hidden = !photo.expanded;
    dom.capture.disabled = photo.busy;
    dom.capture.setAttribute('aria-busy', photo.busy ? 'true' : 'false');
    for (const button of dom.grades)
        button.setAttribute('aria-pressed', button.dataset['grade'] === photo.grade ? 'true' : 'false');
}
