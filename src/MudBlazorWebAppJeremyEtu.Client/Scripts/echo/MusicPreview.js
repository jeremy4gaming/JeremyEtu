// @ts-check
import { beatPosition } from './BeatClock.js';
import { getExperience } from './Catalog.js';
import { normalizeSettings } from './Settings.js';
import { createKit } from './Instruments.js';
import { getMusicScore, resolveScoreId, stepEvents, harmonyAt, layerWeights, hash } from './MusicScores.js';

/**
 * @typedef {import('./MusicScores.js').MusicScore} MusicScore
 * @typedef {import('./Settings.js').Settings} Settings
 * @typedef {{ id: string, theme?: string, bpm?: number, melody?: readonly number[], roots?: readonly number[] }} PreviewTrack
 * @typedef {'gallery' | 'level'} Mood
 * @typedef {{ sources: AudioScheduledSourceNode[], nodes: AudioNode[], out: GainNode, anchor: AudioScheduledSourceNode, end: number, priority?: number, kind?: string }} Voice
 * @typedef {{ when: number, velocity?: number, duration?: number, midi?: number, notes?: number[], attack?: number, release?: number, bright?: number, destination?: AudioNode }} PlayOptions
 * @typedef {{ when: number, root: number, third: number, fifth: number, note?: number, velocity: number }} SfxOptions
 * @typedef {object} Kit
 * @property {Record<string, AudioNode>} strips
 * @property {(name: string, options: PlayOptions) => Voice | null} play
 * @property {(kind: string, options: SfxOptions) => Voice | null} sfx
 * @property {(kind: string, options: { when: number, level?: number }) => Voice} ambientBed
 * @property {(bpm: number, when: number) => void} setTempo
 * @property {() => void} dispose
 * @typedef {'master' | 'music' | 'effects' | 'ambient'} BusName
 * @typedef {ReturnType<typeof createGraph>} Graph
 * @typedef {(voice: Voice, priority?: number, kind?: string) => void} VoiceSink
 * @typedef {{ notes: [string, string, number, number, number, number][], pad?: { delay: number, duration: number, velocity: number, fifth?: boolean, attack?: number, major?: boolean }, riser?: number }} Stinger
 */

export const MAX_PREVIEW_VOICES = 56;
const MAX_EFFECT_VOICES = 10;
const MAX_RETIRED = 64;
const LOOKAHEAD = 0.15;
const START_DELAY = 0.065;

/**
 * @param {{ melody?: readonly number[], roots?: readonly number[] }} track
 * @param {number} step
 */
export function previewNotes(track, step) {
    const fallback = /** @type {{ melody: readonly number[], roots: readonly number[] }} */ (getExperience('jardins'));
    const melody = track.melody ?? fallback.melody;
    const roots = track.roots ?? fallback.roots;
    const index = Math.max(0, Math.trunc(step));
    return {
        lead: melody[index % melody.length],
        root: roots[Math.floor(index / 8) % roots.length],
        chord: index % 8 === 0,
        bass: index % 2 === 0,
        kick: index % 4 === 0
    };
}

// Higher survives voice stealing: the pad and bass are the floor of the music, hats go first.
/** @type {Record<string, number>} */
const PRIORITY = { pad: 5, bass: 5, riser: 3, lead: 4, counter: 3, motif: 3, kick: 3, tom: 2, snare: 2, wood: 2, pluck: 2, hat: 1, shaker: 1, chime: 0 };
const DRUMS = new Set(['kick', 'snare', 'hat', 'shaker', 'wood', 'tom']);
// Ambient chimes: how likely a bar is to carry one (night air and the hall only).
/** @type {Record<string, number>} */
const CHIME_ODDS = { night: 0.3, hall: 0.12 };

/** @param {number} pc @param {number} target */
const nearestPitch = (pc, target) => target + ((((pc - target) % 12) + 18) % 12) - 6;
/** @param {number} value */
const clamp01 = value => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

// Everything that starts on one transport step, as instrument calls. `sink` receives each
// new voice (the engine registers it for voice limiting and disposal).
/**
 * @param {Kit} kit
 * @param {MusicScore} score
 * @param {number} step
 * @param {number} at
 * @param {number[]} levels
 * @param {{ resume?: boolean, sink: VoiceSink, now: number, music?: boolean }} options
 */
