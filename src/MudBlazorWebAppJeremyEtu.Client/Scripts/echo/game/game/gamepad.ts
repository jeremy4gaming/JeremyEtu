import { joystickVector } from '../../PreviewInput.ts';
import type { GameContext, PadKey } from './context.ts';
import { pause } from './controls.ts';

function applyStick(g: GameContext, pad: Gamepad) {
    const axis = joystickVector(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 1);
    const buttons = pad.buttons;
    g.input.setGamepad({
        x: buttons[14]?.pressed ? -1 : buttons[15]?.pressed ? 1 : axis.x,
        y: buttons[12]?.pressed ? -1 : buttons[13]?.pressed ? 1 : axis.y,
        run: !!buttons[7]?.pressed || !!buttons[5]?.pressed,
        jump: !!buttons[0]?.pressed,
    });
}

// Les fronts montants seulement : un bouton maintenu ne redéclenche pas l'action.
function pressButtons(g: GameContext, buttons: Gamepad['buttons']) {
    const pressed = { jump: !!buttons[0]?.pressed, attack: !!buttons[2]?.pressed, pause: !!buttons[9]?.pressed };
    for (const name of Object.keys(pressed) as PadKey[]) {
        if (pressed[name] && !g.padPrevious[name]) {
            if (name === 'pause') pause(g);
            else g.pending[name === 'jump' ? 'jumpPressed' : 'attackPressed'] = true;
        }
        g.padPrevious[name] = pressed[name];
    }
}

export function gamepad(g: GameContext) {
    if (document.activeElement !== g.stage || !navigator.getGamepads) {
        g.input.setGamepad(null);
        return;
    }
    let pad: Gamepad | null | undefined;
    try {
        pad = [...navigator.getGamepads()].find((item) => item?.connected && item.mapping === 'standard');
    } catch {
        return;
    }
    if (!pad) {
        g.input.setGamepad(null);
        return;
    }
    applyStick(g, pad);
    pressButtons(g, pad.buttons);
}
