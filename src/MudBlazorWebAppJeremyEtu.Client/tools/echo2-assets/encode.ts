// Encodage KTX2 (Basis Universal) des textures de la bibliothèque d'Echo v2, par l'outil officiel `basisu`
// (Homebrew : `brew install basis_universal` ; l'encodeur WebAssembly du dépôt plafonne à 12 Mpx, sous le 4K).
//   - couleur : ETC1S en 1K et 2K (léger, versionné), UASTC + RDO + Zstandard en 4K (fidèle : BC7 / ASTC sur le GPU) ;
//   - normales : UASTC (réglage « normal map », linéaire) à tous les paliers ;
//   - rugosité seule : ETC1S linéaire (un seul canal, sans perte visible) ;
//   - ARM (occlusion, rugosité, métal des modèles) : UASTC en 2K/4K (trois canaux indépendants), ETC1S en 1K.
// Mipmaps générés ; les textures du terrain sont retournées verticalement comme le fait le chargeur d'images.

import { execFile } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Tier } from '../../Scripts/echo2/AssetCatalog.ts';

export type Role = 'color' | 'normal' | 'rough' | 'arm';

export interface EncodeJob {
    source: string;
    target: string;
    role: Role;
    tier: Tier;
    flip: boolean;
}

/** Arguments `basisu` d'une texture selon son rôle et son palier. */
export function basisArgs(job: EncodeJob): string[] {
    const fine = job.tier !== '1k';
    const rdo = job.tier === '4k' ? '3' : '2';
    const etc1s = (space: string) => ['-etc1s', '-quality', '95', '-effort', '5', space];
    const uastc = (level: string, lambda: string, space: string) => [
        '-uastc',
        '-uastc_level',
        level,
        '-uastc_rdo_l',
        lambda,
        '-ktx2_zstandard_level',
        '18',
        space,
    ];
    const mode = {
        color: job.tier === '4k' ? uastc('2', '2', '-srgb') : etc1s('-srgb'),
        normal: [...uastc('2', rdo, '-linear'), '-normal_map'],
        rough: etc1s('-linear'),
        arm: fine ? uastc('1', rdo, '-linear') : etc1s('-linear'),
    }[job.role];
    return [
        '-ktx2',
        '-mipmap',
        ...mode,
        ...(job.flip ? ['-y_flip'] : []),
        '-file',
        job.source,
        '-output_file',
        job.target,
    ];
}

const upToDate = (job: EncodeJob, force: boolean) => {
    try {
        return !force && statSync(job.target).mtimeMs >= statSync(job.source).mtimeMs;
    } catch {
        return false;
    }
};

function run(job: EncodeJob): Promise<void> {
    mkdirSync(dirname(job.target), { recursive: true });
    return new Promise((resolve, reject) => {
        execFile('basisu', basisArgs(job), { maxBuffer: 64 * 1024 * 1024 }, (error, _out, err) => {
            if (error) reject(new Error(`basisu a échoué sur ${job.source} : ${err || error.message}`));
            else resolve();
        });
    });
}

/** Encode les tâches, `parallel` à la fois (basisu est déjà multitâche) ; renvoie le nombre de fichiers écrits. */
export async function encodeAll(jobs: readonly EncodeJob[], parallel: number, force: boolean): Promise<number> {
    const todo = jobs.filter((j) => !upToDate(j, force));
    let next = 0;
    let done = 0;
    const worker = async () => {
        while (next < todo.length) {
            const job = todo[next++]!;
            await run(job);
            done += 1;
            console.log(`  [${done}/${todo.length}] ${job.target.split('/wwwroot/')[1] ?? job.target}`);
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
    return todo.length;
}
