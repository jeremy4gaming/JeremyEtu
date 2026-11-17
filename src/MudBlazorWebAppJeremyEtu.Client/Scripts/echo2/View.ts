// Rendu de la salle d'essai (Canvas 2D) : décor simple et lisible, Brin en capsule aux couleurs validées à l'étape 1
// (tunique terre cuite, feuille verte sur la tête). L'animation viendra à l'étape 3 ; ici seuls l'étirement,
// l'écrasement et la direction du regard aident à lire le mouvement.

import type { Room } from './Room.ts';
import { attackBox, HEIGHT, WIDTH, type SimEvent, type State } from './Sim.ts';
import type { Tuning } from './Tuning.ts';

const VIEW_HEIGHT = 15; // cases visibles en hauteur
const CAMERA = {
    deadZone: 1.2, // cases de liberté de part et d'autre du centre
    lead: 2.5, // avance maximale dans le sens de la course
    leadTime: 1.2, // s pour prendre ou rendre l'avance
    followX: 0.35, // s : temps de rattrapage horizontal hors zone morte
    followY: 0.45, // s : temps de rattrapage vertical vers le sol
    above: 2.5, // le sol est montré 2,5 cases sous le centre
    margin: 2.2, // marge haute et basse avant que la caméra suive un saut
};

const COLORS = {
    skyTop: '#9fd3e6',
    skyLow: '#e9f3e1',
    rock: '#5b4636',
    rockEdge: '#3d2e24',
    grass: '#79b83a',
    plank: '#a8784a',
    mark: 'rgba(40, 30, 20, 0.55)',
    tunic: '#d77042',
    tunicDark: '#7a2e16',
    skin: '#f2c9a0',
    leaf: '#6fae32',
    leafLight: '#b9e36a',
    target: '#e2b04a',
    targetDown: '#8c7a5a',
};

export interface Pose {
    x: number;
    y: number;
}

export interface View {
    /** `events` : tout ce qui s'est passé pendant les pas de simulation de cette image. */
    draw(state: State, pose: Pose, tuning: Tuning, debug: boolean, frameDt: number, events: readonly SimEvent[]): void;
    resize(): void;
    /** Centre de la caméra, en cases (lecture seule, pour le debug). */
    readonly camera: { readonly x: number; readonly y: number };
    dispose(): void;
}

