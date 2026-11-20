// Echo v2, étape 3 : le vrai Brin chargé sous Node (Three.js sans affichage, textures retirées) : en plané, ses mains
// tiennent les bords de la feuille bombée en parachute, et la feuille reste au-dessus des cheveux.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stance } from '../../Scripts/echo2/Gait.ts';
import { HANG_DROP } from '../../Scripts/echo2/Collide.ts';
import { heroFrom } from '../../Scripts/echo2/Hero.ts';
import { createState } from '../../Scripts/echo2/Sim.ts';
import { HEIGHT, RADIUS } from '../../Scripts/echo2/Types.ts';
import { flatRoom, T } from './helpers.ts';

/** brin.glb sans ses images (inutiles ici, et impossibles à décoder sans navigateur). */
function glbWithoutImages(): ArrayBuffer {
    const glb = readFileSync(new URL('../../wwwroot/models/echo2/brin.glb', import.meta.url));
    const jsonLength = glb.readUInt32LE(12);
    const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength)) as Record<string, unknown> & {
        materials?: { pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
    };
    delete json['images'];
    delete json['textures'];
    delete json['samplers'];
    for (const m of json.materials ?? []) delete m.pbrMetallicRoughness?.baseColorTexture;
    const text = Buffer.from(JSON.stringify(json));
    const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const bin = glb.subarray(20 + jsonLength);
    const header = Buffer.alloc(20);
    header.write('glTF', 0, 'ascii');
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(20 + padded.length + bin.length, 8);
    header.writeUInt32LE(padded.length, 12);
    header.write('JSON', 16, 'ascii');
    const out = Buffer.concat([header, padded, bin]);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}

