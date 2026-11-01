// Photo-mode session state shared by the photomode/ modules. `state.photo` is owned
// by PhotoMode.js (richer than State.js's `{ active }`); the types below describe it.
import type { Frustum, LayoutClass, PhotoLimits, PhotoView } from '../Camera.ts';
import type { JourneyState } from '../State.ts';

export type PhotoEntry = PhotoView & { exposure: number };
export interface PhotoGrade {
    id: string;
    label: string;
    exposure: number;
    saturation: number;
    tint: readonly number[];
}
export interface GradeUniforms {
    saturation: { value: number };
    tint: { value: { set?: (x: number, y: number, z: number) => unknown } };
}
export interface PhotoDom {
    root: HTMLElement;
    owned: boolean;
    layer: HTMLElement;
    title: HTMLElement;
    bar: HTMLElement;
    show: HTMLElement;
    status: HTMLElement;
    flash: HTMLElement;
    guides: HTMLElement;
    hide: HTMLElement;
    capture: HTMLButtonElement;
    more: HTMLElement;
    moreBody: HTMLElement;
    grades: HTMLElement[];
}
export interface PhotoListeners {
    click: (event: MouseEvent) => void;
    keyDown: (event: KeyboardEvent) => void;
    pointerDown: (event: PointerEvent) => void;
    pointerMove: (event: PointerEvent) => void;
    pointerUp: (event: PointerEvent) => void;
    wheel: (event: WheelEvent) => void;
    resize: () => void;
    blur: () => void;
}
export interface PhotoSession {
    active: boolean;
    view: PhotoView;
    entry: PhotoEntry;
    limits: PhotoLimits;
    frustum: Frustum;
    snap: boolean;
    grade: string;
    guides: boolean;
    ui: boolean;
    busy: boolean;
    dom: PhotoDom | null;
    listeners: PhotoListeners | null;
    pointers: Map<number, { x: number; y: number }>;
    pinch: { distance: number; x: number; y: number } | null;
    expanded: boolean | null;
    layout: LayoutClass | null;
    rebased: boolean;
}

export function photoOf(state: JourneyState | null | undefined) {
    return (state?.photo ?? null) as PhotoSession | null;
}

export function host(state: JourneyState) {
    return state.stage?.parentElement ?? null;
}

export function setStatus(state: JourneyState, text: string) {
    const status = photoOf(state)?.dom?.status;
    if (status) status.textContent = text;
}
