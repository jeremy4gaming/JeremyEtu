// Forêt lointaine en imposteurs octaédriques : un vrai feuillu et un vrai sapin du jeu (Trees.ts) sont photographiés
// une fois, au lancement, sous 8 × 8 directions d'un hémisphère (encodage octaédrique), dans un atlas de couleur
// (albédo) et un atlas de normales. Chaque arbre lointain est une seule carte tournée vers la caméra, qui choisit dans
// l'atlas les quatre vues les plus proches de la direction de regard et les mélange : on voit l'arbre sous le bon angle,
// éclairé par le vrai soleil (normales cuites), au lieu de trois cartes croisées peintes. Un appel de dessin par
// essence, aucune allocation par image.
// Technique d'Anderson Mancini (`octahedral-impostor-component` et `webgpu-impostors`, MIT © 2026 Anderson Mancini) :
// encodage hémi-octaédrique des directions, cuisson d'un atlas par vues, mélange des vues voisines. Réécrite pour des
// milliers d'instances : choix des vues par instance dans le shader de sommets (et non un seul choix pour tout le
// matériau), mélange bilinéaire de quatre vues, atlas de normales pour l'éclairage, cuisson en une seule cible MRT.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
    abs,
    attribute,
    cameraPosition,
    clamp,
    cos,
    cross,
    diffuseColor,
    packNormalToRGB,
    floor,
    fract,
    max,
    mrt,
    normalize,
    normalLocal,
    normalWorld,
    sin,
    texture,
    transformNormalToView,
    uv,
    varying,
    vec2,
    vec3,
    vec4,
    vertexColor,
} from 'three/tsl';
import { foliageTexture } from './Foliage.ts';
import { emptyBins } from './NatureKit.ts';
import type { Decor } from './Room.ts';
import { TREE_BUILDERS } from './Trees.ts';

/** Vues par côté de l'atlas (8 × 8 directions de l'hémisphère) et taille d'une vue (pixels). */
const VIEWS = 8;
const VIEW_PX = 128;
const ATLAS = VIEWS * VIEW_PX;

/** Direction (vers la caméra) de la vue (i, j) : décodage hémi-octaédrique de (u, v) dans [0, 1]². */
export function viewDirection(i: number, j: number, out = new THREE.Vector3()): THREE.Vector3 {
    const u = i / (VIEWS - 1);
    const v = j / (VIEWS - 1);
    const x = u - v;
    const z = u + v - 1;
    const y = Math.max(0, 1 - Math.abs(x) - Math.abs(z));
    return out.set(x, y, z).normalize();
}

/** Inverse de `viewDirection` (direction quelconque de l'hémisphère supérieur → (u, v) dans [0, 1]²). */
export function encodeView(d: THREE.Vector3): [number, number] {
    const s = Math.abs(d.x) + Math.abs(Math.max(d.y, 0)) + Math.abs(d.z) || 1;
    const x = d.x / s;
    const z = d.z / s;
    return [(x + z + 1) / 2, (z - x + 1) / 2];
}

interface Baked {
    albedo: THREE.Texture;
    normal: THREE.Texture;
    /** Centre (hauteur au-dessus du pied) et rayon de la sphère englobante, hauteur de l'arbre. */
    centre: number;
    radius: number;
    height: number;
    target: THREE.RenderTarget;
}

/** Matières de cuisson : écorce en couleurs de sommets, cartes de feuilles ou d'aiguilles découpées. */
function bakeMaterials() {
    const wood = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9 });
    const card = (map: THREE.Texture) => {
        const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.7 });
        const t = texture(map, uv()) as unknown as Node<'vec4'>;
        m.colorNode = vec4(t.rgb.mul(vertexColor().rgb), t.a);
        m.normalNode = transformNormalToView(normalLocal);
        return m;
    };
    const leaf = foliageTexture('leaf');
    const needle = foliageTexture('needle');
    return { wood, cards: card(leaf), needles: card(needle), textures: [leaf, needle] };
}

