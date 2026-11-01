// Bibliothèque de phrases du terrain à graine (roll, kicker, descent, step, table, recover).
// Chaque constructeur propose des nœuds depuis l'état courant et ne les valide que s'ils restent
// dans le cône de l'acte ; un candidat rejeté consomme les mêmes tirages aléatoires qu'avant,
// donc la séquence reste inchangée.
import { ROLL_UP_SHARE, RECOVER_GRADE } from './constants.ts';
import { clamp, lerp, round2 } from './math.ts';
import { required } from '../../shared/required.ts';
import type { ActState, Crest, Knots } from './types.ts';

export function pushKnot(s: ActState, x: number, y: number, m: number) {
    s.knots.push(x, y, m);
}

function cone(s: ActState, px: number, py: number) {
    return Math.abs(py - s.line(px)) <= 1.5 + 0.035 * Math.max(0, s.runEnd - px);
}

function knotParts(knot: number[]): [number, number, number] {
    return [required(knot[0], 'knot[0]'), required(knot[1], 'knot[1]'), required(knot[2], 'knot[2]')];
}

// Valide une phrase candidate (ses nœuds, son enregistrement et x / y de l'état).
export function commit(
    s: ActState,
    list: Knots,
    phrase: { type: string; [key: string]: unknown },
    extra?: () => unknown
) {
    const [lastX, lastY] = knotParts(required(list.at(-1), 'list.at(-1)'));
    if (!cone(s, lastX, lastY)) return false;
    for (const knot of list) pushKnot(s, ...knotParts(knot));
    s.phrases.push({ ...phrase, x0: round2(s.x), x1: round2(lastX) });
    s.x = lastX;
    s.y = lastY;
    extra?.();
    return true;
}

export function roll(s: ActState, room: number, gentle?: boolean) {
    const { random, amp, maxSlope, d, line, ctx } = s;
    const { x, y } = s;
    const wave = ctx.style.wave;
    let lambda =
        lerp(required(wave[0], 'wave[0]'), required(wave[1], 'wave[1]'), random()) *
        (gentle ? 1.12 : 1) *
        (1 + 0.15 * d);
    let n = Math.min(2 + Math.floor(random() * 3), Math.floor(room / lambda));
    if (n < 1) {
        if (room < 16) return false;
        lambda = room;
        n = 1;
    }
    // Short, steep up-faces and long down-faces: the same pump energy per
    // hump, but a slow (passive) rider spends little time pinned climbing.
    const up = ROLL_UP_SHARE;
    const a = Math.min(
        amp * (2.4 + random() * 2.2) * (gentle ? (ctx.libre ? 0.6 : 0.45) : 1),
        (maxSlope * up * lambda) / 1.55
    );
    const drift = clamp(
        (line(x + n * lambda) - y) / n,
        Math.max(-1.3 * amp, a - (maxSlope * (1 - up) * lambda) / 1.55),
        0.5 * amp
    );
    const list: Knots = [];
    const crests: Crest[] = [];
    let trough = y;
    for (let i = 0; i < n; i++) {
        const crestX = x + lambda * (i + up + (random() - 0.5) * 0.06);
        list.push([crestX, trough + a, 0]);
        crests.push(Object.freeze({ x: round2(crestX), y: trough + a, a }));
        trough += drift;
        list.push([x + lambda * (i + 1), trough, 0]);
    }
    const phrase = { type: gentle ? 'rhythm' : 'roll', crests: Object.freeze(crests) };
    return commit(s, list, phrase, () => {
        for (const crest of crests) {
            if (crest.a >= 0.9 * ctx.style.amp) s.rockSpots.push({ x: crest.x + 2.2 + random(), kind: 'rock' });
        }
        s.relicSpots.push({
            kind: 'crest',
            x: required(crests[Math.min(1, crests.length - 1)], 'crests[min(1, length - 1)]').x,
        });
    });
}