void test('en plané, les mains de Brin tiennent les bords de la feuille, au-dessus de ses cheveux', async () => {
    const gltf = await new GLTFLoader().parseAsync(glbWithoutImages(), '');
    const hero = heroFrom(gltf);
    const scene = new THREE.Scene();
    scene.add(hero.object);
    const state = createState(flatRoom());
    state.mode = 'glide';
    state.vy = -T.glideFall;
    for (let i = 0; i < 90; i += 1) hero.update(state, T, [], 1 / 60);
    const gap = hero.gripGap();
    assert.ok(gap, 'feuille trouvée');
    // Les deux bords de la feuille retombent à la même hauteur (la feuille ne penche pas d'un côté).
    const edges = hero.gripPoints();
    assert.ok(edges, 'bords de la feuille');
    assert.ok(Math.abs(edges.l.y - edges.r.y) < 0.01, `bords à ${edges.l.y.toFixed(3)} et ${edges.r.y.toFixed(3)}`);
    // Cinématique inverse : chaque main exactement sur son bord, des deux côtés (la pose d'origine est asymétrique).
    assert.ok(gap.l < 0.01 && gap.r < 0.01, `mains à ${gap.l.toFixed(3)} / ${gap.r.toFixed(3)} des bords`);
    // La feuille tenue est plus haute que le sommet des cheveux.
    const leaf = gltf.scene.getObjectByName('chapeau') as THREE.Mesh;
    const hair = gltf.scene.getObjectByName('Rogue_Head') as THREE.Mesh;
    // La feuille entière est symétrique (repère de la feuille : z est la largeur), malgré la coiffure asymétrique.
    // Les jumeaux (z → −z) sont appariés sur une copie intacte de la feuille.
    const intact = (await new GLTFLoader().parseAsync(glbWithoutImages(), '')).scene.getObjectByName(
        'chapeau'
    ) as THREE.Mesh;
    const rest = intact.geometry.getAttribute('position');
    const position = leaf.geometry.getAttribute('position');
    const key = (x: number, y: number, z: number) =>
        `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    const index = new Map<string, number>();
    for (let i = 0; i < rest.count; i += 1) index.set(key(rest.getX(i), rest.getY(i), rest.getZ(i)), i);
    let asymmetry = 0;
    for (let i = 0; i < rest.count; i += 1) {
        const twin = index.get(key(rest.getX(i), rest.getY(i), -rest.getZ(i)));
        if (twin === undefined) continue;
        asymmetry = Math.max(
            asymmetry,
            Math.abs(position.getX(i) - position.getX(twin)),
            Math.abs(position.getY(i) - position.getY(twin)),
            Math.abs(position.getZ(i) + position.getZ(twin))
        );
    }
    assert.ok(asymmetry < 0.005, `écart entre les deux moitiés de la feuille : ${asymmetry.toFixed(3)}`);
    // Tout le haut du corps est en miroir (repère du modèle, x vers la gauche de Brin) : épaules, coudes, mains.
    const inverse = gltf.scene.matrixWorld.clone().invert();
    const at = (name: string) =>
        gltf.scene.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
    for (const bone of ['upperarm', 'lowerarm', 'hand']) {
        const l = at(THREE.PropertyBinding.sanitizeNodeName(`${bone}.l`));
        const r = at(THREE.PropertyBinding.sanitizeNodeName(`${bone}.r`));
        const off = Math.max(Math.abs(l.x + r.x), Math.abs(l.y - r.y), Math.abs(l.z - r.z));
        assert.ok(off < 0.02, `${bone} : gauche et droite décalés de ${off.toFixed(3)}`);
    }
    // Le modèle lui-même est symétrique (coiffure à raie au milieu, sacoches de part et d'autre) : chaque sommet de la
    // tête et du corps a son reflet de l'autre côté, à quelques millièmes près (le reste vient de la pose).
    for (const name of ['Rogue_Head', 'Rogue_Body']) {
        const mesh = gltf.scene.getObjectByName(name) as THREE.SkinnedMesh;
        const vertices = mesh.geometry.getAttribute('position');
        const points: THREE.Vector3[] = [];
        for (let i = 0; i < vertices.count; i += 1) {
            const v = new THREE.Vector3().fromBufferAttribute(vertices, i);
            mesh.applyBoneTransform(i, v);
            points.push(v.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse));
        }
        let worst = 0;
        for (let i = 0; i < points.length; i += 7) {
            const p = points[i]!;
            let best = Infinity;
            for (const q of points) best = Math.min(best, Math.hypot(p.x + q.x, p.y - q.y, p.z - q.z));
            worst = Math.max(worst, best);
        }
        assert.ok(worst < 0.03, `${name} : un sommet est à ${worst.toFixed(3)} de son reflet`);
    }
    leaf.geometry.computeBoundingBox(); // la feuille a été déformée en parachute
    const leafTop = new THREE.Box3().setFromObject(leaf).max.y;
    const headTop = new THREE.Box3().setFromObject(hair).max.y;
    assert.ok(leafTop > headTop, 'la feuille dépasse au-dessus de la tête');
});

void test('au sol, les pieds de Brin ne glissent pas : marche lente, entre-deux et pleine course', async () => {
    const gltf = await new GLTFLoader().parseAsync(glbWithoutImages(), '');
    const hero = heroFrom(gltf);
    new THREE.Scene().add(hero.object);
    const model = gltf.scene;
    const feet = ['footl', 'footr'].map((n) => model.getObjectByName(n)!);
    for (const speed of [0.7, 1.6, T.runSpeed]) {
        const state = createState(flatRoom());
        state.vz = speed; // le modèle regarde vers +z dans son propre repère
        const dt = 1 / 120;
        for (let i = 0; i < 120; i += 1) hero.update(state, T, [], dt); // fondus terminés
        const track = feet.map(() => [] as THREE.Vector3[]);
        for (let i = 0; i < 240; i += 1) {
            hero.update(state, T, [], dt);
            feet.forEach((f, k) => track[k]!.push(f.getWorldPosition(new THREE.Vector3())));
        }
        // Vitesse au sol du pied qui touche (poids selon sa hauteur), comparée à l'avance de Brin.
        let slide = 0;
        let weight = 0;
        for (const t of track) {
            // Repère du modèle : z vers l'avant ; le pied d'appui recule par rapport au corps.
            const local = t.map((p) => ({ y: p.y, z: p.z }));
            for (let i = 1; i < t.length; i += 1) {
                const w = stance(local, i);
                slide += w * Math.abs(speed + (t[i]!.z - t[i - 1]!.z) / dt);
                weight += w;
            }
        }
        const ratio = slide / weight / speed;
        assert.ok(ratio < 0.25, `à ${speed} c/s, le pied d’appui glisse à ${(ratio * 100).toFixed(0)} % de la vitesse`);
    }
});

/** Brin placé comme à l'écran : pieds à la position de la simulation, corps centré à mi-hauteur. */
async function placedHero() {
    const gltf = await new GLTFLoader().parseAsync(glbWithoutImages(), '');
    const hero = heroFrom(gltf);
    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = HEIGHT / 2;
    body.add(hero.object);
    root.add(body);
    new THREE.Scene().add(root);
    const at = (n: string) => gltf.scene.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
    const box = (n: string) => new THREE.Box3().setFromObject(gltf.scene.getObjectByName(n)!);
    return { hero, root, at, box };
}

void test('accroupi, Brin baisse le bassin et marche à petits pas, pieds au sol sans y entrer', async () => {
    const { hero, at } = await placedHero();
    const state = createState(flatRoom());
    Object.assign(state, { x: 0, y: 0, z: 0, yaw: 0 });
    for (let i = 0; i < 60; i += 1) hero.update(state, T, [], 1 / 60);
    const standing = at('hips').y;
    const ankle = at('footl').y; // cheville du pied posé
    state.mode = 'crouch';
    state.vz = T.crouchSpeed;
    let low = Infinity;
    let hips = 0;
    for (let i = 0; i < 180; i += 1) {
        hero.update(state, T, [], 1 / 60);
        low = Math.min(low, at('footl').y, at('footr').y);
        hips = at('hips').y;
    }
    assert.ok(hips < standing - 0.05, `bassin ${hips.toFixed(3)} (debout ${standing.toFixed(3)})`);
    assert.ok(low > ankle - 0.02, `un pied entre dans le sol (${low.toFixed(3)} sous ${ankle.toFixed(3)})`);
    // Rien ne s'accumule d'une image à l'autre : la pose reste stable.
    for (let i = 0; i < 120; i += 1) hero.update(state, T, [], 1 / 60);
    assert.ok(Math.abs(at('hips').y - hips) < 0.03, 'pose accroupie stable');
    assert.ok(at('head').z > at('hips').z - 0.05, 'le buste penche en avant, pas en arrière');
});

void test('suspendu, Brin pose les mains sur le rebord et regarde par-dessus, sans entrer dans la paroi', async () => {
    const { hero, at, box } = await placedHero();
    const state = createState(flatRoom());
    // Rebord : dessus à HANG_DROP au-dessus des pieds, paroi à RADIUS devant (Brin regarde vers +z).
    Object.assign(state, { x: 0, y: 0, z: 0, yaw: 0, mode: 'hang', modeTime: 0 });
    for (let i = 0; i < 60; i += 1) hero.update(state, T, [], 1 / 60);
    for (const n of ['handl', 'handr']) {
        const h = at(n);
        assert.ok(Math.abs(h.y - HANG_DROP) < 0.08, `${n} à la hauteur du rebord (${h.y.toFixed(3)})`);
        assert.ok(h.z > RADIUS, `${n} posée sur le dessus, au-delà du bord (${h.z.toFixed(3)})`);
    }
    assert.ok(box('Rogue_Head').min.y > HANG_DROP - 0.05, 'la tête passe au-dessus du rebord');
    for (const n of ['footl', 'footr', 'toesl', 'toesr', 'lowerlegl', 'lowerlegr'])
        assert.ok(at(n).z < RADIUS, `${n} reste devant la paroi`);
});

void test('la montée du rebord amène Brin sans saut à la place où la simulation le pose', async () => {
    const { hero, root, at } = await placedHero();
    const state = createState(flatRoom());
    Object.assign(state, { x: 0, y: 0, z: 0, yaw: 0, mode: 'hang', modeTime: 0 });
    for (let i = 0; i < 60; i += 1) hero.update(state, T, [], 1 / 60);
    state.mode = 'climb';
    state.modeTime = 0;
    let previous = at('hips');
    let jump = 0;
    while (state.modeTime < T.climbTime) {
        state.modeTime += 1 / 60;
        hero.update(state, T, [], 1 / 60);
        jump = Math.max(jump, at('hips').distanceTo(previous));
        previous = at('hips');
    }
    // Fin de la montée : la simulation pose Brin sur le dessus, en retrait du bord.
    Object.assign(state, { mode: 'ground', modeTime: 0, y: HANG_DROP, z: RADIUS * 2 + 0.05 });
    root.position.set(0, state.y, state.z);
    hero.update(state, T, ['climb'], 1 / 60);
    jump = Math.max(jump, at('hips').distanceTo(previous));
    assert.ok(jump < 0.2, `le bassin saute de ${jump.toFixed(3)} en une image`);
});
