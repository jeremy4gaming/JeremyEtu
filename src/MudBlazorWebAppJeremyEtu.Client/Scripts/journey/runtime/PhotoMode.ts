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
import {
    photoLimits,
    clampPhotoView,
    zoomPhotoView,
    skyViewHeight,
    loadedRange,
    restoreCameraPose,
    layoutClass,
    playZoom,
} from './Camera.ts';
import { isTextEntry, isTyping, resetInput } from './Input.ts';
import { CHUNK_SIZE, type JourneyState } from './State.ts';
import type { PhotoView, PhotoLimits, Frustum, LayoutClass } from './Camera.ts';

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

// PhotoMode.js owns `state.photo` (richer than State.js's `{ active }`) and `state.grade` (set by Render.js).
function photoOf(state: JourneyState | null | undefined) {
    return (state?.photo ?? null) as PhotoSession | null;
}

function gradeOf(state: JourneyState) {
    return state.grade;
}

// Original grades, built only from cheap uniforms: exposure (renderer
// toneMappingExposure, multiplied) and, when Render.js exposes them
// (`state.grade = { saturation, tint }`, GameDirector), a saturation factor on
// top of the pipeline's own and a linear tint before tone mapping. Without those
// uniforms the ambiance group is not offered (exposure alone is not a grade).
const PHOTO_GRADES: readonly Readonly<PhotoGrade>[] = Object.freeze([
    Object.freeze({ id: 'naturelle', label: 'Naturelle', exposure: 1, saturation: 1, tint: Object.freeze([1, 1, 1]) }),
    Object.freeze({
        id: 'aube',
        label: 'Aube dorée',
        exposure: 1.06,
        saturation: 1.12,
        tint: Object.freeze([1.07, 0.99, 0.87]),
    }),
    Object.freeze({ id: 'encre', label: 'Encre', exposure: 1.1, saturation: 0, tint: Object.freeze([1.04, 1, 0.93]) }),
    Object.freeze({
        id: 'nuit',
        label: 'Nuit claire',
        exposure: 0.82,
        saturation: 0.7,
        tint: Object.freeze([0.86, 0.95, 1.1]),
    }),
]);

const KEY_PAN = 0.06; // fraction of the visible height per arrow press (×3 with Shift)
const KEY_ZOOM = 1.15;
const WHEEL_ZOOM = 0.0015; // per wheel pixel (exp)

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

export function gradeById(id: unknown) {
    return PHOTO_GRADES.find((grade) => grade.id === id) ?? PHOTO_GRADES[0];
}

function gradesAvailable(state: JourneyState) {
    const grade = gradeOf(state);
    return !!(grade?.saturation && grade?.tint);
}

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

function host(state: JourneyState) {
    return state.stage?.parentElement ?? null;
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
    if (element) element.dataset.photo = 'on';
    mountToolbar(state);
    attachListeners(state);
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
    if (element) delete element.dataset.photo;
    restoreCameraPose(state, photo.entry);
    if (tell) notify(state, false);
    return true;
}

export function disposePhoto(state: JourneyState | null | undefined) {
    exitPhoto(state, { notify: false });
    if (state) state.photo = null;
}

// name: 'grade' (id) | 'guides' (bool) | 'ui' (bool) | 'expanded' (bool, the
// « Options » rows). Returns the applied value.
export function setPhotoOption(state: JourneyState | null | undefined, name: string, value: unknown) {
    const photo = photoOf(state);
    if (!state || !photo?.active) return null;
    if (name === 'grade') {
        if (!gradesAvailable(state)) return photo.grade;
        const grade = gradeById(value);
        photo.grade = grade.id;
        applyGrade(state, grade);
    } else if (name === 'guides') {
        photo.guides = !!value;
    } else if (name === 'ui') {
        photo.ui = !!value;
    } else if (name === 'expanded') {
        photo.expanded = !!value;
    } else return null;
    renderToolbar(state);
    return photo[name];
}

