// Qualités : le gouverneur pur qui fait descendre puis remonter la chaîne de post-traitement selon le temps des images,
// et le nombre d'échantillons MSAA qui va avec chaque niveau. Rien ici ne touche au GPU, donc c'est testé en node.
import { required } from '../../../shared/required.ts';
export const POSTFX_QUALITIES = Object.freeze(['high', 'medium', 'low', 'off']);
export const AUTO_LEVELS = ['high', 'medium', 'low'];

// Samples of the scene target: dense screens (pixel ratio >= 1.5) need fewer, and each level costs ~1.5 ms per 4 MP on a fast GPU.
export const msaaSamples = (level: string, pixelRatio: number) =>
    level === 'high' ? (pixelRatio < 1.5 ? 4 : 2) : level === 'medium' ? (pixelRatio < 1.5 ? 2 : 0) : 0;

export const AUTO_QUALITY = Object.freeze({ downMs: 22, upMs: 12, downFrames: 30, upFrames: 120 });
const sorted = new Float64Array(AUTO_QUALITY.downFrames);

// Pure. `frameMs` = recent frame times, oldest first. Steps down one level when the median of the last 30 frames is above
// 22 ms, up one level only after 120 consecutive frames under 12 ms. Never goes to 'off', never leaves 'off', clamps at high/low.
export function autoQuality({ current, frameMs }: { current: string; frameMs?: ArrayLike<number> | null }): string {
    const index = AUTO_LEVELS.indexOf(current);
    if (index < 0 || !frameMs) return current;
    const count = frameMs.length;
    const { downFrames, upFrames, downMs, upMs } = AUTO_QUALITY;
    if (count >= downFrames) {
        for (let item = 0; item < downFrames; item++) {
            const value = required(frameMs[count - downFrames + item], 'frameMs[index]');
            sorted[item] = Number.isFinite(value) ? value : downMs;
        }
        sorted.sort();
        const lower = required(sorted[downFrames / 2 - 1], 'sorted[lower median]');
        const upper = required(sorted[downFrames / 2], 'sorted[upper median]');
        const median = (lower + upper) / 2;
        if (median > downMs)
            return required(AUTO_LEVELS[Math.min(index + 1, AUTO_LEVELS.length - 1)], 'AUTO_LEVELS[up]');
    }
    if (count >= upFrames) {
        let calm = true;
        for (let item = count - upFrames; item < count; item++)
            if (!(required(frameMs[item], 'frameMs[item]') < upMs)) {
                calm = false;
                break;
            }
        if (calm) return required(AUTO_LEVELS[Math.max(index - 1, 0)], 'AUTO_LEVELS[down]');
    }
    return current;
}

// Stateful wrapper that makes autoQuality flap-proof: the window is cleared after every change (decisions need fresh frames),
// stalls are capped at 250 ms, and a step up that has to be undone soon after blocks further steps up for longer each time.
export function createQualityGovernor({
    quality = 'high',
    onChange,
}: { quality?: string; onChange?: (quality: string) => void } = {}) {
    let current = AUTO_LEVELS.includes(quality) ? quality : 'high';
    const frames: number[] = [];
    let pushes = 0;
    let lastUp = -Infinity;
    let blockedUntil = 0;
    let failures = 0;
    return {
        get quality() {
            return current;
        },
        // Feed one frame time (ms); returns the (possibly new) quality.
        push(ms: number) {
            if (!Number.isFinite(ms) || ms <= 0) return current;
            frames.push(Math.min(ms, 250));
            if (frames.length > AUTO_QUALITY.upFrames) frames.shift();
            pushes++;
            if (pushes % 5) return current;
            const next = autoQuality({ current, frameMs: frames });
            if (next === current) return current;
            const up = AUTO_LEVELS.indexOf(next) < AUTO_LEVELS.indexOf(current);
            if (up && pushes < blockedUntil) return current;
            if (up) lastUp = pushes;
            else if (pushes - lastUp < 900) {
                failures++;
                blockedUntil = pushes + 1800 * failures;
            }
            current = next;
            frames.length = 0;
            onChange?.(current);
            return current;
        },
        reset(next: string) {
            if (AUTO_LEVELS.includes(next)) current = next;
            frames.length = 0;
        },
    };
}
