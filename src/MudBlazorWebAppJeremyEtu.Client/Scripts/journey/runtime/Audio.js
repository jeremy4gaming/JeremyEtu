// @ts-check
// Web Audio graph (single gesture-created context: master → limiter →
// destination, with music/sfx/ambient buses into the master), synthetic wind +
// weather ambience (state.weather, R3), event SFX and score reactions
// (including the weather mood and short ducks on a few big moments, R4).
// Flow V4 (Horizons 3.0): wind scaled to the 5..52 u/s range, a storm roar /
// rumble bed driven by state.storm (Libre), the Flow music layer and storm
// pressure on the score, the board carve loop, spin whirrs, and event-bus cues
// (flow, storm, chasms, near misses) subscribed here rather than in Simulation.
import { createSfx, BIOME_ROOTS } from '../Sfx.js';
import { createMusic, intensityLevel } from '../Music.js';
import { comboActive, comboMultiplier } from '../Combo.js';

/**
 * @typedef {{ param: AudioParam, last: number }} Channel
 * @typedef {{ danger: number, roar: number, rumble: number, tone: number, pan: number, tension: number }} StormAudio
 * @typedef {{ breeze: number, mist: number, drizzle: number, sandstorm: number, heat: number, gust: number, front: number,
 *   visibility: number, brightness: number, density: number }} WeatherMix
 * @typedef {'breeze' | 'mist' | 'drizzle' | 'sandstorm' | 'heat'} WeatherMoodKind
 * @typedef {'master' | 'music' | 'sfx' | 'ambient'} VolumeChannel
 * @typedef {{ intensity?: number, blend?: number, kind?: string, next?: string, gust?: number, front?: number,
 *   visibility?: number }} WeatherInput
 * @typedef {{ enabled?: boolean, caught?: boolean, danger?: number, lastChance?: boolean, warn?: number }} StormInput
 * @typedef {object} WeatherLayers
 * @property {AudioBufferSourceNode[]} sources
 * @property {AudioNode[]} nodes
 * @property {Channel} roar
 * @property {Channel} roarTone
 * @property {Channel | null} roarPan
 * @property {Channel} rumble
 * @property {StormAudio} chase
 * @property {Channel} patter
 * @property {Channel} patterTone
 * @property {Channel} drizzle
 * @property {Channel} storm
 * @property {Channel} stormTone
 * @property {Channel} mist
 * @property {Channel} heat
 * @property {Channel} heatTone
 * @property {Channel} windTone
 * @property {Channel} windLevel
 * @property {Channel[]} fades
 * @property {WeatherMix} mix
 * @property {{ brightness: number, density: number }} mood
 * @property {boolean} stormed
 * @typedef {{ carving: boolean, carve: { speed: number, pump: number }, turns: number, spin: { turn: number, back: boolean } }} RideState
 * @typedef {{ level?: number, reason?: string, lastChance?: boolean, close?: boolean, width?: number } | null | undefined} BusEvent
 * @typedef {object} AudioGraph
 * @property {AudioContext} context
 * @property {GainNode} master
 * @property {DynamicsCompressorNode | null} limiter
 * @property {GainNode} music
 * @property {GainNode} sfx
 * @property {GainNode} ambient
 * @property {AudioBufferSourceNode} wind
 * @property {BiquadFilterNode} windFilter
 * @property {GainNode} windLevel
 * @property {WeatherLayers | null} weather
 * @property {{ bus: NonNullable<import('./State.js').JourneyState['events']>, off: Array<() => void> } | null} [events]
 * @property {RideState} [ride]
 * @typedef {Omit<import('./State.js').JourneyState, 'audio'> & { audio: AudioGraph | null }} AudioState
 */

// Master level at volume 1 (as before R4) and the safety limiter (R4). The
// limiter is a hard-knee DynamicsCompressor: -12 dBFS, 6:1, 3 ms / 250 ms.
// Web Audio adds a fixed makeup gain of (1 / curve(1))^0.6 (spec § 1.19), which
// is exactly +6 dB here (0.6 * 12 * (1 - 1/6)), so the master feeds it 6 dB
// lower: below the threshold the output is bit-for-bit the old level, and it
// only acts above about -6 dBFS of the old output (normal play peaks near
// -17 dBFS, see .opencode/notes/agents/audio.md § R4). Anything louder is held under
// about -3 dBFS, so stacked weather + music + SFX cannot clip. A hard knee
// keeps that makeup exact in every browser (the knee shape is UA-defined).
const MASTER_LEVEL = 0.24;
export const LIMITER = Object.freeze({ threshold: -12, knee: 0, ratio: 6, attack: 0.003, release: 0.25 });
export const LIMITER_MAKEUP_DB = 0.6 * -LIMITER.threshold * (1 - 1 / LIMITER.ratio);
const MASTER_TRIM = 10 ** (-LIMITER_MAKEUP_DB / 20);

