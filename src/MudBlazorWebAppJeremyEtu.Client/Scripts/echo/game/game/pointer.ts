import { joystickVector } from '../../PreviewInput.ts';
import { action } from './controls.ts';
import { closestOf, blocked } from './context.ts';
import type { GameContext } from './context.ts';

function moveStick(g: GameContext, event: PointerEvent) {
    if (event.pointerId !== g.stickPointer || !g.stickBounds) return;
    const bounds = g.stickBounds;
    const radius = bounds.width * 0.3;
    const value = joystickVector(
        event.clientX - bounds.left - bounds.width / 2,
        event.clientY - bounds.top - bounds.height / 2,
        radius
    );
    g.input.setStick(value.x, value.y);
    g.$('.jg-stick-knob').style.transform = `translate(${value.visualX * radius}px,${value.visualY * radius}px)`;
    g.root.dataset['stick'] = `${value.x.toFixed(2)},${value.y.toFixed(2)}`;
}

function pressStick(g: GameContext, stick: HTMLElement, event: PointerEvent) {
    event.preventDefault();
    g.stickPointer = event.pointerId;
    g.stickBounds = stick.getBoundingClientRect();
    stick.setPointerCapture(event.pointerId);
    stick.classList.add('is-pressed');
    moveStick(g, event);
}

function pressButton(g: GameContext, button: HTMLElement, event: PointerEvent) {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    g.heldPointers.set(event.pointerId, button);
    button.classList.add('is-pressed');
    g.input.setButton(button.dataset['button'] ?? '', true);
    action(g, button.dataset['button'] ?? '');
}

function releaseStick(g: GameContext, event: PointerEvent) {
    const stick = g.$('.jg-stick');
    g.stickPointer = null;
    g.stickBounds = null;
    g.input.setStick(0, 0);
    g.root.dataset['stick'] = '0,0';
    stick.classList.remove('is-pressed');
    g.$('.jg-stick-knob').style.transform = 'translate(0,0)';
    if (stick.hasPointerCapture(event.pointerId)) stick.releasePointerCapture(event.pointerId);
}

function release(g: GameContext, event: PointerEvent) {
    if (event.pointerId === g.mouseAttack) {
        g.mouseAttack = null;
        g.input.setButton('attack', false);
    }
    if (event.pointerId === g.stickPointer) releaseStick(g, event);
    const button = g.heldPointers.get(event.pointerId);
    if (button) {
        g.heldPointers.delete(event.pointerId);
        g.input.setButton(button.dataset['button'] ?? '', false);
        button.classList.remove('is-pressed');
        if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
    }
}

export function bindPointers(g: GameContext) {
    g.root.addEventListener(
        'pointerdown',
        (event) => {
            const stick = closestOf(event, '[data-joystick]');
            if (stick && !blocked(g) && g.stickPointer === null) {
                pressStick(g, stick, event);
                return;
            }
            const button = closestOf(event, '[data-button]');
            if (button && !blocked(g)) pressButton(g, button, event);
        },
        { signal: g.signal }
    );
    g.root.addEventListener('pointermove', (event) => moveStick(g, event), { signal: g.signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
        g.root.addEventListener(type, (event) => release(g, event), { signal: g.signal });
}
