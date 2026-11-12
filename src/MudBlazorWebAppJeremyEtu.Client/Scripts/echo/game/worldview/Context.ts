import * as THREE from 'three/webgpu';
import { WORLD_PALETTES, canvasTexture, terrainPainting } from '../Art.ts';
import type { Level } from '../Simulation.ts';
import { required } from '../../../shared/required.ts';

export function context2d(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas unavailable');
    return context;
}

// A painting's plate: the title in the display face with a dark outline, the line under it in the UI face.
export function labelTexture(title: string, subtitle: string, color: string) {
    const image = document.createElement('canvas');
    image.width = 768;
    image.height = 192;
    const context = context2d(image);
    context.textAlign = 'center';
    context.lineJoin = 'round';
    context.lineWidth = 12;
    context.strokeStyle = '#0d1f1b';
    context.font = '44px "Archivo Black", "Space Grotesk", sans-serif';
    context.strokeText(title, 384, 76, 720);
    context.fillStyle = color;
    context.fillText(title, 384, 76, 720);
    context.lineWidth = 8;
    context.font = '700 28px "Space Grotesk", sans-serif';
    context.strokeText(subtitle, 384, 128, 700);
    context.fillStyle = '#ffe3a1';
    context.fillText(subtitle, 384, 128, 700);
    return canvasTexture(image);
}

// One colour per difficulty, shared by the painting plates and the prompt (see EchoGame.css, data-tier).
export const TIER_COLORS: Readonly<Record<number, string>> = Object.freeze({
    1: '#7fd16b',
    2: '#ffb84d',
    3: '#ff6a5c',
});

function starPath(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
    context.beginPath();
    for (let point = 0; point < 10; point++) {
        const angle = -Math.PI / 2 + (point * Math.PI) / 5;
        const r = point % 2 ? radius * 0.46 : radius;
        context[point ? 'lineTo' : 'moveTo'](cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    }
    context.closePath();
}

// A painting's plate: the title, then the difficulty (three pips and its name in the difficulty colour) and the
// three stars earned so far, drawn as stars (gold when won, dark when not) instead of text glyphs.
export function plateTexture(title: string, difficulty: string, tier: number, stars: number) {
    const image = document.createElement('canvas');
    image.width = 1024;
    image.height = 200;
    const context = context2d(image);
    const accent = TIER_COLORS[tier] ?? TIER_COLORS[1] ?? '#7fd16b';
    // Lettering only: the plank behind it is the same wood and gold as the frame (see addPortalLabel).
    context.textAlign = 'center';
    context.font = '88px "Archivo Black", "Space Grotesk", sans-serif';
    context.fillStyle = 'rgb(20 9 2 / 0.75)';
    context.fillText(title, 514, 96, 940);
    context.fillStyle = '#f7dc96';
    context.fillText(title, 512, 92, 940);
    context.font = '800 46px "Space Grotesk", sans-serif';
    context.textAlign = 'left';
    const word = difficulty.toUpperCase();
    const wordWidth = context.measureText(word).width;
    const total = wordWidth + 56 + 3 * 76;
    let x = 512 - total / 2;
    context.fillStyle = 'rgb(20 9 2 / 0.75)';
    context.fillText(word, x + 2, 181);
    context.fillStyle = accent;
    context.fillText(word, x, 178);
    x += wordWidth + 56;
    context.lineJoin = 'round';
    for (let star = 0; star < 3; star++) {
        starPath(context, x + 36 + star * 76, 162, 35);
        context.lineWidth = 5;
        if (star < stars) {
            context.fillStyle = accent;
            context.fill();
            context.strokeStyle = '#fff1b8';
        } else {
            context.fillStyle = 'rgb(20 9 2 / 0.55)';
            context.fill();
            context.strokeStyle = '#c99a4a';
        }
        context.stroke();
    }
    return canvasTexture(image);
}

export function createBuildContext(level: Level, root: THREE.Group) {
    const palette = WORLD_PALETTES[level.theme] ?? required(WORLD_PALETTES['jardins'], 'WORLD_PALETTES.jardins');
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const maps = new Set<THREE.Texture>();
    const geometryCache = new Map<string, THREE.BufferGeometry>();
    const basicCache = new Map<string, THREE.MeshBasicMaterial>();
    const ownGeometry = <T extends THREE.BufferGeometry>(value: T): T => {
        geometries.add(value);
        return value;
    };
    const ownMaterial = <T extends THREE.Material>(value: T): T => {
        materials.add(value);
        return value;
    };
    const ownMap = <T extends THREE.Texture>(value: T): T => {
        maps.add(value);
        return value;
    };
    const geometry = (key: string, make: () => THREE.BufferGeometry) => {
        let cached = geometryCache.get(key);
        if (!cached) {
            cached = ownGeometry(make());
            geometryCache.set(key, cached);
        }
        return cached;
    };
    const basic = (color: THREE.ColorRepresentation, extra: THREE.MeshBasicMaterialParameters = {}) => {
        if (Object.keys(extra).length)
            return ownMaterial(new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra }));
        const key = `basic/${typeof color === 'object' ? color.getHexString() : String(color)}`;
        let cached = basicCache.get(key);
        if (!cached) {
            cached = ownMaterial(new THREE.MeshBasicMaterial({ color, toneMapped: false }));
            basicCache.set(key, cached);
        }
        return cached;
    };
    const mesh = <G extends THREE.BufferGeometry, M extends THREE.Material | THREE.Material[]>(
        geo: G,
        mat: M,
        x: number,
        y: number,
        z: number,
        sx = 1,
        sy = sx,
        sz = sx,
        parent: THREE.Object3D = root
    ): THREE.Mesh<G, M> => {
        const object = new THREE.Mesh(geo, mat);
        object.position.set(x, y, z);
        object.scale.set(sx, sy, sz);
        parent.add(object);
        return object;
    };
    const tube = (
        points: [number, number, number][],
        radius: number,
        material: THREE.Material,
        parent: THREE.Object3D = root
    ) => {
        const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
        const geo = ownGeometry(new THREE.TubeGeometry(curve, 28, radius, 5, false));
        return mesh(geo, material, 0, 0, 0, 1, 1, 1, parent);
    };
    const plane = geometry('plane', () => new THREE.PlaneGeometry(1, 1));
    const sphere = geometry('sphere', () => new THREE.SphereGeometry(1, 12, 8));
    const box = geometry('box', () => new THREE.BoxGeometry(1, 1, 1));
    const soil = ownMap(terrainPainting(level.theme));
    soil.wrapS = THREE.RepeatWrapping;
    const front = basic('#ffffff', { map: soil });
    const sides = ownMaterial(new THREE.MeshStandardMaterial({ color: palette.dark, roughness: 0.95 }));
    const moss = basic(palette.edge);
    const wood = ownMaterial(new THREE.MeshStandardMaterial({ color: '#906638', roughness: 0.67 }));
    const gold = ownMaterial(new THREE.MeshStandardMaterial({ color: '#d8b775', metalness: 0.28, roughness: 0.45 }));
    return {
        root,
        palette,
        geometries,
        materials,
        maps,
        ownGeometry,
        ownMaterial,
        ownMap,
        geometry,
        basic,
        mesh,
        tube,
        plane,
        sphere,
        box,
        front,
        sides,
        moss,
        wood,
        gold,
    };
}

export type BuildContext = ReturnType<typeof createBuildContext>;
