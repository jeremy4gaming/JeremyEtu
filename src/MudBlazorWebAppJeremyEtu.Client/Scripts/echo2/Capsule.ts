// Brin en capsule (tunique terre cuite, visage, feuille-chapeau) : affiché tant que le vrai modèle charge, ou s'il
// manque.

import * as THREE from 'three/webgpu';
import { HEIGHT, RADIUS } from './Types.ts';

const COLORS = { tunic: 0xd77042, tunicDark: 0x7a2e16, skin: 0xf2c9a0, eye: 0x2a1d16, leaf: 0x6fae32 };

export function makeHero(): { root: THREE.Group; body: THREE.Group; leaf: THREE.Mesh } {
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
