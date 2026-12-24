// The title block at the bottom of every page says what the page really weighs, as this browser received it.
export interface Weight {
    /**
     * Compressed bytes, including the files that were already in the cache. From the second visit on, the browser counts
     * the page itself once decompressed, because it may come from the service worker: a few kilobytes more.
     */
    readonly bytes: number;
    readonly files: number;
}

export function weigh(entries: readonly PerformanceEntry[]): Weight {
    const files = entries.filter((entry) => entry instanceof PerformanceResourceTiming);
    return { files: files.length, bytes: files.reduce((sum, { encodedBodySize }) => sum + encodedBodySize, 0) };
}

const kilobytes = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
export const formatKilobytes = (bytes: number) => `${kilobytes.format(bytes / 1024)} Ko`;

export function startWeight() {
    const output = document.querySelector('[data-weight]');
    if (!output) return;
    // Pictures further down only load when they come into view: the total follows.
    new PerformanceObserver(() => {
        const { bytes, files } = weigh(performance.getEntries());
        output.textContent = `${formatKilobytes(bytes)}, ${files} fichiers`;
    }).observe({ type: 'resource', buffered: true });
}
