// Rendu 3D (Three.js, WebGPU ; repli WebGL 2 automatique sur les navigateurs sans WebGPU) : Brin (vrai modèle, ou capsule tant qu'il charge), la salle d'essai en boîtes colorées
// ou un niveau habillé (Dressing.ts). L'ombre portée juste sous Brin sert à juger les sauts.

import * as THREE from 'three/webgpu';
import { bindRenderer, disposeAssets } from './Assets.ts';
import { createShake, kickShake, updateShake, wrap, type Rig } from './Camera.ts';
import { makeHero } from './Capsule.ts';
import { watchGpuLoss } from '../shared/GpuLoss.ts';
import { dressLevel } from './Dressing.ts';
import { createPickups } from './PickupView.ts';
import { setMaterialQuality } from './Materials.ts';
import { createPost } from './Post.ts';
import { createSunShadows } from './Shadows.ts';
import { SUN_DIRECTION } from './Sky.ts';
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
    /** Pieds de Brin posés au sol depuis le début (-1 tant que le modèle n'est pas chargé) : le son des pas. */
    footfalls(): number;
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

/** Écrasement et étirement du corps (réutilisé à chaque image). */
const scale = { sx: 1, sy: 1 };

/** Force du tremblement de caméra pour un événement : grande chute, attaque plongeante, coup reçu. */
function impact(e: SimEvent, state: State): number {
    if (e === 'poundLand') return 0.55;
    if (e === 'hurt') return 0.5;
    if (e === 'land') return Math.max(0, Math.min(0.5, (-state.landSpeed - 16) / 24));
    return 0;
}

/** Préférence du système « réduire les animations » : pas de tremblement. */
const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Rendu des tons : « Neutral » (Khronos PBR Neutral), comparé sur la forêt à ACES (verts qui tirent vers le jaune,
 * ombres bouchées) et AgX (verts délavés, image terne) : il garde la couleur des matières et des verts francs, et le ciel
 * HDR reste doux. `?tons=aces|agx|neutre` permet de comparer.
 */
function toneMapping(): THREE.ToneMapping {
    const wanted = new URLSearchParams(globalThis.location?.search ?? '').get('tons');
    if (wanted === 'aces') return THREE.ACESFilmicToneMapping;
    if (wanted === 'agx') return THREE.AgXToneMapping;
    return THREE.NeutralToneMapping;
}

