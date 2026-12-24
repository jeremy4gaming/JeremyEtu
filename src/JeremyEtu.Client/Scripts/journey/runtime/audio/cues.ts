import type { StingKind } from '../../music.ts';
import type { SfxArgs, SfxName } from '../../sfx.ts';
import type { JourneyState } from '../state.ts';
// Event SFX go through the Sfx module on the existing SFX bus; music reactions
// through the score. Both respect the global toggle and their channel volume.
// Three rare, big moments dip the score briefly (duck of music.ts: -2...-3 dB,
// about 0.1 s in, hold, 0.25 s back) so the cue reads clearly. Only when the
// cue really played (rate limits, voice cap) and the score is running and
// unmuted; frequent cues (pickups, landings, joints) never duck.

type MusicDuck = readonly [db: number, hold: number];
export const MUSIC_DUCKS: Readonly<Partial<Record<SfxName, MusicDuck>>> = Object.freeze({
    wipeout: Object.freeze<MusicDuck>([-3, 0.45]), // tumble: the thud and sand slide over the score's sigh
    act: Object.freeze<MusicDuck>([-2, 0.8]), // chapter / act arrival ("Nouvel horizon"): the swell blooms
    rareEvent: Object.freeze<MusicDuck>([-3, 1.2]), // a leviathan, cranes, a caravan: soft, long gestures
    stormCaught: Object.freeze<MusicDuck>([-4, 1.5]), // The storm engulfs the rider (the run ends)
});

export function playSfx<K extends SfxName>(state: JourneyState, name: K, ...params: SfxArgs<K>) {
    if (!state.sound || state.volumes.sfx === 0) return;
    if (!state.sfx?.play(name, ...params)) return;
    const duck = MUSIC_DUCKS[name];
    if (duck && state.volumes.music > 0) state.scoreMusic?.duck(duck[0], duck[1]);
}

export function musicSting(state: JourneyState, kind: StingKind) {
    if (state.sound && state.volumes.music > 0) state.scoreMusic?.sting(kind);
}

export function musicAccent(state: JourneyState) {
    if (state.sound && state.volumes.music > 0) state.scoreMusic?.accent();
}

export function setAudioBiome(state: JourneyState, id: string) {
    state.scoreMusic?.setBiome(id);
    state.sfx?.setBiome(id);
}

/** The end of the Voyage: a soft coda, to call before the music stops. It rings through that stop. */
export function musicResolve(state: JourneyState) {
    return state.sound && state.volumes.music > 0 ? (state.scoreMusic?.resolve() ?? false) : false;
}
