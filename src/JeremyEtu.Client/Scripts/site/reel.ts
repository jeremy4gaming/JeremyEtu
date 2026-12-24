// The film at the top of the home page: an excerpt of each game, one after the other. The next one rises over the
// last like a dune. Every excerpt is its own file, so replacing one leaves the others alone.
import { required } from '../shared/required.ts';
import { find } from './find.ts';
import { smooth } from '../shared/math.ts';

/** How long a dune takes to rise, in seconds. */
const SWEEP = 1.1;
const POINTS = 28;
const MOMENTS = 14;

/** What is under a dune line, `progress` going from 0 (below the picture) to 1 (above it). */
function duneShape(progress: number, lift = 0) {
    const risen = smooth(progress);
    // The dune is highest half-way, and glides sideways while it rises.
    const swell = 15 * Math.sin(Math.PI * progress);
    const points = Array.from({ length: POINTS + 1 }, (_, index) => {
        const x = index / POINTS;
        const wave = Math.sin(x * 5.2 + 1.1 - progress * 3.4) + 0.35 * Math.sin(x * 11.7 + progress * 2.1);
        return `${(x * 100).toFixed(1)}% ${(102 - risen * 106 + swell * wave - lift).toFixed(2)}%`;
    });
    return `polygon(0% 104%, ${points.join(', ')}, 100% 104%)`;
}

const rise = (lift: number) =>
    Array.from({ length: MOMENTS + 1 }, (_, moment) => ({ clipPath: duneShape(moment / MOMENTS, lift) }));

interface Clip {
    readonly picture: HTMLVideoElement | HTMLImageElement;
    readonly name: HTMLElement;
    /** For a still picture, seconds since it came. */
    shown: number;
}

const duration = ({ picture }: Clip) =>
    picture instanceof HTMLVideoElement
        ? picture.duration || Number.POSITIVE_INFINITY
        : Number(picture.dataset['seconds']);
const position = ({ picture, shown }: Clip) => (picture instanceof HTMLVideoElement ? picture.currentTime : shown);
const isReady = ({ picture }: Clip) =>
    picture instanceof HTMLVideoElement ? picture.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA : picture.complete;

export function startReel(root: HTMLElement) {
    const names = [...root.querySelectorAll<HTMLElement>('[data-reel-name]')];
    const clips = [...root.querySelectorAll<Clip['picture']>('[data-reel-clip]')].map((picture, index): Clip => ({
        picture,
        name: required(names[index], 'name'),
        shown: 0,
    }));
    const crest = find(root, '[data-reel-crest]');
    const button = find<HTMLButtonElement>(root, '[data-reel-pause]');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };

    let current = required(clips[0], 'first clip');
    let paused = calm.matches || connection?.saveData === true;
    let visible = false;
    let sweeping = false;
    let frame = 0;
    let previous = 0;

    const after = (clip: Clip) => required(clips[(clips.indexOf(clip) + 1) % clips.length], 'next clip');

    const play = ({ picture }: Clip) => {
        // Refused by a battery saver: the picture stays, with its play button.
        if (picture instanceof HTMLVideoElement) picture.play().catch(() => setPaused(true));
    };
    const stop = ({ picture }: Clip) => {
        if (picture instanceof HTMLVideoElement) picture.pause();
    };
    /** Only one excerpt ahead: a visitor who leaves at once does not download the whole film. */
    const prepare = ({ picture }: Clip) => {
        if (picture instanceof HTMLVideoElement) picture.preload = 'auto';
    };

    const show = async (next: Clip) => {
        const last = current;
        sweeping = true;
        current = next;
        next.shown = 0;
        if (next.picture instanceof HTMLVideoElement) next.picture.currentTime = 0;
        play(next);
        next.picture.classList.add('is-shown', 'is-rising');
        for (const { name } of clips) name.classList.toggle('is-current', name === next.name);
        const timing = { duration: SWEEP * 1000 };
        if (calm.matches) {
            await next.picture.animate({ opacity: [0, 1] }, timing).finished;
        } else {
            crest.animate(rise(1.6), timing);
            await next.picture.animate(rise(0), timing).finished;
        }
        next.picture.classList.remove('is-rising');
        last.picture.classList.remove('is-shown');
        stop(last);
        sweeping = false;
        prepare(after(next));
    };

    const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        current.shown += previous === 0 ? 0 : (now - previous) / 1000;
        previous = now;
        const length = duration(current);
        current.name.style.setProperty('--at', String(Math.min(1, position(current) / length)));
        // Not there yet: the excerpt starts again, and the next one comes at the end of this new turn.
        if (!sweeping && position(current) > length - SWEEP && isReady(after(current))) void show(after(current));
    };

    const refresh = () => {
        const running = visible && !paused && !document.hidden;
        if (running === frame > 0) return;
        cancelAnimationFrame(frame);
        previous = 0;
        frame = running ? requestAnimationFrame(tick) : 0;
        root.classList.toggle('is-playing', running);
        if (running) {
            play(current);
            prepare(after(current));
        } else {
            stop(current);
        }
    };

    function setPaused(value: boolean) {
        paused = value;
        button.setAttribute('aria-pressed', String(paused));
        refresh();
    }

    button.addEventListener('click', () => setPaused(!paused));
    document.addEventListener('visibilitychange', refresh);
    new IntersectionObserver(([entry]) => {
        visible = entry?.isIntersecting ?? false;
        refresh();
    }).observe(root);
    setPaused(paused);
}
