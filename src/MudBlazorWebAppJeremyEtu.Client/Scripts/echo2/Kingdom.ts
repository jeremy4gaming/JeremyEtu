// Le Royaume des Sources : premier royaume ouvert d'Echo v2 (≈ 600 × 600 cases), qui étend « Le Bois des Sources ».
// Un relief réel (KingdomRelief.ts), un point d'arrivée central (le Gué des Lanternes) et sept quartiers très
// différents, un fichier chacun : la Gorge de la Cascade, le Haut-Bois et son village perché, le Lac Miroir, les
// Ruines de la Source, les Prés Venteux, le Pic des Vents, les Grottes Lumineuses. Le fil principal (quatre Grandes
// Gouttes, l'énigme des vasques, le Grondebois, l'arche de la Source) et plus de 70 Gouttes de Source.
// Plan, objectifs et mesures : docs/echo/royaume-sources.md. Mécaniques : docs/echo/mecaniques.md.

import { heightAt, heightfieldFrom, type Heightfield } from './Heightfield.ts';
import { buildCanopy } from './KingdomCanopy.ts';
import { buildCaves } from './KingdomCaves.ts';
import { buildGorge } from './KingdomGorge.ts';
import { buildHub, HUB_DISTRICT, SPAWN } from './KingdomHub.ts';
import { emptyParts, kit, type Goal } from './KingdomKit.ts';
import { buildLake } from './KingdomLake.ts';
import { buildMeadow } from './KingdomMeadow.ts';
import { buildPeak } from './KingdomPeak.ts';
import { kingdomHeight, LOW_WATER, RELIEF } from './KingdomRelief.ts';
import { buildRuins, SOURCE } from './KingdomRuins.ts';
import { SITES } from './KingdomRelief.ts';
import type { Room, Water } from './Room.ts';

export const KINGDOM_TITLE = 'Le Royaume des Sources';

/** Côté des cases de la carte de l'eau basse. */
const WATER_CELL = 8;

/**
 * Les volumes de l'eau basse : des bandes de cases de 8 où le relief descend sous 0, fusionnées d'une rangée à l'autre
 * quand elles ont la même étendue (quelques dizaines de boîtes au lieu d'une nappe sur tout le royaume).
 */
function lowWater(field: Heightfield): Water[] {
    const wet = (cx: number, cz: number) => {
        for (let i = 0; i <= 4; i += 1)
            for (let j = 0; j <= 4; j += 1)
                if (
                    heightAt(field, field.x + (cx + i / 4) * WATER_CELL, field.z + (cz + j / 4) * WATER_CELL) <
                    LOW_WATER - 0.2
                )
                    return true;
        return false;
    };
    const cols = Math.floor(field.w / WATER_CELL);
    const rows = Math.floor(field.d / WATER_CELL);
    const open = new Map<string, Water>();
    const out: Water[] = [];
    for (let r = 0; r < rows; r += 1) {
        const runs = new Map<string, Water>();
        for (let c = 0; c < cols; c += 1) {
            if (!wet(c, r)) continue;
            const c0 = c;
            while (c + 1 < cols && wet(c + 1, r)) c += 1;
            const key = `${c0}:${c}`;
            const prev = open.get(key);
            if (prev) prev.d += WATER_CELL;
            const box = prev ?? {
                x: field.x + c0 * WATER_CELL,
                y: LOW_WATER - 14,
                z: field.z + r * WATER_CELL,
                w: (c - c0 + 1) * WATER_CELL,
                h: 14,
                d: WATER_CELL,
            };
            if (!prev) out.push(box);
            runs.set(key, box);
        }
        open.clear();
        for (const [k, v] of runs) open.set(k, v);
    }
    return out;
}

/** Le royaume et la liste de ses objectifs (une Goutte de Source chacun). */
export function buildKingdomPlan(): { room: Room; goals: Goal[] } {
    const field = heightfieldFrom(RELIEF, kingdomHeight);
    const p = emptyParts(field);
    // L'eau basse (rivière, lac, faille des grottes) : seulement là où le relief passe sous 0.
    p.water.push(...lowWater(field));
    // Les bords du monde : des murs invisibles derrière la couronne de montagnes.
    const e = 316;
    const wall = (x0: number, x1: number, z0: number, z1: number) =>
        p.solids.push({ x: x0, y: -20, z: z0, w: x1 - x0, h: 260, d: z1 - z0, kind: 'hidden' });
    wall(-e - 4, -e, -e, e);
    wall(e, e + 4, -e, e);
    wall(-e, e, -e - 4, -e);
    wall(-e, e, e, e + 4);
    buildHub(kit(p, HUB_DISTRICT));
    buildGorge(kit(p, 'La Gorge de la Cascade'));
    buildCanopy(kit(p, 'Le Haut-Bois'));
    buildLake(kit(p, 'Le Lac Miroir'));
    buildRuins(kit(p, 'Les Ruines de la Source'));
    buildMeadow(kit(p, 'Les Prés Venteux'));
    buildPeak(kit(p, 'Le Pic des Vents'));
    buildCaves(kit(p, 'Les Grottes Lumineuses'));
    const spawnY = kit(p, HUB_DISTRICT).g(SPAWN.x, SPAWN.z);
    const room: Room = {
        id: 'royaume-sources',
        solids: p.solids,
        terrain: [field],
        targets: [],
        pickups: p.pickups,
        water: p.water,
        foes: p.foes,
        caches: p.caches,
        trials: p.trials,
        lives: p.lives,
        checkpoints: p.checkpoints,
        districts: p.districts,
        updrafts: p.updrafts,
        cables: p.cables,
        blooms: p.blooms,
        currents: p.currents,
        rhythms: p.rhythms,
        switches: p.switches,
        doors: p.doors,
        races: p.races,
        dwellers: p.dwellers,
        guardians: p.guardians,
        objectives: p.objectives,
        goal: { x: SOURCE.x, y: SITES.sanctum.y, z: SOURCE.z, radius: 2 },
        decor: p.decor,
        corners: [{ title: KINGDOM_TITLE, hint: '', x: SPAWN.x, y: spawnY, z: SPAWN.z }],
        marks: [],
        spawn: { x: SPAWN.x, y: spawnY, z: SPAWN.z },
        killY: -20,
        theme: 'foret',
        title: KINGDOM_TITLE,
    };
    return { room, goals: p.goals };
}

export function buildKingdom(): Room {
    return buildKingdomPlan().room;
}
