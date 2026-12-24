// What the player does in the photo mode: buttons, keys, pointers and wheel. input.ts stands aside in the meantime.
import { required } from '../../../shared/required.ts';
import { isTextEntry, isTyping } from '../input.ts';
import type { JourneyState } from '../state.ts';
import { capturePhoto } from './capture.ts';
import { applyGrade, PHOTO_GRADES } from './grade.ts';
import type { PhotoSession } from './session.ts';
import { announce, renderToolbar } from './toolbar.ts';
import { limitView, pan, pointAt, recentre, unitsPerPixel, zoom } from './view.ts';

interface Controls {
    state: JourneyState;
    photo: PhotoSession;
    stage: HTMLElement;
    exit: () => void;
}

const ZOOM_STEP = 1.15;
/** Per pixel of the wheel. */
const WHEEL_ZOOM = 0.0015;
/** In heights of the view; three times as much with Shift. */
const PAN_STEP = 0.06;

const COMMANDS = {
    capture: ({ state, photo }: Controls) => void capturePhoto(state, photo),
    exit: ({ exit }: Controls) => exit(),
    recentre: ({ photo }: Controls) => recentre(photo),
    'zoom-in': ({ photo }: Controls) => zoom(photo, ZOOM_STEP),
    'zoom-out': ({ photo }: Controls) => zoom(photo, 1 / ZOOM_STEP),
    guides({ photo }: Controls) {
        photo.guides = !photo.guides;
        renderToolbar(photo);
        announce(photo, photo.guides ? 'Repères des tiers affichés.' : 'Repères masqués.');
    },
    options({ photo }: Controls) {
        photo.expanded = !photo.expanded;
        renderToolbar(photo);
    },
    /** One small button stays when the others are hidden: the focus is never lost. */
    commands({ photo }: Controls) {
        photo.shown = !photo.shown;
        renderToolbar(photo);
        (photo.shown ? photo.toolbar.hide : photo.toolbar.show).focus({ preventScroll: true });
    },
};
type Command = keyof typeof COMMANDS;
const isCommand = (name: string | undefined): name is Command => name !== undefined && Object.hasOwn(COMMANDS, name);

const KEYS = new Map<string, Command>([
    ['escape', 'exit'],
    ['enter', 'capture'],
    ['c', 'capture'],
    ['g', 'guides'],
    ['h', 'commands'],
    ['0', 'recentre'],
    ['home', 'recentre'],
    ['+', 'zoom-in'],
    ['=', 'zoom-in'],
    ['-', 'zoom-out'],
    ['_', 'zoom-out'],
]);
const ARROWS = new Map([
    ['arrowleft', { x: -1, y: 0 }],
    ['arrowright', { x: 1, y: 0 }],
    ['arrowup', { x: 0, y: 1 }],
    ['arrowdown', { x: 0, y: -1 }],
]);

export function listenToPhoto(controls: Controls) {
    const { state, photo, stage } = controls;
    const { signal } = photo.closing;
    photo.toolbar.layer.addEventListener('click', (event) => onClick(controls, event), { signal });
    window.addEventListener('keydown', (event) => onKeyDown(controls, event), { signal });
    window.addEventListener('blur', () => letGo(controls), { signal });
    window.addEventListener('resize', () => limitView(state, photo), { signal });
    stage.addEventListener('pointerdown', (event) => onPointerDown(controls, event), { signal });
    stage.addEventListener('pointermove', (event) => onPointerMove(controls, event), { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
        stage.addEventListener(type, (event) => onPointerUp(controls, event), { signal });
    stage.addEventListener('wheel', (event) => onWheel(controls, event), { signal, passive: false });
}

function onClick(controls: Controls, { target }: MouseEvent) {
    const button = target instanceof Element ? target.closest('button') : null;
    const command = button?.dataset['command'];
    if (isCommand(command)) COMMANDS[command](controls);
    const { state, photo } = controls;
    const grade = PHOTO_GRADES.find(({ id }) => id === button?.dataset['grade']);
    if (!grade) return;
    photo.grade = grade;
    applyGrade(state, photo, grade);
    renderToolbar(photo);
    announce(photo, `Ambiance : ${grade.label}.`);
}

function onKeyDown(controls: Controls, event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || isTextEntry(event.target)) return;
    const key = event.key.toLowerCase();
    // On a button, Enter is for that button.
    if (key === 'enter' && isTyping(event.target)) return;
    const { photo } = controls,
        arrow = ARROWS.get(key),
        command = KEYS.get(key);
    if (!arrow && !command) return;
    event.preventDefault();
    if (arrow) {
        const step = (photo.frustum.height / photo.view.zoom) * PAN_STEP * (event.shiftKey ? 3 : 1);
        pan(photo, arrow.x * step, arrow.y * step);
    }
    if (command && (!event.repeat || command.startsWith('zoom'))) COMMANDS[command](controls);
}

function onPointerDown({ photo, stage }: Controls, event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    stage.setPointerCapture(event.pointerId);
    photo.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    photo.pinch = null;
    showDragging(stage, true);
}

/** One pointer takes the landscape along with it, two pinch it: at once, without easing. */
function onPointerMove({ photo, stage }: Controls, event: PointerEvent) {
    const pointer = photo.pointers.get(event.pointerId);
    if (!pointer) return;
    event.preventDefault();
    const from = { ...pointer };
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    photo.snap = true;
    if (photo.pointers.size === 1) drag(photo, stage, from, pointer);
    else pinch(photo, stage);
}

function drag(photo: PhotoSession, stage: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }) {
    const unit = unitsPerPixel(photo, stage);
    pan(photo, (from.x - to.x) * unit, (to.y - from.y) * unit);
}

function pinch(photo: PhotoSession, stage: HTMLElement) {
    const [first, second] = photo.pointers.values();
    const a = required(first, 'first finger'),
        b = required(second, 'second finger');
    const next = {
        distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
    };
    if (photo.pinch) {
        drag(photo, stage, photo.pinch, next);
        zoom(photo, next.distance / photo.pinch.distance, pointAt(photo, stage, next.x, next.y));
    }
    photo.pinch = next;
}

function onPointerUp({ photo, stage }: Controls, event: PointerEvent) {
    if (!photo.pointers.delete(event.pointerId)) return;
    photo.pinch = null;
    if (photo.pointers.size === 0) showDragging(stage, false);
}

/** Another window has the pointers: their end will not be heard of. */
function letGo({ photo, stage }: Controls) {
    photo.pointers.clear();
    photo.pinch = null;
    showDragging(stage, false);
}

/** The commands fade out of the way (journey.css). */
function showDragging(stage: HTMLElement, dragging: boolean) {
    const page = stage.closest<HTMLElement>('.journey');
    if (page) page.dataset['photo'] = dragging ? 'drag' : 'on';
}

function onWheel({ photo, stage }: Controls, event: WheelEvent) {
    event.preventDefault();
    const pixels = event.deltaY * ([1, 16, 400][event.deltaMode] ?? 1);
    zoom(photo, Math.exp(-pixels * WHEEL_ZOOM), pointAt(photo, stage, event.clientX, event.clientY));
}
