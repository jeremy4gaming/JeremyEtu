import { paintPlayerRig } from '../../immersive/scene.ts';
import { required } from '../../shared/required.ts';
import { state } from './context.ts';

export function pickPlayerColor() {
    const stored = sessionStorage.getItem('immersive-player-color');
    if (stored) {
        return stored;
    }

    const colors = ['#22d3ee', '#f472b6', '#a3e635', '#facc15', '#fb7185', '#c084fc'];
    const color = required(colors[Math.floor(Math.random() * colors.length)], 'colors[random]');
    sessionStorage.setItem('immersive-player-color', color);
    return color;
}

export function applyPlayerColor(color: string | null | undefined) {
    const safeColor = color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#22d3ee';
    state.presence.color = safeColor;
    sessionStorage.setItem('immersive-player-color', safeColor);
    paintPlayerRig(state.view.player, safeColor);
}
