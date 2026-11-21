// Le gardien d'arène (boss) du monde ouvert (pur, sans rendu) : le Grondebois, une souche-bélier massive, lente et
// lisible. Endormi tant que Brin n'entre pas dans l'arène ; puis en boucle : il guette (se tourne vers Brin), se cabre
// (le signal), charge en ligne droite jusqu'au bord de l'arène où il s'assomme, dos offert. Sauter sur son dos (ou
// attaque plongeante, ou frappe) pendant qu'il est assommé : un coup. Dès le premier coup, après chaque étourdissement
// il frappe le sol : une onde de choc à sauter. Le toucher (hors étourdissement) coûte une feuille.

import { setMode } from './Ground.ts';
import type { Guardian, GuardianState } from './MechanicTypes.ts';
import { raiseFlag } from './Puzzle.ts';
import type { Room } from './Room.ts';
import { HEIGHT, RADIUS, type State } from './Types.ts';
import type { Sphere } from './Interactive.ts';
import { hurt } from './World.ts';

/** Corps (cylindre) du gardien. */
export const GUARDIAN_RADIUS = 1.6;
export const GUARDIAN_HEIGHT = 2.2;
/** Durées des phases (s). */
export const PHASE = { wake: 2, stalk: 1.4, windup: 0.9, stunned: 3, hurt: 1.2, slam: 0.8, chargeMax: 4 } as const;
/** Vitesse de charge (c/s), au dernier coup, de rotation en guettant (rad/s), de l'onde (c/s), rebond sur son dos. */
const CHARGE = 10;
const CHARGE_LAST = 13;
const TURN = 3;
export const WAVE_SPEED = 8;
const WAVE_BAND = 0.45;
const STOMP = 12;

export function createGuardians(room: Room): GuardianState[] {
    return (room.guardians ?? []).map((g) => ({
        phase: 'sleep',
        time: 0,
        x: g.x,
        z: g.z,
        yaw: 0,
        hp: g.hp ?? 3,
        wave: 0,
    }));
}

