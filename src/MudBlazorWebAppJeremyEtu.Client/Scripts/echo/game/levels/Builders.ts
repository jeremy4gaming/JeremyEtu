import type { FoeSpec } from '../Foes.ts';
import type { Pickup, Platform } from '../Simulation.ts';
import type { TrackStep } from './Types.ts';
import { PLAYER } from '../simulation/Tuning.ts';

// Authored, original layouts. XY collision surfaces are also the source of the
// visible terrain: no decorative island can pretend to be a different collider.
export const ground = (id: string, x: number, width: number, y = 0, extra: Partial<Platform> = {}): Platform => ({
    id,
    x,
    y: y - 8,
    w: width,
    h: 8,
    kind: 'ground',
    ...extra,
});
export const plank = (id: string, x: number, top: number, width: number, extra: Partial<Platform> = {}): Platform => ({
    id,
    x,
    y: top - 0.6,
    w: width,
    h: 0.6,
    kind: 'plank',
    ...extra,
});
export const ledge = (id: string, x: number, y: number, width: number, extra: Partial<Platform> = {}): Platform => ({
    id,
    x,
    y: y - 0.38,
    w: width,
    h: 0.38,
    kind: 'ledge',
    oneWay: true,
    ...extra,
});
const PATROL: Record<string, number> = {
    ronceur: 0.85,
    carapace: 0.7,
    tireur: 0,
    luciole: 2.2,
    gardien: 0,
    bourdon: 1.5,
    pinceur: 1.1,
    nuee: 3,
};
export const enemy = (id: string, x: number, y: number, kind = 'ronceur', extra: Partial<FoeSpec> = {}): FoeSpec => ({
    id,
    x,
    y,
    kind,
    patrol: PATROL[kind] ?? 0,
    ...extra,
});
// Donkey Kong / Rayman lesson: never a long flat. Long grounds are split into
// walkable hillocks (0.35 m steps, auto-stepped by collideX) with inner gaps so the
// route constantly rises, dips, jumps and climbs instead of running flat.
export function rolling(
    prefix: string,
    x: number,
    y: number,
    totalW: number,
    profile: number[] = [0, 0.35, 0],
    extra: Partial<Platform> = {}
) {
    const out: Platform[] = [];
    const w = totalW / profile.length;
    for (const [index, offset] of profile.entries())
        out.push(ground(`${prefix}-${index}`, x + index * w, w, y + offset, extra));
    return out;
}

export function platformTop(platform: { y: number; h: number; motion?: Platform['motion'] }, time = 0) {
    const motion = platform.motion;
    return (
        platform.y +
        platform.h +
        (motion ? Math.sin((time / motion.period) * Math.PI * 2 + motion.phase) * motion.amplitude : 0)
    );
}

// Hauteur du dessus d'une plateforme à l'abscisse x (pente comprise). À utiliser partout où l'on demande
// « où est le sol sous x » ; platformTop ne donne que le bord gauche.
export function surfaceAt(
    platform: { x: number; w: number; y: number; h: number; rise?: number; motion?: Platform['motion'] },
    x: number,
    time = 0
) {
    const t = Math.max(0, Math.min(1, (x - platform.x) / platform.w));
    return platformTop(platform, time) + (platform.rise ?? 0) * t;
}

// Sol en pente : `from` à gauche, `to` à droite. Pente maximale 0,6 (cf. lintLevel).
export const slope = (
    id: string,
    x: number,
    width: number,
    from: number,
    to: number,
    extra: Partial<Platform> = {}
): Platform => ground(id, x, width, from, { rise: to - from, ...extra });

function topAt(platforms: Platform[], x: number) {
    // Snap only onto real ground: roofs (planks) and ledges above must never
    // attract a grounded enemy, a hazard or a checkpoint.
    let top = -Infinity;
    for (const item of platforms) {
        if (item.kind !== 'ground' || item.broken) continue;
        if (x >= item.x && x <= item.x + item.w) top = Math.max(top, surfaceAt({ ...item, motion: null }, x, 0));
    }
    return top;
}

export function snapToGround(platforms: Platform[], x: number, fallback: number, lift = 0) {
    const top = topAt(platforms, x);
    return (top > -Infinity ? top : fallback) + lift;
}

