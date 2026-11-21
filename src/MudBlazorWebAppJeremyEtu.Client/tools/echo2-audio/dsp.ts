// Petite bibliothèque de synthèse sonore hors ligne pour les sons d'Echo v2 (tools/echo2_audio.ts) : bruits (blanc,
// rose, brun), filtres biquadratiques (formules RBJ) à fréquence variable, enveloppes, oscillateurs à fréquence
// glissante, bulles (résonance de Minnaert), réverbération de Schroeder, normalisation, bouclage sans couture et
// écriture WAV. Signaux : Float32Array mono à 48 kHz ; la stéréo est une paire [gauche, droite].

export const SR = 48000;
export type Sig = Float32Array;
export type Rand = () => number;
type Value = number | ((t: number) => number);

/** Générateur déterministe (mulberry32) : les mêmes sons à chaque exécution. */
export function rng(seed: number): Rand {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const samples = (seconds: number) => Math.max(1, Math.round(seconds * SR));
export const between = (r: Rand, a: number, b: number) => a + (b - a) * r();
const at = (v: Value, t: number) => (typeof v === 'number' ? v : v(t));

export function white(seconds: number, r: Rand): Sig {
    const out = new Float32Array(samples(seconds));
    for (let i = 0; i < out.length; i += 1) out[i] = r() * 2 - 1;
    return out;
}

/** Bruit rose (filtre de Paul Kellet) : le souffle naturel du vent et de l'eau. */
export function pink(seconds: number, r: Rand): Sig {
    const out = new Float32Array(samples(seconds));
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < out.length; i += 1) {
        const w = r() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
    }
    return out;
}

/** Bruit brun (intégré) : grondement grave. */
export function brown(seconds: number, r: Rand): Sig {
    const out = new Float32Array(samples(seconds));
    let last = 0;
    for (let i = 0; i < out.length; i += 1) {
        last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
        out[i] = last * 3.5;
    }
    return out;
}

export type FilterKind = 'lp' | 'hp' | 'bp' | 'peak' | 'notch' | 'lowshelf' | 'highshelf';

