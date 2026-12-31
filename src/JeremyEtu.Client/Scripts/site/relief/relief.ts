// The drawing of the home page comes to life: a rider crosses the dunes of Horizons, and whoever
// presses takes over. Without this script, the page keeps the drawing as the server sent it.
import { captureBeforeStep, createInterpolation, blendPose, restorePose } from '../../shared/interpolation.ts';
import { createFramePacer, paceFrame } from '../../shared/frame-pacer.ts';
import { STEP } from '../../journey/world-sequence.ts';
import { find } from '../find.ts';
import { moveWhileSeen } from '../seen-loop.ts';
import { createAutopilot, decide } from './autopilot.ts';
import { keepBest, readBest, tellBest } from './best.ts';
import { cancel, press, release } from './ride.ts';
import { openScene, play } from './scene.ts';
import { ReliefView } from './view.ts';

/** The drawing rides alone again after this long without a press. */
const IDLE = 9;
const LONGEST_FRAME = 0.1;

export function startRelief(root: HTMLElement) {
    const scene = openScene();
    const view = new ReliefView(find<SVGSVGElement>(root, 'svg'), scene);
    const jumpButton = find<HTMLButtonElement>(root, '[data-relief-jump]');
    const { ride, pilot } = scene;
    const interpolation = createInterpolation();
    const pacer = createFramePacer();
    const calm = matchMedia('(prefers-reduced-motion: reduce)');

    const record = find(root, '[data-relief-best]');
    const sun = find<SVGPathElement>(root, '.r-disc');

    let idle = Number.POSITIVE_INFINITY;
    let owed = 0;
    let best = readBest();
    /** Whose jump it is: the ones of the drawing itself do not count. */
    let mine = false;

    const measure = () => {
        const length = ride.x - (scene.trail[0]?.[0] ?? ride.x);
        if (!mine || ride.landing === 'wipeout' || length <= best) return;
        best = length;
        keepBest(best);
        record.textContent = tellBest(best);
        // The sun beats once.
        if (!calm.matches)
            sun.animate({ transform: ['none', 'scale(1.35)', 'none'] }, { duration: 900, easing: 'ease-out' });
    };

    const tick = (elapsed: number) => {
        owed = Math.min(owed + paceFrame(pacer, elapsed), LONGEST_FRAME);
        for (; owed >= STEP; owed -= STEP) {
            captureBeforeStep(interpolation, ride);
            idle += STEP;
            if (idle > IDLE) decide(pilot, ride);
            const flying = !ride.grounded;
            if (play(scene)) {
                mine = idle <= IDLE;
                view.drawJump();
            }
            if (flying && ride.grounded) measure();
        }
        blendPose(interpolation, ride, owed / STEP);
        view.draw();
        restorePose(interpolation, ride);
    };

    const drawing = moveWhileSeen(root, { button: find<HTMLButtonElement>(root, '[data-relief-pause]'), tick });

    const hold = () => {
        if (drawing.isPaused()) drawing.setPaused(false);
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
        target === jumpButton
            ? key === ' ' || key === 'Enter'
            : key === ' ' && target === document.body && drawing.isRunning();
    addEventListener('keydown', (event) => {
        if (!plays(event)) return;
        event.preventDefault();
        if (!event.repeat) hold();
    });
    addEventListener('keyup', (event) => {
        if (event.key === ' ' || event.key === 'Enter') letGo(true);
    });
    addEventListener('blur', () => letGo(false));

    record.textContent = tellBest(best);
    calm.addEventListener('change', () => drawing.setPaused(calm.matches));
    new ResizeObserver(() => view.resize()).observe(root);
    drawing.setPaused(calm.matches);
}
