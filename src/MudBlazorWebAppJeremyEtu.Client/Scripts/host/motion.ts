// Scroll reveal and pointer tilt for prerendered content. Skipped when reduced motion is requested.
(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return;
    }

    document.documentElement.classList.add('js-motion');

    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    entry.target.classList.remove('is-hidden');
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                }
            }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );

    const track = (el: Element): void => {
        if (el.classList.contains('is-visible')) {
            return;
        }
        if (el.getBoundingClientRect().top > window.innerHeight * 0.92) {
            el.classList.add('is-hidden');
        }
        observer.observe(el);
    };

    const watch = (node: Node): void => {
        if (!(node instanceof Element)) {
            return;
        }
        if (node.matches('[data-reveal]')) {
            track(node);
        }
        node.querySelectorAll('[data-reveal]').forEach(track);
    };

    new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            mutation.addedNodes.forEach(watch);
        }
    }).observe(document.body, { childList: true, subtree: true });

    watch(document.body);

    const tiltTarget = (event: Event): HTMLElement | null =>
        event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tilt], [data-tilt-card]') : null;

    document.addEventListener(
        'pointermove',
        (event: PointerEvent) => {
            const card = tiltTarget(event);
            if (!card || event.pointerType !== 'mouse') {
                return;
            }
            const rect = card.getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width;
            const y = (event.clientY - rect.top) / rect.height;
            const max = card.hasAttribute('data-tilt') ? 7 : 4;
            card.style.setProperty('--ry', `${((x - 0.5) * max * 2).toFixed(2)}deg`);
            card.style.setProperty('--rx', `${((0.5 - y) * max * 2).toFixed(2)}deg`);
            card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
            card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        },
        { passive: true }
    );

    document.addEventListener(
        'pointerout',
        (event: PointerEvent) => {
            const card = tiltTarget(event);
            if (!card || (event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) {
                return;
            }
            card.style.setProperty('--rx', '0deg');
            card.style.setProperty('--ry', '0deg');
        },
        { passive: true }
    );
})();
