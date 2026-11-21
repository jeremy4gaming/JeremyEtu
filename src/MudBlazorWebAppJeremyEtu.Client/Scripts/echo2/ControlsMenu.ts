// Menu des options : affichage (compteur d'images, qualité, échelle de rendu, champ de vision, HUD…), son (volumes
// par bus, mono), puis un onglet de commandes par appareil (clavier et souris, manette, écran tactile). Chaque action a deux
// emplacements : un clic (ou A à la manette) sur un emplacement, puis la touche ou le bouton voulu. Échap annule,
// Retour arrière vide l'emplacement ; une touche déjà prise ailleurs y est retirée (et c'est signalé). Les réglages
// sont gardés dans le navigateur. Le menu se pilote aussi à la manette : croix ou stick pour aller d'un élément à
// l'autre (gauche / droite règle un curseur), A valide, B ferme, LB / RB changent d'onglet.

import {
    ACTIONS,
    bindKey,
    bindPad,
    defaultBindings,
    KEY_RESERVED,
    keyLabel,
    PAD_RESERVED,
    padLabel,
    saveBindings,
    type Action,
    type Bindings,
} from './Bindings.ts';
import { firstPad, pulled } from './Input.ts';
import { audioPanel, check, formatValue, range, type Format, videoPanel } from './MenuFields.ts';

export type MenuTab = 'video' | 'audio' | 'keyboard' | 'pad' | 'touch';

/** Sons de l'interface : élément suivant, validation, retour, case ou liste, ouverture et fermeture. */
export type MenuSound = 'move' | 'confirm' | 'back' | 'toggle' | 'open' | 'close';

const TABS: { id: MenuTab; label: string }[] = [
    { id: 'video', label: 'Affichage' },
    { id: 'audio', label: 'Audio' },
    { id: 'keyboard', label: 'Clavier et souris' },
    { id: 'pad', label: 'Manette' },
    { id: 'touch', label: 'Écran tactile' },
];

export interface ControlsMenu {
    open(tab?: MenuTab): void;
    close(): void;
    readonly isOpen: boolean;
    dispose(): void;
}

interface Listening {
    kind: 'key' | 'pad';
    action: Action;
    slot: 0 | 1;
    /** Manette : boutons déjà enfoncés au début (on attend qu'ils soient relâchés). */
    ignore: Set<number>;
    until: number;
}

const escapeHtml = (text: string) =>
    text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

