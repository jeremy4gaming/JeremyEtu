// How finely a game draws. Its images, measured over a few seconds, tell what the machine can do. The resolution goes down
// to that at once, comes back up step by step, and stops short of one that was too much. When fewer pixels are not enough,
// or are not what takes the time, `strain` asks for fewer effects, for the rest of the visit: each game has its own.
//
// The simulations have their own clock: a game stays the same at any quality.
import { required } from './required.ts';

/** A measurement, in seconds. Nothing changes before two in a row say the same: one alone may be a landscape that arrives. */
const MEASURE_SECONDS = 2;
const IN_A_ROW = 2;
/** Alone, an image as long as this is a hitch and does not count: a slow machine draws them one after the other. */
const LONG_FRAME = 0.1;
/** Under this, the images can be counted: there is no graphics card, or nearly, and no time to go down step by step. */
const CRAWL_FPS = 12;
/** Under this, a smoother picture is worth more than its finish. */
const SMOOTH_FPS = 45;
/** No display is slower: under this, it is the pace of the machine. */
const SLOWEST_DISPLAY = 40;
const RATIO_FLOOR = 0.8;
const RATIO_FLOOR_OVERWHELMED = 0.5;
/** Each change allocates the picture again: it has to be seen. */
const SMALLEST_CHANGE = 0.05;

type Pace = 'crawling' | 'slow' | 'steady' | 'smooth';
/** What the machine cannot draw: all the effects, or even their finish. */
export type Strain = 'none' | 'slow' | 'overwhelmed';

export interface RenderQuality {
    pixelRatio: number;
    /** The finest that the window and the display can show. */
    maximum: number;
    /** One that was too much, and one that was smooth: the next ones are between the two. */
    ceiling: number;
    proven: number;
    /** What the machine did before the resolution went down, to know whether it helps. */
    before: { ratio: number; fps: number } | null;
    /** False once fewer pixels have changed nothing: the time goes elsewhere, and the picture keeps its own. */
    pixelBound: boolean;
    strain: Strain;
    fps: number;
    /** Of the display, as its images have shown it: 0 as long as the machine has been too slow to tell. */
    refreshRate: number;
    /** Images per second worth fewer pixels: those of the display, then 60 if they are out of reach. */
    aim: number;
    pace: Pace;
    inARow: number;
    /** The measurement under way. */
    intervals: number[];
    elapsed: number;
    longFrame: boolean;
}

export const createRenderQuality = (): RenderQuality => ({
    pixelRatio: 1,
    maximum: 1,
    ceiling: Infinity,
    proven: 0,
    before: null,
    pixelBound: true,
    strain: 'none',
    fps: 0,
    refreshRate: 0,
    aim: 120,
    pace: 'steady',
    inARow: 0,
    intervals: [],
    elapsed: 0,
    longFrame: false,
});

/** The density of the display, up to `finest` and to UHD: a 4K HiDPI monitor would ask for an 8K picture. */
export const maximumPixelRatio = (width: number, height: number, devicePixelRatio: number, finest: number) =>
    Math.max(0.5, Math.min(devicePixelRatio, finest, 3840 / Math.max(1, width), 2160 / Math.max(1, height)));

/** Another window, or another display: the resolution follows, unless the machine has asked for less. */
export function fitRatio(quality: RenderQuality, maximum: number) {
    if (quality.pixelRatio >= quality.maximum) quality.pixelRatio = maximum;
    else quality.pixelRatio = Math.min(quality.pixelRatio, maximum);
    quality.maximum = maximum;
}

/** Another run, another display, the return from the background: what was too much may not be any more. */
export function restartMeasurement(quality: RenderQuality) {
    quality.ceiling = Infinity;
    quality.refreshRate = 0;
    quality.inARow = 0;
    quality.intervals = [];
    quality.elapsed = 0;
    quality.longFrame = false;
}

/**
 * Counts an image. True when the picture has to change: `pixelRatio`, or what goes with `strain`. Out of a run, only a picture that crawls counts: a menu must
 * answer too, but the downloads of the first seconds say nothing of the machine.
 */
