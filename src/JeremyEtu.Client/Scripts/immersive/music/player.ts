// Plays the song of a course in time with the run: what is heard is what the screen shows. A worker renders the bars, and
// each one is laid at the end of the one before, a little ahead of its turn.
import { reportIgnoredError } from '../report.ts';
import { SAMPLE_RATE } from '../sound/engine.ts';
import type { Bus } from '../sound/engine.ts';
import type { Song } from './song.ts';
import type { Stereo } from './synth/oscillators.ts';

/** Seconds between the song and the run before the song catches up: a smaller gap is not heard. */
const TOLERANCE = 0.05;
/** Seconds laid in advance: a slow image leaves no hole, and the last chord rings behind the finish line. */
const AHEAD = 4;
/** Seconds in which the song fades when it stops, so that it does not click, and when a run crashes. */
const STOP = 0.03;
const CRASH = 0.7;
/** Speed at which the song ends after a crash, like a tape that nobody turns any more. */
const SLOWEST = 0.35;

interface Bar {
    sound: AudioBuffer;
    /** Seconds since the first beat. */
    start: number;
}

/** Where the run is on this image. */
interface Moment {
    /** Since the first beat. */
    seconds: number;
    /** Time of the image, on the clock of the page. */
    shownAt: number;
    /** From 0 to 1. */
    volume: number;
}

/** The song from the moment that it started, or caught up. */
interface Take {
    /** Time of the context for the first beat. */
    origin: number;
    volume: number;
    gain: GainNode;
    sources: Map<Bar, AudioBufferSourceNode>;
}

/** Time of the context for what is heard at this moment of the page, in milliseconds. */
function heardAt(context: AudioContext, moment: number) {
    const { contextTime = 0, performanceTime = 0 } = context.getOutputTimestamp();
    // Nothing has come out yet.
    if (performanceTime === 0) return context.currentTime - context.baseLatency;
    return contextTime + (moment - performanceTime) / 1000;
}

/** Bars only meet without a gap when they start on a whole sample. */
const onSample = (seconds: number) => Math.round(seconds * SAMPLE_RATE) / SAMPLE_RATE;

export class SongPlayer {
    readonly #worker = new Worker(new URL('./song-worker.ts', import.meta.url), { type: 'module' });
    readonly #bars: Bar[] = [];
    #take: Take | null = null;

    constructor(song: Song) {
        this.#worker.addEventListener('message', ({ data }: MessageEvent<Stereo>) => this.#keep(data));
        this.#worker.addEventListener('error', (event) => reportIgnoredError('song.render', event));
        this.#worker.postMessage(song);
    }

    #keep({ left, right }: Stereo) {
        const sound = new AudioBuffer({ length: left.length, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
        sound.copyToChannel(left, 0);
        sound.copyToChannel(right, 1);
        const last = this.#bars.at(-1);
        this.#bars.push({ sound, start: last ? last.start + last.sound.duration : 0 });
    }

    /** The song goes to where the run is. */
    follow(bus: Bus, { seconds, shownAt, volume }: Moment) {
        const { context } = bus;
        const origin = heardAt(context, shownAt) - seconds;
        if (!this.#take || Math.abs(origin - this.#take.origin) > TOLERANCE) {
            this.stop();
            const gain = new GainNode(context, { gain: volume });
            gain.connect(bus.output);
            this.#take = { origin: onSample(origin), volume, gain, sources: new Map() };
        }
        for (const bar of this.#bars) this.#lay(bar, this.#take);
    }

    #lay(bar: Bar, { origin, gain, sources }: Take) {
        const { context } = gain;
        const start = origin + bar.start;
        // In a moment: the browser is already rendering what comes right now.
        const soon = onSample(context.currentTime + 0.01);
        if (sources.has(bar) || start > soon + AHEAD || start + bar.sound.duration <= soon) return;
        const source = new AudioBufferSourceNode(context, { buffer: bar.sound });
        source.connect(gain);
        source.start(Math.max(start, soon), Math.max(0, soon - start));
        sources.set(bar, source);
    }

    stop() {
        this.#end(STOP);
    }

    /** The song slows down and dies away. */
    crash() {
        const take = this.#take;
        if (!take) return;
        const now = take.gain.context.currentTime;
        for (const [bar, source] of take.sources) {
            if (take.origin + bar.start > now) {
                // The bar before ends later than it should: this one would start over it.
                source.stop();
                take.sources.delete(bar);
            } else {
                source.playbackRate.setValueAtTime(1, now);
                source.playbackRate.linearRampToValueAtTime(SLOWEST, now + CRASH);
            }
        }
        this.#end(CRASH);
    }

    #end(seconds: number) {
        if (!this.#take) return;
        const { gain, volume, sources } = this.#take;
        this.#take = null;
        const end = gain.context.currentTime + seconds;
        gain.gain.setValueAtTime(volume, gain.context.currentTime);
        gain.gain.linearRampToValueAtTime(0, end);
        for (const source of sources.values()) source.stop(end);
    }

    dispose() {
        this.stop();
        this.#worker.terminate();
    }
}
