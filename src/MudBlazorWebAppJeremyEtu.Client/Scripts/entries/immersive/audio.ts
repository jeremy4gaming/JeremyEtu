import { isRaceRunning } from '../../immersive/race-phase.ts';
import { playSfx, prepareAudio, scheduleMusicBeat } from '../../immersive/sound.ts';
import { state } from './context.ts';
import { getAudioProfile } from './theme.ts';

export function stopMusic() {
    if (state.audio.musicTimer) {
        state.runtime.clearTimer(state.audio.musicTimer);
        state.audio.musicTimer = 0;
    }
}

export function startMusicForLevel(force: boolean = false) {
    const context = prepareAudio('music');
    if (!context || !state.level.id) {
        return;
    }

    const profile = getAudioProfile();
    const beatMs = Math.round(60000 / profile.tempo);
    if (!force && state.audio.musicTimer && state.audio.currentLevelId === state.level.id) {
        return;
    }

    stopMusic();
    state.audio.currentLevelId = state.level.id;
    state.audio.beat = 0;
    state.audio.nextBeatTime = context.currentTime + 0.06;
    scheduleMusicBeat(profile);
    state.audio.musicTimer = state.runtime.interval(
        () => {
            if (isRaceRunning(state.race)) {
                while (state.audio.nextBeatTime < context.currentTime + 0.18) {
                    scheduleMusicBeat(getAudioProfile());
                }
            }
        },
        Math.min(50, Math.max(25, beatMs / 8))
    );
}

export function playSound(kind: string) {
    playSfx(kind, getAudioProfile());
}
