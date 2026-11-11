import { createRng } from './dsp.ts';
import { renderDrum, DRUM_NAMES } from './drums.ts';
import { renderModal, MODAL } from './modal.ts';
import { renderPink } from './noise.ts';
import { renderPluck } from './pluck.ts';
import type { PitchedRef, SampleRef } from './types.ts';

// Plucked strings: [reference note, decay] per register. The harp is darker and rings longer.
const STRINGS: Record<string, { brightness: number; seconds: number; refs: [number, number][] }> = {
    pluck: {
        brightness: 0.5,
        seconds: 1.8,
        refs: [
            [48, 1.7],
            [60, 1.2],
            [72, 0.9],
            [84, 0.65],
        ],
    },
    harp: {
        brightness: 0.3,
        seconds: 2.4,
        refs: [
            [48, 2.3],
            [60, 1.8],
            [72, 1.3],
            [84, 0.9],
        ],
    },
};
export const PITCHED_BANKS = [...Object.keys(STRINGS), ...Object.keys(MODAL)];

// The sample banks of one context. Drums and noise are rendered at once; a pitched bank is
// rendered the first time its instrument plays, so a level only pays for what it uses.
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
    function renderBank(name: string): PitchedRef[] | null {
        const strings = STRINGS[name];
        if (strings)
            return strings.refs.map(([midi, t60]) => {
                const rendered = renderPluck(sampleRate, midi, {
                    t60,
                    brightness: strings.brightness,
                    seconds: strings.seconds,
                });
                return { midi, ...bank(rendered.data, rendered.hz) };
            });
        const modal = MODAL[name];
        if (!modal) return null;
        return modal.refs.map((midi) => {
            const rendered = renderModal(sampleRate, midi, modal);
            return { midi, ...bank(rendered.data, rendered.hz) };
        });
    }
    function bankOf(name: string): PitchedRef[] | null {
        const ready = banks[name];
        if (ready) return ready;
        const rendered = renderBank(name);
        if (rendered) banks[name] = rendered;
        return rendered;
    }
    const drums: Record<string, SampleRef> = {};
    for (const name of DRUM_NAMES) {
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
    return { banks, bankOf, drums, white, pinkA, pinkB };
}
