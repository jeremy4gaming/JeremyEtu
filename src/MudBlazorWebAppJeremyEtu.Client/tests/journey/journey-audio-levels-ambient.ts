// Niveaux de l'ambiance : les couches météo sont jouées sur le vrai tampon de bruit, puis mesurées.
import { initAudio, updateAmbient } from '../../Scripts/journey/runtime/Audio.ts';
import type { AudioState } from '../../Scripts/journey/runtime/Audio.ts';
import { RATE, recordingContext } from './journey-audio-levels-graph.ts';
import type { MockNode } from './journey-audio-levels-graph.ts';
import { filteredRms, kFiltered } from './journey-audio-levels-noise.ts';
import type { FilterRegion } from './journey-audio-levels-noise.ts';
import { DEFAULT_VOLUMES, MASTER, db } from './journey-audio-levels-measure.ts';
import type { LevelRow, Volumes } from './journey-audio-levels-measure.ts';
import { required } from '../../Scripts/shared/required.ts';

export interface AmbientWeather {
    kind: string;
    gust?: number;
    front?: number;
}

// ---------------------------------------------------------------- ambient
export function ambientLevels(volumes: Volumes = DEFAULT_VOLUMES): LevelRow[] {
    const context = recordingContext({ realBuffers: true });
    const previousWindow = globalThis.window;
    const previousFetch = globalThis.fetch;
    globalThis.window = {
        AudioContext: function AudioContext() {
            return context;
        },
    } as unknown as typeof window;
    globalThis.fetch = (() => Promise.reject(Error('offline'))) as typeof fetch;
    const rows: LevelRow[] = [];
    try {
        const state = {
            sound: true,
            volumes: { ...volumes },
            level: { id: 'aube-des-dunes' },
            playing: true,
            paused: false,
            speed: 7,
            weather: null,
        } as unknown as AudioState;
        initAudio(state);
        const { wind, windFilter, windLevel, weather: layers } = state.audio!;
        const layerNodes = layers!.nodes as unknown as MockNode[];
        const nodeAt = (index: number) => required(layerNodes[index], `layerNodes[${index}]`);
        const data = kFiltered(wind.buffer!.getChannelData(0));
        const whiteEnd = Math.round(wind.loopEnd * RATE);
        const whiteRegion = { from: 0, to: whiteEnd };
        const patter = { from: whiteEnd, to: data.length };
        const scale = volumes.ambient * MASTER * volumes.master;
        const filterOf = (gain: MockNode) => required(gain.inputs[0], 'inputs[0]');
        const layer = (gain: MockNode, region: FilterRegion, rate: number) => {
            const filter = filterOf(gain);
            return (
                gain.gain.value *
                filteredRms(data, filter.type, filter.frequency.value, filter.Q.value, { ...region, rate })
            );
        };
        const scenarios: [string, number, AmbientWeather | null, number?][] = [
            ['wind · clear, speed 7', 7, null],
            ['wind · clear, speed 28', 28, null],
            ['breeze (full), speed 20', 20, { kind: 'breeze' }],
            ['breeze + gust, speed 20', 20, { kind: 'breeze', gust: 1 }],
            ['mist (full), speed 20', 20, { kind: 'mist' }],
            ['drizzle (full), speed 20', 20, { kind: 'drizzle' }],
            ['sandstorm (full), speed 20', 20, { kind: 'sandstorm' }],
            ['sandstorm + gust, speed 28', 28, { kind: 'sandstorm', gust: 1 }],
            ['heat (full), speed 20', 20, { kind: 'heat' }],
            ['storm front, clear, speed 20', 20, { kind: 'clear', front: 1 }],
            // Flow V4: wind at the cap and at Flow speed; the Libre storm chase.
            ['wind · clear, speed 40', 40, null],
            ['wind · Flow, speed 52', 52, null],
            ['storm chase danger 0.5, speed 20', 20, null, 0.5],
            ['storm chase danger 0.8, speed 20', 20, null, 0.8],
            ['storm chase danger 1, speed 20', 20, null, 1],
        ];
        for (const [label, speed, weather, danger] of scenarios) {
            state.speed = speed;
            state.mode = 'libre';
            state.storm =
                danger === undefined
                    ? null
                    : ({
                          enabled: true,
                          danger,
                          warn: danger >= 0.8 ? 2 : 1,
                          lastChance: danger >= 1,
                      } as unknown as AudioState['storm']);
            state.weather = (weather && {
                intensity: 1,
                visibility: 1,
                gust: 0,
                front: 0,
                ...weather,
            }) as unknown as AudioState['weather'];
            context.currentTime += 3;
            updateAmbient(state);
            const parts = {
                wind:
                    windLevel.gain.value *
                    filteredRms(data, 'lowpass', windFilter.frequency.value, windFilter.Q.value, whiteRegion),
                patter: layer(nodeAt(1), patter, 1),
                drizzle: layer(nodeAt(3), whiteRegion, 0.87),
                storm: layer(nodeAt(5), whiteRegion, 0.87),
                mist: layer(nodeAt(7), whiteRegion, 0.87),
                heat: layer(nodeAt(9), whiteRegion, 0.87),
                // Flow V4: roar = nodes[10] (low-pass) -> panner -> nodes[11]; rumble = nodes[12] -> nodes[13].
                roar:
                    nodeAt(11).gain.value *
                    filteredRms(data, 'lowpass', nodeAt(10).frequency.value, nodeAt(10).Q.value, {
                        ...whiteRegion,
                        rate: 0.87,
                    }),
                rumble: layer(nodeAt(13), whiteRegion, 0.87),
            };
            const total = Math.sqrt(Object.values(parts).reduce((sum, value) => sum + value * value, 0));
            const main = Object.entries(parts)
                .filter(([, value]) => value > total * 0.3)
                .map(([key]) => key)
                .join('+');
            rows.push({
                group: 'ambient',
                name: `${label} (${main})`,
                role: 'ambient',
                rms: db(total * scale),
                peak: db(total * scale * 3.5),
            });
        }
    } finally {
        globalThis.window = previousWindow;
        globalThis.fetch = previousFetch;
    }
    return rows;
}
