import * as THREE from 'three/webgpu';
import { canvasTexture, foePainting } from '../Art.ts';
import { createFoeActor } from '../FoeActor.ts';
import type { Level } from '../Simulation.ts';
import { MODELS } from './Assets.ts';
import type { BuildContext } from './Context.ts';
import { context2d } from './Context.ts';
import type { CageView, FoeActorView, FoeView, WispView } from './Types.ts';
import { required } from '../../../shared/required.ts';

type Enemy = Level['enemies'][number];

// Art provisoire : les ennemis récents empruntent le modèle de l'espèce dont ils se rapprochent le plus,
// en attendant leurs propres modèles (tools/blender/foes.py). Leur comportement, lui, est déjà le leur.
const LOOKS_LIKE: Readonly<Record<string, string>> = Object.freeze({
    semeur: 'ronceur',
    bourdon: 'luciole',
    pinceur: 'carapace',
    sauteur: 'luciole',
    nuee: 'luciole',
    givreur: 'tireur',
});

// Les boss de Marées et d'Orage empruntent le modèle du Gardien : une teinte les distingue en attendant leurs modèles.
const BOSS_TINTS: Readonly<Record<string, string>> = Object.freeze({
    'vanne-mere': '#7fd4dc',
    'coeur-orage': '#a8b4ff',
});

function tintActor(ctx: BuildContext, root: THREE.Object3D, colour: string) {
    const tint = new THREE.Color(colour);
    root.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const tinted = (material: THREE.Material) => {
            // Les copies appartiennent au monde : elles sont libérées avec lui.
            const copy = ctx.ownMaterial(material.clone()) as THREE.Material & { color?: THREE.Color };
            copy.color?.multiply(tint);
            return copy;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tinted) : tinted(mesh.material);
    });
}

// Plane width, height and the offset of its centre above the enemy's feet, per kind.
const FOE_SPRITES: Readonly<Record<string, readonly [number, number, number]>> = Object.freeze({
    ronceur: [1.48, 1.73, 0.71],
    carapace: [1.58, 1.9, 0.86],
    tireur: [1.6, 1.92, 0.88],
    luciole: [1.4, 1.4, 0.45],
    gardien: [3.5, 4.2, 2.05],
});

export function animWisp(visual: WispView, x: number, y: number, time: number, reducedMotion: boolean) {
    visual.wings.forEach((wing, index) => {
        wing.rotation.z =
            (index === 0 ? 1 : -1) * (0.5 + Math.sin(time * 26 + visual.seed) * (reducedMotion ? 0.1 : 0.45));
    });
    visual.group.position.set(x, y + (reducedMotion ? 0 : Math.sin(time * 3.1 + visual.seed) * 0.06), 3.6);
}

export function buildCreatures(ctx: BuildContext, level: Level) {
    const alertMap = ctx.ownMap(alertTexture());
    const foeTexture = createFoeTextures(ctx);
    const cageKit = {
        bars: ctx.ownMaterial(new THREE.MeshStandardMaterial({ color: '#4a3826', roughness: 0.9 })),
        glow: ctx.basic('#ffe9a8', {
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        }),
    };
    const foes: FoeView[] = [];
    const actors: FoeActorView[] = [];
    const wispIds = new Set<string>();
    for (const foe of level.enemies) {
        if (foe.kind === 'wisp') {
            wispIds.add(foe.id);
            foes.push(addWispFoe(ctx, alertMap, foe));
        } else if (foe.kind === 'cage') {
            foes.push(addCageFoe(ctx, alertMap, foe, cageKit));
        } else {
            foes.push(addSpriteFoe(ctx, alertMap, foe, foeTexture, actors));
        }
    }
    return { foes, actors, wispIds };
}

