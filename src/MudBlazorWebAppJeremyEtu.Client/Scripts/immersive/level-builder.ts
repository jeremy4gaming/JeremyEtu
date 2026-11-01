// Construction du niveau Immersive : objets authored, défis générés selon la durée, pièces et décor.
// Fonction pure : renvoie les données des objets et les groupes Three.js ; le jeu les ajoute à la scène.

import * as THREE from 'three';
import { addDurationExtensionGameplay, addDurationExtensionGround } from './level-builder/extension.ts';
import { addBigCoins, addFinishGate, addThemeScenery } from './level-builder/scenery.ts';
import type { LayoutContext, LayoutEntry, LevelData, VisualProfile } from './level-builder/types.ts';

export type {
    LayoutContext,
    LayoutEntry,
    LevelData,
    LevelObjectData,
    Pit,
    VisualProfile,
} from './level-builder/types.ts';
export { levelPlayLength } from './level-builder/measure.ts';

export function buildLevelLayout(
    level: LevelData,
    {
        levelId,
        visual,
        accent,
        quality,
        collected,
    }: { levelId: string; visual: VisualProfile; accent: string; quality: string; collected: Set<string> }
) {
    const entries: LayoutEntry[] = [];
    const ctx: LayoutContext = {
        level,
        levelId,
        visual,
        accent,
        quality,
        collected,
        add: (object, hidden = false) => entries.push({ object, hidden }),
    };

    const sortedObjects = [...level.objects].sort((left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0));
    for (const object of sortedObjects) {
        ctx.add(object);
    }

    addDurationExtensionGround(ctx);
    addDurationExtensionGameplay(ctx);
    addBigCoins(ctx);
    const scenery = addThemeScenery(ctx);
    const finishGate = addFinishGate(ctx);

    return { objects: entries, scenery, finishGate, fog: new THREE.FogExp2(visual.fog, 0.018) };
}
