import type { Engine } from './engine.ts';
import { BUS_LEVEL } from './mixBus.ts';
import { FLOW_PAD_PANS } from './shapes.ts';
import { stingLift } from './instruments.ts';
import { chordAt, toneAt } from './score.ts';
import { pendingSwitchTheme } from './transition.ts';
import type { Theme } from './types.ts';
import { required } from '../../shared/required.ts';

// Short dip of the whole score (R4) so a big SFX moment reads clearly:
// `db` is clamped to -4...0, `hold` (s) to 0...2. The bus glides down in
// about 0.1 s, holds, then comes back over about 0.75 s. The room and echo
// sends sit after the bus, so tails dip with it and nothing is cut. An
// overlapping duck keeps the deeper depth and the later end. A no-op
// (false) when stopped, paused, muted or resolved; pause/resume/stop reset
// the bus as before, so a duck can never stick.
const DUCK_LIMITS = Object.freeze({ min: -4, hold: 2, attack: 0.035, release: 0.25 });

export function accent(e: Engine) {
    if (!e.running || e.paused || e.wasMuted) return;
    const chord = chordAt(e.theme, Math.floor((e.step - e.origin) / 8));
    const at = e.context.currentTime + 0.015;
    for (const [index, note] of chord.slice(2).entries()) {
        e.voices.play(note + 12, at + index * 0.06, 0.75, 'horn', 0.035, (index - 1) * 0.3);
    }
}

// Short in-key reactions placed on the next scheduled eighth. No ducking:
// they sit in the free upper register over the running score.
export function sting(e: Engine, kind: string) {
    if (kind !== 'comboBank' && kind !== 'wipeout' && kind !== 'flow') return false;
    if (kind === 'wipeout' && (e.requested !== 0 || e.level !== 0)) {
        // A fall calms the score at the next beat instead of after a bar's grace.
        if (e.requested !== 0) e.requestStep = e.step;
        e.requested = 0;
        e.urgent = e.level !== 0;
    }
    if (!e.running || e.paused || e.wasMuted) return false;
    const now = e.context.currentTime;
    if (now - e.lastSting < 0.3) return false;
    const placed = stingPlacement(e, now);
    e.lastSting = now;
    const { at, theme, local } = placed;
    const chord = chordAt(theme, Math.floor(local / 8));
    const pulse = e.lastPulse;
    if (kind === 'flow') playFlowSting(e, at, chord, pulse);
    else if (kind === 'comboBank') playComboSting(e, at, chord, pulse, theme);
    else playSigh(e, at, chord, pulse);
    return true;
}

// The next unscheduled step: a queued switch there already belongs to the new theme.
function stingPlacement(e: Engine, now: number) {
    const switchTo = pendingSwitchTheme(e);
    let at = e.nextTime;
    let theme = switchTo ?? e.theme;
    let local = switchTo ? 0 : e.step - e.origin;
    for (const entry of e.pending) {
        if (entry.time >= now + 0.012) {
            at = entry.time;
            theme = entry.sounding;
            local = entry.local;
            break;
        }
    }
    if (at < now + 0.012 || at > now + 0.3) at = now + 0.015;
    return { at, theme, local };
}

// Flow V4: a rising pluck run through the chord (sixteenths), into
// a held high string chord on the following beat.
function playFlowSting(e: Engine, at: number, chord: number[], pulse: number) {
    const { play } = e.voices;
    for (let index = 0; index < 5; index++) {
        play(
            toneAt(chord, index) + 12,
            at + (index * pulse) / 2,
            pulse * 0.45,
            'pluck',
            0.03 + index * 0.002,
            -0.3 + index * 0.15
        );
    }
    for (let index = 0; index < 3; index++) {
        play(
            toneAt(chord, index + 2) + 12,
            at + pulse * 2.5,
            pulse * 5,
            'strings',
            0.016,
            required(FLOW_PAD_PANS[index], 'FLOW_PAD_PANS[index]')
        );
    }
    play(toneAt(chord, 4), at + pulse * 2.5, pulse * 1.6, 'harp', 0.045, -0.15);
}

