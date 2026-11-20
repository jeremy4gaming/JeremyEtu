// Rendu 3D de la salle d'essai (Three.js, WebGL). Brin est encore une capsule aux couleurs validées à l'étape 1
// (tunique terre cuite, visage, feuille verte qui s'ouvre en plané) ; son vrai modèle animé viendra à l'étape 3.
// L'ombre portée juste sous lui (comme dans les grands jeux de plateforme 3D) sert à juger les sauts.

import * as THREE from 'three';
import { wrap, type Rig } from './Camera.ts';
import { createEffects } from './Effects.ts';
import { loadHero, type HeroModel } from './Hero.ts';
import type { Room, Solid } from './Room.ts';
import { attackSphere, groundBelow, HEIGHT, RADIUS, type SimEvent, type State } from './Sim.ts';
import { QUALITY, type Video } from './Bindings.ts';
import type { Tuning } from './Tuning.ts';

const COLORS = {
    sky: 0x9fd3e6,
    fog: 0xcfe6e4,
    grass: 0x7cbf45,
    soil: 0x8a6440,
    rock: 0xb9a68c,
    rockTop: 0x93c25a,
    wood: 0xb07c4c,
    tunic: 0xd77042,
    tunicDark: 0x7a2e16,
    skin: 0xf2c9a0,
    eye: 0x2a1d16,
    leaf: 0x6fae32,
    target: 0xe2b04a,
    trail: 0x2f5fd0,
};

export interface Pose {
    x: number;
    y: number;
    z: number;
}

export interface View {
    draw(
        state: State,
        pose: Pose,
        rig: Rig,
        tuning: Tuning,
        debug: boolean,
        frameDt: number,
        events: readonly SimEvent[]
    ): void;
    resize(): void;
    /** Réglages d'affichage : finesse, ombres, particules, champ de vision. */
    applyVideo(video: Video): void;
    dispose(): void;
}

function label(text: string, size: number, color = '#2b2118', background = 'rgba(250, 246, 236, 0.85)'): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const font = `700 64px system-ui, sans-serif`;
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width) + 48;
    canvas.width = width;
    canvas.height = 96;
    ctx.font = font;
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, 96, 28);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 24, 50);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
    sprite.scale.set((size * width) / 96, size, 1);
    return sprite;
}

function solidMesh(solid: Solid, materials: Record<string, THREE.Material[]>): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(solid.w, solid.h, solid.d);
    const mesh = new THREE.Mesh(geometry, materials[solid.kind ?? 'rock']);
    mesh.position.set(solid.x + solid.w / 2, solid.y + solid.h / 2, solid.z + solid.d / 2);
    mesh.castShadow = solid.kind !== 'ground';
    mesh.receiveShadow = true;
    return mesh;
}

function makeHero(): { root: THREE.Group; body: THREE.Group; leaf: THREE.Mesh } {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const mat = (color: number, roughness = 0.7) => new THREE.MeshStandardMaterial({ color, roughness });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(RADIUS, HEIGHT - RADIUS * 2, 8, 20), mat(COLORS.tunic));
    torso.position.y = HEIGHT / 2;
    torso.castShadow = true;
    body.add(torso);
    const belt = new THREE.Mesh(
        new THREE.CylinderGeometry(RADIUS * 1.02, RADIUS * 1.02, 0.09, 24),
        mat(COLORS.tunicDark)
    );
    belt.position.y = HEIGHT * 0.42;
    body.add(belt);
    const face = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 0.82, 24, 16), mat(COLORS.skin, 0.6));
    face.scale.set(1, 0.8, 0.6);
    face.position.set(0, HEIGHT * 0.74, RADIUS * 0.55);
    body.add(face);
    for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), mat(COLORS.eye, 0.3));
        eye.scale.set(0.8, 1.3, 0.6);
        eye.position.set(side * 0.11, HEIGHT * 0.76, RADIUS * 0.98);
        body.add(eye);
    }
    // Feuille-chapeau : une ellipse bombée, pointe vers l'avant.
    const leafGeometry = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const leaf = new THREE.Mesh(
        leafGeometry,
        new THREE.MeshStandardMaterial({ color: COLORS.leaf, roughness: 0.5, side: THREE.DoubleSide })
    );
    leaf.scale.set(RADIUS * 1.25, 0.12, RADIUS * 1.6);
    leaf.position.set(0, HEIGHT - 0.04, RADIUS * 0.1);
    leaf.castShadow = true;
    body.add(leaf);
    // Pivot au centre du corps (pour les saltos et le plongeon) : les pièces sont décalées d'une demi-hauteur.
    for (const part of body.children) part.position.y -= HEIGHT / 2;
    body.position.y = HEIGHT / 2;
    return { root, body, leaf };
}

