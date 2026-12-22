// Photo-mode capture: PNG download of the current frame. WebGPU canvases have no
// preserveDrawingBuffer (risk R4): the canvas is read in the same rAF turn as the
// loop's render, before the frame is presented. The loop's callback for the next
// frame is already queued (Render.js requests it first thing), so a callback
// queued now runs right after that render; the loop then holds a new frame id,
// which proves it drew first. The pixels are copied onto an opaque 2D canvas over
// the stage's sky gradient (what the player sees where the canvas is transparent),
// which also covers the WebGL2 fallback.
import type { JourneyState } from '../State.ts';
import { renderToolbar } from './toolbar.ts';
import { photoOf, setStatus } from './session.ts';

// `horizons-{biome}-{yyyymmdd}-{hhmmss}.png`; biome = level id slug. Pure.
export function photoFileName(biome: unknown, date: Date = new Date()) {
    const slug =
        (typeof biome === 'string' ? biome : '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40) || 'voyage';
    const two = (value: number) => String(value).padStart(2, '0');
    const day = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`;
    const time = `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
    return `horizons-${slug}-${day}-${time}.png`;
}

// Copies the rendered canvas onto an opaque 2D canvas over the sky gradient.
function copyFrame(state: JourneyState, source: HTMLCanvasElement): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('2D canvas unavailable.');
    const level = state.level;
    const sky = context.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0.02, level?.skyTop ?? '#263f69');
    sky.addColorStop(0.78, level?.skyBottom ?? '#f6b68a');
    sky.addColorStop(1, level?.midColor ?? level?.skyBottom ?? '#dc9c82');
    context.fillStyle = sky;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0);
    return canvas;
}

function grabFrame(state: JourneyState): Promise<HTMLCanvasElement> {
    return new Promise((resolve, reject) => {
        const expected = state.frame;
        let tries = 0;
        const grab = () => {
            if (state.disposed || !state.renderer || !state.photo?.active) {
                reject(new Error('Photo mode closed.'));
                return;
            }
            if (state.frame === expected && tries++ < 3) {
                requestAnimationFrame(grab);
                return;
            }
            try {
                resolve(copyFrame(state, state.renderer.domElement));
            } catch (error) {
                reject(error);
            }
        };
        requestAnimationFrame(grab);
    });
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob && blob.size > 0 ? resolve(blob) : reject(new Error('Empty capture.'))),
            'image/png'
        );
    });
}

function download(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function biomeId(state: JourneyState) {
    const x = state.camera?.position.x ?? state.x;
    return state.sequence?.segmentAt?.(x)?.level?.id ?? state.level?.id ?? 'voyage';
}

function flash(state: JourneyState) {
    const element = photoOf(state)?.dom?.flash;
    if (!element) return;
    element.classList.remove('is-on');
    element.getBoundingClientRect(); // forces a reflow, which restarts the CSS animation
    element.classList.add('is-on');
}

// Resolves { fileName } once the PNG download was handed to the browser, or null.
export async function capturePhoto(state: JourneyState | null | undefined) {
    const photo = photoOf(state);
    if (!state || !photo?.active || photo.busy) return null;
    photo.busy = true;
    photo.snap = true; // the captured frame shows the target view, not an easing step
    renderToolbar(state);
    setStatus(state, 'Capture…');
    try {
        const blob = await toPng(await grabFrame(state));
        const fileName = photoFileName(biomeId(state));
        download(blob, fileName);
        flash(state);
        setStatus(state, `Photo enregistrée : ${fileName}`);
        return { fileName };
    } catch (error) {
        if (photo.active) setStatus(state, 'La capture a échoué. Réessayez.');
        console.warn('Journey photo capture failed:', error);
        return null;
    } finally {
        photo.busy = false;
        if (photo.active) renderToolbar(state);
    }
}
