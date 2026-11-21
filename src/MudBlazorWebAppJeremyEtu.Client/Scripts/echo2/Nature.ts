// Végétation et décor générés du Bois des Sources : arbres (Trees.ts), objets modelés (Crafted.ts), sous-bois en
// cartes (Undergrowth.ts). Chaque matière est fusionnée par tranches de 40 cases (la caméra ne dessine que ce qu'elle
// voit, peu d'appels de dessin) ; un attribut « souplesse » (0 au pied, 1 en haut) laisse le vent balancer feuillages
// et herbes ; les feuilles laissent passer la lumière quand on regarde vers le soleil (translucidité). Tout en TSL.

import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
    attribute,
    cameraViewMatrix,
    cos,
    fwidth,
    log2,
    max,
    normalLocal,
    positionLocal,
    positionView,
    pow,
    sin,
    texture,
    transformNormalToView,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
    vertexColor,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { impostorTexture, undergrowthAtlas } from './Atlas.ts';
import { CRAFTED } from './Crafted.ts';
import { bleedTexture, foliageTexture } from './Foliage.ts';
import { emptyBins, type Bins } from './NatureKit.ts';
import { triplanarPbr, type PbrLibrary } from './Pbr.ts';
import { PROP_TYPES } from './PropShapes.ts';
import { plankMaterial } from './PropLook.ts';
import type { Decor } from './Room.ts';
import { SUN_DIRECTION } from './Sky.ts';
import { TREE_BUILDERS } from './Trees.ts';
import { wetSurface } from './Wetness.ts';
import { buildUndergrowth } from './Undergrowth.ts';

/** Vent : déplacement du sommet des plantes selon `sway` et la position (rafales qui traversent la forêt), en TSL. */
export function windy(material: THREE.NodeMaterial, time: UniformNode<'float', number>, strength: number) {
    const p = positionLocal;
    const sway = attribute<'float'>('sway', 'float');
    const gust = sin(time.mul(0.35).add(p.x.mul(0.04)))
        .mul(0.35)
        .add(0.75);
    const wave = sin(time.mul(1.6).add(p.x.mul(0.35)).add(p.z.mul(0.22)))
        .mul(0.6)
        .add(sin(time.mul(2.7).add(p.x.mul(0.9))).mul(0.25))
        .add(sin(time.mul(6.1).add(p.z.mul(2.3))).mul(0.08));
    const across = cos(time.mul(1.3).add(p.z.mul(0.4)));
    const k = sway.mul(strength).mul(gust);
    material.positionNode = p.add(vec3(wave.mul(k), 0, across.mul(k).mul(0.6)));
}

export interface Nature {
    update(time: number): void;
    /** Préréglage : le couvre-sol de détail n'est dessiné qu'en haute et ultra ; ombres des feuillages dès moyenne. */
    setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void;
    /** Les imposteurs octaédriques (Impostors.ts) sont cuits : les anciennes silhouettes croisées s'effacent. */
    useImpostors(): void;
    dispose(): void;
}

/** Fusionne des pièces par tranches de 40 cases selon x (chacune avec sa sphère englobante, pour le tri de vue). */
function chunked(parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
    const byChunk = new Map<number, THREE.BufferGeometry[]>();
    const box = new THREE.Box3();
    for (const g of parts) {
        box.setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
        const key = Math.floor((box.min.x + box.max.x) / 2 / 40);
        const list = byChunk.get(key) ?? [];
        list.push(g);
        byChunk.set(key, list);
    }
    const out: THREE.BufferGeometry[] = [];
    for (const list of byChunk.values()) {
        const merged = mergeGeometries(list);
        list.forEach((g) => g.dispose());
        if (!merged) continue;
        merged.computeBoundingSphere();
        out.push(merged);
    }
    return out;
}

