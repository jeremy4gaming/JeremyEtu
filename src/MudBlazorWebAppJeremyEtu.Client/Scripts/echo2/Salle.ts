// Salle d'essai 3D d'Echo v2 (étape 2 : la palette de mouvements et la caméra). Page : wwwroot/echo2/index.html ;
// ?debug ouvre le panneau de réglages. La simulation avance par pas fixes de 1/120 s ; l'image interpole la position
// entre les deux derniers pas ; la caméra est mise à jour à chaque image.

import { actionButtons, actionKeys, helpLines, loadBindings } from './Bindings.ts';
import { createRig, createSteering, snapRig, updateRig } from './Camera.ts';
import { createControlsMenu } from './ControlsMenu.ts';
import { createDebugPanel, loadTuning, type DebugPanel } from './DebugPanel.ts';
import { createHud } from './Hud.ts';
import { createControls, firstPad, pulled, type Frame } from './Input.ts';
import { buildRoom, cornerAt, type Corner } from './Room.ts';
import { createState, STEP, step, type Intent, type SimEvent } from './Sim.ts';
import { MAX_HEALTH } from './Types.ts';
import { createTouch } from './Touch.ts';
import { createView } from './View.ts';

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

export function mount(host: HTMLElement) {
    const query = new URL(globalThis.location.href).searchParams;
    const debug = query.has('debug');
    host.classList.add('e2-host');
    host.innerHTML = `
        <canvas class="e2-canvas" aria-label="Salle d’essai 3D d’Echo : Brin, ses mouvements, un coin par verbe"></canvas>
        <button type="button" class="e2-open-menu" aria-haspopup="dialog"${debug ? '' : ' hidden'}>Commandes</button>
        <p class="e2-help"${debug ? '' : ' hidden'}><b>Manette</b> : <span data-help="pad"></span><br />
        <b>Clavier</b> : <span data-help="keyboard"></span><br />
        <b>Acrobaties</b> : un seul saut, le saut classique (gardé : plus haut, puis plané) · accroupi en l’air :
        attaque plongeante, puis frappe : plongeon · rebord : pousser vers lui, le longer, sauter</p>
        <p class="e2-hint" data-help="hint" hidden></p>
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
                    <button type="button" data-act="menu">Commandes</button>
                    <button type="button" data-act="restart">Recommencer le coin</button>
                </nav>
                <p class="e2-pause-keys" data-help="resume"></p>
            </div>
        </div>`;
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    const pauseBox = host.querySelector('.e2-pause') as HTMLElement;
    const room = buildRoom();
    const tuning = loadTuning();
    const state = createState(room);
    const rig = createRig(state, tuning);
    const bindings = loadBindings();
    const controls = createControls(globalThis.window, canvas, bindings);
    const help = host.querySelector('.e2-help') as HTMLElement;
    let layout: ReadonlyMap<string, string> | undefined;
    const showHelp = () => {
        const lines = helpLines(bindings, layout);
        (host.querySelector('[data-help="pad"]') as HTMLElement).textContent = lines.pad;
        (host.querySelector('[data-help="keyboard"]') as HTMLElement).textContent = lines.keyboard;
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
    const touch = createTouch(host, bindings, (on) => {
        help.hidden = on || !debug; // sur écran tactile, les boutons parlent d'eux-mêmes
    });
    const totalMemories = (room.pickups ?? []).filter((p) => p.kind === 'memory').length;
    const hud = createHud(host, totalMemories);
    // Un rappel discret au lancement (clavier ou manette), qui s'efface tout seul.
    const hint = host.querySelector('[data-help="hint"]') as HTMLElement;
    if (!debug && !touch.visible) {
        hint.textContent = `${actionKeys(bindings, 'pause', layout)} · ${actionButtons(bindings, 'pause')} : pause et commandes`;
        hint.hidden = false;
        setTimeout(() => hint.classList.add('e2-hint-out'), 6000);
    }
    controls.setTouch(touch);
    const view = createView(canvas, room, new URL('../models/echo2/brin.glb', globalThis.location.href).href);
    const previous = { x: state.x, y: state.y, z: state.z };
    const events: SimEvent[] = [];
    let paused = false;
    const fill = (key: string, text: string) => {
        (pauseBox.querySelector(`[data-pause="${key}"]`) as HTMLElement).textContent = text;
    };
    const setPaused = (on: boolean) => {
        const opening = on && !paused;
        paused = on;
        pauseBox.hidden = !on;
        if (on && controls.mouseCaptured) document.exitPointerLock();
        if (!opening) return;
        fill('corner', cornerAt(room, state.x).title);
        fill('shards', String(state.shards));
        fill('memories', `${state.memories} / ${totalMemories}`);
        fill('health', `${state.health} / ${MAX_HEALTH}`);
        (pauseBox.querySelector('[data-act="resume"]') as HTMLElement).focus({ preventScroll: true });
    };
    // Menu des commandes : il met le jeu en pause, et le rend tel qu'il était à sa fermeture.
    let pausedBeforeMenu = false;
    const controlsMenu = createControlsMenu(host, bindings, {
        onChange() {
            controls.refresh();
            touch.refresh();
            showHelp();
        },
        onClose() {
            controls.enabled = true;
            setPaused(pausedBeforeMenu);
            canvas.focus();
        },
    });
    const openMenu = () => {
        if (controlsMenu.isOpen) return;
        pausedBeforeMenu = paused;
        controls.enabled = false;
        setPaused(true);
        controlsMenu.open(touch.visible ? 'touch' : controls.device === 'pad' ? 'pad' : 'keyboard');
    };
    host.querySelector('.e2-open-menu')?.addEventListener('click', openMenu);
    pauseBox.addEventListener('click', (e) => {
        const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset['act'];
        if (act === 'resume') setPaused(false);
        else if (act === 'menu') openMenu();
        else if (act === 'restart') {
            goTo(cornerAt(room, state.x));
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
    let panel: DebugPanel | null = null;
    if (debug) {
        panel = createDebugPanel(host, tuning, room.corners, goTo);
        Object.assign(globalThis, { __echo2: { state, tuning, room, rig } });
    }

    /** Le stick gauche (repère de l'écran) devient une direction dans le monde, vue depuis la caméra. */
    const steering = createSteering();
    const intentOf = (frame: Frame, first: boolean): Intent => {
        const move = steering.world(rig, frame.moveX, frame.moveY);
        return {
            moveX: move.x,
            moveZ: move.z,
            jumpPressed: first && frame.jumpPressed,
            jumpHeld: frame.jumpHeld,
            attackPressed: first && frame.attackPressed,
            crouchPressed: first && frame.crouchPressed,
            crouchHeld: frame.crouchHeld,
        };
    };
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
            Object.assign(previous, { x: state.x, y: state.y, z: state.z });
            const first = steps === 0;
            step(state, room, intentOf(frame, first), tuning);
            events.push(...state.events);
            accumulator -= STEP;
            steps += 1;
        }
        return steps;
    };

    const menu = (frame: Frame) => {
        if (frame.pause) setPaused(!paused);
        if (frame.restart) goTo(cornerAt(room, state.x));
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
        const camera = {
            stickX: frame.camX,
            stickY: frame.camY,
            mouseX: frame.mouseX,
            mouseY: frame.mouseY,
            recenter: frame.recenter,
        };
        updateRig(rig, state, camera, tuning, dt);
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
        const items = [...pauseBox.querySelectorAll<HTMLElement>('button')];
        const along = padAxis(pad);
        if (Math.abs(along) < 0.5) padRepeat = 0;
        else if (now >= padRepeat) {
            padRepeat = now + (padRepeat === 0 ? 350 : 140);
            const i = items.indexOf(document.activeElement as HTMLElement);
            items[(i + (along > 0 ? 1 : -1) + items.length) % items.length]?.focus();
        }
        if (fresh(0)) (document.activeElement as HTMLElement | null)?.click();
        else if (fresh(1)) setPaused(false);
        padDown.clear();
        pad.buttons.forEach((_, i) => pulled(pad, i) && padDown.add(i));
    };

    const loop = (now: number) => {
        if (!running) return;
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        controls.poll();
        const frame = controls.take();
        menu(frame);
        events.length = 0;
        if (!paused) advance(frame, dt);
        rumble(events);
        const alpha = accumulator / STEP;
        // Pas d'interpolation à travers une téléportation (réapparition, montée sur un rebord).
        const jumped = Math.hypot(state.x - previous.x, state.y - previous.y, state.z - previous.z) > 0.5;
        const pose = jumped
            ? { x: state.x, y: state.y, z: state.z }
            : {
                  x: previous.x + (state.x - previous.x) * alpha,
                  y: previous.y + (state.y - previous.y) * alpha,
                  z: previous.z + (state.z - previous.z) * alpha,
              };
        view.draw(state, pose, rig, tuning, debug, dt, events);
        hud.update(state, events, dt, paused || controlsMenu.isOpen);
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
            view.dispose();
            panel?.dispose();
            host.innerHTML = '';
        },
    };
}

const page = document.getElementById('echo2');
if (page) mount(page);
