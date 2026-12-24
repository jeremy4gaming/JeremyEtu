import { isRaceRunning } from '../race-phase.ts';
import { openBus, playSfx, scheduleMusicBeat } from '../sound.ts';
import type { SfxKind } from '../sound.ts';
import { courseTheme, state } from './context.ts';

/** Seconds of music written ahead: a late timer leaves no hole in it. */
const AHEAD = 0.18;

export function stopMusic() {
    clearInterval(state.music.timer);
    state.music.timer = 0;
}

/** From its first beat, or as it goes when it already plays for this course. */
export function startMusicForLevel(force = false) {
    const { music, level, settings } = state;
    const bus = openBus(settings, 'music');
    if (!bus || !level.id || (!force && music.timer && music.levelId === level.id)) {
        return;
    }

    stopMusic();
    music.levelId = level.id;
    music.beat = 0;
    music.nextBeatTime = bus.context.currentTime + 0.06;
    writeMusic();
    music.timer = window.setInterval(() => {
        if (isRaceRunning(state.race)) writeMusic();
    }, 50);
}

function writeMusic() {
    const bus = openBus(state.settings, 'music');
    if (!bus) return;
    while (state.music.nextBeatTime < bus.context.currentTime + AHEAD) {
        scheduleMusicBeat(bus, state.music, courseTheme().music);
    }
}

export function playSound(kind: SfxKind) {
    playSfx(state.settings, kind, courseTheme().music);
}
