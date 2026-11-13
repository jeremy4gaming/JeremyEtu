import { clamp, emit } from './Core.ts';
import { MOVES, PLAYER } from './Tuning.ts';
import type { Intent, Rope, SimState } from './Types.ts';

// Le joueur tient la liane des deux mains, à peu près à la hauteur de la tête.
const HAND = 1.2;

function place(state: SimState, rope: Rope) {
    const player = state.player;
    const swing = player.swing;
    if (!swing) return;
    player.x = rope.x + Math.sin(swing.angle) * swing.radius;
    player.y = rope.y - Math.cos(swing.angle) * swing.radius - HAND;
}

// En l'air, à portée d'une liane : on s'y accroche en conservant l'élan de la chute.
export function tryGrabRope(state: SimState) {
    const player = state.player;
    if (player.swing || player.hang || player.grounded || player.swimming || player.ropeTimer > 0) return;
    if (player.pounding || player.wallRun || player.sliding > 0 || player.hurt > 0) return;
    const hand = player.y + HAND;
    for (const rope of state.level.ropes ?? []) {
        const dy = rope.y - hand;
        if (Math.abs(player.x - rope.x) > MOVES.rope.grab || dy < 1 || dy > rope.length) continue;
        const radius = clamp(Math.hypot(player.x - rope.x, dy), 1.2, rope.length);
        const angle = Math.atan2(player.x - rope.x, dy);
        // Vitesse angulaire : la composante de la vitesse perpendiculaire à la liane.
        const speed = (player.vx * Math.cos(angle) + player.vy * Math.sin(angle)) / radius;
        player.swing = { id: rope.id, angle, speed: clamp(speed, -3, 3), radius };
        player.vx = 0;
        player.vy = 0;
        player.gliding = false;
        player.jumpArmed = false;
        emit(state, 'rope-grab', { x: rope.x, y: hand });
        return;
    }
}

function release(state: SimState, rope: Rope | undefined) {
    const player = state.player;
    const swing = player.swing;
    if (!swing) return;
    const launch = MOVES.rope.launch;
    player.vx = swing.radius * swing.speed * Math.cos(swing.angle) * launch;
    player.vy = swing.radius * swing.speed * Math.sin(swing.angle) * launch;
    if (player.vy < MOVES.rope.hop) player.vy = Math.max(player.vy, 0) + MOVES.rope.hop;
    player.facing = Math.sign(player.vx) || player.facing;
    player.swing = null;
    player.grounded = false;
    player.jumpArmed = true;
    player.jumpCut = true;
    player.jumpBuffer = 0;
    player.ropeTimer = MOVES.rope.regrab;
    emit(state, 'rope-release', { x: player.x, y: player.y, id: rope?.id ?? '' });
}

// Pendant le balancier : un pendule amorti que l'on pompe en poussant dans le sens du mouvement.
export function updateSwing(state: SimState, intent: Intent, axis: number, dt: number) {
    const player = state.player;
    const swing = player.swing;
    if (!swing) return;
    const rope = (state.level.ropes ?? []).find((item) => item.id === swing.id);
    if (!rope) {
        player.swing = null;
        return;
    }
    if (player.jumpBuffer > 0 || intent.jumpPressed) {
        release(state, rope);
        return;
    }
    if (intent.downHeld) {
        player.swing = null;
        player.vx = 0;
        player.vy = 0;
        player.ropeTimer = MOVES.rope.regrab;
        return;
    }
    const direction = Math.sign(swing.speed) || axis;
    let accel = -(PLAYER.gravity / swing.radius) * Math.sin(swing.angle) - MOVES.rope.damping * swing.speed;
    if (axis !== 0 && axis === direction) accel += direction * MOVES.rope.pump;
    swing.speed += accel * dt;
    swing.angle += swing.speed * dt;
    const max = MOVES.rope.maxAngle;
    if (Math.abs(swing.angle) > max) {
        swing.angle = Math.sign(swing.angle) * max;
        if (swing.speed * swing.angle > 0) swing.speed = 0;
    }
    player.facing = Math.sign(swing.speed) || player.facing;
    place(state, rope);
}