export function buildWispView(ctx: BuildContext, foe: { x: number; y: number }, parent: THREE.Object3D): WispView {
    // Freed wisps: a glowing mint mote with two fluttering wings, code-built like the cages.
    const group = new THREE.Group();
    group.position.set(foe.x, foe.y, 3.6);
    group.userData['dynamic'] = true;
    const body = ctx.mesh(
        ctx.sphere,
        ctx.basic('#d8ffe9', { transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }),
        0,
        0.3,
        0,
        0.18,
        0.24,
        0.18,
        group
    );
    body.userData['dynamic'] = true;
    const wings: THREE.Mesh[] = [];
    for (const side of [-1, 1]) {
        const wing = ctx.mesh(
            ctx.plane,
            ctx.basic('#eafff3', { transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
            side * 0.2,
            0.42,
            0,
            0.3,
            0.2,
            1,
            group
        );
        wing.userData['dynamic'] = true;
        wings.push(wing);
    }
    parent.add(group);
    return { group, wings, seed: foe.x * 1.7 };
}

function alertTexture() {
    const image = document.createElement('canvas');
    image.width = 64;
    image.height = 64;
    const context = context2d(image);
    context.fillStyle = '#e8624f';
    context.beginPath();
    context.arc(32, 32, 27, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#fff1c9';
    context.lineWidth = 4;
    context.stroke();
    context.fillStyle = '#fff1c9';
    context.fillRect(28, 13, 8, 24);
    context.beginPath();
    context.arc(32, 46, 5, 0, Math.PI * 2);
    context.fill();
    return canvasTexture(image);
}

function createFoeTextures(ctx: BuildContext) {
    const textures = new Map<string, THREE.Texture>();
    return (kind: string, pose = 'idle') => {
        const key = `${kind}/${pose}`;
        let cached = textures.get(key);
        if (!cached) {
            cached = ctx.ownMap(foePainting(kind, pose));
            textures.set(key, cached);
        }
        return cached;
    };
}

function addAlert(ctx: BuildContext, alertMap: THREE.Texture, x: number, y: number): THREE.Mesh {
    const alert = ctx.mesh(
        ctx.plane,
        ctx.basic('#ffffff', { map: alertMap, transparent: true, depthWrite: false }),
        x,
        y,
        4.4,
        0.7,
        0.7,
        1
    );
    alert.userData['dynamic'] = true;
    alert.visible = false;
    return alert;
}

function addWispFoe(ctx: BuildContext, alertMap: THREE.Texture, foe: Enemy): FoeView {
    const wisp = buildWispView(ctx, foe, ctx.root);
    const alert = addAlert(ctx, alertMap, foe.x, foe.y + 1);
    return {
        id: foe.id,
        kind: 'wisp',
        object: wisp.group,
        material: null,
        alert,
        poses: null,
        width: 0.5,
        height: 0.6,
        lift: 0.3,
        wisp,
    };
}

type CageKit = { bars: THREE.Material; glow: THREE.Material };

// Bramble cage with three captive light-motes: code-built, animated in render (bob + sway).
function addCageFoe(ctx: BuildContext, alertMap: THREE.Texture, foe: Enemy, kit: CageKit): FoeView {
    const cage = buildCageView(ctx, foe, kit);
    const alert = addAlert(ctx, alertMap, foe.x, foe.y + 2.1);
    return {
        id: foe.id,
        kind: 'cage',
        object: cage.group,
        material: null,
        alert,
        poses: null,
        width: 1.2,
        height: 1.7,
        lift: 0.85,
        cage,
    };
}

function buildCageView(ctx: BuildContext, foe: { x: number; y: number }, kit: CageKit): CageView {
    const group = new THREE.Group();
    group.position.set(foe.x, foe.y, 3.6);
    group.userData['dynamic'] = true;
    for (let bar = 0; bar < 6; bar++) {
        const angle = (bar / 6) * Math.PI * 2;
        const post = ctx.mesh(
            ctx.box,
            kit.bars,
            Math.cos(angle) * 0.5,
            0.85,
            Math.sin(angle) * 0.5,
            0.09,
            1.7,
            0.09,
            group
        );
        post.rotation.y = -angle;
    }
    for (const y of [0.08, 1.62])
        ctx.mesh(
            ctx.geometry('cage-ring', () => new THREE.TorusGeometry(0.55, 0.07, 6, 20)),
            kit.bars,
            0,
            y,
            0,
            1,
            1,
            1,
            group
        ).rotation.x = Math.PI / 2;
    const motes: THREE.Mesh[] = [];
    for (let mote = 0; mote < 3; mote++) {
        const dot = ctx.mesh(ctx.sphere, kit.glow, 0, 0.85, 0, 0.16, 0.22, 0.16, group);
        dot.userData['dynamic'] = true;
        motes.push(dot);
    }
    ctx.root.add(group);
    return { group, motes, seed: foe.x };
}

function addSpriteFoe(
    ctx: BuildContext,
    alertMap: THREE.Texture,
    foe: Enemy,
    foeTexture: (kind: string, pose?: string) => THREE.Texture,
    actors: FoeActorView[]
): FoeView {
    const look = LOOKS_LIKE[foe.kind] ?? foe.kind;
    const [width, height, lift] = FOE_SPRITES[look] ?? required(FOE_SPRITES['ronceur'], 'FOE_SPRITES.ronceur');
    const model = MODELS[look];
    const actor = model ? createFoeActor(look, model) : null;
    if (actor) {
        const tint = foe.script ? BOSS_TINTS[foe.script] : undefined;
        if (tint) tintActor(ctx, actor.root, tint);
        ctx.root.add(actor.root);
        actors.push(actor);
    }
    const idle = actor ? null : foeTexture(look);
    const material = actor
        ? null
        : ctx.ownMaterial(
              new THREE.MeshBasicMaterial({
                  map: idle,
                  transparent: true,
                  alphaTest: 0.04,
                  depthWrite: false,
                  toneMapped: false,
              })
          );
    const object = actor
        ? actor.root
        : ctx.mesh(ctx.plane, material as THREE.MeshBasicMaterial, foe.x, foe.y + lift, 3.6, width, height, 1);
    object.userData['dynamic'] = true;
    const alert = addAlert(ctx, alertMap, foe.x, foe.y + height + 0.4);
    const poses =
        !actor && foe.kind === 'gardien'
            ? { idle, raise: foeTexture('gardien', 'raise'), stun: foeTexture('gardien', 'stun') }
            : null;
    return { id: foe.id, kind: look, object, material, alert, poses, width, height, lift, actor };
}
