// Salle d'essai 3D d'Echo v2 (étape 2 : la palette de mouvements et la caméra). Page : wwwroot/echo2/index.html ;
// ?debug ouvre le panneau de réglages. La simulation avance par pas fixes de 1/120 s ; l'image interpole la position
// entre les deux derniers pas ; la caméra est mise à jour à chaque image.

import { actionButtons, actionKeys, loadBindings } from './Bindings.ts';
import { createRig, createSteering, snapRig, updateRig } from './Camera.ts';
import { createControlsMenu } from './ControlsMenu.ts';
import { createDebugPanel, loadTuning, type DebugPanel } from './DebugPanel.ts';
import { createFps } from './Fps.ts';
import { createGameAudio } from './GameAudio.ts';
import { createHud } from './Hud.ts';
import { createControls, firstPad, pulled, type Frame } from './Input.ts';
import { buildForest } from './Forest.ts';
import { buildKingdom } from './Kingdom.ts';
import { createRealmShell } from './RealmShell.ts';
import { buildRoom, cornerAt, type Corner, type Room } from './Room.ts';
import { relocate } from './World.ts';
import { createState, STEP, step, type Intent, type SimEvent } from './Sim.ts';
import { MAX_HEALTH } from './Types.ts';
import { createTouch } from './Touch.ts';
import { createView } from './View.ts';
import { createLoader } from './Loader.ts';
import { gpuLimits } from './Warmup.ts';

const MODE_NAMES = {
    ground: 'au sol',
    brake: 'freinage',
    crouch: 'accroupi',
    slide: 'glissade',
    poundLand: 'impact',
    air: 'en l’air',
    glide: 'plané',
    pound: 'attaque plongeante',
    dive: 'plongeon',
    wall: 'contre le mur',
    hang: 'suspendu',
    climb: 'monte',
} as const;
const JUMP_NAMES = {
    none: '',
    single: 'saut',
    wall: 'saut au mur',
    ledge: 'saut du rebord',
} as const;

/** Le rendu, derrière l'écran de chargement (index.html, Loader.ts) : progression réelle jusqu'aux premières images. */
function startView(canvas: HTMLCanvasElement, room: Room, limits: Record<string, number>) {
    const loader = createLoader();
    const kicker = document.querySelector('.e2-loader-kicker');
    if (kicker) kicker.textContent = room.title ?? 'Echo · salle d’essai';
    const view = createView(
        canvas,
        room,
        new URL('../models/echo2/brin.glb', globalThis.location.href).href,
        { progress: (f, text) => loader.progress(f, text), busy: (on) => loader.busy(on) },
        limits
    );
    return { view, started: view.ready.then(() => loader.finish()) };
}

/** La salle demandée par l'adresse. */
const levelRoom = (which: string | null): Room =>
    which === 'royaume' ? buildKingdom() : which === 'foret' ? buildForest() : buildRoom();

