import type { FoeSpec } from '../Foes.ts';
import type {
    CameraZone,
    ChaseZone,
    Door,
    Gate,
    Hazard,
    Level,
    Pickup,
    Platform,
    Room,
    Rope,
    Spring,
    Switch,
    Updraft,
    Water,
} from '../Simulation.ts';
import { arc, enemy, flightPath, ground, guide, ledge, plank, slope, snapToGround } from './Builders.ts';

// Composition « au curseur » : on avance de gauche à droite en posant du sol, des pentes, des creux et des parois,
// et l'on accroche le reste (ennemis, lianes, éclats) aux positions notées en chemin. C'est ce qui permet d'écrire
// un niveau dense, battement par battement, sans calculer chaque abscisse à la main.
//
// Vocabulaire :
//   flat(w)        sol plat à la hauteur courante
//   slopeTo(w, y)  pente jusqu'à la hauteur y (la hauteur courante devient y)
//   gap(w)         vide
//   dip(w, d)      creux : un sol d mètres plus bas, d'où l'on remonte (jamais une mort)
//   step(h)        la hauteur courante change de h sans avancer (marche ou muret)
//   wall(h, w)     paroi marquée de h mètres, à gravir en courant, puis w mètres de sol en haut
//   pool(w, d)     bassin : un fond d mètres plus bas, rempli d'eau jusqu'à `fill` sous le bord ; on nage, on ressort d'un bond
const GROUNDED = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien', 'semeur', 'pinceur', 'givreur']);

export interface DraftParts {
    platforms: Platform[];
    pickups: Pickup[];
    enemies: FoeSpec[];
    hazards: Hazard[];
    springs: Spring[];
    updrafts: Updraft[];
    ropes: Rope[];
    checkpoints: { x: number; y: number }[];
    events: Level['events'];
    cameras: CameraZone[];
    doors: Door[];
    rooms: Room[];
    switches: Switch[];
    gates: Gate[];
    chases: ChaseZone[];
    waters: Water[];
}

type Cycle = { on: number; off: number; phase?: number };

