// Les matières de Brin, au niveau du décor numérisé (charte : docs/echo/matieres.md), sans toucher au maillage ni au
// squelette. Le modèle n'a qu'une texture-palette (8 × 4 cases de couleur) : chaque case est une zone (peau, cheveux,
// yeux, tunique et cape de feutre, culotte de toile, cuir, bottes d'écorce), reconnue en TSL d'après les coordonnées
// de texture, avec sa rugosité, son relief fin procédural, son velours (`sheen`) pour les tissus, un reflet anisotrope
// pour les cheveux, la diffusion sous la peau, et un vernis seulement sur les yeux. Les couleurs de la palette (son
// identité) sont gardées. La feuille-chapeau et la collerette deviennent de vraies feuilles : nervures en relief,
// cuticule cireuse, lumière qui les traverse à contre-jour. Les normales du corps sont lissées par angle (plus de
// facettes), en gardant les arêtes vives voulues.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    float,
    floor,
    materialColor,
    mix,
    positionLocal,
    select,
    sin,
    smoothstep,
    texture,
    uv,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';
import { backlight, bumpNormal, footprint, noise01, rgb, rim, subsurface } from './Materials.ts';
import { wetSurface } from './Wetness.ts';

/** Cases de la palette (colonne + 8 × ligne), relevées dans brin.glb. */
const ZONE = {
    skin: 0,
    hair: 1,
    eye: 2,
    buckle: 3,
    belt: 5,
    felt: 6,
    tunic: 8,
    cape: 9,
    breeches: 15,
    boots: 19,
    gloves: 21,
} as const;

/** Angle au-delà duquel une arête reste vive (degrés). */
const CREASE = 55;

type Entry<T> = readonly [number, T];

function pick(id: Node<'float'>, entries: readonly Entry<number>[], fallback: number): Node<'float'> {
    let out: Node<'float'> = float(fallback);
    for (const [k, v] of entries) out = select(abs(id.sub(k)).lessThan(0.5), float(v), out);
    return out;
}

function pickNode(id: Node<'float'>, entries: readonly Entry<Node<'float'>>[], fallback: Node<'float'>) {
    let out = fallback;
    for (const [k, v] of entries) out = select(abs(id.sub(k)).lessThan(0.5), v, out);
    return out;
}

/** Normales lissées entre sommets confondus (coutures de la palette, faces plates) sous l'angle `CREASE`. */
export function smoothCreases(g: THREE.BufferGeometry, crease = CREASE): void {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!n) return;
    const groups = new Map<string, number[]>();
    for (let i = 0; i < p.count; i += 1) {
        const key = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
        const list = groups.get(key);
        if (list) list.push(i);
        else groups.set(key, [i]);
    }
    const limit = Math.cos((crease * Math.PI) / 180);
    const out = new Float32Array(n.count * 3);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const sum = new THREE.Vector3();
    for (const list of groups.values())
        for (const i of list) {
            a.fromBufferAttribute(n, i);
            sum.set(0, 0, 0);
            for (const j of list) if (b.fromBufferAttribute(n, j).dot(a) >= limit) sum.add(b);
            sum.normalize();
            out.set([sum.x, sum.y, sum.z], i * 3);
        }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

/** Tangentes des cheveux : le long des mèches (vers le bas, rabattu sur la surface), pour le reflet anisotrope. */
function hairTangents(g: THREE.BufferGeometry): void {
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    const t = new Float32Array(n.count * 4);
    const nn = new THREE.Vector3();
    const down = new THREE.Vector3();
    for (let i = 0; i < n.count; i += 1) {
        nn.fromBufferAttribute(n, i);
        // Mèches peignées du sommet vers le bas ; au sommet (normale verticale), de l'arrière vers l'avant.
        down.set(0, -1, 0).addScaledVector(nn, nn.y);
        if (down.lengthSq() < 0.04) down.set(0, 0, 1).addScaledVector(nn, -nn.z);
        down.normalize();
        t.set([down.x, down.y, down.z, 1], i * 4);
    }
    g.setAttribute('tangent', new THREE.BufferAttribute(t, 4));
}

/** Relief fin de chaque zone (unités du modèle : 1 ≈ 0,65 m), effacé quand il devient plus fin que le pixel. */
function zoneRelief(id: Node<'float'>): Node<'float'> {
    const p = positionLocal;
    const fibre = noise01(p.mul(220)).mul(footprint(220)).mul(0.0012);
    const felted = noise01(p.mul(38)).mul(0.0022).add(fibre);
    const weave = sin(p.x.add(p.z).mul(520))
        .add(sin(p.y.mul(520)))
        .mul(footprint(520))
        .mul(0.0003);
    const strands = noise01(vec3(p.x.mul(90), p.y.mul(6), p.z.mul(90)))
        .mul(0.003)
        .add(noise01(vec3(p.x.mul(320), p.y.mul(18), p.z.mul(320))).mul(footprint(320).mul(0.0012)));
    const furrows = noise01(vec3(p.x.mul(34), p.y.mul(4), p.z.mul(34))).mul(0.004);
    const pebbled = noise01(p.mul(160)).mul(footprint(160)).mul(0.0007);
    const pores = noise01(p.mul(420)).mul(footprint(420)).mul(0.00015);
    return pickNode(
        id,
        [
            [ZONE.skin, pores],
            [ZONE.hair, strands],
            [ZONE.tunic, felted],
            [ZONE.cape, felted],
            [ZONE.felt, felted],
            [ZONE.breeches, weave.add(fibre.mul(0.5))],
            [ZONE.boots, furrows],
            [ZONE.belt, pebbled],
            [ZONE.gloves, pebbled],
            [ZONE.buckle, pebbled],
        ],
        float(0)
    );
}