function scheduleStep(kit, score, step, at, levels, { resume = false, sink, now, music = true }) {
    if (!music) return;
    const stepSeconds = score.stepSeconds;
    /** @param {number} base */
    const clock = base => Math.max(now + 0.003, base);
    for (const event of stepEvents(score, step, { resume })) {
        const level = event.count ? 1 : levels[event.layer] ?? 1;
        if (level < 0.035) continue;
        const velocity = event.vel * level * (score.mix?.[event.part] ?? 1);
        const when = clock(at + event.delay);
        const duration = (event.dur ?? 2) * stepSeconds;
        const part = event.part;
        /** @type {Voice | null} */
        let voice;
        if (part === 'pad') {
            const bright = 0.2 + 0.25 * levels[1] + 0.25 * levels[2] + 0.25 * levels[3];
            voice = kit.play('pad', { when, notes: event.notes, duration, velocity, attack: event.resumed ? 0.45 : 0.9, release: 1.3, bright });
        } else if (part === 'bass') voice = kit.play('bass', { when, midi: event.midi, duration: duration * 0.92, velocity });
        else if (part === 'riser') voice = kit.play('riser', { when, duration, velocity });
        else if (DRUMS.has(part)) {
            const midi = event.count && part === 'wood' ? score.count?.accent ?? 0 - (event.accent ? 0 : 7) : event.midi;
            voice = kit.play(part, { when, velocity, midi });
        } else {
            const name = score.instruments[part];
            voice = kit.play(name, { when, midi: event.midi, duration: name === 'flute' ? duration * 0.97 : duration, velocity });
        }
        if (voice) sink(voice, PRIORITY[part] ?? 1, 'music');
    }
    const odds = CHIME_ODDS[score.ambient];
    const local = step - score.introSteps;
    if (odds && local >= 0 && local % score.grid === 0) {
        const bar = Math.floor(local / score.grid);
        const pass = Math.floor(bar / score.bars);
        if (hash(bar, 99, pass) < odds * (score.ambientLevel ?? 1) * 1.4) {
            const harmony = harmonyAt(score, step);
            const tone = harmony.tones[Math.floor(hash(bar, 7, pass) * 4)];
            const midi = nearestPitch(tone, 88);
            const offset = hash(bar, 41, pass) * score.grid * stepSeconds * 0.8;
            const voice = kit.play('bell', { when: clock(at + offset), midi, duration: 1.4, velocity: 0.5, destination: kit.strips.chime });
            if (voice) sink(voice, PRIORITY.chime, 'music');
        }
    }
}

/**
 * @param {BaseAudioContext} context
 * @param {number} bpm
 */
function createGraph(context, bpm) {
    const gain = () => context.createGain();
    const master = gain(); const music = gain(); const effects = gain(); const ambient = gain();
    const gate = gain();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    music.connect(master);
    effects.connect(master);
    ambient.connect(master);
    master.connect(gate);
    gate.connect(limiter);
    limiter.connect(context.destination);
    const kit = createKit(context, { music, effects, ambient, bpm });
    return { master, music, effects, ambient, gate, limiter, kit };
}

/** @type {BusName[]} */
const BUS_NAMES = ['master', 'music', 'effects', 'ambient'];
/** @type {Record<string, string>} */
const EFFECT_ALIASES = {
    jump: 'jump', wallJump: 'wallJump', wallVault: 'wallJump', land: 'land', attack: 'punch', punch: 'punch', enemyHit: 'punch', shotHit: 'punch',
    heavy: 'heavy', charged: 'heavy', bossHit: 'heavy', groundPound: 'pound', pound: 'pound', poundLand: 'pound', shockwave: 'pound',
    wallRun: 'wallRun', pickup: 'pickup', memory: 'memory', spring: 'spring', hurt: 'hurt', guard: 'guard', stagger: 'guard', bossSlam: 'bossSlam', crumble: 'crumble'
};
/** @param {unknown} text */
const camel = text => String(text).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
/** @param {string} kind */
export const effectName = kind => EFFECT_ALIASES[camel(kind)] ?? 'jump';

