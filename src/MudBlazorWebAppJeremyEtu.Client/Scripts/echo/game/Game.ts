import { gameShell } from './ShellView.ts';
import { createFramePacer } from '../../shared/FramePacer.ts';
import { createInterpolation } from '../../shared/Interpolation.ts';
import { createSimulation, placePlayer } from './Simulation.ts';
import { hubLevel, courseLevel } from './Levels.ts';
import { SCORES } from './Score.ts';
import { blankProgress, loadProgress } from './Progress.ts';
import { EXPERIENCES } from '../Catalog.ts';
import { createPreviewInput } from '../PreviewInput.ts';
import { loadSettings } from '../Settings.ts';
import { createMusicPreview } from '../MusicPreview.ts';
import { clearInput, notice } from './game/context.ts';
import type { GameContext } from './game/context.ts';
import { transport, updateSound } from './game/audio.ts';
import { applySettings } from './game/settings.ts';
import { updateHud } from './game/hud.ts';
import { bindControls } from './game/controls.ts';
import { bindPointers } from './game/pointer.ts';
import { bindLifecycle } from './game/lifecycle.ts';
import { boot } from './game/boot.ts';

// Playable instance: no game singleton, legacy Journey import, server API or
// interop in the frame loop. The retained lab has its own independent entry.
export function createGame(mount: HTMLElement) {
    mount.innerHTML = gameShell();
    const root = mount.querySelector('.jn-game') as HTMLElement;
    // The shell rendered above always contains the elements selected below.
    const $ = (selector: string, parent: ParentNode = root) => parent.querySelector(selector) as HTMLElement;
    const all = (selector: string) => root.querySelectorAll(selector) as NodeListOf<HTMLElement>;
    const dialogs = (selector: string) => root.querySelectorAll(selector) as NodeListOf<HTMLDialogElement>;
    const dialogOf = (selector: string) => $(selector) as HTMLDialogElement;
    const field = (name: string) => $(`[data-field="${name}"]`);
    const stage = $('.jg-stage');
    const abort = new AbortController();
    let storage: Storage | null;
    try {
        storage = globalThis.localStorage;
    } catch {
        storage = null;
    }
    const settings = loadSettings(storage, matchMedia('(prefers-reduced-motion: reduce)').matches);
    const input = createPreviewInput(settings.bindings);
    const query = new URL(location.href).searchParams;
    // Les versions 6 (`jardins6`, `marees6`, `orage6`) s'ouvrent aussi par adresse directe.
    const wanted = query.get('level') ?? '';
    const directLevel =
        EXPERIENCES.find((item) => item.id === wanted) ??
        SCORES.find((item) => item.id === wanted) ??
        (/^(jardins|marees|orage)[56]$/.test(wanted) ? { id: wanted } : undefined);
    const g: GameContext = {
        root,
        stage,
        $,
        all,
        dialogs,
        dialogOf,
        field,
        signal: abort.signal,
        storage,
        query,
        input,
        interpolation: createInterpolation(),
        pacer: createFramePacer(),
        music: createMusicPreview({
            settings,
            onError: () => {
                g.sound = false;
                updateSound(g);
                notice(g, 'Le son n’a pas démarré. Le parcours reste jouable en silence.');
            },
        }),
        heldPointers: new Map(),
        pending: { jumpPressed: false, attackPressed: false, downPressed: false },
        padPrevious: { jump: false, attack: false, pause: false },
        settings,
        state: createSimulation(directLevel ? courseLevel(directLevel.id) : hubLevel()),
        progress: blankProgress(),
        view: null,
        disposed: false,
        frame: null,
        previousTime: 0,
        accumulator: 0,
        transition: null,
        loaderTimer: undefined,
        slowTimer: undefined,
        phases: null,
        busy: true,
        loadTicket: 0,
        loaderSince: performance.now(),
        captured: null,
        paused: false,
        // `?mute` : partie silencieuse (essais et captures pendant le développement).
        sound: !query.has('mute'),
        soundVersion: 0,
        lastHud: 0,
        lastRevision: -1,
        timingTimer: null,
        lastBeat: -1,
        stickPointer: null,
        stickBounds: null,
        noticeTimer: null,
        mouseAttack: null,
        downWasHeld: false,
    };
    // QA only: /echo?level=orage&debug&x=140 starts a course near a given position.
    if (directLevel && query.has('debug') && Number.isFinite(Number(query.get('x'))))
        placePlayer(g.state, Number(query.get('x')));
    // QA only, with ?debug: the live simulation state, to set up a scene (boss phase, health) from the console.
    if (query.has('debug')) (globalThis as { __echoDebug?: unknown }).__echoDebug = { state: () => g.state };
    bindControls(g);
    bindPointers(g);
    bindLifecycle(g);
    // Browsers block audio until a gesture: when the first attempt failed, retry once on the first key or pointer press,
    // unless the player has already chosen with the sound button.
    const unlockSound = () => {
        if (g.disposed || g.sound || g.soundVersion > 0 || query.has('mute')) return;
        g.sound = true;
        transport(g);
    };
    for (const type of ['pointerdown', 'keydown'] as const)
        addEventListener(type, unlockSound, { once: true, signal: abort.signal });
    g.progress = loadProgress(storage);
    applySettings(g, g.settings, false);
    updateHud(g);
    void boot(g);
    return {
        snapshot: () => ({
            level: g.state.level.id,
            player: { ...g.state.player },
            score: g.state.score,
            time: g.state.time,
            disposed: g.disposed,
            render: g.view?.snapshot(),
        }),
        async dispose() {
            if (g.disposed) return;
            g.disposed = true;
            abort.abort();
            if (g.frame !== null) cancelAnimationFrame(g.frame);
            if (g.noticeTimer !== null) clearTimeout(g.noticeTimer);
            clearTimeout(g.loaderTimer);
            clearInterval(g.slowTimer);
            if (g.timingTimer !== null) clearTimeout(g.timingTimer);
            clearInput(g);
            g.view?.dispose();
            await g.music.dispose();
            mount.replaceChildren();
        },
    };
}
