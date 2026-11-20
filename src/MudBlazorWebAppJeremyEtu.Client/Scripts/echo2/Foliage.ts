// Feuillages en cartes de feuilles : la texture (feuilles nervurées sur fond transparent) et les couronnes (cartes
// semées dans un ellipsoïde, normales en volume).

import * as THREE from 'three/webgpu';

/** Texture de feuilles (canevas) : une dizaine de feuilles nervurées sur fond transparent. */
export function leafTexture(): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const leaves = 14;
    for (let i = 0; i < leaves; i += 1) {
        const x = size * (0.2 + ((i * 0.37) % 1) * 0.6);
        const y = size * (0.2 + ((i * 0.61) % 1) * 0.6);
        const a = i * 2.39;
        const len = size * (0.16 + ((i * 0.53) % 1) * 0.08);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        const g = ctx.createLinearGradient(-len * 0.4, 0, len * 0.4, 0);
        const shade = 0.75 + ((i * 0.29) % 1) * 0.25;
        g.addColorStop(0, `rgb(${Math.round(150 * shade)},${Math.round(200 * shade)},${Math.round(110 * shade)})`);
        g.addColorStop(1, `rgb(${Math.round(210 * shade)},${Math.round(240 * shade)},${Math.round(150 * shade)})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -len / 2);
        ctx.quadraticCurveTo(len * 0.42, 0, 0, len / 2);
        ctx.quadraticCurveTo(-len * 0.42, 0, 0, -len / 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(90,120,60,0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -len / 2);
        ctx.lineTo(0, len / 2);
        ctx.stroke();
        ctx.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

/**
 * Une couronne de feuilles : `count` cartes (carrés texturés de feuilles) semées dans un ellipsoïde, surtout près de
 * sa surface, orientées au hasard ; leurs normales partent du centre (lumière douce, en volume). Couleur : plus sombre
 * dessous, plus claire au sommet ; souplesse croissante vers l'extérieur (le vent).
 */
export function canopy(
    cx: number,
    cy: number,
    cz: number,
    r: number,
    count: number,
    low: THREE.Color,
    high: THREE.Color,
    seed: number
): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const sways: number[] = [];
    let k = seed * 7919;
    const rnd = () => {
        k = (k * 1664525 + 1013904223) >>> 0;
        return k / 4294967296;
    };
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const corners = [
        [-0.5, -0.5, 0, 0],
        [0.5, -0.5, 1, 0],
        [0.5, 0.5, 1, 1],
        [-0.5, -0.5, 0, 0],
        [0.5, 0.5, 1, 1],
        [-0.5, 0.5, 0, 1],
    ] as const;
    for (let i = 0; i < count; i += 1) {
        // Point de l'ellipsoïde, tiré vers la surface.
        const u = rnd() * Math.PI * 2;
        const v = Math.acos(2 * rnd() - 1);
        const d = 0.55 + 0.45 * Math.sqrt(rnd());
        const dir = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.cos(v) * 0.8, Math.sin(v) * Math.sin(u));
        const p = dir.clone().multiplyScalar(r * d);
        const size = r * (0.55 + rnd() * 0.35);
        e.set(rnd() * Math.PI, rnd() * Math.PI * 2, rnd() * Math.PI);
        q.setFromEuler(e);
        const n = dir.clone().normalize();
        const t = THREE.MathUtils.clamp(0.5 + dir.y * 0.6 + (rnd() - 0.5) * 0.3, 0, 1);
        const c = low.clone().lerp(high, t);
        for (const [x, y, uu, vv] of corners) {
            const w = new THREE.Vector3(x * size, y * size, 0).applyQuaternion(q).add(p);
            positions.push(cx + w.x, cy + w.y, cz + w.z);
            normals.push(n.x, n.y, n.z);
            uvs.push(uu, vv);
            colors.push(c.r, c.g, c.b);
            sways.push(0.25 + d * 0.5);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(sways, 1));
    return g;
}