// Stingers: short figures on the current chord. Each entry is [instrument, pitch, delay in
// seconds, velocity, duration]; pitches are `r` root, `t` third, `f` fifth plus an octave offset.
/** @type {Record<string, Stinger>} */
const STINGERS = {
    checkpoint: { notes: [['bell', 'r', 12, 0, 0.5, 1.2], ['bell', 'f', 12, 0.14, 0.42, 1.2], ['bell', 'r', 24, 0.28, 0.4, 1.4], ['marimba', 'r', 0, 0, 0.45, 0.5]] },
    memory: { notes: [['bell', 'r', 12, 0, 0.5, 1.6], ['bell', 't', 12, 0.1, 0.45, 1.6], ['bell', 'f', 12, 0.2, 0.45, 1.6], ['bell', 'r', 24, 0.32, 0.5, 2], ['kalimba', 'f', 24, 0.42, 0.35, 1.2]], pad: { delay: 0, duration: 3, velocity: 0.45 } },
    'boss-start': { notes: [['tom', 'r', -24, 0, 0.9, 1], ['tom', 'r', -24, 0.52, 0.8, 1], ['tom', 'f', -24, 1.04, 0.7, 1], ['bass', 'r', -24, 0, 0.8, 2.4]], pad: { delay: 0, duration: 4, velocity: 0.5, fifth: true, attack: 1.4 }, riser: 1.6 },
    'boss-defeated': { notes: [['bell', 'r', 12, 0, 0.5, 1.4], ['bell', 'f', 12, 0.11, 0.5, 1.4], ['bell', 'r', 24, 0.22, 0.5, 1.6], ['bell', 'f', 24, 0.33, 0.5, 1.8], ['bell', 'r', 36, 0.44, 0.42, 2.2], ['tom', 'r', -12, 0, 0.7, 1], ['flute', 'r', 12, 0.5, 0.55, 1.8]], pad: { delay: 0.05, duration: 4, velocity: 0.5, major: true } },
    finish: { notes: [['bell', 'r', 12, 0, 0.5, 2], ['bell', 'f', 12, 0.18, 0.45, 2], ['bell', 'r', 24, 0.36, 0.45, 2.4], ['kalimba', 'f', 24, 0.54, 0.4, 1.6], ['flute', 'r', 12, 0.7, 0.55, 2.8], ['bass', 'r', -24, 0, 0.7, 3]], pad: { delay: 0, duration: 5.5, velocity: 0.5, major: true } },
    respawn: { notes: [['marimba', 'f', 12, 0, 0.45, 0.4], ['marimba', 'r', 12, 0.17, 0.4, 0.5], ['bell', 'r', 0, 0.2, 0.25, 1.2]], riser: 0.7 }
};
export const STINGER_NAMES = Object.freeze(Object.keys(STINGERS));

/**
 * @param {PreviewTrack} track
 * @param {string} mood
 * @returns {MusicScore}
 */
function scoreOf(track, mood) {
    const found = getMusicScore(resolveScoreId(track, mood));
    if (!found) throw new Error('Unknown music score.');
    return found;
}

/**
 * @param {{ track?: PreviewTrack, settings?: unknown, contextFactory?: () => AudioContext, onError?: (error?: unknown) => void }} [options]
 */
