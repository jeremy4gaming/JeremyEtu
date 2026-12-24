import { acceptsInput, isRaceRunning } from '../race-phase.ts';
import { stepAt } from '../clock.ts';
import { press, release } from '../input.ts';
import { resumeRace, startRace, togglePauseRace } from '../race-transitions.ts';
import { isEditableTarget, reportIgnoredError } from '../util.ts';
import { playSound, startMusicForLevel } from './audio.ts';
import { state } from './context.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { resetRun } from './run.ts';
import { pushState } from './sync.ts';
import { handleResize } from './view.ts';

export function registerEvents(container: HTMLElement) {
    const { runtime } = state;
    runtime.listen(window, 'resize', () => handleResize());
    runtime.listen(
        container,
        'pointerdown',
        (rawEvent) => {
            const event = rawEvent as PointerEvent;
            if (event.pointerType === 'mouse' && event.button !== 0) {
                return;
            }

            event.preventDefault();
            state.race.activePointerId = event.pointerId;
            performPrimaryAction(event.timeStamp);
        },
        { passive: false }
    );
    runtime.listen(window, 'pointerup', releasePointer);
    runtime.listen(window, 'pointercancel', releasePointer);
    runtime.listen(window, 'keydown', onKeyDown);
    runtime.listen(window, 'keyup', onKeyUp);
    runtime.listen(document, 'fullscreenchange', () => {
        void state.bridge.dotNet
            ?.invokeMethodAsync('OnFullscreenChanged', Boolean(document.fullscreenElement))
            .catch((error) => reportIgnoredError('fullscreen.notify', error));
    });
}

function releasePointer(rawEvent: Event) {
    const event = rawEvent as PointerEvent;
    const { race } = state;
    if (race.activePointerId !== null && event.pointerId !== race.activePointerId) {
        return;
    }

    race.activePointerId = null;
    release(race.input, stepAt(race.clock, event.timeStamp));
}

function onKeyDown(rawEvent: Event) {
    const event = rawEvent as KeyboardEvent;
    if (isEditableTarget(event.target)) {
        return;
    }

    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
        if (!event.repeat) {
            performPrimaryAction(event.timeStamp);
        }
        event.preventDefault();
        return;
    }

    if (event.code === 'KeyP') {
        togglePause();
    }

    if (event.code === 'KeyR') {
        restartLevel();
    }
}

function onKeyUp(rawEvent: Event) {
    const event = rawEvent as KeyboardEvent;
    if (isEditableTarget(event.target)) {
        return;
    }

    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
        release(state.race.input, stepAt(state.race.clock, event.timeStamp));
        event.preventDefault();
    }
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