/** `modelUrl` : le vrai Brin (brin.glb) ; tant qu'il charge, ou s'il manque, une capsule le remplace. */
export function createView(canvas: HTMLCanvasElement, room: Room, modelUrl?: string): View {
    // Pas d'anticrénelage matériel : la chaîne de post-traitement le fait (SMAA), sur l'image finale.
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    watchGpuLoss(renderer);
    // Le GPU s'initialise en asynchrone : rien n'est dessiné avant (l'environnement du ciel en dépend aussi).
    let ready = false;
    const gpu = renderer.init().then(() => {
        ready = true;
    });
    bindRenderer(renderer, gpu); // modèles et textures compressés (Assets.ts)
    renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = toneMapping();
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.sky);
    scene.fog = new THREE.Fog(COLORS.fog, 40, 120);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

    const themed = !!room.theme;
    const hemisphere = new THREE.HemisphereLight(0xe8f4ff, 0x5a4a32, 1.4);
    scene.add(hemisphere);
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    sun.shadow.bias = -0.0004;
    scene.add(sun, sun.target);
    // Ombres en cascade (Shadows.ts), réglées par le préréglage. Dans un niveau, le soleil reste là où le ciel le
    // montre (ombres stables quand la caméra tourne) ; dans la salle d'essai, il suit la caméra (voir draw).
    const shadows = createSunShadows(sun);
    shadows.setQuality('high');
    if (themed) sun.position.copy(SUN_DIRECTION).multiplyScalar(50);
    const shake = createShake();
    let shakeScale = 1;

    const std = (color: number, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
    // Ordre des faces d'une boîte : +x, -x, +y, -y, +z, -z ; le dessus est herbeux.
    const faces = (side: number, top: number) => [std(side), std(side), std(top), std(side), std(side), std(side)];
    const materials: Record<string, THREE.Material[]> = {
        ground: faces(COLORS.soil, COLORS.grass),
        rock: faces(COLORS.rock, COLORS.rockTop),
        wood: faces(COLORS.wood, COLORS.wood),
    };
    const world = new THREE.Group();
    if (!themed) for (const solid of room.solids) world.add(solidMesh(solid, materials));
    for (const mark of themed ? [] : room.marks) {
        const sprite = label(mark.text, 0.6);
        sprite.position.set(mark.x, mark.y, mark.z);
        world.add(sprite);
    }
    for (const c of themed ? [] : room.corners) {
        const title = label(c.title, 1.1, '#fffaf0', 'rgba(122, 46, 22, 0.85)');
        title.position.set(c.x + 3, c.y + 4.2, c.z - 4);
        const hint = label(c.hint, 0.55);
        hint.position.set(c.x + 3, c.y + 3.3, c.z - 4);
        world.add(title, hint);
    }
    scene.add(world);

    // Niveau à thème (forêt) : ciel, terrain organique, végétation, eau, ambiance et post-traitement.
    const level = themed ? dressLevel(scene, room, renderer, gpu, hemisphere, sun) : null;
    const post = createPost(renderer, scene, camera);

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

    // Éclats, éclats de rosée et souvenirs : PickupView.ts.
    const pickups = createPickups(scene, room);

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
    const trail = new THREE.Line(trailGeometry, new THREE.LineBasicMaterial({ color: COLORS.trail }));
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
        post.setSize(w, h, renderer.getPixelRatio());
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
    function bodyScale(state: State): typeof scale {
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
        scale.sx = sx;
        scale.sy = sy;
        return scale;
    }

    function updateHero(state: State, pose: Pose, tuning: Tuning, events: readonly SimEvent[], dt: number) {
        for (const e of events) {
            if (e === 'land') squash = Math.min(1, Math.abs(state.landSpeed) / 22);
            if (e === 'jump' || e === 'wallJump') takeoff = 0;
            kickShake(shake, impact(e, state));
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
        footfalls: () => model?.footfalls() ?? -1,
        applyVideo(video) {
            const q = QUALITY[video.quality];
            renderer.setPixelRatio(Math.min(q.pixelRatio, globalThis.devicePixelRatio || 1) * video.scale);
            shadows.setQuality(video.quality);
            setMaterialQuality(video.quality);
            shakeScale = video.shake && !reducedMotion() ? 1 : 0;
            camera.fov = video.fov;
            effects.setDensity(video.effects ? q.particles : 0);
            level?.setQuality(video.quality);
            post.setQuality(video.quality);
            resize();
        },
        draw(state, pose, rig, tuning, debug, frameDt, events) {
            if (!ready || disposed) return;
            if (canvas.clientWidth !== renderer.domElement.width / renderer.getPixelRatio()) resize();
            updateHero(state, pose, tuning, events, frameDt);
            effects.setEye(rig.eye.x, rig.eye.y, rig.eye.z);
            effects.update(state, pose.x, pose.y, pose.z, events, tuning, frameDt);
            level?.update(state, pose, rig, events, frameDt);
            pickups.update(state, frameDt);
            for (let i = 0; i < dummies.length; i += 1) {
                const t = state.targets[i];
                const d = dummies[i]!;
                if (!t) continue;
                d.group.scale.y = t.down > 0 ? 0.35 : 1;
                d.material.emissive.setHex(t.flash > 0 ? 0xffffff : 0x000000);
            }
            // Le soleil suit Brin pour que son ombre reste nette. Il vient de derrière la caméra, en hauteur : vu par
            // le joueur, Brin est éclairé pareil à gauche et à droite (de dos en plané, aucune moitié dans l'ombre).
            if (!themed) {
                const viewX = rig.look.x - rig.eye.x;
                const viewZ = rig.look.z - rig.eye.z;
                const viewLength = Math.hypot(viewX, viewZ) || 1;
                sun.position.set(pose.x - (viewX / viewLength) * 18, pose.y + 30, pose.z - (viewZ / viewLength) * 18);
                sun.target.position.set(pose.x, pose.y, pose.z);
            }
            shadows.update();
            trail.visible = debug;
            if (debug) {
                trailPositions.copyWithin(0, 3);
                trailPositions[(trailMax - 1) * 3] = pose.x;
                trailPositions[(trailMax - 1) * 3 + 1] = pose.y + 0.05;
                trailPositions[(trailMax - 1) * 3 + 2] = pose.z;
                trailCount = Math.min(trailMax, trailCount + 1);
                trailGeometry.setDrawRange(trailMax - trailCount, trailCount);
                trailGeometry.attributes['position']!.needsUpdate = true;
            }
            camera.position.set(rig.eye.x, rig.eye.y, rig.eye.z);
            camera.lookAt(rig.look.x, rig.look.y, rig.look.z);
            // Tremblement à l'impact, dans le plan de l'écran (Camera.ts).
            updateShake(shake, frameDt, shakeScale);
            if (shake.trauma > 0) {
                camera.translateX(shake.x);
                camera.translateY(shake.y);
                camera.rotateZ(shake.roll);
            }
            post.render();
        },
        dispose() {
            disposed = true;
            model?.dispose();
            effects.dispose();
            level?.dispose();
            pickups.dispose();
            shadows.dispose();
            post.dispose();
            disposeAssets();
            void renderer.dispose();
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
