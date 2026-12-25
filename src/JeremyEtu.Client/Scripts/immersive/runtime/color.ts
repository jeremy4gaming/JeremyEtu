import { DEFAULT_CUBE_COLOR } from '../config.ts';
import { paintFigure } from '../meshes/figure.ts';
import { state } from './context.ts';

export function applyPlayerColor(color: string) {
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_CUBE_COLOR;
    state.presence.color = safeColor;
    const { picture } = state.view;
    if (!picture) return;
    paintFigure(picture.player, safeColor);
    picture.trail.mesh.material.color.set(safeColor);
}
