// Brin sur le relief (champs de hauteurs, Heightfield.ts) : pentes marchables jusqu'à 45° (on y court comme sur le
// plat, on colle au sol en descendant, on s'y pose en retombant), au-delà un mur pour qui avance contre la pente et une
// glissade pour qui s'y pose. Le relief est lu sous le centre de Brin (et au bord avant de son corps pour les murs) :
// un champ de hauteurs ne se traverse jamais, quelle que soit la vitesse. Pur, sans rendu.

import { fieldAt, normalAt, terrainHeight, WALKABLE_NY, type Normal } from './Heightfield.ts';
import type { Room } from './Room.ts';
import { RADIUS, type State } from './Types.ts';

/** Coincé au creux de deux pentes raides plus de ce temps (s), presque immobile : Brin est considéré posé. */
const STUCK_TIME = 0.4;
/** Tolérance de pénétration (cases) avant qu'une pente raide n'arrête Brin. */
const TOLERANCE = 0.02;

const n: Normal = { x: 0, y: 1, z: 0 };

/** Normale du relief le plus haut en (x, z) (écrite dans `out`) ; vers le haut s'il n'y en a pas. */
export function reliefNormal(room: Room, x: number, z: number, out: Normal = n): Normal {
    const f = fieldAt(room.terrain, x, z);
    if (!f) {
        out.x = 0;
        out.y = 1;
        out.z = 0;
        return out;
    }
    return normalAt(f, x, z, out);
}

/** Pente marchable en (x, z) ? */
export const walkable = (room: Room, x: number, z: number) => reliefNormal(room, x, z).y >= WALKABLE_NY;

/**
 * Après un déplacement horizontal de `delta` selon `axis` : si le bord avant du corps entre dans une pente trop raide,
 * le pas est annulé sur cet axe (un mur). Les pentes marchables laissent passer (le pas vertical relève Brin).
 */
export function reliefAxis(s: State, room: Room, axis: 'x' | 'z', delta: number): void {
    if (!room.terrain || delta === 0) return;
    const lead = delta > 0 ? RADIUS : -RADIUS;
    const px = axis === 'x' ? s.x + lead : s.x;
    const pz = axis === 'z' ? s.z + lead : s.z;
    const ahead = terrainHeight(room.terrain, px, pz);
    if (!(ahead > s.y + TOLERANCE) || reliefNormal(room, px, pz).y >= WALKABLE_NY) return;
    // Raide : un mur. Seulement si Brin s'y enfonce davantage (on peut toujours s'en écarter).
    const here = terrainHeight(room.terrain, axis === 'x' ? px - delta : px, axis === 'z' ? pz - delta : pz);
    if (ahead <= here) return;
    s[axis] -= delta;
    if (axis === 'x') s.vx = 0;
    else s.vz = 0;
}

/**
 * Résultat du pas vertical sur le relief : rien ; retombé sur une pente marchable (`land`) ; collé au sol en
 * descendant (`floor`) ; relevé sans se poser pendant un saut (`lift`) ; sur une pente trop raide, il glisse (`slip`).
 */
export type Contact = 'none' | 'land' | 'floor' | 'lift' | 'slip';

/**
 * Pas vertical sur le relief, après celui des boîtes. `snap` : Brin était au sol et n'a pas d'autre appui (il peut
 * coller à une pente qui descend jusqu'à `snap` sous ses pieds). Ajuste `s.y` (et la vitesse, en glissade).
 */
export function reliefVertical(s: State, room: Room, snap: number, dt: number): Contact {
    if (!room.terrain) return 'none';
    const g = terrainHeight(room.terrain, s.x, s.z);
    if (!Number.isFinite(g)) return 'none';
    if (s.y > g) {
        s.realm.slip = 0;
        if (snap <= 0 || s.y - g > snap || reliefNormal(room, s.x, s.z).y < WALKABLE_NY) return 'none';
        s.y = g;
        return 'floor';
    }
    s.y = g;
    const normal = reliefNormal(room, s.x, s.z);
    if (normal.y >= WALKABLE_NY) {
        s.realm.slip = 0;
        return s.vy > 0 ? 'lift' : 'land';
    }
    return slip(s, normal, dt);
}

/** Glissade sur une pente raide : la vitesse perd sa part qui entre dans la pente. */
function slip(s: State, normal: Normal, dt: number): Contact {
    const into = s.vx * normal.x + s.vy * normal.y + s.vz * normal.z;
    if (into < 0) {
        s.vx -= into * normal.x;
        s.vy -= into * normal.y;
        s.vz -= into * normal.z;
    }
    s.realm.slip += dt;
    // Coincé au fond d'un creux raide : on le pose (il peut sauter pour en sortir).
    if (s.realm.slip > STUCK_TIME && Math.hypot(s.vx, s.vy, s.vz) < 0.6) {
        s.realm.slip = 0;
        return 'land';
    }
    return 'slip';
}
