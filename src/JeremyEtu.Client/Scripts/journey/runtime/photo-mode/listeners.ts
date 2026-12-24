// Photo-mode input: the toolbar clicks, window keys, the stage pointers and the
// wheel. input.ts stands aside while photo mode is active (see input.ts). `exit`
// is the session's exit action (exitPhoto of photo-mode.ts), passed in to keep the
// modules acyclic.
import { required } from '../../../shared/required.ts';
import { isTextEntry, isTyping } from '../input.ts';
import type { JourneyState } from '../state.ts';
import { capturePhoto } from './capture.ts';
import { gradeById } from './grade.ts';
import { setPhotoOption, toggleGuides, toggleUi } from './options.ts';
import { photoOf, setStatus } from './session.ts';
import type { PhotoListeners, PhotoSession } from './session.ts';
import { KEY_PAN, KEY_ZOOM, WHEEL_ZOOM, focusAt, measure, pan, recentre, unitsPerPixel, zoom } from './view.ts';

interface KeyContext {
    state: JourneyState;
    photo: PhotoSession;
    event: KeyboardEvent;
    step: number;
    exit: () => unknown;
}
// Returns true when the key was handled (its default is then prevented).
type KeyAction = (context: KeyContext) => boolean;

const zoomIn: KeyAction = ({ photo }) => {
    zoom(photo, KEY_ZOOM);
    return true;
};
const zoomOut: KeyAction = ({ photo }) => {
    zoom(photo, 1 / KEY_ZOOM);
    return true;
};
const recentreKey: KeyAction = ({ photo }) => {
    recentre(photo);
    return true;
};
const guidesKey: KeyAction = ({ state, event }) => {
    if (!event.repeat) toggleGuides(state);
    return true;
};
const uiKey: KeyAction = ({ state, event }) => {
    if (!event.repeat) toggleUi(state);
    return true;
};
const captureKey: KeyAction = ({ state, event }) => {
    if (!event.repeat) void capturePhoto(state);
    return true;
};
// Enter on a focused button activates that button instead.
const enterKey: KeyAction = ({ state, event }) => {
    if (event.repeat || isTyping(event.target)) return false;
    void capturePhoto(state);
    return true;
};

const KEY_ACTIONS = new Map<string, KeyAction>([
    [
        'Escape',
        ({ event, exit }) => {
            if (!event.repeat) exit();
            return true;
        },
    ],
    [
        'ArrowLeft',
        ({ photo, step }) => {
            pan(photo, -step, 0);
            return true;
        },
    ],
    [
        'ArrowRight',
        ({ photo, step }) => {
            pan(photo, step, 0);
            return true;
        },
    ],
    [
        'ArrowUp',
        ({ photo, step }) => {
            pan(photo, 0, step);
            return true;
        },
    ],
    [
        'ArrowDown',
        ({ photo, step }) => {
            pan(photo, 0, -step);
            return true;
        },
    ],
    ['+', zoomIn],
    ['=', zoomIn],
    ['-', zoomOut],
    ['_', zoomOut],
    ['0', recentreKey],
    ['Home', recentreKey],
    ['g', guidesKey],
    ['G', guidesKey],
    ['h', uiKey],
    ['H', uiKey],
    ['c', captureKey],
    ['C', captureKey],
    ['Enter', enterKey],
]);

export function attachListeners(state: JourneyState, exit: () => unknown) {
    const photo = photoOf(state),
        stage = state.stage;
    if (!photo || !stage) return;
    const layer = photo.dom?.layer;
    // Every handler is assigned below, before anything is registered.
    const listeners = (photo.listeners = {} as PhotoListeners);

    listeners.click = (event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null;
        if (!button || !photo.active) return;
        if (button.dataset['grade']) {
            const grade = setPhotoOption(state, 'grade', button.dataset['grade']);
            setStatus(state, `Ambiance : ${gradeById(grade).label}.`);
            return;
        }
        switch (button.dataset['act']) {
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
                exit();
                break;
        }
    };

    // Window keys; input.ts stands aside while photo mode is active.
    listeners.keyDown = (event) => {
        if (!photo.active || event.ctrlKey || event.metaKey || event.altKey || isTextEntry(event.target)) return;
        const action = KEY_ACTIONS.get(event.key);
        if (!action) return;
        const step = (photo.frustum.height / photo.view.zoom) * KEY_PAN * (event.shiftKey ? 3 : 1);
        if (action({ state, photo, event, step, exit })) event.preventDefault();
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
        const pinched = [...photo.pointers.values()];
        const a = required(pinched[0], 'pinch pointer'),
            b = required(pinched[1], 'pinch pointer');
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

export function detachListeners(state: JourneyState) {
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
