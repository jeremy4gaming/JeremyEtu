// Outils de pose du Royaume des Sources (sans rendu, déterministes) : chaque quartier (Kingdom*.ts) reçoit un « kit »
// qui pose ses boîtes sur le relief, ses éclats, ses cachettes, ses défis et courses, ses habitants, ses lanternes, et
// surtout ses Gouttes de Source (le grand objet de collection : objet `drop` + objectif du journal). Chaque Goutte est
// aussi notée dans `goals` (nature, quartier, comment l'obtenir) pour le plan, les tests et le journal.
// Mesures de Brin (Tuning.ts) : saut 2,26 (2,73 en course), rebord jusqu'à ~3,9, plané 6 c/s pour 2,6 c/s de chute.

import { heightAt, type Heightfield } from './Heightfield.ts';
import { living } from './Living.ts';
import type {
    Bloom,
    Cable,
    Current,
    District,
    Door,
    Dweller,
    Guardian,
    Objective,
    Point,
    Race,
    Rhythm,
    Switch,
    Updraft,
} from './MechanicTypes.ts';
import type { Cache, Checkpoint, Decor, Foe, Live, Look, Pickup, Solid, Trial, Water } from './Room.ts';

export type P3 = [number, number, number];

/** Nature d'un objectif (voir docs/echo/royaume-sources.md). */
export type Nature =
    | 'grande' // Grande Goutte (fil principal)
    | 'sommet' // sommet ou point de vue
    | 'defi' // défi chronométré (fleur et rosée)
    | 'course' // course contre la montre
    | 'doree' // cosse dorée
    | 'passage' // passage de plateformes
    | 'secret' // secret caché
    | 'maitrise' // rebords, saut mural, plané précis
    | 'quete' // quête d'un habitant
    | 'enigme' // interrupteurs et porte
    | 'gardien'; // le gardien

export interface Goal {
    id: string;
    title: string;
    nature: Nature;
    district: string;
    /** Où se trouve la Goutte (là où elle apparaît). */
    x: number;
    y: number;
    z: number;
    /** Index de la Goutte dans `pickups`. */
    pickup: number;
}

/** Tout ce qu'un quartier remplit. */
export interface Parts {
    field: Heightfield;
    solids: Solid[];
    water: Water[];
    pickups: Pickup[];
    decor: Decor[];
    foes: Foe[];
    caches: Cache[];
    trials: Trial[];
    lives: Live[];
    checkpoints: Checkpoint[];
    districts: District[];
    updrafts: Updraft[];
    cables: Cable[];
    blooms: Bloom[];
    currents: Current[];
    rhythms: Rhythm[];
    switches: Switch[];
    doors: Door[];
    races: Race[];
    dwellers: Dweller[];
    guardians: Guardian[];
    objectives: Objective[];
    goals: Goal[];
}

export function emptyParts(field: Heightfield): Parts {
    return {
        field,
        solids: [],
        water: [],
        pickups: [],
        decor: [],
        foes: [],
        caches: [],
        trials: [],
        lives: [],
        checkpoints: [],
        districts: [],
        updrafts: [],
        cables: [],
        blooms: [],
        currents: [],
        rhythms: [],
        switches: [],
        doors: [],
        races: [],
        dwellers: [],
        guardians: [],
        objectives: [],
        goals: [],
    };
}

/** Options d'une cosse ou d'une coque. */
export interface PodOptions {
    golden?: boolean;
    ring?: number;
    h?: number;
    w?: number;
}

