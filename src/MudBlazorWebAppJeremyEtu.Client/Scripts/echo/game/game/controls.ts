import {
    BINDING_LABELS,
    CONTROL_PRESETS,
    DEFAULT_BINDINGS,
    DEFAULT_SETTINGS,
    bindingConflict,
    isBindingKey,
    keyLabel,
} from '../../Settings.ts';
import type { BindingAction } from '../../Settings.ts';
import { keyAction, keyToken } from '../../PreviewInput.ts';
import { courseLevel, hubLevel } from '../Levels.ts';
import { createSimulation, returnToHub } from '../Simulation.ts';
import { blocked, clearInput, closestOf } from './context.ts';
import type { GameContext } from './context.ts';
import { transport } from './audio.ts';
import { applySettings } from './settings.ts';
import { enter } from './level.ts';
import { formatTime } from '../Progress.ts';

type ClickHandler = (g: GameContext, button: HTMLElement) => void;

export function pause(g: GameContext) {
    if (g.busy || g.transition || g.state.finished) return;
    g.paused = !g.paused;
    clearInput(g);
    const dialog = g.dialogOf('.jg-pause');
    if (g.paused) fillPause(g);
    if (g.paused && !dialog.open) dialog.showModal();
    else if (!g.paused && dialog.open) dialog.close();
    transport(g);
    if (!g.paused) g.stage.focus({ preventScroll: true });
}

// The pause card shows where you are: the level, the time, what you have collected.
function fillPause(g: GameContext) {
    const hub = g.state.level.kind === 'hub';
    g.field('pause-level').textContent = hub ? 'Galerie' : g.state.level.title;
    g.$('[data-pause="time"]').textContent = formatTime(g.state.time);
    g.$('[data-pause="shards"]').textContent = String(g.state.shards);
    const total = g.state.level.pickups.filter((item) => item.kind === 'memory').length;
    g.$('[data-pause="memories"]').textContent = `${g.state.memories} / ${total}`;
}

// Menus answer the arrow keys like a game menu: up and down move the selection.
function menuKeys(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const dialog = (event.target as Element | null)?.closest('dialog[open]');
    if (!dialog || dialog.classList.contains('jg-settings')) return;
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('.jg-menu button:not([hidden])')].filter(
        (item) => item.offsetParent !== null
    );
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
    event.preventDefault();
}

export function action(g: GameContext, kind: string | null) {
    if (blocked(g) || g.transition) return;
    if (kind === 'jump' || kind === 'up') g.pending.jumpPressed = true;
    else if (kind === 'attack') g.pending.attackPressed = true;
    else if (kind === 'down') g.pending.downPressed = true;
}

function openSettings(g: GameContext) {
    clearInput(g);
    g.dialogOf('.jg-settings').showModal();
    transport(g);
}

function restart(g: GameContext) {
    const next =
        g.state.level.kind === 'hub'
            ? createSimulation(hubLevel())
            : createSimulation(courseLevel(g.state.level.id, g.state.level.seed));
    next.lastHubX = g.state.lastHubX;
    void enter(g, next, { title: g.state.level.kind === 'hub' ? 'La galerie des voix' : g.state.level.title });
}

function returnToGallery(g: GameContext) {
    void enter(g, returnToHub(g.state), { title: 'Retour à la galerie…' });
}

function toggleSound(g: GameContext) {
    g.soundVersion++;
    g.sound = !g.sound;
    if (!g.sound) g.music.stop();
    transport(g);
}

function choosePreset(g: GameContext, button: HTMLElement) {
    g.captured = null;
    applySettings(g, {
        ...g.settings,
        bindings: CONTROL_PRESETS[button.dataset['preset'] as keyof typeof CONTROL_PRESETS] ?? DEFAULT_BINDINGS,
    });
}

function rebind(g: GameContext, button: HTMLElement) {
    g.captured =
        g.captured === button.dataset['binding']
            ? null
            : ((button.dataset['binding'] as BindingAction | undefined) ?? null);
    applySettings(g, g.settings, false);
    g.$('.jg-binding-message').textContent = g.captured
        ? 'Appuyez sur la nouvelle touche. Échap annule.'
        : 'Choisissez une action.';
}

