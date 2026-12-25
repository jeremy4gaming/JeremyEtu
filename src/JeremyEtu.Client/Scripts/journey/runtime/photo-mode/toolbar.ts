// The commands of the photo mode: at the top right, or along the top of a phone held upright, away from the rider. They fade
// while the view is dragged. The rows of options fold; the first ones always stay.
import { required } from '../../../shared/required.ts';
import { PHOTO_GRADES } from './grade.ts';
import type { PhotoSession } from './session.ts';

const icon = (name: string) =>
    `<svg class="hz-icon" aria-hidden="true" focusable="false"><use href="#hz-i-${name}"></use></svg>`;

const MARKUP = `
    <div class="hz-photo-guides" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="hz-photo-flash" aria-hidden="true"></div>
    <section class="hz-photo-bar" aria-labelledby="hz-photo-title" aria-describedby="hz-photo-help">
        <div class="hz-photo-head">
            <h1 id="hz-photo-title" class="hz-photo-title" tabindex="-1">${icon('photo')}Mode photo</h1>
            <button type="button" class="hz-photo-more-toggle" data-command="options" aria-controls="hz-photo-more">${icon('settings')}Options</button>
        </div>
        <div class="hz-photo-row hz-photo-main">
            <button type="button" class="is-primary" data-command="capture" aria-keyshortcuts="Enter C">${icon('photo')}Capturer <kbd aria-hidden="true">⏎</kbd></button>
            <button type="button" class="hz-photo-hide" data-command="commands" aria-keyshortcuts="H">Masquer <kbd aria-hidden="true">H</kbd></button>
            <button type="button" data-command="exit" aria-keyshortcuts="Escape">${icon('back')}Quitter <kbd aria-hidden="true">Échap</kbd></button>
        </div>
        <div class="hz-photo-more" id="hz-photo-more">
            <p id="hz-photo-help" class="hz-photo-help">Cadrer : glisser ou ← ↑ → ↓ · zoom : molette, pincer ou + − · 0 pour recentrer</p>
            <div class="hz-photo-row hz-photo-grades" role="group" aria-label="Ambiance">
                <span class="hz-photo-label" aria-hidden="true">Ambiance</span>
                ${PHOTO_GRADES.map(({ id, label }) => `<button type="button" data-grade="${id}">${label}</button>`).join('')}
            </div>
            <div class="hz-photo-row">
                <button type="button" data-command="zoom-out" aria-label="Zoom arrière" aria-keyshortcuts="-">−</button>
                <button type="button" data-command="zoom-in" aria-label="Zoom avant" aria-keyshortcuts="+">+</button>
                <button type="button" data-command="recentre" aria-keyshortcuts="0">Recentrer</button>
                <button type="button" data-command="guides" aria-keyshortcuts="G">Repères <kbd aria-hidden="true">G</kbd></button>
            </div>
        </div>
        <p class="hz-photo-status" role="status" aria-live="polite" aria-atomic="true"></p>
    </section>
    <button type="button" class="hz-photo-show" data-command="commands" aria-keyshortcuts="H" hidden>${icon('photo')}Afficher les commandes <kbd aria-hidden="true">H</kbd></button>`;

export type PhotoToolbar = ReturnType<typeof createToolbar>;

export function createToolbar(root: Element) {
    const layer = document.createElement('div');
    layer.className = 'hz-photo';
    layer.innerHTML = MARKUP;
    root.append(layer);
    const part = <Part extends HTMLElement>(selector: string) =>
        required(layer.querySelector<Part>(selector), selector);
    return {
        layer,
        title: part('.hz-photo-title'),
        bar: part('.hz-photo-bar'),
        options: part('[data-command="options"]'),
        optionRows: part('.hz-photo-more'),
        capture: part<HTMLButtonElement>('[data-command="capture"]'),
        hide: part('.hz-photo-hide'),
        show: part('.hz-photo-show'),
        guides: part('[data-command="guides"]'),
        grades: [...layer.querySelectorAll<HTMLElement>('[data-grade]')],
        status: part('.hz-photo-status'),
        flash: part('.hz-photo-flash'),
    };
}

export function renderToolbar({ toolbar, grade, guides, shown, expanded, capturing }: PhotoSession) {
    toolbar.layer.dataset['guides'] = guides ? 'on' : 'off';
    toolbar.guides.ariaPressed = String(guides);
    toolbar.bar.hidden = !shown;
    toolbar.show.hidden = shown;
    toolbar.bar.dataset['expanded'] = String(expanded);
    toolbar.options.ariaExpanded = String(expanded);
    toolbar.optionRows.hidden = !expanded;
    toolbar.capture.disabled = capturing;
    toolbar.capture.ariaBusy = String(capturing);
    for (const button of toolbar.grades) button.ariaPressed = String(button.dataset['grade'] === grade.id);
}

export function announce({ toolbar }: PhotoSession, text: string) {
    toolbar.status.textContent = text;
}
