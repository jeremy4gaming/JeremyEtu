// The one button of the game, a few keys, and what the page can ask of a run.
import { stepAt } from '../clock.ts';
import { reportIgnoredError } from '../report.ts';
import { stopSong, wakeSound } from './audio.ts';
import { state } from './context.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { resetRun } from './run.ts';
import { pushState } from './sync.ts';
import { handleResize } from './view.ts';

const isField = (target: EventTarget | null) =>
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));

/** They go when the page is left (`state.leaving`). */
export function registerEvents(container: HTMLElement) {
    const { signal } = state.leaving;
    window.addEventListener('resize', handleResize, { signal });
    window.addEventListener('keydown', onKeyDown, { signal });
    window.addEventListener('keyup', onKeyUp, { signal });
    window.addEventListener('pointerup', onPointerUp, { signal });
    window.addEventListener('pointercancel', onPointerUp, { signal });
    container.addEventListener('pointerdown', onPointerDown, { signal, passive: false });
    document.addEventListener('fullscreenchange', tellFullscreen, { signal });
    document.addEventListener('visibilitychange', onVisibilityChange, { signal });
    // A browser only lets a page be heard once it has been touched, whatever is touched.
    for (const gesture of ['pointerdown', 'pointerup', 'keydown']) {
        window.addEventListener(gesture, wakeSound, { signal, capture: true });
    }
}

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

const BUTTON_CODES = ['Space', 'ArrowUp', 'KeyW'];

function onKeyDown(event: KeyboardEvent) {
    // With a modifier, the key belongs to the browser: Ctrl+R, Ctrl+P.
    if (isField(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const isButton = BUTTON_CODES.includes(event.code);
    if (isButton) event.preventDefault();
    // A key held down asks only once.
    if (event.repeat) return;
    if (isButton) press(event.timeStamp);
    else if (event.code === 'KeyP') togglePause();
    else if (event.code === 'KeyR') restartLevel();
}

function onKeyUp(event: KeyboardEvent) {
    if (!BUTTON_CODES.includes(event.code) || isField(event.target)) return;
    event.preventDefault();
    release(event.timeStamp);
}

function tellFullscreen() {
    state.bridge.dotNet
        ?.invokeMethodAsync('OnFullscreenChanged', Boolean(document.fullscreenElement))
        .catch((error) => reportIgnoredError('fullscreen.notify', error));
}

/** Nobody plays a page that they do not see. */
function onVisibilityChange() {
    if (document.hidden && state.race.phase === 'running') togglePause();
}

/** After a crash, a press tries again at once; not the one that was meant for the obstacle. */
const RETRY_DELAY_MS = 450;

/** The button goes down at `time` (the clock of the events). The press that starts a run is not a move of this run. */
export function press(time: number) {
    const { race, level } = state;
    if (race.phase === 'running') {
        moveButton(true, time);
        return;
    }
    const tooEarly = race.phase === 'crashed' && performance.now() - race.crashedAt < RETRY_DELAY_MS;
    if (tooEarly || race.phase === 'paused' || race.phase === 'finished' || level.opening) return;
    // The menu closes before the page hears of the new run.
    state.bridge.dotNet
        ?.invokeMethodAsync('OnGameStartedByInput')
        .catch((error) => reportIgnoredError('start.notify', error));
    restartLevel();
}

export const release = (time: number) => moveButton(false, time);

/** Kept with its step: the rules play it when they get there (run.ts). */
function moveButton(down: boolean, time: number) {
    const { button, clock } = state.race;
    const isDown = button.length % 2 === 1;
    if (down !== isDown) button.push(Math.max(stepAt(clock, time), button.at(-1) ?? 0));
}

export function restartLevel() {
    const { level } = state;
    if (level.opening) {
        // Play was pressed on a course that is still downloading: never start the previous one instead.
        level.startWhenOpen = true;
        void level.opening.then((opened) => {
            if (opened && level.startWhenOpen) restartLevel();
        });
        return;
    }
    if (!level.open) return;

    level.startWhenOpen = false;
    state.notice = null;
    resetRun(true);
    pushState();
}

/** Back to the choice of a course. */
export function returnToLobby() {
    state.level.startWhenOpen = false;
    resetRun(false);
    pushState();
}

export function togglePause() {
    const { race } = state;
    if (race.phase !== 'running' && race.phase !== 'paused') return;
    race.phase = race.phase === 'running' ? 'paused' : 'running';
    // The song starts again with the next image of the run, at the right place.
    if (race.phase === 'paused') stopSong();
    broadcastLocalPresence(true);
    pushState();
}
