// Drapeaux de fonctionnalités et types de figures du catalogue.
import { deepFreeze } from './Freeze.ts';

// ---------------------------------------------------------------- flags
export const DEFAULT_FEATURES = deepFreeze({
    grind: true, // Chant de pierre (grind + cadence), mechanics.md §3.1
    grab: true, // Saisie + variété, mechanics.md §3.2
    glide: true, // Souffles + aile, mechanics.md §3.3
    obstacles: true, // Obstacles lisibles (Flow V2: rocks / pillars of the seeded terrain, obstacle:clear / :hit)
    reverse: true, // Flow V4: the V3 back flip (trick kind 'flip', direction 'back'), counted as kind 'reverse'
    voyage: true, // story mode (chapters, memories)
});

export type FeatureFlags = Record<string, boolean | undefined>;

export function resolveFeatures(
    overrides: Record<string, unknown> | null | undefined
): Readonly<typeof DEFAULT_FEATURES> {
    const features = { ...DEFAULT_FEATURES };
    if (overrides && typeof overrides === 'object') {
        for (const key of Object.keys(DEFAULT_FEATURES) as (keyof typeof DEFAULT_FEATURES)[]) {
            if (typeof overrides[key] === 'boolean') features[key] = overrides[key];
        }
    }
    return Object.freeze(features);
}

export function featuresAllow(
    requires: readonly string[] | null | undefined,
    features: FeatureFlags | null | undefined
) {
    if (!requires || requires.length === 0) return true;
    for (let i = 0; i < requires.length; i++) if (!features?.[requires[i]]) return false;
    return true;
}

// Trick definition widened by the director (vision.md): flip, grab, grind
// entered from the air, grind cadence. 'reverse' (« Contre-salto ») is the V3
// back flip: Simulation emits `trick {kind: 'flip', direction: 'back'}` and the
// reducer maps it to this kind (Progression.trickKindOf, Flow V4).
export const TRICK_KINDS = deepFreeze([
    { kind: 'flip', name: 'Salto', requires: [] },
    { kind: 'grab', name: 'Saisie', requires: ['grab'] },
    { kind: 'grind', name: 'Chant de pierre', requires: ['grind'] },
    { kind: 'cadence', name: 'Cadence', requires: ['grind'] },
    { kind: 'reverse', name: 'Salto arrière', requires: ['reverse'] },
]);

export function enabledTrickKinds(features: FeatureFlags | null | undefined) {
    return TRICK_KINDS.filter((entry) => featuresAllow(entry.requires, features)).map((entry) => entry.kind);
}
