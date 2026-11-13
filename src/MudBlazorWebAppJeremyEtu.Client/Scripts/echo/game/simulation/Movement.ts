import { surfaceAt } from '../Levels.ts';
import { shockwave } from './Combat.ts';
import { box, clamp, isSolid, emit, endWallRun, findFooting, overlap, respawn, timing } from './Core.ts';
import { xBounds } from './Rooms.ts';
import { FIXED_STEP, PLAYER } from './Tuning.ts';
import type { SimState } from './Types.ts';

export function jump(state: SimState, wall = 0) {
    const player = state.player;
    player.vy = wall ? 13.3 : PLAYER.jump;
    if (wall) {
        player.vx = -wall * 9;
        player.facing = -wall;
        player.hurt = 0.1;
    }
    player.grounded = false;
    player.wall = 0;
    player.coyote = 0;
    player.jumpBuffer = 0;
    player.jumpArmed = true;
    player.jumpCut = false;
    player.pounding = false;
    endWallRun(player);
    emit(state, wall ? 'wall-jump' : 'jump');
    if (!wall) timing(state, 'jump');
}

function collideX(state: SimState, previousX: number) {
    const player = state.player;
    const actor = box(player);
    player.wall = 0;
    player.wallRunnable = false;
    for (const platform of state.level.platforms) {
        if (platform.oneWay || !isSolid(platform)) continue;
        const top = surfaceAt(platform, player.x, state.time);
        const rect = { ...platform, h: top - platform.y };
        if (!overlap(actor, rect)) continue;
        // Tiny surface changes are walkable, but tall walls must be jumped.
        if (player.grounded && top >= player.y && top - player.y <= 0.42) {
            player.y = top;
            actor.y = top;
            continue;
        }
        if (previousX + PLAYER.width / 2 <= platform.x + 0.02) {
            player.x = platform.x - PLAYER.width / 2;
            player.wall = 1;
        } else if (previousX - PLAYER.width / 2 >= platform.x + platform.w - 0.02) {
            player.x = platform.x + platform.w + PLAYER.width / 2;
            player.wall = -1;
        } else continue;
        player.wallRunnable = !!platform.runnable;
        player.vx = 0;
        actor.x = player.x - PLAYER.width / 2;
    }
}

function scanVertical(state: SimState, previousY: number) {
    const player = state.player;
    const left = player.x - PLAYER.width / 2;
    const right = player.x + PLAYER.width / 2;
    let surface = -Infinity;
    let ceiling = Infinity;
    for (const platform of state.level.platforms) {
        if (!isSolid(platform) || right <= platform.x + 0.01 || left >= platform.x + platform.w - 0.01) continue;
        const top = surfaceAt(platform, player.x, state.time);
        const oldTop = surfaceAt(platform, player.x, Math.max(0, state.time - FIXED_STEP));
        if (player.vy <= 0 && previousY >= oldTop - 0.13 && player.y <= top + 0.015) surface = Math.max(surface, top);
        if (
            !platform.oneWay &&
            player.vy > 0 &&
            previousY + PLAYER.height <= platform.y + 0.01 &&
            player.y + PLAYER.height >= platform.y
        )
            ceiling = Math.min(ceiling, platform.y);
    }
    return { surface, ceiling };
}

function landOn(state: SimState, surface: number) {
    const player = state.player;
    if (!player.grounded && player.vy < -2) {
        player.landing = 0.14;
        emit(state, player.pounding ? 'pound-land' : 'land');
        if (player.pounding) shockwave(state);
    }
    player.y = surface;
    player.vy = 0;
    player.grounded = true;
    player.pounding = false;
    player.jumpArmed = false;
    player.gliding = false;
    player.coyote = PLAYER.coyote;
    player.wallRunTime = 0;
    endWallRun(player);
}

function hitCeiling(state: SimState, ceiling: number) {
    const player = state.player;
    player.y = ceiling - PLAYER.height;
    player.vy = 0;
    if (player.wallRun) endWallRun(player);
}

function collideY(state: SimState, previousY: number) {
    // Déjà posé : le sol sous le centre (suivi plus haut) décide, pas un bord voisin plus haut qui dépasse encore.
    if (state.player.grounded && state.player.vy <= 0 && findFooting(state)) return;
    const { surface, ceiling } = scanVertical(state, previousY);
    if (surface > -Infinity) landOn(state, surface);
    else state.player.grounded = false;
    if (ceiling < Infinity) hitCeiling(state, ceiling);
}

// Ligne de la chute mortelle : celle de la fosse sous le joueur, sinon -9.
function deathLine(state: SimState) {
    const pit = state.level.pits?.find((item) => state.player.x >= item.from && state.player.x < item.to);
    return pit ? pit.y : -9;
}

export function moveAndCollide(state: SimState, dt: number) {
    const player = state.player;
    const previousX = player.x;
    player.x += player.vx * dt;
    const [minX, maxX] = xBounds(state);
    player.x = clamp(player.x, minX, maxX);
    collideX(state, previousX);
    // Sur une pente le sol bouge sous les pieds : on suit la surface (en descente, sans ce suivi on décollerait).
    if (player.grounded && !player.wallRun) {
        const footing = findFooting(state);
        if (footing) player.y = surfaceAt(footing, player.x, state.time);
    }
    const previousY = player.y;
    player.y += player.vy * dt;
    // Ground following tests top surfaces again, so running off an edge falls.
    if (player.grounded && !findFooting(state)) player.grounded = false;
    collideY(state, previousY);
    if (player.y < deathLine(state) && !player.swimming) respawn(state, 'fall');
}
