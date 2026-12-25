// Writes the recordings of the score of Horizons (npm run bank:write -- <folder>). The folder keeps the originals, 700 MB
// that are downloaded once. Needs ffmpeg. For each desk, the takes are cut at their attack, brought to the same loudness,
// put one after the other in a file, and bank.json says where each of them is.
import { execFileSync } from 'node:child_process';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESKS, type DeskSource } from './desks.ts';
import { fetchFile, filesOf, listFiles, nameOf, noteOf, readRecording, type Recording } from './library.ts';
import { bell, detune, envelope, highPass, loudness } from './signal.ts';

function usage(): never {
    throw new Error('npm run bank:write -- <a folder for the originals>');
}
const folder = process.argv[2] ?? usage();
const OUTPUT = fileURLToPath(new URL('../../Scripts/journey/music/bank/', import.meta.url));

/** In dB: every take is as loud as the others, and the score alone decides who stands out. */
const LOUDNESS = -23;
/** Never louder than that once encoded; a desk that goes over is lowered as a whole. */
const PEAK = 0.89;
/** In seconds: what a bow takes to settle is cut, otherwise a long note would come after its beat. */
const LONGEST_ATTACK = 0.12;
const SILENCE = 0.05;

interface Take {
    readonly note?: number;
    readonly at: number;
    readonly seconds: number;
    /** From its start to its beat. */
    readonly lead: number;
}

const rounded = (value: number) => Math.round(value * 10000) / 10000;

/** The microphone that heard the instrument best: two of them, added up, would blur its attack. */
function nearest([first, second]: readonly Float32Array[]) {
    if (!first) throw new Error('No channel');
    const power = (channel: Float32Array) => channel.reduce((sum, value) => sum + value ** 2, 0);
    return second && power(second) > power(first) ? second : first;
}

function attackOf(sound: Float32Array, rate: number, desk: DeskSource) {
    if (desk === DESKS['swell']) {
        const levels = envelope(sound, rate, 0.01);
        return { start: 0, beat: levels.indexOf(Math.max(...levels)) * 0.01 };
    }
    const levels = envelope(sound, rate, 0.002);
    const top = Math.max(...levels.slice(0, desk.held ? 300 : 175));
    const after = (share: number) =>
        Math.max(
            0,
            levels.findIndex((level) => level >= top * share)
        ) * 0.002;
    const beat = after(0.5);
    return { start: Math.max(0, after(0.1) - 0.006, beat - LONGEST_ATTACK), beat };
}

function cutTake(name: string, { channels, rate }: Recording, desk: DeskSource) {
    const { held, seconds, cut, bells = [], early = 0 } = desk;
    const best = nearest(channels);
    const { start, beat } = attackOf(best, rate, desk);
    const from = Math.round(start * rate);
    const sound = (desk.stereo ? channels : [best]).map((channel) => {
        const cleaned = highPass(channel.subarray(from, from + Math.round((seconds + 0.1) * rate)), rate, cut);
        return bells.reduce((input, one) => bell(input, rate, one), cleaned).subarray(0, Math.round(seconds * rate));
    });
    const lead = beat - start;
    const heard = desk === DESKS['swell'] ? [lead - 0.4, lead + 0.4] : held ? [0.15, 1.4] : [0, 0.3];
    const gain = 10 ** ((LOUDNESS - loudness(sound, rate, heard[0] ?? 0, heard[1] ?? 0)) / 20);
    const length = sound[0]?.length ?? 0;
    const rise = (held ? 0.02 : 0.003) * rate;
    const fall = (held ? 0.25 : Math.min(0.12, seconds * 0.3)) * rate;
    const shaped = sound.map((channel) =>
        channel.map(
            (value, index) => value * gain * Math.min(1, index / rise) * Math.min(1, (length - index) / fall) ** 1.5
        )
    );
    const named = desk.drum ? null : noteOf(name, desk);
    const note =
        named === null ? {} : { note: rounded(named + (desk.tuned ? 0 : detune(best, rate, named, beat + 0.08))) };
    return { shaped, rate, ...note, lead: rounded(lead + early), seconds: rounded(length / rate) };
}

async function writeDesk(name: string, desk: DeskSource, files: Awaited<ReturnType<typeof listFiles>>) {
    const takes: Take[] = [];
    const strips: Float32Array[][] = [];
    let [cursor, rate] = [0, 0];
    for (const file of filesOf(desk, files)) {
        const { shaped, ...take } = cutTake(
            nameOf(file.path),
            await readRecording(await fetchFile(folder, file)),
            desk
        );
        ({ rate } = take);
        const { rate: _rate, ...known } = take;
        takes.push({ ...known, at: rounded(cursor / rate) });
        const gap = new Float32Array(Math.round(SILENCE * rate));
        for (const [channel, sound] of shaped.entries()) (strips[channel] ??= []).push(sound, gap);
        cursor += (shaped[0]?.length ?? 0) + gap.length;
    }
    if (takes.length === 0) throw new Error(`No recording for ${name}`);

    const channels = strips.map((parts) => Float32Array.from(parts.flatMap((part) => [...part])));
    const peak = channels.reduce(
        (top, channel) => channel.reduce((most, value) => Math.max(most, Math.abs(value)), top),
        0
    );
    const trim = Math.min(1, PEAK / peak);
    const samples = new Float32Array(cursor * channels.length);
    for (const [channel, strip] of channels.entries())
        for (const [index, value] of strip.entries()) samples[index * channels.length + channel] = value * trim;
    const target = join(OUTPUT, `${name}.ogg`);
    encode(new Uint8Array(samples.buffer), rate, channels.length, target);
    const { size } = await stat(target);
    console.log(
        `${name.padEnd(16)} ${String(takes.length).padStart(3)} takes, ${(cursor / rate).toFixed(0).padStart(3)} s, ${(size / 1000).toFixed(0).padStart(4)} KB`
    );
    return { sheet: { boost: rounded(1 / trim), takes }, size, seconds: (cursor / rate) * channels.length };
}

function encode(input: Uint8Array, rate: number, channels: number, target: string) {
    const raw = ['-f', 'f32le', '-ar', `${rate}`, '-ac', `${channels}`, '-i', '-'];
    const opus = ['-ar', '48000', '-c:a', 'libopus', '-b:a', channels === 2 ? '80k' : '52k', '-vbr', 'on'];
    // The same bytes for the same recordings.
    const exact = ['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact'];
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...raw, ...opus, ...exact, target], { input });
}

const files = await listFiles();
await rm(OUTPUT, { recursive: true, force: true });
await mkdir(OUTPUT, { recursive: true });
const bank: Record<string, { boost: number; takes: Take[] }> = {};
let [bytes, seconds] = [0, 0];
for (const [name, desk] of Object.entries(DESKS)) {
    const written = await writeDesk(name, desk, files);
    bank[name] = written.sheet;
    bytes += written.size;
    seconds += written.seconds;
}
const lines = Object.entries(bank).map(([name, sheet]) => `  ${JSON.stringify(name)}: ${JSON.stringify(sheet)}`);
await writeFile(join(OUTPUT, 'bank.json'), `{\n${lines.join(',\n')}\n}\n`);
console.log(`${(bytes / 1e6).toFixed(2)} MB, ${((seconds * 32000 * 4) / 1e6).toFixed(0)} MB once decoded at 32 kHz`);
