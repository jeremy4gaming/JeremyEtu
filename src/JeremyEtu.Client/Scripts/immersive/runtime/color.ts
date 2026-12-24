import { DEFAULT_CUBE_COLOR } from '../config.ts';
import { paintPlayerRig } from '../scene.ts';
import { state } from './context.ts';

export function applyPlayerColor(color: string | null | undefined) {
    const safeColor = color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_CUBE_COLOR;
    state.presence.color = safeColor;
    paintPlayerRig(state.view.player, safeColor);
}
