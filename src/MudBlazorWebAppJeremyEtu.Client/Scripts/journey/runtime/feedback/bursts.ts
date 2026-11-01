// Rafales d'événements via le pool partagé : étincelle de crête du lancer parfait, lignes de vitesse
// à l'atterrissage, flashs de bord « AU RAS ! », débris de chute / rocher, rafale Flow et poussière du ravin.
// Les quantités par image suivent le palier VFX.
import { ACT_LENGTH, actLayout } from '../../WorldSequence.ts';
import { BURST } from '../../Particles.ts';
import { course, pathHeight, terrainHeight } from '../Track.ts';
import type { JourneyState } from '../State.ts';
import type { Obstacle } from '../../WorldSequence.ts';
import type { FeedbackVfx, LaunchInfo } from './types.ts';

// Perfect launch: a small bright ring + sparks at the crest, dust kicked back.
export function crestSpark(state: JourneyState, launch: LaunchInfo) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const y = pathHeight(state, launch.x, launch.route ?? state.route) + 0.04;
    pool.spawn(BURST.crestRing, launch.x, y + 0.05, 0.5);
    const sparks = vfx.motion ? 2 : 3;
    for (let i = 0; i < sparks; i++) {
        pool.spawn(BURST.spark, launch.x + 0.1, y + 0.1, 0.55, 1.5 + i * 1.4 + launch.speed * 0.08, 3.6 + i * 1.2);
    }
    for (let i = 0; i < 4; i++) {
        pool.spawn(
            BURST.dust,
            launch.x - 0.2 - i * 0.15,
            y + 0.05,
            0.3 + i * 0.05,
            -(1.4 + i * 0.8),
            0.35 + i * 0.2,
            0.75
        );
    }
}

// Landing on a down-face with a speed gain (state.lastLandingBoost): speed lines.
export function boostLines(state: JourneyState, boost: number) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const lines = vfx.motion ? 3 : 5;
    for (let i = 0; i < lines; i++) {
        pool.spawn(
            BURST.speedLine,
            state.x - 0.9 - (i % 2) * 0.45,
            state.y - 0.35 + i * 0.22,
            0.6,
            -(5 + boost * 1.4 + i * 0.6),
            0
        );
    }
    pool.spawn(BURST.dust, state.x - 0.4, state.y - 0.4, 0.4, -2.2, 0.4, 0.8);
}

// « AU RAS ! » over a rock: a thin flash on its top edge (white core; cyan and warm
// fringes in the full tier without reduced motion), behind the rider (z 0.8).
export function closeCallRock(state: JourneyState) {
    const layout = actLayout(course(state), Math.floor(state.x / ACT_LENGTH));
    const rocks = layout?.rocks;
    if (!rocks) return;
    let rock: Obstacle | null = null;
    for (let i = 0; i < rocks.length; i++)
        if (rocks[i].id === state.obstacleCursor) {
            rock = rocks[i];
            break;
        }
    if (!rock) return;
    edgeFlash(state, rock.x, terrainHeight(state, rock.x) + rock.height * 0.93, 0.8, rock.width * 0.6);
}

// « AU RAS ! » over a chasm: the flash runs along the far lip.
export function closeCallGap(state: JourneyState, gapId: number) {
    const act = Math.floor(state.x / ACT_LENGTH);
    for (let a = act; a >= Math.max(0, act - 1); a--) {
        const gaps = actLayout(course(state), a)?.gaps;
        if (!gaps) continue;
        for (let i = 0; i < gaps.length; i++) {
            const gap = gaps[i];
            if (gap.id !== gapId) continue;
            edgeFlash(state, gap.x1 + 0.35, gap.lipY1 + 0.08, 0.2, 1.4);
            return;
        }
    }
}

const FRINGE_COOL = Object.freeze({ r: 0.35, g: 1.5, b: 2.2 });
const FRINGE_WARM = Object.freeze({ r: 2.2, g: 0.55, b: 0.7 });
const FLASH_SOFT = Object.freeze({ r: 1.25, g: 1.25, b: 1.2 });

