// @ts-check
// Common, instance-owned intent contract for ZQSD / WASD, standard gamepads and
// the virtual joystick. This is an input preview, not the future collision engine.
import { DEFAULT_BINDINGS, normalizeBindings, isBindingKey } from './Settings.js';

// Letter-based tokens intentionally use KeyboardEvent.key, not the physical
// QWERTY position of event.code. ZQSD therefore also means ZQSD on AZERTY.
export function keyToken(event) {
    if (typeof event === 'string') return isBindingKey(event) ? event : null;
    const key = event?.key;
    if (/^[a-z]$/i.test(key ?? '')) return `Key${key.toUpperCase()}`;
    if (/^[0-9]$/.test(key ?? '')) return `Digit${key}`;
    const named = { ' ': 'Space', Spacebar: 'Space', Shift: 'ShiftLeft', Control: 'ControlLeft', Alt: 'AltLeft', Enter: 'Enter' };
    const token = named[key] ?? key ?? event?.code;
    return isBindingKey(token) ? token : isBindingKey(event?.code) ? event.code : null;
}

export function keyAction(event, bindings = DEFAULT_BINDINGS) {
    const token = keyToken(event);
    return Object.keys(DEFAULT_BINDINGS).find(action => bindings[action] === token) ?? null;
}

export function joystickVector(dx, dy, radius = 38, deadZone = 0.15) {
    const safeX = Number.isFinite(dx) ? dx : 0;
    const safeY = Number.isFinite(dy) ? dy : 0;
    const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 38;
    const length = Math.hypot(safeX, safeY);
    const magnitude = Math.min(1, length / safeRadius);
    const visualX = length ? safeX / length * magnitude : 0;
    const visualY = length ? safeY / length * magnitude : 0;
    const active = magnitude > deadZone ? (magnitude - deadZone) / (1 - deadZone) : 0;
    return { x: length ? safeX / length * active : 0, y: length ? safeY / length * active : 0, visualX, visualY, magnitude };
}

export function createPreviewInput(initialBindings) {
    let bindings = normalizeBindings(initialBindings);
    const keys = new Set();
    const buttons = new Set();
    let stick = { x: 0, y: 0 };
    let pad = { x: 0, y: 0, run: false, jump: false };
    const held = action => keys.has(bindings[action]);
    return {
        pressKey(event) {
            const token = keyToken(event);
            const action = keyAction(event, bindings);
            if (!action || keys.has(token)) return null;
            keys.add(token);
            return action;
        },
        releaseKey: event => keys.delete(keyToken(event)),
        setBindings(next) { bindings = normalizeBindings(next); keys.clear(); },
        setButton(action, pressed) { if (pressed) buttons.add(action); else buttons.delete(action); },
        setStick(x, y) {
            stick = { x: Math.max(-1, Math.min(1, Number(x) || 0)), y: Math.max(-1, Math.min(1, Number(y) || 0)) };
        },
        setGamepad(next) {
            pad = { x: Number(next?.x) || 0, y: Number(next?.y) || 0, run: !!next?.run, jump: !!next?.jump };
        },
        sample() {
            const left = held('left');
            const right = held('right');
            const up = held('up');
            const down = held('down');
            const keyboardX = Number(right) - Number(left);
            const keyboardY = Number(down) - Number(up);
            const x = Math.max(-1, Math.min(1, left || right ? keyboardX : stick.x || pad.x));
            const y = Math.max(-1, Math.min(1, up || down ? keyboardY : stick.y || pad.y));
            return {
                x, y, run: held('run') || pad.run || Math.hypot(stick.x, stick.y) > 0.88,
                jumpHeld: held('jump') || held('up') || buttons.has('jump') || pad.jump,
                downHeld: y > 0.7, attackHeld: held('attack') || buttons.has('attack')
            };
        },
        reset() { keys.clear(); buttons.clear(); stick = { x: 0, y: 0 }; pad = { x: 0, y: 0, run: false, jump: false }; }
    };
}
