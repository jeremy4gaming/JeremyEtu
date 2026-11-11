// Environnement d'exécution partagé des bots (module d'aide, pas un fichier de
// test) : stubs de présentation, types, fabrique de partie et bilan de course.
// Doit être importé avant tout autre module du simulateur : les stubs sont
// enregistrés ici, à l'évaluation de ce module.
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import type { JourneyLevel, JourneyState, RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { SimExtra } from '../../Scripts/journey/runtime/Simulation.ts';

export type Policy = 'passive' | 'hold' | 'crest' | 'tricks' | 'singles' | 'human';
export type RecordedEvent = [type: string, payload: Record<string, unknown>];
export type BotState = JourneyState &
    Pick<SimExtra, 'onboard' | 'onboardFlow' | 'diving' | 'rail'> & { recorded: RecordedEvent[] };
type RunStats = NonNullable<JourneyState['runStats']>;
export type StepObserver = ((state: BotState) => void) | null;
export interface RideOptions {
    stopOnCatch?: boolean;
    onStep?: StepObserver;
}
export interface HumanOptions extends RideOptions {
    seed?: number;
}
export interface MakeRunOptions {
    strict?: boolean;
}
export interface RideSummary {
    caughtAt: number | null;
    seconds: number;
    distance: number;
    average: number;
    maxSpeed: number;
    maxCap: number;
    tricks: RunStats['tricks'];
    flows: number;
    flowSeconds: number;
    score: number;
    wipeouts: number;
    perfects: RunStats['perfects'];
    closest: number | null;
    best: RunStats['bestTrick'];
    maxMultiplier: RunStats['maxMultiplier'];
    backs: number;
    warns: number;
    hits: number;
    difficult: number;
}

const stubs: Record<string, string> = {
    'World.ts': 'export function updateChunks() {} export function disposeObject() {}',
    'RiderPose.ts': 'export function updateRider() {}',
    'Feedback.ts':
        ['landingFeedback', 'pickupFeedback', 'grindFeedback', 'cadenceFeedback', 'grabFeedback', 'glideFeedback']
            .map((name) => `export function ${name}() {}`)
            .join('\n') +
        '\nexport function announce(state, message) { (globalThis.__notices ??= []).push(message); }' +
        '\nexport function noticeFree() { return true; }',
    'Audio.ts': 'export function playSfx() {} export function musicSting() {} export function musicAccent() {}',
    'Hud.ts': 'export function saveBest() {}',
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (/\/runtime\/(Simulation|Onboarding|Hazards|sim\/[A-Za-z]+)\.ts/.test(context.parentURL ?? '')) {
            const stub = Object.entries(stubs).find(([file]) => specifier.replace(/^(\.\.?\/)+/, '') === file);
            if (stub) return { url: `data:text/javascript,${encodeURIComponent(stub[1])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

export const T = await import('../../Scripts/journey/Terrain.ts');
export const W = await import('../../Scripts/journey/WorldSequence.ts');
export const Sim = await import('../../Scripts/journey/runtime/Simulation.ts');
export const Input = await import('../../Scripts/journey/runtime/Input.ts');
const { createState } = await import('../../Scripts/journey/runtime/State.ts');
const { createEventBus, validateEvent } = await import('../../Scripts/journey/meta/Events.ts');
const { LEVEL_IDS } = await import('../../Scripts/journey/meta/Catalog.ts');

export const DT = 1 / 120;
export const TAU = Math.PI * 2;
export const FOOT = 0.45;
export const IDS = Object.values(LEVEL_IDS);
const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(
        await readFile(
            new URL(`../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`, import.meta.url),
            'utf8'
        )
    );
export const RAW = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await readLevel(id)])));

// A playing state on seeded terrain, with every event validated and recorded.
export function makeRun(
    id: string,
    seed: number,
    mode: RunMode = 'libre',
    { strict = true }: MakeRunOptions = {}
): BotState {
    const state = createState() as BotState;
    state.level = mode === 'voyage' ? RAW[id] : T.seededLevel(RAW[id], seed, mode);
    state.mode = mode;
    state.events = createEventBus({
        onError: (error) => {
            throw error;
        },
    });
    const events: RecordedEvent[] = [];
    state.events.on('*', (payload, type) => {
        if (strict) {
            const error = validateEvent(type, payload);
            if (error) throw new Error(error);
        }
        events.push([type, payload as Record<string, unknown>]);
    });
    Sim.resetPlayer(state);
    state.onboard = Sim.ONBOARD_ALL; // no hints
    state.playing = true;
    state.recorded = events;
    return state;
}

// Compteurs d'une course, alimentés à chaque pas fixe par les deux pilotes.
export interface Tally {
    steps: number;
    speedSum: number;
    maxSpeed: number;
    maxCap: number;
    caughtAt: number | null;
}
export const newTally = (): Tally => ({ steps: 0, speedSum: 0, maxSpeed: 0, maxCap: 0, caughtAt: null });
export function tallyStep(tally: Tally, state: BotState) {
    tally.steps++;
    tally.speedSum += state.speed;
    tally.maxSpeed = Math.max(tally.maxSpeed, state.speed);
    tally.maxCap = Math.max(tally.maxCap, state.speedCapBonus ?? 0);
}
// Retient l'instant de la capture ; renvoie true si la course doit s'arrêter.
export function noteCatch(tally: Tally, state: BotState, stopOnCatch: boolean) {
    if (!state.storm?.caught) return false;
    tally.caughtAt = state.runSeconds;
    return stopOnCatch;
}

export function summarize(state: BotState, tally: Tally): RideSummary {
    const stats = state.runStats!,
        flow = state.flow!;
    const count = (type: string) => state.recorded.filter(([name]) => name === type).length;
    return {
        caughtAt: tally.caughtAt,
        seconds: state.runSeconds,
        distance: state.x,
        average: tally.speedSum / Math.max(1, tally.steps),
        maxSpeed: tally.maxSpeed,
        maxCap: tally.maxCap,
        tricks: stats.tricks,
        flows: flow.count,
        flowSeconds: flow.total,
        score: state.score,
        wipeouts: count('wipeout'),
        perfects: stats.perfects,
        closest: state.storm?.closest ?? null,
        best: stats.bestTrick,
        maxMultiplier: stats.maxMultiplier,
        backs: state.recorded.filter(([name, p]) => name === 'trick' && p['direction'] === 'back').length,
        warns: count('storm:warn'),
        hits: count('obstacle:hit'),
        difficult: state.recorded.filter(([name, p]) => name === 'landing' && p['kind'] === 'difficult').length,
    };
}
