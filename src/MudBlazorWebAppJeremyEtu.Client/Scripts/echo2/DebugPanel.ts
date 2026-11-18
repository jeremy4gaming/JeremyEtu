// Panneau de réglage (?debug) : un curseur par réglage, groupés, enregistrés dans le navigateur.
// « Copier » met les réglages en JSON dans le presse-papiers, pour les noter quand une séance les valide.

import type { Corner } from './Room.ts';
import { DEFAULT_TUNING, readTuning, TUNING_FIELDS, type Tuning } from './Tuning.ts';

const STORAGE = 'echo2.tuning.odyssey2'; // les réglages enregistrés avant la refonte des verbes ne sont pas repris

export function loadTuning(): Tuning {
    try {
        const raw = globalThis.localStorage?.getItem(STORAGE);
        return raw ? readTuning(JSON.parse(raw)) : { ...DEFAULT_TUNING };
    } catch {
        return { ...DEFAULT_TUNING };
    }
}

function saveTuning(tuning: Tuning): void {
    try {
        globalThis.localStorage?.setItem(STORAGE, JSON.stringify(tuning));
    } catch {
        // stockage indisponible (navigation privée) : les réglages valent pour la session
    }
}

function format(value: number, step: number): string {
    const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
    return value.toFixed(decimals).replace('.', ',');
}

export interface DebugPanel {
    readout(text: string): void;
    dispose(): void;
}

export function createDebugPanel(
    host: HTMLElement,
    tuning: Tuning,
    corners: readonly Corner[],
    teleport: (corner: Corner) => void
): DebugPanel {
    const panel = document.createElement('aside');
    panel.className = 'e2-panel';
    panel.innerHTML = `
        <header><strong>Réglages</strong><button type="button" data-act="fold" aria-expanded="true">Replier</button></header>
        <div class="e2-body">
            <pre class="e2-readout" aria-live="off"></pre>
            <div class="e2-corners"></div>
            <div class="e2-fields"></div>
            <div class="e2-actions">
                <button type="button" data-act="copy">Copier les réglages</button>
                <button type="button" data-act="reset">Valeurs par défaut</button>
            </div>
        </div>`;
    host.append(panel);
    const body = panel.querySelector('.e2-body') as HTMLElement;
    const fields = panel.querySelector('.e2-fields') as HTMLElement;
    const readout = panel.querySelector('.e2-readout') as HTMLElement;
    const cornerBox = panel.querySelector('.e2-corners') as HTMLElement;

    for (const corner of corners) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = corner.title;
        b.addEventListener('click', () => {
            teleport(corner);
            b.blur();
        });
        cornerBox.append(b);
    }

    const inputs = new Map<keyof Tuning, { input: HTMLInputElement; value: HTMLElement }>();
    let group = '';
    for (const field of TUNING_FIELDS) {
        if (field.group !== group) {
            group = field.group;
            const h = document.createElement('h3');
            h.textContent = group;
            fields.append(h);
        }
        const label = document.createElement('label');
        const id = `e2-${field.key}`;
        label.htmlFor = id;
        label.innerHTML = `<span>${field.label}</span><output></output>`;
        const input = document.createElement('input');
        input.type = 'range';
        input.id = id;
        input.min = String(field.min);
        input.max = String(field.max);
        input.step = String(field.step);
        input.value = String(tuning[field.key]);
        const value = label.querySelector('output') as HTMLElement;
        value.textContent = `${format(tuning[field.key], field.step)} ${field.unit}`;
        input.addEventListener('input', () => {
            tuning[field.key] = Number(input.value);
            value.textContent = `${format(tuning[field.key], field.step)} ${field.unit}`;
            saveTuning(tuning);
        });
        // Les flèches du clavier doivent piloter Brin, pas le curseur : on rend la main au jeu après un réglage.
        input.addEventListener('change', () => input.blur());
        fields.append(label, input);
        inputs.set(field.key, { input, value });
    }

    const sync = () => {
        for (const field of TUNING_FIELDS) {
            const entry = inputs.get(field.key);
            if (!entry) continue;
            entry.input.value = String(tuning[field.key]);
            entry.value.textContent = `${format(tuning[field.key], field.step)} ${field.unit}`;
        }
    };

    panel.addEventListener('click', (event) => {
        const button = (event.target as HTMLElement).closest('button');
        const act = button?.dataset['act'];
        if (!button || !act) return;
        if (act === 'fold') {
            const open = body.hidden;
            body.hidden = !open;
            button.textContent = open ? 'Replier' : 'Déplier';
            button.setAttribute('aria-expanded', String(open));
        } else if (act === 'copy') {
            void navigator.clipboard?.writeText(JSON.stringify(tuning, null, 2)).then(
                () => (button.textContent = 'Copié !'),
                () => (button.textContent = 'Copie refusée')
            );
            globalThis.setTimeout(() => (button.textContent = 'Copier les réglages'), 1500);
        } else if (act === 'reset') {
            Object.assign(tuning, DEFAULT_TUNING);
            saveTuning(tuning);
            sync();
        }
        button.blur();
    });

    return {
        readout(text) {
            readout.textContent = text;
        },
        dispose() {
            panel.remove();
        },
    };
}