/** Photographie un arbre sous les 64 directions dans un atlas MRT (albédo, normales monde). */
function bake(renderer: THREE.WebGPURenderer, kind: 'tree' | 'pine', mats: ReturnType<typeof bakeMaterials>): Baked {
    const bins = emptyBins();
    TREE_BUILDERS[kind]!(bins, { type: kind, x: 0, y: 0, z: 0, scale: 1, rot: 0.6 } as Decor);
    const scene = new THREE.Scene();
    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
        [bins.wood, mats.wood],
        [bins.cards, mats.cards],
        [bins.needles, mats.needles],
    ];
    const box = new THREE.Box3();
    for (const [list, material] of parts) {
        if (!list.length) continue;
        const geometry = mergeGeometries(list)!;
        list.forEach((g) => g.dispose());
        geometry.computeBoundingBox();
        box.union(geometry.boundingBox!);
        scene.add(new THREE.Mesh(geometry, material));
    }
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = sphere.radius;
    const target = new THREE.RenderTarget(ATLAS, ATLAS, {
        count: 2,
        type: THREE.UnsignedByteType,
        magFilter: THREE.LinearFilter,
        minFilter: THREE.LinearFilter,
        generateMipmaps: false,
    });
    target.textures[0]!.name = 'output';
    target.textures[1]!.name = 'normal';
    target.textures[0]!.colorSpace = THREE.SRGBColorSpace;
    const camera = new THREE.OrthographicCamera(-r, r, r, -r, 0.01, r * 4);
    const dir = new THREE.Vector3();
    const autoClear = renderer.autoClear;
    const previous = renderer.getRenderTarget();
    const previousMrt = renderer.getMRT();
    const clear = new THREE.Color();
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    renderer.setMRT(mrt({ output: diffuseColor, normal: packNormalToRGB(normalWorld) }));
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.autoClear = false;
    for (let j = 0; j < VIEWS; j += 1)
        for (let i = 0; i < VIEWS; i += 1) {
            viewDirection(i, j, dir);
            // Au zénith, la verticale ne peut servir de « haut » : un soupçon de décalage (comme Matrix4.lookAt).
            if (dir.y > 0.999) dir.set(0, 1, 1e-4).normalize();
            camera.position.copy(sphere.center).addScaledVector(dir, r * 2);
            camera.up.set(0, 1, 0);
            camera.lookAt(sphere.center);
            camera.updateMatrixWorld();
            target.viewport.set(i * VIEW_PX, j * VIEW_PX, VIEW_PX, VIEW_PX);
            renderer.clearDepth();
            renderer.render(scene, camera);
        }
    target.viewport.set(0, 0, ATLAS, ATLAS);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(previous);
    renderer.setMRT(previousMrt);
    renderer.setClearColor(clear, alpha);
    scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    return {
        albedo: target.textures[0]!,
        normal: target.textures[1]!,
        centre: sphere.center.y,
        radius: r,
        height: box.max.y,
        target,
    };
}

