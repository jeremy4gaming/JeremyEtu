// Pieds verrouillés au sol pendant la marche et la course (comme dans les jeux 3D actuels) : quand un pied se pose,
// sa position au sol est retenue ; tant qu'il porte le corps, il y reste pendant que Brin avance (dans le repère du
// modèle, le point d'appui recule exactement à la vitesse de Brin), et la jambe (hanche, genou) se plie par
// cinématique inverse pour l'y garder, semelle à plat. Le pied se libère quand l'animation le lève ; hors de portée,
// le point d'appui suit la jambe tendue au lieu de l'arracher.

import * as THREE from 'three/webgpu';
import { twoBone } from './IK.ts';

export interface FootLock {
    /**
     * `speed` : avance de Brin (unités du modèle / s) ; `weight` : 0 désactive (en l'air, accroupi…), 1 verrouille.
     * À appeler après l'animation, matrices du squelette à jour.
     */
    update(speed: number, weight: number, dt: number): void;
    /** Pieds posés depuis le début (un de plus à chaque appui pris au sol) : le son des pas suit la vraie foulée. */
    readonly steps: number;
}

interface Leg {
    upper: THREE.Object3D;
    lower: THREE.Object3D;
    foot: THREE.Object3D;
    toes: THREE.Object3D;
    /** Hauteurs de la cheville et des orteils (repère du modèle) pied posé à plat, et longueur de la jambe. */
    rest: number;
    toesRest: number;
    length: number;
    lock: THREE.Vector3 | null;
    /** Vecteur réutilisé pour `lock` (aucune allocation quand le pied se pose). */
    anchor: THREE.Vector3;
    /** Dernier point d'appui : le pied s'en détache en fondu quand l'animation le lève. */
    hold: THREE.Vector3;
    lockWeight: number;
    previous: THREE.Vector3 | null;
}

/** Au-dessus de cette hauteur (repère du modèle, par rapport au pied posé), le pied est en l'air. */
const LIFT = 0.03;

export function createFootLock(model: THREE.Object3D): FootLock | null {
    const get = (n: string) => model.getObjectByName(n);
    model.updateMatrixWorld(true);
    const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const local = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel);
    const legs: Leg[] = [];
    for (const side of ['l', 'r']) {
        const upper = get(`upperleg${side}`);
        const lower = get(`lowerleg${side}`);
        const foot = get(`foot${side}`);
        const toes = get(`toes${side}`);
        if (!upper || !lower || !foot || !toes) return null;
        legs.push({
            upper,
            lower,
            foot,
            toes,
            rest: local(foot).y,
            toesRest: local(toes).y,
            length: local(upper).distanceTo(local(lower)) + local(lower).distanceTo(local(foot)),
            lock: null,
            hold: new THREE.Vector3(),
            anchor: new THREE.Vector3(),
            lockWeight: 0,
            previous: null,
        });
    }

    const p = new THREE.Vector3();
    let steps = 0;
    const toe = new THREE.Vector3();
    const hip = new THREE.Vector3();
    const target = new THREE.Vector3();
    const footQuat = new THREE.Quaternion();
    const knee = new THREE.Vector3();
    const blended = new THREE.Vector3();
    const parentQuat = new THREE.Quaternion();

    /** Suit l'appui d'une jambe : pose, avance du point d'appui avec le sol, relâche quand l'animation lève le pied. */
    const track = (leg: Leg, speed: number, weight: number, dt: number) => {
        leg.foot.getWorldPosition(p).applyMatrix4(toModel);
        const backward = leg.previous ? p.z < leg.previous.z : false;
        leg.previous = (leg.previous ?? new THREE.Vector3()).copy(p); // créé une seule fois par jambe
        // Au sol par le talon (marche) ou par la pointe (course : la cheville reste haute).
        leg.toes.getWorldPosition(toe).applyMatrix4(toModel);
        const down = p.y < leg.rest + LIFT || toe.y < leg.toesRest + LIFT;
        if (!(weight > 0.01 && down && (backward || leg.lock !== null))) leg.lock = null;
        else if (!leg.lock) {
            leg.lock = leg.anchor.copy(p);
            steps += 1;
        }
        if (leg.lock) {
            // Le sol recule sous Brin : le point d'appui aussi. Il garde la hauteur de l'animation (talon, pointe).
            leg.lock.set(p.x, p.y, leg.lock.z - speed * dt);
            // Hors de portée de la jambe : le point d'appui suit, sans arracher le pied.
            leg.upper.getWorldPosition(hip).applyMatrix4(toModel);
            const reach = leg.length * 0.995;
            if (hip.distanceTo(leg.lock) > reach) leg.lock.sub(hip).setLength(reach).add(hip);
            leg.hold.copy(leg.lock);
        }
        const goal = leg.lock ? 1 : 0;
        leg.lockWeight += Math.max(-dt / 0.06, Math.min(dt / 0.06, goal - leg.lockWeight));
    };

    /** Plie la jambe pour poser le pied sur son point d'appui (poids w), semelle orientée comme dans l'animation. */
    const plant = (leg: Leg, w: number) => {
        leg.foot.getWorldQuaternion(footQuat);
        target.copy(leg.hold).applyMatrix4(model.matrixWorld);
        knee.set(0, 0, 1).transformDirection(model.matrixWorld); // genou vers l'avant
        leg.foot.getWorldPosition(blended).lerp(target, w);
        twoBone(leg.upper, leg.lower, leg.foot, blended, knee, 1);
        if (leg.foot.parent) leg.foot.parent.getWorldQuaternion(parentQuat);
        else parentQuat.identity();
        leg.foot.quaternion.copy(parentQuat.invert().multiply(footQuat));
        leg.foot.updateMatrixWorld(true);
    };

    return {
        get steps() {
            return steps;
        },
        update(speed, weight, dt) {
            toModel.copy(model.matrixWorld).invert();
            for (const leg of legs) {
                track(leg, speed, weight, dt);
                const w = leg.lockWeight * weight;
                if (w > 0.001) plant(leg, w);
            }
        },
    };
}