export function createMusicPreview({ track = getExperience('jardins'), settings, contextFactory, onError = () => {} } = {}) {
    let selected = track;
    /** @type {Mood} */
    let mood = 'level';
    let score = scoreOf(selected, mood);
    let volumes = normalizeSettings(settings);
    /** @type {AudioContext | null} */
    let context = null;
    /** @type {Graph | null} */
    let graph = null;
    /** @type {ReturnType<typeof setInterval> | null} */
    let timer = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let pauseTimer = null;
    let disposed = false;
    let playing = false;
    let paused = false;
    let anchor = 0;
    let offset = 0;
    let nextStep = 0;
    /** @type {Promise<boolean> | null} */
    let pending = null;
    let playGeneration = 0;
    let needsPad = true;
    let failed = false;
    /** @type {Voice | null} */
    let bed = null;
    let bedKey = '';
    /** @type {number | null} */
    let requested = null;
    let committed = 0;
    const levels = [1, 0, 0, 0];
    /** @type {Set<Voice>} */
    const voices = new Set();
    /** @type {Set<Voice>} */
    const retired = new Set();
    /** @type {Map<string, number>} */
    const lastEffect = new Map();
    let ladder = 0;
    let ladderAt = -10;
    let stingerAt = -10;
    let effectCount = 0;

    const seconds = () => offset + (playing && context ? Math.max(0, context.currentTime - anchor) : 0);
    const clearTimer = () => {
        if (timer !== null) clearInterval(timer);
        timer = null;
    };
    /** @param {Voice} voice */
    const priorityOf = voice => voice.priority ?? 0;
    /** @param {BusName} name */
    const audible = name => volumes.master > 0 && volumes[name] > 0;
    const target = () => (requested === null ? score.defaultIntensity : requested);

    // ----- voices -----
    /** @param {Voice} voice */
    function releaseVoice(voice) {
        voices.delete(voice);
        retired.delete(voice);
        voice.anchor.onended = null;
        for (const node of voice.nodes) { try { node.disconnect(); } catch { /* Already disconnected. */ } }
    }

    // Fades one voice out and lets the source end on its own, so a cut never clicks.
    /** @param {Voice} voice @param {number} [fade] */
    function retire(voice, fade = 0.04) {
        voices.delete(voice);
        if (!context) { releaseVoice(voice); return; }
        const now = context.currentTime;
        try {
            voice.out.gain.cancelScheduledValues(now);
            voice.out.gain.setTargetAtTime(0, now, Math.max(0.004, fade / 4));
        } catch { /* The voice already ended. */ }
        for (const source of voice.sources) { try { source.stop(now + fade * 1.6 + 0.02); } catch { /* Already ended. */ } }
        retired.add(voice);
        if (retired.size > MAX_RETIRED) {
            const oldest = retired.values().next().value;
            if (oldest) releaseVoice(oldest);
        }
    }

    /** @param {number} [fade] */
    function silence(fade = 0.05) {
        for (const voice of [...voices]) retire(voice, fade);
    }

    function flushRetired() {
        for (const voice of [...retired]) releaseVoice(voice);
    }

    /** @param {Voice | null | undefined} voice @param {number} [priority] @param {string} [kind] */
    function register(voice, priority = 1, kind = 'music') {
        if (!voice || disposed || !graph || !context) return;
        voice.priority = priority;
        voice.kind = kind;
        if (kind === 'effect') {
            let count = 0;
            /** @type {Voice | null} */
            let oldest = null;
            for (const candidate of voices) if (candidate.kind === 'effect') { count++; oldest ??= candidate; }
            if (count >= MAX_EFFECT_VOICES && oldest) retire(oldest, 0.02);
        }
        if (voices.size >= MAX_PREVIEW_VOICES) {
            /** @type {Voice | null} */
            let victim = null;
            for (const candidate of voices) if (!victim || priorityOf(candidate) < priorityOf(victim)) victim = candidate;
            if (victim) {
                if (priorityOf(victim) > priority) {
                    for (const source of voice.sources) { try { source.stop(context.currentTime); } catch { /* Never started. */ } }
                    voice.nodes.forEach(node => { try { node.disconnect(); } catch { /* Fine. */ } });
                    return;
                }
                retire(victim, 0.02);
            }
        }
        voices.add(voice);
        voice.anchor.onended = () => releaseVoice(voice);
    }

    function applyVolumes() {
        if (!context || !graph) return;
        for (const name of BUS_NAMES) graph[name].gain.setTargetAtTime(volumes[name] / 100, context.currentTime, 0.025);
    }

    /** @param {BaseAudioContext} audio */
    function createGraphNow(audio) {
        graph = createGraph(audio, score.bpm);
        applyVolumes();
    }

    // ----- ambience -----
    function syncBed() {
        if (!context || !graph || !playing || disposed) return;
        const key = `${score.ambient}:${score.ambientLevel ?? 1}`;
        if (bed && bedKey === key) return;
        if (bed) { retire(bed, 1.2); bed = null; }
        bedKey = key;
        bed = graph.kit.ambientBed(score.ambient, { when: context.currentTime, level: score.ambientLevel ?? 1 });
        const own = bed;
        own.anchor.onended = () => releaseVoice(own);
    }

    /** @param {number} [fade] */
    function dropBed(fade = 0.05) {
        if (!bed) return;
        retire(bed, fade);
        bed = null;
        bedKey = '';
    }

    // ----- transport -----
    function snapLevels() {
        committed = target();
        const weights = layerWeights(committed);
        for (let index = 1; index < 4; index++) levels[index] = weights[index];
    }

    // Layers commit on the beat and glide over about a bar: a rise is a crescendo, a fall a decrescendo.
    /** @param {number} step */
    function advanceLevels(step) {
        if (step % score.stepsPerBeat === 0) committed = target();
        const weights = layerWeights(committed);
        for (let index = 1; index < 4; index++) {
            const rising = weights[index] > levels[index];
            levels[index] += (weights[index] - levels[index]) * (1 - Math.exp(-score.stepSeconds / (rising ? 1.1 : 2)));
        }
    }

    /** @param {unknown} error */
    function fail(error) {
        if (failed) return;
        failed = true;
        playing = false;
        clearTimer();
        hush();
        if (!disposed) onError(error);
    }

    function schedule() {
        if (!playing || disposed || !graph || context?.state !== 'running') return;
        const stepSeconds = score.stepSeconds;
        // Do not dump missed notes after a suspended tab or slow frame.
        nextStep = Math.max(nextStep, Math.ceil(seconds() / stepSeconds - 0.000001));
        let scheduled = 0;
        try {
            while (anchor + nextStep * stepSeconds - offset < context.currentTime + LOOKAHEAD && scheduled < 12) {
                const at = anchor + nextStep * stepSeconds - offset;
                advanceLevels(nextStep);
                const music = audible('music');
                scheduleStep(graph.kit, score, nextStep, at, levels, { resume: needsPad, sink: register, now: context.currentTime, music });
                needsPad = music ? false : true;
                nextStep++;
                scheduled++;
            }
        } catch (error) { fail(error); }
    }

    function hush() {
        if (context && graph) {
            const now = context.currentTime;
            try {
                graph.gate.gain.cancelScheduledValues(now);
                graph.gate.gain.setTargetAtTime(0, now, 0.012);
            } catch { /* The context is closing. */ }
        }
        silence(0.04);
        dropBed(0.04);
        if (pauseTimer !== null) clearTimeout(pauseTimer);
        // Let the gate fade out, then free every node and let the device rest.
        pauseTimer = setTimeout(() => {
            pauseTimer = null;
            if (disposed) return;
            flushRetired();
            if (!playing) context?.suspend().catch(error => { if (!disposed) onError(error); });
        }, 90);
    }

    /** @param {number} generation */
    async function begin(generation) {
        if (disposed) return false;
        try {
            if (!context) {
                const scope = /** @type {{ AudioContext?: typeof AudioContext, webkitAudioContext?: typeof AudioContext }} */ (globalThis);
                const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
                if (contextFactory) context = contextFactory();
                else if (Constructor) context = new Constructor();
                else throw new Error('Web Audio indisponible sur ce navigateur.');
                createGraphNow(context);
            }
            await context.resume();
            if (disposed || generation !== playGeneration) return false;
            const bus = graph;
            if (!bus) return false;
            if (!paused) {
                offset = 0;
                nextStep = 0;
                snapLevels();
            }
            anchor = context.currentTime + START_DELAY;
            playing = true;
            paused = false;
            failed = false;
            needsPad = true;
            const now = context.currentTime;
            bus.gate.gain.cancelScheduledValues(now);
            bus.gate.gain.setValueAtTime(0, now);
            bus.gate.gain.setTargetAtTime(1, anchor - 0.01, 0.012);
            bus.kit.setTempo(score.bpm, now);
            syncBed();
            clearTimer();
            timer = setInterval(schedule, 25);
            schedule();
            return true;
        } catch (error) {
            if (disposed || generation !== playGeneration) return false;
            playing = false;
            clearTimer();
            silence(0);
            flushRetired();
            if (!disposed && generation === playGeneration) onError(error);
            return false;
        }
    }

    function pause() {
        if (!playing) return;
        offset = seconds();
        nextStep = Math.ceil(offset / score.stepSeconds - 0.000001);
        playing = false;
        paused = true;
        clearTimer();
        hush();
    }

    function stop() {
        playGeneration++;
        pending = null;
        pause();
        paused = false;
        offset = 0;
        nextStep = 0;
    }

    // A new composition or mood starts from its own beginning, with the old voices fading out.
    function reselect() {
        score = scoreOf(selected, mood);
        silence(0.08);
        offset = 0;
        nextStep = 0;
        needsPad = true;
        anchor = context ? context.currentTime + START_DELAY : 0;
        if (context && graph) graph.kit.setTempo(score.bpm, context.currentTime);
        if (playing) { snapLevels(); syncBed(); schedule(); }
    }

    // ----- effects -----
    function currentHarmony() {
        const step = Math.floor(seconds() / score.stepSeconds);
        const harmony = harmonyAt(score, step);
        const root = nearestPitch(harmony.root, 62);
        return { harmony, root, third: root + harmony.intervals[1], fifth: root + harmony.intervals[2] };
    }

    /** @param {ReturnType<typeof harmonyAt>} harmony */
    function ladderNote(harmony) {
        const scale = harmony.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
        const base = nearestPitch(harmony.tonic % 12, 69);
        const index = Math.min(ladder, 9) - (ladder > 9 ? (ladder % 2) : 0);
        return base + scale[index % 5] + 12 * Math.floor(index / 5);
    }

    /** @param {string} kind @param {{ melodic?: boolean }} [options] */
    function effect(kind, { melodic = false } = {}) {
        if (!playing || disposed || !graph || context?.state !== 'running' || !audible('effects')) return;
        const name = effectName(kind);
        const now = context.currentTime;
        // A held key or a burst of events must not stack identical sounds.
        if (now - (lastEffect.get(name) ?? -10) < 0.035) return;
        lastEffect.set(name, now);
        let when = now + 0.004;
        if (melodic) {
            const clock = seconds();
            const wait = Math.ceil(clock / score.stepSeconds - 0.000001) * score.stepSeconds - clock;
            when = now + Math.max(0.004, wait < 0.05 ? wait : 0);
        }
        const { harmony, root, third, fifth } = currentHarmony();
        let note;
        if (name === 'pickup') {
            if (now - ladderAt > 1.6) ladder = 0;
            note = ladderNote(harmony);
            ladder++;
            ladderAt = now;
        }
        effectCount++;
        register(graph.kit.sfx(name, { when, root, third, fifth, note, velocity: 1 }), 4, 'effect');
    }

    // A figure on the current chord, started on the next step of the grid (never more than ~0.3 s away).
    /** @param {string} name */
    function stinger(name) {
        const spec = STINGERS[name];
        if (!spec || !playing || disposed || !graph || context?.state !== 'running' || !audible('music')) return false;
        const now = context.currentTime;
        if (now - stingerAt < 0.3) return false;
        stingerAt = now;
        const clock = seconds();
        const wait = Math.ceil(clock / score.stepSeconds - 0.000001) * score.stepSeconds - clock;
        const start = now + Math.max(0.01, wait < 0.3 ? wait : 0);
        const { harmony, root, third, fifth } = currentHarmony();
        /** @type {Record<string, number>} */
        const pitch = { r: root, t: third, f: fifth };
        for (const [instrument, degree, octave, delay, velocity, duration] of spec.notes) {
            register(graph.kit.play(instrument, { when: start + delay, midi: pitch[degree] + octave, duration, velocity }), 4, 'music');
        }
        if (spec.pad) {
            const tonic = nearestPitch(harmony.root, 55);
            const triad = spec.pad.fifth ? [tonic, tonic + 7, tonic + 12, tonic + 19] : [tonic, tonic + (spec.pad.major ? 4 : harmony.intervals[1]), tonic + 7, tonic + 12];
            register(graph.kit.play('pad', { when: start + spec.pad.delay, notes: triad, duration: spec.pad.duration, velocity: spec.pad.velocity, attack: spec.pad.attack ?? 0.5, release: 1.6, bright: 0.6 }), 4, 'music');
        }
        if (spec.riser) register(graph.kit.play('riser', { when: start, duration: spec.riser, velocity: 0.5 }), 3, 'music');
        return true;
    }

    return {
        play() {
            if (playing) return Promise.resolve(true);
            if (pending) return pending;
            const generation = ++playGeneration;
            const request = begin(generation).finally(() => { if (pending === request) pending = null; });
            pending = request;
            return pending;
        },
        pause, stop,
        position: () => beatPosition(seconds(), score.bpm),
        /** @param {PreviewTrack} next */
        setTrack(next) {
            if (next.id === selected.id) return;
            selected = next;
            reselect();
        },
        // 'gallery' plays the quiet music box; 'level' (the default) plays the track's own composition.
        /** @param {string} next */
        setMood(next) {
            if ((next !== 'gallery' && next !== 'level') || next === mood) return;
            mood = next;
            reselect();
        },
        // 0..1. Layers fade in as it rises (pad+bass → plucks → drums → lead), committed on the beat.
        /** @param {number} value */
        setIntensity(value) {
            requested = clamp01(value);
            if (!playing) snapLevels();
        },
        stinger,
        /** @param {unknown} next */
        setVolumes(next) {
            volumes = normalizeSettings(next);
            applyVolumes();
        },
        // A melodic effect lands on the next grid step when that is close; every effect is pitched from the current chord.
        effect,
        // Jump the transport to a position (a checkpoint) without restarting the phrase from zero.
        /** @param {number} next */
        seek(next) {
            const target2 = Number.isFinite(next) ? Math.max(0, next) : 0;
            silence(0.05);
            offset = target2;
            nextStep = Math.ceil(target2 / score.stepSeconds - 0.000001);
            needsPad = true;
            if (playing && context) { anchor = context.currentTime + START_DELAY; schedule(); }
        },
        time: () => seconds(),
        snapshot: () => ({
            playing, paused, disposed, voices: voices.size, state: context?.state ?? 'uninitialized', track: selected.id, mood, score: score.id,
            intensity: committed, layers: levels.map(value => Math.round(value * 1000) / 1000), effects: effectCount, position: beatPosition(seconds(), score.bpm)
        }),
        async dispose() {
            if (disposed) return;
            disposed = true;
            playGeneration++;
            playing = false;
            clearTimer();
            if (pauseTimer !== null) clearTimeout(pauseTimer);
            pauseTimer = null;
            for (const voice of [...voices, ...retired]) releaseVoice(voice);
            if (bed) { releaseVoice(bed); bed = null; }
            if (graph) {
                graph.kit.dispose();
                for (const node of [graph.master, graph.music, graph.effects, graph.ambient, graph.gate, graph.limiter]) node.disconnect();
            }
            graph = null;
            if (context && context.state !== 'closed') {
                try { await context.close(); } catch { /* Navigating away must remain safe. */ }
            }
        }
    };
}

