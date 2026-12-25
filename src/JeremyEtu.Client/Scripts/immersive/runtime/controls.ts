// The one button of the game, a few keys, and what the page can ask of a run.
import { isField } from '../../shared/touch-guards.ts';
import { stepAt } from '../clock.ts';
import { stopSong, wakeSound } from './audio.ts';
import { state } from './context.ts';
import { courseAfterChosen, loadLevel, stepCourse } from './level.ts';
import { openPanels } from './panels.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { resetRun } from './run.ts';
import { setSoundEnabled } from './settings.ts';
import { pushState } from './sync.ts';
import { handleResize } from './view.ts';

/** They go when the page is left (`state.leaving`). */
export function registerEvents(root: HTMLElement, canvas: HTMLElement) {
    const { signal } = state.leaving;
    window.addEventListener('resize', handleResize, { signal });
    window.addEventListener('keydown', onKeyDown, { signal });
    window.addEventListener('keyup', onKeyUp, { signal });
    window.addEventListener('pointerup', onPointerUp, { signal });
    window.addEventListener('pointercancel', onPointerUp, { signal });
    canvas.addEventListener('pointerdown', onPointerDown, { signal, passive: false });
    root.addEventListener('mousedown', keepFocus, { signal });
    openPanels(root, signal);
    document.addEventListener('fullscreenchange', pushState, { signal });
    document.addEventListener('visibilitychange', onVisibilityChange, { signal });
    // A browser only lets a page be heard once it has been touched, whatever is touched.
    for (const gesture of ['pointerdown', 'pointerup', 'keydown']) {
        window.addEventListener(gesture, wakeSound, { signal, capture: true });
    }
}

// ------------------------------------------------------------------ pointer
function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    state.race.pointerId = event.pointerId;
    press(event.timeStamp);
}

function onPointerUp(event: PointerEvent) {
    const { race } = state;
    if (race.pointerId !== null && event.pointerId !== race.pointerId) return;
    race.pointerId = null;
    release(event.timeStamp);
}

/** A button clicked with the mouse does not keep the focus: Space stays the button of the game. */
function keepFocus(event: MouseEvent) {
    if (isButton(event.target)) event.preventDefault();
}

const isButton = (target: EventTarget | null) => target instanceof Element && target.closest('button, a') !== null;

// ------------------------------------------------------------------ keyboard
const BUTTON_CODES = ['Space', 'ArrowUp', 'KeyW'];

/** The other keys, once each time that they go down. */
const KEYS: Readonly<Record<string, () => void>> = {
    Enter: goOn,
    KeyP: togglePause,
    Escape: goBack,
    KeyR: tryAgain,
    KeyM: toggleSound,
    ArrowLeft: () => stepCourse(-1),
    ArrowRight: () => stepCourse(1),
};

function onKeyDown(event: KeyboardEvent) {
    if (isElsewhere(event)) return;
    const isMove = BUTTON_CODES.includes(event.code);
    if (isMove) event.preventDefault();
    // A key held down asks only once.
    if (event.repeat) return;
    if (isMove) press(event.timeStamp);
    else KEYS[event.code]?.();
}

function onKeyUp(event: KeyboardEvent) {
    if (!BUTTON_CODES.includes(event.code) || isElsewhere(event)) return;
    event.preventDefault();
    release(event.timeStamp);
}

/** Keys that are not for the game. */
const isElsewhere = ({ target, code, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
    isField(target) ||
    // With a modifier, the key belongs to the browser: Ctrl+R, Ctrl+P.
    ctrlKey ||
    metaKey ||
    altKey ||
    // An open panel has keys of its own.
    document.querySelector('dialog[open]') !== null ||
    // Out of a run, they press what Tab has reached.
    (state.race.phase !== 'running' && ['Space', 'Enter'].includes(code) && isButton(target));

function toggleSound() {
    setSoundEnabled(!state.settings.soundEnabled);
    pushState();
}

function tryAgain() {
    if (state.race.phase !== 'lobby') restartLevel();
}

/** One step towards the menu. */
function goBack() {
    const { phase } = state.race;
    if (phase === 'stopped' || phase === 'finished') returnToLobby();
    else togglePause();
}

/** Nobody plays a page that they do not see, nor listens to it. */
function onVisibilityChange() {
    if (!document.hidden) return;
    if (state.race.phase !== 'paused') togglePause();
    stopSong();
}

// ------------------------------------------------------------------ run
/** Once a run is over, a press goes on: not the one that was meant for the last obstacle. */
const BREATH_MS = { crashed: 450, stopped: 450, finished: 900 };
/** After a crash, the next try starts by itself: the time to see what went wrong. */
const RETRY_AFTER_MS = 1100;

/** The button goes down at `time` (the clock of the events). The press that starts a run is not a move of this run. */
export function press(time: number) {
    if (state.race.phase === 'running') moveButton(true, time);
    else goOn();
}

export const release = (time: number) => moveButton(false, time);

/** Kept with its step: the rules play it when they get there (run.ts). */
function moveButton(down: boolean, time: number) {
    const { button, clock } = state.race;
    const isDown = button.length % 2 === 1;
    if (down !== isDown) button.push(Math.max(stepAt(clock, time), button.at(-1) ?? 0));
}

/** The main button of each screen. */
function goOn() {
    const { phase, endedAt } = state.race;
    const isOver = phase === 'crashed' || phase === 'stopped' || phase === 'finished';
    if (phase === 'running' || (isOver && performance.now() - endedAt < BREATH_MS[phase])) return;
    if (phase === 'paused') togglePause();
    else if (phase === 'finished') playNext();
    else restartLevel();
}

/** Asked at every image. */
export function retryAfterCrash() {
    const { phase, endedAt } = state.race;
    if (phase === 'crashed' && performance.now() - endedAt >= RETRY_AFTER_MS) restartLevel();
}

/** Starts a try of the chosen course: never of the previous one while it is on its way. */
export function restartLevel() {
    const { level } = state;
    if (level.opening) {
        level.startWhenOpen = true;
    } else if (level.open?.id === level.chosen) {
        state.notice = null;
        resetRun(true);
    } else if (level.chosen) {
        // It could not be downloaded.
        void loadLevel(level.chosen, true);
    }
    pushState();
}

/** The last course is played again. */
export function playNext() {
    // It is already on its way.
    if (state.level.opening) return;
    const next = courseAfterChosen();
    if (next) void loadLevel(next.id, true);
    else restartLevel();
}

/** Back to the choice of a course. */
export function returnToLobby() {
    state.level.startWhenOpen = false;
    resetRun(false);
    pushState();
}

/** After a crash, the next try waits for the player as well. */
export function togglePause() {
    const { race } = state;
    switch (race.phase) {
        case 'running':
            race.phase = 'paused';
            // The song starts again with the next image of the run, at the right place.
            stopSong();
            break;
        case 'paused':
            race.phase = 'running';
            break;
        case 'crashed':
            race.phase = 'stopped';
            break;
        default:
            return;
    }
    broadcastLocalPresence(true);
    pushState();
}
