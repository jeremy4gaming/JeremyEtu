/** Lets the page answer and draw before the next piece of a long work. A hidden page draws nothing: it goes on without waiting. */
export function nextFrame() {
    return new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve));
        setTimeout(resolve, 100);
    });
}
