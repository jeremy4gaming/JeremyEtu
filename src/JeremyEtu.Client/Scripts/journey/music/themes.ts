// The five themes, one for each landscape. All of them start with the same call: the tonic, its fifth, its octave.
import { beat, bass, type Part } from './parts.ts';
import type { Theme } from './theme.ts';
import { ARCHES } from './themes/arches.ts';
import { CLIFFS } from './themes/cliffs.ts';
import { DAWN } from './themes/dawn.ts';
import { DUNES } from './themes/dunes.ts';
import { GARDENS } from './themes/gardens.ts';

export const THEMES: readonly [Theme, ...Theme[]] = [DUNES, CLIFFS, GARDENS, ARCHES, DAWN];

/** A landscape without a theme of its own has that of the dunes. */
export const themeOf = (id: string) => THEMES.find((theme) => theme.id === id) ?? THEMES[0];

/** What the storm of a Libre run adds to any of them. Its tension, 1 or 2, takes the place of the level. */
export const STORM_PARTS: readonly Part[] = [
    bass('cellos.short', -4, 36, 'X.oX.oX.oX.o'),
    beat('bass-drum', -3, 'X.....', { from: 2 }),
    beat('tenor', -8, '..x..X', { from: 2 }),
];
