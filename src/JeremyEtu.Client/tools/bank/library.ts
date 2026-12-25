// VSCO 2 Community Edition, by Versilian Studios: its files, downloaded once, and what they hold. It is in the public domain
// (CC0), and asks for a credit: the legal page and the end of the Voyage give it.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { RecordedSource } from './desks.ts';

const REPOSITORY = 'sgossner/VSCO-2-CE';
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

interface RemoteFile {
    readonly path: string;
    readonly size: number;
}
export interface Recording {
    readonly channels: readonly Float32Array[];
    readonly rate: number;
}

export async function listFiles(): Promise<readonly RemoteFile[]> {
    const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/git/trees/master?recursive=1`);
    if (!response.ok) throw new Error(`The list of the library: ${response.status}`);
    const { tree } = (await response.json()) as { tree: (RemoteFile & { type: string })[] };
    return tree.filter(({ type, path }) => type === 'blob' && path.endsWith('.wav'));
}

/** Its name in the library, without its folder, nor what only says how it was mixed. */
export const nameOf = (path: string) => (path.split('/').at(-1) ?? path).replace(/(_Sum)?\.wav$/i, '');

/** The recordings of a desk, from the lowest name to the highest. */
export const filesOf = ({ from, takes }: RecordedSource, files: readonly RemoteFile[]) =>
    files
        .filter(({ path }) => dirname(path) === from && takes.test(nameOf(path)))
        .sort((a, b) => (a.path < b.path ? -1 : 1));

/** Where the file is on this machine. */
export async function fetchFile(folder: string, { path, size }: RemoteFile) {
    const target = join(folder, path);
    const known = await stat(target).catch(() => null);
    if (known?.size === size) return target;
    const url = `https://raw.githubusercontent.com/${REPOSITORY}/master/${path.split('/').map(encodeURIComponent).join('/')}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await response.arrayBuffer()));
    return target;
}

/** As a MIDI number. The library calls the middle C « C3 ». */
export function noteOf(name: string, { octave = 0, tuned = {} }: RecordedSource) {
    const drum = Object.entries(tuned).find(([start]) => name.startsWith(start));
    if (drum) return drum[1];
    const [, letter, height] = /_([A-G]#?)(-?\d)(?=_|$)/.exec(name) ?? [];
    if (!letter || !height) throw new Error(`No note in ${name}`);
    return NAMES.indexOf(letter) + 12 * (Number(height) + 2 + octave);
}

/** The formats of the library: whole numbers of 16 and 24 bits. */
export async function readRecording(path: string): Promise<Recording> {
    const file = await readFile(path);
    let format = { channels: 0, rate: 0, bytes: 0 };
    for (let at = 12; at + 8 <= file.length;) {
        const id = file.toString('latin1', at, at + 4);
        const size = file.readUInt32LE(at + 4);
        const start = at + 8;
        if (id === 'fmt ')
            format = {
                channels: file.readUInt16LE(start + 2),
                rate: file.readUInt32LE(start + 4),
                bytes: file.readUInt16LE(start + 14) / 8,
            };
        if (id === 'data') return { channels: split(file.subarray(start, start + size), format), rate: format.rate };
        at = start + size + (size % 2);
    }
    throw new Error(`No sound in ${path}`);
}

function split(data: Buffer, { channels, bytes }: { channels: number; bytes: number }) {
    const length = Math.floor(data.length / bytes / channels);
    const full = 2 ** (bytes * 8 - 1);
    return Array.from({ length: channels }, (_, channel) =>
        Float32Array.from(
            { length },
            (_value, index) => data.readIntLE((index * channels + channel) * bytes, bytes) / full
        )
    );
}
