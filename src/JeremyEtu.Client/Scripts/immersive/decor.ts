// Animation of a level: finish ring and objects. Each function receives what it animates; the game decides when to
// call it.

import type { Object3D } from 'three/webgpu';

export interface DecorObject {
    mesh: Object3D;
    data: { type: string };
}

export interface DecorScene {
    finishGate: Object3D | null | undefined;
    objects: DecorObject[];
    /** Only the objects around this point are animated. */
    center: number;
}

const ANIMATED_RANGE = 30;

export function animateDecorations({ finishGate, objects, center }: DecorScene, delta: number) {
    const seconds = performance.now() / 1000;
    const ring = finishGate?.userData['spinner'] as Object3D | undefined;
    if (ring) {
        ring.rotation.z -= delta * 1.8;
    }

    for (const object of objects) {
        if (object.mesh.visible && Math.abs(object.mesh.position.x - center) < ANIMATED_RANGE) {
            animateObject(object, delta, seconds);
        }
    }
}

function animateObject({ mesh, data }: DecorObject, delta: number, seconds: number) {
    const { pulse, spinner, still } = mesh.userData as { pulse?: number; spinner?: Object3D; still?: boolean };
    switch (data.type) {
        case 'Saw':
            mesh.rotation.z -= delta * 6;
            break;
        case 'Ring':
            mesh.rotation.z += delta * 2.6;
            break;
        case 'Portal':
            if (spinner) {
                spinner.rotation.z -= delta * 2.8;
            }
            break;
        case 'Coin':
            // Never seen edge-on: a coin must stay readable.
            (spinner ?? mesh).rotation.y = Math.sin(seconds * 2.6 + mesh.position.x) * 0.9;
            break;
        case 'Decoration':
            if (!still) {
                mesh.rotation.y += delta * 0.9;
            }
            break;
    }

    if (pulse && data.type !== 'Portal') {
        mesh.scale.setScalar(1 + Math.sin(seconds * 5.9 + mesh.position.x) * pulse * 0.035);
    }
}
