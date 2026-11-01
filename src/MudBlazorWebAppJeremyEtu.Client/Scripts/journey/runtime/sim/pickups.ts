import { ACT_LENGTH } from '../../WorldSequence.ts';
import { collectComboRelic } from '../../Combo.ts';
import { flowRules } from '../../FlowMode.ts';
import { announce, pickupFeedback } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import type { JourneyState } from '../State.ts';
import type { ChunkPickup } from '../World.ts';
import { noticePoints } from './common.ts';
import { emit } from './events.ts';
import { completeMastery } from './mastery.ts';
import type { SimState } from './types.ts';

const MAGNET_X = 1.3,
    MAGNET_Y = 2.1; // relic pickup reach in Flow (0.7 / 1.25 otherwise)
const PICKUP_KINDS: ReadonlyArray<readonly [string, string]> = [
    ['high:', 'high'],
    ['low:', 'low'],
    ['guide:', 'guide'],
];

export function pickupsOf(state: JourneyState): ChunkPickup[] {
    return state.collectibles;
}

// Flow V3: relics are slightly magnetized during Flow.
export function collectPickups(state: SimState, zen: boolean) {
    const magnet = state.flow?.active && flowRules(state.mode).magnet;
    const reachX = magnet ? MAGNET_X : 0.7,
        reachY = magnet ? MAGNET_Y : 1.25;
    for (const pickup of pickupsOf(state)) {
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

function takePickup(state: SimState, pickup: ChunkPickup, zen: boolean) {
    state.collected.add(pickup.id);
    pickup.mesh.visible = false;
    // The landing ring wins when both events occur on the same step (or while it fades).
    pickupFeedback(state, pickup);
    state.coins++;
    // A relic taken during a live chain is at stake and supports it (capped
    // link + partial grace top-up); outside a chain it scores directly.
    const relic = zen ? null : collectComboRelic(state.combo, pickup.points);
    scorePickup(state, pickup, relic, zen);
    const pickupKind = pickupKindOf(pickup.id);
    if (pickupKind === 'high') state.actStats.highTaken++;
    else if (pickupKind === 'low') state.actStats.lowTaken++;
    if (!zen && pickup.route === 'skyway' && state.route === 'skyway' && !(state.mastery & 4)) {
        trackHighPickup(state, pickup);
    }
    playSfx(state, 'pickup', relic ? { chainIndex: relic.chainIndex } : undefined);
    emit(state, 'pickup', {
        kind: pickupKind,
        route: state.route,
        points: zen ? 0 : pickup.points,
        inChain: relic !== null,
        act: Math.floor(pickup.x / ACT_LENGTH),
    });
}

function scorePickup(state: SimState, pickup: ChunkPickup, relic: { multiplier: number } | null, zen: boolean) {
    if (zen) {
        announce(state, 'ÉCLAT TROUVÉ');
    } else if (relic) {
        announce(state, `ÉCLAT TROUVÉ${noticePoints(state.mode, pickup.points, relic.multiplier)}`);
    } else {
        state.score += pickup.points;
        announce(state, `ÉCLAT TROUVÉ${noticePoints(state.mode, pickup.points)}`);
    }
}

function pickupKindOf(id: string) {
    for (const [prefix, kind] of PICKUP_KINDS) {
        if (id.startsWith(prefix)) return kind;
    }
    return 'level';
}

function trackHighPickup(state: SimState, pickup: ChunkPickup) {
    const pickupAct = Math.floor(pickup.x / ACT_LENGTH);
    if (pickupAct !== state.highPickupAct) {
        state.highPickupAct = pickupAct;
        state.highPickups = 0;
    }
    state.highPickups++;
    if (state.highPickups >= 2) {
        const bonus = completeMastery(state, 4, 450);
        if (bonus) announce(state, `VOIE HAUTE MAÎTRISÉE${noticePoints(state.mode, bonus)}`, 2, true);
    }
}
