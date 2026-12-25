/** The whole page of a game. A browser may refuse it, as on some phones: the page then stays as it is. */
export async function toggleFullscreen() {
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
    } catch {
        // Refused, or unknown to this browser.
    }
}
