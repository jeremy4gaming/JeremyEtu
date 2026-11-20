// Echo v2, étape 3 : le vrai Brin chargé sous Node (Three.js sans affichage, textures retirées) : en plané, ses mains
// tiennent les bords de la feuille bombée en parachute, et la feuille reste au-dessus des cheveux.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stance } from '../../Scripts/echo2/Gait.ts';
import { heroFrom } from '../../Scripts/echo2/Hero.ts';
import { createState } from '../../Scripts/echo2/Sim.ts';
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