/**
 * @param {AudioState} state
 * @param {boolean} limited
 */
function masterGain(state, limited) {
    return state.sound ? MASTER_LEVEL * (limited ? MASTER_TRIM : 1) * state.volumes.master : 0;
}

/** @param {AudioContext} context */
function createLimiter(context) {
    if (typeof context.createDynamicsCompressor !== 'function') return null;
    try {
        const limiter = context.createDynamicsCompressor();
        for (const name of /** @type {Array<keyof typeof LIMITER>} */ (['threshold', 'knee', 'ratio', 'attack', 'release'])) limiter[name].value = LIMITER[name];
        return limiter;
    } catch {
        return null;
    }
}

/** @param {AudioState} state */
export function initAudio(state) {
    if (state.audio) {
        state.audio.context.resume().catch(() => {});
        return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const context = new AudioContext();
    const master = context.createGain();
    // Created once with the context (inside the Start gesture); mute and volume
    // stay on the master gain in front of it; disposeAudio disconnects it.
    const limiter = createLimiter(context);
    master.gain.value = masterGain(state, limiter !== null);
    if (limiter) master.connect(limiter).connect(context.destination);
    else master.connect(context.destination);
    const music = context.createGain(), sfx = context.createGain(), ambient = context.createGain();
    for (const [name, node] of /** @type {Array<[VolumeChannel, GainNode]>} */ ([['music', music], ['sfx', sfx], ['ambient', ambient]])) {
        node.gain.value = state.volumes[name];
        node.connect(master);
    }
    const { buffer, whiteEnd } = createAmbientBuffer(context);
    const wind = loopSource(context, buffer, 0, whiteEnd, 1);
    const windFilter = context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 480;
    const windLevel = context.createGain();
    windLevel.gain.value = 0;
    wind.connect(windFilter).connect(windLevel).connect(ambient);
    wind.start(0, 0);
    state.audio = { context, master, limiter, music, sfx, ambient, wind, windFilter, windLevel,
        weather: createWeatherLayers(context, ambient, buffer, whiteEnd, windFilter, windLevel) };
    state.scoreMusic = createMusic(context, music, state.level?.id);
    state.sfx = createSfx(context, sfx);
    const levelId = state.level?.id;
    if (levelId !== undefined) state.sfx.setBiome(levelId);
    attachAudioEvents(state);
}

// One shared ambience buffer, built once inside the Start gesture (R3):
// [0, 2 s) white noise (the wind loop, as before, and the weather air bed),
// [2, 4 s) rain patter: sparse droplets (a noise tick plus a damped high
// "plip"), looped on its own region. No other ambience buffer exists.
const WHITE_SECONDS = 2;
const PATTER_SECONDS = 2;

/** @param {AudioContext} context */
function createAmbientBuffer(context) {
    const rate = context.sampleRate;
    const white = Math.floor(rate * WHITE_SECONDS);
    const patter = Math.floor(rate * PATTER_SECONDS);
    const buffer = context.createBuffer(1, white + patter, rate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < white; index++) data[index] = Math.random() * 2 - 1;
    const end = white + patter;
    for (let index = white; index < end; index++) data[index] = (Math.random() * 2 - 1) * 0.025;
    // About 70 droplets per second (Poisson spacing), each a few ms long.
    let position = white + Math.floor(Math.random() * rate * 0.01);
    while (position < end) {
        const size = Math.random();
        const amplitude = 0.12 + 0.88 * size * size;
        const decay = Math.exp(-1 / (rate * (0.0012 + Math.random() * 0.004)));
        const step = 2 * Math.PI * (1400 + Math.random() * 2800) / rate;
        let envelope = amplitude;
        for (let index = position, phase = 0; index < end && envelope > 0.002; index++, phase += step) {
            data[index] += envelope * ((Math.random() * 2 - 1) * 0.55 + Math.sin(phase) * 0.45);
            envelope *= decay;
        }
        position += 1 + Math.floor(-Math.log(1 - Math.random() * 0.999) * rate / 70);
    }
    return { buffer, whiteEnd: white / rate };
}

/**
 * @param {AudioContext} context
 * @param {AudioBuffer} buffer
 * @param {number} from
 * @param {number} to
 * @param {number} rate
 */
function loopSource(context, buffer, from, to, rate) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = from;
    source.loopEnd = to;
    if (source.playbackRate) source.playbackRate.value = rate;
    return source;
}

