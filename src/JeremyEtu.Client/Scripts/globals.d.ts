// What the browsers offer and the types of TypeScript do not know yet.
interface Window {
    __JOURNEY_DIAGNOSTICS__?: unknown;
    __JOURNEY_QUALITY__?: unknown;
    /** The .NET runtime of the page, once WebAssembly runs the island. */
    getDotnetRuntime?: (index: number) => unknown;
    trustedTypes?: {
        createPolicy: (
            name: string,
            rules: { createScriptURL: (url: string) => string }
        ) => { createScriptURL: (url: string) => string };
    };
}

interface HTMLElementEventMap {
    /** Sent by Blazor to its notice at each step of a lost connection. */
    'components-reconnect-state-changed': CustomEvent<{ state: string }>;
}

interface Document {
    readonly prerendering?: boolean;
}

interface Navigator {
    /** Chromium only. */
    readonly connection?: { readonly saveData: boolean };
}

interface PerformanceNavigationTiming {
    /** When a page prepared in advance was shown, in milliseconds. */
    readonly activationStart?: number;
}
