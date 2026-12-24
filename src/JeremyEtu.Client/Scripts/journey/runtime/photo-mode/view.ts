// The view of a photo: moved, zoomed, brought back. camera/photo.ts holds the geometry and leads the camera there.
import { required } from '../../../shared/required.ts';
import {
    clampPhotoView,
    layoutClass,
    loadedRange,
    photoLimits,
    playZoom,
    skyViewHeight,
    zoomPhotoView,
} from '../camera.ts';
import type { Frustum } from '../camera.ts';
import { CHUNK_SIZE } from '../state.ts';
import type { JourneyState } from '../state.ts';
import type { PhotoSession } from './session.ts';

/** What the camera shows at zoom 1. */
export function frustumOf(state: JourneyState): Frustum {
    const { left, right, top, bottom } = required(state.camera, 'camera');
    return { width: right - left, height: top - bottom };
}

/** How far the view can go; again when the window changes. */
export function limitView(state: JourneyState, photo: PhotoSession) {
    const { width, height } = state.size;
    const layout = layoutClass(width, height);
    if (photo.layout !== layout) {
        // A phone that turns: from the zoom of the game in the new layout, and no further out, where the sky would end.
        photo.layout = layout;
        photo.turned = true;
        photo.entry.zoom = playZoom(state);
        photo.view.zoom = Math.max(photo.view.zoom, photo.entry.zoom);
        photo.snap = true;
    }
    photo.frustum = frustumOf(state);
    photo.limits = photoLimits(
        photo.entry,
        photo.frustum,
        photo.turned ? 0 : skyViewHeight(width, height),
        loadedRange(state.chunks.keys(), CHUNK_SIZE)
    );
    clampPhotoView(photo.view, photo.limits, photo.frustum);
}

export const unitsPerPixel = (photo: PhotoSession, stage: HTMLElement) =>
    photo.frustum.height / photo.view.zoom / Math.max(stage.clientHeight, 1);

/** The point of the landscape under this one of the page. */
export function pointAt(photo: PhotoSession, stage: HTMLElement, clientX: number, clientY: number) {
    const { left, top, width, height } = stage.getBoundingClientRect(),
        unit = unitsPerPixel(photo, stage);
    return {
        x: photo.view.x + (clientX - left - width / 2) * unit,
        y: photo.view.y - (clientY - top - height / 2) * unit,
    };
}

export function pan(photo: PhotoSession, x: number, y: number) {
    photo.view.x += x;
    photo.view.y += y;
    clampPhotoView(photo.view, photo.limits, photo.frustum);
}

/** Around a point, which stays where it is on the screen. */
export function zoom(photo: PhotoSession, factor: number, around: { x: number; y: number } = photo.view) {
    zoomPhotoView(photo.view, factor, photo.limits, photo.frustum, around.x, around.y);
}

export function recentre({ view, entry, limits, frustum }: PhotoSession) {
    view.x = entry.x;
    view.y = entry.y;
    view.zoom = entry.zoom;
    clampPhotoView(view, limits, frustum);
}
