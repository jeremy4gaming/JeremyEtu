import { acceptsInput, isRaceRunning } from '../../immersive/race-phase.ts';
import { resumeRace, startRace, togglePauseRace } from '../../immersive/race-transitions.ts';
import { isEditableTarget, reportIgnoredError } from '../../immersive/util.ts';
import { playSound, startMusicForLevel } from './audio.ts';
import { state } from './context.ts';
import { performJump } from './gameplay.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { resetRun } from './run.ts';
import { sendState } from './sync.ts';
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
            state.race.input.pointerPressed = true;
            state.race.input.activePointerId = event.pointerId;
            performPrimaryAction();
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
    const input = state.race.input;
    if (input.activePointerId !== null && event.pointerId !== input.activePointerId) {
        return;
    }

    input.pointerPressed = false;
    input.activePointerId = null;
    input.jumpConsumed = false;
}

function onKeyDown(rawEvent: Event) {
    const event = rawEvent as KeyboardEvent;
    if (isEditableTarget(event.target)) {
        return;
    }

    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
        state.race.input.keyboardPressed = true;
        if (!event.repeat) {
            performPrimaryAction();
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
        state.race.input.keyboardPressed = false;
        state.race.input.jumpConsumed = false;
        event.preventDefault();
    }
}

// After a crash, a fresh press retries at once (no menu in between). The short delay keeps a jump that was
// still held when the cube hit from retrying by itself.
const RETRY_DELAY_MS = 450;

export function performPrimaryAction() {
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

    if (race.phase === 'lobby') {
        startMusicForLevel(true);
        playSound('start');
        startRace(race);
        state.hud.message = "C'est parti";
        state.bridge.dotNet?.invokeMethodAsync('OnGameStartedByInput').catch(() => {});
    }

    performJump();
}

export function restartLevel() {
    resetRun(true, true);
    resumeRace(state.race);
    state.hud.message = 'Nouvelle tentative';
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}

// Back to the course picker: the run is reset and waits in the lobby.
export function returnToLobby() {
    resetRun(false, false);
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}

export function togglePause() {
    togglePauseRace(state.race);
    state.hud.message = state.race.phase === 'paused' ? 'Pause' : 'Reprise';
    if (isRaceRunning(state.race)) {
        startMusicForLevel();
    }
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}
