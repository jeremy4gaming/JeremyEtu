export type Rgb = readonly [number, number, number];
export type ParticleBlend = 'add' | 'normal';
export type ParticleCurve = 'lin' | 'out' | 'pop';
export interface ParticleKind {
    life: number;
    size: number;
    grow: number;
    color: Rgb;
    colorEnd: Rgb | null;
    palette: readonly Rgb[] | null;
    gravity: number;
    drag: number;
    sprites: readonly string[];
    blend: ParticleBlend;
    align: boolean;
    stretch: number;
    spin: number;
    flutter: readonly [number, number] | null;
    sway: readonly [number, number] | null;
    drift: readonly [number, number, number] | null;
    curve: ParticleCurve;
    fadeIn: number;
    hold: number;
    power: number;
    alpha: number;
    twinkle: number;
    flatten: number;
    priority: number;
    ambient: boolean;
}
export interface Particle {
    kind: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    age: number;
    life: number;
    size: number;
    grow: number;
    spin: number;
    phase: number;
    rot: number;
    alpha: number;
    flatten: number;
    calm: boolean;
    sprite: string;
    color: Rgb;
    base: Readonly<ParticleKind>;
}
export interface ParticleOptions {
    scale?: number;
    size?: number;
    life?: number;
    grow?: number;
    rot?: number;
    spin?: number;
    color?: Rgb;
    alpha?: number;
    flatten?: number;
    sprite?: string;
    delay?: number;
    calm?: boolean;
}
export interface ParticleLook {
    width: number;
    height: number;
    rot: number;
    alpha: number;
    r: number;
    g: number;
    b: number;
}
