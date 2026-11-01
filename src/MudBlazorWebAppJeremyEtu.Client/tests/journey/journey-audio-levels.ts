// Relative level analysis of the /journey mix (R4, AudioAgent), computed from
// the real modules with a recording mock AudioContext: every gain envelope,
// filter and bus gain is read back from the graph the code builds. Nothing is
// rendered in a browser. Run `node tests/journey-audio-levels.ts` to print the
// table; journey-sfx.test.ts asserts the role bands.
//
// Metric: K-weighted (BS.1770, as LUFS) short-term RMS (100 ms window, the loudest one) in dBFS at the
// master output (after event/voice/bus/master gains, before the limiter), with
// the default settings (master 1, music 1, sfx 1, ambient 0.35). `peak` is the
// worst-case in-phase sum of envelope peaks (the clipping view).
// Source models: sine RMS 0.707, triangle 0.577; noise = uniform white (RMS
// 0.577) through the actual biquad (Web Audio / RBJ formulas, 48 kHz); the
// ambience uses the real buffer written by initAudio; samples use the measured
// RMS of the loudest 300 ms of each recording (all are normalized to -3 dBFS).
import { DEFAULT_VOLUMES } from './journey-audio-levels-measure.ts';
import type { LevelRow, Volumes } from './journey-audio-levels-measure.ts';
import { musicLevels } from './journey-audio-levels-music.ts';
import { sfxLevels } from './journey-audio-levels-sfx.ts';
import { ambientLevels } from './journey-audio-levels-ambient.ts';
import { required } from '../../Scripts/shared/required.ts';

export type {
    ParamEvent,
    MockParam,
    MockNode,
    MockBuffer,
    MockContext,
    RecordingContext,
    RecordingOptions,
} from './journey-audio-levels-graph.ts';
export { RATE, recordingContext, paramAt } from './journey-audio-levels-graph.ts';
export type { FilterRegion } from './journey-audio-levels-noise.ts';
export { filteredRms, kWeight } from './journey-audio-levels-noise.ts';
export type { Volumes, LevelRow, Component, Measurement } from './journey-audio-levels-measure.ts';
export { MASTER, DEFAULT_VOLUMES, db, compressorCurve, makeupDb } from './journey-audio-levels-measure.ts';
export type { MusicHandle, MusicExtra, MusicRunOptions, MusicRun } from './journey-audio-levels-music.ts';
export { musicLevels } from './journey-audio-levels-music.ts';
export { SFX_ROLES, sfxLevels } from './journey-audio-levels-sfx.ts';
export type { AmbientWeather } from './journey-audio-levels-ambient.ts';
export { ambientLevels } from './journey-audio-levels-ambient.ts';

export interface RoleSpreadRow {
    role: string;
    name: string;
    level: number;
    median: number;
    offset: number;
}

// Role spread: per event the mean of its variants (dB), per role the median;
// returns [{ role, name, level, median, offset }].
export function roleSpread(rows: LevelRow[]): RoleSpreadRow[] {
    const byName = new Map<string, { role: string; levels: number[] }>();
    for (const row of rows) {
        const key = row.name === 'rareEvent' ? `rareEvent (${row.variant})` : row.name;
        const role = row.name === 'rareEvent' ? 'rare' : row.role;
        if (!byName.has(key)) byName.set(key, { role, levels: [] });
        byName.get(key)!.levels.push(row.rms);
    }
    const roles = new Map<string, { name: string; level: number }[]>();
    for (const [name, { role, levels }] of byName) {
        if (!roles.has(role)) roles.set(role, []);
        roles.get(role)!.push({ name, level: levels.reduce((a, b) => a + b, 0) / levels.length });
    }
    const out: RoleSpreadRow[] = [];
    for (const [role, items] of roles) {
        const sorted = items.map((item) => item.level).sort((a, b) => a - b);
        const at = (index: number) => required(sorted[index], `sorted[${index}]`);
        const middle = sorted.length >> 1;
        const median = sorted.length % 2 ? at(middle) : (at(middle - 1) + at(middle)) / 2;
        for (const item of items)
            out.push({ role, name: item.name, level: item.level, median, offset: item.level - median });
    }
    return out;
}

export async function levelTable(volumes: Volumes = DEFAULT_VOLUMES): Promise<LevelRow[]> {
    return [...(await musicLevels(volumes)), ...sfxLevels(volumes), ...ambientLevels(volumes)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const rows = await levelTable();
    console.log('| group | source | role | RMS dBFS | peak dBFS |');
    console.log('| --- | --- | --- | ---: | ---: |');
    for (const row of rows) {
        console.log(
            `| ${row.group} | ${row.name}${row.variant ? ` (${row.variant})` : ''} | ${row.role} | ${row.rms.toFixed(1)} | ${row.peak.toFixed(1)} |`
        );
    }
    console.log('\nSFX role spread (event mean vs role median, dB):');
    for (const item of roleSpread(rows.filter((row) => row.group === 'sfx'))) {
        console.log(
            `${item.role.padEnd(9)} ${item.name.padEnd(26)} ${item.level.toFixed(1)}  median ${item.median.toFixed(1)}  ${item.offset >= 0 ? '+' : ''}${item.offset.toFixed(1)}`
        );
    }
}