/** La matière unique du corps (palette), découpée en zones. */
function bodyMaterial(source: THREE.MeshStandardMaterial): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ side: source.side, metalness: 0 });
    const cell = floor(uv().mul(vec2(8, 4)));
    const id = cell.y.mul(8).add(cell.x);
    const base = source.map ? (texture(source.map, uv()) as unknown as Node<'vec4'>).rgb : materialColor.rgb;
    const p = positionLocal;
    // Variation de teinte : feutre pommelé, mèches plus ou moins claires, peau à peine rosée aux reliefs.
    const mottle = noise01(p.mul(30)).mul(0.14).add(0.93);
    const strand = noise01(vec3(p.x.mul(140), p.y.mul(10), p.z.mul(140)))
        .mul(0.2)
        .add(0.9);
    const isHair = abs(id.sub(ZONE.hair)).lessThan(0.5);
    const isCloth = pick(
        id,
        [ZONE.tunic, ZONE.cape, ZONE.felt, ZONE.breeches].map((k) => [k, 1] as const),
        0
    );
    const tint = select(isHair, strand, mix(float(1), mottle, isCloth));
    m.colorNode = vec4(base.mul(tint), 1);
    m.roughnessNode = pick(
        id,
        [
            [ZONE.skin, 0.55],
            [ZONE.hair, 0.42],
            [ZONE.eye, 0.06],
            [ZONE.buckle, 0.5],
            [ZONE.belt, 0.6],
            [ZONE.felt, 0.86],
            [ZONE.tunic, 0.9],
            [ZONE.cape, 0.88],
            [ZONE.breeches, 0.84],
            [ZONE.boots, 0.8],
            [ZONE.gloves, 0.62],
        ],
        0.75
    ).mul(noise01(p.mul(60)).mul(0.12).add(0.94));
    // Velours des tissus : reflet doux et clair au bord, de la couleur du tissu.
    m.sheenNode = base.mul(0.55).add(0.18).mul(isCloth);
    m.sheenRoughnessNode = float(0.55);
    // Vernis : seulement l'œil (le reflet qui le rend vivant).
    m.clearcoatNode = pick(id, [[ZONE.eye, 1]], 0);
    m.clearcoatRoughnessNode = float(0.04);
    // Reflet anisotrope le long des mèches.
    m.anisotropyNode = select(isHair, vec2(0.65, 0), vec2(0, 0));
    m.normalNode = bumpNormal(zoneRelief(id));
    // Peau : diffusion sous la surface (rouge sang à la limite de l'ombre) ; tout Brin : un liseré chaud discret
    // qui le détache du décor sans le dessiner au trait.
    const skin = pick(id, [[ZONE.skin, 1]], 0);
    m.emissiveNode = subsurface(rgb('#d2462a').mul(skin), 0.5).add(rim(rgb('#ffd9a8'), 0.06));
    // Sous la pluie : tissus et cheveux foncent, tout luit un peu (Wetness.ts).
    wetSurface(m, { porosity: 0.45, gloss: 0.4, sheltered: true });
    return m;
}

/** Une feuille (chapeau, tige, collerette) : nervures en relief, cuticule cireuse, translucide à contre-jour. */
function leafMaterial(source: THREE.MeshStandardMaterial, strength: number): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ side: THREE.DoubleSide, metalness: 0 });
    const tex = source.map ? (texture(source.map, uv()) as unknown as Node<'vec4'>).rgb : materialColor.rgb;
    // Les nervures sont les traits clairs de la texture : la luminance en fait un relief.
    const lum = tex.dot(vec3(0.3, 0.59, 0.11));
    const veins = smoothstep(0.32, 0.6, lum);
    const cells = noise01(positionLocal.mul(70)).mul(footprint(70));
    m.colorNode = vec4(tex.mul(cells.mul(0.1).add(0.95)), 1);
    m.roughnessNode = mix(float(0.42), float(0.6), veins).add(cells.mul(0.06));
    m.specularIntensityNode = float(0.7);
    m.normalNode = bumpNormal(veins.mul(0.0025).add(cells.mul(0.0006)));
    // Lumière transmise : jaune-vert saturé ; les nervures, plus épaisses, la laissent moins passer.
    const through = tex.mul(tex).mul(vec3(1.6, 1.9, 0.7));
    m.emissiveNode = backlight(through.mul(float(1).sub(veins.mul(0.45))), strength, 2.5);
    return m;
}

export interface BrinLook {
    dispose(): void;
}

/** Habille le modèle de Brin (à appeler une fois, au chargement). */
export function dressBrin(model: THREE.Object3D): BrinLook {
    const made = new Map<THREE.MeshStandardMaterial, THREE.Material>();
    const remake = (source: THREE.MeshStandardMaterial) => {
        let m = made.get(source);
        if (!m) {
            m = source.name.startsWith('feuille')
                ? leafMaterial(source, source.name === 'feuille_chapeau' ? 1.1 : 0.8)
                : bodyMaterial(source);
            m.name = source.name;
            made.set(source, m);
        }
        return m;
    };
    model.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const mesh = o as THREE.Mesh;
        const source = mesh.material as THREE.MeshStandardMaterial;
        const g = mesh.geometry as THREE.BufferGeometry;
        // Corps animé : normales lissées par angle (la cape et la feuille, déformées à chaque image, se recalculent).
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) smoothCreases(g);
        if (mesh.name === 'Rogue_Head') hairTangents(g);
        mesh.material = remake(source);
    });
    return {
        dispose() {
            for (const [source, m] of made) {
                m.dispose();
                source.map?.dispose();
                source.dispose();
            }
        },
    };
}
