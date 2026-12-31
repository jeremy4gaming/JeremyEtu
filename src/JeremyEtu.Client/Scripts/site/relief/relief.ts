// The drawing of the home page comes to life. On the first screen it is a game: a rider crosses the dunes of Horizons, and
// whoever presses takes over. Then the page scrolls, and the same rider goes down past the projects, until the drawing
// takes depth. Without this script, the page keeps the drawing as the server sent it.
import { captureBeforeStep, createInterpolation, blendPose, restorePose } from '../../shared/interpolation.ts';
import { createFramePacer, paceFrame } from '../../shared/frame-pacer.ts';
import { clamp01 } from '../../shared/math.ts';
import { STEP } from '../../journey/world-sequence.ts';
import { find } from '../find.ts';
import { moveWhileSeen } from '../seen-loop.ts';
import { createAutopilot, decide } from './autopilot.ts';
import { keepBest, readBest, tellBest } from './best.ts';
import { DepthView } from './depth.ts';
import { distanceAt, glide, settleAt } from './descent.ts';
import type { Glide, Stop } from './descent.ts';
import { LANDMARKS } from './landmarks.ts';
import { cancel, createRide, press, release } from './ride.ts';
import { openScene, play } from './scene.ts';
import { ReliefView } from './view.ts';

/** The drawing rides alone again after this long without a press. */
const IDLE = 9;
const LONGEST_FRAME = 0.1;
/** Metres: the rider stops short of a landmark, which stands ahead. */
const SHORT = 10;
/** Where the drawing starts to take depth, and where the page lets it go. */
const DEEP = 350;
const END = 392;
/** Metres a second in the desert, where nobody scrolls any more. */
const STROLL = 9;

