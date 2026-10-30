// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTES, STORY } from './Catalog.js';
import { createPaintTextures, createBackdropLayers, createIslandGeometry, createLeafGeometry } from './PreviewArt.js';
import { sequencePose, SEQUENCE_SECONDS } from './Choreography.js';

/**
 * @typedef {typeof PALETTES[keyof typeof PALETTES]} Palette
 * @typedef {{ board: string, theme: string, orientation?: string, story: number, tier: number, seed: number, segments?: readonly { height: number }[] | null }} SceneView
 * @typedef {{ material: THREE.MeshBasicMaterial, base: number, opacity: true } | { material: THREE.MeshStandardMaterial, base: number, opacity?: false }} Pulse
 * @typedef {{ group: THREE.Group, x: number, y: number, scale: number, hit: number, defeated: boolean, direction?: number }} Foe
 * @typedef {ReturnType<typeof buildWorld>} World
 * @typedef {{ x: number, y: number, run: boolean, jumpHeld: boolean, downHeld: boolean }} PreviewIntent
 * @typedef {{ kind: string, elapsed: number, duration: number, hit: boolean, fromLift: number }} PreviewAction
 * @typedef {[number, number, number]} Point3
 */

// A deliberately bounded ART PREVIEW, not a platformer engine. Every form is
// authored here: mineral islands, leaf fans, wind instruments and the Sile rig.
/**
 * @param {Palette} palette
 * @param {SceneView} view
 * @param {boolean} portrait
 */