function edgeFlash(state: JourneyState, x: number, y: number, z: number, width: number) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const stretch = Math.max(2, width / BURST.flash.size0);
    if (vfx.tier.chromatic && !vfx.motion) {
        pool.spawn(BURST.flash, x - 0.04, y + 0.05, z - 0.01, 0, 0, 1.25, stretch, FRINGE_COOL);
        pool.spawn(BURST.flash, x + 0.04, y - 0.05, z - 0.01, 0, 0, 1.25, stretch, FRINGE_WARM);
        pool.spawn(BURST.flash, x, y, z, 0, 0, 1, stretch);
    } else {
        pool.spawn(BURST.flash, x, y, z, 0, 0, 1, stretch, vfx.motion ? FLASH_SOFT : null);
    }
}

// Wipeout / rock hit: dark chips and a dust puff at the rider (behind it).
export function debrisPuff(state: JourneyState, cause: string | null | undefined, amount: number) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const ground = state.level ? pathHeight(state, state.x) : state.y - 0.45;
    const rocky = cause === 'rock' || cause === 'pillar';
    const chips = Math.round((rocky ? 6 : 3) * amount);
    for (let i = 0; i < chips; i++) {
        pool.spawn(
            BURST.chip,
            state.x + 0.3,
            ground + 0.25,
            0.6,
            (i - chips / 2) * 1.3 + 1 + rand(vfx),
            3 + (i % 3) * 1.4 + rand(vfx),
            0.8 + rand(vfx) * 0.5,
            NaN,
            null,
            rand(vfx) * 3
        );
    }
    const puffs = Math.max(1, Math.round((rocky ? 3 : 4) * amount));
    for (let i = 0; i < puffs; i++) {
        pool.spawn(
            rocky ? BURST.debris : BURST.dust,
            state.x + (i - puffs / 2) * 0.35,
            ground + 0.15,
            0.5 + i * 0.03,
            (i - puffs / 2) * 0.9,
            0.5 + rand(vfx) * 0.6,
            rocky ? 1 : 1.1
        );
    }
}

// flow:start: a warm ring bursting from the rider plus a soft glow.
export function flowBurst(state: JourneyState) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    pool.spawn(BURST.flowGlow, state.x, state.y, 0.45);
    pool.spawn(BURST.flowRing, state.x, state.y, 0.5, 0, 0, vfx.motion ? 0.7 : 1);
}

// Chasms on screen: sand trickling off both lips into the void.
export function chasmDust(state: JourneyState, dt: number) {
    const vfx = state.vfx,
        camera = state.camera,
        source = course(state);
    if (!vfx || !source || !camera || !(dt > 0)) return;
    vfx.chasmClock += dt * vfx.tier.chasmRate;
    if (vfx.chasmClock < 1) return;
    vfx.chasmClock -= Math.floor(vfx.chasmClock);
    const zoom = camera.zoom || 1;
    const left = camera.position.x + camera.left / zoom - 2,
        right = camera.position.x + camera.right / zoom + 2;
    for (let act = Math.max(0, Math.floor(left / ACT_LENGTH)); act * ACT_LENGTH < right; act++) {
        const gaps = actLayout(source, act)?.gaps;
        if (!gaps) continue;
        for (let i = 0; i < gaps.length; i++) {
            const gap = gaps[i];
            if (gap.x1 < left || gap.x0 > right) continue;
            vfx.pool.spawn(
                BURST.grain,
                gap.x0 + rand(vfx) * 0.5,
                gap.lipY0 - 0.05,
                -1.2 + rand(vfx) * 0.8,
                0.3 + rand(vfx) * 0.4,
                -0.2,
                0.8 + rand(vfx) * 0.5
            );
            vfx.pool.spawn(
                BURST.grain,
                gap.x1 - rand(vfx) * 0.5,
                gap.lipY1 - 0.05,
                -1.2 + rand(vfx) * 0.8,
                -(0.3 + rand(vfx) * 0.4),
                -0.2,
                0.8 + rand(vfx) * 0.5
            );
        }
    }
}

function rand(vfx: FeedbackVfx) {
    vfx.seed = (Math.imul(vfx.seed, 1664525) + 1013904223) >>> 0;
    return vfx.seed / 4294967296;
}
