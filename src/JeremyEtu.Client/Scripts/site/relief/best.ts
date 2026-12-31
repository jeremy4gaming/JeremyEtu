// The longest jump of the visitor on the drawing of the home page, kept on this device.
/** Metres: only a full charge, released on a crest, goes that far. */
export const TO_BEAT = 34;
const KEY = 'jl-longest-jump';

const metres = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function tellBest(best: number) {
    if (best >= TO_BEAT) return `Ton record\u00a0: ${metres.format(best)} m. Qui dit mieux\u00a0?`;
    if (best > 0) return `Ton record\u00a0: ${metres.format(best)} m. À battre\u00a0: ${TO_BEAT} m`;
    return `Saut à battre\u00a0: ${TO_BEAT} m`;
}

export function readBest() {
    try {
        const best = Number(localStorage.getItem(KEY));
        return Number.isFinite(best) && best > 0 ? best : 0;
    } catch {
        // Storage refused by the browser: the record lasts as long as the page.
        return 0;
    }
}

export function keepBest(best: number) {
    try {
        localStorage.setItem(KEY, String(best));
    } catch {
        // See above.
    }
}