// Les actions du panneau sont dans une table : une seule clé par action, sans chaîne de comparaisons.
const CLICK_ACTIONS = new Map<string, ClickHandler>([
    ['pause', (g) => pause(g)],
    ['resume', (g) => pause(g)],
    ['settings', openSettings],
    ['restart', restart],
    ['hub', returnToGallery],
    ['sound', toggleSound],
    [
        'defaults',
        (g) => {
            g.captured = null;
            applySettings(g, { ...DEFAULT_SETTINGS });
        },
    ],
    ['preset', choosePreset],
    ['rebind', rebind],
    ['reload', () => location.reload()],
]);

function bindPanel(g: GameContext) {
    g.root.addEventListener(
        'click',
        (event) => {
            const button = closestOf(event, 'button[data-action]');
            if (!button) return;
            CLICK_ACTIONS.get(button.dataset['action'] ?? '')?.(g, button);
        },
        { signal: g.signal }
    );
    g.root.addEventListener(
        'input',
        (event) => {
            const control = closestOf(event, '[data-setting]') as HTMLInputElement | null;
            if (control)
                applySettings(g, {
                    ...g.settings,
                    [control.dataset['setting'] ?? '']:
                        control.type === 'checkbox' ? control.checked : Number(control.value),
                });
        },
        { signal: g.signal }
    );
    g.root.addEventListener('keydown', menuKeys, { signal: g.signal });
    g.root.addEventListener(
        'keydown',
        (event) => {
            if (!g.captured || !g.root.querySelector('.jg-settings[open]')) return;
            if (event.key === 'Tab') return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Escape') {
                g.captured = null;
                applySettings(g, g.settings, false);
                return;
            }
            const token = keyToken(event);
            const message = g.$('.jg-binding-message');
            if (!isBindingKey(token)) {
                message.textContent = 'Cette touche est réservée au navigateur.';
                return;
            }
            const conflict = bindingConflict(g.settings.bindings, g.captured, token);
            if (conflict) {
                message.textContent = `${keyLabel(token)} est déjà attribuée à « ${BINDING_LABELS[conflict]} ».`;
                return;
            }
            const target = g.captured;
            g.captured = null;
            applySettings(g, { ...g.settings, bindings: { ...g.settings.bindings, [target]: token } });
            message.textContent = 'Configuration enregistrée pour Échos.';
        },
        { signal: g.signal, capture: true }
    );
}

function bindStage(g: GameContext) {
    g.stage.addEventListener(
        'keydown',
        (event) => {
            if (event.code === 'Escape') {
                event.preventDefault();
                pause(g);
                return;
            }
            if (!keyAction(event, g.settings.bindings) || blocked(g)) return;
            event.preventDefault();
            // A key already held when the stage gains focus arrives as a repeat: it
            // must still move the character, but one-shot actions fire only once.
            const pressed = g.input.pressKey(event);
            if (!event.repeat) action(g, pressed);
        },
        { signal: g.signal }
    );
    g.stage.addEventListener('keyup', (event) => g.input.releaseKey(event), { signal: g.signal });
    g.stage.addEventListener(
        'pointerdown',
        (event) => {
            if (event.pointerType !== 'mouse') return;
            g.stage.focus({ preventScroll: true });
            if (event.button === 0 && g.settings.mouseAttack && !blocked(g)) {
                g.mouseAttack = event.pointerId;
                g.input.setButton('attack', true);
                action(g, 'attack');
            }
        },
        { signal: g.signal }
    );
    g.stage.addEventListener('blur', () => clearInput(g), { signal: g.signal });
}

// A finger held down on the screen must not do what it does on a web page: no context menu, no text selection,
// no image drag, no pinch zoom. Form fields (the options) keep their normal behaviour.
function bindTouchGuards(g: GameContext) {
    const guard = (type: string) =>
        g.root.addEventListener(
            type,
            (event) => {
                if (event.target instanceof HTMLInputElement) return;
                event.preventDefault();
            },
            { signal: g.signal }
        );
    for (const type of ['contextmenu', 'selectstart', 'dragstart', 'gesturestart', 'gesturechange']) guard(type);
}

export function bindControls(g: GameContext) {
    bindTouchGuards(g);
    bindPanel(g);
    bindStage(g);
}
