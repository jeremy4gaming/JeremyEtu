import { createRng } from './dsp.ts';
import { renderDrum } from './drums.ts';
import { renderModal, MODAL } from './modal.ts';
import { renderPink } from './noise.ts';
import { renderPluck } from './pluck.ts';
import type { PitchedRef, SampleRef } from './types.ts';

// The sample banks of one context, rendered once: pitched strings and bars, and one-shot drums.
export function createBanks(context: BaseAudioContext, sampleRate: number) {
    const fromData = (data: Float32Array) => {
        const created = context.createBuffer(1, data.length, sampleRate);
        created.getChannelData(0).set(data);
        return created;
    };
    const bank = (data: Float32Array, hz: number): SampleRef => ({
        buffer: fromData(data),
        hz,
        length: data.length / sampleRate,
    });
    const banks: Record<string, PitchedRef[]> = {};
    const pluckSpecs: [number, number][] = [
        [48, 1.7],
        [60, 1.2],
        [72, 0.9],
        [84, 0.65],
    ];
    banks['pluck'] = pluckSpecs.map(([midi, t60]) => {
        const rendered = renderPluck(sampleRate, midi, { t60 });
        return { midi, ...bank(rendered.data, rendered.hz) };
    });
    for (const [name, spec] of Object.entries(MODAL))
        banks[name] = spec.refs.map((midi) => {
            const rendered = renderModal(sampleRate, midi, spec);
            return { midi, ...bank(rendered.data, rendered.hz) };
        });
    const drums: Record<string, SampleRef> = {};
    for (const name of ['kick', 'snare', 'hat', 'openHat', 'shaker', 'wood', 'tom']) {
        const drum = renderDrum(sampleRate, name);
        drums[name] = bank(drum.data, drum.hz);
    }
    const whiteData = new Float32Array(Math.floor(sampleRate * 2));
    {
        const random = createRng(4242);
        for (let index = 0; index < whiteData.length; index++) whiteData[index] = random() * 2 - 1;
    }
    const white = fromData(whiteData);
    const pinkA = fromData(renderPink(sampleRate, 4, 1357));
    const pinkB = fromData(renderPink(sampleRate, 5.3, 2468));
    return { banks, drums, white, pinkA, pinkB };
}
