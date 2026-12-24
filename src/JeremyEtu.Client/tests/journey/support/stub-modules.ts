// The modules that need a browser (three.js, the sound, the HUD) are replaced by a few lines of JavaScript, before the
// module under test is loaded: call these functions first, then load it with `await import(…)`.
import { registerHooks } from 'node:module';

/**
 * @param stubs Source of each replaced module, under the name that the imports give it, without its `../`.
 * @param from Files whose imports are replaced, all of them by default.
 */
export function stubModules(stubs: Readonly<Record<string, string>>, from = /./) {
    registerHooks({
        resolve(specifier, context, nextResolve) {
            const source = stubs[specifier.replace(/^(\.\.?\/)+/, '')];
            if (source === undefined || !from.test(context.parentURL ?? '')) return nextResolve(specifier, context);
            return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
        },
    });
}

/** What the simulation of Horizons sends to the sound and to the notice line. */
export const presented = {
    sounds: [] as [name: string, params: Record<string, number>][],
    notices: [] as string[],
    /** Whether another notice is on screen: the hints wait for their turn. */
    noticeBusy: false,
};

/** Runs the real simulation without a screen: `presented` keeps what it would have shown and played. */
export function stubPresentation() {
    Object.assign(globalThis, { presented });
    const silent = (...names: string[]) => names.map((name) => `export function ${name}() {}`).join('\n');
    stubModules(
        {
            'world.ts': silent('updateChunks', 'disposeObject'),
            'rider-pose.ts': silent('updateRider'),
            'best.ts': silent('keepDistance'),
            'audio.ts': `${silent('musicSting', 'musicAccent')}
                export function playSfx(state, name, params = {}) { presented.sounds.push([name, params]); }`,
            'feedback.ts': `${silent('landingFeedback', 'pickupFeedback', 'grindFeedback', 'cadenceFeedback', 'grabFeedback', 'glideFeedback', 'resetVfx')}
                export function announce(state, message) { presented.notices.push(message); }
                export function noticeFree() { return !presented.noticeBusy; }`,
        },
        /\/runtime\/(hazards|onboarding|simulation)(\/[a-z-]+)?\.ts/
    );
}
