/** Lets the page answer and draw before the next piece of a long work. Hidden, it draws nothing: no need to wait for it. */
export function nextFrame() {
    return new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve));
        setTimeout(resolve, 100);
    });
}
