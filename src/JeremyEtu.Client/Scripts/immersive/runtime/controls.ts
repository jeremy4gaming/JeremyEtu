import { acceptsInput, isRaceRunning } from '../race-phase.ts';
import { stepAt } from '../clock.ts';
import { press, release } from '../input.ts';
import { resumeRace, startRace, togglePauseRace } from '../race-transitions.ts';
import { reportIgnoredError } from '../report.ts';
import { playSound, startMusicForLevel } from './audio.ts';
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
}

function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
    }

    event.preventDefault();
    state.race.activePointerId = event.pointerId;
    performPrimaryAction(event.timeStamp);
}

function onPointerUp(event: PointerEvent) {
    const { race } = state;
    if (race.activePointerId !== null && event.pointerId !== race.activePointerId) {
        return;
    }

    race.activePointerId = null;
    release(race.input, stepAt(race.clock, event.timeStamp));
}

const JUMP_CODES = ['Space', 'ArrowUp', 'KeyW'];

function onKeyDown(event: KeyboardEvent) {
    // With a modifier, the key belongs to the browser: Ctrl+R, Ctrl+P.
    if (isField(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }

    const jumps = JUMP_CODES.includes(event.code);
    if (jumps) {
        event.preventDefault();
    }
    // A key held down asks only once.
    if (event.repeat) {
        return;
    }

    if (jumps) {
        performPrimaryAction(event.timeStamp);
    } else if (event.code === 'KeyP') {
        togglePause();
    } else if (event.code === 'KeyR') {
        restartLevel();
    }
}

function onKeyUp(event: KeyboardEvent) {
    if (JUMP_CODES.includes(event.code) && !isField(event.target)) {
        event.preventDefault();
        release(state.race.input, stepAt(state.race.clock, event.timeStamp));
    }
}

function tellFullscreen() {
    state.bridge.dotNet
        ?.invokeMethodAsync('OnFullscreenChanged', Boolean(document.fullscreenElement))
        .catch((error) => reportIgnoredError('fullscreen.notify', error));
}

// After a crash, a fresh press retries at once (no menu in between). The short delay keeps a jump that was
// still held when the cube hit from retrying by itself.
const RETRY_DELAY_MS = 450;

/** The one button of the game, pressed at `time` (the clock of the events). */
export function performPrimaryAction(time: number) {
    const { race } = state;
    if (race.phase === 'crashed') {
        if (performance.now() - race.crashedAt >= RETRY_DELAY_MS) {
            restartLevel();
            state.bridge.dotNet?.invokeMethodAsync('OnGameStartedByInput').catch(() => {});
        }
        return;
    }
    if (!acceptsInput(race)) {
        return;
    }

    if (state.level.opening) {
        return;
    }
    if (race.phase === 'lobby') {
        startMusicForLevel(true);
        playSound('start');
        startRace(race);
        state.notice = null;
        state.bridge.dotNet?.invokeMethodAsync('OnGameStartedByInput').catch(() => {});
    }

    press(race.input, stepAt(race.clock, time));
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

    level.startWhenOpen = false;
    state.notice = null;
    resetRun(true, true);
    resumeRace(state.race);
    broadcastLocalPresence(true);
    pushState();
}

// Back to the course picker: the run is reset and waits in the lobby.
export function returnToLobby() {
    state.level.startWhenOpen = false;
    resetRun(false, false);
    broadcastLocalPresence(true);
    pushState();
}

export function togglePause() {
    togglePauseRace(state.race);
    if (isRaceRunning(state.race)) {
        startMusicForLevel();
    }
    broadcastLocalPresence(true);
    pushState();
}
