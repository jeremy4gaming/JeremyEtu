// Manifestes de la bibliothèque d'Echo v2 et partage versionné / local :
//   - `lib/manifest-<palier>.json` (versionné) : fichiers présents dans le dépôt ;
//   - `lib/local-<palier>.json` (non versionné) : fichiers lourds produits sur la machine par l'outil ;
//   - `lib/.gitignore` : plus rien de lourd (décision du 21/11/2026 : tous les paliers, 4K compris, sont versionnés
//     dans git ; le site ne contient que ce qu'utilise le jeu, le reste du catalogue est dans le cache, voir split.ts).
// Le jeu lit les deux manifestes de son palier et retombe sur le palier inférieur pour ce qui manque (Assets.ts).

import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { LIB, MODELS, SKIES, TEXTURES, TIERS, type Tier } from '../../Scripts/echo2/AssetCatalog.ts';
import { WWW } from './polyhaven.ts';
import { BUILT } from './split.ts';

const ROOT = join(WWW, LIB);

function walk(dir: string): string[] {
    try {
        return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
            e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
        );
    } catch {
        return [];
    }
}

/** Palier d'un fichier de la bibliothèque (ou `null` : commun à tous, comme la géométrie des modèles). */
export function tierOf(rel: string): Tier | null {
    const m = /\/(1k|2k|4k)\/|_(1k|2k|4k)\.hdr$/.exec(rel);
    return (m?.[1] ?? m?.[2] ?? null) as Tier | null;
}

/**
 * Un fichier du site est versionné sauf en 4K (le site ne contient que ce qu'utilise le jeu : split.ts). Le 4K est
 * produit sur la machine (ou récupéré par Git LFS / téléchargement : docs/echo/ressources.md).
 */
export function isVersioned(_rel: string): boolean {
    return true; // tout est versionné, 4K compris
}

const mb = (n: number) => `${(n / 1048576).toFixed(1)} Mo`;

export function writeManifests(): void {
    const files = walk(ROOT)
        .map((p) => relative(WWW, p))
        .filter((rel) => !/manifest-|local-|\.gitignore$|\.part$|SOURCE\.md$/.test(rel));
    const ignored: string[] = [];
    for (const tier of TIERS) {
        const mine = files.filter((rel) => tierOf(rel) === tier || (tier === '1k' && tierOf(rel) === null));
        const kept = mine.filter(isVersioned).sort();
        const local = mine.filter((rel) => !isVersioned(rel)).sort();
        ignored.push(...local);
        writeFileSync(join(ROOT, `manifest-${tier}.json`), `${JSON.stringify(kept, null, 1)}\n`);
        writeFileSync(join(ROOT, `local-${tier}.json`), `${JSON.stringify(local, null, 1)}\n`);
        const size = (list: string[]) => list.reduce((s, rel) => s + statSync(join(WWW, rel)).size, 0);
        console.log(
            `${tier} : ${kept.length} fichiers versionnés (${mb(size(kept))}), ${local.length} locaux (${mb(size(local))})`
        );
    }
    const lines = [
        '# Fichiers lourds de la bibliothèque, produits par tools/echo2_assets.ts (non versionnés).',
        'local-*.json',
        ...ignored.map((rel) => `/${relative(LIB, rel)}`),
    ];
    writeFileSync(join(ROOT, '.gitignore'), `${lines.join('\n')}\n`);
    writeSource(
        files,
        walk(join(BUILT, LIB)).map((p) => relative(BUILT, p))
    );
}

/** `lib/SOURCE.md` : origine, licence et paliers présents de chaque ressource. */
function writeSource(files: readonly string[], cached: readonly string[]): void {
    const tiersOf = (needle: string) => {
        const of = (list: readonly string[]) =>
            TIERS.filter((t) => list.some((f) => f.includes(needle) && tierOf(f) === t));
        const site = of(files);
        const cache = of(cached);
        if (site.length) return `jeu : ${site.join(', ')}`;
        return cache.length ? `cache : ${cache.join(', ')}` : 'à produire';
    };
    const ph = (id: string) => `[${id}](https://polyhaven.com/a/${id})`;
    const out = [
        '# Bibliothèque de ressources d’Echo v2 — origine et licences',
        '',
        'Produite par `tools/echo2_assets.ts` à partir de `Scripts/echo2/AssetCatalog.ts` (catalogue complet et usage :',
        '`docs/echo/ressources.md`). Sources : Poly Haven (https://polyhaven.com), licence **CC0** (domaine public,',
        'https://polyhaven.com/license), sans attribution obligatoire — citées ici par courtoisie ; pièces de ruines',
        'générées par nos outils (`tools/echo2-assets/ruins.ts`, formes originales). Aucun élément d’un jeu existant.',
        '« jeu » : présent dans le site (utilisé par le jeu, 4K non versionné) ; « cache » : encodé dans',
        '`.cache/echo2-assets/built/`, à promouvoir en le marquant `core` dans le catalogue.',
        '',
        '## Textures PBR (couleur, normales OpenGL, rugosité ; KTX2)',
        '',
        '| Texture | Famille | Paliers |',
        '| --- | --- | --- |',
        ...TEXTURES.map((t) => `| ${ph(t.id)} | ${t.family} | ${tiersOf(`/tex/${t.id}/`)} |`),
        '',
        '## Ciels HDR (équirectangulaires, .hdr)',
        '',
        '| Ciel | Ambiance | Paliers |',
        '| --- | --- | --- |',
        ...SKIES.map((s) => `| ${ph(s.id)} | ${s.mood} | ${tiersOf(`/sky/${s.id}_`)} |`),
        '',
        '## Modèles (géométrie en LOD meshopt ; textures KTX2 par palier)',
        '',
        '| Modèle | Famille | Origine | Textures |',
        '| --- | --- | --- | --- |',
        ...MODELS.map(
            (m) =>
                `| ${m.generated ? m.id : ph(m.id)} | ${m.family} | ${m.generated ? 'généré (CC0, ce dépôt)' : 'Poly Haven, CC0'} | ${tiersOf(`/models/${m.id}/`)} |`
        ),
        '',
    ];
    writeFileSync(join(ROOT, 'SOURCE.md'), out.join('\n'));
}
