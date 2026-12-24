import type { Frustum, LayoutClass, PhotoLimits, PhotoView } from '../camera.ts';
import type { PhotoGrade } from './grade.ts';
import type { PhotoToolbar } from './toolbar.ts';

/** The photo mode, as long as it is open: `state.photo` is null the rest of the time. */
export interface PhotoSession {
    /** The pose and the light of the game, given back on the way out. */
    readonly entry: PhotoView & { exposure: number };
    /** Where the camera goes. It eases there, or cuts to it when `snap` is set. */
    readonly view: PhotoView;
    snap: boolean;
    limits: PhotoLimits;
    frustum: Frustum;
    layout: LayoutClass;
    /** The screen has turned since: the zoom of the entry is that of the new layout. */
    turned: boolean;
    grade: PhotoGrade;
    guides: boolean;
    /** The commands are there, and their rows of options are open. */
    shown: boolean;
    expanded: boolean;
    capturing: boolean;
    readonly pointers: Map<number, { x: number; y: number }>;
    /** Between two fingers: their distance, and the point in the middle. */
    pinch: { distance: number; x: number; y: number } | null;
    readonly toolbar: PhotoToolbar;
    /** Aborted on the way out: all the listeners of the mode go with it. */
    readonly closing: AbortController;
}
