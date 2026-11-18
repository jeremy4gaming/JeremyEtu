// Le vrai Brin à l'écran (étape 3) : le modèle validé à l'étape 1 (wwwroot/models/echo2/brin.glb, exporté par
// tools/blender/brin_export.py) et ses animations, choisies par Animation.ts et enchaînées en fondu. Les coups et
// les réceptions se jouent par-dessus la pose de base ; la feuille-chapeau s'ouvre en grand pendant le plané.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCape } from './Cape.ts';
import { createHeldLeaf } from './Leaf.ts';
import { createMirrorPose } from './Mirror.ts';
import { LAND_TIME, poseFor, samePose, STRIKE_TIME, strikeClip, type Pose } from './Animation.ts';
import type { Tuning } from './Tuning.ts';
import { HEIGHT, type SimEvent, type State } from './Types.ts';

/** Le modèle mesure 2,15 unités (sans la feuille) ; Brin, 1,4 case. */
const MODEL_SCALE = HEIGHT / 2.15;

/**
 * Bras levés au rebord (s'y tenir) ; au plané, les mains vont aux bords de la feuille tenue au-dessus de la tête.
 * Le pack n'a pas ces poses : on oriente les os du bras après l'animation, en fondu. Directions dans le repère du
 * modèle : x à gauche de Brin, y en haut, z devant.
 */
const ARMS_UP: Record<'l' | 'r', THREE.Vector3> = {
    l: new THREE.Vector3(0.28, 1, 0.12).normalize(),
    r: new THREE.Vector3(-0.28, 1, 0.12).normalize(),
};

/** Oriente `bone` pour que le segment vers `child` pointe vers `to` (direction dans le monde), avec le poids `weight`. */
function aim(bone: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3, weight: number): void {
    const a = bone.getWorldPosition(new THREE.Vector3());
    const from = child.getWorldPosition(new THREE.Vector3()).sub(a).normalize();
    const target = from.clone().lerp(to, weight).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(from, target);
    const world = bone.getWorldQuaternion(new THREE.Quaternion());
    const parent = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)));
    bone.updateMatrixWorld(true);
}

export interface HeroModel {
    /** À placer dans le pivot du corps (centre à mi-hauteur). */
    readonly object: THREE.Object3D;
    /** Pour les tests : distance (unités du monde) entre chaque main et le bord de feuille qu'elle doit tenir. */
    gripGap(): { l: number; r: number } | null;
    /** Pour les tests : les deux points de la feuille que tiennent les mains (monde). */
    gripPoints(): { l: THREE.Vector3; r: THREE.Vector3 } | null;
    update(state: State, tuning: Tuning, events: readonly SimEvent[], dt: number): void;
    dispose(): void;
}

interface Overlay {
    action: THREE.AnimationAction;
    left: number;
    kind: 'strike' | 'land';
}

export async function loadHero(url: string): Promise<HeroModel> {
    return heroFrom(await new GLTFLoader().loadAsync(url));
}

