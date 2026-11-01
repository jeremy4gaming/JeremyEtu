// À chaque image rendue, en lecture et hors pause : la musique suit la
// séquence, la couche Flow et la pression de tempête, l'intensité du combo et les
// SFX de conduite (voir ride.ts).
import { comboActive, comboMultiplier } from '../../Combo.ts';
import { intensityLevel } from '../../Music.ts';
import { attachAudioEvents } from './events.ts';
import { createStormAudio, stormAudio } from './storm.ts';
import { updateRideSfx } from './ride.ts';
import type { AudioState, StormAudio } from './types.ts';

// Voyage (R2b): the score follows the dominant level of the sequence. Per
// sequence and score, the last followed id is kept, so a frame allocates
// nothing and transitionTo only runs when the dominant level changes. Sfx
// changes key on the musical switch downbeat. Libre/Zen (no sequence): no-op.
const followed = new WeakMap<
    object,
    { id: string | null; score: unknown; options: { bars: number; onSwitch: (next: string) => void } }
>();

function followSequence(state: AudioState) {
    const sequence = state.sequence;
    if (!sequence || !state.scoreMusic) return;
    const id = sequence.levelAt(state.x)?.id;
    if (!id) return;
    let memo = followed.get(sequence);
    if (memo === undefined) {
        memo = { id: null, score: null, options: { bars: 2, onSwitch: (next: string) => state.sfx?.setBiome(next) } };
        followed.set(sequence, memo);
    }
    if (id === memo.id && memo.score === state.scoreMusic) return;
    memo.id = id;
    memo.score = state.scoreMusic;
    state.scoreMusic.transitionTo(id, memo.options);
}

const frameChase = createStormAudio();

export function updateMusic(state: AudioState) {
    if (state.audio && !state.audio.events && state.events) attachAudioEvents(state);
    followSequence(state);
    const score = state.scoreMusic;
    // Flow V4: the Flow layer and the storm pressure, set before the scheduler
    // runs so this frame's steps already hear them.
    const zen = state.mode === 'zen';
    const flowing = !zen && state.flow?.active === true;
    if (score) setScoreFlowStorm(score, state, zen, flowing);
    score?.update(state.speed, !state.grounded, !state.sound || state.volumes.music === 0);
    state.musicIntensity = intensityLevel(
        state.wipeout > 0 ? 0 : state.speed,
        chainLevel(state, flowing),
        state.musicIntensity
    );
    score?.setIntensity(state.musicIntensity);
    updateRideSfx(state);
}

// Flow V4: the Flow layer and the storm pressure, set before the scheduler
// runs so this frame's steps already hear them.
function setScoreFlowStorm(
    score: NonNullable<AudioState['scoreMusic']>,
    state: AudioState,
    zen: boolean,
    flowing: boolean
) {
    score.setFlow?.(flowing ? Math.max(1, (state.flow?.level ?? 0) | 0) : 0, state.mode === 'voyage');
    setScoreStorm(score, stormAudio(zen ? null : state.storm, state.mode, frameChase));
}

// Quantifié pour qu'un écart qui se resserre ne fasse pas re-glisser le ton à chaque image.
function setScoreStorm(score: NonNullable<AudioState['scoreMusic']>, chase: StormAudio) {
    score.setStorm?.(Math.round(chase.danger * 50) / 50, chase.tension);
}

// Wipeout recovery calms the score; a live chain at x2+ (or Flow) brings the combo layer.
function chainLevel(state: AudioState, flowing: boolean) {
    let chain = state.wipeout > 0 || !comboActive(state.combo) ? 0 : comboMultiplier(state.combo);
    if (flowing && state.wipeout === 0 && chain < 2) chain = 2;
    return chain;
}