/** Matière d'une essence : carte tournée vers la caméra, quatre vues mélangées, éclairée par les normales cuites. */
function impostorMaterial(b: Baked): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ alphaTest: 0.4, roughness: 0.85, metalness: 0 });
    const place = attribute<'vec4'>('place', 'vec4'); // pied (x, y, z), échelle
    const turn = attribute<'vec2'>('turn', 'vec2'); // rotation autour de la verticale, teinte
    const scale = place.w;
    const centre = place.xyz.add(vec3(0, scale.mul(b.centre), 0));
    const toEye = normalize(cameraPosition.sub(centre));
    const right = normalize(cross(vec3(0, 1, 0), toEye));
    const up = cross(toEye, right);
    const corner = uv().mul(2).sub(1);
    m.positionNode = centre.add(right.mul(corner.x).add(up.mul(corner.y)).mul(scale.mul(b.radius)));
    // Direction de regard dans le repère de l'arbre (sans sa rotation), ramenée sur l'hémisphère supérieur.
    const c = cos(turn.x);
    const s = sin(turn.x);
    const local = vec3(toEye.x.mul(c).sub(toEye.z.mul(s)), max(toEye.y, 0), toEye.x.mul(s).add(toEye.z.mul(c)));
    const sum = abs(local.x).add(local.y).add(abs(local.z)).max(1e-4);
    const ox = local.x.div(sum);
    const oz = local.z.div(sum);
    const grid = clamp(vec2(ox.add(oz).add(1), oz.sub(ox).add(1)).mul(0.5 * (VIEWS - 1)), 0, VIEWS - 1.001);
    const cell = clamp(floor(grid), 0, VIEWS - 2);
    const pick = varying(vec4(cell, fract(grid.sub(cell).min(1))), 'vImpostorPick');
    const tone = varying(turn.y, 'vImpostorTone');
    // Lecture d'une vue : la carte est à l'endroit (haut de la vue = haut de l'image).
    const q = uv();
    const at = (di: number, dj: number) => pick.xy.add(vec2(di, dj)).add(vec2(q.x, q.y.oneMinus())).div(VIEWS);
    const w = pick.zw;
    const weights = [
        w.x.oneMinus().mul(w.y.oneMinus()),
        w.x.mul(w.y.oneMinus()),
        w.x.oneMinus().mul(w.y),
        w.x.mul(w.y),
    ] as const;
    const offsets = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
    ] as const;
    let colour: Node<'vec4'> = vec4(0);
    let normal: Node<'vec3'> = vec3(0);
    offsets.forEach(([di, dj], k) => {
        colour = colour.add((texture(b.albedo, at(di, dj)) as unknown as Node<'vec4'>).mul(weights[k]!));
        normal = normal.add((texture(b.normal, at(di, dj)) as unknown as Node<'vec4'>).xyz.mul(weights[k]!));
    });
    m.colorNode = vec4(colour.rgb.div(colour.a.max(0.05)).mul(tone), colour.a);
    // Normale cuite (repère de l'arbre) remise dans le monde avec la rotation de l'instance.
    const nl = normal.div(colour.a.max(0.05)).mul(2).sub(1);
    const nw = vec3(nl.x.mul(c).add(nl.z.mul(s)), nl.y, nl.z.mul(c).sub(nl.x.mul(s)));
    m.normalNode = transformNormalToView(normalize(nw));
    return m;
}

export interface ImpostorForest {
    /** Les arbres lointains, une fois cuits (sinon null : la cuisson attend le GPU). */
    readonly group: THREE.Group;
    dispose(): void;
}

/** Cuisson (le GPU prêt) puis une carte par arbre lointain, en deux essences. */
export function createImpostorForest(
    scene: THREE.Scene,
    renderer: THREE.WebGPURenderer,
    decor: readonly Decor[],
    onReady: () => void
): ImpostorForest {
    const group = new THREE.Group();
    group.name = 'Forêt lointaine';
    group.userData['rainMap'] = false;
    const mats = bakeMaterials();
    const baked: Baked[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const far = decor.filter((d) => d.type === 'farTree');
    for (const kind of ['pine', 'tree'] as const) {
        const b = bake(renderer, kind, mats);
        baked.push(b);
        const conifer = kind === 'pine';
        const list = far.filter((d) => (d.rot ?? 0) % 1 < 0.55 === conifer);
        if (!list.length) continue;
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        const place = new Float32Array(list.length * 4);
        const turn = new Float32Array(list.length * 2);
        list.forEach((d, i) => {
            // Même hauteur que les anciennes silhouettes (sapin 7, feuillu 5,6 × l'échelle).
            const scale = ((conifer ? 7 : 5.6) * (d.scale ?? 1)) / b.height;
            place.set([d.x, d.y, d.z, scale], i * 4);
            turn.set([d.rot ?? 0, 0.78 + ((d.rot ?? 0) % 0.3)], i * 2);
        });
        g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
        g.setAttribute('turn', new THREE.InstancedBufferAttribute(turn, 2));
        g.instanceCount = list.length;
        const material = impostorMaterial(b);
        const mesh = new THREE.Mesh(g, material);
        mesh.frustumCulled = false;
        mesh.userData['rainMap'] = false;
        group.add(mesh);
        geometries.push(g);
        materials.push(material);
    }
    scene.add(group);
    onReady();
    return {
        group,
        dispose() {
            scene.remove(group);
            geometries.forEach((g) => g.dispose());
            materials.forEach((m) => m.dispose());
            baked.forEach((b) => b.target.dispose());
            for (const m of [mats.wood, mats.cards, mats.needles]) m.dispose();
            mats.textures.forEach((t) => t.dispose());
        },
    };
}