export function createView(canvas: HTMLCanvasElement, room: Room): View {
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    let scale = 48;
    // Caméra calme : zone morte horizontale, avance lente dans le sens d'une course soutenue, hauteur calée
    // sur le dernier sol touché (elle ne suit pas les sauts, sauf pour ne pas perdre Brin par un bord).
    const camera = { x: room.spawn.x, y: room.spawn.y + CAMERA.above, lead: 0, floor: room.spawn.y };
    let squash = 0; // >0 écrasé, <0 étiré
    const trail: { x: number; y: number; mode: string }[] = [];

    const resize = () => {
        const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
        canvas.width = Math.round(canvas.clientWidth * ratio);
        canvas.height = Math.round(canvas.clientHeight * ratio);
        scale = canvas.height / VIEW_HEIGHT;
    };
    resize();

    const sx = (x: number) => (x - camera.x) * scale + canvas.width / 2;
    const sy = (y: number) => canvas.height / 2 - (y - camera.y) * scale;

    const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
    };

    function background() {
        const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
        g.addColorStop(0, COLORS.skyTop);
        g.addColorStop(1, COLORS.skyLow);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // Collines lointaines, en parallaxe, pour sentir la vitesse.
        ctx.fillStyle = 'rgba(120, 170, 120, 0.35)';
        const base = canvas.height * 0.72;
        ctx.beginPath();
        ctx.moveTo(0, canvas.height);
        for (let px = 0; px <= canvas.width; px += 16) {
            const wx = (px + camera.x * scale * 0.3) / scale;
            ctx.lineTo(px, base - (Math.sin(wx * 0.35) * 0.9 + Math.sin(wx * 0.11) * 1.6) * scale);
        }
        ctx.lineTo(canvas.width, canvas.height);
        ctx.fill();
    }

    function solids() {
        for (const s of room.solids) {
            const x = sx(s.x);
            const y = sy(s.y + s.h);
            const w = s.w * scale;
            const h = s.h * scale;
            if (x > canvas.width || x + w < 0 || y > canvas.height || y + h < 0) continue;
            if (s.oneWay) {
                ctx.fillStyle = COLORS.plank;
                roundRect(x, y, w, h, scale * 0.08);
                ctx.fill();
                continue;
            }
            ctx.fillStyle = COLORS.rock;
            ctx.strokeStyle = COLORS.rockEdge;
            ctx.lineWidth = Math.max(1, scale * 0.05);
            roundRect(x, y, w, h, scale * 0.12);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = COLORS.grass;
            roundRect(x - scale * 0.04, y - scale * 0.04, w + scale * 0.08, scale * 0.22, scale * 0.1);
            ctx.fill();
        }
    }

    function marks() {
        ctx.fillStyle = COLORS.mark;
        ctx.font = `600 ${Math.round(scale * 0.38)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        for (const m of room.marks) ctx.fillText(m.text, sx(m.x), sy(m.y) - scale * 0.35);
        ctx.font = `700 ${Math.round(scale * 0.55)}px system-ui, sans-serif`;
        for (const c of room.corners) {
            ctx.fillStyle = 'rgba(40, 30, 20, 0.75)';
            ctx.textAlign = 'left';
            ctx.fillText(c.title, sx(c.x), sy(c.spawnY + 6.2));
            ctx.font = `500 ${Math.round(scale * 0.32)}px system-ui, sans-serif`;
            ctx.fillText(c.hint, sx(c.x), sy(c.spawnY + 5.6));
            ctx.font = `700 ${Math.round(scale * 0.55)}px system-ui, sans-serif`;
        }
    }

    function targets(state: State) {
        for (const t of state.targets) {
            const down = t.down > 0;
            const h = down ? t.h * 0.35 : t.h;
            ctx.fillStyle = t.flash > 0 ? '#ffffff' : down ? COLORS.targetDown : COLORS.target;
            roundRect(sx(t.x), sy(t.y + h), t.w * scale, h * scale, scale * 0.25);
            ctx.fill();
            ctx.strokeStyle = COLORS.rockEdge;
            ctx.lineWidth = Math.max(1, scale * 0.04);
            ctx.stroke();
        }
    }

    function hero(state: State, pose: Pose, tuning: Tuning) {
        const facing = state.facing;
        let w = WIDTH;
        let h = HEIGHT;
        if (state.mode === 'air' || state.mode === 'glide') {
            const stretch = Math.max(-0.18, Math.min(0.18, state.vy / 60));
            w *= 1 - Math.abs(stretch) * 0.6;
            h *= 1 + Math.abs(stretch);
        }
        w *= 1 + squash * 0.35;
        h *= 1 - squash * 0.3;
        const lean = state.mode === 'ground' ? (state.vx / Math.max(1, tuning.runSpeed)) * 0.12 : 0;
        const cx = sx(pose.x);
        const by = sy(pose.y);
        ctx.save();
        ctx.translate(cx, by);
        ctx.rotate(lean);
        const pw = w * scale;
        const ph = h * scale;
        // Corps.
        ctx.fillStyle = COLORS.tunic;
        roundRect(-pw / 2, -ph, pw, ph, pw / 2);
        ctx.fill();
        ctx.fillStyle = COLORS.tunicDark;
        ctx.fillRect(-pw / 2, -ph * 0.38, pw, ph * 0.07);
        // Visage et œil, côté du regard.
        ctx.fillStyle = COLORS.skin;
        ctx.beginPath();
        ctx.ellipse(facing * pw * 0.12, -ph * 0.74, pw * 0.36, ph * 0.15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a1d16';
        ctx.beginPath();
        ctx.ellipse(facing * pw * 0.28, -ph * 0.76, pw * 0.06, ph * 0.045, 0, 0, Math.PI * 2);
        ctx.fill();
        // Feuille-chapeau : ouverte en grand pendant le plané.
        const open = state.mode === 'glide' ? 1 : 0;
        const leafW = pw * (0.75 + open * 1.1);
        const leafY = -ph - scale * (0.06 + open * 0.25);
        ctx.fillStyle = COLORS.leaf;
        ctx.beginPath();
        ctx.moveTo(-facing * leafW, leafY + scale * 0.06);
        ctx.quadraticCurveTo(0, leafY - scale * (0.38 + open * 0.1), facing * leafW * (1.1 - open * 0.1), leafY - scale * 0.22 * (1 - open));
        ctx.quadraticCurveTo(0, leafY + scale * 0.12, -facing * leafW, leafY + scale * 0.06);
        ctx.fill();
        ctx.strokeStyle = COLORS.leafLight;
        ctx.lineWidth = Math.max(1, scale * 0.03);
        ctx.beginPath();
        ctx.moveTo(-facing * leafW * 0.8, leafY + scale * 0.02);
        ctx.quadraticCurveTo(0, leafY - scale * 0.16, facing * leafW * 0.9, leafY - scale * 0.18 * (1 - open));
        ctx.stroke();
        // Mains au rebord.
        if (state.mode === 'hang') {
            ctx.fillStyle = COLORS.skin;
            ctx.beginPath();
            ctx.arc(facing * pw * 0.5, -ph, scale * 0.11, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        // Coup : un arc devant soi.
        if (state.attack > 0) {
            const box = attackBox(state, tuning);
            const progress = 1 - state.attack / Math.max(1e-6, tuning.attackTime);
            ctx.strokeStyle = `rgba(255, 245, 200, ${0.9 - progress * 0.6})`;
            ctx.lineWidth = scale * 0.16;
            ctx.lineCap = 'round';
            ctx.beginPath();
            const ax = sx(pose.x);
            const ay = sy(pose.y + 0.7);
            const r = (box.w + WIDTH / 2) * scale * 0.85;
            const a0 = facing > 0 ? -1.1 : Math.PI + 1.1;
            const sweep = 2.2 * Math.min(1, progress * 1.6 + 0.2);
            ctx.arc(ax, ay, r, a0, a0 + sweep * facing, facing < 0);
            ctx.stroke();
        }
    }

    function debugLayer(state: State, tuning: Tuning) {
        ctx.fillStyle = 'rgba(30, 60, 160, 0.5)';
        for (const p of trail) {
            ctx.beginPath();
            ctx.arc(sx(p.x), sy(p.y), Math.max(1.5, scale * 0.04), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx(state.x - WIDTH / 2), sy(state.y + HEIGHT), WIDTH * scale, HEIGHT * scale);
        if (state.attack > 0) {
            const b = attackBox(state, tuning);
            ctx.strokeStyle = 'rgba(200, 0, 0, 0.8)';
            ctx.strokeRect(sx(b.x), sy(b.y + b.h), b.w * scale, b.h * scale);
        }
        // Repère de la hauteur maximale de saut, depuis le sol courant.
        if (state.mode === 'ground') {
            ctx.strokeStyle = 'rgba(30, 60, 160, 0.35)';
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            const yTop = sy(state.y + tuning.jumpHeight);
            ctx.moveTo(sx(state.x - 2), yTop);
            ctx.lineTo(sx(state.x + 2), yTop);
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }

    function follow(state: State, pose: Pose, dt: number) {
        const ease = (time: number) => 1 - Math.exp(-dt / Math.max(1e-3, time));
        // Avance : seulement quand la course dure (vitesse proche du maximum), prise et rendue lentement.
        const run = state.mode === 'ground' || state.mode === 'glide' ? state.vx : state.vx * 0.5;
        const wanted = Math.abs(run) > 4 ? Math.sign(run) * CAMERA.lead : camera.lead * (Math.abs(run) > 0.5 ? 1 : 0);
        camera.lead += (wanted - camera.lead) * ease(CAMERA.leadTime);
        // Horizontal : la caméra ne bouge que si Brin sort de la zone morte autour du point visé.
        const aim = pose.x + camera.lead;
        const offset = aim - camera.x;
        const excess = Math.abs(offset) > CAMERA.deadZone ? offset - Math.sign(offset) * CAMERA.deadZone : 0;
        camera.x += excess * ease(CAMERA.followX);
        // Vertical : calé sur le sol où Brin se tient (ou sur ses mains au rebord, sur le mur qu'il longe).
        if (state.mode === 'ground' || state.mode === 'hang' || state.mode === 'wall') camera.floor = pose.y;
        camera.y += (camera.floor + CAMERA.above - camera.y) * ease(CAMERA.followY);
        // Sans jamais laisser Brin s'approcher des bords haut et bas.
        const half = VIEW_HEIGHT / 2;
        const low = pose.y - (camera.y - half + CAMERA.margin);
        if (low < 0) camera.y += low;
        const high = pose.y + HEIGHT - (camera.y + half - CAMERA.margin);
        if (high > 0) camera.y += high;
    }

    return {
        camera,
        resize,
        draw(state, pose, tuning, debug, frameDt, events) {
            if (canvas.clientWidth * Math.min(2, globalThis.devicePixelRatio || 1) !== canvas.width) resize();
            follow(state, pose, frameDt);

            for (const e of events) if (e === 'land') squash = Math.min(1, Math.abs(state.landSpeed) / 25);
            squash *= Math.exp(-frameDt * 12);

            trail.push({ x: pose.x, y: pose.y, mode: state.mode });
            if (trail.length > 150) trail.shift();

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            background();
            marks();
            solids();
            targets(state);
            hero(state, pose, tuning);
            if (debug) debugLayer(state, tuning);
        },
        dispose() {
            trail.length = 0;
        },
    };
}
