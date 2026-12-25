// The ambience: the wind, which follows the speed, the weather, and the storm of a Libre run. Three loops of one buffer
// of noise are heard through a few filters, the beds.
import { clamp01, hz } from '../../../shared/math.ts';
import { required } from '../../../shared/required.ts';
import { rootOf } from '../../sfx.ts';
import type { JourneyState } from '../state.ts';
import { STORM_BED, stormBed } from './storm.ts';
import { weatherMix } from './weather.ts';

/** A parameter, with the value that it is going to. */
interface Fader {
    readonly param: AudioParam;
    target: number;
}
interface Bed {
    readonly tone: Fader;
    readonly level: Fader;
}
export type Ambience = ReturnType<typeof createAmbience>;
type Mix = ReturnType<typeof weatherMix>;

// The buffer: white noise for the wind and the air, then rain.
const WHITE_SECONDS = 2;
const RAIN_SECONDS = 2;
const DROPS_PER_SECOND = 70;

function createNoise(context: AudioContext) {
    const rate = context.sampleRate;
    const white = Math.floor(rate * WHITE_SECONDS);
    const end = white + Math.floor(rate * RAIN_SECONDS);
    const buffer = context.createBuffer(1, end, rate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < end; index++) data[index] = (Math.random() * 2 - 1) * (index < white ? 1 : 0.025);
    // Each drop rings for a few milliseconds, at its own pitch.
    let position = white + Math.floor(Math.random() * rate * 0.01);
    while (position < end) {
        let level = 0.12 + 0.88 * Math.random() ** 2;
        const decay = Math.exp(-1 / (rate * (0.0012 + Math.random() * 0.004)));
        const pitch = (2 * Math.PI * (1400 + Math.random() * 2800)) / rate;
        for (let index = position; index < end && level > 0.002; index++, level *= decay)
            data[index] =
                required(data[index], 'noise') +
                level * ((Math.random() * 2 - 1) * 0.55 + Math.sin((index - position) * pitch) * 0.45);
        position += 1 + Math.floor((-Math.log(1 - Math.random() * 0.999) * rate) / DROPS_PER_SECOND);
    }
    return { buffer, whiteEnd: white / rate };
}

export function createAmbience(context: AudioContext, output: AudioNode) {
    const { buffer, whiteEnd } = createNoise(context);

    function loop(from: number, to: number, rate: number, offset: number) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = from;
        source.loopEnd = to;
        source.playbackRate.value = rate;
        source.start(0, offset);
        return source;
    }

    function bed(source: AudioNode, type: BiquadFilterType, tone: number, q: number, to = output): Bed {
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = tone;
        filter.Q.value = q;
        const gain = context.createGain();
        gain.gain.value = 0;
        source.connect(filter).connect(gain).connect(to);
        return {
            tone: { param: filter.frequency, target: tone },
            level: { param: gain.gain, target: 0 },
        };
    }

    const wind = loop(0, whiteEnd, 1, 0);
    // Slower than the wind: the two loops never line up.
    const air = loop(0, whiteEnd, 0.87, whiteEnd * 0.37);
    const rain = loop(whiteEnd, whiteEnd + RAIN_SECONDS, 1, whiteEnd + 0.61);
    const { pan, tone } = STORM_BED;
    const front = context.createStereoPanner();
    front.pan.value = pan.far;
    front.connect(output);
    return {
        beds: {
            wind: bed(wind, 'lowpass', 480, 1),
            patter: bed(rain, 'highpass', 1100, 0.6),
            drizzle: bed(air, 'highpass', 5200, 0.5),
            sand: bed(air, 'bandpass', 950, 0.6),
            mist: bed(air, 'bandpass', 1500, 0.5),
            heat: bed(air, 'bandpass', 1175, 16),
            roar: bed(air, 'lowpass', tone.far, 0.8, front),
            rumble: bed(air, 'lowpass', 95, 0.7),
        },
        roarPan: { param: front.pan, target: pan.far },
        /** A sandstorm has been heard, and not yet its end. */
        stormed: false,
    };
}

/** Four times what the beds are written for (12 dB), to be heard under a score that plays louder than the ambience. */
const TRIM = 4;

/** Up to the fastest of Flow, above the cap of a run: Flow is heard in the wind. */
const WIND_SPEED = { min: 5, max: 52 };
export const windIntensity = (speed: number) => clamp01((speed - WIND_SPEED.min) / (WIND_SPEED.max - WIND_SPEED.min));

