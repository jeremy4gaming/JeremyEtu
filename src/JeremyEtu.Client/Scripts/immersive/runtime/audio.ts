// The sound of a run: its song, which follows it second for second, and a note for each thing that happens.
import { timeOf } from '../clock.ts';
import { SongPlayer } from '../music/player.ts';
import { openBus, wakeAudio } from '../sound/engine.ts';
import { playSfx } from '../sound/sfx.ts';
import type { SfxKind } from '../sound/sfx.ts';
import { state } from './context.ts';

/** Renders the song of the course while the player looks at the menu. */
export function openSong() {
    closeSong();
    const { settings, level } = state;
    if (settings.soundEnabled && level.open) state.song = new SongPlayer(level.open.song);
}

export function closeSong() {
    state.song?.dispose();
    state.song = null;
}

/** To be called from a gesture of the player. */
export const wakeSound = () => wakeAudio(state.settings);

/** Asked at every image of a run. */
export function followSong() {
    const { clock } = state.race;
    const bus = openBus(state.settings, 'music');
    if (bus) state.song?.follow(bus, timeOf(clock), clock.shownAt);
}

export const stopSong = () => state.song?.stop();
export const crashSong = () => state.song?.crash();

export function playSound(kind: SfxKind) {
    const bus = openBus(state.settings, 'sfx');
    if (bus && state.level.open) playSfx(bus, kind, state.level.open.song);
}