export function kicker(s: ActState, room: number) {
    const { random, amp, maxSlope, d, line } = s;
    const { x, y } = s;
    const L1 = 14 + 8 * random();
    const D = Math.min(amp * (1.5 + 2.5 * random()), (maxSlope * L1) / 1.6);
    const h = amp * (1.8 + 1.4 * random()) * (0.85 + 0.3 * d);
    const L2 = Math.max(6, (1.6 * h) / maxSlope);
    const lipSlope = Math.min(0.95 * maxSlope, (1.4 * h) / L2);
    const want = line(x + L1 + L2 + 30) - y;
    const D2 = clamp(-D + h + lipSlope - want, 0.6 * h, h + 5 * amp);
    const L3 = clamp((2.2 * D2) / maxSlope, 24, 46);
    if (L1 + L2 + 2 + L3 > room) return false;
    const lip = x + L1 + L2,
        lipY = y - D + h;
    const list: Knots = [
        [x + L1, y - D, 0],
        [lip, lipY, lipSlope],
        [lip + 2, lipY + lipSlope, 0],
        [lip + 2 + L3, lipY + lipSlope - D2, 0],
    ];
    const phrase = { type: 'kicker', lip: round2(lip), crest: round2(lip + 2), land: round2(lip + 2 + L3 + 6) };
    const from = x;
    return commit(s, list, phrase, () => {
        s.lands.push([lip, lip + 2 + L3 + 6]);
        s.relicSpots.push({ kind: 'arc', from, lip });
    });
}

export function descent(s: ActState, room: number) {
    const { amp, line } = s;
    const { x, y } = s;
    let D = clamp(-(line(x + 56) - y) + 2 * amp, 3 * amp, 9 * amp);
    let L = clamp(D / 0.24, 40, 72);
    if (L > room) {
        if (room < 36) return false;
        L = room;
        D = Math.min(D, 0.24 * L);
    }
    const list: Knots = [
        [x + L / 2, y - D / 2, (-1.25 * D) / L],
        [x + L, y - D, 0],
    ];
    const from = x;
    return commit(s, list, { type: 'descent' }, () => {
        s.rockSpots.push({ x: from + L * 0.5, kind: 'rock' });
        s.relicSpots.push({ kind: 'ground', x: from + L / 3 }, { kind: 'ground', x: from + (2 * L) / 3 });
    });
}

export function step(s: ActState, room: number) {
    const { random, amp, maxSlope, line } = s;
    const { x, y } = s;
    const L1 = 8 + 8 * random(),
        L2 = 8 + 6 * random();
    const want = line(x + 30) - y;
    const drop = clamp(-want - 0.04 * (L1 + L2), amp, 3.4 * amp);
    const w = Math.max(4, (1.55 * drop) / (0.9 * maxSlope));
    if (L1 + w + L2 > room) return false;
    const top = y - 0.04 * L1,
        valleyY = top - drop;
    const list: Knots = [
        [x + L1, top, 0],
        [x + L1 + w, valleyY, 0],
        [x + L1 + w + L2, valleyY - 0.04 * L2, 0],
    ];
    const edge = x + L1;
    return commit(s, list, { type: 'step', edge: round2(edge), land: round2(edge + w + L2 + 2) }, () =>
        s.lands.push([edge, edge + w + L2 + 2])
    );
}

export function table(s: ActState, room: number) {
    const { random, amp, maxSlope, line } = s;
    const { x, y } = s;
    const h = amp * (1.4 + 1.4 * random());
    const Lu = Math.max(7, (1.55 * h) / (0.85 * maxSlope));
    const T = 8 + 10 * random();
    const want = line(x + Lu + T + 14) - y;
    const e = clamp(-want - 0.03 * T, -0.4 * h, 3 * amp);
    const Ld = Math.max(8, (1.55 * (h + e)) / (0.8 * maxSlope));
    if (Lu + T + Ld > room) return false;
    const lip = x + Lu,
        from = x;
    const list: Knots = [
        [lip, y + h, 0],
        [lip + T, y + h - 0.03 * T, 0],
        [lip + T + Ld, y - 0.03 * T - e, 0],
    ];
    return commit(s, list, { type: 'table', lip: round2(lip), land: round2(lip + T + Ld + 6) }, () => {
        s.lands.push([lip, lip + T + Ld + 6]);
        s.relicSpots.push({ kind: 'arc', from, lip });
    });
}

export function recover(s: ActState, room: number) {
    const { random, line, ctx } = s;
    const { x, y } = s;
    const L = Math.min(room, 10 + 12 * random());
    // Recover zones stay slightly downhill (≥ friction); the launch does the climbing.
    const grade = clamp((line(x + L) - y) / L, -0.12, -RECOVER_GRADE);
    const from = x;
    pushKnot(s, x + L, y + grade * L, 0);
    s.phrases.push({ type: 'recover', x0: round2(x), x1: round2(x + L) });
    s.x += L;
    s.y += grade * L;
    if (L >= 14) s.rockSpots.push({ x: from + L / 2, kind: ctx.libre && s.d >= 0.3 ? 'pillar' : 'rock' });
    return true;
}