// Weather layers on the ambient bus: two persistent sources over the shared
// buffer (the living-world budget allows +2 loops). The air bed (white
// region, slower rate, so it never lines up with the wind loop) feeds the
// sandstorm hiss, the mist hush and the heat shimmer (a narrow in-key band);
// the rain source (patter region) plus a high air hiss make the drizzle.
// Gusts, breeze and the storm's roar reuse the existing wind loop.
/**
 * @param {AudioContext} context
 * @param {GainNode} ambient
 * @param {AudioBuffer} buffer
 * @param {number} whiteEnd
 * @param {BiquadFilterNode} windFilter
 * @param {GainNode} windLevel
 * @returns {WeatherLayers}
 */
function createWeatherLayers(context, ambient, buffer, whiteEnd, windFilter, windLevel) {
    const air = loopSource(context, buffer, 0, whiteEnd, 0.87);
    const rain = loopSource(context, buffer, whiteEnd, whiteEnd + PATTER_SECONDS, 1);
    const layer = /**
     * @param {AudioBufferSourceNode} source
     * @param {BiquadFilterType} type
     * @param {number} frequency
     * @param {number} q
     */ (source, type, frequency, q) => {
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        if (filter.Q) filter.Q.value = q;
        const level = context.createGain();
        level.gain.value = 0;
        source.connect(filter).connect(level).connect(ambient);
        return { filter, level };
    };
    const patter = layer(rain, 'highpass', 1100, 0.6);
    const drizzle = layer(air, 'highpass', 5200, 0.5);
    const storm = layer(air, 'bandpass', 950, 0.6);
    const mist = layer(air, 'bandpass', 1500, 0.5);
    const heat = layer(air, 'bandpass', 1175, 16);
    // Flow V4 storm chase (Libre): a roaring wall (low-pass that opens as the
    // front approaches, panned from behind-left toward the centre) and a low
    // rumble, both on the air bed: no new source.
    const roarFilter = context.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = STORM_AUDIO.toneFar;
    if (roarFilter.Q) roarFilter.Q.value = 0.8;
    const roarPan = typeof context.createStereoPanner === 'function' ? context.createStereoPanner() : null;
    if (roarPan) roarPan.pan.value = STORM_AUDIO.panFar;
    const roarLevel = context.createGain();
    roarLevel.gain.value = 0;
    air.connect(roarFilter);
    (roarPan ? roarFilter.connect(roarPan) : roarFilter).connect(roarLevel).connect(ambient);
    const rumble = layer(air, 'lowpass', 95, 0.7);
    air.start(0, whiteEnd * 0.37);
    rain.start(0, whiteEnd + 0.61);
    const channel = /** @param {AudioParam} param @returns {Channel} */ param => ({ param, last: NaN });
    const layers = {
        sources: [air, rain],
        nodes: [patter.filter, patter.level, drizzle.filter, drizzle.level, storm.filter, storm.level,
            mist.filter, mist.level, heat.filter, heat.level, roarFilter, roarLevel, rumble.filter, rumble.level,
            ...(roarPan ? [roarPan] : [])],
        roar: channel(roarLevel.gain), roarTone: channel(roarFilter.frequency),
        roarPan: roarPan ? channel(roarPan.pan) : null, rumble: channel(rumble.level.gain), chase: createStormAudio(),
        patter: channel(patter.level.gain), patterTone: channel(patter.filter.frequency),
        drizzle: channel(drizzle.level.gain), storm: channel(storm.level.gain),
        stormTone: channel(storm.filter.frequency), mist: channel(mist.level.gain),
        heat: channel(heat.level.gain), heatTone: channel(heat.filter.frequency),
        windTone: channel(windFilter.frequency), windLevel: channel(windLevel.gain),
        fades: /** @type {Channel[]} */ ([]), mix: createWeatherMix(), mood: { brightness: 0.5, density: 0.5 }, stormed: false
    };
    layers.fades = [layers.windLevel, layers.patter, layers.drizzle, layers.storm, layers.mist, layers.heat, layers.roar,
        layers.rumble];
    return layers;
}

const WEATHER_MOODS = Object.freeze({
    // [brightness, density] at full intensity; clear is the neutral 0.5/0.5.
    breeze: [0.56, 0.5], mist: [0.4, 0.28], drizzle: [0.44, 0.74], sandstorm: [0.12, 0.34], heat: [0.62, 0.38]
});

