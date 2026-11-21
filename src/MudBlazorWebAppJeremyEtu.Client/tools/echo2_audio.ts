// Fabrique les sons d'Echo v2 (wwwroot/assets/echo2/audio/) : chaque son de la banque (Scripts/echo2/SoundBank.ts)
// est synthétisé ou tiré d'un enregistrement CC0 de Kenney (recettes : tools/echo2-audio/), normalisé, refermé sans
// couture s'il boucle, puis encodé en Opus (.ogg) et en AAC (.m4a, repli pour Safari). Écrit aussi SOURCE.md (origine
// et licence de chaque son). Reproductible : mêmes graines, mêmes sons.
//
// Lancer :  node tools/echo2_audio.ts            (tout)      node tools/echo2_audio.ts shard dew   (quelques sons)
// Requis :  ffmpeg (libopus, et aac_at sur macOS ou l'encodeur aac), unzip. Les paquets Kenney sont téléchargés
// une fois dans $ECHO2_KENNEY (par défaut : dossier temporaire du système, echo2-kenney/).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOUNDS, SOUND_IDS, type SoundId } from '../Scripts/echo2/SoundBank.ts';
import { loopify, peakOf, rmsOf, rng, scale, SR, wav, type Sig } from './echo2-audio/dsp.ts';
import { AMBIENCE } from './echo2-audio/recipes-ambience.ts';
import { MOVES, type Recipe } from './echo2-audio/recipes-moves.ts';
import { REWARDS } from './echo2-audio/recipes-rewards.ts';
import { WEATHER } from './echo2-audio/recipes-weather.ts';
import { WORLD } from './echo2-audio/recipes-world.ts';

const OUT = fileURLToPath(new URL('../wwwroot/assets/echo2/audio/', import.meta.url));
const CACHE = process.env['ECHO2_KENNEY'] ?? join(tmpdir(), 'echo2-kenney');
const PACKS = ['impact-sounds'];
const AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const RECIPES: Record<string, Recipe> = { ...MOVES, ...WORLD, ...REWARDS, ...AMBIENCE, ...WEATHER };

/** Télécharge un paquet Kenney (page, lien signé, archive) et le décompresse dans son propre dossier. */
async function fetchPack(pack: string): Promise<void> {
    const dir = join(CACHE, pack);
    if (existsSync(dir)) return;
    const page = `https://kenney.nl/assets/${pack}`;
    const first = await fetch(page, { headers: { 'User-Agent': AGENT } });
    const cookie = first.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
    const id = Buffer.from(`assets/${pack}`).toString('hex');
    const link = await fetch(`https://kenney.nl/download-link/${id}`, {
        headers: { 'User-Agent': AGENT, Referer: page, Cookie: cookie },
    });
    const { url } = (await link.json()) as { url: string };
    const zip = await fetch(url, { headers: { 'User-Agent': AGENT, Cookie: cookie } });
    mkdirSync(CACHE, { recursive: true });
    const file = join(CACHE, `${pack}.zip`);
    writeFileSync(file, Buffer.from(await zip.arrayBuffer()));
    mkdirSync(dir);
    execFileSync('unzip', ['-q', '-o', file, '-d', dir]);
    console.log(`Kenney : ${pack} téléchargé`);
}

/** Un fichier Kenney décodé en mono 48 kHz (flottants). */
function kenney(file: string): Sig {
    const path = join(CACHE, file);
    if (!existsSync(path)) throw new Error(`fichier Kenney absent : ${path}`);
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], {
        maxBuffer: 64 << 20,
    });
    return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4).slice();
}

function hash(text: string): number {
    let h = 7;
    for (let i = 0; i < text.length; i += 1) h = (Math.imul(h, 31) + text.charCodeAt(i)) >>> 0;
    return h;
}

/** Niveau : crête à -1 dBFS pour un son bref ; lits d'ambiance à -20 dBFS efficaces (crête plafonnée). */
function level(channels: Sig[], loop: boolean): Sig[] {
    if (!loop) {
        const p = Math.max(...channels.map(peakOf));
        return channels.map((c) => scale(c, p > 0 ? 0.891 / p : 1));
    }
    const rms = Math.max(...channels.map(rmsOf));
    const g = Math.min(0.1 / Math.max(rms, 1e-9), 0.891 / Math.max(...channels.map(peakOf)));
    return channels.map((c) => scale(c, g));
}

