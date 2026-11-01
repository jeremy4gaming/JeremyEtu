// Photo-mode view moves (pan, zoom, recentre) and the frustum / limits measure.
import {
    photoLimits,
    clampPhotoView,
    zoomPhotoView,
    skyViewHeight,
    loadedRange,
    layoutClass,
    playZoom,
} from '../Camera.ts';
import type { JourneyState } from '../State.ts';
import { CHUNK_SIZE } from '../State.ts';
import { photoOf } from './session.ts';
import type { PhotoSession } from './session.ts';

export const KEY_PAN = 0.06; // fraction of the visible height per arrow press (×3 with Shift)
export const KEY_ZOOM = 1.15;
export const WHEEL_ZOOM = 0.0015; // per wheel pixel (exp)

// Frustum (camera extents at zoom 1) and limits; again on resize. A resize that
// changes the layout (phone rotation) re-bases the entry zoom on the new play
// zoom and forbids zooming out past it: the portrait zoom-out would otherwise
// show beyond the landscape sky plane (black bands, R4 screenshot).
export function measure(state: JourneyState) {
    const photo = photoOf(state),
        camera = state.camera,
        stage = state.stage;
    if (!photo || !camera || !stage) return;
    const width = Math.max(stage.clientWidth, 1),
        height = Math.max(stage.clientHeight, 1);
    const layout = layoutClass(width, height);
    const relayout = photo.layout !== null && photo.layout !== layout;
    photo.layout = layout;
    if (relayout) {
        photo.entry.zoom = playZoom(state);
        photo.view.zoom = Math.max(photo.view.zoom, photo.entry.zoom);
        photo.snap = true;
    }
    photo.frustum = { width: camera.right - camera.left, height: camera.top - camera.bottom };
    photo.limits = photoLimits(
        photo.entry,
        photo.frustum,
        relayout || photo.rebased ? 0 : skyViewHeight(width, height),
        loadedRange(state.chunks?.keys?.() ?? [], CHUNK_SIZE)
    );
    if (relayout) photo.rebased = true;
    clampPhotoView(photo.view, photo.limits, photo.frustum);
}

export function unitsPerPixel(photo: PhotoSession, stage: HTMLElement) {
    return photo.frustum.height / photo.view.zoom / Math.max(stage.clientHeight, 1);
}

export function pan(photo: PhotoSession, dx: number, dy: number, direct?: boolean) {
    photo.view.x += dx;
    photo.view.y += dy;
    clampPhotoView(photo.view, photo.limits, photo.frustum);
    if (direct) photo.snap = true;
}

// clientX/Y → camera-plane point under it (for zoom about the cursor).
export function focusAt(photo: PhotoSession, stage: HTMLElement, clientX: number, clientY: number) {
    const rect = stage.getBoundingClientRect(),
        view = photo.view,
        unit = unitsPerPixel(photo, stage);
    return {
        x: view.x + (clientX - rect.left - rect.width / 2) * unit,
        y: view.y - (clientY - rect.top - rect.height / 2) * unit,
    };
}

export function zoom(
    photo: PhotoSession,
    factor: number,
    focus: { x: number; y: number } | null = null,
    direct: boolean = false
) {
    zoomPhotoView(photo.view, factor, photo.limits, photo.frustum, focus?.x ?? photo.view.x, focus?.y ?? photo.view.y);
    if (direct) photo.snap = true;
}

export function recentre(photo: PhotoSession) {
    photo.view.x = photo.entry.x;
    photo.view.y = photo.entry.y;
    photo.view.zoom = photo.entry.zoom;
    clampPhotoView(photo.view, photo.limits, photo.frustum);
}
