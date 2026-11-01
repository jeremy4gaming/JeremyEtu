// Animation du décor Immersive : anneau d'arrivée, étoiles, objets du niveau et paysage à thème.
// Chaque fonction reçoit les objets à animer ; le jeu décide quand les appeler.

import type { Object3D } from 'three';
import { scrollStars, type StarField } from './scene.ts';

export interface DecorObject {
    mesh: Object3D;
    data: { type: string };
}

export interface DecorScene {
    finishGate: Object3D | null | undefined;
    stars: StarField | null | undefined;
    objects: DecorObject[];
    meshes: Object3D[];
}

export function animateDecorations({ finishGate, stars, objects, meshes }: DecorScene, delta: number) {
    if (finishGate) {
        const ring = finishGate.children[3];
        if (ring) {
            ring.rotation.z -= delta * 1.8;
            ring.scale.setScalar(1 + Math.sin(performance.now() / 180) * 0.035);
        }
    }

    if (stars) {
        scrollStars(stars, delta);
    }

    for (const object of objects) {
        if (!object.mesh.visible) {
            continue;
        }

        if (
            object.data.type === 'Saw' ||
            object.data.type === 'Coin' ||
            object.data.type === 'Ring' ||
            object.data.type === 'Portal'
        ) {
            object.mesh.rotation.z += delta * (object.data.type === 'Portal' ? -2.2 : 3.8);
        }

        if (object.mesh.userData?.pulse) {
            const pulse =
                1 + Math.sin(performance.now() / 170 + object.mesh.position.x) * object.mesh.userData.pulse * 0.035;
            object.mesh.scale.set(pulse, pulse, pulse);
        }

        if (object.data.type === 'Decoration') {
            object.mesh.rotation.x += delta * 0.45;
            object.mesh.rotation.y += delta * 0.6;
        }
    }

    for (const mesh of meshes) {
        if (mesh.userData?.type !== 'ThemeScenery') {
            continue;
        }

        for (const child of mesh.children) {
            if (!child.userData?.kind) {
                continue;
            }

            child.rotation.z += delta * child.userData.spin;
            const pulse = 1 + Math.sin(performance.now() / 360 + child.position.x) * child.userData.pulse * 0.08;
            child.scale.setScalar(pulse);
        }
    }
}
