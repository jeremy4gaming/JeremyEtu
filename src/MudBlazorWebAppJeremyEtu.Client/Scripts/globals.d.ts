// Browser globals that the game code attaches to `window` or reads from vendor-prefixed APIs.
interface Window {
    webkitAudioContext?: typeof AudioContext;
    __JOURNEY_DIAGNOSTICS__?: unknown;
    __JOURNEY_QUALITY__?: unknown;
    jlNav: { consumeOpenIntent: () => boolean };
    jlTheme: { get: () => string | null; set: (value: string) => void };
    jlIntro: { replay: () => void; timer?: number };
    // Provided by blazor.web.js, which is loaded with autostart disabled.
    Blazor: { start: () => Promise<void> };
}
