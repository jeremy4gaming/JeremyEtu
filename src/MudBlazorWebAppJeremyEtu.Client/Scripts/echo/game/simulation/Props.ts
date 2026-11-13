import { surfaceAt } from '../Levels.ts';
import { box, cycleOn, emit, endWallRun, overlap } from './Core.ts';
import { PLAYER } from './Tuning.ts';
import type { Intent, Platform, SimState, Spring } from './Types.ts';

function bounce(state: SimState, intent: Intent, spring: Spring) {
    const player = state.player;
    const diving = player.pounding;
    const tilt = ((spring.angle ?? 0) * Math.PI) / 180;
    const boost = spring.power * (diving ? 1.7 : intent.jumpHeld ? 1.1 : 1);
    player.vy = Math.cos(tilt) * boost;
    if (tilt) player.vx = Math.sin(tilt) * boost;
    player.grounded = false;
    player.jumpArmed = false;
    player.jumpCut = true;
    player.coyote = 0;
    player.pounding = false;
    player.gliding = false;
    endWallRun(player);
    spring.at = state.time;
    emit(state, 'spring', { x: spring.x, y: spring.y });
}

function updateSprings(state: SimState, intent: Intent) {
    for (const spring of state.level.springs ?? []) {
        const pad = { x: spring.x - spring.w / 2, y: spring.y, w: spring.w, h: 0.35 };
        if (state.player.vy > 0.5 || !overlap(box(state.player), pad)) continue;
        bounce(state, intent, spring);
    }
}

function regrowCrumble(state: SimState, platform: Platform, top: number, dt: number) {
    const player = state.player;
    platform.regrow = (platform.regrow ?? NaN) - dt;
    if (
        platform.regrow <= 0 &&
        !overlap(box(player), { x: platform.x, y: platform.y, w: platform.w, h: top - platform.y })
    ) {
        platform.broken = false;
        platform.armed = false;
        platform.timer = 0;
        emit(state, 'regrow', { id: platform.id });
    }
}

function isStanding(state: SimState, platform: Platform, top: number) {
    const player = state.player;
    return (
        player.grounded &&
        player.x + PLAYER.width / 2 > platform.x &&
        player.x - PLAYER.width / 2 < platform.x + platform.w &&
        Math.abs(top - player.y) < 0.05
    );
}

function updateCrumble(state: SimState, platform: Platform, dt: number) {
    const crumble = platform.crumble;
    if (!crumble) return;
    const player = state.player;
    const top = surfaceAt(platform, state.player.x, state.time);
    if (platform.broken) {
        regrowCrumble(state, platform, top, dt);
        return;
    }
    const standing = isStanding(state, platform, top);
    if (standing && !platform.armed) {
        platform.armed = true;
        platform.timer = 0;
        emit(state, 'crumble-start', { id: platform.id, x: platform.x + platform.w / 2, y: top });
    }
    if (!platform.armed) return;
    platform.timer = (platform.timer ?? NaN) + dt;
    if (platform.timer >= crumble.delay) {
        platform.broken = true;
        platform.regrow = crumble.regrow;
        if (standing) player.grounded = false;
        emit(state, 'crumble', { id: platform.id, x: platform.x + platform.w / 2, y: top });
    }
}

// Interrupteur, clignotement et orbite : l'état de chaque plateforme commandée dépend du seul temps de simulation.
function syncControlled(state: SimState, platform: Platform) {
    const lit = (id: string) => !!state.level.switches?.some((item) => item.id === id && item.on);
    platform.off =
        (!!platform.when && !lit(platform.when)) || (!!platform.blink && !cycleOn(platform.blink, state.time));
    const orbit = platform.orbit;
    if (!orbit) return;
    const player = state.player;
    const carried =
        player.grounded &&
        player.x + PLAYER.width / 2 > platform.x &&
        player.x - PLAYER.width / 2 < platform.x + platform.w &&
        Math.abs(surfaceAt(platform, player.x, state.time) - player.y) < 0.1;
    const angle = (state.time / orbit.period) * Math.PI * 2 + (orbit.phase ?? 0);
    const x = orbit.cx + Math.cos(angle) * orbit.r - platform.w / 2;
    const dx = x - platform.x;
    platform.x = x;
    platform.y = orbit.cy + Math.sin(angle) * orbit.r - platform.h;
    // Qui se tient dessus est emporté avec elle, sinon il glisserait de la plateforme.
    if (carried && !platform.off) {
        player.x += dx;
        player.y = platform.y + platform.h;
    }
}

// Springs, updrafts and crumbling platforms: authored level props with their own state.
export function syncControlledPlatforms(state: SimState) {
    for (const platform of state.level.platforms)
        if (platform.when || platform.blink || platform.orbit) syncControlled(state, platform);
}

export function updateProps(state: SimState, intent: Intent, dt: number) {
    syncControlledPlatforms(state);
    updateSprings(state, intent);
    for (const platform of state.level.platforms) updateCrumble(state, platform, dt);
}
