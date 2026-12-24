// The photo mode, from a pause. The run stays there, the loop keeps drawing, and camera/photo.ts frames the view asked for.
//
// Its commands are elements of the script, in one that Blazor leaves empty: a drag runs at the pace of the images, and a
// photo never goes through the connection. The page hears of the way in and out (`OnPhotoMode`), and hides its own display
// by `data-photo`, in the same image.
import { required } from '../../shared/required.ts';
import { layoutClass, restoreCameraPose } from './camera.ts';
import { resetInput } from './input.ts';
import { listenToPhoto } from './photo-mode/controls.ts';
import { applyGrade, NATURAL } from './photo-mode/grade.ts';
import { announce, createToolbar, renderToolbar } from './photo-mode/toolbar.ts';
import type { PhotoToolbar } from './photo-mode/toolbar.ts';
import type { PhotoSession } from './photo-mode/session.ts';
import { frustumOf, limitView } from './photo-mode/view.ts';
import type { JourneyState } from './state.ts';

export type { GradeUniforms } from './photo-mode/grade.ts';
export type { PhotoSession } from './photo-mode/session.ts';

/** Kept from one photo to the next. */
let kept: Pick<PhotoSession, 'guides' | 'expanded'> | null = null;

/** Returns whether the mode has opened: the run must be in pause. */
export function enterPhoto(state: JourneyState) {
    const { camera, renderer, stage, playing, userPaused } = state;
    if (state.photo || !playing || !userPaused || !camera || !renderer || !stage) return false;
    const page = required(stage.closest<HTMLElement>('.journey'), '.journey'),
        root = required(page.querySelector('.journey-photo-root'), '.journey-photo-root');
    resetInput(state);
    const { x, y } = camera.position,
        { zoom } = camera;
    const photo = createPhoto(state, { x, y, zoom, exposure: renderer.toneMappingExposure }, createToolbar(root));
    state.photo = photo;
    limitView(state, photo);
    page.dataset['photo'] = 'on';
    renderToolbar(photo);
    listenToPhoto({ state, photo, stage, exit: () => exitPhoto(state) });
    announce(photo, 'Mode photo. La course reste en pause. Échap pour revenir.');
    // On a phone held sideways, there is no room for the title.
    const { title, capture } = photo.toolbar;
    title.focus({ preventScroll: true });
    if (document.activeElement !== title) capture.focus({ preventScroll: true });
    tellPage(state, true);
    return true;
}

function createPhoto(state: JourneyState, entry: PhotoSession['entry'], toolbar: PhotoToolbar): PhotoSession {
    const layout = layoutClass(state.size.width, state.size.height);
    return {
        entry,
        view: { x: entry.x, y: entry.y, zoom: entry.zoom },
        snap: true,
        limits: { minZoom: 1, maxZoom: 1, left: 0, right: 0, bottom: 0, top: 0 },
        frustum: frustumOf(state),
        layout,
        turned: false,
        grade: NATURAL,
        guides: kept?.guides ?? false,
        shown: true,
        expanded: kept?.expanded ?? layout === 'desktop',
        capturing: false,
        pointers: new Map(),
        pinch: null,
        toolbar,
        closing: new AbortController(),
    };
}

/** Back to the pause. */
export function exitPhoto(state: JourneyState) {
    closePhoto(state);
    tellPage(state, false);
}

/** Gives the game its picture back. At the end of a run, the page is already on its way elsewhere. */
export function closePhoto(state: JourneyState) {
    const { photo, stage } = state;
    if (!photo) return;
    state.photo = null;
    kept = { guides: photo.guides, expanded: photo.expanded };
    photo.closing.abort();
    photo.toolbar.layer.remove();
    applyGrade(state, photo, NATURAL);
    delete stage?.closest<HTMLElement>('.journey')?.dataset['photo'];
    restoreCameraPose(state, photo.entry);
}

function tellPage({ dotnet }: JourneyState, open: boolean) {
    dotnet?.invokeMethodAsync('OnPhotoMode', open).catch(() => {});
}