export function arc(pickups: Pickup[], prefix: string, x: number, y: number, count = 7, spacing = 0.58, lift = 1.3) {
    for (let index = 0; index < count; index++)
        pickups.push({
            id: `${prefix}-${index}`,
            x: x + index * spacing,
            y: y + Math.sin((index / Math.max(1, count - 1)) * Math.PI) * lift,
            kind: 'shard',
        });
}

// Tracé continu : un nombre est un vide (en mètres), [largeur, hauteur] est un morceau de sol.
// Les marches entre morceaux voisins restent ≤ 0,35 m : elles se franchissent sans sauter et dessinent des collines.
export function track(prefix: string, x: number, steps: TrackStep[]) {
    const out: Platform[] = [];
    let index = 0;
    for (const step of steps) {
        if (typeof step === 'number') {
            x += step;
            continue;
        }
        const [w, top, third] = step;
        const id = `${prefix}-${index++}`;
        // [largeur, hauteurGauche, hauteurDroite] dessine une pente ; [largeur, hauteur, extra] un sol plat.
        out.push(typeof third === 'number' ? slope(id, x, w, top, third) : ground(id, x, w, top, third));
        x += w;
    }
    return out;
}

// Traînée de Lums qui épouse le relief : suit le sol à `base` mètres, fait un arc au-dessus de chaque vide
// (la hauteur de l'arc grandit avec la largeur du vide) et évite les rebords posés au-dessus.
export function guide(
    pickups: Pickup[],
    platforms: Platform[],
    prefix: string,
    x0: number,
    x1: number,
    { step = 0.7, base = 1.0, lift = 0.45 }: { step?: number; base?: number; lift?: number } = {}
) {
    const floors = platforms.filter((item) => item.kind === 'ground' && !item.broken).sort((a, b) => a.x - b.x);
    const others = platforms.filter((item) => item.kind !== 'ground');
    let n = 0;
    for (let x = x0; x <= x1 + 1e-6; x += step) {
        let y;
        const top = topAt(platforms, x);
        if (top > -Infinity) y = top + base;
        else {
            const left = [...floors].reverse().find((item) => item.x + item.w <= x);
            const right = floors.find((item) => item.x >= x);
            if (!left || !right) continue;
            const a = left.x + left.w;
            const b = right.x;
            const t = (x - a) / (b - a);
            const lt = surfaceAt(left, a);
            const rt = surfaceAt(right, b);
            y = lt + (rt - lt) * t + base + Math.min(3.4, lift + (b - a) * 0.26) * Math.sin(Math.PI * t);
        }
        if (
            others.some(
                (item) =>
                    x > item.x - 0.3 && x < item.x + item.w + 0.3 && y > item.y - 0.45 && y < item.y + item.h + 0.45
            )
        )
            continue;
        pickups.push({
            id: `${prefix}-${n++}`,
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
            kind: 'shard',
        });
    }
}

// Traînée d'éclats posée le long d'une vraie trajectoire de saut (balistique : vitesse initiale, gravité du joueur).
// Elle montre le meilleur chemin : le joueur qui suit les éclats retombe là où le niveau l'attend.
// `until` borne la hauteur (on s'arrête quand la trajectoire passe sous cette hauteur) ; `limit` borne le nombre d'éclats.
export function flightPath(
    pickups: Pickup[],
    prefix: string,
    {
        x,
        y,
        vx,
        vy,
        step = 1,
        gravity = PLAYER.gravity,
        until = -Infinity,
        limit = 60,
        lift = 1,
    }: {
        x: number;
        y: number;
        vx: number;
        vy: number;
        step?: number;
        gravity?: number;
        until?: number;
        limit?: number;
        lift?: number;
    }
) {
    if (vx === 0) return;
    const dt = step / Math.abs(vx);
    for (let index = 0; index < limit; index++) {
        const t = index * dt;
        const py = y + vy * t - 0.5 * gravity * t * t;
        if (py < until) break;
        pickups.push({
            id: `${prefix}-${index}`,
            x: Math.round((x + vx * t) * 100) / 100,
            y: Math.round((py + lift) * 100) / 100,
            kind: 'shard',
        });
    }
}
