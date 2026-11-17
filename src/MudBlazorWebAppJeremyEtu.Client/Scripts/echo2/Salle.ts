// Salle d'essai d'Echo v2 (étape 2 : la palette de mouvements). Page : wwwroot/echo2/index.html ;
// ?debug ouvre le panneau de réglages. La simulation avance par pas fixes de 1/120 s ; l'image interpole
// la position entre les deux derniers pas.

import { createDebugPanel, loadTuning, type DebugPanel } from './DebugPanel.ts';
import { createControls } from './Input.ts';
import { buildRoom, cornerAt } from './Room.ts';
import { createState, STEP, step, type SimEvent } from './Sim.ts';
import { createView } from './View.ts';

const MODE_NAMES = { ground: 'au sol', air: 'en l’air', glide: 'plané', wall: 'contre le mur', hang: 'suspendu' } as const;

export function mount(host: HTMLElement) {
    const query = new URL(globalThis.location.href).searchParams;
    const debug = query.has('debug');
    host.classList.add('e2-host');
    host.innerHTML = `
        <canvas class="e2-canvas" aria-label="Salle d’essai d’Echo : Brin, ses mouvements, un coin par verbe"></canvas>
        <p class="e2-help">Courir : ← → (ou Q D / A D) · Sauter : Espace ou K (tenir pour monter plus haut) ·
        Planer : rappuyer en l’air et tenir · Frapper : J ou X · Rebord : ↑ monter, ↓ lâcher · Manette : A saute, X frappe</p>`;
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    const room = buildRoom();
    const tuning = loadTuning();
    const state = createState(room);
    const controls = createControls();
    const view = createView(canvas, room);
    let panel: DebugPanel | null = null;
    if (debug) {
        panel = createDebugPanel(host, tuning, room.corners, (corner) => {
            state.x = corner.x + 1;
            state.y = corner.spawnY;
            state.vx = 0;
            state.vy = 0;
            state.mode = 'ground';
            previous.x = state.x;
            previous.y = state.y;
        });
        Object.assign(globalThis, { __echo2: { state, tuning, room, camera: view.camera } });
    }

    const previous = { x: state.x, y: state.y };
    const events: SimEvent[] = [];
    let accumulator = 0;
    let last = performance.now();
    let frame = 0;
    let readoutClock = 0;
    let running = true;

    const loop = (now: number) => {
        if (!running) return;
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        accumulator += dt;
        controls.poll();
        events.length = 0;
        let steps = 0;
        while (accumulator >= STEP && steps < 24) {
            previous.x = state.x;
            previous.y = state.y;
            step(state, room, controls.take(), tuning);
            events.push(...state.events);
            accumulator -= STEP;
            steps += 1;
        }
        const alpha = accumulator / STEP;
        // Pas d'interpolation à travers une téléportation (réapparition, montée sur un rebord).
        const jumped = Math.hypot(state.x - previous.x, state.y - previous.y) > 0.5;
        const pose = jumped
            ? { x: state.x, y: state.y }
            : { x: previous.x + (state.x - previous.x) * alpha, y: previous.y + (state.y - previous.y) * alpha };
        view.draw(state, pose, tuning, debug, dt, events);
        readoutClock += dt;
        if (panel && readoutClock > 0.1) {
            readoutClock = 0;
            panel.readout(
                `${cornerAt(room, state.x).title} · ${MODE_NAMES[state.mode]}\n` +
                    `vitesse ${state.vx.toFixed(1)} / ${state.vy.toFixed(1)} c/s\n` +
                    `position ${state.x.toFixed(1)} ; ${state.y.toFixed(1)}\n` +
                    `coups portés ${state.hits}`
            );
        }
        frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    const onResize = () => view.resize();
    globalThis.addEventListener('resize', onResize);
    canvas.tabIndex = 0;
    canvas.focus();

    return {
        dispose() {
            running = false;
            cancelAnimationFrame(frame);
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
