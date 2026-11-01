import type * as THREE from 'three/webgpu';
import type { Color } from 'three';

export type ThreeLib = typeof THREE;
export interface RgbColor {
    r: number;
    g: number;
    b: number;
}
export interface BurstPreset {
    life: number;
    size0: number;
    size1: number;
    stretch: number;
    gravity: number;
    drag: number;
    alpha: number;
    r: number;
    g: number;
    b: number;
    shape: number;
    align: number;
}
export interface WeatherFx {
    thin: number;
    drizzle: number;
    sandstorm: number;
    breeze: number;
    dusty: number;
    mist: number;
}
export interface WeatherSample {
    gust?: number;
    headwind?: number;
}
export interface WeatherFrame {
    camX: number;
    camY: number;
    viewW: number;
    viewH: number;
    delta: number;
    ground: number;
    weather?: WeatherSample | null;
    fx?: WeatherFx | null;
    colors: { rain: Color; dust: Color; haze: Color };
}
