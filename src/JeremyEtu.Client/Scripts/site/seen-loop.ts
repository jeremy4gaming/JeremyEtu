// A drawing that moves only while somebody sees it: on the screen, in the tab in front, and not paused.

interface Moving {
    /** Paused, or not, by its button. */
    readonly button: HTMLButtonElement;
    /** Called before each image, with the seconds since the last one. */
    readonly tick?: (elapsed: number) => void;
    /** Called when it starts and when it stops. */
    readonly turn?: (running: boolean) => void;
}

export function moveWhileSeen(root: Element, { button, tick, turn }: Moving) {
    let paused = true;
    let visible = false;
    let frame = 0;
    let previous = 0;

    const step = (now: number) => {
        frame = requestAnimationFrame(step);
        const elapsed = previous === 0 ? 0 : (now - previous) / 1000;
        previous = now;
        tick?.(elapsed);
    };
    const refresh = () => {
        const running = visible && !paused && !document.hidden;
        if (running === frame > 0) return;
        cancelAnimationFrame(frame);
        previous = 0;
        frame = running ? requestAnimationFrame(step) : 0;
        turn?.(running);
    };
    const setPaused = (value: boolean) => {
        paused = value;
        button.setAttribute('aria-pressed', String(paused));
        refresh();
    };

    button.addEventListener('click', () => setPaused(!paused));
    document.addEventListener('visibilitychange', refresh);
    new IntersectionObserver(([entry]) => {
        visible = entry?.isIntersecting ?? false;
        refresh();
    }).observe(root);
    return { setPaused, isPaused: () => paused, isRunning: () => frame > 0 };
}