function encoder(): string {
    const list = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
    return list.includes('aac_at') ? 'aac_at' : 'aac';
}

function encode(name: string, channels: Sig[], work: string, aac: string) {
    const input = join(work, `${name}.wav`);
    writeFileSync(input, wav(channels));
    const stereo = channels.length > 1;
    // Sortie identique d'une exécution à l'autre : ni horodatage ni numéro de flux au hasard.
    const base = [
        '-v',
        'error',
        '-y',
        '-i',
        input,
        '-fflags',
        '+bitexact',
        '-flags:a',
        '+bitexact',
        '-map_metadata',
        '-1',
    ];
    execFileSync('ffmpeg', [
        ...base,
        '-c:a',
        'libopus',
        '-b:a',
        stereo ? '80k' : '48k',
        '-serial_offset',
        '1',
        join(OUT, `${name}.ogg`),
    ]);
    execFileSync('ffmpeg', [...base, '-c:a', aac, '-b:a', stereo ? '128k' : '80k', join(OUT, `${name}.m4a`)]);
}

function render(id: SoundId, work: string, aac: string): void {
    const def = SOUNDS[id];
    const recipe = RECIPES[id];
    if (!recipe) throw new Error(`pas de recette pour ${id}`);
    for (let n = 0; n < def.variants; n += 1) {
        const made = recipe.make(n, rng(hash(id) + n * 7919), kenney);
        const loop = def.loop === true;
        let channels = Array.isArray(made) ? made : [made];
        if (loop) channels = channels.map((c) => loopify(c, 0.5));
        channels = level(channels, loop);
        encode(`${id}-${n}`, channels, work, aac);
    }
}

function sourceMarkdown(): string {
    const rows = SOUND_IDS.map((id) => `| \`${id}\` | ${SOUNDS[id].variants} | ${RECIPES[id]!.origin} |`);
    return `# Sons d'Echo v2 — origine et licence

Fabriqués par \`node tools/echo2_audio.ts\` (recettes : \`tools/echo2-audio/\`), d'après la banque
\`Scripts/echo2/SoundBank.ts\`. Chaque son existe en Opus (\`.ogg\`, lu par Chrome, Firefox, Edge et Safari récent) et
en AAC (\`.m4a\`, repli pour Safari ancien) ; \`<id>-<n>\` est la prise n° n.

- **Synthèse originale** : sons calculés par nos recettes (bruits filtrés, bulles, partiels de verre, de cloche et de
  bois, réverbération ; pluie, tonnerre, gouttes et flaques dans \`recipes-weather.ts\`), créés pour ce jeu ; domaine
  public (CC0), comme le reste d'Echo v2. Aucun son d'un autre projet n'est repris.
- **Kenney** (kenney.nl), paquet « Impact Sounds » : licence Creative Commons Zero (CC0,
  domaine public, https://creativecommons.org/publicdomain/zero/1.0/) ; crédit facultatif, donné ici : merci Kenney.
  Les fichiers d'origine sont retouchés (hauteur, filtre, couches synthétisées) comme indiqué.

| Son | Prises | Origine |
| --- | ---: | --- |
${rows.join('\n')}
`;
}

async function main() {
    const only = process.argv.slice(2) as SoundId[];
    for (const id of only) if (!(id in SOUNDS)) throw new Error(`son inconnu : ${id}`);
    for (const pack of PACKS) await fetchPack(pack);
    mkdirSync(OUT, { recursive: true });
    const work = mkdtempSync(join(tmpdir(), 'echo2-audio-'));
    const aac = encoder();
    try {
        for (const id of only.length ? only : SOUND_IDS) {
            const t = performance.now();
            render(id, work, aac);
            console.log(`${id} (${SOUNDS[id].variants}) : ${Math.round(performance.now() - t)} ms`);
        }
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
    writeFileSync(join(OUT, 'SOURCE.md'), sourceMarkdown());
    const sizes = readdirSync(OUT).map((f) => [f, statSync(join(OUT, f)).size] as const);
    const total = (ext: string) => sizes.filter(([f]) => f.endsWith(ext)).reduce((s, [, b]) => s + b, 0) / 1e6;
    console.log(`Opus ${total('.ogg').toFixed(2)} Mo, AAC ${total('.m4a').toFixed(2)} Mo`);
}

await main();
