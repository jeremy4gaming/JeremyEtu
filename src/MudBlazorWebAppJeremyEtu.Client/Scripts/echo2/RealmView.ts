// Rendu du monde ouvert : le relief (Relief.ts) et toutes les mécaniques (RealmParts.ts, RealmProps.ts, habitants,
// gardien). Créé par View.ts pour toute salle qui en a ; mis à jour à chaque image (sans allocation).

import type * as THREE from 'three/webgpu';
import { createDwellers } from './DwellerView.ts';
import { createGuardians } from './GuardianView.ts';
import { createPbrLibrary, type PbrLibrary } from './Pbr.ts';
import {
    createBlooms,
    createCables,
    createCollectibles,
    createCurrents,
    createUpdrafts,
    type Part,
} from './RealmParts.ts';
import { createPuzzles, createRaces, createRhythms } from './RealmProps.ts';
import { createRelief, type ReliefView } from './Relief.ts';
import type { Room } from './Room.ts';
import type { State } from './Types.ts';

export interface RealmView {
    update(state: State, dt: number): void;
    dispose(): void;
}

const any = (list: readonly unknown[] | undefined) => !!list?.length;
const collectibles = (room: Room) => !!room.pickups?.some((p) => p.kind === 'drop' || p.kind === 'item');

/** Chaque partie du rendu, et quand la salle en a besoin. */
const PARTS: readonly [(room: Room) => boolean, (scene: THREE.Scene, room: Room) => Part][] = [
    [collectibles, createCollectibles],
    [(r) => any(r.blooms), createBlooms],
    [(r) => any(r.updrafts), createUpdrafts],
    [(r) => any(r.cables), createCables],
    [(r) => any(r.currents), createCurrents],
    [(r) => any(r.rhythms), createRhythms],
    [(r) => any(r.switches) || any(r.doors), createPuzzles],
    [(r) => any(r.races), createRaces],
    [(r) => any(r.dwellers), createDwellers],
    [(r) => any(r.guardians), createGuardians],
];

/** Une salle a-t-elle quelque chose du monde ouvert à montrer ? */
export const hasRealm = (room: Room) => any(room.terrain) || PARTS.some(([needs]) => needs(room));

export function createRealmView(scene: THREE.Scene, room: Room, renderer: THREE.WebGPURenderer): RealmView {
    let pbr: PbrLibrary | null = null;
    let relief: ReliefView | null = null;
    if (room.terrain?.length) {
        pbr = createPbrLibrary(renderer);
        relief = createRelief(scene, room.terrain, pbr);
    }
    const parts = PARTS.flatMap(([needs, build]) => (needs(room) ? [build(scene, room)] : []));
    let clock = 0;
    return {
        update(state, dt) {
            clock += dt;
            relief?.update();
            for (let i = 0; i < parts.length; i += 1) parts[i]!.update(state, dt, clock);
        },
        dispose() {
            for (const p of parts) p.dispose();
            relief?.dispose();
            pbr?.dispose();
        },
    };
}