/** Five times a second during a run, and when it pauses or ends. The volumes and the mute are on the buses. */
export function updateAmbient(state: JourneyState) {
    const { audio, playing, paused, scoreMusic } = state;
    if (!audio) return;
    const { ambience, context } = audio;
    const mix = weatherMix(playing ? state.weather : null);
    if (playing && !paused) {
        playWeather(state, ambience, mix, context.currentTime);
        skyOpens(state, ambience, mix);
    } else {
        for (const { level } of Object.values(ambience.beds)) fade(level, context.currentTime, 0, 0.3);
        state.sfx?.hush();
        if (!playing) ambience.stormed = false;
    }
    scoreMusic?.setMood(mix.brightness, mix.density);
}

/** A steady value adds nothing to the timeline of its parameter. */
function fade(fader: Fader, now: number, value: number, rise: number, fall = rise) {
    const { param, target } = fader;
    if (Math.abs(value - target) <= Math.abs(value) * 0.004 + 1e-6) return;
    fader.target = value;
    param.setTargetAtTime(value, now, value > target ? rise : fall);
}

function playWeather(state: JourneyState, { beds, roarPan }: Ambience, mix: Mix, now: number) {
    const { breeze, mist, drizzle, sandstorm, heat, gust, front } = mix;
    const speed = windIntensity(state.speed);
    // Two slow waves that never meet: no bed ever sounds like a loop.
    const drift = Math.sin(now * 0.37) * 0.6 + Math.sin(now * 0.113 + 1.7) * 0.4;
    const flutter = Math.sin(now * 1.9) * 0.5 + Math.sin(now * 0.71 + 0.4) * 0.5;

    // The breeze and the sandstorm lift the wind, the mist hushes it, a gust swells and brightens it.
    const windTone = 350 + speed * 900 + breeze * 140 + sandstorm * 260 + gust * 900 - mist * 90;
    const wind = (0.006 + speed * 0.03) * (1 - mist * 0.45) + breeze * 0.006 + sandstorm * 0.0107;
    fade(beds.wind.tone, now, Math.min(2200, windTone), 0.15, 0.4);
    fade(beds.wind.level, now, (wind + gust * (0.012 + sandstorm * 0.01)) * TRIM, 0.15, 0.45);

    if (drizzle > 0) fade(beds.patter.tone, now, 1100 * (1 + drift * 0.12), 0.8);
    fade(beds.patter.level, now, drizzle * 0.013 * (0.85 + flutter * 0.15) * TRIM, 0.6);
    fade(beds.drizzle.level, now, drizzle * 0.0018 * TRIM, 0.6);

    // The hiss of the sand, or its distant and muffled roar as long as the front has not come.
    const sand = sandstorm * (0.0107 + gust * 0.008) + front * (1 - sandstorm) * 0.007;
    if (sand > 0) fade(beds.sand.tone, now, (sandstorm > front ? 950 : 520) * (1 + drift * 0.18), 0.8);
    fade(beds.sand.level, now, sand * TRIM, 0.6);

    fade(beds.mist.level, now, mist * 0.004 * TRIM, 0.8);

    // A narrow band, two octaves above the root of the music: the heat shimmers in tune.
    fade(beds.heat.tone, now, hz(rootOf(state.scoreMusic?.getBiome()) + 24), heat > 0 ? 0.5 : 0.01);
    fade(beds.heat.level, now, heat * 0.02 * (0.75 + flutter * 0.25) * TRIM, 0.5);

    const storm = stormBed(state.storm.danger);
    if (storm.roar > 0) {
        fade(roarPan, now, storm.pan, 0.5);
        fade(beds.roar.tone, now, storm.tone * (1 + drift * 0.06), 0.4, 0.8);
    }
    fade(beds.roar.level, now, storm.roar * (0.9 + flutter * 0.1) * TRIM, 0.35, 0.8);
    fade(beds.rumble.level, now, storm.rumble * (0.9 + drift * 0.1) * TRIM, 0.4, 0.9);
}

/** Three horns when a sandstorm clears. */
function skyOpens({ scoreMusic }: JourneyState, ambience: Ambience, { sandstorm, visibility }: Mix) {
    if (sandstorm > 0.35) ambience.stormed = true;
    else if (ambience.stormed && sandstorm < 0.1 && visibility >= 0.9) {
        ambience.stormed = false;
        scoreMusic?.accent();
    }
}