/** @returns {WeatherMix} */
export function createWeatherMix() {
    return { breeze: 0, mist: 0, drizzle: 0, sandstorm: 0, heat: 0, gust: 0, front: 0, visibility: 1,
        brightness: 0.5, density: 0.5 };
}

const unit = /** @param {unknown} value @param {number} fallback */ (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;

/**
 * @param {WeatherMix} out
 * @param {unknown} kind
 * @param {number} weight
 */
function addWeather(out, kind, weight) {
    if (weight > 0 && typeof kind === 'string' && Object.hasOwn(WEATHER_MOODS, kind)) out[/** @type {WeatherMoodKind} */ (kind)] += weight;
}

// Pure: turns `state.weather` (may be null or partial) into per-layer weights
// crossfaded by `blend` and scaled by intensity, plus the score mood (rounded
// to 0.01 so setMood only acts on real changes). Writes into `out`, no
// allocation.
/**
 * @param {WeatherInput | null | undefined} weather
 * @param {WeatherMix} [out]
 */
export function weatherMix(weather, out = createWeatherMix()) {
    out.breeze = out.mist = out.drizzle = out.sandstorm = out.heat = out.gust = out.front = 0;
    out.visibility = 1;
    out.brightness = out.density = 0.5;
    if (!weather || typeof weather !== 'object') return out;
    const intensity = unit(weather.intensity, 1);
    const blend = weather.next && weather.next !== weather.kind ? unit(weather.blend, 0) : 0;
    addWeather(out, weather.kind, (1 - blend) * intensity);
    addWeather(out, weather.next, blend * intensity);
    out.gust = unit(weather.gust, 0);
    out.front = unit(weather.front, 0);
    out.visibility = unit(weather.visibility, 1);
    let brightness = 0.5;
    let density = 0.5;
    for (const kind in WEATHER_MOODS) {
        const moodKind = /** @type {WeatherMoodKind} */ (kind);
        const weight = out[moodKind];
        if (weight > 0) {
            brightness += weight * (WEATHER_MOODS[moodKind][0] - 0.5);
            density += weight * (WEATHER_MOODS[moodKind][1] - 0.5);
        }
    }
    out.brightness = Math.round(unit(brightness, 0.5) * 100) / 100;
    out.density = Math.round(unit(density, 0.5) * 100) / 100;
    return out;
}

// Ramp only on a real change: a steady weather adds no automation events.
/**
 * @param {Channel} channel
 * @param {number} value
 * @param {number} now
 * @param {number} rise
 * @param {number} [fall]
 */
function ramp(channel, value, now, rise, fall = rise) {
    const last = channel.last;
    if (Math.abs(value - last) <= Math.abs(value) * 0.004 + 1e-6) return;
    channel.last = value;
    channel.param.setTargetAtTime(value, now, value > last || last !== last ? rise : fall);
}

const DEFAULT_ROOT = BIOME_ROOTS['aube-des-dunes'];

// R4 level analysis (K-weighted, from the code; .opencode/notes/agents/audio.md § R4):
// at the default ambient volume (35 %) the wind at full speed sat about 33 dB
// under the score and every weather layer under 25 dB, i.e. masked. One trim
// (+12 dB) on every ambient layer brings the wind bed to about -24 dB and the
// weather to -18...-30 dB under the score (a full sandstorm with gusts, the
// loudest, about -10 dB). The ambient volume slider still scales all of it.
export const AMBIENT_TRIM = 4;

// Flow V4: wind vs speed over the Horizons 3.0 range (Libre floor 5, cap 40,
// Flow up to ~52 u/s). The R3 mapping saturated at 28 u/s; now the level and
// brightness rise linearly from 5 to 52, so 28 sits about where it was (-1.6
// dB, a little darker) and Flow speeds are audibly faster (+3 dB, 1.25 kHz).
export const WIND_SPEED = Object.freeze({ min: 5, max: 52, level: 0.006, levelSpan: 0.03, tone: 350, toneSpan: 900 });
/** @param {number} speed */
export function windIntensity(speed) {
    const value = (speed - WIND_SPEED.min) / (WIND_SPEED.max - WIND_SPEED.min);
    return value > 0 ? value < 1 ? value : 1 : 0;
}

// Flow V4: the Libre storm chase, from state.storm (Storm.js: gap u, danger
// 0..1 = 1 - gap / 120, warn 0..2, lastChance, caught). Pure, allocation-free
// with `out`; every value is monotonic in danger: the roar grows as danger²
// and its low-pass opens from toneFar (distant, muffled) to toneNear (the
// wall on top of the rider); it pans from behind-left toward the centre; the
// rumble grows as danger^1.5. Zen and Voyage have no storm (silent).
export const STORM_AUDIO = Object.freeze({ roar: 0.045, rumble: 0.05, toneFar: 180, toneNear: 2600, panFar: -0.75,
    panNear: -0.15 });
/** @returns {StormAudio} */
export function createStormAudio() {
    return { danger: 0, roar: 0, rumble: 0, tone: STORM_AUDIO.toneFar, pan: STORM_AUDIO.panFar, tension: 0 };
}
/**
 * @param {StormInput | null | undefined} storm
 * @param {string} mode
 * @param {StormAudio} [out]
 */
export function stormAudio(storm, mode, out = createStormAudio()) {
    out.danger = out.roar = out.rumble = out.tension = 0;
    out.tone = STORM_AUDIO.toneFar;
    out.pan = STORM_AUDIO.panFar;
    if (!storm || typeof storm !== 'object' || storm.enabled !== true || mode === 'zen' || mode === 'voyage') return out;
    const danger = storm.caught === true ? 1 : unit(storm.danger, 0);
    out.danger = danger;
    out.roar = STORM_AUDIO.roar * danger * danger;
    out.rumble = STORM_AUDIO.rumble * danger ** 1.5;
    out.tone = STORM_AUDIO.toneFar * (STORM_AUDIO.toneNear / STORM_AUDIO.toneFar) ** danger;
    out.pan = STORM_AUDIO.panFar + (STORM_AUDIO.panNear - STORM_AUDIO.panFar) * danger;
    out.tension = storm.lastChance === true || storm.caught === true ? 2 : (storm.warn ?? 0) >= 2 ? 1 : 0;
    return out;
}

// Throttled (about 5 Hz from the render loop, plus pause/end/visibility
// calls). Silent when not playing or paused; mute and volume act on the
// master/ambient buses as before.
/** @param {AudioState} state */
export function updateAmbient(state) {
    const audio = state.audio;
    if (!audio) return;
    const { context, windFilter, windLevel } = audio;
    const now = context.currentTime;
    const live = state.playing && !state.paused;
    const intensity = live ? windIntensity(state.speed) : 0;
    const windTone = WIND_SPEED.tone + intensity * WIND_SPEED.toneSpan;
    const windBase = WIND_SPEED.level + intensity * WIND_SPEED.levelSpan;
    const layers = audio.weather;
    if (!layers) {
        windFilter.frequency.setTargetAtTime(windTone, now, 0.3);
        windLevel.gain.setTargetAtTime(live ? windBase * AMBIENT_TRIM : 0, now, 0.3);
        return;
    }
    const mix = weatherMix(state.weather ?? null, layers.mix);
    if (!live) {
        // Pause, end, menu: every layer fades like the wind always has, and a
        // wing loop still open fades quietly (no fold cue on a menu).
        state.sfx?.hush?.();
        ramp(layers.windTone, 350, now, 0.3);
        for (let index = 0; index < layers.fades.length; index++) ramp(layers.fades[index], 0, now, 0.3);
        if (!state.playing) layers.stormed = false;
    } else {
        const { breeze, mist, drizzle, sandstorm, heat, gust, front } = mix;
        // Slow incommensurate wanders so no layer ever sounds like a loop.
        const drift = Math.sin(now * 0.37) * 0.6 + Math.sin(now * 0.113 + 1.7) * 0.4;
        const flutter = Math.sin(now * 1.9) * 0.5 + Math.sin(now * 0.71 + 0.4) * 0.5;
        // Wind: speed as before; breeze and storm lift it, mist hushes it,
        // gusts swell and brighten it (400 -> ~1400 Hz sweep).
        ramp(layers.windTone, Math.min(2200, windTone + breeze * 140 + sandstorm * 260 + gust * 900 - mist * 90),
            now, 0.15, 0.4);
        // (The sandstorm's share is 4 dB lower than R3: it was the one weather
        // more than 6 dB above the others at equal intensity, and 3 dB was not
        // enough margin: it still sat at +5.98 dB against the 6 dB tolerance.)
        ramp(layers.windLevel, (windBase * (1 - mist * 0.45) + breeze * 0.006 + sandstorm * 0.0107
            + gust * (0.012 + sandstorm * 0.01)) * AMBIENT_TRIM, now, 0.15, 0.45);
        ramp(layers.patter, drizzle * 0.013 * (0.85 + flutter * 0.15) * AMBIENT_TRIM, now, 0.6);
        if (drizzle > 0) ramp(layers.patterTone, 1100 * (1 + drift * 0.12), now, 0.8);
        ramp(layers.drizzle, drizzle * 0.0018 * AMBIENT_TRIM, now, 0.6);
        // Storm: sand hiss, plus a distant muffled roar while a front approaches.
        ramp(layers.storm, (sandstorm * (0.0107 + gust * 0.008) + front * (1 - sandstorm) * 0.007) * AMBIENT_TRIM, now, 0.6);
        if (sandstorm > 0 || front > 0) ramp(layers.stormTone, (sandstorm > front ? 950 : 520) * (1 + drift * 0.18), now, 0.8);
        ramp(layers.mist, mist * 0.004 * AMBIENT_TRIM, now, 0.8);
        const biome = state.scoreMusic?.getBiome?.() ?? state.level?.id;
        const root = biome !== undefined && Object.hasOwn(BIOME_ROOTS, biome) ? BIOME_ROOTS[biome] : DEFAULT_ROOT;
        ramp(layers.heatTone, 440 * 2 ** ((root + 24 - 69) / 12), now, heat > 0 ? 0.5 : 0.01);
        ramp(layers.heat, heat * 0.02 * (0.75 + flutter * 0.25) * AMBIENT_TRIM, now, 0.5);
        // Flow V4: the storm chase (Libre). Slow wanders keep the roar alive.
        const chase = stormAudio(state.storm, state.mode, layers.chase);
        ramp(layers.roar, chase.roar * (0.9 + flutter * 0.1) * AMBIENT_TRIM, now, 0.35, 0.8);
        ramp(layers.rumble, chase.rumble * (0.9 + drift * 0.1) * AMBIENT_TRIM, now, 0.4, 0.9);
        if (chase.danger > 0) {
            ramp(layers.roarTone, chase.tone * (1 + drift * 0.06), now, 0.4, 0.8);
            if (layers.roarPan) ramp(layers.roarPan, chase.pan, now, 0.5);
        }
        // "The sky opens": one horn accent when a sandstorm clears.
        if (sandstorm > 0.35) layers.stormed = true;
        else if (layers.stormed && sandstorm < 0.1 && mix.visibility >= 0.9) {
            layers.stormed = false;
            musicAccent(state);
        }
    }
    if (state.scoreMusic) {
        const mood = layers.mood;
        mood.brightness = state.playing ? mix.brightness : 0.5;
        mood.density = state.playing ? mix.density : 0.5;
        state.scoreMusic.setMood?.(mood);
    }
}

// Event SFX go through the Sfx module on the existing SFX bus; music reactions
// through the score. Both respect the global toggle and their channel volume.
// R4: three rare, big moments dip the score briefly (Music.duck: -2...-3 dB,
// about 0.1 s in, hold, 0.25 s back) so the cue reads clearly. Only when the
// cue really played (rate limits, voice cap) and the score is running and
// unmuted; frequent cues (pickups, landings, joints) never duck.
export const MUSIC_DUCKS = Object.freeze({ __proto__: null,
    wipeout: Object.freeze([-3, 0.45]), // tumble: the thud and sand slide over the score's sigh
    act: Object.freeze([-2, 0.8]), // chapter / act arrival ("Nouvel horizon"): the swell blooms
    rareEvent: Object.freeze([-3, 1.2]), // a leviathan, cranes, a mirage...: soft, long gestures
    stormCaught: Object.freeze([-4, 1.5]) // Flow V4: the storm engulfs the rider (the run ends)
});
/** The null-prototype table above, read as a plain lookup. */
const DUCK_LOOKUP = /** @type {Readonly<Record<string, readonly number[] | undefined>>} */ (/** @type {unknown} */ (MUSIC_DUCKS));

/**
 * @param {AudioState} state
 * @param {string} name
 * @param {Parameters<NonNullable<AudioState['sfx']>['play']>[1]} [params]
 */
export function playSfx(state, name, params) {
    if (!state.sound || !(state.volumes.sfx > 0) || !state.sfx) return;
    if (state.sfx.play(name, params) !== true) return;
    const duck = DUCK_LOOKUP[name];
    if (duck && state.volumes.music > 0) state.scoreMusic?.duck?.(duck[0], duck[1]);
}

/**
 * @param {AudioState} state
 * @param {string} kind
 */
export function musicSting(state, kind) {
    if (state.sound && state.volumes.music > 0) state.scoreMusic?.sting(kind);
}

/** @param {AudioState} state */
export function musicAccent(state) {
    if (state.sound && state.volumes.music > 0) state.scoreMusic?.accent();
}

/**
 * @param {AudioState} state
 * @param {string} id
 */
export function setAudioBiome(state, id) {
    state.scoreMusic?.setBiome(id);
    state.sfx?.setBiome(id);
}

// Voyage arrival: a soft tonic coda that rings through the following
// scoreMusic.stop(). Call it just before ending the run with 'arrival'.
/** @param {AudioState} state */
export function musicResolve(state) {
    return state.sound && state.volumes.music > 0 ? state.scoreMusic?.resolve() ?? false : false;
}

// Voyage (R2b): the score follows the dominant level of the sequence. Per
// sequence and score, the last followed id is kept, so a frame allocates
// nothing and transitionTo only runs when the dominant level changes. Sfx
// changes key on the musical switch downbeat. Libre/Zen (no sequence): no-op.
/** @type {WeakMap<object, { id: string | null, score: unknown, options: { bars: number, onSwitch: (next: string) => void } }>} */
const followed = new WeakMap();

/** @param {AudioState} state */
function followSequence(state) {
    const sequence = state.sequence;
    if (!sequence || !state.scoreMusic) return;
    const id = sequence.levelAt(state.x)?.id;
    if (!id) return;
    let memo = followed.get(sequence);
    if (memo === undefined) {
        memo = { id: null, score: null, options: { bars: 2, onSwitch: /** @param {string} next */ next => state.sfx?.setBiome(next) } };
        followed.set(sequence, memo);
    }
    if (id === memo.id && memo.score === state.scoreMusic) return;
    memo.id = id;
    memo.score = state.scoreMusic;
    state.scoreMusic.transitionTo(id, memo.options);
}

// Per rendered frame while playing and not paused.
/** @param {AudioState} state */
export function updateMusic(state) {
    if (state.audio && !state.audio.events && state.events) attachAudioEvents(state);
    followSequence(state);
    const score = state.scoreMusic;
    // Flow V4: the Flow layer and the storm pressure, set before the scheduler
    // runs so this frame's steps already hear them.
    const zen = state.mode === 'zen';
    const flowing = !zen && state.flow?.active === true;
    if (score) {
        score.setFlow?.(flowing ? Math.max(1, (state.flow?.level ?? 0) | 0) : 0, state.mode === 'voyage');
        const chase = stormAudio(zen ? null : state.storm, state.mode, frameChase);
        // Quantized so a creeping gap does not re-glide the tone every frame.
        score.setStorm?.(Math.round(chase.danger * 50) / 50, chase.tension);
    }
    score?.update(state.speed, !state.grounded, !state.sound || state.volumes.music === 0);
    // Wipeout recovery calms the score; a live chain at x2+ (or Flow) brings the combo layer.
    let chain = state.wipeout > 0 || !comboActive(state.combo) ? 0 : comboMultiplier(state.combo);
    if (flowing && state.wipeout === 0 && chain < 2) chain = 2;
    state.musicIntensity = intensityLevel(state.wipeout > 0 ? 0 : state.speed, chain, state.musicIntensity);
    score?.setIntensity(state.musicIntensity);
    updateRideSfx(state);
}

// --- Flow V4: ride SFX read from the state each frame ---------------------
const frameChase = createStormAudio();
const TURN = Math.PI * 2;
// A turn's whirr fires this far (rad) before the turn completes, so its
// swell peaks as the board comes round (landings count a turn at -0.5 rad).
export const SPIN_LEAD = 0.3;

/**
 * @param {AudioGraph} audio
 * @returns {RideState}
 */
function rideState(audio) {
    return audio.ride ??= { carving: false, carve: { speed: 0, pump: 0 }, turns: 0, spin: { turn: 0, back: false } };
}

// Board carve while riding sand (not on a rail, not in a recovery); hushed the
// moment the board leaves it. One whirr per completed air turn, rising.
/** @param {AudioState} state */
function updateRideSfx(state) {
    const audio = state.audio;
    const sfx = state.sfx;
    if (!audio || !sfx?.play) return;
    const ride = rideState(audio);
    const audible = state.sound && state.volumes.sfx > 0 && state.playing && !state.paused;
    if (audible && state.grounded && !state.rail && !(state.wipeout > 0)) {
        ride.carve.speed = state.speed;
        ride.carve.pump = state.pumping ? 1 : 0;
        ride.carving = sfx.play('carve', ride.carve) || ride.carving;
    } else if (ride.carving) {
        ride.carving = false;
        sfx.hush?.('carve');
    }
    if (state.grounded || state.rail || state.wing) {
        ride.turns = 0;
        return;
    }
    const turns = Math.floor(((state.airRotation ?? 0) + SPIN_LEAD) / TURN);
    if (turns > ride.turns) {
        ride.turns = turns;
        if (!audible) return;
        ride.spin.turn = turns;
        ride.spin.back = state.spinDir > 0;
        playSfx(state, 'spin', ride.spin);
    }
}

// --- Flow V4: event-bus cues (state.events, meta/Events.js) ---------------
// Subscribed once per audio graph (initAudio, or lazily on the first frame if
// the bus appears later), removed by disposeAudio. Flow is off in Zen and the
// storm only exists in Libre, so these never fire there.
/** @param {AudioState} state */
export function attachAudioEvents(state) {
    const audio = state.audio;
    const bus = state.events;
    if (!audio || audio.events || typeof bus?.on !== 'function') return false;
    /** @type {Array<() => void>} */
    const off = [];
    const on = /** @param {string} type @param {(event: BusEvent) => void} listener */ (type, listener) => off.push(bus.on(type, payload => listener(/** @type {BusEvent} */ (payload))));
    on('flow:start', /** @param {BusEvent} event */ event => {
        if (state.mode === 'zen') return;
        playSfx(state, 'flowStart', { level: event?.level });
        musicSting(state, 'flow');
    });
    on('flow:end', /** @param {BusEvent} event */ event => { if (event?.reason === 'timeout') playSfx(state, 'flowEnd'); });
    on('storm:warn', /** @param {BusEvent} event */ event => {
        const level = event?.lastChance ? 3 : event?.level;
        if ((level ?? 0) >= 1) playSfx(state, 'stormWarn', { level });
    });
    on('storm:caught', () => playSfx(state, 'stormCaught'));
    on('gap:clear', /** @param {BusEvent} event */ event => playSfx(state, 'gapClear', { close: event?.close === true, width: event?.width }));
    on('obstacle:clear', /** @param {BusEvent} event */ event => { if (event?.close === true) playSfx(state, 'closeCall'); });
    audio.events = { bus, off };
    return true;
}

/** @param {AudioGraph | null} audio */
function detachAudioEvents(audio) {
    if (!audio?.events) return;
    for (const off of audio.events.off) {
        try { off(); } catch { /* Bus already cleared. */ }
    }
    audio.events = null;
}

/**
 * @param {AudioState} state
 * @param {boolean} enabled
 */
export function setSound(state, enabled) {
    state.sound = enabled;
    if (state.audio) state.audio.master.gain.setTargetAtTime(masterGain(state, !!state.audio.limiter),
        state.audio.context.currentTime, 0.03);
}

/**
 * @param {AudioState} state
 * @param {string} channel
 * @param {number} value
 */
export function setVolume(state, channel, value) {
    if (!Object.hasOwn(state.volumes, channel) || !Number.isFinite(value)) return;
    const key = /** @type {VolumeChannel} */ (channel);
    state.volumes[key] = Math.max(0, Math.min(1, value));
    if (!state.audio) return;
    const { context, master, music, sfx, ambient } = state.audio;
    const node = { master, music, sfx, ambient }[key];
    const gain = key === 'master' ? masterGain(state, !!state.audio.limiter) : state.volumes[key];
    node.gain.setTargetAtTime(gain, context.currentTime, 0.035);
}

/** @param {AudioState} state */
export async function disposeAudio(state) {
    state.scoreMusic?.dispose();
    state.scoreMusic = null;
    state.sfx?.dispose();
    state.sfx = null;
    detachAudioEvents(state.audio);
    if (state.audio) {
        const { context, wind, windFilter, windLevel, ambient, sfx, music, master, limiter, weather } = state.audio;
        try { wind.stop(); } catch { /* Already stopped. */ }
        wind.disconnect();
        if (weather) {
            for (const source of weather.sources) {
                try { source.stop(); } catch { /* Already stopped. */ }
                source.disconnect();
            }
            for (const node of weather.nodes) node.disconnect();
        }
        windFilter.disconnect();
        windLevel.disconnect();
        ambient.disconnect();
        sfx.disconnect();
        music.disconnect();
        master.disconnect();
        limiter?.disconnect();
        await context.close().catch(() => {});
    }
    state.audio = null;
}
