// Ambiance : le buffer de bruit partagé, les couches météo sur le bus ambiant, le
// vent (piloté par la vitesse) et les lits météo / tempête / chaleur à chaque image.
import { required } from '../../../shared/required.ts';
import { BIOME_ROOTS } from '../../Sfx.ts';
import { musicAccent } from './cues.ts';
import { createStormAudio, STORM_AUDIO, stormAudio } from './storm.ts';
import { createWeatherMix, weatherMix } from './weather.ts';
import type { AudioState, Channel, WeatherLayers, WeatherMix } from './types.ts';

// One shared ambience buffer, built once inside the Start gesture (R3):
// [0, 2 s) white noise (the wind loop, as before, and the weather air bed),
// [2, 4 s) rain patter: sparse droplets (a noise tick plus a damped high
// "plip"), looped on its own region. No other ambience buffer exists.
const WHITE_SECONDS = 2;
const PATTER_SECONDS = 2;

export function createAmbientBuffer(context: AudioContext) {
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
        const step = (2 * Math.PI * (1400 + Math.random() * 2800)) / rate;
        let envelope = amplitude;
        for (let index = position, phase = 0; index < end && envelope > 0.002; index++, phase += step) {
            data[index] =
                required(data[index], 'ambient buffer sample') +
                envelope * ((Math.random() * 2 - 1) * 0.55 + Math.sin(phase) * 0.45);
            envelope *= decay;
        }
        position += 1 + Math.floor((-Math.log(1 - Math.random() * 0.999) * rate) / 70);
    }
    return { buffer, whiteEnd: white / rate };
}