/** Coefficients RBJ (b0, b1, b2, a1, a2), normalisés. */
function coefficients(kind: FilterKind, f: number, q: number, db: number): number[] {
    const w = (2 * Math.PI * Math.min(f, SR * 0.49)) / SR;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const A = Math.pow(10, db / 40);
    const table: Record<FilterKind, () => number[]> = {
        lp: () => [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha],
        hp: () => [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha],
        bp: () => [alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha],
        notch: () => [1, -2 * cos, 1, 1 + alpha, -2 * cos, 1 - alpha],
        peak: () => [1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A],
        lowshelf: () => shelf(A, cos, alpha, 1),
        highshelf: () => shelf(A, cos, alpha, -1),
    };
    const [b0, b1, b2, a0, a1, a2] = table[kind]() as [number, number, number, number, number, number];
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function shelf(A: number, cos: number, alpha: number, s: 1 | -1): number[] {
    const r = 2 * Math.sqrt(A) * alpha;
    return [
        A * (A + 1 - s * (A - 1) * cos + r),
        s * 2 * A * (A - 1 - s * (A + 1) * cos),
        A * (A + 1 - s * (A - 1) * cos - r),
        A + 1 + s * (A - 1) * cos + r,
        -s * 2 * (A - 1 + s * (A + 1) * cos),
        A + 1 + s * (A - 1) * cos - r,
    ];
}

/** Filtre biquadratique ; la fréquence (et le Q) peut varier dans le temps (recalcul tous les 16 échantillons). */
export function filter(x: Sig, kind: FilterKind, freq: Value, q: Value = 0.707, db = 0): Sig {
    const out = new Float32Array(x.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let c = coefficients(kind, at(freq, 0), at(q, 0), db);
    for (let i = 0; i < x.length; i += 1) {
        if (i % 16 === 0 && (typeof freq !== 'number' || typeof q !== 'number'))
            c = coefficients(kind, Math.max(20, at(freq, i / SR)), at(q, i / SR), db);
        const y = c[0]! * x[i]! + c[1]! * x1 + c[2]! * x2 - c[3]! * y1 - c[4]! * y2;
        x2 = x1;
        x1 = x[i]!;
        y2 = y1;
        y1 = y;
        out[i] = y;
    }
    return out;
}

/** Enveloppe par segments (temps en s, valeur), courbe `power` (1 : linéaire, 2 : plus douce en fin). */
export function envelope(seconds: number, points: [number, number][], power = 1): Sig {
    const out = new Float32Array(samples(seconds));
    let k = 0;
    for (let i = 0; i < out.length; i += 1) {
        const t = i / SR;
        while (k < points.length - 2 && t > points[k + 1]![0]) k += 1;
        const [t0, v0] = points[k]!;
        const [t1, v1] = points[Math.min(k + 1, points.length - 1)]!;
        const u = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
        out[i] = v0 + (v1 - v0) * (power === 1 ? u : 1 - Math.pow(1 - u, power));
    }
    return out;
}

/** Attaque linéaire puis décroissance exponentielle (constante de temps `tau`). */
export function decay(seconds: number, tau: number, attack = 0.002): Sig {
    const out = new Float32Array(samples(seconds));
    for (let i = 0; i < out.length; i += 1) {
        const t = i / SR;
        out[i] = (t < attack ? t / attack : 1) * Math.exp(-Math.max(0, t - attack) / tau);
    }
    return out;
}

/** Multiplie `x` par `e` (échantillon par échantillon), en place ; `e` plus court : la fin est coupée. */
export function shape(x: Sig, e: Sig): Sig {
    for (let i = 0; i < x.length; i += 1) x[i]! *= e[i] ?? 0;
    return x;
}

export function scale(x: Sig, g: number): Sig {
    for (let i = 0; i < x.length; i += 1) x[i]! *= g;
    return x;
}

/** Ajoute `src` à `dst` à partir de `start` secondes, multiplié par `g`. */
export function mixIn(dst: Sig, src: Sig, start = 0, g = 1): Sig {
    const o = Math.round(start * SR);
    for (let i = 0; i < src.length && o + i < dst.length; i += 1) if (o + i >= 0) dst[o + i]! += src[i]! * g;
    return dst;
}

/** Oscillateur sinus à fréquence (Hz) glissante. */
export function sine(seconds: number, freq: Value, phase = 0): Sig {
    const out = new Float32Array(samples(seconds));
    let p = phase;
    for (let i = 0; i < out.length; i += 1) {
        out[i] = Math.sin(p);
        p += (2 * Math.PI * at(freq, i / SR)) / SR;
    }
    return out;
}

/** Note frappée (cloche, verre, bois) : partiels (rapport, amplitude, constante de décroissance). */
export function strike(seconds: number, f: number, partials: [number, number, number][], attack = 0.001): Sig {
    const out = new Float32Array(samples(seconds));
    for (const [ratio, amp, tau] of partials) {
        if (f * ratio > SR * 0.45) continue;
        mixIn(out, shape(sine(seconds, f * ratio, ratio), decay(seconds, tau, attack)), 0, amp);
    }
    return out;
}

/**
 * Bulle (résonance de Minnaert) : une sinusoïde dont la fréquence monte pendant qu'elle s'éteint ; c'est le son de
 * l'eau qui coule, éclabousse ou gargouille.
 */
export function bubble(dst: Sig, start: number, f0: number, length: number, amp: number, rise = 2.5): void {
    const n = samples(length);
    const o = Math.round(start * SR);
    let p = 0;
    for (let i = 0; i < n && o + i < dst.length; i += 1) {
        const t = i / n;
        const f = f0 * (1 + rise * t * t);
        p += (2 * Math.PI * f) / SR;
        const e = Math.min(1, i / (SR * 0.0015)) * Math.exp(-t * 5);
        if (o + i >= 0) dst[o + i]! += Math.sin(p) * e * amp;
    }
}

/** Grain de bruit filtré (craquement, goutte, brindille) ajouté à `dst`. */
export function grain(dst: Sig, start: number, length: number, f: number, q: number, amp: number, r: Rand): void {
    const g = filter(white(length, r), 'bp', f, q);
    shape(g, decay(length, length / 4, 0.0005));
    mixIn(dst, g, start, amp);
}

/** Réverbération de Schroeder (4 peignes, 2 passe-tout) : un peu d'espace autour des sons. */
export function reverb(x: Sig, wet: number, size = 1, tail = 1.2): Sig {
    const out = new Float32Array(x.length + samples(tail));
    out.set(x);
    const wetSig = new Float32Array(out.length);
    const combs = [1557, 1617, 1491, 1422].map((d) => Math.round(d * size * (SR / 44100)));
    for (const d of combs) {
        const buf = new Float32Array(d);
        let k = 0;
        let low = 0;
        for (let i = 0; i < out.length; i += 1) {
            const y = buf[k]!;
            low = y * 0.6 + low * 0.4;
            buf[k] = (i < x.length ? x[i]! : 0) + low * 0.82;
            wetSig[i]! += y * 0.25;
            k = (k + 1) % d;
        }
    }
    for (const d of [225, 556]) {
        const buf = new Float32Array(d);
        let k = 0;
        for (let i = 0; i < wetSig.length; i += 1) {
            const v = buf[k]!;
            const input = wetSig[i]!;
            buf[k] = input + v * 0.5;
            wetSig[i] = v - input * 0.5;
            k = (k + 1) % d;
        }
    }
    return mixIn(out, wetSig, 0, wet);
}

export const peakOf = (x: Sig) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
export const rmsOf = (x: Sig) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length));