/** Le kit d'un quartier (`district` : son nom, pour le journal). */
export function kit(p: Parts, district: string) {
    /** Hauteur du relief (la même que celle des collisions). */
    const g = (x: number, z: number) => heightAt(p.field, x, z);
    /** Le plus bas du relief sous un rectangle (pour ancrer une boîte posée au sol sans qu'elle flotte). */
    const low = (x0: number, x1: number, z0: number, z1: number) => {
        let m = Infinity;
        for (let i = 0; i <= 4; i += 1)
            for (let j = 0; j <= 4; j += 1) m = Math.min(m, g(x0 + ((x1 - x0) * i) / 4, z0 + ((z1 - z0) * j) / 4));
        return m;
    };
    /** Le plus haut du relief sous un rectangle (échantillons tous les ~1). */
    const high = (x0: number, x1: number, z0: number, z1: number) => {
        let m = -Infinity;
        const nx = Math.max(1, Math.ceil(x1 - x0));
        const nz = Math.max(1, Math.ceil(z1 - z0));
        for (let i = 0; i <= nx; i += 1)
            for (let j = 0; j <= nz; j += 1) m = Math.max(m, g(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz));
        return m;
    };
    const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, kind: Look = 'cliff') => {
        const b: Solid = { x: x0, y: y0, z: z0, w: x1 - x0, h: y1 - y0, d: z1 - z0, kind };
        p.solids.push(b);
        return b;
    };
    /** Un bloc centré en (x, z), de `w` × `d`, dont le dessus est en `top`, ancré dans le relief. */
    const post = (x: number, z: number, w: number, d: number, top: number, kind: Look = 'cliff') =>
        box(
            x - w / 2,
            x + w / 2,
            z - d / 2,
            z + d / 2,
            Math.min(top - 0.5, low(x - w / 2, x + w / 2, z - d / 2, z + d / 2) - 2),
            top,
            kind
        );
    /** Une corniche (dalle de 2,2 d'épaisseur, assez pour qu'on en saisisse le bord), dessus en `top`. */
    const slab = (x: number, z: number, w: number, d: number, top: number, kind: Look = 'cliff') =>
        box(x - w / 2, x + w / 2, z - d / 2, z + d / 2, top - 2.2, top, kind);
    /**
     * Un tablier (pont, passerelle) au moins à `top`, jamais sous le relief qu'il couvre (au pire une petite marche à
     * ses bouts) ; rend son dessus.
     */
    const deck = (x0: number, x1: number, z0: number, z1: number, top: number, kind: Look = 'branch') => {
        const y = Math.max(top, high(x0, x1, z0, z1) + 0.05);
        box(x0, x1, z0, z1, y - 0.8, y, kind);
        return y;
    };
    const shard = (x: number, y: number, z: number, extra: Partial<Pickup> = {}) =>
        p.pickups.push({ kind: 'shard', x, y, z, ...extra });
    /** Une ligne d'éclats de a à b, avec un arc de `lift` au milieu (la trajectoire d'un saut). */
    const arc = (a: P3, b: P3, n: number, lift = 0) => {
        for (let i = 0; i < n; i += 1) {
            const t = n === 1 ? 0.5 : i / (n - 1);
            shard(
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * lift,
                a[2] + (b[2] - a[2]) * t
            );
        }
    };
    /** Un ruban d'éclats posé sur le relief, le long d'une ligne brisée, tous les `every` cases (jamais sur l'eau). */
    const trail = (points: [number, number][], every = 3.5) => {
        for (let i = 1; i < points.length; i += 1) {
            const [ax, az] = points[i - 1]!;
            const [bx, bz] = points[i]!;
            const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / every));
            for (let k = i === 1 ? 0 : 1; k <= n; k += 1) {
                const x = ax + ((bx - ax) * k) / n;
                const z = az + ((bz - az) * k) / n;
                if (g(x, z) > 0.3) shard(x, g(x, z) + 0.6, z);
            }
        }
    };
    const ring = (x: number, y: number, z: number, r: number, n: number) => {
        for (let i = 0; i < n; i += 1) {
            const a = (i / n) * Math.PI * 2;
            shard(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
        }
    };
    const add = (type: string, x: number, y: number, z: number, extra: Partial<Decor> = {}) =>
        p.decor.push({ type, x, y, z, ...extra });
    /** Un objectif du journal et sa Goutte de Source. */
    const goal = (id: string, title: string, nature: Nature, at: P3, hint: string, extra: Partial<Pickup> = {}) => {
        if (p.objectives.some((o) => o.id === id)) throw new Error(`objectif en double : ${id}`);
        p.objectives.push({ id, title, district, hint });
        p.pickups.push({ kind: 'drop', x: at[0], y: at[1], z: at[2], objective: id, ...extra });
        p.goals.push({ id, title, nature, district, x: at[0], y: at[1], z: at[2], pickup: p.pickups.length - 1 });
    };
    /** Une Goutte posée là, à 0,9 au-dessus du point (x, y, z) (sol ou dessus d'une boîte). */
    const drop = (id: string, title: string, nature: Nature, x: number, y: number, z: number, hint: string) =>
        goal(id, title, nature, [x, y + 0.9, z], hint);
    /** Une cosse (fragile) ou une coque (dure) ; ce qu'elle cache jaillit en cercle autour d'elle. */
    const pod = (kind: 'husk' | 'shell', x: number, y: number, z: number, count: number, o: PodOptions = {}) => {
        const h = o.h ?? 0.9;
        const w = o.w ?? 1;
        const b: Solid = { x: x - w / 2, y, z: z - w / 2, w, h, d: w, kind, live: true };
        p.solids.push(b);
        const inside = p.caches.length;
        p.caches.push({ kind, x, y, z, solid: p.solids.length - 1, golden: !!o.golden });
        const r = o.ring ?? 1.25;
        for (let i = 0; i < count; i += 1) {
            const a = (i / count) * Math.PI * 2 + 0.4;
            shard(x + Math.cos(a) * r, y + 0.6, z + Math.sin(a) * r, { inside });
        }
        return inside;
    };
    const husk = (x: number, z: number, count = 3, y = g(x, z)) => pod('husk', x, y, z, count);
    const shell = (x: number, z: number, count = 3, o: PodOptions = {}, y = g(x, z)) => pod('shell', x, y, z, count, o);
    const bush = (x: number, z: number, loot = true, y = g(x, z)) => {
        const inside = p.caches.length;
        p.caches.push({ kind: 'bush', x, y, z });
        if (loot) shard(x + 1.1, y + 0.6, z, { inside });
    };
    /** Une cosse dorée qui cache une Goutte (elle en jaillit). */
    const golden = (
        id: string,
        title: string,
        x: number,
        z: number,
        hint: string,
        y = g(x, z),
        kind: 'husk' | 'shell' = 'husk'
    ) => {
        const inside = pod(kind, x, y, z, 4, {
            golden: true,
            h: kind === 'shell' ? 1.3 : 0.9,
            w: kind === 'shell' ? 1.3 : 1,
        });
        goal(id, title, 'doree', [x, y + 1, z], hint, { inside });
    };
    /** Un défi : la fleur, ses éclats de rosée (dans l'ordre), et la Goutte qui apparaît au succès. */
    const trial = (
        id: string,
        title: string,
        nature: Nature,
        flower: P3,
        time: number,
        dew: P3[],
        prize: P3,
        hint: string
    ) => {
        const k = p.trials.length;
        p.trials.push({ x: flower[0], y: flower[1], z: flower[2], time });
        for (const [x, y, z] of dew) p.pickups.push({ kind: 'dew', x, y, z, trial: k });
        goal(id, title, nature, prize, hint, { after: `trial:${k}` });
    };
    /** Une course : borne de départ, cercle d'arrivée, temps ; la Goutte apparaît à l'arrivée. */
    const race = (id: string, title: string, start: P3, finish: P3, time: number, hint: string) => {
        const n = p.races.length;
        p.races.push({ name: title, start: pt(start), finish: { ...pt(finish), radius: 2.5 }, time });
        goal(id, title, 'course', [finish[0], finish[1] + 1.2, finish[2]], hint, { after: `race:${n}` });
    };
    /** Un habitant ; s'il a une quête, sa Goutte apparaît près de lui quand elle est finie. */
    const dweller = (d: Dweller, goalTitle?: string, hint = '') => {
        p.dwellers.push(d);
        if (d.quest && goalTitle)
            goal(
                `quete-${d.id}`,
                goalTitle,
                'quete',
                [d.x + Math.sin(d.yaw) * 1.6, d.y + 1, d.z + Math.cos(d.yaw) * 1.6],
                hint,
                {
                    after: `quest:${d.id}`,
                }
            );
    };
    /** Un objet de quête à rapporter. */
    const item = (name: string, x: number, y: number, z: number) =>
        p.pickups.push({ kind: 'item', item: name, x, y, z });
    /** Champignon-tremplin (dessus à `y` + 1) ; posé au sol s'il n'a pas de `y`, sinon sur une plate-forme. */
    const mushroom = (x: number, z: number, bounce: number, y?: number, size = 2.2) => {
        const h = size / 2;
        const y0 = y === undefined ? low(x - h, x + h, z - h, z + h) - 1 : y - 1;
        const b = box(x - h, x + h, z - h, z + h, y0, (y ?? g(x, z)) + 1, 'mushroom');
        b.bounce = bounce;
        return b;
    };
    const live = (b: Solid, l: Omit<Live, 'solid' | 'home'>) => p.lives.push(living(p.solids, b, l));
    /** Plateforme rythmée (comme `rhythmic()` de Realm.ts) : la boîte, marquée vivante, et son rythme. */
    const rhythm = (b: Solid, r: Omit<Rhythm, 'solid' | 'home'>) => {
        b.live = true;
        p.solids.push(b);
        p.rhythms.push({ ...r, solid: p.solids.length - 1, home: { x: b.x, y: b.y, z: b.z } });
    };
    /** Porte (comme `doorway()` de Realm.ts) : elle monte de sa hauteur quand le groupe est résolu. */
    const door = (b: Solid, group: number) => {
        b.live = true;
        p.solids.push(b);
        p.doors.push({ solid: p.solids.length - 1, group, lift: b.h, home: { x: b.x, y: b.y, z: b.z } });
    };
    const foe = (x: number, z: number, axis: 'x' | 'z', range: number, y = g(x, z)) =>
        p.foes.push({ x, y, z, axis, range });
    /** Une lanterne : jalon (relève, voyage rapide) et son luminaire à côté. */
    const lantern = (name: string, x: number, z: number, yaw: number, y = g(x, z)) => {
        p.checkpoints.push({ x, y, z, yaw, name });
        add('lantern', x + 1.9, y, z);
    };
    return {
        g,
        low,
        high,
        box,
        deck,
        post,
        slab,
        shard,
        arc,
        trail,
        ring,
        add,
        drop,
        goal,
        husk,
        shell,
        bush,
        golden,
        trial,
        race,
        dweller,
        item,
        mushroom,
        live,
        rhythm,
        door,
        foe,
        lantern,
        p,
    };
}