function applyGrade(state: JourneyState, grade: Readonly<PhotoGrade>) {
    const photo = photoOf(state);
    if (state.renderer && photo && Number.isFinite(photo.entry?.exposure))
        state.renderer.toneMappingExposure = photo.entry.exposure * grade.exposure;
    const uniforms = gradeOf(state);
    if (!gradesAvailable(state) || !uniforms) return;
    uniforms.saturation.value = grade.saturation;
    const tint = uniforms.tint.value;
    if (tint?.set) tint.set(grade.tint[0], grade.tint[1], grade.tint[2]);
}

// Frustum (camera extents at zoom 1) and limits; again on resize. A resize that
// changes the layout (phone rotation) re-bases the entry zoom on the new play
// zoom and forbids zooming out past it: the portrait zoom-out would otherwise
// show beyond the landscape sky plane (black bands, R4 screenshot).
function measure(state: JourneyState) {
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

function defaultExpanded(state: JourneyState) {
    const stage = state.stage;
    return layoutClass(Math.max(stage?.clientWidth ?? 0, 1), Math.max(stage?.clientHeight ?? 0, 1)) === 'desktop';
}

// ---------------------------------------------------------------- view moves
function unitsPerPixel(photo: PhotoSession, stage: HTMLElement) {
    return photo.frustum.height / photo.view.zoom / Math.max(stage.clientHeight, 1);
}

function pan(photo: PhotoSession, dx: number, dy: number, direct?: boolean) {
    photo.view.x += dx;
    photo.view.y += dy;
    clampPhotoView(photo.view, photo.limits, photo.frustum);
    if (direct) photo.snap = true;
}

// clientX/Y → camera-plane point under it (for zoom about the cursor).
function focusAt(photo: PhotoSession, stage: HTMLElement, clientX: number, clientY: number) {
    const rect = stage.getBoundingClientRect(),
        view = photo.view,
        unit = unitsPerPixel(photo, stage);
    return {
        x: view.x + (clientX - rect.left - rect.width / 2) * unit,
        y: view.y - (clientY - rect.top - rect.height / 2) * unit,
    };
}

function zoom(
    photo: PhotoSession,
    factor: number,
    focus: { x: number; y: number } | null = null,
    direct: boolean = false
) {
    zoomPhotoView(photo.view, factor, photo.limits, photo.frustum, focus?.x ?? photo.view.x, focus?.y ?? photo.view.y);
    if (direct) photo.snap = true;
}

function recentre(photo: PhotoSession) {
    photo.view.x = photo.entry.x;
    photo.view.y = photo.entry.y;
    photo.view.zoom = photo.entry.zoom;
    clampPhotoView(photo.view, photo.limits, photo.frustum);
}

// ---------------------------------------------------------------- capture
// WebGPU canvases have no preserveDrawingBuffer (risk R4): the canvas is read in
// the same rAF turn as the loop's render, before the frame is presented. The
// loop's callback for the next frame is already queued (Render.js requests it
// first thing), so a callback queued now runs right after that render; the loop
// then holds a new frame id, which proves it drew first. The pixels are copied
// onto an opaque 2D canvas over the stage's sky gradient (what the player sees
// where the canvas is transparent), which also covers the WebGL2 fallback.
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
                const source = state.renderer.domElement;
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
                resolve(canvas);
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

function flash(state: JourneyState) {
    const element = photoOf(state)?.dom?.flash;
    if (!element) return;
    element.classList.remove('is-on');
    void element.offsetWidth; // restart the CSS animation
    element.classList.add('is-on');
}

// ---------------------------------------------------------------- toolbar DOM
const ICON = (name: string) =>
    `<svg class="hz-icon" aria-hidden="true" focusable="false"><use href="#hz-i-${name}"></use></svg>`;

// Docked toolbar (ISS-033): a top-right panel on desktop and landscape, a top
// sheet in portrait, so it never sits over the rider (play frame: left third,
// lower half). The first rows (title, Options, Capturer / Masquer / Quitter)
// are always there; « Options » folds the help, ambiances and zoom rows. The
// whole bar fades out while a drag or pinch is in progress (CSS on
// `data-photo="drag"`), so the subject is never hidden while framing.
function toolbarMarkup(grades: boolean) {
    const gradeButtons = grades
        ? `
            <div class="hz-photo-row hz-photo-grades" role="group" aria-label="Ambiance">
                <span class="hz-photo-label" aria-hidden="true">Ambiance</span>
                ${PHOTO_GRADES.map((grade) => `<button type="button" data-grade="${grade.id}" aria-pressed="false">${grade.label}</button>`).join('')}
            </div>`
        : '';
    return `
        <div class="hz-photo-guides" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <div class="hz-photo-flash" aria-hidden="true"></div>
        <section class="hz-photo-bar" aria-labelledby="hz-photo-title" aria-describedby="hz-photo-help">
            <div class="hz-photo-head">
                <h2 id="hz-photo-title" class="hz-photo-title" tabindex="-1">${ICON('photo')}Mode photo</h2>
                <button type="button" class="hz-photo-more-toggle" data-act="more" aria-expanded="false" aria-controls="hz-photo-more">${ICON('settings')}Options</button>
            </div>
            <div class="hz-photo-row hz-photo-main">
                <button type="button" class="is-primary" data-act="capture" aria-keyshortcuts="Enter C">${ICON('photo')}Capturer <kbd aria-hidden="true">⏎</kbd></button>
                <button type="button" data-act="hide" aria-keyshortcuts="H">Masquer <kbd aria-hidden="true">H</kbd></button>
                <button type="button" data-act="exit" aria-keyshortcuts="Escape">${ICON('back')}Quitter <kbd aria-hidden="true">Échap</kbd></button>
            </div>
            <div class="hz-photo-more" id="hz-photo-more">
                <p id="hz-photo-help" class="hz-photo-help">Cadrer : glisser ou ← ↑ → ↓ · zoom : molette, pincer ou + − · 0 pour recentrer</p>
                ${gradeButtons}
                <div class="hz-photo-row">
                    <button type="button" data-act="zoom-out" aria-label="Zoom arrière" aria-keyshortcuts="-">−</button>
                    <button type="button" data-act="zoom-in" aria-label="Zoom avant" aria-keyshortcuts="+">+</button>
                    <button type="button" data-act="recentre" aria-keyshortcuts="0">Recentrer</button>
                    <button type="button" data-act="guides" aria-pressed="false" aria-keyshortcuts="G">Repères <kbd aria-hidden="true">G</kbd></button>
                </div>
            </div>
            <p class="hz-photo-status" role="status" aria-live="polite" aria-atomic="true"></p>
        </section>
        <button type="button" class="hz-photo-show" data-act="show" aria-keyshortcuts="H" hidden>${ICON('photo')}Afficher les commandes <kbd aria-hidden="true">H</kbd></button>`;
}

function mountToolbar(state: JourneyState) {
    const photo = photoOf(state),
        parent = host(state);
    if (!photo || !parent) return;
    let root = parent.querySelector<HTMLElement>(':scope > .journey-photo-root');
    const owned = !root;
    if (!root) {
        // Razor predates the root: own a temporary one
        root = document.createElement('div');
        root.className = 'journey-photo-root';
        parent.appendChild(root);
    }
    const layer = document.createElement('div');
    layer.className = 'hz-photo';
    layer.innerHTML = toolbarMarkup(gradesAvailable(state));
    root.appendChild(layer);
    // The markup above always contains these parts.
    const part = (selector: string) => layer.querySelector(selector) as HTMLElement;
    photo.dom = {
        root,
        owned,
        layer,
        title: part('.hz-photo-title'),
        bar: part('.hz-photo-bar'),
        show: part('.hz-photo-show'),
        status: part('.hz-photo-status'),
        flash: part('.hz-photo-flash'),
        guides: part('[data-act="guides"]'),
        hide: part('[data-act="hide"]'),
        capture: part('[data-act="capture"]') as HTMLButtonElement,
        more: part('[data-act="more"]'),
        moreBody: part('.hz-photo-more'),
        grades: [...layer.querySelectorAll<HTMLElement>('[data-grade]')],
    };
    renderToolbar(state);
}

function unmountToolbar(state: JourneyState) {
    const photo = photoOf(state);
    const dom = photo?.dom;
    if (!photo || !dom) return;
    dom.layer.remove();
    if (dom.owned) dom.root.remove();
    photo.dom = null;
}

function renderToolbar(state: JourneyState) {
    const photo = photoOf(state),
        dom = photo?.dom;
    if (!photo || !dom) return;
    dom.layer.dataset.guides = photo.guides ? 'on' : 'off';
    dom.guides.setAttribute('aria-pressed', photo.guides ? 'true' : 'false');
    dom.bar.hidden = !photo.ui;
    dom.show.hidden = photo.ui;
    dom.bar.dataset.expanded = photo.expanded ? 'true' : 'false';
    dom.more.setAttribute('aria-expanded', photo.expanded ? 'true' : 'false');
    dom.moreBody.hidden = !photo.expanded;
    dom.capture.disabled = photo.busy;
    dom.capture.setAttribute('aria-busy', photo.busy ? 'true' : 'false');
    for (const button of dom.grades)
        button.setAttribute('aria-pressed', button.dataset.grade === photo.grade ? 'true' : 'false');
}

function setStatus(state: JourneyState, text: string) {
    const status = photoOf(state)?.dom?.status;
    if (status) status.textContent = text;
}

// Hiding the commands keeps one small « Afficher » button so keyboard and
// screen-reader users are never left without a focus target.
function toggleUi(state: JourneyState) {
    const photo = photoOf(state);
    if (!photo) return;
    setPhotoOption(state, 'ui', !photo.ui);
    (photo.ui ? photo.dom?.hide : photo.dom?.show)?.focus({ preventScroll: true });
}

function toggleGuides(state: JourneyState) {
    const on = setPhotoOption(state, 'guides', !photoOf(state)?.guides);
    setStatus(state, on ? 'Repères des tiers affichés.' : 'Repères masqués.');
}

// ---------------------------------------------------------------- listeners
function attachListeners(state: JourneyState) {
    const photo = photoOf(state),
        stage = state.stage;
    if (!photo || !stage) return;
    const layer = photo.dom?.layer;
    // Every handler is assigned below, before anything is registered.
    const listeners = (photo.listeners = {} as PhotoListeners);

    listeners.click = (event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null;
        if (!button || !photo.active) return;
        if (button.dataset.grade) {
            const grade = setPhotoOption(state, 'grade', button.dataset.grade);
            setStatus(state, `Ambiance : ${gradeById(grade).label}.`);
            return;
        }
        switch (button.dataset.act) {
            case 'zoom-in':
                zoom(photo, KEY_ZOOM);
                break;
            case 'zoom-out':
                zoom(photo, 1 / KEY_ZOOM);
                break;
            case 'recentre':
                recentre(photo);
                break;
            case 'guides':
                toggleGuides(state);
                break;
            case 'hide':
            case 'show':
                toggleUi(state);
                break;
            case 'more':
                setPhotoOption(state, 'expanded', !photo.expanded);
                break;
            case 'capture':
                void capturePhoto(state);
                break;
            case 'exit':
                exitPhoto(state);
                break;
        }
    };

    // Window keys; Input.js stands aside while photo mode is active.
    listeners.keyDown = (event) => {
        if (!photo.active || event.ctrlKey || event.metaKey || event.altKey || isTextEntry(event.target)) return;
        const step = (photo.frustum.height / photo.view.zoom) * KEY_PAN * (event.shiftKey ? 3 : 1);
        let handled = true;
        switch (event.key) {
            case 'Escape':
                if (!event.repeat) exitPhoto(state);
                break;
            case 'ArrowLeft':
                pan(photo, -step, 0);
                break;
            case 'ArrowRight':
                pan(photo, step, 0);
                break;
            case 'ArrowUp':
                pan(photo, 0, step);
                break;
            case 'ArrowDown':
                pan(photo, 0, -step);
                break;
            case '+':
            case '=':
                zoom(photo, KEY_ZOOM);
                break;
            case '-':
            case '_':
                zoom(photo, 1 / KEY_ZOOM);
                break;
            case '0':
            case 'Home':
                recentre(photo);
                break;
            case 'g':
            case 'G':
                if (!event.repeat) toggleGuides(state);
                break;
            case 'h':
            case 'H':
                if (!event.repeat) toggleUi(state);
                break;
            case 'c':
            case 'C':
                if (!event.repeat) void capturePhoto(state);
                break;
            // Enter on a focused button activates that button instead.
            case 'Enter':
                if (event.repeat || isTyping(event.target)) handled = false;
                else void capturePhoto(state);
                break;
            default:
                handled = false;
        }
        if (handled) event.preventDefault();
    };

    // One pointer pans (direct: the world stays under the finger), two pinch.
    listeners.pointerDown = (event) => {
        if (!photo.active || (event.pointerType === 'mouse' && event.button !== 0)) return;
        event.preventDefault();
        try {
            stage.setPointerCapture(event.pointerId);
        } catch {
            /* Pointer already gone. */
        }
        photo.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        photo.pinch = null;
        stage.parentElement?.setAttribute('data-photo', 'drag');
    };
    listeners.pointerMove = (event) => {
        const last = photo.pointers.get(event.pointerId);
        if (!photo.active || !last) return;
        event.preventDefault();
        if (photo.pointers.size === 1) {
            const unit = unitsPerPixel(photo, stage);
            pan(photo, -(event.clientX - last.x) * unit, (event.clientY - last.y) * unit, true);
            last.x = event.clientX;
            last.y = event.clientY;
            return;
        }
        last.x = event.clientX;
        last.y = event.clientY;
        const [a, b] = photo.pointers.values();
        const distance = Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
        const midX = (a.x + b.x) / 2,
            midY = (a.y + b.y) / 2;
        if (photo.pinch) {
            const unit = unitsPerPixel(photo, stage);
            pan(photo, -(midX - photo.pinch.x) * unit, (midY - photo.pinch.y) * unit, true);
            zoom(photo, distance / photo.pinch.distance, focusAt(photo, stage, midX, midY), true);
        }
        photo.pinch = { distance, x: midX, y: midY };
    };
    listeners.pointerUp = (event) => {
        if (!photo.pointers.delete(event.pointerId)) return;
        photo.pinch = null;
        if (photo.pointers.size === 0 && photo.active) stage.parentElement?.setAttribute('data-photo', 'on');
    };
    listeners.wheel = (event) => {
        if (!photo.active) return;
        event.preventDefault();
        const pixels =
            event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
        zoom(photo, Math.exp(-pixels * WHEEL_ZOOM), focusAt(photo, stage, event.clientX, event.clientY));
    };
    listeners.resize = () => {
        if (photo.active) measure(state);
    };
    listeners.blur = () => {
        photo.pointers.clear();
        photo.pinch = null;
    };

    layer?.addEventListener('click', listeners.click);
    window.addEventListener('keydown', listeners.keyDown);
    window.addEventListener('resize', listeners.resize);
    window.addEventListener('blur', listeners.blur);
    stage.addEventListener('pointerdown', listeners.pointerDown);
    stage.addEventListener('pointermove', listeners.pointerMove);
    stage.addEventListener('pointerup', listeners.pointerUp);
    stage.addEventListener('pointercancel', listeners.pointerUp);
    stage.addEventListener('lostpointercapture', listeners.pointerUp);
    stage.addEventListener('wheel', listeners.wheel, { passive: false });
}

function detachListeners(state: JourneyState) {
    const photo = photoOf(state),
        listeners = photo?.listeners,
        stage = state.stage;
    if (!photo || !listeners) return;
    photo.dom?.layer.removeEventListener('click', listeners.click);
    window.removeEventListener('keydown', listeners.keyDown);
    window.removeEventListener('resize', listeners.resize);
    window.removeEventListener('blur', listeners.blur);
    if (stage) {
        for (const id of photo.pointers.keys()) {
            try {
                if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
            } catch {
                /* gone */
            }
        }
        stage.removeEventListener('pointerdown', listeners.pointerDown);
        stage.removeEventListener('pointermove', listeners.pointerMove);
        stage.removeEventListener('pointerup', listeners.pointerUp);
        stage.removeEventListener('pointercancel', listeners.pointerUp);
        stage.removeEventListener('lostpointercapture', listeners.pointerUp);
        stage.removeEventListener('wheel', listeners.wheel);
    }
    photo.pointers.clear();
    photo.pinch = null;
    photo.listeners = null;
}