/** `modelUrl` : le vrai Brin (brin.glb) ; tant qu'il charge, ou s'il manque, une capsule le remplace. */
export function createView(canvas: HTMLCanvasElement, room: Room, modelUrl?: string): View {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.sky);
    scene.fog = new THREE.Fog(COLORS.fog, 40, 120);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

    scene.add(new THREE.HemisphereLight(0xe8f4ff, 0x5a4a32, 1.4));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 90;
    sun.shadow.bias = -0.0004;
    scene.add(sun, sun.target);

    const std = (color: number, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
    // Ordre des faces d'une boîte : +x, -x, +y, -y, +z, -z ; le dessus est herbeux.
    const faces = (side: number, top: number) => [std(side), std(side), std(top), std(side), std(side), std(side)];
    const materials: Record<string, THREE.Material[]> = {
        ground: faces(COLORS.soil, COLORS.grass),
        rock: faces(COLORS.rock, COLORS.rockTop),
        wood: faces(COLORS.wood, COLORS.wood),
    };
    const world = new THREE.Group();
    for (const solid of room.solids) world.add(solidMesh(solid, materials));
    for (const mark of room.marks) {
        const sprite = label(mark.text, 0.6);
        sprite.position.set(mark.x, mark.y, mark.z);
        world.add(sprite);
    }
    for (const c of room.corners) {
        const title = label(c.title, 1.1, '#fffaf0', 'rgba(122, 46, 22, 0.85)');
        title.position.set(c.x + 3, c.y + 4.2, c.z - 4);
        const hint = label(c.hint, 0.55);
        hint.position.set(c.x + 3, c.y + 3.3, c.z - 4);
        world.add(title, hint);
    }
    scene.add(world);

    const dummies = room.targets.map((t) => {
        const g = new THREE.Group();
        const m = std(COLORS.target, 0.6);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(t.radius * 0.8, t.radius, t.height * 0.7, 20), m);
        trunk.position.y = t.height * 0.35;
        const head = new THREE.Mesh(new THREE.SphereGeometry(t.radius * 0.75, 20, 12), m);
        head.position.y = t.height * 0.82;
        trunk.castShadow = head.castShadow = true;
        g.add(trunk, head);
        g.position.set(t.x, t.y, t.z);
        scene.add(g);
        return { group: g, material: m };
    });

    // Éclats (cristaux dorés) et souvenirs (orbes lumineux) : ils tournent et flottent ; ramassés, ils montent en
    // rétrécissant puis disparaissent.
    const shardGeometry = new THREE.OctahedronGeometry(0.15);
    shardGeometry.scale(1, 1.45, 1);
    const shardMaterial = new THREE.MeshStandardMaterial({
        color: 0xffd36a,
        emissive: 0xffa82e,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.2,
    });
    const memoryMaterial = new THREE.MeshStandardMaterial({
        color: 0xdff4ff,
        emissive: 0x8fd6ff,
        emissiveIntensity: 1.1,
        roughness: 0.2,
    });
    const haloMaterial = new THREE.MeshBasicMaterial({
        color: 0xbfe8ff,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const pickups = (room.pickups ?? []).map((p, i) => {
        const g = new THREE.Group();
        if (p.kind === 'shard') {
            const m = new THREE.Mesh(shardGeometry, shardMaterial);
            m.castShadow = true;
            g.add(m);
        } else {
            const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), memoryMaterial);
            const halo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 14), haloMaterial);
            core.castShadow = true;
            g.add(core, halo);
        }
        g.position.set(p.x, p.y, p.z);
        scene.add(g);
        return { group: g, y: p.y, phase: i * 0.7, gone: 0 };
    });
    let clock = 0;

    const hero = makeHero();
    scene.add(hero.root);
    let model: HeroModel | null = null;
    let disposed = false;
    if (modelUrl) {
        loadHero(modelUrl).then(
            (loaded) => {
                if (disposed) return loaded.dispose();
                model = loaded;
                for (const part of hero.body.children) part.visible = false; // la capsule s'efface
                hero.body.add(loaded.object);
            },
            (error: unknown) => console.warn('Brin : modèle introuvable, la capsule reste.', error)
        );
    }
    const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(RADIUS * 1.1, 32),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);
    // Arc du coup : un tore ouvert à plat ; le groupe tourne autour de la verticale pour le centrer devant Brin.
    const SWEEP = Math.PI * 1.2;
    const swipeArc = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.08, 8, 32, SWEEP),
        new THREE.MeshBasicMaterial({ color: 0xfff5c8, transparent: true, opacity: 0.8 })
    );
    swipeArc.rotation.x = -Math.PI / 2; // (cos a, sin a, 0) devient (cos a, 0, -sin a)
    const swipe = new THREE.Group();
    swipe.add(swipeArc);
    scene.add(swipe);
    const arcMiddle = Math.atan2(Math.cos(SWEEP / 2), -Math.sin(SWEEP / 2)); // direction du milieu de l'arc (angle de regard)

    const trailMax = 240;
    const trailPositions = new Float32Array(trailMax * 3);
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trail = new THREE.Points(trailGeometry, new THREE.PointsMaterial({ color: COLORS.trail, size: 0.09 }));
    trail.frustumCulled = false;
    scene.add(trail);
    let trailCount = 0;
    let squash = 0;
    /** Inclinaison dans les virages (roulis) et selon l'accélération (tangage), lissées ; dernier cap et vitesse. */
    const attitude = { bank: 0, lean: 0, yaw: Number.NaN, speed: 0 };
    /** Temps depuis le dernier décollage (élan : écrasement bref, puis étirement). */
    let takeoff = 1;
    const effects = createEffects(scene);

    const resize = () => {
        const w = canvas.clientWidth || 1;
        const h = canvas.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        effects.resize(h * renderer.getPixelRatio(), camera.fov);
    };
    resize();

    /**
     * Comme Odyssey : penché vers l'intérieur des virages (jusqu'à 20°, selon l'accélération latérale), en avant quand
     * il accélère, en arrière quand il ralentit. Mesuré sur le cap affiché, d'une image à l'autre, puis lissé.
     */
    function updateAttitude(state: State, dt: number) {
        const speed = Math.hypot(state.vx, state.vz);
        const turnRate = Number.isNaN(attitude.yaw) || dt <= 0 ? 0 : wrap(state.yaw - attitude.yaw) / dt;
        const accel = dt > 0 ? (speed - attitude.speed) / dt : 0;
        attitude.yaw = state.yaw;
        attitude.speed = speed;
        const grounded = state.mode === 'ground';
        const airborne = state.mode === 'air' || state.mode === 'glide';
        const sway = grounded ? 1 : airborne ? 0.5 : 0;
        const MAX_BANK = (20 * Math.PI) / 180;
        // Tourner à gauche (cap qui augmente) penche à gauche : roulis négatif dans le repère de Brin.
        const bank = -Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan((speed * turnRate) / 28))) * sway;
        const lean = grounded ? Math.max(-0.14, Math.min(0.14, accel / 70)) : 0;
        const ease = 1 - Math.exp(-dt * 9);
        attitude.bank += (bank - attitude.bank) * ease;
        attitude.lean += (lean - attitude.lean) * ease;
    }

    /** Attitude du corps selon l'état : penché, couché, en toupie, en salto. */
    function pose3(state: State, tuning: Tuning) {
        const speed = Math.hypot(state.vx, state.vz);
        const turnFor = (seconds: number) => Math.min(1, state.modeTime / seconds) * Math.PI * 2;
        let pitch = 0;
        let roll = 0;
        let twist = 0;
        // Avec le vrai modèle, l'animation porte déjà l'essentiel de l'attitude : on n'ajoute qu'un complément.
        const k = model ? 0.4 : 1;
        switch (state.mode) {
            case 'ground':
                pitch = (speed / tuning.runSpeed) * 0.12 * k;
                break;
            case 'brake':
                pitch = -0.35 * k;
                break;
            case 'slide':
            case 'dive':
                pitch = model ? 1.15 : 1.35;
                break;
            case 'pound':
                if (state.modeTime < tuning.poundHang) twist = turnFor(tuning.poundHang);
                break;
            default:
                break;
        }
        // Virages et accélérations : rotation autour des pieds (ils restent au sol), par-dessus l'attitude de l'état.
        const bank = attitude.bank;
        const lean = attitude.lean * k;
        hero.body.rotation.set(pitch + lean, twist, roll + bank);
        hero.body.position.x = -(HEIGHT / 2) * Math.sin(bank);
        hero.body.position.z = (HEIGHT / 2) * Math.sin(lean);
    }

    /** Écrasement et étirement du corps : réception, élan du décollage, vitesse verticale, accroupi (capsule). */
    function bodyScale(state: State): { sx: number; sy: number } {
        let sx = 1 + squash * 0.35;
        let sy = 1 - squash * 0.3;
        if (state.mode === 'air' || state.mode === 'glide') {
            const stretch = Math.min(0.15, Math.abs(state.vy) / 70);
            sx *= 1 - stretch * 0.6;
            sy *= 1 + stretch;
        }
        // Élan du décollage : écrasé pendant 1/20 s (les jambes poussent), puis étiré, et ça retombe vite. Le saut
        // part tout de suite (aucun retard sur l'appui) : l'élan n'est que visuel.
        const after = takeoff - 0.05;
        const pop = after < 0 ? -0.7 * (1 - takeoff / 0.05) : Math.min(1, after / 0.03) * Math.exp(-after * 10);
        if (takeoff < 0.5) {
            sx *= 1 - pop * 0.16;
            sy *= 1 + pop * 0.24;
        }
        if (!model && (state.mode === 'crouch' || state.mode === 'poundLand')) {
            sx *= 1.15;
            sy *= 0.62;
        }
        if (model) {
            // L'animation porte les poses : écrasement et étirement restent discrets (mais visibles).
            sx = 1 + (sx - 1) * 0.65;
            sy = 1 + (sy - 1) * 0.65;
        }
        return { sx, sy };
    }

    function updateHero(state: State, pose: Pose, tuning: Tuning, events: readonly SimEvent[], dt: number) {
        for (const e of events) {
            if (e === 'land') squash = Math.min(1, Math.abs(state.landSpeed) / 22);
            if (e === 'jump' || e === 'wallJump') takeoff = 0;
        }
        squash *= Math.exp(-dt * 12);
        takeoff += dt;
        hero.root.position.set(pose.x, pose.y, pose.z);
        hero.root.rotation.y = state.yaw;
        const { sx, sy } = bodyScale(state);
        hero.body.scale.set(sx, sy, sx);
        // Couché (plongeon, glissade), le centre du corps descend près du sol.
        const lying = state.mode === 'slide' || state.mode === 'dive' ? 0.5 : 1;
        hero.body.position.y = (HEIGHT / 2) * sy * lying;
        updateAttitude(state, dt);
        pose3(state, tuning);
        if (model) model.update(state, tuning, events, dt);
        else {
            const open = state.mode === 'glide' ? 1 : 0;
            hero.leaf.scale.set(RADIUS * (1.25 + open * 1.4), 0.12 + open * 0.1, RADIUS * (1.6 + open * 0.8));
            hero.leaf.position.y = HEIGHT - 0.04 + open * 0.25;
        }

        const floor = groundBelow(room, pose.x, pose.z, pose.y + 0.05);
        shadow.visible = Number.isFinite(floor);
        if (shadow.visible) {
            const height = pose.y - floor;
            shadow.position.set(pose.x, floor + 0.02, pose.z);
            const s = Math.max(0.45, 1 - height * 0.05);
            shadow.scale.set(s, s, s);
            (shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.15, 0.4 - height * 0.02);
        }

        swipe.visible = state.attack > 0;
        if (swipe.visible) {
            const hit = attackSphere(state, tuning);
            const progress = 1 - state.attack / Math.max(1e-6, tuning.attackTime);
            swipe.position.set(pose.x, hit.y, pose.z);
            swipe.scale.setScalar(hit.r + RADIUS);
            swipe.rotation.y = state.yaw - arcMiddle + (progress - 0.5) * 0.9;
            (swipeArc.material as THREE.MeshBasicMaterial).opacity = 0.85 - progress * 0.6;
        }
    }

    return {
        resize,
        applyVideo(video) {
            const q = QUALITY[video.quality];
            renderer.setPixelRatio(Math.min(q.pixelRatio, globalThis.devicePixelRatio || 1) * video.scale);
            sun.castShadow = q.shadows > 0;
            if (q.shadows > 0 && sun.shadow.mapSize.x !== q.shadows) {
                sun.shadow.mapSize.set(q.shadows, q.shadows);
                sun.shadow.map?.dispose();
                sun.shadow.map = null; // recréée à la bonne taille au prochain rendu
            }
            camera.fov = video.fov;
            effects.setDensity(video.effects ? q.particles : 0);
            resize();
        },
        draw(state, pose, rig, tuning, debug, frameDt, events) {
            if (canvas.clientWidth !== renderer.domElement.width / renderer.getPixelRatio()) resize();
            updateHero(state, pose, tuning, events, frameDt);
            effects.update(state, pose.x, pose.y, pose.z, events, tuning, frameDt);
            clock += frameDt;
            pickups.forEach((p, i) => {
                if (state.taken[i]) p.gone = Math.min(1, p.gone + frameDt / 0.25);
                else p.gone = 0;
                p.group.visible = p.gone < 1;
                if (!p.group.visible) return;
                p.group.rotation.y = clock * 2 + p.phase;
                p.group.position.y = p.y + Math.sin(clock * 2.4 + p.phase) * 0.08 + p.gone * 0.6;
                p.group.scale.setScalar(1 - p.gone * 0.9);
            });
            state.targets.forEach((t, i) => {
                const d = dummies[i];
                if (!d) return;
                d.group.scale.y = t.down > 0 ? 0.35 : 1;
                d.material.emissive.setHex(t.flash > 0 ? 0xffffff : 0x000000);
            });
            // Le soleil suit Brin pour que son ombre reste nette. Il vient de derrière la caméra, en hauteur : vu par
            // le joueur, Brin est éclairé pareil à gauche et à droite (de dos en plané, aucune moitié dans l'ombre).
            const viewX = rig.look.x - rig.eye.x;
            const viewZ = rig.look.z - rig.eye.z;
            const viewLength = Math.hypot(viewX, viewZ) || 1;
            sun.position.set(pose.x - (viewX / viewLength) * 18, pose.y + 30, pose.z - (viewZ / viewLength) * 18);
            sun.target.position.set(pose.x, pose.y, pose.z);
            trail.visible = debug;
            if (debug) {
                trailPositions.copyWithin(0, 3);
                trailPositions.set([pose.x, pose.y + 0.05, pose.z], (trailMax - 1) * 3);
                trailCount = Math.min(trailMax, trailCount + 1);
                trailGeometry.setDrawRange(trailMax - trailCount, trailCount);
                trailGeometry.attributes['position']!.needsUpdate = true;
            }
            camera.position.set(rig.eye.x, rig.eye.y, rig.eye.z);
            camera.lookAt(rig.look.x, rig.look.y, rig.look.z);
            renderer.render(scene, camera);
        },
        dispose() {
            disposed = true;
            model?.dispose();
            effects.dispose();
            renderer.dispose();
            scene.traverse((o) => {
                if (o instanceof THREE.Mesh || o instanceof THREE.Sprite || o instanceof THREE.Points) {
                    o.geometry.dispose();
                    const m = o.material as THREE.Material | THREE.Material[];
                    for (const material of Array.isArray(m) ? m : [m]) {
                        (material as THREE.SpriteMaterial).map?.dispose();
                        material.dispose();
                    }
                }
            });
        },
    };
}