export type Kit = ReturnType<typeof kit>;

const pt = ([x, y, z]: P3): Point => ({ x, y, z });

/**
 * Un escalier de corniches en spirale autour de (cx, cz) : dalles de `size` × `size`, espacées de `gap` (bord à bord) sur
 * un cercle de rayon `radius`, à partir de l'angle `a0` (sens `turn` = ±1). La première est à `rise` au-dessus du sol
 * sous elle (ou à `y0`) ; la dernière à `rise` sous `top` (le dessus du pilier), la montée étant resserrée pour tomber
 * juste. Renvoie les centres des dessus (un éclat au-dessus d'une marche sur deux).
 */
export function spiral(
    k: Kit,
    o: {
        cx: number;
        cz: number;
        radius: number;
        top: number;
        rise: number;
        a0: number;
        y0?: number;
        size?: number;
        gap?: number;
        turn?: 1 | -1;
        kind?: Look;
    }
): P3[] {
    const size = o.size ?? 3;
    const da = 2 * Math.asin(Math.min(1, (size + (o.gap ?? 1.2)) / (2 * o.radius))) * (o.turn ?? 1);
    const place = (i: number): [number, number] => [
        o.cx + Math.cos(o.a0 + da * i) * o.radius,
        o.cz + Math.sin(o.a0 + da * i) * o.radius,
    ];
    const [fx, fz] = place(0);
    const h = size / 2;
    const y0 = o.y0 ?? k.low(fx - h, fx + h, fz - h, fz + h) + o.rise;
    const last = o.top - o.rise;
    const steps = Math.max(1, Math.ceil((last - y0) / o.rise - 1e-6) + 1);
    const rise = steps > 1 ? (last - y0) / (steps - 1) : 0;
    const tops: P3[] = [];
    for (let i = 0; i < steps; i += 1) {
        const [x, z] = place(i);
        const y = y0 + rise * i;
        k.slab(x, z, size, size, y, o.kind ?? 'cliff');
        if (i % 2 === 1) k.shard(x, y + 0.7, z);
        tops.push([x, y, z]);
    }
    return tops;
}
