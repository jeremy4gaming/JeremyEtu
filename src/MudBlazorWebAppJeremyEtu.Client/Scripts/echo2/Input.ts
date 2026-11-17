// Clavier et manette réunis en une intention par pas de simulation. Les touches sont lues par position
// physique (event.code) : flèches ou ZQSD/WASD selon le clavier, saut sur Espace ou K, frappe sur J ou X.

import type { Intent } from './Sim.ts';

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const JUMP = new Set(['Space', 'KeyK']);
const ATTACK = new Set(['KeyJ', 'KeyX']);
const GAME_KEYS = new Set([...LEFT, ...RIGHT, ...UP, ...DOWN, ...JUMP, ...ATTACK]);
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
    readonly usingPad: boolean;
    dispose(): void;
}

export function createControls(target: Window = globalThis.window): Controls {
    const held = new Set<string>();
    let jumpPressed = false;
    let attackPressed = false;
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
        }
        held.add(event.code);
        usingPad = false;
    };
    const up = (event: KeyboardEvent) => {
        held.delete(event.code);
    };
    const blur = () => held.clear();
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('blur', blur);

    return {
        get usingPad() {
            return usingPad;
        },
        poll() {
            const gamepads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
            const gp = [...gamepads].find((g) => g && g.connected);
            if (!gp) {
                pad = { x: 0, y: 0, jump: false, attack: false };
                return;
            }
            const button = (i: number) => Boolean(gp.buttons[i]?.pressed);
            const { x, y } = padDirection(gp);
            const jump = button(0);
            const attack = button(2) || button(1);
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
        dispose() {
            target.removeEventListener('keydown', down);
            target.removeEventListener('keyup', up);
            target.removeEventListener('blur', blur);
        },
    };
}
