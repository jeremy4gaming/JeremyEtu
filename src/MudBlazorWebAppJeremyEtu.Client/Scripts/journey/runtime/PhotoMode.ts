// Photo mode (R3, research/presentation.md §4.11). UI-owned; entered from the
// pause dialog (Razor button → orchestrator `enterPhoto`) or P while paused
// (Input.js → the same export). The run stays paused (state.userPaused is never
// touched here) and the render loop keeps drawing; Camera.js frames the view
// from `state.photo` each frame.
//
// state.photo = { active, view: {x,y,zoom}, entry: {x,y,zoom,exposure}, limits,
//   frustum, snap, grade, guides, ui, busy, dom, listeners, pointers, pinch }
//
// Everything interactive is JS DOM inside Razor's empty `.journey-photo-root`
// (never diffed by Blazor): drags and pinches run at frame rate and the image
// bytes never cross the Blazor circuit. Razor only learns the phase through
// `OnPhotoMode(active)` (to hide / restore the pause dialog and return focus).
// `.journey[data-photo]` (set here, never rendered by Razor) hides the HUD and
// the header through CSS on the same frame.
//
// This module holds the session entry / exit; the parts live in ./photomode/
// (session, grade, view, toolbar, options, capture, listeners).
import { layoutClass, restoreCameraPose } from './Camera.ts';
import { resetInput } from './Input.ts';
import type { JourneyState } from './State.ts';
import { applyGrade, PHOTO_GRADES } from './photomode/grade.ts';
import { attachListeners, detachListeners } from './photomode/listeners.ts';
import { host, photoOf, setStatus } from './photomode/session.ts';
import { measure } from './photomode/view.ts';
import { mountToolbar, unmountToolbar } from './photomode/toolbar.ts';

export type {
    PhotoEntry,
    PhotoGrade,
    GradeUniforms,
    PhotoDom,
    PhotoListeners,
    PhotoSession,
} from './photomode/session.ts';
export { photoFileName, capturePhoto } from './photomode/capture.ts';
export { gradeById } from './photomode/grade.ts';
export { setPhotoOption } from './photomode/options.ts';

export function canEnterPhoto(state: JourneyState | null | undefined) {
    return !!(
        state &&
        !state.disposed &&
        state.playing &&
        state.userPaused &&
        !state.finished &&
        state.level &&
        state.camera &&
        state.renderer &&
        state.stage
    );
}

function notify(state: JourneyState, active: boolean) {
    state.dotnet?.invokeMethodAsync('OnPhotoMode', active).catch(() => {});
}

// ---------------------------------------------------------------- enter / exit
export function enterPhoto(state: JourneyState | null | undefined) {
    if (photoOf(state)?.active) return true;
    if (!state || !canEnterPhoto(state)) return false;
    const camera = state.camera,
        renderer = state.renderer;
    if (!camera || !renderer) return false;
    let photo = photoOf(state);
    if (!photo) {
        // view / entry / limits / frustum are placeholders, overwritten below before the mode goes active.
        photo = {
            active: false,
            view: { x: 0, y: 0, zoom: 1 },
            entry: { x: 0, y: 0, zoom: 1, exposure: 1 },
            limits: { minZoom: 1, maxZoom: 1, left: 0, right: 0, bottom: 0, top: 0 },
            frustum: { width: 0, height: 0 },
            snap: false,
            grade: 'naturelle',
            guides: false,
            ui: true,
            busy: false,
            dom: null,
            listeners: null,
            pointers: new Map(),
            pinch: null,
            expanded: null,
            layout: null,
            rebased: false,
        };
        state.photo = photo;
    }
    // Options open by default on desktop only; the choice is kept for the session.
    photo.expanded ??= defaultExpanded(state);
    resetInput(state);
    photo.entry = {
        x: camera.position.x,
        y: camera.position.y,
        zoom: camera.zoom || 1,
        exposure: renderer.toneMappingExposure ?? 1,
    };
    photo.view = { x: photo.entry.x, y: photo.entry.y, zoom: photo.entry.zoom };
    photo.grade = 'naturelle';
    photo.ui = true;
    photo.busy = false;
    photo.pointers.clear();
    photo.pinch = null;
    photo.layout = null;
    photo.rebased = false;
    measure(state);
    photo.snap = true;
    photo.active = true;
    const element = host(state);
    if (element) element.dataset['photo'] = 'on';
    mountToolbar(state);
    attachListeners(state, () => exitPhoto(state));
    setStatus(state, 'Mode photo. La course reste en pause. Échap pour revenir.');
    // The heading (read as « Mode photo » + help); hidden on short landscape
    // screens, where focus lands on [Capturer] instead.
    photo.dom?.title.focus({ preventScroll: true });
    if (photo.dom && document.activeElement !== photo.dom.title) photo.dom.capture.focus({ preventScroll: true });
    notify(state, true);
    return true;
}

// options.notify = false when the orchestrator tears down (endRun, dispose).
export function exitPhoto(state: JourneyState | null | undefined, { notify: tell = true }: { notify?: boolean } = {}) {
    const photo = photoOf(state);
    if (!state || !photo?.active) return false;
    photo.active = false;
    photo.busy = false;
    detachListeners(state);
    unmountToolbar(state);
    applyGrade(state, PHOTO_GRADES[0]);
    if (state.renderer && Number.isFinite(photo.entry?.exposure))
        state.renderer.toneMappingExposure = photo.entry.exposure;
    const element = host(state);
    if (element) delete element.dataset['photo'];
    restoreCameraPose(state, photo.entry);
    if (tell) notify(state, false);
    return true;
}

export function disposePhoto(state: JourneyState | null | undefined) {
    exitPhoto(state, { notify: false });
    if (state) state.photo = null;
}

function defaultExpanded(state: JourneyState) {
    const stage = state.stage;
    return layoutClass(Math.max(stage?.clientWidth ?? 0, 1), Math.max(stage?.clientHeight ?? 0, 1)) === 'desktop';
}
