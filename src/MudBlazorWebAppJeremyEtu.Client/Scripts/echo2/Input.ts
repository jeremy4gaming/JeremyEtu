// Clavier, souris et manette réunis en une intention par pas de simulation, sur les conventions des grands jeux
// de plateforme 3D : le bouton du bas saute, celui de gauche frappe (et la gâchette droite), Start met en pause,
// Select recommence. Au clavier : ZQSD/WASD ou flèches (lus par position physique, event.code), Espace saute,
// clic gauche, J ou X frappe, Échap ou P met en pause, R recommence le coin.

import type { Intent } from './Sim.ts';

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const JUMP = new Set(['Space', 'KeyK']);
const ATTACK = new Set(['KeyJ', 'KeyX']);
const PAUSE = new Set(['Escape', 'KeyP']);
const RESTART = new Set(['KeyR']);
const GAME_KEYS = new Set([...LEFT, ...RIGHT, ...UP, ...DOWN, ...JUMP, ...ATTACK, ...PAUSE, ...RESTART]);
// Manette (disposition standard) : 0 bas (A, Croix), 2 gauche (X, Carré), 7 gâchette droite, 8 Select, 9 Start.
const PAD_JUMP = 0;
const PAD_ATTACK = [2, 7];
const PAD_PAUSE = 9;
const PAD_RESTART = 8;

export type Rumble = 'land' | 'hit' | 'wall';
const RUMBLES: Record<Rumble, { duration: number; strongMagnitude: number; weakMagnitude: number }> = {
    land: { duration: 70, strongMagnitude: 0.45, weakMagnitude: 0.2 },
    hit: { duration: 90, strongMagnitude: 0.6, weakMagnitude: 0.5 },
    wall: { duration: 40, strongMagnitude: 0.1, weakMagnitude: 0.35 },
};
const DEAD_ZONE = 0.25;

/** Direction de la manette : croix prioritaire, sinon stick gauche hors zone morte (y vers le haut). */
function padDirection(gp: Gamepad): { x: number; y: number } {
    const button = (i: number) => Boolean(gp.buttons[i]?.pressed);
    const axis = (v: number | undefined) => (v === undefined || Math.abs(v) < DEAD_ZONE ? 0 : v);
    const crossX = (button(15) ? 1 : 0) - (button(14) ? 1 : 0);
    const crossY = (button(12) ? 1 : 0) - (button(13) ? 1 : 0);
    return { x: crossX || axis(gp.axes[0]), y: crossY || -axis(gp.axes[1]) };
}

export interface Controls {
    /** Intention du prochain pas ; les appuis ponctuels ne sont rendus qu'une fois. */
    take(): Intent;
    /** Lit la manette (à appeler une fois par image). */
    poll(): void;
    /** Appuis hors simulation depuis le dernier appel : pause, recommencer le coin. */
    takeMenu(): { pause: boolean; restart: boolean };
    /** Courte vibration de la manette, si elle en a. */
    rumble(kind: Rumble): void;
    readonly usingPad: boolean;
    dispose(): void;
}

export function createControls(target: Window = globalThis.window, pointer?: HTMLElement): Controls {
    const held = new Set<string>();
    let jumpPressed = false;
    let attackPressed = false;
    let pausePressed = false;
    let restartPressed = false;
    let padMenuWas = { pause: false, restart: false };
    let actuator: GamepadHapticActuator | null = null;
    let pad = { x: 0, y: 0, jump: false, attack: false };
    let padJumpWas = false;
    let padAttackWas = false;
    let usingPad = false;

    const any = (keys: Set<string>) => [...keys].some((k) => held.has(k));

    const down = (event: KeyboardEvent) => {
        if (!GAME_KEYS.has(event.code)) return;
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        if (!event.repeat) {
            if (JUMP.has(event.code)) jumpPressed = true;
            if (ATTACK.has(event.code)) attackPressed = true;
            if (PAUSE.has(event.code)) pausePressed = true;
            if (RESTART.has(event.code)) restartPressed = true;
        }
        held.add(event.code);
        usingPad = false;
    };
    const up = (event: KeyboardEvent) => {
        held.delete(event.code);
    };
    const blur = () => held.clear();
    const padMenu = (menu: { pause: boolean; restart: boolean }) => {
        if (menu.pause && !padMenuWas.pause) pausePressed = true;
        if (menu.restart && !padMenuWas.restart) restartPressed = true;
        padMenuWas = menu;
    };
    const click = (event: MouseEvent) => {
        if (event.button !== 0) return;
        attackPressed = true;
        usingPad = false;
    };
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('blur', blur);
    pointer?.addEventListener('mousedown', click);

    return {
        get usingPad() {
            return usingPad;
        },
        poll() {
            const gamepads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
            const gp = [...gamepads].find((g) => g && g.connected);
            if (!gp) {
                pad = { x: 0, y: 0, jump: false, attack: false };
                actuator = null;
                return;
            }
            actuator = gp.vibrationActuator ?? null;
            const button = (i: number) => Boolean(gp.buttons[i]?.pressed);
            const { x, y } = padDirection(gp);
            const jump = button(PAD_JUMP);
            const attack = PAD_ATTACK.some(button);
            padMenu({ pause: button(PAD_PAUSE), restart: button(PAD_RESTART) });
            if (jump && !padJumpWas) jumpPressed = true;
            if (attack && !padAttackWas) attackPressed = true;
            padJumpWas = jump;
            padAttackWas = attack;
            pad = { x, y, jump, attack };
            if (x !== 0 || y !== 0 || jump || attack) usingPad = true;
        },
        take() {
            const keyX = (any(RIGHT) ? 1 : 0) - (any(LEFT) ? 1 : 0);
            const keyY = (any(UP) ? 1 : 0) - (any(DOWN) ? 1 : 0);
            const intent: Intent = {
                x: keyX !== 0 ? keyX : pad.x,
                y: keyY !== 0 ? keyY : pad.y,
                jumpPressed,
                jumpHeld: any(JUMP) || pad.jump,
                attackPressed,
            };
            jumpPressed = false;
            attackPressed = false;
            return intent;
        },
        takeMenu() {
            const menu = { pause: pausePressed, restart: restartPressed };
            pausePressed = false;
            restartPressed = false;
            return menu;
        },
        rumble(kind) {
            if (!usingPad || !actuator) return;
            void actuator.playEffect('dual-rumble', RUMBLES[kind]).catch(() => undefined);
        },
        dispose() {
            target.removeEventListener('keydown', down);
            target.removeEventListener('keyup', up);
            target.removeEventListener('blur', blur);
            pointer?.removeEventListener('mousedown', click);
        },
    };
}
