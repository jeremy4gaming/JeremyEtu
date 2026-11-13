import { surfaceAt } from '../Levels.ts';
import { emit, isSolid } from './Core.ts';
import { MOVES, PLAYER } from './Tuning.ts';
import type { Intent, Platform, SimState } from './Types.ts';

// Le rebord que le joueur touche de côté : le sol dont l'arête verticale est contre lui.
function touchedEdge(state: SimState): { platform: Platform; top: number; dir: number } | null {
    const player = state.player;
    if (!player.wall) return null;
    const dir = player.wall;
    const edge = player.x + dir * (PLAYER.width / 2);
    for (const platform of state.level.platforms) {
        if (platform.kind !== 'ground' || !isSolid(platform) || platform.runnable || platform.oneWay) continue;
        const side = dir > 0 ? platform.x : platform.x + platform.w;
        if (Math.abs(side - edge) > 0.06) continue;
        return { platform, top: surfaceAt(platform, side, state.time), dir };
    }
    return null;
}

// Un saut un peu court se rattrape au bord : en tombant contre un rebord dont le dessus est à portée de main.
export function tryGrabLedge(state: SimState) {
    const player = state.player;
    if (player.hang || player.grounded || player.vy > 0 || player.pounding || player.wallRun || player.swimming) return;
    if (player.ledgeTimer > 0 || player.sliding > 0 || player.hurt > 0) return;
    const edge = touchedEdge(state);
    if (!edge) return;
    const reach = edge.top - player.y;
    if (reach < MOVES.ledge.reachMin || reach > MOVES.ledge.reachMax) return;
    player.hang = { x: player.x, y: edge.top - PLAYER.height + 0.1, dir: edge.dir };
    player.y = player.hang.y;
    player.vx = 0;
    player.vy = 0;
    player.gliding = false;
    player.jumpArmed = false;
    player.facing = edge.dir;
    emit(state, 'ledge-grab', { x: player.x, y: edge.top });
}

// Pendant l'accroche : la gravité est coupée. Saut = on se hisse ; Bas ou direction opposée = on lâche.
export function updateHang(state: SimState, intent: Intent, axis: number) {
    const player = state.player;
    const hang = player.hang;
    if (!hang) return;
    player.x = hang.x;
    player.y = hang.y;
    player.vx = 0;
    player.vy = 0;
    if (player.jumpBuffer > 0 || intent.jumpPressed) {
        player.hang = null;
        player.vy = MOVES.ledge.climb;
        player.vx = hang.dir * MOVES.ledge.push;
        player.jumpArmed = true;
        player.jumpCut = false;
        player.jumpBuffer = 0;
        player.ledgeTimer = MOVES.ledge.regrab;
        emit(state, 'ledge-climb', { x: player.x, y: player.y });
    } else if (intent.downHeld || axis === -hang.dir) {
        player.hang = null;
        player.ledgeTimer = MOVES.ledge.regrab;
        emit(state, 'ledge-drop', { x: player.x, y: player.y });
    }
}