export function createControlsMenu(
    host: HTMLElement,
    bindings: Bindings,
    events: { onChange(): void; onClose(): void; onSound?(kind: MenuSound): void }
): ControlsMenu {
    const sound = (kind: MenuSound) => events.onSound?.(kind);
    /** Pendant un rendu, le focus rendu à l'élément n'est pas un déplacement du joueur. */
    let rendering = false;
    const root = document.createElement('div');
    root.className = 'e2-menu';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'e2-menu-title');
    host.append(root);

    let tab: MenuTab = 'keyboard';
    let isOpen = false;
    let listening: Listening | null = null;
    let note = '';
    let layout: ReadonlyMap<string, string> | undefined;
    let frame = 0;
    const padWas = new Set<number>();
    let repeatAt = 0;

    // Les vraies lettres de la disposition du joueur (Z au lieu de W en AZERTY), si le navigateur les donne.
    const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } })
        .keyboard;
    void keyboard
        ?.getLayoutMap?.()
        .then((map) => {
            layout = map;
            if (isOpen) render();
        })
        .catch(() => undefined);

    const changed = (message = '') => {
        note = message;
        saveBindings(bindings);
        events.onChange();
        render();
    };

    const slotButton = (kind: 'key' | 'pad', action: Action, slot: 0 | 1) => {
        const value = kind === 'key' ? bindings.keys[action][slot] : bindings.pad[action][slot];
        const waiting = listening?.kind === kind && listening.action === action && listening.slot === slot;
        const text = waiting
            ? kind === 'key'
                ? 'Appuyez sur une touche…'
                : 'Appuyez sur un bouton…'
            : kind === 'key'
              ? keyLabel(value as string | null, layout)
              : padLabel(value as number | null);
        const label = `${ACTIONS.find((a) => a.id === action)?.label ?? action}, ${slot === 0 ? 'principal' : 'secondaire'} : ${text}`;
        return `<button type="button" class="e2-slot${waiting ? ' e2-slot-wait' : ''}${value === null && !waiting ? ' e2-slot-empty' : ''}" data-bind="${kind}" data-action="${action}" data-slot="${slot}" aria-label="${escapeHtml(label)}">${escapeHtml(text)}</button>`;
    };

    const keyboardPanel = () => {
        const groups = ['Déplacement', 'Actions', 'Caméra', 'Jeu'] as const;
        return `${groups
            .map(
                (g) =>
                    `<h3>${g}</h3><div class="e2-binds">${ACTIONS.filter((a) => a.group === g)
                        .map(
                            (a) =>
                                `<span class="e2-bind-label">${a.label}</span>${slotButton('key', a.id, 0)}${slotButton('key', a.id, 1)}`
                        )
                        .join('')}</div>`
            )
            .join('')}
            <h3>Souris</h3>
            <p class="e2-menu-hint">Cliquer sur le jeu capture la souris : la bouger tourne la caméra (Échap la libère). Sans
            capture, glisser en gardant un bouton tourne aussi la caméra. Placée à la souris, la caméra reste où vous la
            mettez ; « Recentrer » la ramène derrière Brin.</p>
            ${range('mouse.sensitivity', 'Sensibilité', bindings.mouse.sensitivity, 0.2, 4, 0.05)}
            ${check('mouse.invertY', 'Inverser le haut et le bas', bindings.mouse.invertY)}`;
    };

    const padPanel = () => {
        const pad = firstPad();
        return `<p class="e2-menu-hint">${pad ? `Manette détectée : ${escapeHtml(pad.id.replace(/\s*\(.*$/, ''))}.` : 'Aucune manette détectée : branchez-la et appuyez sur un de ses boutons.'}
            Stick gauche ou croix : courir · stick droit : caméra (fixes).</p>
            <div class="e2-binds">${ACTIONS.filter((a) => a.pad)
                .map(
                    (a) =>
                        `<span class="e2-bind-label">${a.label}</span>${slotButton('pad', a.id, 0)}${slotButton('pad', a.id, 1)}`
                )
                .join('')}</div>
            <h3>Caméra et vibrations</h3>
            ${range('gamepad.sensitivity', 'Sensibilité du stick droit', bindings.gamepad.sensitivity, 0.2, 3, 0.05)}
            ${check('gamepad.invertY', 'Inverser le haut et le bas', bindings.gamepad.invertY)}
            ${check('gamepad.vibration', 'Vibrations', bindings.gamepad.vibration)}`;
    };

    const touchPanel = () => {
        const t = bindings.touch;
        const choice = (value: typeof t.show, label: string) =>
            `<label class="e2-opt e2-opt-check"><input type="radio" name="e2-touch-show" data-opt="touch.show" value="${value}"${t.show === value ? ' checked' : ''} /><span>${label}</span></label>`;
        return `<p class="e2-menu-hint">${t.leftHanded ? 'Moitié droite' : 'Moitié gauche'} de l’écran : le joystick apparaît sous le
            pouce, pour courir. ${t.leftHanded ? 'Moitié gauche' : 'Moitié droite'} : glisser tourne la caméra. Boutons : Sauter
            (tenir pour sauter plus haut, puis planer), Frapper, Accroupi (en l’air : attaque plongeante), Caméra (recentrer),
            Pause.</p>
            <h3>Affichage</h3>
            ${choice('auto', 'Automatique (dès qu’on touche l’écran)')}
            ${choice('always', 'Toujours')}
            ${choice('never', 'Jamais')}
            <h3>Disposition</h3>
            ${range('touch.size', 'Taille des commandes', t.size, 0.7, 1.5, 0.05)}
            ${range('touch.opacity', 'Opacité', t.opacity, 0.2, 1, 0.05)}
            ${range('touch.sensitivity', 'Sensibilité de la caméra', t.sensitivity, 0.3, 3, 0.05)}
            ${check('touch.leftHanded', 'Gaucher (joystick à droite, boutons à gauche)', t.leftHanded)}`;
    };

    const focusKeyOf = (el: HTMLElement): string => {
        const d = el.dataset;
        if (el instanceof HTMLSelectElement && d['opt']) return d['opt'];
        if (el instanceof HTMLInputElement && d['opt'])
            return `${d['opt']}${el.type === 'radio' ? `.${el.value}` : ''}`;
        if (d['bind']) return `${d['bind']}.${d['action']}.${d['slot']}`;
        return d['tab'] ?? d['act'] ?? '';
    };

    const render = () => {
        const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.['focus'];
        const panels: Record<MenuTab, () => string> = {
            video: () => videoPanel(bindings.video),
            audio: () => audioPanel(bindings.audio),
            keyboard: keyboardPanel,
            pad: padPanel,
            touch: touchPanel,
        };
        const panel = panels[tab]();
        root.innerHTML = `
            <div class="e2-menu-card">
                <header><h2 id="e2-menu-title">Options</h2><button type="button" class="e2-menu-close" data-act="close" aria-label="Fermer">✕</button></header>
                <nav class="e2-tabs" role="tablist">${TABS.map((t) => `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}">${t.label}</button>`).join('')}</nav>
                <section class="e2-menu-body" role="tabpanel">${panel}</section>
                <footer><p class="e2-menu-note" aria-live="polite">${escapeHtml(note)}</p>
                    <button type="button" data-act="reset">Réinitialiser cet onglet</button>
                    <button type="button" class="e2-menu-done" data-act="close">Fermer</button></footer>
            </div>`;
        // Identifiant stable de chaque élément, pour garder le focus d'un rendu à l'autre.
        root.querySelectorAll<HTMLElement>('button, input, select').forEach((el) => {
            el.dataset['focus'] = focusKeyOf(el);
        });
        const again = focusKey ? root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`) : null;
        rendering = true;
        (again ?? root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus({
            preventScroll: true,
        });
        rendering = false;
    };

    const setOption = (key: string, input: HTMLInputElement | HTMLSelectElement) => {
        const [group, name] = key.split('.') as [keyof Bindings, string];
        const target = bindings[group] as unknown as Record<string, unknown>;
        if (input instanceof HTMLSelectElement)
            target[name] = 'num' in input.dataset ? Number(input.value) : input.value;
        else if (input.type === 'checkbox') target[name] = input.checked;
        else if (input.type === 'radio') target[name] = input.value;
        else target[name] = Number(input.value);
        changed();
    };

    const startListening = (kind: 'key' | 'pad', action: Action, slot: 0 | 1) => {
        const pad = firstPad();
        const ignore = new Set<number>();
        if (pad) pad.buttons.forEach((_, i) => pulled(pad, i) && ignore.add(i));
        listening = { kind, action, slot, ignore, until: performance.now() + 8000 };
        note =
            kind === 'key' ? 'Échap : annuler · Retour arrière : vider' : 'Échap : annuler (8 s sans bouton : annulé)';
        render();
    };

    const finish = (message: string) => {
        listening = null;
        changed(message);
    };

    const actionName = (a: Action) => ACTIONS.find((x) => x.id === a)?.label ?? a;

    root.addEventListener('click', (e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('button');
        if (!el) return;
        if (el.dataset['act'] !== 'close') sound('confirm'); // la fermeture a son propre son
        if (el.dataset['tab']) {
            tab = el.dataset['tab'] as MenuTab;
            listening = null;
            note = '';
            render();
        } else if (el.dataset['act'] === 'close') menu.close();
        else if (el.dataset['act'] === 'reset') {
            const fresh = defaultBindings();
            if (tab === 'video') Object.assign(bindings, { video: fresh.video });
            else if (tab === 'audio') Object.assign(bindings, { audio: fresh.audio });
            else if (tab === 'keyboard') Object.assign(bindings, { keys: fresh.keys, mouse: fresh.mouse });
            else if (tab === 'pad') Object.assign(bindings, { pad: fresh.pad, gamepad: fresh.gamepad });
            else Object.assign(bindings, { touch: fresh.touch });
            listening = null;
            changed('Valeurs d’origine rétablies.');
        } else if (el.dataset['bind']) {
            const kind = el.dataset['bind'] as 'key' | 'pad';
            const action = el.dataset['action'] as Action;
            const slot = Number(el.dataset['slot']) as 0 | 1;
            // Le clic qui lance l'attente ne doit pas être pris pour la touche « clic gauche ».
            const same = listening?.kind === kind && listening.action === action && listening.slot === slot;
            if (same) {
                listening = null;
                note = '';
                render();
            } else setTimeout(() => startListening(kind, action, slot), 0);
        }
    });
    root.addEventListener('input', (e) => {
        const input = e.target as HTMLInputElement;
        if (!input.dataset['opt']) return;
        if (input.type === 'range') {
            const out = input.nextElementSibling;
            if (out) out.textContent = formatValue(Number(input.value), (input.dataset['format'] ?? 'x') as Format);
            const [group, name] = input.dataset['opt'].split('.') as [keyof Bindings, string];
            (bindings[group] as unknown as Record<string, unknown>)[name] = Number(input.value);
            saveBindings(bindings);
            events.onChange();
            sound('move');
        }
    });
    root.addEventListener('change', (e) => {
        const input = e.target as HTMLInputElement | HTMLSelectElement;
        if (!input.dataset['opt']) return;
        if (!(input instanceof HTMLInputElement && input.type === 'range')) sound('toggle');
        setOption(input.dataset['opt'], input);
    });
    // Aller d'un élément à l'autre (clavier, manette) : un petit son ; pas au clic de la souris (il valide déjà).
    let pointer = false;
    root.addEventListener('pointerdown', () => (pointer = true));
    root.addEventListener('focusin', () => {
        if (!rendering && !pointer && isOpen) sound('move');
        pointer = false;
    });

    // Pendant l'attente d'une touche, le clavier et la souris vont au menu, pas au jeu (écoute en capture).
    const keydown = (e: KeyboardEvent) => {
        if (!isOpen) return;
        if (listening?.kind === 'key') {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.code === 'Escape') {
                listening = null;
                note = '';
                render();
                return;
            }
            const { action, slot } = listening;
            if (e.code === 'Backspace' || e.code === 'Delete') {
                bindKey(bindings, action, slot, null);
                finish(`${actionName(action)} : emplacement vidé.`);
                return;
            }
            if (KEY_RESERVED.has(e.code)) return;
            const taken = bindKey(bindings, action, slot, e.code);
            finish(
                taken
                    ? `« ${keyLabel(e.code, layout)} » retirée de « ${actionName(taken)} ».`
                    : `${actionName(action)} : ${keyLabel(e.code, layout)}.`
            );
            return;
        }
        if (e.code === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (listening) {
                listening = null;
                note = '';
                render();
            } else menu.close();
        }
    };
    const mousedown = (e: MouseEvent) => {
        if (!isOpen || listening?.kind !== 'key') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const code = `Mouse${e.button}`;
        const { action, slot } = listening;
        const taken = bindKey(bindings, action, slot, code);
        finish(
            taken
                ? `« ${keyLabel(code)} » retiré de « ${actionName(taken)} ».`
                : `${actionName(action)} : ${keyLabel(code)}.`
        );
    };
    globalThis.addEventListener('keydown', keydown, true);
    globalThis.addEventListener('mousedown', mousedown, true);

    /** Attente d'un bouton de manette à attribuer (les boutons tenus au départ doivent d'abord être relâchés). */
    const listenPad = (wait: Listening, now: number, down: Set<number>, fresh: (i: number) => boolean) => {
        for (const i of wait.ignore) if (!down.has(i)) wait.ignore.delete(i);
        const hit = [...down].find((i) => fresh(i) && !wait.ignore.has(i) && !PAD_RESERVED.has(i));
        if (hit !== undefined) {
            const taken = bindPad(bindings, wait.action, wait.slot, hit);
            finish(
                taken
                    ? `« ${padLabel(hit)} » retiré de « ${actionName(taken)} ».`
                    : `${actionName(wait.action)} : ${padLabel(hit)}.`
            );
        } else if (now > wait.until) {
            listening = null;
            note = 'Attente annulée.';
            render();
        }
    };

    /** Direction demandée à la manette : stick gauche et croix additionnés. */
    const direction = (pad: Gamepad, down: Set<number>) => {
        const button = (i: number) => (down.has(i) ? 1 : 0);
        return {
            x: (pad.axes[0] ?? 0) + button(15) - button(14),
            y: (pad.axes[1] ?? 0) + button(13) - button(12),
        };
    };

    /** Croix ou stick : élément suivant / précédent ; gauche / droite sur un curseur : le règle. Répétition au maintien. */
    const steer = (pad: Gamepad, now: number, down: Set<number>) => {
        const { x, y } = direction(pad, down);
        const horizontal = Math.abs(x) > 0.5;
        if (!horizontal && Math.abs(y) <= 0.5) {
            repeatAt = 0;
            return;
        }
        if (now < repeatAt) return;
        repeatAt = now + (repeatAt === 0 ? 380 : 120);
        const current = document.activeElement as HTMLElement;
        if (horizontal && current instanceof HTMLSelectElement) {
            const count = current.options.length;
            current.selectedIndex = (current.selectedIndex + (x > 0 ? 1 : count - 1)) % count;
            current.dispatchEvent(new Event('change', { bubbles: true }));
            return;
        }
        if (horizontal && current instanceof HTMLInputElement && current.type === 'range') {
            if (x > 0) current.stepUp();
            else current.stepDown();
            current.dispatchEvent(new Event('input', { bubbles: true }));
            return;
        }
        const items = [...root.querySelectorAll<HTMLElement>('button, input, select')];
        const delta = (Math.abs(y) > 0.5 ? y : x) > 0 ? 1 : -1;
        items[(items.indexOf(current) + delta + items.length) % items.length]?.focus();
    };

    /** A valide, B ferme, LB / RB changent d'onglet. */
    const buttons = (fresh: (i: number) => boolean) => {
        if (fresh(0)) (document.activeElement as HTMLElement | null)?.click();
        if (fresh(1)) menu.close();
        if (!fresh(4) && !fresh(5)) return;
        const i = TABS.findIndex((t) => t.id === tab);
        tab = TABS[(i + (fresh(5) ? 1 : TABS.length - 1)) % TABS.length]!.id;
        note = '';
        render();
    };

    /** Navigation à la manette dans le menu, et attente d'un bouton à attribuer. */
    const padLoop = (now: number) => {
        if (!isOpen) return;
        frame = requestAnimationFrame(padLoop);
        const pad = firstPad();
        if (!pad) return;
        const down = new Set<number>();
        pad.buttons.forEach((_, i) => pulled(pad, i) && down.add(i));
        const fresh = (i: number) => down.has(i) && !padWas.has(i);
        if (listening?.kind === 'pad') listenPad(listening, now, down, fresh);
        else {
            steer(pad, now, down);
            buttons(fresh);
        }
        padWas.clear();
        down.forEach((i) => padWas.add(i));
    };

    const menu: ControlsMenu = {
        get isOpen() {
            return isOpen;
        },
        open(which) {
            if (which) tab = which;
            isOpen = true;
            listening = null;
            note = '';
            root.hidden = false;
            sound('open');
            if (document.pointerLockElement) document.exitPointerLock();
            // Les boutons déjà enfoncés (Start, A) ne comptent pas comme un appui dans le menu.
            const pad = firstPad();
            padWas.clear();
            pad?.buttons.forEach((_, i) => pulled(pad, i) && padWas.add(i));
            render();
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(padLoop);
        },
        close() {
            if (!isOpen) return;
            isOpen = false;
            listening = null;
            root.hidden = true;
            sound('close');
            cancelAnimationFrame(frame);
            events.onClose();
        },
        dispose() {
            cancelAnimationFrame(frame);
            globalThis.removeEventListener('keydown', keydown, true);
            globalThis.removeEventListener('mousedown', mousedown, true);
            root.remove();
        },
    };
    return menu;
}
