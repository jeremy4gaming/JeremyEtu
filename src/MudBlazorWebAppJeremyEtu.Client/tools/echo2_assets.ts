// Bibliothèque de ressources AAA d'Echo v2 : télécharge les sources CC0 (Poly Haven) du catalogue
// (Scripts/echo2/AssetCatalog.ts), produit les paliers 4K / 2K / 1K en KTX2, les niveaux de détail des modèles, les
// manifestes lus par le jeu et le `.gitignore` du 4K. Seules les ressources `core` (utilisées par le jeu) vont dans
// wwwroot ; le reste du catalogue encodé attend dans `.cache/echo2-assets/built/` (non versionné, voir split.ts).
//
// Usage : node tools/echo2_assets.ts [tex|sky|models|ruins|manifest|all] [--tiers 1k,2k,4k] [--only id,id]
//                                     [--core] [--force] [--parallel 2]
//   --core : seulement ce qu'utilise le jeu. Prérequis : `brew install basis_universal` (encodeur KTX2).
// Sorties : wwwroot/assets/echo2/lib/ (voir AssetCatalog.ts) ; sources en cache dans .cache/echo2-assets/.

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { MODELS, SKIES, TEXTURES, type Tier, skyPath, texturePath } from '../Scripts/echo2/AssetCatalog.ts';
import { encodeAll, type EncodeJob } from './echo2-assets/encode.ts';
import { writeManifests } from './echo2-assets/manifest.ts';
import { buildModel } from './echo2-assets/models.ts';
import {
    CACHE,
    RES,
    TEXTURE_MAPS,
    WWW,
    download,
    ensureCache,
    phFiles,
    pickHdr,
    pickImage,
} from './echo2-assets/polyhaven.ts';
import { buildRuins } from './echo2-assets/ruins.ts';
import { outRoot, syncCore } from './echo2-assets/split.ts';

const args = process.argv.slice(2);
const option = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
};
const command = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--')) ?? 'all';
const tiers = (option('--tiers') ?? '1k,2k,4k').split(',') as Tier[];
const only = option('--only')?.split(',');
const coreOnly = args.includes('--core');
const force = args.includes('--force');
const parallel = Number(option('--parallel') ?? 2);

const wanted = <A extends { id: string; core?: boolean }>(list: readonly A[]) =>
    list.filter((a) => (!only || only.includes(a.id)) && (!coreOnly || a.core));

async function textures(): Promise<void> {
    const jobs: EncodeJob[] = [];
    for (const t of wanted(TEXTURES)) {
        const files = await phFiles(t.id);
        for (const tier of tiers) {
            for (const [ph, map] of Object.entries(TEXTURE_MAPS)) {
                const source = join(CACHE, 'tex', t.id, tier, `${map}.jpg`);
                const target = join(outRoot(t.core), texturePath(t.id, map, tier));
                const fallback = join(WWW, texturePath(t.id, map, tier, 'jpg'));
                // Déjà encodée : la source brute n'est pas retéléchargée (le cache des sources peut être vidé).
                if (
                    !force &&
                    existsSync(target) &&
                    !existsSync(source) &&
                    (tier !== '1k' || !t.core || existsSync(fallback))
                )
                    continue;
                await download(pickImage(files, ph, RES[tier]!).url, source);
                const role = map === 'diff' ? 'color' : map === 'nor' ? 'normal' : 'rough';
                jobs.push({ source, target, role, tier, flip: true });
                // Repli sans transcodeur KTX2 : le JPG 1K (niveau actuel seulement, pour le poids du dépôt).
                if (tier === '1k' && t.core) copyFileSync(source, mkdirp(WWW, texturePath(t.id, map, tier, 'jpg')));
            }
        }
        console.log(`texture ${t.id} : sources prêtes`);
    }
    // Le niveau d'abord, puis le reste ; les paliers légers d'abord (le jeu est jouable plus tôt).
    const rank = (j: EncodeJob) => (j.tier === '1k' ? 0 : j.tier === '2k' ? 1 : 2);
    jobs.sort((a, b) => rank(a) - rank(b));
    console.log(`textures : ${await encodeAll(jobs, parallel, force)} fichiers encodés`);
}

function mkdirp(root: string, rel: string): string {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    return path;
}

async function skies(): Promise<void> {
    for (const s of wanted(SKIES)) {
        const files = await phFiles(s.id);
        for (const tier of tiers) {
            const target = mkdirp(outRoot(s.core), skyPath(s.id, tier));
            if (!existsSync(target) || force) await download(pickHdr(files, RES[tier]!).url, target);
        }
        console.log(`ciel ${s.id} : ${tiers.join(', ')}`);
    }
}

async function models(): Promise<void> {
    for (const m of wanted(MODELS).filter((x) => !x.generated)) await buildModel(m, tiers, parallel, force);
}

async function main(): Promise<void> {
    ensureCache();
    // Ce que le jeu utilise (`core`) dans le site, le reste du catalogue dans le cache (split.ts).
    const moved = syncCore();
    if (moved.promoted || moved.demoted)
        console.log(`bibliothèque : ${moved.promoted} promues, ${moved.demoted} renvoyées au cache`);
    if (command === 'tex' || command === 'all') await textures();
    if (command === 'sky' || command === 'all') await skies();
    if (command === 'models' || command === 'all') await models();
    if (command === 'ruins' || command === 'all') await buildRuins(tiers, parallel, force);
    writeManifests();
}

await main();