/** `limits` : limites WebGPU demandées au démarrage (`gpuLimits`). */
export function mount(host: HTMLElement, limits: Record<string, number> = {}) {
    const query = new URL(globalThis.location.href).searchParams;
    const debug = query.has('debug');
    /** `?niveau=foret` : « Le Bois des Sources » ; `?niveau=royaume` : le royaume ouvert ; sinon, la salle d'essai. */
    const which = query.get('niveau');
    const level = which === 'foret' || which === 'royaume';
    const room = levelRoom(which);
    host.classList.add('e2-host');
    host.innerHTML = `
        <canvas class="e2-canvas" aria-label="Salle d’essai 3D d’Echo : Brin, ses mouvements, un coin par verbe"></canvas>
        <button type="button" class="e2-open-menu" aria-haspopup="dialog"${debug ? '' : ' hidden'}>Options</button>
        <p class="e2-hint" data-help="hint" hidden></p>
        <div class="e2-title" aria-hidden="true" hidden><span>Monde 1</span><strong></strong></div>
        <div class="e2-finish" hidden role="dialog" aria-modal="true" aria-labelledby="e2-finish-title">
            <div class="e2-pause-card">
                <p class="e2-pause-place">Niveau terminé</p>
                <h2 id="e2-finish-title"></h2>
                <dl class="e2-pause-stats">
                    <div><dt>Temps</dt><dd data-finish="time"></dd></div>
                    <div><dt>Éclats</dt><dd data-finish="shards"></dd></div>
                    <div><dt>Souvenirs</dt><dd data-finish="memories"></dd></div>
                    <div data-finish-row="trials"><dt>Défis</dt><dd data-finish="trials"></dd></div>
                    <div data-finish-row="caches"><dt>Cachettes ouvertes</dt><dd data-finish="caches"></dd></div>
                </dl>
                <nav class="e2-pause-actions"><button type="button" data-act="replay">Rejouer</button></nav>
            </div>
        </div>
        <div class="e2-pause" hidden role="dialog" aria-modal="true" aria-labelledby="e2-pause-title">
            <div class="e2-pause-card">
                <p class="e2-pause-place" data-pause="corner"></p>
                <h2 id="e2-pause-title">Pause</h2>
                <dl class="e2-pause-stats">
                    <div><dt>Éclats</dt><dd data-pause="shards"></dd></div>
                    <div><dt>Souvenirs</dt><dd data-pause="memories"></dd></div>
                    <div><dt>Vie</dt><dd data-pause="health"></dd></div>
                </dl>
                <nav class="e2-pause-actions">
                    <button type="button" data-act="resume">Reprendre</button>
                    <button type="button" data-act="map" hidden>Carte</button>
                    <button type="button" data-act="journal" hidden>Journal</button>
                    <button type="button" data-act="menu">Options</button>
                    <button type="button" data-act="restart">${level ? 'Revenir au jalon' : 'Recommencer le coin'}</button>
                </nav>
                <p class="e2-pause-keys" data-help="resume"></p>
            </div>
        </div>`;
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    const pauseBox = host.querySelector('.e2-pause') as HTMLElement;
    const finishBox = host.querySelector('.e2-finish') as HTMLElement;
    const tuning = loadTuning();
    const state = createState(room);
    // Monde ouvert : HUD, carte et journal, voyage rapide, sauvegarde (relue ici : Brin repart de sa lanterne).
    const shell = createRealmShell(host, room, state, {
        moved: () => {
            Object.assign(previous, { x: state.x, y: state.y, z: state.z });
            snapRig(rig, state, tuning);
        },
        closed: (traveled) => {
            if (traveled) setPaused(false);
            else (pauseBox.querySelector('[data-act="resume"]') as HTMLElement).focus({ preventScroll: true });
        },
        sound: (kind) => audio.ui(kind),
    });
    for (const act of ['map', 'journal'])
        (pauseBox.querySelector(`[data-act="${act}"]`) as HTMLElement).hidden = !shell.hasBook;
    const rig = createRig(state, tuning);
    const bindings = loadBindings();
    // Le son : chargé tout de suite, il démarre au premier geste du joueur (GameAudio.ts).
    const audio = createGameAudio(room, bindings.audio);
    const controls = createControls(globalThis.window, canvas, bindings);
    let layout: ReadonlyMap<string, string> | undefined;
    let talkKeys = '';
    const showHelp = () => {
        talkKeys = `${actionKeys(bindings, 'attack', layout)} · ${actionButtons(bindings, 'attack')}`;
        (host.querySelector('[data-help="resume"]') as HTMLElement).textContent =
            `Pour reprendre : ${actionKeys(bindings, 'pause', layout)} (clavier) · ${actionButtons(bindings, 'pause')} (manette)`;
    };
    // Les vraies lettres de la disposition du joueur (Z au lieu de W en AZERTY), si le navigateur les donne.
    void (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard
        ?.getLayoutMap?.()
        .then((map) => {
            layout = map;
            showHelp();
        })
        .catch(() => undefined);
    showHelp();
    const touch = createTouch(host, bindings, () => undefined);
    const totalMemories = (room.pickups ?? []).filter((p) => p.kind === 'memory').length;
    const hud = createHud(host, totalMemories, room);
    // Un rappel discret au lancement (clavier ou manette), qui s'efface tout seul.
    const hint = host.querySelector('[data-help="hint"]') as HTMLElement;
    controls.setTouch(touch);
    const { view, started } = startView(canvas, room, limits);
    if (!debug && !touch.visible)
        void started.then(() => {
            hint.textContent = `${actionKeys(bindings, 'pause', layout)} · ${actionButtons(bindings, 'pause')} : pause et options`;
            hint.hidden = false;
            setTimeout(() => hint.classList.add('e2-hint-out'), 6000);
        });
    const fps = createFps(host);
    /** Réglages d'affichage : appliqués au lancement et à chaque changement dans les options. */
    const applyVideo = () => {
        view.applyVideo(bindings.video);
        hud.setMode(bindings.video.hud);
        shell.setHudMode(bindings.video.hud);
        fps.setMode(bindings.video.fps, bindings.video.frameCap);
    };
    applyVideo();

    // Titre du monde, au lancement d'un niveau (comme l'arrivée dans un royaume), puis il s'efface.
    const titleCard = host.querySelector('.e2-title') as HTMLElement;
    if (room.title) {
        (titleCard.querySelector('strong') as HTMLElement).textContent = room.title;
        // Une fois l'écran de chargement levé (la scène est prête), pour qu'on le voie vraiment.
        void started.then(() => {
            setTimeout(() => (titleCard.hidden = false), 250);
            setTimeout(() => titleCard.classList.add('e2-title-out'), 3750);
            setTimeout(() => (titleCard.hidden = true), 4950);
        });
    }
    const totalShards = (room.pickups ?? []).filter((p) => p.kind === 'shard').length;
    /** Fin du niveau : temps, éclats et souvenirs ; « Rejouer » recharge le niveau. */
    const showFinish = () => {
        const seconds = Math.floor(state.time);
        const text = (k: string, v: string) => {
            (finishBox.querySelector(`[data-finish="${k}"]`) as HTMLElement).textContent = v;
        };
        (finishBox.querySelector('h2') as HTMLElement).textContent = room.title ?? '';
        text('time', `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
        text('shards', `${state.shards} / ${totalShards}`);
        text('memories', `${state.memories} / ${totalMemories}`);
        // Défis réussis et cachettes ouvertes (cosses, coques, buissons) : seulement dans un niveau qui en a.
        const trials = room.trials?.length ?? 0;
        const caches = room.caches?.length ?? 0;
        text('trials', `${state.trials.filter((t) => t.won).length} / ${trials}`);
        text('caches', `${state.caches.filter((c) => c.open > 0).length} / ${caches}`);
        (finishBox.querySelector('[data-finish-row="trials"]') as HTMLElement).hidden = trials === 0;
        (finishBox.querySelector('[data-finish-row="caches"]') as HTMLElement).hidden = caches === 0;
        finishBox.hidden = false;
        if (controls.mouseCaptured) document.exitPointerLock();
        (finishBox.querySelector('button') as HTMLElement).focus();
    };
    finishBox.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-act="replay"]')) globalThis.location.reload();
    });
    const previous = { x: state.x, y: state.y, z: state.z };
    const events: SimEvent[] = [];
    let paused = false;
    const fill = (key: string, text: string) => {
        (pauseBox.querySelector(`[data-pause="${key}"]`) as HTMLElement).textContent = text;
    };
    /** `quiet` : la pause vient du menu des options, qui a ses propres sons. */
    const setPaused = (on: boolean, quiet = false) => {
        const opening = on && !paused;
        if (on !== paused && !quiet) audio.ui(on ? 'open' : 'close');
        paused = on;
        pauseBox.hidden = !on;
        if (on && controls.mouseCaptured) document.exitPointerLock();
        if (on) shell.flush();
        if (!on && shell.book.isOpen) shell.book.close();
        if (!opening) return;
        fill('corner', room.title ?? cornerAt(room, state.x).title);
        fill('shards', String(state.shards));
        fill('memories', `${state.memories} / ${totalMemories}`);
        fill('health', `${state.health} / ${MAX_HEALTH}`);
        (pauseBox.querySelector('[data-act="resume"]') as HTMLElement).focus({ preventScroll: true });
    };
    // Menu des options : il met le jeu en pause, et le rend tel qu'il était à sa fermeture.
    let pausedBeforeMenu = false;
    const controlsMenu = createControlsMenu(host, bindings, {
        onChange() {
            applyVideo();
            audio.setOptions(bindings.audio);
            controls.refresh();
            touch.refresh();
            showHelp();
        },
        onClose() {
            controls.enabled = true;
            setPaused(pausedBeforeMenu, true);
            canvas.focus();
        },
        onSound: (kind) => audio.ui(kind),
    });
    const openMenu = () => {
        if (controlsMenu.isOpen) return;
        pausedBeforeMenu = paused;
        controls.enabled = false;
        setPaused(true, true);
        controlsMenu.open('video');
    };
    host.querySelector('.e2-open-menu')?.addEventListener('click', openMenu);
    pauseBox.addEventListener('click', (e) => {
        const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset['act'];
        if (act === 'restart') audio.ui('confirm');
        if (act === 'resume') setPaused(false);
        else if (act === 'map' || act === 'journal') {
            audio.ui('open');
            shell.book.open(act);
        } else if (act === 'menu') openMenu();
        else if (act === 'restart') {
            restartHere();
            setPaused(false);
        }
    });

    const goTo = (corner: Corner) => {
        Object.assign(state, {
            x: corner.x,
            y: corner.y,
            z: corner.z,
            vx: 0,
            vy: 0,
            vz: 0,
            yaw: Math.PI / 2,
            wall: null,
        });
        state.mode = 'ground';
        Object.assign(previous, { x: state.x, y: state.y, z: state.z });
        snapRig(rig, state, tuning);
    };
    /** Recommencer : au dernier jalon dans un niveau, au début du coin dans la salle d'essai. */
    const restartHere = () => {
        if (room.checkpoints) {
            relocate(state, room);
            Object.assign(previous, { x: state.x, y: state.y, z: state.z });
            snapRig(rig, state, tuning);
        } else goTo(cornerAt(room, state.x));
    };
    let panel: DebugPanel | null = null;
    if (debug) {
        panel = createDebugPanel(host, tuning, room.corners, goTo);
        Object.assign(globalThis, { __echo2: { state, tuning, room, rig, audio, shell } });
    }

    /** Le stick gauche (repère de l'écran) devient une direction dans le monde, vue depuis la caméra. */
    const steering = createSteering();
    // Objets réutilisés à chaque pas et à chaque image (aucune allocation dans la boucle).
    const intent: Intent = {
        moveX: 0,
        moveZ: 0,
        jumpPressed: false,
        jumpHeld: false,
        attackPressed: false,
        crouchPressed: false,
        crouchHeld: false,
    };
    const intentOf = (frame: Frame, first: boolean): Intent => {
        const move = steering.world(rig, frame.moveX, frame.moveY);
        intent.moveX = move.x;
        intent.moveZ = move.z;
        intent.jumpPressed = first && frame.jumpPressed;
        intent.jumpHeld = frame.jumpHeld;
        intent.attackPressed = first && frame.attackPressed;
        intent.crouchPressed = first && frame.crouchPressed;
        intent.crouchHeld = frame.crouchHeld;
        return intent;
    };
    const cameraInput = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    const pose = { x: 0, y: 0, z: 0 };
    const rumble = (list: readonly SimEvent[]) => {
        for (const e of list) {
            if (e === 'land' && state.landSpeed < -12) controls.rumble('land');
            else if (e === 'hit') controls.rumble('hit');
            else if (e === 'wallJump') controls.rumble('wall');
        }
    };
    // Un appui arrivé pendant une image sans pas de simulation attend le pas suivant.
    const pending = { jump: false, attack: false, crouch: false };

    let accumulator = 0;
    let last = performance.now();
    let frameId = 0;
    let readoutClock = 0;
    let running = true;

    const simulate = (frame: Frame) => {
        let steps = 0;
        while (accumulator >= STEP && steps < 24) {
            previous.x = state.x;
            previous.y = state.y;
            previous.z = state.z;
            const first = steps === 0;
            step(state, room, intentOf(frame, first), tuning);
            for (const e of state.events) events.push(e);
            accumulator -= STEP;
            steps += 1;
        }
        return steps;
    };

    const menu = (frame: Frame) => {
        if (frame.pause) setPaused(!paused);
        if (frame.restart) restartHere();
    };
    const advance = (frame: Frame, dt: number) => {
        accumulator += dt;
        frame.jumpPressed ||= pending.jump;
        frame.attackPressed ||= pending.attack;
        frame.crouchPressed ||= pending.crouch;
        const steps = simulate(frame);
        pending.jump = steps === 0 && frame.jumpPressed;
        pending.attack = steps === 0 && frame.attackPressed;
        pending.crouch = steps === 0 && frame.crouchPressed;
        cameraInput.stickX = frame.camX;
        cameraInput.stickY = frame.camY;
        cameraInput.mouseX = frame.mouseX;
        cameraInput.mouseY = frame.mouseY;
        cameraInput.recenter = frame.recenter;
        updateRig(rig, state, cameraInput, tuning, dt, room.theme ? room.solids : undefined);
    };

    /** Pendant le chargement (ou la préparation d'un préréglage), la partie attend. */
    const play = (frame: Frame, dt: number) => {
        if (!view.live()) accumulator = 0;
        else if (!paused && !state.finished) advance(frame, dt);
    };

    /** Direction à la manette (stick gauche et croix), le long de la liste des boutons. */
    const padAxis = (pad: Gamepad) => {
        const button = (i: number) => (pulled(pad, i) ? 1 : 0);
        const x = (pad.axes[0] ?? 0) + button(15) - button(14);
        const y = (pad.axes[1] ?? 0) + button(13) - button(12);
        return Math.abs(x) > Math.abs(y) ? x : y;
    };

    /** Écran de pause à la manette : croix ou stick pour choisir, A pour valider, B pour reprendre. */
    const padDown = new Set<number>();
    let padRepeat = 0;
    const pauseNav = (now: number) => {
        const pad = firstPad();
        if (!pad) return;
        const fresh = (i: number) => pulled(pad, i) && !padDown.has(i);
        const box = shell.book.isOpen ? shell.book.element : pauseBox;
        const items = [...box.querySelectorAll<HTMLElement>('button:not([hidden])')];
        const along = padAxis(pad);
        if (Math.abs(along) < 0.5) padRepeat = 0;
        else if (now >= padRepeat) {
            padRepeat = now + (padRepeat === 0 ? 350 : 140);
            const i = items.indexOf(document.activeElement as HTMLElement);
            items[(i + (along > 0 ? 1 : -1) + items.length) % items.length]?.focus();
            audio.ui('move');
        }
        if (fresh(0)) (document.activeElement as HTMLElement | null)?.click();
        else if (fresh(1) && shell.book.isOpen) shell.book.close();
        else if (fresh(1)) setPaused(false);
        padDown.clear();
        pad.buttons.forEach((_, i) => pulled(pad, i) && padDown.add(i));
    };

    /** Le son de l'image ; la partie finie se tait comme en pause (après le son de l'arrivée). */
    const sound = (dt: number) => {
        const quiet = paused || controlsMenu.isOpen || (state.finished && !events.includes('goal'));
        audio.update(state, rig, events, dt, quiet, view.footfalls());
    };

    const loop = (now: number) => {
        if (!running) return;
        // Limite d'images par seconde : une image de l'écran sur deux (ou plus) est sautée.
        const cap = bindings.video.frameCap;
        if (cap > 0 && now - last < 1000 / cap - 1.5) {
            frameId = requestAnimationFrame(loop);
            return;
        }
        fps.frame(now - last);
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        controls.poll();
        const frame = controls.take();
        menu(frame);
        events.length = 0;
        play(frame, dt);
        if (state.finished && finishBox.hidden) showFinish();
        rumble(events);
        const alpha = accumulator / STEP;
        // Pas d'interpolation à travers une téléportation (réapparition, montée sur un rebord).
        const jumped = Math.hypot(state.x - previous.x, state.y - previous.y, state.z - previous.z) > 0.5;
        const k = jumped ? 1 : alpha;
        pose.x = previous.x + (state.x - previous.x) * k;
        pose.y = previous.y + (state.y - previous.y) * k;
        pose.z = previous.z + (state.z - previous.z) * k;
        view.draw(state, pose, rig, tuning, debug, dt, events);
        hud.update(state, events, dt, paused || controlsMenu.isOpen);
        shell.update(state, events, dt, paused || controlsMenu.isOpen, talkKeys);
        sound(dt);
        if (paused && !controlsMenu.isOpen) pauseNav(now);
        readoutClock += dt;
        if (panel && readoutClock > 0.1) {
            readoutClock = 0;
            panel.readout(
                `${cornerAt(room, state.x).title} · ${MODE_NAMES[state.mode]}${state.jump !== 'none' ? ` · ${JUMP_NAMES[state.jump]}` : ''}\n` +
                    `vitesse ${Math.hypot(state.vx, state.vz).toFixed(1)} (sol) / ${state.vy.toFixed(1)} (vertical) c/s\n` +
                    `position ${state.x.toFixed(1)} ; ${state.y.toFixed(1)} ; ${state.z.toFixed(1)}\n` +
                    `coups portés ${state.hits}`
            );
        }
        frameId = requestAnimationFrame(loop);
    };
    frameId = requestAnimationFrame(loop);
    const onResize = () => view.resize();
    globalThis.addEventListener('resize', onResize);
    canvas.tabIndex = 0;
    canvas.focus();

    return {
        dispose() {
            running = false;
            cancelAnimationFrame(frameId);
            globalThis.removeEventListener('resize', onResize);
            controls.dispose();
            controlsMenu.dispose();
            touch.dispose();
            hud.dispose();
            shell.dispose();
            fps.dispose();
            view.dispose();
            audio.dispose();
            panel?.dispose();
            host.innerHTML = '';
        },
    };
}

const page = document.getElementById('echo2');
if (page) void gpuLimits().then((limits) => mount(page, limits));
