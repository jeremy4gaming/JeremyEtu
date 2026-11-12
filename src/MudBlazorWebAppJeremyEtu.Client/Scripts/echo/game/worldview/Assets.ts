import { createLoadTask, withTimeout } from '../Loading.ts';
import { loadModel } from '../Models.ts';
import { loadBackdrop } from '../Backdrop2D.ts';
import { loadTerrain } from '../TerrainSprites.ts';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { ThemePictures } from './Types.ts';
import { required } from '../../../shared/required.ts';

// Blender-built models, loaded once. A model that fails to load leaves its entry out and the
// matching painted fallback is used, so the game never depends on a model file to start.
export const MODELS: Record<string, GLTF> = {};
// Rough download weight per model so the bar moves with bytes, not file count.
const MODEL_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
    sile: 3.3,
    props: 1.2,
    gardien: 1.5,
    ronceur: 0.5,
    carapace: 0.6,
    tireur: 0.6,
    luciole: 0.4,
    mechs: 0.5,
});
const modelsTask = createLoadTask(async (report) => {
    const keys = Object.keys(MODEL_WEIGHTS);
    const totalWeight = keys.reduce((sum, key) => sum + required(MODEL_WEIGHTS[key], 'MODEL_WEIGHTS[key]'), 0);
    const done = Object.fromEntries(keys.map((key) => [key, 0]));
    const push = () =>
        report(
            keys.reduce(
                (sum, key) =>
                    sum + required(MODEL_WEIGHTS[key], 'MODEL_WEIGHTS[key]') * required(done[key], 'done[key]'),
                0
            ) / totalWeight
        );
    await withTimeout(
        Promise.all(
            keys.map(async (key) => {
                try {
                    MODELS[key] = await loadModel(`${key}.glb`, (fraction) => {
                        done[key] = fraction;
                        push();
                    });
                } catch {
                    /* painted fallback */
                }
            })
        ),
        45000
    );
});
export function prepareModels(onProgress?: (fraction: number) => void) {
    const off = onProgress ? modelsTask.subscribe(onProgress) : null;
    return modelsTask.start().finally(() => off?.());
}
// Pre-rendered pictures per theme (backdrop layers + terrain), loaded on demand and cached.
// ?debug&assets=<folder> reads them from another folder (used to try new art before it ships).
const ASSET_FOLDER = (() => {
    try {
        const query = new URL(location.href).searchParams;
        return query.has('debug') ? query.get('assets') : null;
    } catch {
        return null;
    }
})();
const THEME_TASKS = new Map<string, ReturnType<typeof createThemeTask>>();
const THEME_READY = new Map<string, ThemePictures>();
function createThemeTask(theme: string) {
    return createLoadTask(async (report) => {
        const folder = ASSET_FOLDER ?? theme;
        let backdropFraction = 0;
        let terrainFraction = 0;
        const push = () => report((backdropFraction + terrainFraction) / 2);
        const result = await withTimeout(
            Promise.all([
                loadBackdrop(folder, {
                    onProgress: (fraction) => {
                        backdropFraction = fraction;
                        push();
                    },
                }),
                loadTerrain(folder, {
                    onProgress: (fraction) => {
                        terrainFraction = fraction;
                        push();
                    },
                }),
            ]),
            30000,
            [null, null]
        );
        const [backdropData, terrainData] = result ?? [null, null];
        const ready: ThemePictures = { backdrop: backdropData, terrain: terrainData };
        THEME_READY.set(theme, ready);
        return ready;
    });
}
function themeTask(theme: string) {
    let task = THEME_TASKS.get(theme);
    if (!task) {
        task = createThemeTask(theme);
        THEME_TASKS.set(theme, task);
    }
    return task;
}
export function prepareTheme(theme: string, onProgress?: (fraction: number) => void) {
    const task = themeTask(theme);
    const off = onProgress ? task.subscribe(onProgress) : null;
    return task
        .start()
        .catch(() => {
            const empty: ThemePictures = { backdrop: null, terrain: null };
            THEME_READY.set(theme, empty);
            return empty;
        })
        .finally(() => off?.());
}
export const themeReady = (theme: string) => THEME_READY.has(theme);
export function picturesFor(theme: string): ThemePictures {
    return THEME_READY.get(theme) ?? { backdrop: null, terrain: null };
}
export const frame = () =>
    new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
        setTimeout(resolve, 60);
    });