export function loopSource(context: AudioContext, buffer: AudioBuffer, from: number, to: number, rate: number) {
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
export function createWeatherLayers(
    context: AudioContext,
    ambient: GainNode,
    buffer: AudioBuffer,
    whiteEnd: number,
    windFilter: BiquadFilterNode,
    windLevel: GainNode
): WeatherLayers {
    const air = loopSource(context, buffer, 0, whiteEnd, 0.87);
    const rain = loopSource(context, buffer, whiteEnd, whiteEnd + PATTER_SECONDS, 1);
    const layer = (source: AudioBufferSourceNode, type: BiquadFilterType, frequency: number, q: number) => {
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
    const channel = (param: AudioParam): Channel => ({ param, last: NaN });
    const layers = {
        sources: [air, rain],
        nodes: [
            patter.filter,
            patter.level,
            drizzle.filter,
            drizzle.level,
            storm.filter,
            storm.level,
            mist.filter,
            mist.level,
            heat.filter,
            heat.level,
            roarFilter,
            roarLevel,
            rumble.filter,
            rumble.level,
            ...(roarPan ? [roarPan] : []),
        ],
        roar: channel(roarLevel.gain),
        roarTone: channel(roarFilter.frequency),
        roarPan: roarPan ? channel(roarPan.pan) : null,
        rumble: channel(rumble.level.gain),
        chase: createStormAudio(),
        patter: channel(patter.level.gain),
        patterTone: channel(patter.filter.frequency),
        drizzle: channel(drizzle.level.gain),
        storm: channel(storm.level.gain),
        stormTone: channel(storm.filter.frequency),
        mist: channel(mist.level.gain),
        heat: channel(heat.level.gain),
        heatTone: channel(heat.filter.frequency),
        windTone: channel(windFilter.frequency),
        windLevel: channel(windLevel.gain),
        fades: [] as Channel[],
        mix: createWeatherMix(),
        mood: { brightness: 0.5, density: 0.5 },
        stormed: false,
    };
    layers.fades = [
        layers.windLevel,
        layers.patter,
        layers.drizzle,
        layers.storm,
        layers.mist,
        layers.heat,
        layers.roar,
        layers.rumble,
    ];
    return layers;
}

// Ramp only on a real change: a steady weather adds no automation events.
function ramp(channel: Channel, value: number, now: number, rise: number, fall: number = rise) {
    const last = channel.last;
    if (Math.abs(value - last) <= Math.abs(value) * 0.004 + 1e-6) return;
    channel.last = value;
    channel.param.setTargetAtTime(value, now, value > last || last !== last ? rise : fall);
}

const DEFAULT_ROOT = required(BIOME_ROOTS['aube-des-dunes'], "BIOME_ROOTS['aube-des-dunes']");

// R4 level analysis (K-weighted, from the code; .opencode/notes/agents/audio.md § R4):
// at the default ambient volume (35 %) the wind at full speed sat about 33 dB
// under the score and every weather layer under 25 dB, i.e. masked. One trim
// (+12 dB) on every ambient layer brings the wind bed to about -24 dB and the
// weather to -18...-30 dB under the score (a full sandstorm with gusts, the
// loudest, about -10 dB). The ambient volume slider still scales all of it.
const AMBIENT_TRIM = 4;

// Flow V4: wind vs speed over the Horizons 3.0 range (Libre floor 5, cap 40,
// Flow up to ~52 u/s). The R3 mapping saturated at 28 u/s; now the level and
// brightness rise linearly from 5 to 52, so 28 sits about where it was (-1.6
// dB, a little darker) and Flow speeds are audibly faster (+3 dB, 1.25 kHz).
export const WIND_SPEED = Object.freeze({ min: 5, max: 52, level: 0.006, levelSpan: 0.03, tone: 350, toneSpan: 900 });
export function windIntensity(speed: number) {
    const value = (speed - WIND_SPEED.min) / (WIND_SPEED.max - WIND_SPEED.min);
    return value > 0 ? (value < 1 ? value : 1) : 0;
}

// Throttled (about 5 Hz from the render loop, plus pause/end/visibility
// calls). Silent when not playing or paused; mute and volume act on the
// master/ambient buses as before.
export function updateAmbient(state: AudioState) {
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
    if (live) weatherBeds(state, layers, mix, windTone, windBase, now);
    else fadeBeds(state, layers, now);
    if (state.scoreMusic) {
        const mood = layers.mood;
        mood.brightness = state.playing ? mix.brightness : 0.5;
        mood.density = state.playing ? mix.density : 0.5;
        state.scoreMusic.setMood?.(mood);
    }
}

// Pause, end, menu: every layer fades like the wind always has, and a
// wing loop still open fades quietly (no fold cue on a menu).
function fadeBeds(state: AudioState, layers: WeatherLayers, now: number) {
    state.sfx?.hush?.();
    ramp(layers.windTone, 350, now, 0.3);
    for (const fade of layers.fades) ramp(fade, 0, now, 0.3);
    if (!state.playing) layers.stormed = false;
}

function weatherBeds(
    state: AudioState,
    layers: WeatherLayers,
    mix: WeatherMix,
    windTone: number,
    windBase: number,
    now: number
) {
    // Slow incommensurate wanders so no layer ever sounds like a loop.
    const drift = Math.sin(now * 0.37) * 0.6 + Math.sin(now * 0.113 + 1.7) * 0.4;
    const flutter = Math.sin(now * 1.9) * 0.5 + Math.sin(now * 0.71 + 0.4) * 0.5;
    windBed(layers, mix, windTone, windBase, now);
    rainBed(layers, mix.drizzle, flutter, drift, now);
    sandBed(layers, mix, drift, now);
    airBed(state, layers, mix, flutter, now);
    chaseBed(state, layers, flutter, drift, now);
    skyOpens(state, layers, mix);
}

// Wind: speed as before; breeze and storm lift it, mist hushes it,
// gusts swell and brighten it (400 -> ~1400 Hz sweep).
function windBed(layers: WeatherLayers, mix: WeatherMix, windTone: number, windBase: number, now: number) {
    const { breeze, mist, sandstorm, gust } = mix;
    ramp(
        layers.windTone,
        Math.min(2200, windTone + breeze * 140 + sandstorm * 260 + gust * 900 - mist * 90),
        now,
        0.15,
        0.4
    );
    // (The sandstorm's share is 4 dB lower than R3: it was the one weather
    // more than 6 dB above the others at equal intensity, and 3 dB was not
    // enough margin: it still sat at +5.98 dB against the 6 dB tolerance.)
    ramp(
        layers.windLevel,
        (windBase * (1 - mist * 0.45) + breeze * 0.006 + sandstorm * 0.0107 + gust * (0.012 + sandstorm * 0.01)) *
            AMBIENT_TRIM,
        now,
        0.15,
        0.45
    );
}

function rainBed(layers: WeatherLayers, drizzle: number, flutter: number, drift: number, now: number) {
    ramp(layers.patter, drizzle * 0.013 * (0.85 + flutter * 0.15) * AMBIENT_TRIM, now, 0.6);
    if (drizzle > 0) ramp(layers.patterTone, 1100 * (1 + drift * 0.12), now, 0.8);
    ramp(layers.drizzle, drizzle * 0.0018 * AMBIENT_TRIM, now, 0.6);
}

// Storm: sand hiss, plus a distant muffled roar while a front approaches.
function sandBed(layers: WeatherLayers, mix: WeatherMix, drift: number, now: number) {
    const { sandstorm, gust, front } = mix;
    ramp(
        layers.storm,
        (sandstorm * (0.0107 + gust * 0.008) + front * (1 - sandstorm) * 0.007) * AMBIENT_TRIM,
        now,
        0.6
    );
    if (sandstorm > 0 || front > 0)
        ramp(layers.stormTone, (sandstorm > front ? 950 : 520) * (1 + drift * 0.18), now, 0.8);
}

// Murmure de brume, puis scintillement de chaleur sur la racine de la musique (bande étroite dans la tonalité).
function airBed(state: AudioState, layers: WeatherLayers, mix: WeatherMix, flutter: number, now: number) {
    const { mist, heat } = mix;
    ramp(layers.mist, mist * 0.004 * AMBIENT_TRIM, now, 0.8);
    const biome = state.scoreMusic?.getBiome?.() ?? state.level?.id;
    const known = biome !== undefined && Object.hasOwn(BIOME_ROOTS, biome) ? BIOME_ROOTS[biome] : undefined;
    const root = known ?? DEFAULT_ROOT;
    ramp(layers.heatTone, 440 * 2 ** ((root + 24 - 69) / 12), now, heat > 0 ? 0.5 : 0.01);
    ramp(layers.heat, heat * 0.02 * (0.75 + flutter * 0.25) * AMBIENT_TRIM, now, 0.5);
}

// Flow V4: the storm chase (Libre). Slow wanders keep the roar alive.
function chaseBed(state: AudioState, layers: WeatherLayers, flutter: number, drift: number, now: number) {
    const chase = stormAudio(state.storm, state.mode, layers.chase);
    ramp(layers.roar, chase.roar * (0.9 + flutter * 0.1) * AMBIENT_TRIM, now, 0.35, 0.8);
    ramp(layers.rumble, chase.rumble * (0.9 + drift * 0.1) * AMBIENT_TRIM, now, 0.4, 0.9);
    if (chase.danger > 0) {
        ramp(layers.roarTone, chase.tone * (1 + drift * 0.06), now, 0.4, 0.8);
        if (layers.roarPan) ramp(layers.roarPan, chase.pan, now, 0.5);
    }
}

// "The sky opens": one horn accent when a sandstorm clears.
function skyOpens(state: AudioState, layers: WeatherLayers, mix: WeatherMix) {
    if (mix.sandstorm > 0.35) layers.stormed = true;
    else if (layers.stormed && mix.sandstorm < 0.1 && mix.visibility >= 0.9) {
        layers.stormed = false;
        musicAccent(state);
    }
}