/** Brin à partir du modèle déjà chargé (séparé du chargement pour être testable sous Node). */
export function heroFrom(gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }): HeroModel {
    const model = gltf.scene;
    model.scale.setScalar(MODEL_SCALE);
    model.position.y = -HEIGHT / 2;
    model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
            o.castShadow = true;
            o.frustumCulled = false; // maillages animés : leur boîte de repos ne suit pas les poses
            const materials = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of materials) if (m instanceof THREE.MeshStandardMaterial) m.metalness = 0;
        }
    });
    const holder = new THREE.Group();
    holder.add(model);
    const capeMesh = model.getObjectByName('Rogue_Cape');
    const cape = capeMesh instanceof THREE.Mesh ? createCape(capeMesh) : null;
    const leaf = createHeldLeaf(model);
    const mirror = createMirrorPose(model); // à créer au repos, comme la feuille
    let symmetric = 0;

    const mixer = new THREE.AnimationMixer(model);
    const clips = new Map(gltf.animations.map((c) => [c.name, c]));
    let current: Pose | null = null;
    let base: THREE.AnimationAction | null = null;
    let overlay: Overlay | null = null;
    let open = 0;
    let armsUp = 0;
    const arms = (['l', 'r'] as const).map((side) => ({
        side,
        // Le chargeur glTF retire les points des noms de nœuds (« upperarm.l » devient « upperarml »).
        upper: model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(`upperarm.${side}`)),
        lower: model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(`lowerarm.${side}`)),
        wrist: model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(`wrist.${side}`)),
        hand: model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(`hand.${side}`)),
    }));

    const action = (name: string) => {
        const clip = clips.get(name);
        if (!clip) throw new Error(`animation absente de brin.glb : ${name}`);
        return mixer.clipAction(clip);
    };

    const start = (p: Pose, from: THREE.AnimationAction | null) => {
        const next = action(p.clip);
        const duration = next.getClip().duration;
        next.reset();
        next.enabled = true;
        next.setLoop(p.play === 'loop' ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        next.clampWhenFinished = p.play !== 'loop';
        next.time = duration * p.at;
        next.timeScale = p.play === 'hold' ? 0 : p.speed;
        if (from && from !== next) next.crossFadeFrom(from, p.fade, false);
        else next.fadeIn(p.fade);
        next.play();
        return next;
    };

    const setBase = (p: Pose) => {
        if (samePose(current, p) && base) {
            if (p.play === 'loop') base.timeScale = p.speed; // cadence de la course selon la vitesse
            return;
        }
        base = start(p, overlay ? overlay.action : base);
        current = p;
    };

    const play = (kind: Overlay['kind'], clip: string, time: number, from: THREE.AnimationAction | null) => {
        const a = action(clip);
        const duration = a.getClip().duration;
        a.reset();
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        a.timeScale = duration / time;
        if (from && from !== a) a.crossFadeFrom(from, 0.05, false);
        a.play();
        overlay = { action: a, left: time, kind };
    };

    /** Coups et réceptions par-dessus la pose de base, puis retour à la pose de base en fondu. */
    const layer = (state: State, tuning: Tuning, events: readonly SimEvent[], dt: number) => {
        const still = state.mode === 'ground' && Math.hypot(state.vx, state.vz) < 1;
        if (events.includes('attack')) play('strike', strikeClip(state), STRIKE_TIME, overlay?.action ?? base);
        else if (events.includes('land') && still && !overlay) play('land', 'Jump_Land', LAND_TIME, base);
        if (!overlay) {
            setBase(poseFor(state, tuning));
            return;
        }
        overlay.left -= dt;
        if (overlay.left <= 0 || (overlay.kind === 'land' && !still)) {
            current = null; // reprendre la pose de base en fondu depuis le coup
            setBase(poseFor(state, tuning));
            overlay = null;
        }
    };

    /**
     * Cinématique inverse à deux os : place le coude (plié vers l'extérieur et vers le bas) pour que le poing tombe
     * exactement sur `target`, quelle que soit la distance de l'épaule (la pose d'origine n'est pas symétrique).
     */
    const reach = (
        upper: THREE.Object3D,
        lower: THREE.Object3D,
        hand: THREE.Object3D,
        target: THREE.Vector3,
        side: 'l' | 'r',
        weight: number
    ) => {
        const s = upper.getWorldPosition(new THREE.Vector3());
        const e = lower.getWorldPosition(new THREE.Vector3());
        const h = hand.getWorldPosition(new THREE.Vector3());
        const a = s.distanceTo(e);
        const b = e.distanceTo(h);
        const toTarget = target.clone().sub(s);
        const d = Math.min(Math.max(toTarget.length(), Math.abs(a - b) + 1e-3), a + b - 1e-3);
        const dir = toTarget.normalize();
        // Le coude part vers l'extérieur et vers le bas (repère du modèle), perpendiculairement à l'épaule → poing.
        const pole = new THREE.Vector3(side === 'l' ? 1 : -1, -1, -0.3).transformDirection(model.matrixWorld);
        const bendAxis = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
        const cosA = (a * a + d * d - b * b) / (2 * a * d);
        const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
        const elbow = s
            .clone()
            .addScaledVector(dir, a * cosA)
            .addScaledVector(bendAxis, a * sinA);
        aim(upper, lower, elbow.sub(s).normalize(), weight);
        const elbowNow = lower.getWorldPosition(new THREE.Vector3());
        aim(lower, hand, target.clone().sub(elbowNow).normalize(), weight);
    };

    /** Plané : la feuille passe de la tête aux mains ; rebord : bras levés. Par-dessus l'animation. */
    const holdLeaf = (state: State, dt: number) => {
        const ease = 1 - Math.exp(-dt * 12);
        open += ((state.mode === 'glide' ? 1 : 0) - open) * ease;
        armsUp += ((state.mode === 'hang' ? 1 : 0) - armsUp) * ease;
        leaf?.update(open);
        const weight = Math.max(open, armsUp);
        if (weight <= 0.01) return;
        for (const { side, upper, lower, wrist, hand } of arms) {
            if (!upper || !lower || !wrist) continue;
            const grip = leaf && open > armsUp ? leaf.grip(side) : null;
            if (grip && hand) {
                reach(upper, lower, hand, grip, side, weight);
                continue;
            }
            const up = ARMS_UP[side].clone().transformDirection(model.matrixWorld);
            aim(upper, lower, up, weight);
            aim(lower, wrist, up, weight);
        }
    };

    return {
        object: holder,
        gripPoints() {
            return leaf ? { l: leaf.grip('l'), r: leaf.grip('r') } : null;
        },
        gripGap() {
            if (!leaf) return null;
            const gap = (side: 'l' | 'r') => {
                const hand = arms.find((a) => a.side === side)?.hand;
                return hand ? hand.getWorldPosition(new THREE.Vector3()).distanceTo(leaf.grip(side)) : Infinity;
            };
            return { l: gap('l'), r: gap('r') };
        },
        update(state, tuning, events, dt) {
            layer(state, tuning, events, dt);
            mirror.restore();
            mixer.update(dt);
            // En plané, Brin est vu de dos, bras et feuille écartés : sa pose est rendue symétrique (en fondu).
            symmetric += ((state.mode === 'glide' ? 1 : 0) - symmetric) * (1 - Math.exp(-dt * 12));
            mirror.apply(symmetric);
            model.updateMatrixWorld(true);
            holdLeaf(state, dt);
            cape?.update(state, dt);
        },
        dispose() {
            mixer.stopAllAction();
            model.traverse((o) => {
                if (o instanceof THREE.Mesh) {
                    o.geometry.dispose();
                    const materials = Array.isArray(o.material) ? o.material : [o.material];
                    for (const m of materials) {
                        (m as THREE.MeshStandardMaterial).map?.dispose();
                        m.dispose();
                    }
                }
            });
        },
    };
}
