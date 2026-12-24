// The drawing of the home page comes to life: a rider crosses the dunes of Horizons, and whoever
// presses takes over. Without this script, the page keeps the drawing as the server sent it.
import { captureBeforeStep, createInterpolation, blendPose, restorePose } from '../../shared/interpolation.ts';
import { createFramePacer, paceFrame } from '../../shared/frame-pacer.ts';
import { find } from '../find.ts';
import { createAutopilot, decide } from './autopilot.ts';
import { STEP, cancel, press, release } from './ride.ts';
import { openScene, play } from './scene.ts';
import { ReliefView } from './view.ts';

/** The drawing rides alone again after this long without a press. */
const IDLE = 9;
const LONGEST_FRAME = 0.1;

export function startRelief(root: HTMLElement) {
    const scene = openScene();
    const view = new ReliefView(find<SVGSVGElement>(root, 'svg'), scene);
    const jumpButton = find<HTMLButtonElement>(root, '[data-relief-jump]');
    const pauseButton = find<HTMLButtonElement>(root, '[data-relief-pause]');
    const { ride, pilot } = scene;
    const interpolation = createInterpolation();
    const pacer = createFramePacer();
    const calm = matchMedia('(prefers-reduced-motion: reduce)');

    let paused = calm.matches;
    let visible = true;
    let idle = Number.POSITIVE_INFINITY;
    let frame = 0;
    let previous = 0;
    let owed = 0;

    const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        const elapsed = previous === 0 ? 0 : (now - previous) / 1000;
        previous = now;
        owed = Math.min(owed + paceFrame(pacer, elapsed), LONGEST_FRAME);
        for (; owed >= STEP; owed -= STEP) {
            captureBeforeStep(interpolation, ride);
            idle += STEP;
            if (idle > IDLE) decide(pilot, ride);
            if (play(scene)) view.drawJump();
        }
        blendPose(interpolation, ride, owed / STEP);
        view.draw();
        restorePose(interpolation, ride);
    };

    const refresh = () => {
        const running = visible && !paused && !document.hidden;
        if (running === frame > 0) return;
        cancelAnimationFrame(frame);
        previous = 0;
        frame = running ? requestAnimationFrame(tick) : 0;
    };

    const setPaused = (value: boolean) => {
        paused = value;
        pauseButton.setAttribute('aria-pressed', String(paused));
        root.classList.toggle('is-paused', paused);
        refresh();
    };

    const hold = () => {
        if (paused) setPaused(false);
        if (idle > IDLE) Object.assign(pilot, createAutopilot());
        idle = 0;
        root.classList.add('is-held');
        press(ride);
    };
    const letGo = (jump: boolean) => {
        if (!root.classList.contains('is-held')) return;
        idle = 0;
        root.classList.remove('is-held');
        if (jump) release(ride);
        else cancel(ride);
    };

    root.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || (event.target as Element).closest('a, [data-relief-pause]')) return;
        jumpButton.focus({ preventScroll: true });
        hold();
    });
    addEventListener('pointerup', () => letGo(true));
    // The finger moved to scroll the page.
    addEventListener('pointercancel', () => letGo(false));
    root.addEventListener('contextmenu', (event) => event.preventDefault());

    // Space plays while the drawing moves and nothing else has the focus, as its label says. The arrows, Page Down
    // and a paused drawing still scroll the page.
    const plays = ({ key, target }: KeyboardEvent) =>
        target === jumpButton ? key === ' ' || key === 'Enter' : key === ' ' && target === document.body && frame > 0;
    addEventListener('keydown', (event) => {
        if (!plays(event)) return;
        event.preventDefault();
        if (!event.repeat) hold();
    });
    addEventListener('keyup', (event) => {
        if (event.key === ' ' || event.key === 'Enter') letGo(true);
    });
    addEventListener('blur', () => letGo(false));

    pauseButton.addEventListener('click', () => setPaused(!paused));
    calm.addEventListener('change', () => setPaused(calm.matches));
    document.addEventListener('visibilitychange', refresh);
    new ResizeObserver(() => view.resize()).observe(root);
    new IntersectionObserver(([entry]) => {
        visible = entry?.isIntersecting ?? true;
        refresh();
    }).observe(root);
    setPaused(paused);
}
