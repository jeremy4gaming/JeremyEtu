import { ACT_LENGTH } from '../../world-sequence.ts';
import { collectComboRelic } from '../../combo.ts';
import { flowRules } from '../../flow-mode.ts';
import { announce, pickupFeedback } from '../feedback.ts';
import { playSfx } from '../audio.ts';
import type { ChunkPickup } from '../world.ts';
import { noticePoints } from './common.ts';
import { emit } from './events.ts';
import { completeMastery } from './mastery.ts';
import type { JourneyState } from '../state.ts';

const MAGNET_X = 1.3,
    MAGNET_Y = 2.1; // relic pickup reach in Flow (0.7 / 1.25 otherwise)
/** The id of a pickup starts with its kind, when it is one of the lines of a fork (world/chunks.ts). */
const LINES = ['high', 'low', 'guide'] as const;

// Relics are slightly magnetized during Flow.
export function collectPickups(state: JourneyState, zen: boolean) {
    const magnet = state.flow.active && flowRules(state.mode).magnet;
    const reachX = magnet ? MAGNET_X : 0.7,
        reachY = magnet ? MAGNET_Y : 1.25;
    for (const pickup of state.collectibles) {
        if (
            state.collected.has(pickup.id) ||
            Math.abs(pickup.x - state.x) > reachX ||
            Math.abs(pickup.y - state.y) > reachY ||
            (state.grounded && pickup.route && state.route !== pickup.route)
        )
            continue;
        takePickup(state, pickup, zen);
    }
}

function takePickup(state: JourneyState, pickup: ChunkPickup, zen: boolean) {
    state.collected.add(pickup.id);
    pickup.mesh.visible = false;
    // The landing ring wins when both events occur on the same step (or while it fades).
    pickupFeedback(state, pickup);
    state.coins++;
    // A relic taken during a live chain is at stake and supports it (capped
    // link + partial grace top-up); outside a chain it scores directly.
    const relic = zen ? null : collectComboRelic(state.combo, pickup.points);
    scorePickup(state, pickup, relic, zen);
    const kind = LINES.find((line) => pickup.id.startsWith(`${line}:`)) ?? 'level';
    if (kind === 'high') state.actStats.highTaken++;
    else if (kind === 'low') state.actStats.lowTaken++;
    if (pickup.route === 'skyway' && state.route === 'skyway') trackHighPickup(state, pickup);
    playSfx(state, 'pickup', relic ? { chainIndex: relic.chainIndex } : undefined);
    emit(state, { type: 'pickup', kind, route: state.route, points: zen ? 0 : pickup.points });
}

function scorePickup(state: JourneyState, pickup: ChunkPickup, relic: { multiplier: number } | null, zen: boolean) {
    if (zen) {
        announce(state, 'ÉCLAT TROUVÉ');
    } else if (relic) {
        announce(state, `ÉCLAT TROUVÉ${noticePoints(state.mode, pickup.points, relic.multiplier)}`);
    } else {
        state.score += pickup.points;
        announce(state, `ÉCLAT TROUVÉ${noticePoints(state.mode, pickup.points)}`);
    }
}

/** Voyage: two of them in the same act are one of its goals. */
function trackHighPickup(state: JourneyState, pickup: ChunkPickup) {
    const act = Math.floor(pickup.x / ACT_LENGTH);
    if (act !== state.highPickupAct) {
        state.highPickupAct = act;
        state.highPickups = 0;
    }
    state.highPickups++;
    if (state.highPickups >= 2 && completeMastery(state, 4)) announce(state, 'VOIE HAUTE MAÎTRISÉE', 2, true);
}