/** Texture d'écorce de bouleau : blanc cassé, lenticelles sombres horizontales, plaques noires au pied. */
function birchTexture(): THREE.DataTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 512;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = '#e8e4da';
    ctx.fillRect(0, 0, 128, 512);
    let k = 7;
    const rnd = () => {
        k = (k * 1664525 + 1013904223) >>> 0;
        return k / 4294967296;
    };
    for (let i = 0; i < 300; i += 1) {
        const y = rnd() * 512;
        const dark = y > 430 ? 0.9 : 0.55;
        ctx.fillStyle = `rgba(40,36,30,${dark * (0.4 + rnd() * 0.6)})`;
        ctx.fillRect(rnd() * 128, y, 6 + rnd() * 30, 1.5 + rnd() * 3);
    }
    const t = bleedTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

const SUN_COLOR = new THREE.Color('#ffe9b8');

/**
 * Matière de cartes (feuilles, aiguilles, sous-bois) : texture à alpha découpé (l'alpha est renforcé au loin, quand
 * la texture se réduit, pour que les couronnes ne s'éclaircissent pas), deux faces aux normales en volume (pas
 * retournées au dos), vent, et lumière à travers les feuilles quand on regarde vers le soleil.
 */
function foliageMaterial(map: THREE.Texture, time: UniformNode<'float', number>, wind: number, back: number) {
    const m = new THREE.MeshStandardNodeMaterial({
        side: THREE.DoubleSide,
        roughness: 0.72,
        metalness: 0,
        alphaTest: 0.42,
    });
    const tex = texture(map, uv()) as unknown as Node<'vec4'>;
    const size = (map.image as { width: number }).width;
    const texels = fwidth(uv().mul(size));
    const lod = max(log2(max(max(texels.x, texels.y), 1)), 0);
    const albedo = tex.rgb.mul(vertexColor().rgb);
    m.colorNode = vec4(albedo, tex.a.mul(lod.mul(0.28).add(1)));
    m.normalNode = transformNormalToView(normalLocal);
    if (back > 0) {
        const sun = uniform(SUN_DIRECTION.clone());
        const sunView = cameraViewMatrix.mul(vec4(sun, 0)).xyz.normalize();
        const facing = max(positionView.normalize().dot(sunView), 0);
        const glow = pow(facing, 4).mul(back);
        m.emissiveNode = albedo.mul(vec3(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b)).mul(glow);
    }
    windy(m, time, wind);
    // Sous la pluie, les feuilles foncent un peu et luisent (cire mouillée) ; pas d'abri : elles sont dessus.
    wetSurface(m, { porosity: 0.3, gloss: 0.6, upward: false });
    return m;
}

interface Built {
    group: THREE.Group;
    /** Les maillages de chaque matière (pour les réglages). */
    meshes: Map<string, THREE.Mesh[]>;
    textures: THREE.Texture[];
}

function stdMaterial(roughness: number, side: THREE.Side = THREE.FrontSide) {
    return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness, metalness: 0, side });
}

