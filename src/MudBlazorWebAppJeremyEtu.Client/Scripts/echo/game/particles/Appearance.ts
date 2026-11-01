import type { Particle, ParticleKind, ParticleLook } from './Types.ts';

const SCRATCH_LOOK: Readonly<ParticleLook> = Object.freeze({ width: 0, height: 0, rot: 0, alpha: 0, r: 0, g: 0, b: 0 });

function curveScale(item: Particle, base: Readonly<ParticleKind>, p: number): number {
    if (base.curve === 'pop') {
        // Punches in with a small overshoot, then eases towards its end size.
        if (p < 0.18) {
            const q = p / 0.18;
            return 0.3 + 0.88 * (1 - (1 - q) * (1 - q));
        }
        return 1.18 + item.grow * ((p - 0.18) / 0.82);
    }
    const e = base.curve === 'out' ? 1 - (1 - p) * (1 - p) * (1 - p) : p;
    return 1 + item.grow * e;
}

function fadedAlpha(item: Particle, base: Readonly<ParticleKind>, p: number): number {
    let alpha = item.alpha;
    if (base.fadeIn > 0 && p < base.fadeIn) alpha *= p / base.fadeIn;
    if (p > base.hold) {
        const q = (p - base.hold) / (1 - base.hold);
        alpha *= Math.pow(1 - q, base.power);
    }
    return alpha;
}

// Étirement et rotation : une traînée suit sa vitesse, une particule qui ondule oscille autour de son tournant.
function orientation(item: Particle, base: Readonly<ParticleKind>, age: number) {
    let length = 1;
    let rot = item.rot + item.spin * age;
    if (base.align || base.stretch > 0) {
        const speed2 = item.vx * item.vx + item.vy * item.vy;
        if (base.stretch > 0) length += base.stretch * Math.sqrt(speed2);
        if (base.align) rot = speed2 > 0.0025 ? Math.atan2(item.vy, item.vx) : item.rot;
    } else if (base.flutter && !item.calm) rot += Math.sin(age * base.flutter[1] + item.phase) * 0.55;
    return { length, rot };
}

function colorInto(item: Particle, base: Readonly<ParticleKind>, p: number, out: ParticleLook) {
    const end = base.colorEnd;
    const color = item.color;
    if (end) {
        out.r = color[0] + (end[0] - color[0]) * p;
        out.g = color[1] + (end[1] - color[1]) * p;
        out.b = color[2] + (end[2] - color[2]) * p;
    } else {
        out.r = color[0];
        out.g = color[1];
        out.b = color[2];
    }
}

// Size, rotation, colour and alpha of one particle right now. `out` is written, never allocated.
// width/height are the particle's bounding size in world units before the sprite's own aspect ratio.
export function particleLook(item: Particle, out: ParticleLook = { ...SCRATCH_LOOK }): ParticleLook {
    const base = item.base;
    const age = item.age;
    if (age < 0) {
        out.alpha = 0;
        out.width = out.height = 0;
        return out;
    }
    let p = age / item.life;
    p = p < 0 ? 0 : p > 1 ? 1 : p;
    let scale = curveScale(item, base, p);
    let alpha = fadedAlpha(item, base, p);
    if (base.twinkle > 0 && !item.calm) {
        const wave = 0.5 + 0.5 * Math.sin(age * 17 + item.phase);
        alpha *= 1 - base.twinkle * wave;
        scale *= 1 - base.twinkle * 0.25 * wave;
    }
    const { length, rot } = orientation(item, base, age);
    scale = scale < 0.03 ? 0.03 : scale;
    out.width = item.size * scale * length;
    out.height = item.size * scale * item.flatten;
    out.rot = rot;
    out.alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    colorInto(item, base, p, out);
    return out;
}