export function measureRenderQuality(quality: RenderQuality, deltaTime: number, riding: boolean): boolean {
    if (!countFrame(quality, deltaTime)) return false;
    const pace = paceOf(quality);
    quality.inARow = pace === quality.pace ? quality.inARow + 1 : 1;
    quality.pace = pace;
    if (quality.inARow < IN_A_ROW) return false;
    if (pace === 'crawling') {
        const withFewerPixels = quality.fps * (quality.pixelRatio / RATIO_FLOOR) ** 2;
        const overwhelmed = quality.strain !== 'overwhelmed' && withFewerPixels < SMOOTH_FPS;
        if (overwhelmed) quality.strain = 'overwhelmed';
        return lighten(quality) || overwhelmed;
    }
    if (!riding || pace === 'steady') return false;
    return pace === 'smooth' ? sharpen(quality) : lighten(quality);
}

/** True at the end of a measurement: `fps` and `refreshRate` are then up to date. */
function countFrame(quality: RenderQuality, deltaTime: number) {
    const long = deltaTime > LONG_FRAME;
    const hitch = long && !quality.longFrame;
    quality.longFrame = long;
    if (deltaTime <= 0 || hitch) return false;
    quality.intervals.push(deltaTime);
    quality.elapsed += deltaTime;
    if (quality.elapsed < MEASURE_SECONDS) return false;
    quality.fps = Math.round(quality.intervals.length / quality.elapsed);
    quality.refreshRate = Math.max(quality.refreshRate, displayRate(quality.intervals));
    quality.intervals = [];
    quality.elapsed = 0;
    return true;
}

/** A machine that skips images still shows some of them in time: the shortest intervals are those of the display. */
function displayRate(intervals: readonly number[]) {
    const sorted = intervals.toSorted((left, right) => left - right);
    const rate = Math.round(1 / required(sorted[Math.floor(sorted.length / 10)], 'frame interval'));
    return rate < SLOWEST_DISPLAY ? 0 : rate;
}

const goal = ({ aim, refreshRate }: RenderQuality) => Math.min(aim, refreshRate || 60);

function paceOf(quality: RenderQuality): Pace {
    const { fps } = quality;
    if (fps < CRAWL_FPS) return 'crawling';
    if (fps < goal(quality) * 0.82) return 'slow';
    return fps < goal(quality) * 0.95 ? 'steady' : 'smooth';
}

function changeRatio(quality: RenderQuality, ratio: number) {
    const next = Math.min(quality.maximum, ratio);
    quality.inARow = 0;
    if (Math.abs(next - quality.pixelRatio) < SMALLEST_CHANGE) return false;
    quality.pixelRatio = next;
    return true;
}

function sharpen(quality: RenderQuality) {
    const finer = Math.min(quality.maximum, quality.pixelRatio + 0.1);
    if (finer >= quality.ceiling) return false;
    quality.proven = quality.pixelRatio;
    return changeRatio(quality, finer);
}

/** The time of an image follows the number of its pixels: this many fit in the one that there is. */
function lighten(quality: RenderQuality) {
    const { pixelRatio, proven, strain } = quality;
    const floor = Math.min(strain === 'overwhelmed' ? RATIO_FLOOR_OVERWHELMED : RATIO_FLOOR, quality.maximum);
    if (!quality.pixelBound || pixelRatio - floor < SMALLEST_CHANGE) return lightenEffects(quality);
    quality.ceiling = pixelRatio;
    quality.before ??= { ratio: pixelRatio, fps: quality.fps };
    const affordable = pixelRatio * Math.sqrt(quality.fps / goal(quality));
    return changeRatio(quality, Math.max(floor, affordable, proven < pixelRatio ? proven : 0));
}

function lightenEffects(quality: RenderQuality) {
    const { before, strain } = quality;
    quality.inARow = 0;
    if (goal(quality) > 60) {
        quality.aim = 60;
        return false;
    }
    if (strain !== 'none') {
        const tooSlow = strain === 'slow' && quality.pixelBound && quality.fps < SMOOTH_FPS;
        if (tooSlow) quality.strain = 'overwhelmed';
        return tooSlow;
    }
    quality.strain = 'slow';
    if (before && !helped(quality, before)) {
        // A battery saver at 30 images per second, or a busy processor: a blurred picture would be for nothing.
        quality.pixelBound = false;
        quality.ceiling = Infinity;
        changeRatio(quality, before.ratio);
    }
    return true;
}

/** Fewer pixels have given at least half of what they would have, had they taken all the time. */
function helped(quality: RenderQuality, before: { ratio: number; fps: number }) {
    const fewer = (before.ratio / quality.pixelRatio) ** 2;
    const best = Math.min(goal(quality), before.fps * fewer);
    return quality.fps - before.fps >= (best - before.fps) / 2;
}