/** Les matières de la végétation, par bac. */
function materials(pbr: PbrLibrary, time: UniformNode<'float', number>, textures: THREE.Texture[]) {
    const bark = stdMaterial(0.95);
    triplanarPbr(bark, {
        top: pbr.get('bark_brown_02'),
        side: pbr.get('bark_brown_02'),
        topScale: 0.6,
        sideScale: 0.5,
        tint: 0.4,
    });
    windy(bark, time, 0.05);
    const birchMap = birchTexture();
    const birch = stdMaterial(0.8);
    birch.colorNode = vec4(
        (texture(birchMap, uv().mul(vec2(3, 1))) as unknown as Node<'vec4'>).rgb.mul(vertexColor().rgb),
        1
    );
    windy(birch, time, 0.05);
    wetSurface(birch, { porosity: 0.45, gloss: 0.35, sheltered: true });
    const plant = stdMaterial(0.7, THREE.DoubleSide);
    windy(plant, time, 0.05);
    wetSurface(plant, { porosity: 0.35, gloss: 0.55, sheltered: true });
    const rock = stdMaterial(0.9);
    triplanarPbr(rock, {
        top: pbr.get('mossy_rock'),
        side: pbr.get('mossy_rock'),
        topScale: 0.5,
        sideScale: 0.5,
        tint: 0.35,
    });
    const glow = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.4, metalness: 0 });
    glow.emissiveNode = vertexColor().rgb.mul(0.9);
    const leafMap = foliageTexture('leaf');
    const needleMap = foliageTexture('needle');
    const atlasMap = undergrowthAtlas();
    const farMap = impostorTexture();
    textures.push(birchMap, leafMap, needleMap, atlasMap, farMap);
    const impostor = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1, alphaTest: 0.5 });
    const farTex = texture(farMap, uv()) as unknown as Node<'vec4'>;
    impostor.colorNode = vec4(farTex.rgb.mul(vertexColor().rgb), farTex.a);
    const far = stdMaterial(1);
    return {
        wood: bark,
        birch,
        plant,
        rock,
        glow,
        cards: foliageMaterial(leafMap, time, 0.16, 0.9),
        needles: foliageMaterial(needleMap, time, 0.1, 0.5),
        atlas: foliageMaterial(atlasMap, time, 0.12, 0.6),
        impostor,
        far,
        planks: wetSurface(plankMaterial(), { porosity: 0.6, gloss: 0.35, sheltered: true }),
    } satisfies Record<keyof Bins | 'atlas', THREE.Material>;
}

/** Ombres portées, par bac (le lointain et les petites plantes n'en portent pas). */
const SHADOWS: Record<string, boolean> = {
    wood: true,
    birch: true,
    rock: true,
    planks: true,
    cards: true,
    needles: true,
    glow: false,
};
/** Bacs fusionnés d'un seul tenant (ils entourent le niveau) plutôt que par tranches. */
const WHOLE = new Set(['impostor', 'far']);

export function createNature(scene: THREE.Scene, decor: readonly Decor[], pbr: PbrLibrary): Nature {
    const bins = emptyBins();
    for (const d of decor) {
        if (PROP_TYPES.has(d.type)) continue;
        (TREE_BUILDERS[d.type] ?? CRAFTED[d.type])?.(bins, d);
    }
    const under = buildUndergrowth(decor);
    const time = uniform(0);
    const textures: THREE.Texture[] = [];
    const mats = materials(pbr, time, textures);
    const built: Built = { group: new THREE.Group(), meshes: new Map(), textures };
    const make = (key: string, parts: THREE.BufferGeometry[], material: THREE.Material) => {
        if (!parts.length) return;
        const geometries = WHOLE.has(key) ? [mergeGeometries(parts)!] : chunked(parts);
        if (WHOLE.has(key)) parts.forEach((g) => g.dispose());
        const list: THREE.Mesh[] = [];
        for (const geometry of geometries) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = SHADOWS[key] ?? false;
            mesh.receiveShadow = !WHOLE.has(key);
            mesh.frustumCulled = !WHOLE.has(key);
            built.group.add(mesh);
            list.push(mesh);
        }
        built.meshes.set(key, list);
    };
    for (const key of Object.keys(bins) as (keyof Bins)[]) make(key, bins[key], mats[key]);
    make('atlas', under.base, mats.atlas);
    make('detail', under.detail, mats.atlas);
    scene.add(built.group);

    return {
        update(t) {
            time.value = t;
        },
        useImpostors() {
            for (const m of built.meshes.get('impostor') ?? []) m.visible = false;
        },
        setQuality(quality) {
            for (const m of built.meshes.get('detail') ?? []) m.visible = quality === 'high' || quality === 'ultra';
            for (const key of ['cards', 'needles'])
                for (const m of built.meshes.get(key) ?? []) m.castShadow = quality !== 'low';
        },
        dispose() {
            scene.remove(built.group);
            built.textures.forEach((t) => t.dispose());
            built.group.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry.dispose();
            });
            for (const m of Object.values(mats)) m.dispose();
        },
    };
}
