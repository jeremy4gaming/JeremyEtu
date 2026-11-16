export type Rgb = readonly number[];
export interface ThemeFx {
    ambient: string;
    dust: Rgb;
    trail: string;
    ground: Rgb;
}
interface SpawnOptions {
    scale?: number;
    size?: number;
    life?: number;
    grow?: number;
    rot?: number;
    spin?: number;
    color?: Rgb | null | undefined;
    alpha?: number;
    flatten?: number;
    sprite?: string;
    delay?: number;
    calm?: boolean;
}
// The part of the particle system this module drives.
export interface ParticleSink {
    readonly spawned: number;
    random(): number;
    spawn(name: string, x: number, y: number, vx: number, vy: number, o?: SpawnOptions | null): unknown;
    fan(
        name: string,
        x: number,
        y: number,
        o?: SpawnOptions & { count?: number; angle?: number; arc?: number; speed?: number; speedVar?: number }
    ): void;
    radial(
        name: string,
        x: number,
        y: number,
        o?: SpawnOptions & { count?: number; speed?: number; radius?: number; turn?: number }
    ): void;
    line(
        name: string,
        x: number,
        y: number,
        o?: SpawnOptions & { count?: number; reach?: number; speed?: number }
    ): void;
    ambient(x: number, y: number, name?: string, o?: SpawnOptions | null): unknown;
}
// Anchored simulation event handed to a handler.
export interface FxEvent {
    type: string;
    x: number;
    y: number;
    radius?: number;
    direction?: number;
    heavy?: boolean;
    perfect?: boolean;
}
// Simulation event; x / y are absent on player-anchored events.
export type FxEventInput = Omit<FxEvent, 'x' | 'y'> & {
    x?: number;
    y?: number;
    id?: string | number;
    count?: number;
    charge?: number;
    reason?: string;
    kind?: string;
    error?: number;
    hp?: number;
    max?: number;
};
export interface FxPlayer {
    x: number;
    y: number;
    vx: number;
    facing: number;
    wallDir: number;
    grounded: boolean;
    wallRun: boolean;
    gliding: boolean;
    charging: boolean;
    charge: number;
    pounding: boolean;
    // Verbes de la version 6 (facultatifs : les anciens états ne les ont pas).
    vy?: number;
    sliding?: number;
    swimming?: boolean;
}
export interface FxView {
    x: number;
    y: number;
    w: number;
    h: number;
}
export type FxHandler = (event: FxEvent, p: FxPlayer, particles: ParticleSink) => void;
