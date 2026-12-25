import { hash } from '../../shared/random.ts';
import { required } from '../../shared/required.ts';

// Family order matters: `act.variant % 4` features families 0-3 (12 numbered
// variants each); later entries are single, unnumbered props.
const palettes: Record<string, string[]> = {
    desert: [
        'DesertNeedle',
        'DesertShrine',
        'DesertBush',
        'DesertBanner',
        'DesertArch',
        'DesertCairn',
        'DuneGrass',
        'Cactus',
    ],
    canyon: ['CanyonButte', 'CanyonColumn', 'CanyonArch', 'CanyonStela', 'CanyonSpire', 'CanyonMesa', 'CanyonRib'],
    oasis: [
        'OasisPalm',
        'OasisCanopy',
        'OasisLantern',
        'OasisGarden',
        'Palm',
        'OasisReeds',
        'OasisFlower',
        'OasisStone',
    ],
    // Colonnade du silence, Terrasses d'argent, Aqueduc endormi, Cour des
    // lanternes (Veille des étoiles wraps to the colonnade), then rubble.
    ruins: [
        'DesertShrine',
        'CanyonColumn',
        'CanyonArch',
        'OasisLantern',
        'DesertArch',
        'DesertCairn',
        'CanyonRib',
        'OasisStone',
    ],
};

export const smallAssets = new Set([
    'DesertBush',
    'DuneGrass',
    'CanyonRib',
    'OasisGarden',
    'OasisFlower',
    'OasisReeds',
]);

// Authored top (asset units) of the large prop families, from scenery.glb.
export const PROP_TOPS: Record<string, number> = {
    DesertNeedle: 2.8,
    DesertShrine: 2.36,
    DesertArch: 2.95,
    DesertCairn: 1.49,
    DesertBanner: 2.6,
    Cactus: 2,
    CanyonButte: 2.8,
    CanyonColumn: 2.86,
    CanyonArch: 2.72,
    CanyonStela: 2.48,
    CanyonSpire: 4.5,
    CanyonMesa: 2.5,
    OasisPalm: 4.28,
    OasisCanopy: 3.14,
    OasisLantern: 2.2,
    OasisStone: 0.32,
    Palm: 3.44,
};
// A prop that would have to shrink below this to clear the deck is left out.
export const PROP_MIN_FIT = 0.55;

export function choice(act: { kind: string; variant: number }, index: number) {
    // Each act has a recognizable composition, while its individual props vary.
    const palette = palettes[act.kind] ?? required(palettes['desert'], 'palettes.desert');
    const featured = act.variant % 4;
    const family = hash(index, 2) < 0.43 ? featured : Math.floor(hash(index, 3) * palette.length);
    const base = required(palette[family], 'palette[family]');
    return family < 4 ? `${base}_${String(Math.floor(hash(index, 7) * 12)).padStart(2, '0')}` : base;
}
