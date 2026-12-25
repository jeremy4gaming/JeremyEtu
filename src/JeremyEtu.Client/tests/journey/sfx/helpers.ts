import assert from 'node:assert/strict';
import { createSfx } from '../../../Scripts/journey/sfx.ts';
import { EVENTS, type SfxName } from '../../../Scripts/journey/sfx/tables.ts';
import { required } from '../../../Scripts/shared/required.ts';
import type { SfxArgs } from '../../../Scripts/journey/sfx/types.ts';
import type { AudioRig, ParamEvent, RigNode, RigParam } from '../support/fake-audio.ts';

export const SFX_EVENTS = Object.keys(EVENTS) as SfxName[];

export type Sfx = ReturnType<typeof createSfx>;
type Built = { played: boolean; created: RigNode[] };

export function defined<T>(value: T | null | undefined): T {
    assert.ok(value !== null && value !== undefined);
    return value;
}

export function sfxOn(
    rig: AudioRig,
    random?: () => number,
    maxVoices?: number,
    destination: RigNode = rig.context.destination
) {
    return createSfx(
        rig.context as unknown as BaseAudioContext,
        destination as unknown as AudioNode,
        random,
        maxVoices
    );
}

const isCut = ({ gain }: RigNode) => gain.events.some(([kind]) => kind === 'cancel');

/** The way out of each voice: a gain, then a panner into the bus, which is the first node after the destination. */
const outputsOf = ({ nodes }: AudioRig) =>
    nodes.filter(
        ({ kind, outputs: [next] }) =>
            kind === 'gain' && next?.kind === 'panner' && required(nodes[1], 'bus') === next.outputs[0]
    );
/** How many voices are heard. The one whose place is taken fades at once. */
export const heard = (rig: AudioRig) => outputsOf(rig).filter((out) => !out.disconnected && !isCut(out)).length;
export const replaced = (rig: AudioRig) => outputsOf(rig).filter(isCut).length;

/** An ordinary call of each sound. */
export const PARAMS: { [K in SfxName]: SfxArgs<K> } = {
    jump: [{ charge: 0.7 }],
    landOrdinary: [],
    landClean: [{ turns: 2 }],
    landDifficult: [],
    wipeout: [{ cause: null }],
    pickup: [{ chainIndex: 3 }],
    comboBank: [{ multiplier: 5 }],
    comboLost: [],
    skyway: [],
    milestone: [],
    act: [],
    pause: [],
    resume: [],
    grindStart: [],
    grindJoint: [{ index: 2, noteIndex: 4 }],
    cadence: [],
    grab: [{ stretch: false }],
    glideOpen: [],
    glideLoop: [{ lift: 0.7 }],
    glideClose: [],
    thermalNear: [],
    rareEvent: [{ kind: 'fogbow' }],
    carve: [{ speed: 30, pump: true }],
    perfect: [],
    boost: [{ amount: 3 }],
    spin: [{ turn: 2, back: false }],
    chain: [{ count: 6, special: true }],
    closeCall: [],
    gapClear: [{ width: 8, close: true }],
    rockHit: [{ kind: 'pillar' }],
    flowStart: [],
    flowEnd: [],
    stormWarn: [{ level: 3 }],
    stormCaught: [],
};
export function pickupPitches(
    rig: AudioRig,
    sfx: Sfx,
    times: number[],
    chainIndex: (index: number) => number | null = () => null
) {
    return times.map((time, index) => {
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('pickup', { chainIndex: chainIndex(index) }), true);
        return firstValue(defined(rig.nodes.slice(before).find((item) => item.kind === 'oscillator')).frequency);
    });
}
export function firstValue(param: RigParam) {
    return required(required(param.events[0], 'first event of a param')[1], 'first value of a param');
}
// Envelope value at `time` from recorded set/exponential automation events.
export function envelopeAt(events: ParamEvent[], time: number) {
    let value = 0;
    let previous: [number, number] | null = null;
    for (const [kind, target, at] of events) {
        const level = required(target, `${kind} target`);
        const when = required(at, `${kind} time`);
        if (when > time) {
            if (kind === 'exponential' && previous) {
                const ratio = (time - previous[1]) / (when - previous[1]);
                return previous[0] * (level / previous[0]) ** ratio;
            }
            return value;
        }
        value = level;
        previous = [level, when];
    }
    return value;
}
export const cents = (pitch: number, midi: number) =>
    Math.abs(1200 * Math.log2(pitch / (440 * 2 ** ((midi - 69) / 12))));
export const fundamentals = (created: RigNode[]) =>
    created.filter((item) => item.kind === 'oscillator').map((item) => firstValue(item.frequency));
export const lastEvent = (param: RigParam) => defined(param.events.at(-1));
export const eventValue = (event: ParamEvent) => required(event[1], `${event[0]} value`);
export const eventTime = (event: ParamEvent) => required(event[2], `${event[0]} time`);
export const startOf = (node: RigNode) => required(node.started, `${node.kind} start`);
export const stopOf = (node: RigNode) => required(node.stopped, `${node.kind} stop`);
export function itemAt<T>(items: readonly T[], index: number): T {
    return required(items[index], `items[${index}] of ${items.length}`);
}
export const midiPitch = (frequency: number) => 69 + 12 * Math.log2(frequency / 440);
/** The notes that clash with the score. The partials of a bell do not: they ring between two notes, or above C7. */
export function outOfKey({ sources }: AudioRig, scale: readonly number[]) {
    const notes = sources
        .filter(({ kind }) => kind === 'oscillator')
        .map(({ frequency }) => midiPitch(firstValue(frequency)))
        .filter((pitch) => pitch < 96 && Math.abs(pitch - Math.round(pitch)) < 0.25)
        .map(Math.round);
    assert.ok(notes.length > 30);
    return notes.filter((note) => !scale.includes(note % 12));
}
export function built<K extends SfxName>(rig: AudioRig, sfx: Sfx, name: K, ...params: SfxArgs<K>): Built {
    const before = rig.nodes.length;
    const played = sfx.play(name, ...params);
    return { played, created: rig.nodes.slice(before) };
}
