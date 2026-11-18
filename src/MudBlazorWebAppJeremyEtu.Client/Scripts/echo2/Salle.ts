// Salle d'essai 3D d'Echo v2 (étape 2 : la palette de mouvements et la caméra). Page : wwwroot/echo2/index.html ;
// ?debug ouvre le panneau de réglages. La simulation avance par pas fixes de 1/120 s ; l'image interpole la position
// entre les deux derniers pas ; la caméra est mise à jour à chaque image.

import { createRig, moveBasis, snapRig, updateRig } from './Camera.ts';
import { createDebugPanel, loadTuning, type DebugPanel } from './DebugPanel.ts';
import { createControls, type Frame } from './Input.ts';
import { buildRoom, cornerAt, type Corner } from './Room.ts';
import { createState, STEP, step, type Intent, type SimEvent } from './Sim.ts';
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
    double: '2ᵉ saut',
    triple: '3ᵉ saut',
    long: 'saut en longueur',
    back: 'salto arrière',
    side: 'salto latéral',
    pound: 'saut rebondi',
    wall: 'saut au mur',
    ledge: 'saut du rebord',
} as const;

export function mount(host: HTMLElement) {
    const query = new URL(globalThis.location.href).searchParams;
    const debug = query.has('debug');
    host.classList.add('e2-host');
    host.innerHTML = `
        <canvas class="e2-canvas" aria-label="Salle d’essai 3D d’Echo : Brin, ses mouvements, un coin par verbe"></canvas>
        <p class="e2-help"><b>Manette</b> : stick gauche courir · stick droit caméra · A / Croix sauter (tenir : plus haut,
        puis planer) · gâchettes s’accroupir · X / Carré frapper · L1 / LB recentrer · Start pause · Select recommencer<br />
        <b>Clavier</b> : ZQSD / WASD courir · cliquer pour la caméra à la souris (flèches sinon) · Espace sauter · Maj ou E
        s’accroupir · clic, J ou X frapper · C recentrer · Échap pause · R recommencer<br />
        <b>Acrobaties</b> : resauter à la réception (×3) · accroupi en courant + saut : longueur · accroupi + saut : salto
        arrière · demi-tour + saut : salto latéral · accroupi en l’air : attaque plongeante (saut à l’impact : rebond),
        puis frappe : plongeon · rebord : pousser vers lui, le longer, sauter</p>
        <div class="e2-pause" hidden><strong>Pause</strong><span>Échap, P ou Start pour reprendre</span></div>`;
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    const pauseBox = host.querySelector('.e2-pause') as HTMLElement;
    const room = buildRoom();
    const tuning = loadTuning();
    const state = createState(room);
    const rig = createRig(state, tuning);
    const controls = createControls(globalThis.window, canvas);
    const view = createView(canvas, room);
    const previous = { x: state.x, y: state.y, z: state.z };
    const events: SimEvent[] = [];
    let paused = false;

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
    const intentOf = (frame: Frame, first: boolean): Intent => {
        const b = moveBasis(rig);
        return {
            moveX: b.rightX * frame.moveX + b.forwardX * frame.moveY,
            moveZ: b.rightZ * frame.moveX + b.forwardZ * frame.moveY,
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
        if (frame.pause) {
            paused = !paused;
            pauseBox.hidden = !paused;
            if (paused && controls.mouseCaptured) document.exitPointerLock();
        }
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
            view.dispose();
            panel?.dispose();
            host.innerHTML = '';
        },
    };
}

const page = document.getElementById('echo2');
if (page) mount(page);
