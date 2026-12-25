// The sound effects of the run, and the key they play in.
import type { SfxArgs, SfxName } from '../../sfx.ts';
import type { JourneyState } from '../state.ts';

/** The rare and great moments, for which the score dips: by how many dB, and for how many seconds. */
export const MUSIC_DUCKS: Readonly<Partial<Record<SfxName, Readonly<{ db: number; hold: number }>>>> = {
    wipeout: { db: -3, hold: 0.45 },
    act: { db: -2, hold: 0.8 },
    rareEvent: { db: -3, hold: 1.2 },
    stormCaught: { db: -4, hold: 1.5 },
};

export function playSfx<K extends SfxName>(state: JourneyState, name: K, ...params: SfxArgs<K>) {
    if (!state.sound || state.volumes.sfx === 0) return;
    if (!state.sfx?.play(name, ...params)) return;
    const duck = MUSIC_DUCKS[name];
    if (duck) state.scoreMusic?.duck(duck.db, duck.hold);
}

/** For the next run: during one, the score goes from one landscape to the next by itself. */
export function setAudioBiome(state: JourneyState, id: string) {
    state.scoreMusic?.setBiome(id);
    state.sfx?.setBiome(id);
}