function enter(st: GuardianState, phase: GuardianState['phase']): void {
    st.phase = phase;
    st.time = 0;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Un coup porté au gardien assommé. */
function strikeGuardian(s: State, g: Guardian, st: GuardianState): void {
    st.hp -= 1;
    s.events.push('bossHit');
    s.hits += 1;
    if (st.hp > 0) return enter(st, 'hurt');
    enter(st, 'down');
    st.wave = 0;
    raiseFlag(s, `guardian:${g.id}`);
    s.events.push('bossDown');
}

/** Assommé : sur son dos, attaque plongeante ou frappe = un coup. */
/** Renvoie vrai si le coup l'a vaincu. */
function stunnedHits(s: State, g: Guardian, st: GuardianState, attack: Sphere | null): boolean {
    const near = Math.hypot(s.x - st.x, s.z - st.z);
    const top = g.y + GUARDIAN_HEIGHT;
    const onBack = near < GUARDIAN_RADIUS && s.vy <= 0 && s.y <= top + 0.3 && s.y >= top - 0.6;
    const pound = s.events.includes('poundLand') && near < GUARDIAN_RADIUS + 1.2 && Math.abs(s.y - g.y) < 0.8;
    const swing = attack && Math.hypot(attack.x - st.x, attack.z - st.z) < attack.r + GUARDIAN_RADIUS;
    if (!onBack && !pound && !swing) return false;
    if (onBack) {
        s.y = top;
        s.vy = STOMP;
        s.jump = 'single';
        s.rising = false;
        setMode(s, 'air');
        s.events.push('stomp');
    }
    strikeGuardian(s, g, st);
    return st.phase === 'down';
}

/** Avance de la charge ; au bord de l'arène, il s'assomme. */
function charge(st: GuardianState, g: Guardian, dt: number): void {
    const speed = st.hp <= 1 ? CHARGE_LAST : CHARGE;
    st.x += Math.sin(st.yaw) * speed * dt;
    st.z += Math.cos(st.yaw) * speed * dt;
    const dx = st.x - g.x;
    const dz = st.z - g.z;
    const d = Math.hypot(dx, dz);
    const edge = g.radius - GUARDIAN_RADIUS;
    if (d < edge && st.time < PHASE.chargeMax) return;
    if (d > edge) {
        st.x = g.x + (dx / d) * edge;
        st.z = g.z + (dz / d) * edge;
    }
    enter(st, 'stunned');
}

/** Guetter : il se tourne vers Brin, puis se cabre. */
function stalk(s: State, st: GuardianState, dt: number): void {
    const d = wrap(Math.atan2(s.x - st.x, s.z - st.z) - st.yaw);
    st.yaw = wrap(st.yaw + Math.max(-TURN * dt, Math.min(TURN * dt, d)));
    if (st.time <= PHASE.stalk) return;
    enter(st, 'windup');
    s.events.push('bossWindup');
}

/** Phases qui passent seules à la suivante après leur durée. */
const TIMED: Partial<Record<GuardianState['phase'], readonly [GuardianState['phase'], number]>> = {
    wake: ['stalk', PHASE.wake],
    windup: ['charge', PHASE.windup],
    hurt: ['slam', PHASE.hurt],
};

/** Frappe du sol : l'onde de choc part. */
function slam(s: State, st: GuardianState): void {
    if (st.time <= PHASE.slam) return;
    st.wave = GUARDIAN_RADIUS;
    s.events.push('bossSlam');
    enter(st, 'stalk');
}

/** Machine des phases. */
function phaseStep(s: State, g: Guardian, st: GuardianState, inArena: boolean, dt: number): void {
    const timed = TIMED[st.phase];
    if (timed) {
        if (st.time > timed[1]) enter(st, timed[0]);
        return;
    }
    if (st.phase === 'sleep' && inArena) {
        enter(st, 'wake');
        s.events.push('bossWake');
    } else if (st.phase === 'stalk') stalk(s, st, dt);
    else if (st.phase === 'charge') charge(st, g, dt);
    else if (st.phase === 'stunned' && st.time > PHASE.stunned) enter(st, st.hp < (g.hp ?? 3) ? 'slam' : 'stalk');
    else if (st.phase === 'slam') slam(s, st);
}

/** Contact du corps : Brin est écarté ; touché hors étourdissement, il perd une feuille. */
function body(s: State, room: Room, g: Guardian, st: GuardianState): void {
    const dx = s.x - st.x;
    const dz = s.z - st.z;
    const d = Math.hypot(dx, dz);
    const min = GUARDIAN_RADIUS + RADIUS;
    const below = s.y < g.y + GUARDIAN_HEIGHT - 0.4 && s.y + HEIGHT > g.y;
    if (d >= min || !below) return;
    if (d > 1e-6) {
        s.x = st.x + (dx / d) * min;
        s.z = st.z + (dz / d) * min;
    }
    const harmless = st.phase === 'stunned' || st.phase === 'hurt' || st.phase === 'down' || st.phase === 'sleep';
    if (!harmless) hurt(s, room, st.x, st.z);
}

/** L'onde de choc s'élargit ; Brin au sol dans sa bande est touché. */
function wave(s: State, room: Room, g: Guardian, st: GuardianState, dt: number): void {
    if (st.wave <= 0) return;
    st.wave += WAVE_SPEED * dt;
    if (st.wave > g.radius) {
        st.wave = 0;
        return;
    }
    const d = Math.hypot(s.x - st.x, s.z - st.z);
    if (Math.abs(d - st.wave) < WAVE_BAND + RADIUS && s.y - g.y < 0.5) hurt(s, room, st.x, st.z);
}

/** Un pas des gardiens. `attack` : la zone de la frappe en cours. */
export function guardianStep(s: State, room: Room, attack: Sphere | null, dt: number): void {
    const list = room.guardians;
    if (!list) return;
    for (let k = 0; k < list.length; k += 1) {
        const g = list[k]!;
        const st = s.realm.guardians[k]!;
        st.time += dt;
        if (st.phase === 'down') continue;
        const inArena = Math.hypot(s.x - g.x, s.z - g.z) < g.radius && Math.abs(s.y - g.y) < 6;
        if (st.phase === 'stunned' && stunnedHits(s, g, st, attack)) continue;
        phaseStep(s, g, st, inArena, dt);
        body(s, room, g, st);
        wave(s, room, g, st, dt);
    }
}
