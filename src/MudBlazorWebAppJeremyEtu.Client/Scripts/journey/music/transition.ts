import type { Engine } from './engine.ts';
import { clamp01 } from './shapes.ts';
import { biomeOf, THEMES } from './themes.ts';
import type { Theme, Transition, TransitionOptions } from './types.ts';
import { required } from '../../shared/required.ts';

// Seamless biome transitions (H2-010). `transitionTo` thins the score to its
// pads, harp offbeats and bass over `bars` bars, switches theme, key and
// phrase on a bar downbeat, then brings the new theme back over the same span
// while the tempo glides from the old to the new value. Nothing is cut: the
// thinning is baked into each note's volume, like the intensity layers.
export const TRANSITION_BARS = 2;
const MAX_TRANSITION_BARS = 8;
const MIN_THIN_STEPS = 4; // at least half a bar of thinning before a switch

// Thinness (0 = full arrangement, 1 = pads only) of a transition at `step`.
function thinAt(transition: Transition, step: number) {
    const { begin, switchStep, thinFrom, peak, span } = transition;
    if (step < switchStep) return thinFrom + (1 - thinFrom) * clamp01((step - begin + 1) / (switchStep - begin));
    return peak * clamp01(1 - (step - switchStep) / span);
}
// Base tempo (before the speed bonus): held while thinning, then glides.
function tempoAt(transition: Transition, step: number) {
    const { switchStep, tempoFrom, tempoTo, span } = transition;
    return step < switchStep ? tempoFrom : tempoFrom + (tempoTo - tempoFrom) * clamp01((step - switchStep) / span);
}

// Thème programmé pour la bascule de cette mesure, ou null.
export function pendingSwitchTheme(e: Engine): Theme | null {
    const { transition } = e;
    return transition !== null && transition.to !== null && e.step === transition.switchStep ? transition.to : null;
}

// Construit la transition qui mène vers `e.wanted`. `thinning` : la transition en cours
// s'amincit encore vers un thème qui n'a pas encore sonné.
function retarget(e: Engine, current: Transition | null, thinning: boolean): Transition {
    const span = e.wanted.bars * 8;
    const destination = required(THEMES[e.wanted.id], 'THEMES[wanted.id]');
    if (current !== null && thinning) {
        if (e.wanted.id === e.biomeId) {
            // Back to the running theme before the switch: no switch, no
            // phrase restart; it blooms back from its current thinness.
            const peak = thinAt(current, e.step - 1);
            return {
                to: null,
                toId: null,
                begin: e.step,
                switchStep: e.step,
                thinFrom: peak,
                peak,
                tempoFrom: tempoAt(current, e.step),
                tempoTo: e.theme.tempo,
                span,
                onSwitch: null,
            };
        }
        // A newer destination keeps the downbeat already being thinned toward.
        return {
            ...current,
            to: destination,
            toId: e.wanted.id,
            tempoTo: destination.tempo,
            onSwitch: e.wanted.onSwitch,
        };
    }
    // From the full score, or from partway through a bloom.
    const beat = (e.step - e.origin) % 8;
    let lead = span - beat;
    if (lead < MIN_THIN_STEPS) lead += 8;
    return {
        to: destination,
        toId: e.wanted.id,
        begin: e.step,
        switchStep: e.step + lead,
        thinFrom: current ? thinAt(current, e.step - 1) : 0,
        peak: 1,
        tempoFrom: current ? tempoAt(current, e.step) : e.theme.tempo,
        tempoTo: destination.tempo,
        span,
        onSwitch: e.wanted.onSwitch,
    };
}

