import { makeFoe } from '../Foes.ts';
import { dismissSummons, emit, reward, specOf, stopTime } from './Core.ts';
import { MOVES } from './Tuning.ts';
import type { Foe, SimState } from './Types.ts';

// One place defeats an enemy, whichever move did it, so score, launch and the
// short impact freeze stay consistent.
function defeat(
    state: SimState,
    foe: Foe,
    { direction, heavy = false, source = 'punch' }: { direction?: number; heavy?: boolean; source?: string }
) {
    foe.alive = false;
    foe.defeatedAt = state.time;
    foe.launch = { dir: direction || 1, power: heavy ? 1 : source === 'shock' ? 0.7 : 0.45 };
    reward(state, heavy ? MOVES.heavy.points : MOVES.light.points);
    stopTime(state, heavy ? MOVES.heavy.stop : MOVES.light.stop);
    emit(state, 'enemy-hit', { x: foe.x, y: foe.y, direction: foe.launch.dir, heavy, source, kind: foe.kind });
}

function guard(state: SimState, foe: Foe) {
    foe.guardAt = state.time;
    stopTime(state, 0.035);
    emit(state, 'guard', { x: foe.x, y: foe.y + 0.8 });
}

export function damageBoss(state: SimState, foe: Foe, amount: number, direction: number) {
    foe.hp = Math.max(0, foe.hp - amount);
    foe.hurtAt = state.time;
    reward(state, 150);
    stopTime(state, 0.09);
    emit(state, 'boss-hit', { x: foe.x, y: foe.y + 1.5, hp: foe.hp, max: foe.maxHp });
    if (foe.hp > 0) return;
    state.shots = state.shots.filter((shot) => !shot.solid);
    defeat(state, foe, { direction, heavy: true, source: 'boss' });
    state.score += 1500;
    dismissSummons(state, foe.id);
    emit(state, 'boss-defeated', { x: foe.x, y: foe.y });
}

function openCage(state: SimState, foe: Foe) {
    state.score += 250;
    if (!state.rescued.includes(foe.id)) state.rescued.push(foe.id);
    emit(state, 'cage-open', { x: foe.x, y: foe.y });
    for (let burst = -1; burst <= 1; burst++) {
        const wisp = makeFoe({
            id: `${foe.id}-wisp-${burst}`,
            x: foe.x + burst * 0.7,
            y: foe.y + 1.2,
            kind: 'wisp',
            patrol: 0,
            excited: true,
            fromCage: true,
            vx: burst * 2.5,
            vy: 3.5 + Math.abs(burst),
        });
        wisp.originX = wisp.x;
        wisp.baseY = wisp.y;
        state.foes.push(wisp);
    }
}

// Armour turns a quick punch into a guard spark; only a heavy punch, a plunge or
// a dazed enemy is vulnerable. A boss can only be hurt while it is stunned.
export function strike(state: SimState, foe: Foe, { heavy, source }: { heavy: boolean; source: string }) {
    const kind = specOf(foe.kind);
    const direction = state.player.facing;
    if (kind.boss) {
        if (foe.phase !== 'stun') guard(state, foe);
        else damageBoss(state, foe, heavy || source === 'plunge' ? 2 : 1, direction);
        return;
    }
    // Un Pinceur se frappe dans le dos : de face, le poing rebondit comme sur une carapace.
    const exposedBack = !!kind.shellTop && Math.sign(state.player.x - foe.x) === -foe.facing;
    if (kind.armor && foe.exposed <= 0 && !heavy && source === 'punch' && !exposedBack) {
        guard(state, foe);
        return;
    }
    // A foe with more than one life takes the blow and flinches; a heavy punch or a plunge is worth two.
    const blowDamage = heavy || source === 'plunge' ? 2 : 1;
    if (foe.hp > blowDamage) {
        foe.hp -= blowDamage;
        foe.hurtAt = state.time;
        stopTime(state, 0.05);
        guard(state, foe);
        return;
    }
    defeat(state, foe, { direction, heavy, source });
    if (kind.cage) openCage(state, foe);
}

export function shockwave(state: SimState) {
    const player = state.player;
    emit(state, 'shockwave', { x: player.x, y: player.y, radius: MOVES.shock.radius });
    let hit = false;
    for (const foe of state.foes) {
        const kind = specOf(foe.kind);
        if (
            !foe.alive ||
            kind.boss ||
            (kind.hides && foe.phase !== 'up') ||
            Math.abs(foe.x - player.x) > MOVES.shock.radius ||
            Math.abs(foe.y - player.y) > MOVES.shock.height
        )
            continue;
        // Armour shrugs the wave off but leaves the enemy dazed and open to a punch.
        if (kind.armor) {
            foe.exposed = 1.6;
            emit(state, 'stagger', { x: foe.x, y: foe.y + 0.8 });
            hit = true;
            continue;
        }
        defeat(state, foe, { direction: Math.sign(foe.x - player.x) || player.facing, source: 'shock' });
        hit = true;
    }
    if (hit) stopTime(state, MOVES.shock.stop);
}
