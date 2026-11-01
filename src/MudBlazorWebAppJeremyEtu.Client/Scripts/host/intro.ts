// Intro sequencing for the prerendered pages. The intro animation is gated by `html:not(.intro-done)`,
// and Blazor replaces the prerendered DOM when it starts: wait for the animation to finish so it plays
// once, then start Blazor without replaying it. Loaded after blazor.web.js (autostart disabled).
(() => {
    const root = document.documentElement;
    const ambient = (): void => {
        root.classList.add('ambient');
    };

    // A Blazor navigation keeps the document, so MainLayout asks for a replay:
    // drop the class, let the new page animate, then freeze it again.
    window.jlIntro = {
        replay: () => {
            root.classList.remove('intro-done');
            clearTimeout(window.jlIntro.timer);
            window.jlIntro.timer = window.setTimeout(() => {
                root.classList.add('intro-done');
            }, 1400);
        },
    };

    const start = (): void => {
        root.classList.add('intro-done');
        // Looping animations only start once Blazor has replaced the prerendered DOM, otherwise they restart.
        // Keyboard focus is lost when the DOM is replaced (FocusOnNavigate then moves it to the h1): put it back.
        const focusable = 'a[href], button, input, select, textarea, [tabindex]';
        let focused = -1;
        const rememberFocus = (): void => {
            const el = document.activeElement;
            focused =
                el && el !== document.body
                    ? Array.prototype.indexOf.call(document.querySelectorAll(focusable), el)
                    : -1;
        };
        rememberFocus();
        document.addEventListener('focusin', rememberFocus);

        const swap = new MutationObserver((mutations) => {
            let added = 0;
            for (const mutation of mutations) {
                added += mutation.addedNodes.length;
            }
            if (added > 40) {
                swap.disconnect();
                document.removeEventListener('focusin', rememberFocus);
                requestAnimationFrame(ambient);
                if (focused >= 0) {
                    const index = focused;
                    setTimeout(() => {
                        const el = document.querySelectorAll(focusable)[index];
                        const current = document.activeElement;
                        if (
                            (el instanceof HTMLElement || el instanceof SVGElement) &&
                            (current === document.body || current?.tagName === 'H1')
                        ) {
                            el.focus({ preventScroll: true });
                        }
                    }, 150);
                }
            }
        });
        swap.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => {
            swap.disconnect();
            ambient();
        }, 5000);
        void window.Blazor.start().catch((error) => console.error('[intro] Blazor.start failed', error));
    };

    if (/^\/(immersive|journey|echo|draw)(\/|$)/.test(location.pathname)) {
        start();
        return;
    }
    window.addEventListener('load', () => {
        setTimeout(start, Math.max(0, 1250 - performance.now()));
    });
})();