// Runs once per scheduled step, before its notes are written. It turns the
// latest request into a transition, commits a switch on its downbeat and
// sets `cueThin` / `cueTempo` for this step.
export function advanceTransition(e: Engine) {
    const current = e.transition;
    // Still thinning toward a theme that has not sounded yet (the switch
    // step itself can still be retargeted).
    const thinning = current !== null && current.to !== null && e.step <= current.switchStep;
    const heading = thinning ? current.toId : e.biomeId;
    if (e.wanted.id !== heading) e.transition = retarget(e, current, thinning);
    const active = e.transition;
    if (active === null || e.step >= active.switchStep + active.span) {
        e.transition = null;
        e.cueThin = 0;
        e.cueTempo = e.theme.tempo;
        return;
    }
    if (active.to !== null && e.step === active.switchStep) {
        // The one downbeat where the theme, key and phrase change. The old
        // theme's step here is never scheduled, so there is no double downbeat.
        e.theme = active.to;
        e.biomeId = active.toId as string;
        e.origin = e.step;
        try {
            active.onSwitch?.(e.biomeId, e.nextTime);
        } catch {
            /* A caller's hook must never stop the score. */
        }
    }
    e.cueThin = thinAt(active, e.step);
    e.cueTempo = tempoAt(active, e.step);
}

// Immediate switch for level selection before a run (menu): cuts every
// voice and restarts at bar 1. Also cancels any transition in progress.
export function setBiome(e: Engine, id: string) {
    e.coda = false; // a resolved score starts over too
    e.voices.silence();
    e.heldVoices.length = 0;
    e.pending.length = 0;
    e.biomeId = biomeOf(id);
    e.theme = required(THEMES[e.biomeId], 'THEMES[biomeId]');
    e.wanted = { id: e.biomeId, bars: TRANSITION_BARS, onSwitch: null };
    e.transition = null;
    e.cueThin = 0;
    e.cueTempo = e.theme.tempo;
    // A new journey begins its own theme at the first bar. Intensity is
    // kept (layers are re-derived from the new chords); dwell and grace
    // counters keep their elapsed musical time.
    e.levelStep -= e.step;
    e.requestStep -= e.step;
    e.step = 0;
    e.origin = 0;
    e.nextTime = e.context.currentTime + 0.05;
    e.remaining = 0.05;
}

// Seamless in-run change of biome. Cheap and idempotent (safe every frame):
// it only records the destination; the scheduler thins the current theme
// to pads over `bars` bars (1-8, default 2), switches on a bar downbeat
// and blooms the new theme with a tempo glide over the same span.
// Intensity, mute, pause/resume and stop keep their usual meaning. A newer
// request before the switch retargets the same downbeat; asking for the
// running theme again cancels the switch and blooms back. `onSwitch(id,
// audioTime)` runs when the switch downbeat is scheduled (about 0.17 s
// ahead, for example to call `Sfx.setBiome`); a pause may replay it, so it
// must be idempotent. When the score is not running, this is `setBiome`.
export function transitionTo(
    e: Engine,
    id: string,
    { bars = TRANSITION_BARS, onSwitch = null }: TransitionOptions = {}
) {
    const target = biomeOf(id);
    if (!e.running) {
        setBiome(e, target);
        try {
            onSwitch?.(target, e.context.currentTime);
        } catch {
            /* A caller's hook must never stop the score. */
        }
        return false;
    }
    const span = Math.min(MAX_TRANSITION_BARS, Math.max(1, Math.round(Number.isFinite(bars) ? bars : TRANSITION_BARS)));
    if (target !== e.wanted.id || span !== e.wanted.bars || onSwitch !== e.wanted.onSwitch) {
        e.wanted = { id: target, bars: span, onSwitch: typeof onSwitch === 'function' ? onSwitch : null };
    }
    return true;
}

// Scheduler view of a transition (about 0.17 s ahead of what is heard),
// or null. `phase` is 'thin' until the switch downbeat, then 'bloom'.
export function getTransition(e: Engine) {
    const { transition } = e;
    if (transition === null) return null;
    const thinning = transition.to !== null && e.step <= transition.switchStep;
    return {
        to: thinning ? transition.toId : e.biomeId,
        phase: thinning ? 'thin' : 'bloom',
        thin: e.cueThin,
        tempo: e.cueTempo,
        stepsToSwitch: thinning ? transition.switchStep - e.step : 0,
    };
}
