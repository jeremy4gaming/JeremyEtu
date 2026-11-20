// Le vrai Brin à l'écran (étape 3) : le modèle validé à l'étape 1 (wwwroot/models/echo2/brin.glb, exporté par
// tools/blender/brin_export.py) et ses animations, choisies par Animation.ts et enchaînées en fondu. Les coups et
// les réceptions se jouent par-dessus la pose de base ; la feuille-chapeau s'ouvre en grand pendant le plané.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCape } from './Cape.ts';
import { createHeldLeaf } from './Leaf.ts';
import { createMirrorPose } from './Mirror.ts';
import { CLIPS, LAND_TIME, LOCOMOTION, poseFor, samePose, STRIKE_TIME, strikeClip, type Pose } from './Animation.ts';
import { cyclesPerSecond, gaitWeights, measureGait } from './Gait.ts';
import { createFootLock } from './FootLock.ts';
import { aim, twoBone } from './IK.ts';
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
    clip: string;
    left: number;
    kind: 'strike' | 'land';
}

interface Track {
    action: THREE.AnimationAction;
    weight: number;
    target: number;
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

    // Mélangeur de la pose de base : chaque animation a un poids qui glisse vers sa cible (fondu linéaire) ; les poids
    // sont ramenés à une somme de 1. Au sol, repos, marche et course sont mélangés selon la vitesse ; marche et course
    // sont calées sur une même phase de pas, avancée selon la distance parcourue (pieds qui ne glissent pas).
    const tracks = new Map<string, Track>();
    const track = (name: string): Track => {
        let t = tracks.get(name);
        if (!t) {
            const clip = clips.get(name);
            if (!clip) throw new Error(`animation absente de brin.glb : ${name}`);
            const a = mixer.clipAction(clip);
            a.play();
            a.setEffectiveWeight(0);
            t = { action: a, weight: 0, target: 0 };
            tracks.set(name, t);
        }
        return t;
    };
    const gaits = {
        walk: measureGait(model, clips.get(CLIPS.walk)!),
        run: measureGait(model, clips.get(CLIPS.run)!),
    };
    let fade = 0.15;
    let phase = 0;
    const feet = createFootLock(model); // au repos, comme la feuille
    let walking = 0;

    /** (Re)lance une animation comme le veut la pose : en boucle, une fois, ou figée à l'instant `at`. */
    const begin = (name: string, play: Pose['play'], at: number, speed: number) => {
        const a = track(name).action;
        a.reset();
        a.setLoop(play === 'loop' ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        a.clampWhenFinished = play !== 'loop';
        a.time = a.getClip().duration * at;
        a.timeScale = play === 'hold' ? 0 : speed;
        a.play();
    };

    const setBase = (p: Pose) => {
        if (samePose(current, p)) {
            if (p.play === 'loop' && p.clip !== LOCOMOTION) track(p.clip).action.timeScale = p.speed;
            return;
        }
        fade = p.fade;
        if (p.clip === LOCOMOTION) {
            if (current?.clip !== LOCOMOTION) {
                begin(CLIPS.idle, 'loop', 0, 1);
                begin(CLIPS.walk, 'hold', 0, 0); // temps imposé par la phase de pas
                begin(CLIPS.run, 'hold', 0, 0);
            }
        } else begin(p.clip, p.play, p.at, p.speed);
        current = p;
    };

    const play = (kind: Overlay['kind'], clip: string, time: number) => {
        const duration = track(clip).action.getClip().duration;
        begin(clip, 'once', 0, duration / time);
        overlay = { clip, left: time, kind };
        fade = 0.05;
    };

    /** Coups et réceptions par-dessus la pose de base, puis retour à la pose de base en fondu. */
    const layer = (state: State, tuning: Tuning, events: readonly SimEvent[]) => {
        const still = state.mode === 'ground' && Math.hypot(state.vx, state.vz) < 1;
        if (events.includes('attack')) play('strike', strikeClip(state), STRIKE_TIME);
        else if (events.includes('land') && still && !overlay) play('land', CLIPS.land, LAND_TIME);
        setBase(poseFor(state, tuning));
    };

    /** Poids cibles, fondus, et phase de pas de la locomotion. */
    /** Fin du coup ou de la réception par-dessus la pose de base. */
    const endOverlay = (state: State, dt: number) => {
        if (!overlay) return;
        overlay.left -= dt;
        const still = state.mode === 'ground' && Math.hypot(state.vx, state.vz) < 1;
        if (overlay.left <= 0 || (overlay.kind === 'land' && !still)) {
            overlay = null;
            fade = 0.12;
        }
    };

    /** Poids voulus pour chaque animation : le coup en cours, sinon la locomotion mélangée, sinon la pose. */
    const targetsFor = (speed: number) => {
        const targets = new Map<string, number>();
        if (overlay) targets.set(overlay.clip, 1);
        else if (current?.clip === LOCOMOTION) {
            const w = gaitWeights(speed);
            targets.set(CLIPS.idle, w.idle);
            targets.set(CLIPS.walk, w.walk);
            targets.set(CLIPS.run, w.run);
        } else if (current) targets.set(current.clip, 1);
        return targets;
    };

    const blend = (state: State, dt: number) => {
        endOverlay(state, dt);
        const speed = Math.hypot(state.vx, state.vz);
        const targets = targetsFor(speed);
        const step = dt / Math.max(1e-3, fade);
        let sum = 0;
        for (const [name, t] of tracks) {
            t.target = targets.get(name) ?? 0;
            t.weight += Math.max(-step, Math.min(step, t.target - t.weight));
            sum += t.weight;
        }
        for (const t of tracks.values()) t.action.setEffectiveWeight(sum > 1e-6 ? t.weight / sum : 0);
        // Phase de pas : la distance d'un cycle suit le mélange marche / course réellement affiché.
        const walk = tracks.get(CLIPS.walk);
        const run = tracks.get(CLIPS.run);
        if (!walk || !run) return;
        const share = walk.weight + run.weight > 1e-6 ? run.weight / (walk.weight + run.weight) : 0;
        walking = sum > 1e-6 ? (walk.weight + run.weight) / sum : 0;
        phase = (phase + cyclesPerSecond(speed / MODEL_SCALE, gaits.walk, gaits.run, share) * dt) % 1;
        walk.action.time = ((phase + gaits.walk.contact) % 1) * gaits.walk.duration;
        run.action.time = ((phase + gaits.run.contact) % 1) * gaits.run.duration;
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
                // Coude plié vers l'extérieur et vers le bas (repère du modèle).
                const pole = new THREE.Vector3(side === 'l' ? 1 : -1, -1, -0.3).transformDirection(model.matrixWorld);
                twoBone(upper, lower, hand, grip, pole, weight);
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
            layer(state, tuning, events);
            blend(state, dt);
            mirror.restore();
            mixer.update(dt);
            // En plané, Brin est vu de dos, bras et feuille écartés : sa pose est rendue symétrique (en fondu).
            symmetric += ((state.mode === 'glide' ? 1 : 0) - symmetric) * (1 - Math.exp(-dt * 12));
            mirror.apply(symmetric);
            model.updateMatrixWorld(true);
            feet?.update(Math.hypot(state.vx, state.vz) / MODEL_SCALE, overlay ? 0 : walking, dt);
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
