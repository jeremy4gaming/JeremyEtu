// Levels of the sound effects: each variant plays on the recording graph, then is measured.
import { createSfx } from '../../../Scripts/journey/sfx.ts';
import { EVENTS, type SfxName } from '../../../Scripts/journey/sfx/tables.ts';
import type { SfxArgs } from '../../../Scripts/journey/sfx/types.ts';
import { RARE_EVENT_IDS } from '../../../Scripts/journey/wildlife.ts';
import { recordingContext } from './graph.ts';
import type { MockNode, MockParam } from './graph.ts';
import { waveFactor, filterFrequency, kWeight, noiseRms } from './noise.ts';
import { DEFAULT_VOLUMES, MASTER, db, measure } from './measure.ts';
import type { Component, LevelRow, Volumes } from './measure.ts';
import { required } from '../../../Scripts/shared/required.ts';

// ------------------------------------------------------------------- SFX
const SFX_ROLES: Readonly<Record<string, readonly SfxName[]>> = Object.freeze({
    ui: ['pause', 'resume'],
    frequent: ['jump', 'landOrdinary', 'pickup', 'grindStart', 'grindJoint', 'grab', 'glideClose', 'spin', 'boost'],
    notable: [
        'landClean',
        'landDifficult',
        'comboBank',
        'comboLost',
        'skyway',
        'cadence',
        'glideOpen',
        'perfect',
        'chain',
        'closeCall',
        'gapClear',
        'rockHit',
        'flowEnd',
        'stormWarn',
    ],
    big: ['wipeout', 'milestone', 'act', 'rareEvent', 'flowStart', 'stormCaught'],
    bed: ['glideLoop', 'thermalNear', 'carve'],
});
/** The calls to measure; the sounds that are not here are always the same. */
const SFX_VARIANTS: { [K in SfxName]?: SfxArgs<K>[] } = {
    jump: [[{ charge: 0 }], [{ charge: 1 }]],
    landClean: [[{ turns: 1 }], [{ turns: 4 }]],
    pickup: [[{ chainIndex: 0 }], [{ chainIndex: 7 }]],
    comboBank: [[{ multiplier: 2 }], [{ multiplier: 8 }]],
    grindJoint: [[{ index: 0, noteIndex: 0 }], [{ index: 3, noteIndex: 7 }]],
    glideLoop: [[{ lift: 0.2 }], [{ lift: 0.5 }], [{ lift: 1 }]],
    rareEvent: RARE_EVENT_IDS.map((kind) => [{ kind }]),
    wipeout: [[{ cause: null }], [{ cause: 'rock' }], [{ cause: 'chasm' }]],
    grab: [[{ stretch: false }], [{ stretch: true }]],
    carve: [
        [{ speed: 5, pump: false }],
        [{ speed: 20, pump: true }],
        [{ speed: 40, pump: false }],
        [{ speed: 52, pump: true }],
    ],
    boost: [[{ amount: 0.5 }], [{ amount: 6 }]],
    spin: [
        [{ turn: 1, back: false }],
        [{ turn: 3, back: false }],
        [{ turn: 2, back: true }],
        [{ turn: 4, back: true }],
    ],
    chain: [[{ count: 4, special: false }], [{ count: 7, special: true }]],
    gapClear: [[{ width: 4, close: false }], [{ width: 12, close: true }]],
    rockHit: [[{ kind: 'rock' }], [{ kind: 'pillar' }]],
    stormWarn: [[{ level: 1 }], [{ level: 2 }], [{ level: 3 }]],
};

function sfxComponent(param: MockParam, input: MockNode): Component | null {
    if (input.kind === 'oscillator') {
        const frequency = input.frequency.events[0]?.[1] ?? input.frequency.value;
        return { param, factor: waveFactor(input.type) * kWeight(frequency) };
    }
    const noise = input.inputs[0];
    if (input.kind !== 'filter' || noise?.kind !== 'buffer') return null;
    return { param, factor: noiseRms(input.type, filterFrequency(input), input.Q.value, noise.playbackRate.value) };
}

function sfxComponents(created: MockNode[], out: MockNode): Component[] {
    const components: Component[] = [];
    for (const gain of created) {
        if (gain === out || gain.kind !== 'gain' || !gain.gain.events.length) continue;
        const input = gain.inputs[0];
        if (!input) continue;
        const component = sfxComponent(gain.gain, input);
        if (component) components.push(component);
    }
    return components;
}

function sfxRow<K extends SfxName>(name: K, params: SfxArgs<K>, volumes: Volumes): LevelRow {
    const context = recordingContext();
    const sfx = createSfx(context as unknown as AudioContext, context.destination as unknown as AudioNode, () => 0.5);
    const before = context.nodes.length;
    sfx.play(name, ...params);
    const created = context.nodes.slice(before);
    const out = required(created[0], 'created[0]');
    const components = sfxComponents(created, out);
    const scale = out.gain.value * volumes.sfx * MASTER * volumes.master;
    const { rms, peak } = measure(components, 10, name === 'glideLoop' || name === 'carve' ? 10.4 : 16, scale);
    sfx.dispose();
    return {
        group: 'sfx',
        name,
        variant: params.flatMap((values) => Object.values(values)).join('/'),
        role: roleOf(name),
        rms: db(rms),
        peak: db(peak),
    };
}

export function sfxLevels(volumes: Volumes = DEFAULT_VOLUMES): LevelRow[] {
    const rows: LevelRow[] = [];
    for (const name of Object.keys(EVENTS) as SfxName[]) {
        for (const params of SFX_VARIANTS[name] ?? [[]]) rows.push(sfxRow(name, params, volumes));
    }
    return rows;
}

const roleOf = (name: SfxName) => Object.entries(SFX_ROLES).find(([, names]) => names.includes(name))?.[0] ?? 'other';