// Renders a stretch of a composition into any (Offline)AudioContext, with every layer at a
// fixed intensity. Used to measure loudness and balance without listening; the engine's own
// scheduler is not involved, so there is no voice cap here.
/**
 * @param {BaseAudioContext} context
 * @param {{ track: PreviewTrack, mood?: string, intensity?: number, fromStep?: number, steps: number, volumes?: Record<BusName, number> }} options
 */
export function scheduleScoreOffline(context, { track, mood = 'level', intensity = 0.5, fromStep = 0, steps, volumes = { master: 100, music: 100, effects: 100, ambient: 100 } }) {
    const score = scoreOf(track, mood);
    const graph = createGraph(context, score.bpm);
    for (const name of BUS_NAMES) graph[name].gain.value = volumes[name] / 100;
    const weights = layerWeights(intensity);
    const levels = [1, weights[1], weights[2], weights[3]];
    for (let step = fromStep; step < fromStep + steps; step++) {
        scheduleStep(graph.kit, score, step, (step - fromStep) * score.stepSeconds, levels, { resume: step === fromStep, sink: () => {}, now: -1 });
    }
    graph.kit.ambientBed(score.ambient, { when: 0, level: (score.ambientLevel ?? 1) * (volumes.ambient > 0 ? 1 : 0) });
    return { graph, score, seconds: steps * score.stepSeconds };
}