// Rising sixteenths through the chord, landing on a held fifth.
function playComboSting(e: Engine, at: number, chord: number[], pulse: number, theme: Theme) {
    const { play } = e.voices;
    const lift = stingLift(theme.counter, chord);
    for (let index = 1; index <= 3; index++) {
        play(
            toneAt(chord, index) + 12 + lift,
            at + ((index - 1) * pulse) / 2,
            pulse * 0.45,
            theme.counter,
            0.036,
            -0.2 + index * 0.1
        );
    }
    play(toneAt(chord, 4) + 12 + lift, at + pulse * 1.5, pulse * 2.4, theme.counter, 0.042, 0.25);
    play(toneAt(chord, 4), at + pulse * 1.5, pulse * 1.6, 'harp', 0.045, -0.15);
}

// A soft descending sigh over the low root; the phrase keeps going.
function playSigh(e: Engine, at: number, chord: number[], pulse: number) {
    const { play } = e.voices;
    play(toneAt(chord, 0), at, pulse * 5, 'cello', 0.016, -0.2);
    for (let index = 0; index < 4; index++) {
        play(
            toneAt(chord, 4 - index),
            at + index * pulse,
            pulse * 0.9,
            'harp',
            0.042 - index * 0.006,
            0.3 - index * 0.15
        );
    }
}

// Gentle ending cue for the Voyage arrival. On the next free eighth it
// plays the tonic of the theme heard there: held pads and cello root, a
// rising harp through the chord and the lead on the upper tonic. Then the
// scheduler stops (the phrase simply ends there) and a following stop()
// lets the coda ring out (about 3 s) instead of cutting it. start(),
// setBiome(), mute and dispose() still cut it. Once per run; false when
// not running, paused, muted or already resolved.
export function resolve(e: Engine) {
    if (!e.running || e.paused || e.wasMuted || e.coda) return false;
    const now = e.context.currentTime;
    while (e.pending.length && required(e.pending[0], 'pending[0]').time < now) e.pending.shift();
    const home = pendingSwitchTheme(e) ?? e.theme;
    const chord = chordAt(home, 0);
    // The first unscheduled step, at most one eighth past the look-ahead.
    const pulse = e.lastPulse;
    let at = e.nextTime;
    if (at < now + 0.012 || at > now + 0.18 + pulse) at = now + 0.015;
    e.coda = true;
    e.voices.setMarking(true);
    const { play } = e.voices;
    const hold = pulse * 14;
    for (const [index, note] of chord.slice(2).entries()) play(note, at, hold, 'strings', 0.016, (index - 1) * 0.55);
    play(toneAt(chord, 0), at, hold, 'cello', 0.02, -0.4);
    play(toneAt(chord, 0) - 12, at, pulse * 4, 'bass', 0.09, -0.25);
    for (let index = 1; index <= 4; index++) {
        play(
            toneAt(chord, index),
            at + (index - 1) * pulse,
            pulse * 2.4,
            'harp',
            0.046 - index * 0.004,
            -0.3 + index * 0.15
        );
    }
    play(toneAt(chord, 2) + 12, at + pulse * 4, pulse * 8, home.lead, 0.05, 0.2);
    e.voices.setMarking(false);
    e.codaEnd = at + hold + 0.5;
    return true;
}

export function duck(e: Engine, db = -3, hold = 0.4) {
    if (!e.running || e.paused || e.wasMuted || e.coda) return false;
    const depth = Number.isFinite(db) ? Math.max(DUCK_LIMITS.min, Math.min(0, db)) : 0;
    const span = Number.isFinite(hold) ? Math.max(0, Math.min(DUCK_LIMITS.hold, hold)) : 0;
    if (depth === 0) return false;
    const now = e.context.currentTime;
    const active = now < e.duckEnd + DUCK_LIMITS.release * 3;
    e.duckDepth = active ? Math.min(e.duckDepth, depth) : depth;
    e.duckEnd = active ? Math.max(e.duckEnd, now + span) : now + span;
    const param = e.graph.bus.gain;
    // Hold the current value so a new automation never jumps.
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
    else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
    }
    param.setTargetAtTime(BUS_LEVEL * 10 ** (e.duckDepth / 20), now, DUCK_LIMITS.attack);
    param.setTargetAtTime(BUS_LEVEL, e.duckEnd, DUCK_LIMITS.release);
    return true;
}