export function startRelief(root: HTMLElement) {
    const stage = find(root, '.sheet');
    const scene = openScene();
    const svg = find<SVGSVGElement>(stage, 'svg');
    const view = new ReliefView(svg, scene);
    const depth = new DepthView(find<HTMLCanvasElement>(stage, 'canvas'), svg);
    const jumpButton = find<HTMLButtonElement>(stage, '[data-relief-jump]');
    const { ride, pilot } = scene;
    const interpolation = createInterpolation();
    const pacer = createFramePacer();
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const record = find(root, '[data-relief-best]');
    const sun = find<SVGPathElement>(svg, '.r-disc');

    let idle = Number.POSITIVE_INFINITY;
    let owed = 0;
    let best = readBest();
    /** Whose jump it is: the ones of the drawing itself do not count. */
    let mine = false;

    /** Where the way down starts, in metres. Null while the first screen is a game. */
    let start: number | null = null;
    let stops: Stop[] = [];
    let deep = { from: Number.POSITIVE_INFINITY, to: Number.POSITIVE_INFINITY };
    const move: Glide = { pace: 0 };

    const measureJump = () => {
        const length = ride.x - (scene.trail[0]?.[0] ?? ride.x);
        if (!mine || ride.landing === 'wipeout' || length <= best) return;
        best = length;
        keepBest(best);
        record.textContent = tellBest(best);
        // The sun beats once.
        if (!calm.matches) {
            sun.animate({ transform: ['none', 'scale(1.35)', 'none'] }, { duration: 900, easing: 'ease-out' });
        }
    };

    const measurePage = () => {
        const top = (element: Element) => element.getBoundingClientRect().top + scrollY;
        const middles = [...root.querySelectorAll<HTMLElement>('[data-stop]')].map(
            (place) => top(place) + (place.offsetHeight - innerHeight) / 2
        );
        const last = find(root, '[data-deep]');
        deep = { from: top(last) - innerHeight * 0.35, to: top(last) + innerHeight * 0.75 };
        stops = [
            ...LANDMARKS.map(({ distance }, index) => ({
                scroll: middles[index] ?? 0,
                distance: distance - SHORT,
            })),
            { scroll: deep.from, distance: DEEP },
            { scroll: top(last) + last.offsetHeight - innerHeight, distance: END },
        ];
        view.resize();
        depth.refresh(view.frame);
    };

    const turnAt = (scroll: number) => clamp01((scroll - deep.from) / (deep.to - deep.from));

    /** From the game to the way down, wherever the rider is, even in the air. */
    const leaveGame = () => {
        cancel(ride);
        start = ride.x;
        idle = Number.POSITIVE_INFINITY;
        stage.classList.remove('is-held');
        stage.classList.add('is-down');
        Object.assign(ride, { rotation: 0, spin: 0, landing: null, recovery: 0 });
        view.startAt(start);
    };
    const backToGame = () => {
        start = null;
        scene.facing = 1;
        move.pace = 0;
        stage.classList.remove('is-down');
        const { x, y } = ride;
        Object.assign(ride, createRide(ride.level, x), { y: Math.max(y, ride.y) });
        Object.assign(pilot, createAutopilot());
    };

    const show = (scroll: number) => {
        const turn = start === null ? 0 : turnAt(scroll);
        stage.classList.toggle('is-deep', turn > 0);
        if (turn > 0) depth.draw(scene, view.frame, turn);
        else view.draw(start !== null);
    };

    const stepGame = () => {
        idle += STEP;
        if (idle > IDLE) decide(pilot, ride);
        const flying = !ride.grounded;
        if (play(scene)) {
            mine = idle <= IDLE;
            view.drawJump();
        }
        if (flying && ride.grounded) measureJump();
    };

    const tick = (elapsed: number) => {
        const scroll = scrollY;
        if (start === null && scroll > 1) leaveGame();
        const strolling = turnAt(scroll) === 1;
        owed = Math.min(owed + paceFrame(pacer, elapsed), LONGEST_FRAME);
        for (; owed >= STEP; owed -= STEP) {
            captureBeforeStep(interpolation, ride);
            if (start === null) {
                stepGame();
                continue;
            }
            if (strolling) {
                // The way itself moves on under the page: the landmarks follow, out of sight.
                start += STROLL * STEP;
            }
            glide(scene, move, start + distanceAt(stops, scroll));
            if (scroll <= 1 && Math.abs(ride.x - start) < 0.4 && ride.grounded) backToGame();
        }
        if (strolling && start !== null) view.startAt(start);
        blendPose(interpolation, ride, owed / STEP);
        show(scroll);
        restorePose(interpolation, ride);
    };

    const drawing = moveWhileSeen(stage, { button: find<HTMLButtonElement>(stage, '[data-relief-pause]'), tick });

    /** Paused, or for who wants less motion: the drawing goes from one place to the next without the way between them. */
    const followStill = () => {
        if (drawing.isRunning()) return;
        if (start === null) leaveGame();
        const near = stops.toSorted((a, b) => Math.abs(a.scroll - scrollY) - Math.abs(b.scroll - scrollY))[0];
        settleAt(scene, (start ?? 0) + (scrollY < innerHeight / 2 ? 0 : (near?.distance ?? 0)));
        show(turnAt(scrollY) > 0.4 ? Number.MAX_SAFE_INTEGER : Math.min(scrollY, deep.from));
    };

    const hold = () => {
        if (drawing.isPaused()) drawing.setPaused(false);
        if (idle > IDLE) Object.assign(pilot, createAutopilot());
        idle = 0;
        stage.classList.add('is-held');
        press(ride);
    };
    const letGo = (jump: boolean) => {
        if (!stage.classList.contains('is-held')) return;
        idle = 0;
        stage.classList.remove('is-held');
        if (jump) release(ride);
        else cancel(ride);
    };

    stage.addEventListener('pointerdown', (event) => {
        if (scrollY > 1 || event.button !== 0 || (event.target as Element).closest('a, [data-relief-pause]')) return;
        jumpButton.focus({ preventScroll: true });
        hold();
    });
    addEventListener('pointerup', () => letGo(true));
    // The finger moved to scroll the page.
    addEventListener('pointercancel', () => letGo(false));
    stage.addEventListener('contextmenu', (event) => event.preventDefault());

    // On the first screen, Space plays while the drawing moves and nothing else has the focus, as its label says. The
    // arrows, Page Down and a paused drawing still scroll the page, and so does Space further down.
    const plays = ({ key, target }: KeyboardEvent) =>
        scrollY <= 1 &&
        (target === jumpButton
            ? key === ' ' || key === 'Enter'
            : key === ' ' && target === document.body && drawing.isRunning());
    addEventListener('keydown', (event) => {
        if (!plays(event)) return;
        event.preventDefault();
        if (!event.repeat) hold();
    });
    addEventListener('keyup', (event) => {
        if (event.key === ' ' || event.key === 'Enter') letGo(true);
    });
    addEventListener('blur', () => letGo(false));
    addEventListener('scroll', followStill, { passive: true });

    record.textContent = tellBest(best);
    calm.addEventListener('change', () => drawing.setPaused(calm.matches));
    new ResizeObserver(() => {
        measurePage();
        if (!drawing.isRunning() && scrollY > 1) followStill();
    }).observe(root);
    const repaint = () => depth.refresh(view.frame);
    new MutationObserver(repaint).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);
    drawing.setPaused(calm.matches);
}
