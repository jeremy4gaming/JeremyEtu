// Poses construites par-dessus les animations du pack, qui n'a ni marche accroupie, ni suspension, ni montée :
// - accroupi : la marche (ou le repos), bassin baissé, buste penché, tête relevée ; les jambes se plient par
//   cinématique inverse pour garder les pieds là où l'animation les pose (au sol, sans glisser) ;
// - suspendu : Brin regarde par-dessus le rebord, mains posées sur le dessus, poitrine contre la paroi, jambes qui
//   pendent et se balancent un peu (sa grosse tête et ses bras courts ne permettent pas de pendre bras tendus) ;
// - montée : les mains restent posées sur le rebord pendant que le corps monte, passe au-dessus en se penchant,
//   puis pousse sur les bras ; le corps rejoint en continu la place où la simulation le pose à la fin.
// Tout se calcule dans le monde, après l'animation, et s'efface en fondu.

import * as THREE from 'three/webgpu';
import { twoBone } from './IK.ts';
import { HANG_DROP } from './Collide.ts';
import { RADIUS, type State } from './Types.ts';

/** Buste et bassin accroupis (monde, cases et radians). */
const CROUCH_DROP = 0.075;
const CROUCH_LEAN = 0.32;
/**
 * Suspendu : épaules juste sous le dessus du rebord (la tête passe au-dessus, sans entrer dans la paroi), en retrait
 * de la paroi ; mains posées sur le dessus, avant-bras à plat.
 */
const SHOULDER_BELOW = 0.03;
const SHOULDER_BACK = 0.2;
const HAND_IN = 0.1;
const HAND_SPREAD = 0.23;

const q = new THREE.Quaternion();
const qw = new THREE.Quaternion();
const qp = new THREE.Quaternion();
const v = new THREE.Vector3();

/** Tourne un os d'un angle autour d'un axe du monde (par-dessus sa pose animée). */
function turnWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
    q.setFromAxisAngle(axis, angle);
    bone.getWorldQuaternion(qw);
    if (bone.parent) bone.parent.getWorldQuaternion(qp);
    else qp.identity();
    bone.quaternion.copy(qp.invert().multiply(q.multiply(qw)));
    bone.updateMatrixWorld(true);
}

interface Leg {
    upper: THREE.Object3D;
    lower: THREE.Object3D;
    foot: THREE.Object3D;
}
interface Arm {
    side: 1 | -1;
    upper: THREE.Object3D;
    lower: THREE.Object3D;
    hand: THREE.Object3D;
}

export interface Poses {
    /** À appeler avant l'animation : rend au bassin sa place (l'animation ne la réécrit pas toujours). */
    restore(): void;
    /** À appeler après l'animation, matrices à jour. `holder` : le parent du modèle (repère de Brin). */
    update(state: State, climbTime: number, dt: number): void;
    /** Poids de la pose accroupie (0 à 1), pour la locomotion. */
    readonly crouch: number;
}

