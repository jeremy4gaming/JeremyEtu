import * as THREE from 'three/webgpu';
import { WORLD } from '../config.ts';
import { glowing, gradient, merged, plain, roundedBox } from './shapes.ts';

export type CharacterBody = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

const INK = new THREE.Color('#080b16');
const WHITE = new THREE.Color('#ffffff');
const SHADE = new THREE.Color('#8f93ad');

// Two eyes turned towards the finish, and a small smile.
function face() {
    const front = WORLD.playerSize / 2;
    const parts: THREE.BufferGeometry[] = [];
    for (const x of [0, 0.34]) {
        parts.push(plain(roundedBox(0.24, 0.34, 0.05, 0.12), WHITE).translate(x, 0.12, front));
        parts.push(plain(roundedBox(0.12, 0.18, 0.05, 0.06), INK).translate(x + 0.05, 0.1, front + 0.03));
    }
    parts.push(plain(roundedBox(0.26, 0.07, 0.05, 0.035), INK).translate(0.2, -0.24, front));
    return parts;
}

// A robot has a visor and an antenna: never taken for a player.
function visor() {
    const front = WORLD.playerSize / 2;
    const light = new THREE.Color('#d9fbff');
    return [
        plain(roundedBox(0.86, 0.34, 0.05, 0.14), INK).translate(0.08, 0.1, front),
        plain(roundedBox(0.16, 0.16, 0.05, 0.05), light).translate(0.02, 0.1, front + 0.03),
        plain(roundedBox(0.16, 0.16, 0.05, 0.05), light).translate(0.3, 0.1, front + 0.03),
        plain(new THREE.BoxGeometry(0.06, 0.26, 0.06), INK).translate(0, front + 0.12, 0),
        plain(new THREE.SphereGeometry(0.1, 12, 8), light).translate(0, front + 0.28, 0),
    ];
}

/** The cube of a player or a robot. Its colour is the material's: repainting never rebuilds it. */
export function createCharacter(color: THREE.ColorRepresentation, { robot = false, opacity = 1 } = {}) {
    const size = WORLD.playerSize;
    const transparency = opacity < 1 ? { transparent: true, opacity } : {};
    const body: CharacterBody = new THREE.Mesh(
        merged([gradient(roundedBox(size, size, size, 0.24), SHADE, WHITE)]),
        new THREE.MeshStandardMaterial({
            vertexColors: true,
            color,
            emissive: color,
            emissiveIntensity: 0.22,
            roughness: 0.4,
            metalness: 0.05,
            ...transparency,
        })
    );
    body.castShadow = opacity === 1;
    const details = glowing(robot ? visor() : face());
    details.material.setValues(transparency);
    const group = new THREE.Group();
    group.add(body, details);
    return { group, body };
}

export function paintCharacter(body: CharacterBody, color: THREE.ColorRepresentation) {
    body.material.color.set(color);
    body.material.emissive.set(color);
}