export function createDraft(startX = -8, startY = 0) {
    const parts: DraftParts = {
        platforms: [],
        pickups: [],
        enemies: [],
        hazards: [],
        springs: [],
        updrafts: [],
        ropes: [],
        checkpoints: [],
        events: [],
        cameras: [],
        doors: [],
        rooms: [],
        switches: [],
        gates: [],
        chases: [],
        waters: [],
    };
    let x = startX;
    let y = startY;
    let serial = 0;
    const trails: [number, number][] = [];
    const id = (prefix: string) => `${prefix}${serial++}`;
    const draft = {
        parts,
        get x() {
            return x;
        },
        get y() {
            return y;
        },
        // --- terrain ---
        flat(w: number, extra: Partial<Platform> = {}) {
            parts.platforms.push(ground(id('g'), x, w, y, extra));
            x += w;
            return draft;
        },
        slopeTo(w: number, to: number, extra: Partial<Platform> = {}) {
            parts.platforms.push(slope(id('s'), x, w, y, to, extra));
            x += w;
            y = to;
            return draft;
        },
        gap(w: number) {
            x += w;
            return draft;
        },
        dip(w: number, depth: number) {
            parts.platforms.push(ground(id('d'), x, w, y - depth));
            x += w;
            return draft;
        },
        step(h: number) {
            y += h;
            return draft;
        },
        wall(h: number, w: number) {
            y += h;
            parts.platforms.push(ground(id('w'), x, w, y, { runnable: true, face: h }));
            x += w;
            return draft;
        },
        pool(w: number, depth: number, fill = 0.7, flow?: Water['flow']) {
            const floor = y - depth;
            parts.platforms.push(ground(id('pool'), x, w, floor));
            parts.waters.push({ id: id('water'), x, y: floor, w, h: depth - fill, ...(flow ? { flow } : {}) });
            x += w;
            return draft;
        },
        // --- objets posés à une position absolue ---
        water(wx: number, wy: number, w: number, h: number, flow?: Water['flow']) {
            parts.waters.push({ id: id('water'), x: wx, y: wy, w, h, ...(flow ? { flow } : {}) });
            return draft;
        },
        // Jet au tempo (vapeur, flamme, éclair au sol) : posé au sol, il ne blesse que pendant `on`.
        jet(jx: number, cycle: Cycle, jy = y) {
            parts.hazards.push({ id: id('jet'), x: jx, y: jy, w: 1.2, h: 1, jet: cycle });
            return draft;
        },
        // Roue à aubes : `count` planches qui tournent autour de (cx, cy). Un ascenseur qui ne s'arrête jamais.
        wheel(cx: number, cy: number, r: number, period: number, count = 4, w = 2.6) {
            for (let index = 0; index < count; index++)
                parts.platforms.push({
                    ...plank(id('paddle'), cx - w / 2, cy, w),
                    orbit: { cx, cy, r, period, phase: (index / count) * Math.PI * 2 },
                });
            return draft;
        },
        // Planche qui n'existe que pendant `on` (éclairs, verre qui s'éteint).
        blink(px: number, top: number, w: number, cycle: Cycle) {
            parts.platforms.push(plank(id('blink'), px, top, w, { blink: cycle }));
            return draft;
        },
        // Vent : pousse de `push` m/s (signé) ; en rafales si `gust` est donné. Ne porte pas (lift nul).
        wind(ux: number, uy: number, w: number, h: number, push: number, gust?: Cycle) {
            parts.updrafts.push({ id: id('wind'), x: ux, y: uy, w, h, lift: 0, push, ...(gust ? { gust } : {}) });
            return draft;
        },
        lever(sx: number, name: string, sy = y) {
            parts.switches.push({ id: name, x: sx, y: sy, w: 1, h: 2 });
            return draft;
        },
        ledge(lx: number, ly: number, w: number, extra: Partial<Platform> = {}) {
            parts.platforms.push(ledge(id('l'), lx, ly, w, extra));
            return draft;
        },
        // Racine basse : un toit sous lequel on ne passe qu'en glissant ; on peut aussi sauter dessus.
        root(rx: number, w: number, clearance = 1.15) {
            parts.platforms.push({ ...plank(id('root'), rx, y + clearance + 0.6, w), kind: 'plank' });
            return draft;
        },
        plank(px: number, top: number, w: number, extra: Partial<Platform> = {}) {
            parts.platforms.push(plank(id('p'), px, top, w, extra));
            return draft;
        },
        foe(kind: string, fx: number, fy = y, extra: Partial<FoeSpec> = {}) {
            parts.enemies.push(enemy(id(kind === 'cage' ? 'cage-' : `${kind}-`), fx, fy, kind, extra));
            return draft;
        },
        thorn(hx: number) {
            parts.hazards.push({ id: id('thorn'), x: hx, y, w: 1.4, h: 0.55 });
            return draft;
        },
        spring(sx: number, power: number, sy = y) {
            parts.springs.push({ id: id('spring'), x: sx, y: sy, w: 1.4, power });
            return draft;
        },
        // Fleur-tremplin flottante : un petit rebord et son ressort, en l'air (jamais ramenée au sol par finish).
        bloom(bx: number, by: number, power: number, angle = 0) {
            parts.platforms.push(ledge(id('bloomleaf'), bx - 0.9, by, 1.8));
            parts.springs.push({ id: id('bloom'), x: bx, y: by, w: 1.5, power, ...(angle ? { angle } : {}) });
            return draft;
        },
        rope(rx: number, attachY: number, length: number) {
            parts.ropes.push({ id: id('rope'), x: rx, y: attachY, length });
            return draft;
        },
        updraft(ux: number, uy: number, w: number, h: number) {
            parts.updrafts.push({ id: id('draft'), x: ux, y: uy, w, h, lift: 26 });
            return draft;
        },
        pickup(kind: string, px: number, py: number, letter?: string) {
            parts.pickups.push({ id: id(`${kind}-`), x: px, y: py, kind, ...(letter ? { letter } : {}) });
            return draft;
        },
        // Arc d'éclats : au-dessus d'un saut, d'un rebond ou d'un balancier.
        arc(ax: number, ay: number, count: number, spacing = 0.9, lift = 1.2) {
            arc(parts.pickups, id('a'), ax, ay, count, spacing, lift);
            return draft;
        },
        flight(options: Parameters<typeof flightPath>[2]) {
            flightPath(parts.pickups, id('f'), options);
            return draft;
        },
        // Traînée d'éclats qui épouse le sol entre deux abscisses (posée à la fin, quand tout le terrain existe).
        trail(from: number, to: number) {
            trails.push([from, to]);
            return draft;
        },
        checkpoint(cx = x - 1.5) {
            parts.checkpoints.push({ x: cx, y });
            return draft;
        },
        event(text: string, hint: string, ex = x) {
            parts.events.push({ x: Math.max(0, ex), text, hint });
            return draft;
        },
        camera(zone: CameraZone) {
            parts.cameras.push(zone);
            return draft;
        },
        // Termine : traînées, ennemis posés au sol, jalons à la bonne hauteur.
        finish(): DraftParts {
            for (const [from, to] of trails)
                guide(parts.pickups, parts.platforms, id('t'), from, to, { step: 1.5, base: 1.1 });
            parts.enemies = parts.enemies.map((foe) =>
                GROUNDED.has(foe.kind) ? { ...foe, y: snapToGround(parts.platforms, foe.x, foe.y) } : foe
            );
            parts.checkpoints = parts.checkpoints.map((item) => ({
                x: item.x,
                y: snapToGround(parts.platforms, item.x, item.y),
            }));
            for (const hazard of parts.hazards)
                hazard.y = snapToGround(parts.platforms, hazard.x + hazard.w / 2, hazard.y);
            for (const lever of parts.switches) lever.y = snapToGround(parts.platforms, lever.x + lever.w / 2, lever.y);
            for (const spring of parts.springs)
                if (!spring.id.startsWith('bloom')) spring.y = snapToGround(parts.platforms, spring.x, spring.y);
            return parts;
        },
    };
    return draft;
}

export type Draft = ReturnType<typeof createDraft>;