export function createPoses(model: THREE.Object3D): Poses | null {
    const get = (n: string) => model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n));
    const hips = get('hips');
    const spine = get('spine');
    const head = get('head');
    const legs: Leg[] = [];
    const arms: Arm[] = [];
    for (const [side, sign] of [
        ['l', 1],
        ['r', -1],
    ] as const) {
        const leg = { upper: get(`upperleg.${side}`), lower: get(`lowerleg.${side}`), foot: get(`foot.${side}`) };
        const arm = { upper: get(`upperarm.${side}`), lower: get(`lowerarm.${side}`), hand: get(`hand.${side}`) };
        if (!leg.upper || !leg.lower || !leg.foot || !arm.upper || !arm.lower || !arm.hand) return null;
        legs.push(leg as Leg);
        arms.push({ side: sign, ...(arm as Omit<Arm, 'side'>) });
    }
    if (!hips || !spine || !head) return null;
    const restModel = model.position.clone();
    // Os modifiés ici : leur pose d'avant, rendue avant l'animation suivante (certains clips ne les animent pas, et
    // les retouches s'accumuleraient d'une image à l'autre).
    const touched = [
        hips,
        spine,
        head,
        ...legs.flatMap((l) => [l.upper, l.lower, l.foot]),
        ...arms.flatMap((a) => [a.upper, a.lower]),
    ];
    const saved = touched.map((b) => ({ bone: b, p: b.position.clone(), q: b.quaternion.clone() }));
    let dirty = false;
    const save = () => {
        for (const x of saved) {
            x.p.copy(x.bone.position);
            x.q.copy(x.bone.quaternion);
        }
        dirty = true;
    };
    let crouch = 0;
    let hang = 0;
    let time = 0;
    let lastMode = '';
    const offset = new THREE.Vector3();
    // Temporaires réutilisés à chaque image (aucune allocation).
    const feetAt = legs.map(() => new THREE.Vector3());
    const feetTurn = legs.map(() => new THREE.Quaternion());
    const knee = new THREE.Vector3();
    const shoulder = new THREE.Vector3();
    const wall = new THREE.Vector3();
    const want = new THREE.Vector3();
    const side = new THREE.Vector3();
    const local = new THREE.Vector3();
    const target = new THREE.Vector3();
    const pole = new THREE.Vector3();

    /** Repère de Brin dans le monde : devant, à gauche, en haut. */
    const forward = new THREE.Vector3();
    const left = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const frame = (yaw: number) => {
        forward.set(Math.sin(yaw), 0, Math.cos(yaw));
        left.set(Math.cos(yaw), 0, -Math.sin(yaw));
    };

    /** Bassin baissé, buste penché, tête relevée, pieds gardés en place (jambes pliées, genoux devant). */
    const crouchPose = (w: number) => {
        for (let i = 0; i < legs.length; i += 1) {
            legs[i]!.foot.getWorldPosition(feetAt[i]!);
            legs[i]!.foot.getWorldQuaternion(feetTurn[i]!);
        }
        hips.getWorldPosition(v);
        v.y -= CROUCH_DROP * w;
        hips.parent?.worldToLocal(v);
        hips.position.copy(v);
        hips.updateMatrixWorld(true);
        turnWorld(spine, left, CROUCH_LEAN * w); // vers l'avant
        turnWorld(head, left, -CROUCH_LEAN * 0.7 * w); // le regard reste devant
        for (let i = 0; i < legs.length; i += 1) {
            const l = legs[i]!;
            knee.copy(forward).addScaledVector(left, i === 0 ? 0.35 : -0.35);
            twoBone(l.upper, l.lower, l.foot, feetAt[i]!, knee, 1);
            if (l.foot.parent) l.foot.parent.getWorldQuaternion(qp);
            l.foot.quaternion.copy(qp.invert().multiply(feetTurn[i]!));
            l.foot.updateMatrixWorld(true);
        }
    };

    /** Où sont les épaules (milieu), dans le monde. */
    const shoulders = () => {
        const a = arms[0]!.upper.getWorldPosition(shoulder);
        return a.add(arms[1]!.upper.getWorldPosition(v)).multiplyScalar(0.5);
    };

    /** Rebord tenu (ou en train d'être gravi) : place du corps, bras sur le dessus, jambes qui pendent. */
    const ledgePose = (s: State, w: number, climb: number) => {
        // Le rebord, d'après la simulation (fixe pendant la montée) : dessus et paroi.
        const top = s.y + HANG_DROP;
        wall.set(s.x, top, s.z).addScaledVector(forward, RADIUS);
        // On mesure les épaules à la place de repos du modèle (pas celle de l'image précédente).
        model.position.copy(restModel);
        model.rotation.set(0, 0, 0);
        model.updateMatrixWorld(true);
        // Suspendu : épaules sous le dessus, en retrait de la paroi.
        want.copy(wall).addScaledVector(up, -SHOULDER_BELOW).addScaledVector(forward, -SHOULDER_BACK);
        const hangOffset = want.sub(shoulders()).multiplyScalar(w);
        // Montée : du point suspendu jusqu'à la place finale (debout sur le dessus) : la hauteur d'abord, puis l'avancée.
        const endAhead = RADIUS * 2 + 0.05;
        const rise = THREE.MathUtils.smoothstep(climb, 0, 0.6);
        const ahead = THREE.MathUtils.smoothstep(climb, 0.35, 1);
        const hangAhead = hangOffset.dot(forward);
        side.copy(hangOffset).addScaledVector(forward, -hangAhead).setY(0);
        offset
            .copy(forward)
            .multiplyScalar(THREE.MathUtils.lerp(hangAhead, endAhead, ahead))
            .addScaledVector(side, 1 - ahead)
            .setY(THREE.MathUtils.lerp(hangOffset.y, HANG_DROP, rise));
        // Le décalage passe dans le repère du parent du modèle (sans échelle ni inclinaison ici).
        const parent = model.parent!;
        parent.getWorldQuaternion(qp);
        local.copy(offset).applyQuaternion(qp.invert());
        model.position.copy(restModel).add(local);
        // Penché au-dessus du rebord pendant la montée ; un léger balancement suspendu.
        model.rotation.x = 0.15 * Math.sin(Math.PI * climb) + 0.08 * w * (1 - climb);
        model.rotation.z = Math.sin(time * 1.7) * 0.03 * w * (1 - climb);
        model.updateMatrixWorld(true);
        // Mains posées sur le dessus, de part et d'autre ; lâchées à la fin de la montée.
        const grip = w * (1 - THREE.MathUtils.smoothstep(climb, 0.75, 1));
        for (const a of arms) {
            target
                .copy(wall)
                .addScaledVector(forward, HAND_IN)
                .addScaledVector(left, a.side * HAND_SPREAD)
                .addScaledVector(up, 0.03);
            pole.copy(left)
                .multiplyScalar(a.side)
                .addScaledVector(up, climb > 0.4 ? 0.2 : -0.6)
                .addScaledVector(forward, -0.5);
            if (grip > 0.01) twoBone(a.upper, a.lower, a.hand, target, pole, grip);
        }
        // Jambes qui pendent : genoux un peu pliés, balancement alterné (pas pendant la montée).
        const dangle = w * (1 - climb);
        for (let i = 0; i < legs.length; i += 1) {
            const swing = Math.sin(time * 2.1 + i * Math.PI) * 0.12 * dangle;
            turnWorld(legs[i]!.upper, left, -0.15 * dangle + swing);
            turnWorld(legs[i]!.lower, left, 0.35 * dangle);
        }
    };

    return {
        get crouch() {
            return crouch;
        },
        restore() {
            if (!dirty) return;
            for (const x of saved) {
                x.bone.position.copy(x.p);
                x.bone.quaternion.copy(x.q);
            }
            dirty = false;
        },
        update(s, climbTime, dt) {
            time += dt;
            const ease = 1 - Math.exp(-dt * 14);
            crouch += ((s.mode === 'crouch' ? 1 : 0) - crouch) * ease;
            const onLedge = s.mode === 'hang' || s.mode === 'climb';
            // Fin de la montée : la simulation pose Brin exactement où la montée l'a amené, plus rien à décaler.
            if (lastMode === 'climb' && !onLedge) hang = 0;
            lastMode = s.mode;
            hang += ((onLedge ? 1 : 0) - hang) * (1 - Math.exp(-dt * 20));
            frame(s.yaw);
            save();
            if (crouch > 0.01) crouchPose(crouch);
            if (onLedge || hang > 0.01) {
                const climb = s.mode === 'climb' ? Math.min(1, s.modeTime / Math.max(1e-3, climbTime)) : 0;
                ledgePose(s, hang, climb);
            } else if (!model.position.equals(restModel) || model.rotation.x !== 0) {
                model.position.copy(restModel);
                model.rotation.set(0, 0, 0);
                model.updateMatrixWorld(true);
            }
        },
    };
}