function buildWorld(palette, view, portrait) {
    const root = new THREE.Group();
    /** @type {Set<THREE.BufferGeometry>} */
    const geometries = new Set();
    /** @type {Set<THREE.Material>} */
    const materials = new Set();
    /** @type {Set<THREE.Texture>} */
    const textures = new Set();
    /** @type {Map<string, unknown>} */
    const cache = new Map();
    /** @type {{ leaf: THREE.Mesh, angle: number, phase: number }[]} */
    const leaves = [];
    /** @type {Pulse[]} */
    const pulses = [];
    /** @type {Point3[]} */
    const shardPositions = [];
    /** @type {Foe[]} */
    const foes = [];
    const dummy = new THREE.Object3D();
    /**
     * @template {THREE.BufferGeometry} G
     * @param {G} geometry
     * @returns {G}
     */
    const ownGeometry = geometry => { geometries.add(geometry); return geometry; };
    /**
     * @template {THREE.Material} M
     * @param {M} material
     * @returns {M}
     */
    const ownMaterial = material => { materials.add(material); return material; };
    /**
     * @template {THREE.Texture} T
     * @param {T} map
     * @returns {T}
     */
    const ownTexture = map => { textures.add(map); return map; };
    const painted = createPaintTextures();
    for (const map of Object.values(painted)) ownTexture(map);
    /**
     * @template {THREE.BufferGeometry} G
     * @param {string} key
     * @param {() => G} make
     * @returns {G}
     */
    const geo = (key, make) => {
        if (!cache.has(key)) cache.set(key, ownGeometry(make()));
        return /** @type {G} */ (cache.get(key));
    };
    const sphere = geo('sphere', () => new THREE.SphereGeometry(1, 14, 10));
    const rock = geo('rock', () => new THREE.DodecahedronGeometry(1, 0));
    const cylinder = geo('cylinder', () => new THREE.CylinderGeometry(1, 1, 1, 10));
    const circle = geo('circle', () => new THREE.CircleGeometry(1, 48));
    const leafGeometry = geo('leaf', createLeafGeometry);
    /**
     * @param {string} color
     * @param {{ metal?: number, glow?: number, flat?: boolean, transparent?: boolean, opacity?: number, paint?: string | null, double?: boolean }} [options]
     * @returns {THREE.MeshStandardMaterial}
     */
    const mat = (color, { metal = 0, glow = 0, flat = false, transparent = false, opacity = 1, paint = null, double = false } = {}) => {
        const key = `${color}/${metal}/${glow}/${flat}/${transparent}/${opacity}/${paint}/${double}`;
        if (!cache.has(key)) cache.set(key, ownMaterial(new THREE.MeshStandardMaterial({
            color, metalness: metal, roughness: metal ? 0.38 : 0.83,
            emissive: glow ? color : '#000000', emissiveIntensity: glow,
            flatShading: flat, transparent, opacity, map: paint ? painted[paint] : null,
            side: double ? THREE.DoubleSide : THREE.FrontSide
        })));
        return /** @type {THREE.MeshStandardMaterial} */ (cache.get(key));
    };
    const stone = mat(palette.stone, { paint: 'stone' });
    const moss = mat(palette.moss, { paint: 'moss' });
    const leafMaterial = mat(palette.leaf, { paint: 'leaf', double: true });
    const brass = mat(palette.accent, { metal: 0.5 });
    const light = mat(palette.light, { glow: 0.4 });
    const darkCeramic = mat('#274b43');
    const warmCeramic = mat('#ebbb75', { paint: 'ceramic' });
    const porcelain = mat('#fff0d0', { paint: 'ceramic' });

    /**
     * @template {THREE.Material} M
     * @param {THREE.BufferGeometry} geometry
     * @param {M} material
     * @param {THREE.Object3D} parent
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} [sx]
     * @param {number} [sy]
     * @param {number} [sz]
     * @returns {THREE.Mesh<THREE.BufferGeometry, M>}
     */
    function mesh(geometry, material, parent, x, y, z, sx = 1, sy = sx, sz = sx) {
        const object = new THREE.Mesh(geometry, material);
        object.position.set(x, y, z);
        object.scale.set(sx, sy, sz);
        object.castShadow = true;
        object.receiveShadow = true;
        parent.add(object);
        return object;
    }

    /**
     * @param {readonly Point3[]} points
     * @param {number} radius
     * @param {THREE.Material} material
     * @param {THREE.Object3D} parent
     * @param {number} [segments]
     */
    function tube(points, radius, material, parent, segments = 14) {
        const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
        const geometry = ownGeometry(new THREE.TubeGeometry(curve, segments, radius, 5, false));
        return mesh(geometry, material, parent, 0, 0, 0);
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} [size]
     * @param {boolean} [fan]
     * @param {boolean} [distant]
     */
    function plant(x, y, z, size = 1, fan = false, distant = false) {
        const group = new THREE.Group();
        group.position.set(x, y, z);
        group.scale.setScalar(size);
        root.add(group);
        const material = distant ? mat(palette.distant, { paint: 'leaf', double: true }) : leafMaterial;
        tube([[0, 0, 0], [0.09, 0.9, -0.05], [-0.1, 2, 0], [0.1, 3.1, 0]], 0.065, material, group);
        const count = fan ? 5 : 4;
        for (let index = 0; index < count; index++) {
            const angle = fan ? -1.05 + index * 0.53 : (index % 2 ? 0.65 : -0.8);
            const height = fan ? 1.6 : 0.8 + index * 0.6;
            const leaf = mesh(leafGeometry, material, group, Math.sin(angle) * 0.15, height, 0.04, fan ? 1.1 : 0.9, fan ? 1.04 : 0.78, 1);
            leaf.rotation.z = -angle;
            leaf.rotation.y = index * 0.18;
            leaf.userData.previewAnimated = true;
            // Veins and irregular brush highlights are painted into the original
            // local texture, not an extra draw call per leaf.
            leaves.push({ leaf, angle: leaf.rotation.z, phase: x + index });
        }
        return group;
    }

    /**
     * @param {number} x
     * @param {number} top
     * @param {number} z
     * @param {number} width
     * @param {number} [depth]
     * @param {number} [thickness]
     * @param {boolean} [distant]
     */
    function island(x, top, z, width, depth = 4.8, thickness = 4.4, distant = false) {
        const group = new THREE.Group();
        group.position.set(x, top, z);
        root.add(group);
        const bodyGeometry = geo('islandBody', () => createIslandGeometry(false));
        const capGeometry = geo('islandCap', () => createIslandGeometry(true));
        const rockMaterial = distant ? mat(palette.distant, { flat: true }) : stone;
        const capMaterial = distant ? mat(palette.distant) : moss;
        const body = mesh(bodyGeometry, rockMaterial, group, 0, -0.05, 0, width, thickness, depth);
        body.rotation.y = 0.06;
        mesh(capGeometry, capMaterial, group, 0, 0.02, 0, width, 1, depth);
        if (distant) return group;
        for (let index = 0; index < 7; index++) {
            const px = (index - 3) * width * 0.118;
            const curl = mesh(sphere, moss, group, px, -0.13 - Math.sin(index * 4) * 0.09, depth * 0.43, width * 0.038, 0.25 + Math.cos(index * 7) * 0.12, 0.2);
            curl.rotation.z = Math.sin(index) * 0.2;
        }
        for (let index = 0; index < 4; index++) {
            const bit = mesh(rock, stone, group, (index - 1.5) * width * 0.15, -thickness * 0.73, 0.15, width * 0.15, thickness * 0.55, depth * 0.22);
            bit.rotation.z = (index - 1.5) * 0.23;
        }
        for (let index = 0; index < 3; index++) {
            const px = -width * 0.33 + index * width * 0.31;
            mesh(rock, mat(palette.leaf, { flat: true }), group, px, 0.13, 1.05, 0.35, 0.14, 0.21).rotation.z = index * 0.4;
            const vine = tube([[px, -0.07, depth * 0.38], [px + 0.2, -0.9, depth * 0.42], [px - 0.06, -1.6, depth * 0.43], [px + 0.2, -2.3, depth * 0.4]], 0.035, mat(palette.leaf), group, 11);
            vine.castShadow = false;
            mesh(sphere, leafMaterial, group, px + 0.12, -1.34, depth * 0.43, 0.18, 0.35, 0.065).rotation.z = -0.65;
        }
        return group;
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} [scale]
     * @param {boolean} [fullGate]
     */
    function instrument(x, y, z, scale = 1, fullGate = false) {
        const group = new THREE.Group();
        group.position.set(x, y, z);
        group.scale.setScalar(scale);
        root.add(group);
        const haloMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
        const halo = mesh(circle, haloMaterial, group, 0, fullGate ? 2 : 1.7, -0.25, fullGate ? 2.45 : 1.75);
        halo.castShadow = false;
        halo.receiveShadow = false;
        pulses.push({ material: haloMaterial, base: 0.1, opacity: true });
        if (fullGate) {
            const arc = geo('gateArc', () => new THREE.TorusGeometry(1.65, 0.12, 8, 38, Math.PI));
            mesh(arc, brass, group, 0, 2.05, 0);
            mesh(cylinder, brass, group, -1.65, 1.05, 0, 0.12, 2.15, 0.12);
            mesh(cylinder, brass, group, 1.65, 1.05, 0, 0.12, 2.15, 0.12);
            const innerArc = geo('innerGate', () => new THREE.TorusGeometry(1.4, 0.025, 5, 38, Math.PI));
            mesh(innerArc, light, group, 0, 2.05, 0.02);
            mesh(circle, light, group, 0, 3.56, 0.1, 0.21);
            mesh(circle, brass, group, 0, 3.56, 0.13, 0.08);
        }
        const count = fullGate ? 5 : 4;
        for (let index = 0; index < count; index++) {
            const height = fullGate ? 1.95 + Math.sin(index * 0.85) * 0.48 : 1 + index * 0.42;
            const px = (index - (count - 1) / 2) * 0.42;
            mesh(cylinder, brass, group, px, height / 2 + 0.14, 0.15, 0.09, height, 0.09);
            mesh(circle, stone, group, px, height * 0.79, 0.25, 0.045);
            mesh(sphere, light, group, px, height + 0.18, 0.15, 0.115);
        }
        mesh(cylinder, mat(palette.stone), group, 0, 0.02, 0.05, fullGate ? 1.92 : 1.2, 0.12, 0.6);
        return group;
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} [scale]
     */
    function hazard(x, y, z, scale = 1) {
        const group = new THREE.Group();
        group.position.set(x, y, z);
        group.scale.setScalar(scale);
        root.add(group);
        const material = mat(palette.danger, { flat: true });
        for (let index = 0; index < 3; index++) {
            const cone = geo('thorn', () => new THREE.ConeGeometry(0.31, 1.05, 5));
            const spike = mesh(cone, material, group, (index - 1) * 0.31, 0.43, 0, 0.82, index === 1 ? 1 : 0.7, 0.82);
            spike.rotation.z = (index - 1) * -0.2;
        }
        mesh(rock, stone, group, 0, 0.05, 0, 0.65, 0.18, 0.43);
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} [scale]
     */
    function foe(x, y, z, scale = 1) {
        const group = new THREE.Group();
        group.userData.previewAnimated = true;
        group.position.set(x, y, z);
        group.scale.setScalar(scale);
        root.add(group);
        const shell = mat('#3e5261', { paint: 'bark' });
        const thorn = mat(palette.danger, { paint: 'leaf', double: true });
        mesh(sphere, shell, group, 0, 0.52, 0, 0.48, 0.46, 0.34);
        mesh(sphere, mat('#233d48'), group, 0, 0.52, 0.3, 0.35, 0.23, 0.06);
        for (let index = 0; index < 3; index++) {
            const crown = mesh(leafGeometry, thorn, group, (index - 1) * 0.13, 0.82, 0, 0.36, 0.37, 0.8);
            crown.rotation.z = (index - 1) * -0.57;
        }
        for (const side of [-1, 1]) {
            const eye = mesh(sphere, mat('#ffdb86', { glow: 0.4 }), group, side * 0.135, 0.56, 0.36, 0.065, 0.085, 0.025);
            eye.rotation.z = side * -0.22;
            mesh(cylinder, shell, group, side * 0.27, 0.19, 0, 0.055, 0.29, 0.055).rotation.z = side * -0.18;
            mesh(sphere, mat('#1f3740'), group, side * 0.3, 0.06, 0.07, 0.12, 0.065, 0.16);
        }
        foes.push({ group, x, y, scale, hit: -1, defeated: false });
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} scale
     */
    function forestTree(x, y, z, scale) {
        const group = new THREE.Group();
        group.position.set(x, y, z);
        group.scale.setScalar(scale);
        root.add(group);
        const bark = mat('#456d58', { paint: 'bark' });
        tube([[0, 0, 0], [0.3, 3.1, 0], [-0.8, 6.2, -0.1], [-0.5, 9.5, -0.3], [0.7, 14, 0]], 0.78, bark, group, 28);
        for (const side of [-1, 1]) {
            tube([[0, 0.3, 0], [side * 1.4, 0.1, 0.2], [side * 2.2, -0.2, 0.3], [side * 3.1, 0, 0.4]], 0.23, bark, group);
            tube([[0, 9, 0], [side * 1.7, 10.3, -0.1], [side * 3.9, 11, 0], [side * 5.7, 12.3, 0]], 0.26, bark, group);
        }
        for (let index = 0; index < 12; index++) {
            const angle = (index - 5.5) * 0.2;
            const leaf = mesh(leafGeometry, mat('#376d56', { paint: 'leaf', double: true }), group, Math.sin(index * 4) * 3.6, 11.6 + Math.cos(index * 3) * 0.5, -0.25, 1.8, 2.2, 1.4);
            leaf.rotation.z = angle;
            leaf.rotation.y = Math.sin(index) * 0.45;
        }
        for (let index = 0; index < 3; index++) {
            const px = (index - 1) * 1.8;
            tube([[px, 11.1, 0.1], [px + 0.2, 8.7, 0.2], [px - 0.3, 6.2, 0.3], [px + 0.25, 4.8, 0.2]], 0.035, mat('#64865b'), group, 22);
        }
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    function tideWheel(x, y, z) {
        const group = new THREE.Group();
        group.position.set(x, y, z);
        root.add(group);
        const wheel = geo('tideWheel', () => new THREE.TorusGeometry(2.6, 0.2, 8, 42));
        mesh(wheel, mat('#a9774b', { metal: 0.35, paint: 'bark' }), group, 0, 0, 0);
        mesh(wheel, mat('#438a85', { metal: 0.2 }), group, 0, 0, -0.6, 0.86);
        for (let index = 0; index < 10; index++) {
            const angle = index / 10 * Math.PI * 2;
            const spoke = mesh(cylinder, brass, group, Math.cos(angle) * 1.3, Math.sin(angle) * 1.3, 0, 0.075, 2.5, 0.075);
            spoke.rotation.z = angle - Math.PI / 2;
            const blade = mesh(rock, mat('#7f5b42', { paint: 'bark' }), group, Math.cos(angle) * 2.4, Math.sin(angle) * 2.4, -0.2, 0.52, 0.18, 0.38);
            blade.rotation.z = angle;
        }
    }

    // Sky gradients, distant architecture and clouds: quiet depth, not clutter
    // on the play plane. These are original shaders, no legacy imports.
    const skyMaterial = ownMaterial(new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: { top: { value: new THREE.Color(palette.sky) }, bottom: { value: new THREE.Color(palette.horizon) } },
        vertexShader: 'varying float elevation; void main(){ elevation=position.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float elevation; void main(){ float h=smoothstep(-12.0,55.0,elevation); gl_FragColor=vec4(mix(bottom,top,h),1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
    }));
    const sky = mesh(geo('sky', () => new THREE.SphereGeometry(90, 20, 12)), skyMaterial, root, 0, 0, -8);
    sky.castShadow = false;
    sky.receiveShadow = false;
    const layers = createBackdropLayers(palette, view.theme);
    for (let index = 0; index < layers.length; index++) {
        const material = ownMaterial(new THREE.MeshBasicMaterial({ map: ownTexture(layers[index]), transparent: true, opacity: [0.42, 0.67, 0.94][index], depthWrite: false, toneMapped: false, fog: false }));
        const paintedLayer = mesh(geo('paintedBackdrop', () => new THREE.PlaneGeometry(85, 51)), material, root, 5, 8.5, -34 + index * 10);
        paintedLayer.castShadow = false;
        paintedLayer.receiveShadow = false;
    }
    for (let index = 0; index < 3; index++) {
        const shaftMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.light, transparent: true, opacity: 0.028, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        const shape = new THREE.Shape();
        const x = 2 + index * 7;
        shape.moveTo(x, 24);
        shape.lineTo(x + 0.8, 24);
        shape.lineTo(x + 7.7, -5);
        shape.lineTo(x + 4.2, -5);
        shape.closePath();
        const shaft = mesh(ownGeometry(new THREE.ShapeGeometry(shape)), shaftMaterial, root, 0, 0, -9 - index);
        shaft.castShadow = false;
        shaft.receiveShadow = false;
    }
    const sunMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.light, fog: false }));
    const sun = mesh(circle, sunMaterial, root, portrait ? 6 : 16, 14, -34, 3.1);
    sun.castShadow = false;
    for (let index = 0; index < 3; index++) {
        const material = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.light, transparent: true, opacity: 0.035, depthWrite: false, fog: false }));
        mesh(circle, material, root, sun.position.x, sun.position.y, -34.2 - index * 0.05, 4.1 + index * 1.9).castShadow = false;
    }
    const cloudMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.light, transparent: true, opacity: 0.16, depthWrite: false }));
    for (let index = 0; index < 6; index++) {
        mesh(sphere, cloudMaterial, root, -27 + index * 12, 12 + Math.sin(index * 2) * 3, -28 - (index % 2) * 3, 5 + (index % 3), 0.23, 1).castShadow = false;
    }
    for (let index = 0; index < 5; index++) {
        const x = -34 + index * 12;
        const y = Math.sin(index * 1.8) * 3.8 - 1.5;
        island(x, y - 2, -25 - (index % 3) * 4, 5 + index % 3 * 2, 3, 6 + index % 3 * 2, true);
    }
    if (view.theme === 'jardins') {
        forestTree(-14, -1.5, -7, 1.1);
        forestTree(25, 0, -11, 1.15);
    } else if (view.theme === 'marees') {
        tideWheel(-9, 6.4, -10);
        tideWheel(20, 6.6, -14);
    } else {
        for (let index = 0; index < 7; index++) {
            const crystal = mesh(rock, mat(index % 2 ? '#6ca5b0' : '#465d84', { metal: 0.1 }), root, -19 + index * 8, 7 + Math.sin(index) * 4, -17, 0.7, 3.5 + index % 3, 0.8);
            crystal.rotation.z = Math.sin(index * 2) * 0.3;
        }
    }

    const menu = view.board === 'menu';
    const story = view.board === 'histoire';
    const compact = portrait;
    const layouts = menu
        ? compact ? [[3, 1, 11], [12, 2.6, 5]] : [[8, 1, 17], [23, 2.4, 7]]
        : compact ? [[-5, 1, 8.8], [3.6, 1.7, 5.4], [10.3, 2.6, 5.2]] : [[-7.1, 1, 13], [4, 1.8, 6.2], [13, 2.5, 7.4], [23.2, 1.3, 6.7]];
    for (let index = 0; index < layouts.length; index++) {
        const [x, top, width] = layouts[index];
        const extra = view.board === 'infini' && index > 0 ? (view.segments?.[index]?.height ?? 0) * 0.4 : 0;
        island(x, top + extra, 0, width, 4.7, index === 0 ? 6.3 : 4.7);
        plant(x - width * 0.39, top + extra, -1.3, index === 0 ? 1.12 : 0.65, true);
        if (index > 0) plant(x + width * 0.35, top + extra, -1.4, 0.53);
    }
    const gateX = menu ? compact ? 12.1 : 23.2 : compact ? 10.4 : 13.5;
    const gate = instrument(gateX, menu ? 2.5 : 2.6, -0.52, story ? 1.15 : 0.93, true);
    if (!menu) {
        const highX = compact ? 2.2 : 4.4;
        island(highX, 5.7, -1, compact ? 2.4 : 3.6, 2, 1.55);
        instrument(highX + 0.05, 5.8, -1, 0.48);
        if (!story) {
            hazard(compact ? 11.6 : 15.7, 2.5, 0.32, 0.72 + (view.tier ?? 0) * 0.16);
            if (view.board === 'infini' && view.tier === 2) hazard(22.7, 1.3, 0.25, 0.9);
        }
        for (let index = 0; index < 9; index++) {
            const x = (compact ? -1.4 : -1.9) + index * 0.68;
            const y = 2.35 + Math.sin(index / 8 * Math.PI) * 1.9;
            shardPositions.push([x, y, 0.38]);
        }
        for (let index = 0; index < 4; index++) shardPositions.push([highX - 1 + index * 0.62, 6.42 + Math.sin(index) * 0.2, -0.4]);
        for (let index = 0; index < 4; index++) shardPositions.push([compact ? 7 + index * 0.65 : 8.4 + index * 0.7, 3.9 + Math.sin(index) * 0.6, 0.2]);
    } else {
        for (let index = 0; index < 7; index++) shardPositions.push([compact ? 6 + index * 0.7 : 14.1 + index * 1.02, 3.1 + Math.sin(index / 6 * Math.PI) * 1.8, 0.2]);
    }

    const shardMaterial = mat(palette.accent, { metal: 0.28, glow: 0.34 });
    const shards = new THREE.InstancedMesh(geo('shard', () => new THREE.OctahedronGeometry(1, 0)), shardMaterial, shardPositions.length);
    shards.castShadow = false;
    root.add(shards);
    for (let index = 0; index < shardPositions.length; index++) {
        dummy.position.set(...shardPositions[index]);
        dummy.scale.set(0.13, 0.23, 0.13);
        dummy.updateMatrix();
        shards.setMatrixAt(index, dummy.matrix);
    }
    pulses.push({ material: shardMaterial, base: 0.34 });

    // Connected-limb puppet: ceramic seed body, leaf cap and a warm lantern.
    const hero = new THREE.Group();
    hero.userData.previewAnimated = true;
    const heroBaseX = menu ? compact ? 4.1 : 10.5 : compact ? -5.1 : -6;
    hero.position.set(heroBaseX, 1.06, 0.52);
    const heroScale = menu ? compact ? 1.9 : 1.85 : compact ? 1.48 : 1.43;
    hero.scale.setScalar(heroScale);
    root.add(hero);
    const torso = new THREE.Group();
    hero.add(torso);
    mesh(sphere, warmCeramic, torso, 0, 0.98, 0, 0.5, 0.65, 0.38);
    mesh(sphere, porcelain, torso, 0, 1.71, 0.03, 0.56, 0.51, 0.5);
    mesh(sphere, darkCeramic, torso, 0, 1.7, 0.493, 0.34, 0.21, 0.04);
    /** @type {THREE.Mesh[]} */
    const eyes = [];
    for (const side of [-1, 1]) {
        const eye = mesh(sphere, mat('#fff7dc'), torso, side * 0.155, 1.72, 0.54, 0.14, 0.177, 0.044);
        mesh(sphere, darkCeramic, eye, 0.12, -0.05, 0.89, 0.44, 0.54, 0.5);
        mesh(sphere, light, eye, 0.13, 0.24, 1.3, 0.1, 0.12, 0.18);
        eyes.push(eye);
    }
    tube([[-0.12, 1.52, 0.515], [0, 1.485, 0.53], [0.12, 1.52, 0.515]], 0.018, darkCeramic, torso, 9);
    const capGeometry = geo('cap', () => new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56));
    const cap = mesh(capGeometry, mat('#557954'), torso, 0, 1.86, -0.035, 0.61, 0.46, 0.57);
    cap.rotation.z = 0.21;
    const capLeaf = mesh(sphere, mat('#759863'), torso, 0.3, 2.23, -0.03, 0.4, 0.13, 0.2);
    capLeaf.rotation.z = -0.43;
    mesh(cylinder, darkCeramic, torso, 0, 1.35, 0.015, 0.44, 0.12, 0.32);
    const scarf = mesh(sphere, mat('#3d7562'), torso, -0.65, 1.36, -0.13, 0.7, 0.11, 0.07);
    scarf.rotation.z = -0.13;
    mesh(cylinder, brass, torso, 0.04, 0.98, 0.4, 0.14, 0.31, 0.12);
    const lantern = mesh(sphere, ownMaterial(new THREE.MeshStandardMaterial({ color: '#ffefb2', emissive: '#ffdb83', emissiveIntensity: 0.9, roughness: 0.4 })), torso, 0.04, 0.98, 0.492, 0.086, 0.105, 0.035);
    pulses.push({ material: lantern.material, base: 0.7 });
    /** @type {THREE.Group[]} */
    const arms = [];
    /** @type {THREE.Group[]} */
    const legs = [];
    const sail = new THREE.Group();
    sail.position.set(0, 1.65, -0.38);
    sail.visible = false;
    torso.add(sail);
    for (const side of [-1, 0, 1]) {
        const wing = mesh(leafGeometry, mat('#afcf7e', { paint: 'leaf', double: true }), sail, side * 0.18, 0, 0, 1.45, 0.83, 1.3);
        wing.rotation.z = side * -0.9;
    }
    for (const side of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(side * 0.42, 1.21, 0);
        torso.add(arm);
        mesh(cylinder, warmCeramic, arm, side * 0.06, -0.26, 0, 0.086, 0.51, 0.086).rotation.z = side * 0.16;
        mesh(sphere, mat('#d1aa74'), arm, side * 0.1, -0.51, 0.04, 0.13, 0.135, 0.13);
        arms.push(arm);
        const leg = new THREE.Group();
        leg.position.set(side * 0.21, 0.58, 0.02);
        hero.add(leg);
        mesh(cylinder, mat('#b89969'), leg, 0, -0.2, 0, 0.09, 0.45, 0.09);
        mesh(sphere, darkCeramic, leg, 0, -0.44, 0.1, 0.16, 0.11, 0.24);
        legs.push(leg);
    }
    const contactMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: '#123b30', transparent: true, opacity: 0.22, depthWrite: false }));
    const contact = mesh(circle, contactMaterial, root, heroBaseX, 1.15, 0.55, 0.67, 0.31, 0.67);
    contact.rotation.x = -Math.PI / 2;
    contact.userData.previewAnimated = true;
    contact.castShadow = false;
    contact.receiveShadow = false;
    if (!menu) {
        foe(heroBaseX + 2.2, 1.07, 0.54, 1.08);
        foe(compact ? 5.4 : 5.8, 1.85, 0.45, 0.97);
        foe(compact ? 12.1 : 14.6, 2.57, 0.48, 1.1);
    }
    const impactMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    const impact = mesh(geo('impact', () => new THREE.RingGeometry(0.46, 0.5, 32)), impactMaterial, root, 0, 0, 0.9);
    impact.visible = false;
    impact.castShadow = false;
    const trailGeometry = ownGeometry(new THREE.BufferGeometry());
    const trailPositions = new Float32Array(24 * 3);
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMaterial = ownMaterial(new THREE.LineBasicMaterial({ color: palette.light, transparent: true, opacity: 0.55, depthWrite: false }));
    const trail = new THREE.Line(trailGeometry, trailMaterial);
    trail.visible = false;
    root.add(trail);

    // A line of light makes the third story plan legible even with the sound off.
    if (story && view.story > 0) {
        const chapter = STORY[view.story];
        const trailMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: palette.light, transparent: true, opacity: chapter.gate * 0.55, depthWrite: false }));
        tube([[heroBaseX + 0.4, 2.15, -0.1], [2.3, 3.5, -0.4], [6.5, 3.1, -0.5], [gateX, 4.4, -0.4]], 0.025, trailMaterial, root, 32).castShadow = false;
    }
    const pointData = new Float32Array(72 * 3);
    for (let index = 0; index < 72; index++) {
        pointData[index * 3] = Math.sin(index * 17.3) * 25 + 4;
        pointData[index * 3 + 1] = Math.sin(index * 3.3) * 6 + 4;
        pointData[index * 3 + 2] = Math.cos(index * 7.9) * 5 - 2;
    }
    const pointGeometry = ownGeometry(new THREE.BufferGeometry());
    pointGeometry.setAttribute('position', new THREE.BufferAttribute(pointData, 3));
    const pointMaterial = ownMaterial(new THREE.PointsMaterial({ color: palette.light, size: 0.045, transparent: true, opacity: 0.48, depthWrite: false }));
    const motes = new THREE.Points(pointGeometry, pointMaterial);
    root.add(motes);

    // Batch static opaque sculpture by material. Keep the puppet, swaying leaves,
    // transparent halos and instanced rewards independent. Detail should not mean
    // hundreds of separate draws on a phone merely to consult a mockup.
    root.updateMatrixWorld(true);
    /** @type {Map<THREE.Material, THREE.Mesh[]>} */
    const buckets = new Map();
    root.traverse(object => {
        const item = /** @type {THREE.Mesh} */ (object);
        const material = /** @type {THREE.Material} */ (item.material);
        if (!item.isMesh || /** @type {THREE.InstancedMesh} */ (object).isInstancedMesh || material.transparent || /** @type {THREE.ShaderMaterial} */ (material).isShaderMaterial) return;
        /** @type {THREE.Object3D | null} */
        let node = object;
        for (; node; node = node.parent) if (node.userData.previewAnimated) return;
        const bucket = buckets.get(material);
        if (bucket) bucket.push(item);
        else buckets.set(material, [item]);
    });
    for (const [material, objects] of buckets) {
        if (objects.length < 3) continue;
        const transformed = objects.map(object => (object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone()).applyMatrix4(object.matrixWorld));
        const merged = mergeGeometries(transformed, false);
        for (const geometry of transformed) geometry.dispose();
        if (!merged) continue;
        ownGeometry(merged);
        const sculpture = mesh(merged, material, root, 0, 0, 0);
        sculpture.castShadow = objects.some(object => object.castShadow);
        sculpture.receiveShadow = objects.some(object => object.receiveShadow);
        for (const object of objects) object.removeFromParent();
    }

    return {
        root, hero, torso, capLeaf, scarf, arms, legs, eyes, sail, contact, gate, leaves, pulses,
        shards, shardPositions, dummy, motes, heroBaseX, heroScale, foes, impact,
        restX: heroBaseX, restY: 1.06, trail, trailPositions,
        dispose() {
            for (const geometry of geometries) geometry.dispose();
            for (const material of materials) material.dispose();
            for (const map of textures) map.dispose();
            root.clear();
        }
    };
}

