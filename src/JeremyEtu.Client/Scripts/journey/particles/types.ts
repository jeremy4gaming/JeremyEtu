import type { Color } from 'three/webgpu';
import type { WeatherFx, WeatherState } from '../weather.ts';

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
/** What the weather particles are drawn with, for one image. */
export interface WeatherFrame {
    camX: number;
    camY: number;
    viewW: number;
    viewH: number;
    delta: number;
    ground: number;
    weather: Pick<WeatherState, 'gust' | 'headwind'> | null;
    /** Null hides them. */
    fx: WeatherFx | null;
    colors: { rain: Color; dust: Color; haze: Color };
    /** How many at most: the effects tier asks for less than what was built. */
    limits: { streaks: number; banks: number };
}
