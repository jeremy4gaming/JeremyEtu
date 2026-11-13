import { approach, clamp } from './Core.ts';
import { MOVES, PLAYER } from './Tuning.ts';
import type { Intent, SimState, Water } from './Types.ts';

// Hauteur de la surface d'une eau à cet instant : sa hauteur propre plus la marée globale.
export function waterTop(water: Water, state: SimState) {
    const tide = state.level.tide;
    const phase = tide ? 0.5 - 0.5 * Math.cos((state.time / tide.period) * Math.PI * 2) : 0;
    const offset = tide ? tide.low + (tide.high - tide.low) * phase : 0;
    return water.y + water.h + offset;
}

// L'eau qui contient le point (x, y), s'il y en a une.
export function waterAt(state: SimState, x: number, y: number): Water | undefined {
    return (state.level.waters ?? []).find(
        (water) => x >= water.x && x <= water.x + water.w && y >= water.y && y <= waterTop(water, state)
    );
}

// La nage commence quand le centre du corps est dans l'eau. Rend l'eau, ou undefined hors de l'eau.
export function updateSwimState(state: SimState): Water | undefined {
    const player = state.player;
    const water = waterAt(state, player.x, player.y + PLAYER.height / 2);
    player.swimming = !!water;
    return water;
}

// Dans l'eau : gravité douce, une brasse par appui, vitesse plafonnée, courant en plus. Aucune jauge d'air.
export function swimMove(state: SimState, water: Water, intent: Intent, axis: number, dt: number) {
    const player = state.player;
    const swim = MOVES.swim;
    const flow = water.flow ?? { x: 0, y: 0 };
    const top = waterTop(water, state);
    player.gliding = false;
    player.pounding = false;
    player.charging = player.charging && player.attack >= 0;
    player.vx = approach(player.vx, axis * swim.speed + flow.x, swim.accel * dt);
    player.vy = Math.max(player.vy - swim.gravity * dt, -swim.sink + Math.min(0, flow.y));
    if (intent.downHeld) player.vy = Math.min(player.vy, -swim.dive);
    if (player.jumpBuffer > 0) {
        const nearSurface = player.y + PLAYER.height * 0.8 > top - swim.edge;
        player.vy = nearSurface ? swim.leap : swim.stroke;
        player.jumpBuffer = 0;
        player.jumpArmed = true;
        player.jumpCut = true;
    }
    player.vy += Math.max(0, flow.y) * dt * 4;
    player.vy = clamp(player.vy, -swim.dive, swim.leap);
    player.coyote = 0;
}