/**
 * @param {HTMLElement} stage
 * @param {SceneView} initialView
 */
export function createPreviewScene(stage, initialView) {
    /** @type {THREE.WebGLRenderer} */
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (error) {
        throw new Error('La prévisualisation WebGL n’est pas disponible. Les maquettes SVG restent consultables.', { cause: error });
    }
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.6));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.dataset.echo = 'preview';
    stage.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-20, 20, 12, -12, 0.1, 160);
    const ambient = new THREE.HemisphereLight('#d8f1cb', '#244f56', 1.55);
    const sun = new THREE.DirectionalLight('#ffedc4', 2.8);
    sun.position.set(-7, 15, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 30;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -12;
    sun.shadow.normalBias = 0.08;
    sun.shadow.bias = -0.0002;
    const rim = new THREE.DirectionalLight('#e3f1d2', 1.1);
    rim.position.set(12, 7, -7);
    scene.add(ambient, sun, rim, sun.target);
    let view = initialView;
    /** @type {World | null} */
    let world = null;
    let disposed = false;
    let portrait = false;
    let seconds = 0;
    /** @type {PreviewAction | null} */
    let action = null;
    /** @type {{ elapsed: number, duration: number, hit: boolean } | null} */
    let attackOverlay = null;
    let width = 0;
    let height = 0;
    let reducedMotion = false;
    let highContrast = false;
    /** @type {PreviewIntent} */
    let intent = { x: 0, y: 0, run: false, jumpHeld: false, downHeld: false };
    let facing = 1;
    const center = new THREE.Vector3();

    function rebuild() {
        if (world) {
            scene.remove(world.root);
            world.dispose();
        }
        const palette = PALETTES[/** @type {keyof typeof PALETTES} */ (view.theme)] ?? PALETTES.jardins;
        scene.background = new THREE.Color(palette.horizon);
        scene.fog = new THREE.Fog(palette.horizon, 45, 112);
        world = buildWorld(palette, view, portrait);
        scene.add(world.root);
        action = null;
        attackOverlay = null;
        facing = 1;
        const chapter = view.board === 'histoire' ? STORY[view.story ?? 0] : null;
        sun.intensity = chapter ? 0.85 + chapter.light * 2 : 2.8;
        ambient.intensity = chapter ? 0.7 + chapter.light * 0.9 : 1.55;
        world.motes.visible = !reducedMotion;
    }

    function resize() {
        if (disposed) return;
        const bounds = stage.getBoundingClientRect();
        width = Math.max(1, bounds.width);
        height = Math.max(1, bounds.height);
        const nextPortrait = width / height < 0.95;
        const changed = nextPortrait !== portrait;
        portrait = nextPortrait;
        const aspect = width / height;
        const frameWidth = portrait ? 16.8 : aspect > 2 ? 34 : 39;
        const frameHeight = frameWidth / aspect;
        camera.left = -frameWidth / 2;
        camera.right = frameWidth / 2;
        camera.top = frameHeight / 2;
        camera.bottom = -frameHeight / 2;
        const centerY = view.board === 'mobile' && view.orientation === 'landscape' ? 1.5 : portrait ? 4.5 : 4;
        center.set(portrait ? view.board === 'menu' ? 1.5 : -0.7 : view.board === 'menu' ? 6.5 : 4, centerY, 0);
        camera.position.set(center.x, center.y + 5.7, 29);
        camera.lookAt(center);
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        renderer.shadowMap.enabled = width > 640;
        if (changed && world) rebuild();
        if (world) renderer.render(scene, camera);
    }

    const observer = new ResizeObserver(resize);
    try {
        resize();
        rebuild();
        observer.observe(stage);
    } catch (error) {
        observer.disconnect();
        /** @type {World | null} */ (world)?.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        throw error;
    }

    return {
        /** @param {SceneView} next */
        setView(next) {
            if (disposed) return;
            const changed = next.board !== view.board || next.theme !== view.theme || next.story !== view.story || next.tier !== view.tier || next.seed !== view.seed;
            view = next;
            resize();
            if (changed) rebuild();
        },
        /** @param {{ reducedMotion: boolean, highContrast: boolean }} settings */
        setSettings(settings) {
            reducedMotion = settings.reducedMotion;
            highContrast = settings.highContrast;
            if (world) world.motes.visible = !reducedMotion;
            renderer.toneMappingExposure = highContrast ? 0.98 : 1.04;
        },
        /** @param {PreviewIntent} next */
        setInput(next) { intent = next; },
        isAirborne: () => !!action && ['jump', 'wallJump', 'groundPound'].includes(action.kind) || !!world && ['saut', 'plané', 'rebond'].includes(world.hero.userData.poseState),
        /** @param {string} kind */
        action(kind) {
            if (disposed || !world) return;
            if (kind === 'attack') {
                attackOverlay = { elapsed: 0, duration: 0.43, hit: false };
                return;
            }
            if (kind === 'sequence') {
                world.restX = world.heroBaseX;
                world.restY = 1.06;
                for (const foe of world.foes) { foe.hit = -1; foe.defeated = false; foe.group.visible = true; foe.group.rotation.z = 0; foe.group.scale.setScalar(foe.scale); }
                facing = 1;
            }
            action = { kind, elapsed: 0, duration: kind === 'sequence' ? SEQUENCE_SECONDS : kind === 'jump' || kind === 'wallJump' ? 1.15 : kind === 'attack' ? 0.43 : 0.55, hit: false, fromLift: Math.max(0, world.hero.position.y - world.restY) };
        },
        /**
         * @param {number} dt
         * @param {{ phase: number }} beat
         * @param {boolean} [animate]
         */
        update(dt, beat, animate = true) {
            if (disposed || !world) return;
            const delta = animate ? Math.min(0.05, Math.max(0, dt)) : 0;
            seconds += delta;
            if (view.board !== 'menu' && intent.x && action?.kind !== 'sequence') {
                // An ergonomic locomotion preview confined to the current display
                // platform. This is NOT a collision / free-platforming simulation.
                const lower = world.restY > 2.1 ? portrait ? 8 : 9.7 : portrait ? -8.6 : -12.6;
                const upper = world.restY > 2.1 ? portrait ? 11.8 : 15.3 : portrait ? -1 : -1.05;
                world.restX = THREE.MathUtils.clamp(world.restX + intent.x * (intent.run ? 11.5 : 6.5) * delta, lower, upper);
                facing = Math.sign(intent.x);
            }
            const sway = reducedMotion ? 0 : Math.sin(seconds * 1.7) * 0.035;
            let lift = 0;
            let move = 0;
            let squeeze = 1;
            let arms = sway;
            let lean = sway * 0.15;
            let run = intent.x && action?.kind !== 'sequence' ? Math.sin(seconds * (intent.run ? 23 : 15)) * Math.abs(intent.x) : 0;
            let striking = 0;
            let poseState = 'repos';
            if (!action && intent.x) { poseState = intent.run ? 'course' : 'marche'; lean = -Math.abs(intent.x) * 0.12; }
            if (!action && intent.downHeld) { poseState = 'accroupi'; squeeze = 0.79; }
            let gliding = false;
            if (action) {
                const heldGlide = action.kind === 'jump' && intent.jumpHeld && action.elapsed > action.duration * 0.47 && action.elapsed < action.duration * 0.87;
                action.elapsed += delta * (heldGlide ? 0.42 : 1);
                const phase = Math.min(1, action.elapsed / action.duration);
                if (action.kind === 'sequence') {
                    const pose = sequencePose(action.elapsed, portrait);
                    move = pose.x - world.restX;
                    lift = pose.y - world.restY;
                    squeeze = pose.squash;
                    lean = pose.lean;
                    run = pose.run;
                    poseState = pose.state;
                    gliding = pose.state === 'plané';
                    arms = gliding ? -1.15 : pose.state === 'saut' ? -0.8 : 0;
                    striking = pose.state === 'frappe' ? Math.sin((action.elapsed - 0.17) / 0.3 * Math.PI) : 0;
                    if (pose.finished) { world.restX = pose.x; world.restY = pose.y; move = 0; lift = 0; }
                } else if (action.kind === 'jump') {
                    const air = Math.max(0, (phase - 0.12) / 0.88);
                    lift = phase < 0.12 ? -Math.sin(phase / 0.12 * Math.PI) * 0.12 : Math.sin(air * Math.PI) * (reducedMotion ? 1.1 : 2.8);
                    squeeze = 1 - Math.sin(phase * Math.PI * 2) * 0.055;
                    arms = -Math.sin(air * Math.PI) * 0.8;
                    gliding = heldGlide;
                    if (gliding) arms = -1.15;
                    poseState = gliding ? 'plané' : 'saut';
                } else if (action.kind === 'wallJump') {
                    lift = Math.sin(phase * Math.PI) * 3.3;
                    move = Math.sin(phase * Math.PI) * -0.8;
                    arms = Math.sin(phase * Math.PI) * 0.9;
                    lean = Math.sin(phase * Math.PI) * 0.12;
                    poseState = 'rebond';
                } else if (action.kind === 'groundPound') {
                    lift = action.fromLift * (1 - Math.min(1, phase / 0.58) ** 2);
                    squeeze = phase > 0.58 ? 1 - Math.sin((phase - 0.58) / 0.42 * Math.PI) * 0.17 : 1.05;
                    arms = 0.8;
                    poseState = 'plongeon';
                }
                if (phase >= 1) action = null;
            }
            if (attackOverlay) {
                attackOverlay.elapsed += delta;
                const phase = Math.min(1, attackOverlay.elapsed / attackOverlay.duration);
                striking = Math.max(striking, Math.sin(phase * Math.PI));
                lean -= striking * 0.14;
                if (!action) poseState = 'frappe';
                if (phase >= 1) attackOverlay = null;
            }
            const hitSource = attackOverlay ?? (action?.kind === 'sequence' ? action : null);
            if (striking > 0.75 && hitSource && !hitSource.hit) {
                hitSource.hit = true;
                const px = world.restX + move;
                const py = world.restY + lift;
                for (const foe of world.foes) {
                    const distance = (foe.x - px) * facing;
                    if (!foe.defeated && distance >= -0.4 && distance <= 2.8 && Math.abs(foe.y - py) < 1.25) {
                        foe.hit = 0;
                        foe.defeated = true;
                        foe.direction = facing;
                        world.impact.position.set(foe.x, foe.y + 0.7, 0.96);
                        world.impact.visible = true;
                    }
                }
            }
            world.hero.position.x = world.restX + move;
            world.hero.position.y = world.restY + lift;
            world.hero.rotation.z = action?.kind === 'sequence' || poseState === 'frappe' ? lean : -move * 0.06 + lean;
            world.hero.scale.y = world.heroScale * squeeze;
            world.hero.scale.x = world.heroScale * facing;
            world.sail.visible = gliding;
            world.sail.rotation.z = reducedMotion ? 0 : sway * 0.6;
            world.torso.position.y = sway;
            world.arms[0].rotation.z = arms - 0.16 - run * 0.5;
            world.arms[1].rotation.z = -arms + 0.16 + run * 0.5 + striking * 1.55;
            world.legs[0].rotation.z = arms * 0.42 + run * 0.58;
            world.legs[1].rotation.z = -arms * 0.42 - run * 0.58;
            world.scarf.rotation.z = -0.13 + sway;
            world.capLeaf.rotation.z = -0.43 - sway;
            const blink = reducedMotion ? 1 : seconds % 5.6 > 5.44 ? 0.17 : 1;
            for (const eye of world.eyes) eye.scale.y = 0.177 * blink;
            world.contact.position.x = world.hero.position.x;
            world.contact.position.y = world.restY + 0.08;
            world.contact.material.opacity = 0.22 / (1 + Math.max(0, lift) * 0.65);
            let impactAge = 2;
            for (const foe of world.foes) {
                if (foe.hit >= 0) {
                    foe.hit += delta;
                    impactAge = Math.min(impactAge, foe.hit);
                    foe.group.position.x = foe.x + Math.sin(Math.min(1, foe.hit / 0.9) * Math.PI / 2) * 0.9 * (foe.direction ?? 1);
                    foe.group.position.y = foe.y + Math.sin(Math.min(1, foe.hit / 0.9) * Math.PI) * 0.7;
                    foe.group.rotation.z = -Math.min(1, foe.hit / 0.7) * 1.1;
                    foe.group.scale.y = foe.scale * (1 - Math.sin(Math.min(1, foe.hit / 0.9) * Math.PI) * 0.18);
                    if (foe.hit > 0.9) foe.group.visible = false;
                } else {
                    foe.group.position.x = foe.x + (reducedMotion ? 0 : Math.sin(seconds * 2 + foe.x) * 0.055);
                    foe.group.position.y = foe.y + (reducedMotion ? 0 : Math.sin(seconds * 2.8 + foe.x) * 0.035);
                }
            }
            world.impact.visible = impactAge < 0.4;
            world.impact.material.opacity = Math.max(0, 1 - impactAge / 0.4) * 0.65;
            world.impact.scale.setScalar(1 + impactAge * 3.7);
            world.trail.visible = !reducedMotion && poseState === 'course';
            for (let index = 23; index > 0; index--) {
                world.trailPositions[index * 3] = world.trailPositions[(index - 1) * 3];
                world.trailPositions[index * 3 + 1] = world.trailPositions[(index - 1) * 3 + 1];
                world.trailPositions[index * 3 + 2] = 0.62;
            }
            world.trailPositions[0] = world.hero.position.x;
            world.trailPositions[1] = world.hero.position.y + 1.1;
            world.trailPositions[2] = 0.62;
            world.trail.geometry.attributes.position.needsUpdate = true;
            world.hero.userData.poseState = poseState;
            const originalCenterX = portrait ? view.board === 'menu' ? 1.5 : -0.7 : view.board === 'menu' ? 6.5 : 4;
            const followX = view.board === 'menu' ? originalCenterX : Math.min(portrait ? 7.8 : 12, Math.max(originalCenterX, world.hero.position.x + (portrait ? 4.1 : 8)));
            center.x = THREE.MathUtils.lerp(center.x, followX, reducedMotion ? 1 : Math.min(1, delta * 3.5));
            camera.position.set(center.x, center.y + 5.7, 29);
            camera.lookAt(center);
            for (const leaf of world.leaves) leaf.leaf.rotation.z = leaf.angle + (reducedMotion ? 0 : Math.sin(seconds * 0.8 + leaf.phase) * 0.026);
            for (let index = 0; index < world.shardPositions.length; index++) {
                const position = world.shardPositions[index];
                world.dummy.position.set(position[0], position[1] + (reducedMotion ? 0 : Math.sin(seconds * 1.4 + index) * 0.09), position[2]);
                world.dummy.rotation.set(0, reducedMotion ? 0.3 : seconds * 0.8 + index * 0.2, 0);
                world.dummy.scale.set(0.13, 0.23, 0.13);
                world.dummy.updateMatrix();
                world.shards.setMatrixAt(index, world.dummy.matrix);
            }
            world.shards.instanceMatrix.needsUpdate = true;
            const strength = reducedMotion ? 0 : (1 - beat.phase) ** 3;
            for (const pulse of world.pulses) {
                if (pulse.opacity) pulse.material.opacity = pulse.base + strength * 0.05;
                else pulse.material.emissiveIntensity = pulse.base + strength * 0.16;
            }
            world.motes.position.y = reducedMotion ? 0 : Math.sin(seconds * 0.22) * 0.2;
            renderer.render(scene, camera);
        },
        snapshot: () => ({ width, height, portrait, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, hero: world ? { x: world.hero.position.x, y: world.hero.position.y, pose: world.hero.userData.poseState } : null, enemies: world?.foes.filter(foe => !foe.defeated).length ?? 0, input: intent }),
        dispose() {
            if (disposed) return;
            disposed = true;
            observer.disconnect();
            world?.dispose();
            world = null;
            scene.clear();
            sun.shadow.map?.dispose();
            renderer.renderLists.dispose();
            renderer.dispose();
            renderer.domElement.remove();
            renderer.forceContextLoss();
        }
    };
}