/** Ramène la crête à `db` dBFS. */
export function normalize(x: Sig, db = -1): Sig {
    const p = peakOf(x);
    return p > 0 ? scale(x, Math.pow(10, db / 20) / p) : x;
}

/** Fondu d'entrée et de sortie (s). */
export function fade(x: Sig, fadeIn: number, fadeOut: number): Sig {
    const a = samples(fadeIn);
    const b = samples(fadeOut);
    for (let i = 0; i < a && i < x.length; i += 1) x[i]! *= i / a;
    for (let i = 0; i < b && i < x.length; i += 1) x[x.length - 1 - i]! *= i / b;
    return x;
}

/** Coupe le silence de fin (sous -60 dB de la crête) et ajoute un fondu bref. */
export function trim(x: Sig): Sig {
    const floor = peakOf(x) * 0.001;
    let end = x.length;
    while (end > 1 && Math.abs(x[end - 1]!) < floor) end -= 1;
    return fade(x.slice(0, Math.min(x.length, end + samples(0.01))), 0.0005, 0.008);
}

/** Boucle sans couture : la fin (`cross` s) est fondue dans le début ; le résultat est plus court d'autant. */
export function loopify(x: Sig, cross: number): Sig {
    const n = samples(cross);
    const out = x.slice(0, x.length - n);
    for (let i = 0; i < n; i += 1) {
        const u = i / n;
        out[i] = x[i]! * Math.sqrt(u) + x[x.length - n + i]! * Math.sqrt(1 - u);
    }
    return out;
}

/** Fichier WAV 32 bits flottants (1 ou 2 canaux). */
export function wav(channels: Sig[]): Buffer {
    const n = channels[0]!.length;
    const c = channels.length;
    const data = Buffer.alloc(n * c * 4);
    for (let i = 0; i < n; i += 1)
        for (let ch = 0; ch < c; ch += 1) data.writeFloatLE(channels[ch]![i] ?? 0, (i * c + ch) * 4);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + data.length, 4);
    head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16);
    head.writeUInt16LE(3, 20); // flottants IEEE
    head.writeUInt16LE(c, 22);
    head.writeUInt32LE(SR, 24);
    head.writeUInt32LE(SR * c * 4, 28);
    head.writeUInt16LE(c * 4, 32);
    head.writeUInt16LE(32, 34);
    head.write('data', 36);
    head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

/** Change la hauteur en changeant la vitesse (`ratio` > 1 : plus aigu et plus court), interpolation linéaire. */
export function resample(x: Sig, ratio: number): Sig {
    const out = new Float32Array(Math.max(1, Math.floor(x.length / ratio)));
    for (let i = 0; i < out.length; i += 1) {
        const p = i * ratio;
        const k = Math.floor(p);
        const u = p - k;
        out[i] = (x[k] ?? 0) * (1 - u) + (x[k + 1] ?? 0) * u;
    }
    return out;
}

/** Souffle filtré qui balaie de f0 à f1 (exponentiel), au sommet à `peak` (part de la durée) : élan, vent, geste. */
export function whoosh(seconds: number, f0: number, f1: number, q: number, r: Rand, peak = 0.4): Sig {
    const x = filter(white(seconds, r), 'bp', (t) => f0 * Math.pow(f1 / f0, t / seconds), q);
    return shape(
        x,
        envelope(
            seconds,
            [
                [0, 0],
                [seconds * peak, 1],
                [seconds, 0],
            ],
            2
        )
    );
}

/**
 * Bruissement (feuilles, tissu, litière) : bruit filtré modulé par une foule de grains courts. `density` : grains par
 * seconde, `weight(t)` : leur abondance dans le temps.
 */
export function rustle(
    seconds: number,
    f: number,
    q: number,
    density: number,
    r: Rand,
    weight = (_t: number) => 1
): Sig {
    const amp = new Float32Array(samples(seconds));
    const count = Math.round(density * seconds);
    for (let g = 0; g < count; g += 1) {
        const t = r() * seconds;
        if (r() > weight(t)) continue;
        const n = samples(0.006 + r() * 0.03);
        const o = Math.round(t * SR);
        const a = 0.3 + r() * 0.7;
        for (let i = 0; i < n && o + i < amp.length; i += 1) amp[o + i]! += a * Math.sin((Math.PI * i) / n);
    }
    return shape(filter(white(seconds, r), 'bp', f, q), amp);
}
