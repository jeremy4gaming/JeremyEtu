// A photo is the image on the screen, saved as a PNG file. The browser keeps the pixels of a canvas only until it shows them:
// they are read in the same turn as the loop draws them.
import type { JourneyState } from '../state.ts';
import type { PhotoSession } from './session.ts';
import { announce, renderToolbar } from './toolbar.ts';

/** `horizons-aube-des-dunes-20260905-070309.png`, by the clock of the player. */
export function photoFileName(landscape: string, date: Date) {
    const digits = (value: number, length = 2) => String(value).padStart(length, '0');
    const day = `${digits(date.getFullYear(), 4)}${digits(date.getMonth() + 1)}${digits(date.getDate())}`;
    const time = `${digits(date.getHours())}${digits(date.getMinutes())}${digits(date.getSeconds())}`;
    return `horizons-${landscape}-${day}-${time}.png`;
}

export async function capturePhoto(state: JourneyState, photo: PhotoSession) {
    if (photo.capturing) return;
    photo.capturing = true;
    // The photo is of the view that was asked for, not of the camera on its way there.
    photo.snap = true;
    renderToolbar(photo);
    announce(photo, 'Capture…');
    try {
        const canvas = await nextImage(state, photo.closing.signal);
        if (!canvas) return;
        const fileName = photoFileName(landscapeOf(state), new Date());
        download(await toPng(canvas), fileName);
        flash(photo.toolbar.flash);
        announce(photo, `Photo enregistrée : ${fileName}`);
    } catch (error) {
        announce(photo, 'La capture a échoué. Réessaie.');
        console.warn('[horizons] photo:', error);
    } finally {
        photo.capturing = false;
        renderToolbar(photo);
    }
}

const landscapeOf = ({ sequence, camera, level, x }: JourneyState) =>
    sequence?.segmentAt(camera?.position.x ?? x).level.id ?? level?.id ?? 'voyage';

/**
 * three asks for its next image before it draws one: a callback asked for now runs right after the next drawing. Null when
 * the mode is closed in the meantime.
 */
function nextImage(state: JourneyState, closing: AbortSignal) {
    const { promise, resolve, reject } = Promise.withResolvers<HTMLCanvasElement | null>();
    const drawn = state.frame;
    const read = () => {
        if (closing.aborted || !state.renderer) resolve(null);
        else if (state.frame === drawn) requestAnimationFrame(read);
        else
            try {
                resolve(overSky(state, state.renderer.domElement));
            } catch (error) {
                reject(error);
            }
    };
    requestAnimationFrame(read);
    return promise;
}

/** The canvas is transparent where the page shows its own sky: the photo gets one too. */
function overSky({ level }: JourneyState, image: HTMLCanvasElement) {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('No 2D canvas.');
    if (level) {
        const sky = context.createLinearGradient(0, 0, 0, canvas.height);
        sky.addColorStop(0.02, level.skyTop);
        sky.addColorStop(0.78, level.skyBottom);
        sky.addColorStop(1, level.midColor);
        context.fillStyle = sky;
        context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0);
    return canvas;
}

function toPng(canvas: HTMLCanvasElement) {
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Empty photo.'))), 'image/png');
    return promise;
}

function download(photo: Blob, fileName: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(photo);
    link.download = fileName;
    link.click();
    // The browser may still be reading it.
    setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

function flash(element: HTMLElement) {
    element.classList.remove('is-on');
    // Read between the two, the layout starts the animation again.
    element.getBoundingClientRect();
    element.classList.add('is-on');
}
