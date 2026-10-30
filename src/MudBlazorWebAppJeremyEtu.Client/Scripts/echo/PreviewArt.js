// @ts-check
import * as THREE from 'three';

// Original painted textures and layered scenery, drawn locally. Nothing is
// downloaded, traced or extracted from a reference game. This hybrid 2.5D
// presentation intentionally puts illustrated depth behind sculpted 3D playforms.
/** @param {number} seed */
function randomSource(seed) {
    let value = seed;
    return () => {
        value ^= value << 13;
        value ^= value >>> 17;
        value ^= value << 5;
        return (value >>> 0) / 4294967296;
    };
}

/**
 * @param {number} width
 * @param {number} height
 */
function canvas(width, height) {
    const element = document.createElement('canvas');
    element.width = width;
    element.height = height;
    return element;
}

/** @param {HTMLCanvasElement} image */
function texture(image) {
    const result = new THREE.CanvasTexture(image);
    result.colorSpace = THREE.SRGBColorSpace;
    result.anisotropy = 2;
    return result;
}

/** @typedef {{ distant: string, moss: string }} BackdropPalette */

export function createPaintTextures() {
    /** @type {Record<string, THREE.CanvasTexture>} */
    const maps = {};
    for (const kind of ['leaf', 'moss', 'stone', 'bark', 'ceramic']) {
        const image = canvas(192, 256);
        const context = /** @type {CanvasRenderingContext2D} */ (image.getContext('2d'));
        const random = randomSource(9067 + kind.length * 51);
        const base = context.createLinearGradient(0, 0, 192, kind === 'stone' ? 256 : 0);
        base.addColorStop(0, kind === 'leaf' ? '#8eae9b' : '#a7b5a7');
        base.addColorStop(0.48, '#f7f3dc');
        base.addColorStop(1, '#9eafa2');
        context.fillStyle = base;
        context.fillRect(0, 0, 192, 256);
        for (let index = 0; index < 1100; index++) {
            const x = random() * 192;
            const y = random() * 256;
            context.globalAlpha = 0.02 + random() * 0.1;
            context.fillStyle = index % 3 ? '#fffde6' : '#264d48';
            context.beginPath();
            context.ellipse(x, y, 1 + random() * (kind === 'moss' ? 7 : 3), 1 + random() * 5, random(), 0, Math.PI * 2);
            context.fill();
        }
        context.globalAlpha = 0.45;
        context.strokeStyle = '#f8f5d8';
        context.lineWidth = kind === 'leaf' ? 2 : 0.7;
        if (kind === 'leaf') {
            context.beginPath();
            context.moveTo(94, 256);
            context.bezierCurveTo(88, 170, 109, 63, 96, 0);
            context.stroke();
            for (let index = 1; index < 11; index++) {
                const y = index * 22;
                for (const direction of [-1, 1]) {
                    context.beginPath();
                    context.moveTo(97, y);
                    context.quadraticCurveTo(97 + direction * 32, y - 4, 97 + direction * 86, y - 28);
                    context.stroke();
                }
            }
        } else if (kind === 'bark' || kind === 'stone') {
            for (let index = 0; index < 17; index++) {
                const x = index * 13;
                context.strokeStyle = index % 3 ? '#53716a' : '#f3eed0';
                context.globalAlpha = index % 3 ? 0.14 : 0.34;
                context.lineWidth = 0.8 + random() * 2;
                context.beginPath();
                context.moveTo(x, -20);
                context.bezierCurveTo(x - 22, 76, x + 36, 155, x - 8, 275);
                context.stroke();
            }
        }
        context.globalAlpha = 1;
        maps[kind] = texture(image);
        if (kind !== 'leaf' && kind !== 'ceramic') {
            maps[kind].wrapS = THREE.RepeatWrapping;
            maps[kind].wrapT = THREE.RepeatWrapping;
            maps[kind].repeat.set(kind === 'moss' ? 3 : 1, kind === 'moss' ? 2 : 1);
        }
    }
    return maps;
}

/**
 * @param {CanvasRenderingContext2D} context
 * @param {number} x
 * @param {number} y
 * @param {number} length
 * @param {number} angle
 * @param {string} color
 * @param {string} highlight
 * @param {() => number} random
 */
function paintedLeaf(context, x, y, length, angle, color, highlight, random) {
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    const width = length * (0.26 + random() * 0.16);
    const gradient = context.createLinearGradient(-width, -length / 2, width, 0);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.65, highlight);
    gradient.addColorStop(1, color);
    context.fillStyle = gradient;
    context.beginPath();
    context.moveTo(0, 0);
    context.bezierCurveTo(-width, -length * 0.34, -width * 0.75, -length * 0.87, 0, -length);
    context.bezierCurveTo(width * 0.54, -length * 0.85, width, -length * 0.31, 0, 0);
    context.fill();
    context.strokeStyle = highlight;
    context.globalAlpha *= 0.4;
    context.lineWidth = Math.max(0.6, length / 160);
    context.beginPath();
    context.moveTo(0, -4);
    context.quadraticCurveTo(width * 0.1, -length * 0.55, 0, -length * 0.93);
    context.stroke();
    context.restore();
}

/**
 * @param {CanvasRenderingContext2D} context
 * @param {number} x
 * @param {number} foot
 * @param {number} size
 * @param {BackdropPalette} palette
 * @param {() => number} random
 * @param {number} layer
 */
function paintedTree(context, x, foot, size, palette, random, layer) {
    context.save();
    context.translate(x, foot);
    context.scale(size, size);
    const gradient = context.createLinearGradient(-65, -550, 75, -350);
    gradient.addColorStop(0, layer === 0 ? palette.distant : '#244f4b');
    gradient.addColorStop(0.46, layer === 0 ? palette.moss : '#6a9973');
    gradient.addColorStop(0.75, layer === 0 ? palette.distant : '#396958');
    gradient.addColorStop(1, layer === 0 ? palette.distant : '#193f40');
    context.fillStyle = gradient;
    context.beginPath();
    context.moveTo(-132, 28);
    context.bezierCurveTo(-60, -33, -24, -105, -47, -213);
    context.bezierCurveTo(-84, -386, -43, -480, -90, -623);
    context.lineTo(68, -641);
    context.bezierCurveTo(102, -500, 48, -400, 83, -257);
    context.bezierCurveTo(117, -102, 77, -37, 166, 27);
    context.bezierCurveTo(77, 21, 43, 16, 10, -11);
    context.bezierCurveTo(-46, 20, -67, 18, -132, 28);
    context.fill();
    // Twisting roots and branches create an organic frame, never a copied layout.
    context.strokeStyle = layer === 0 ? palette.distant : '#3b6b58';
    context.lineCap = 'round';
    context.lineWidth = 25;
    for (const direction of [-1, 1]) {
        context.beginPath();
        context.moveTo(direction * 12, -427);
        context.bezierCurveTo(direction * 137, -487, direction * 182, -451, direction * 280, -532);
        context.stroke();
        context.lineWidth = 12;
        context.beginPath();
        context.moveTo(direction * 34, -63);
        context.bezierCurveTo(direction * 122, -44, direction * 129, 5, direction * 231, 11);
        context.stroke();
        context.lineWidth = 25;
    }
    for (let index = 0; index < 28; index++) {
        const offset = -40 + random() * 100;
        context.strokeStyle = index % 3 ? '#c2d691' : '#102f39';
        context.globalAlpha = index % 3 ? 0.12 : 0.2;
        context.lineWidth = 1 + random() * 3;
        context.beginPath();
        context.moveTo(offset - 15, -620);
        context.bezierCurveTo(offset + 53, -395, offset - 69, -251, offset + 24, -32);
        context.stroke();
    }
    context.globalAlpha = 1;
    for (let index = 0; index < 72; index++) {
        const px = (random() - 0.5) * 600;
        const py = -575 + (random() - 0.5) * 170;
        paintedLeaf(context, px, py, 48 + random() * 90, (random() - 0.5) * 2.7,
            layer === 0 ? palette.distant : index % 4 ? '#265f50' : '#174047',
            layer === 0 ? palette.moss : '#73966b', random);
    }
    if (layer > 0) for (let index = 0; index < 8; index++) {
        const px = (random() - 0.5) * 310;
        const drop = 100 + random() * 220;
        context.strokeStyle = '#42765c';
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(px, -545);
        context.bezierCurveTo(px - 14, -445, px + 12, -390, px - 14, -545 + drop);
        context.stroke();
        for (let leaf = 0; leaf < 7; leaf++) paintedLeaf(context, px - 4, -526 + leaf * drop / 7, 20 + random() * 12, leaf % 2 ? 1 : -1, '#42785d', '#a3bd78', random);
    }
    context.restore();
}

/**
 * @param {CanvasRenderingContext2D} context
 * @param {BackdropPalette} palette
 * @param {() => number} random
 * @param {number} layer
 */
function paintedTide(context, palette, random, layer) {
    const width = context.canvas.width;
    const height = context.canvas.height;
    const gradient = context.createLinearGradient(0, height * 0.6, 0, height);
    gradient.addColorStop(0, '#87c9bc');
    gradient.addColorStop(1, '#164d62');
    context.fillStyle = gradient;
    context.globalAlpha = layer === 0 ? 0.8 : 0.3;
    context.fillRect(0, height * 0.7, width, height * 0.3);
    context.globalAlpha = 1;
    for (let index = 0; index < 7; index++) {
        const x = index * 245 + 50;
        const base = height * 0.73;
        const tall = 210 + random() * 270;
        context.strokeStyle = layer === 0 ? palette.distant : '#965d43';
        context.lineWidth = 28;
        context.beginPath();
        context.moveTo(x - 53, base);
        context.lineTo(x - 53, base - tall);
        context.bezierCurveTo(x - 53, base - tall - 68, x + 76, base - tall - 68, x + 76, base - tall);
        context.lineTo(x + 76, base);
        context.stroke();
        context.strokeStyle = '#f0b97d';
        context.lineWidth = 2;
        context.stroke();
        for (let pipe = 0; pipe < 4; pipe++) {
            context.strokeStyle = '#5f8b79';
            context.lineWidth = 5;
            context.beginPath();
            context.moveTo(x - 22 + pipe * 21, base);
            context.lineTo(x - 22 + pipe * 21, base - tall * 0.72);
            context.stroke();
        }
        for (let leaf = 0; leaf < 8; leaf++) paintedLeaf(context, x, base - 7, 70 + random() * 45, (leaf - 4) * 0.27, '#27776a', '#a2cba1', random);
    }
    for (let index = 0; index < 70; index++) {
        const y = height * 0.74 + random() * height * 0.26;
        context.strokeStyle = index % 2 ? '#c0e2bf' : '#317e82';
        context.globalAlpha = 0.2;
        context.lineWidth = 1 + random() * 2;
        context.beginPath();
        const x = random() * width;
        context.moveTo(x, y);
        context.quadraticCurveTo(x + 60, y - 5, x + 130, y);
        context.stroke();
    }
    context.globalAlpha = 1;
}

/**
 * @param {CanvasRenderingContext2D} context
 * @param {BackdropPalette} palette
 * @param {() => number} random
 * @param {number} layer
 */
function paintedConstellation(context, palette, random, layer) {
    const width = context.canvas.width;
    const height = context.canvas.height;
    for (let index = 0; index < 150; index++) {
        const x = random() * width;
        const y = random() * height * 0.8;
        context.fillStyle = index % 5 ? '#d3d7cd' : '#ffe6a6';
        context.globalAlpha = 0.2 + random() * 0.6;
        context.beginPath();
        context.arc(x, y, 0.6 + random() * 1.7, 0, Math.PI * 2);
        context.fill();
    }
    context.globalAlpha = 1;
    for (let index = 0; index < 7; index++) {
        const x = index * 243;
        const y = height * 0.86 - random() * 150;
        const radius = 65 + random() * 65;
        const gradient = context.createLinearGradient(x - radius, y - 250, x + radius, y);
        gradient.addColorStop(0, '#374764');
        gradient.addColorStop(0.5, layer === 0 ? palette.distant : '#769f9e');
        gradient.addColorStop(1, '#313b58');
        context.fillStyle = gradient;
        context.beginPath();
        context.moveTo(x - radius, y);
        context.lineTo(x - radius * 0.65, y - 125);
        context.lineTo(x + 12, y - 335 - random() * 120);
        context.lineTo(x + radius * 0.45, y - 133);
        context.lineTo(x + radius, y);
        context.closePath();
        context.fill();
        context.strokeStyle = '#c2d9c3';
        context.globalAlpha = 0.25;
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(x + 12, y - 310);
        context.lineTo(x + 10, y - 45);
        context.stroke();
        context.globalAlpha = 1;
    }
}

/**
 * @param {BackdropPalette} palette
 * @param {string} theme
 */
export function createBackdropLayers(palette, theme) {
    return Array.from({ length: 3 }, (_, layer) => {
        const image = canvas(1280, 768);
        const context = /** @type {CanvasRenderingContext2D} */ (image.getContext('2d'));
        const random = randomSource(57293 + layer * 243);
        if (theme === 'marees') paintedTide(context, palette, random, layer);
        else if (theme === 'orage') paintedConstellation(context, palette, random, layer);
        else {
            const positions = layer === 0 ? [-100, 180, 490, 840, 1110, 1420] : layer === 1 ? [120, 700, 1250] : [-110, 1370];
            for (const x of positions) paintedTree(context, x, 705 + random() * 40, layer === 0 ? 0.9 : layer === 1 ? 1.1 : 1.6, palette, random, layer);
            for (let index = 0; index < (layer === 2 ? 50 : 90); index++) {
                const x = random() * 1280;
                const y = 738 + random() * 40;
                paintedLeaf(context, x, y, 45 + random() * 95, (random() - 0.5) * 2.9, layer === 2 ? '#153f41' : '#376c54', '#80a56c', random);
            }
        }
        // Fine translucent speckles and brush marks, not a photographic noise map.
        for (let index = 0; index < 1500; index++) {
            context.fillStyle = index % 3 ? '#d3e3a7' : '#173f47';
            context.globalAlpha = 0.02 + random() * 0.04;
            context.fillRect(random() * 1280, random() * 768, 1 + random() * 3, 1 + random() * 2);
        }
        return texture(image);
    });
}

/** @param {boolean} [moss] */
export function createIslandGeometry(moss = false) {
    const slices = 28;
    const profile = moss ? [[0.49, 0.08], [0.525, 0], [0.49, -0.18]] : [[0.5, 0], [0.555, -0.13], [0.49, -0.36], [0.33, -0.72], [0.11, -1]];
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const uvs = [];
    /** @type {number[]} */
    const indices = [];
    for (let ring = 0; ring < profile.length; ring++) {
        for (let slice = 0; slice <= slices; slice++) {
            const angle = slice / slices * Math.PI * 2;
            const perturb = 1 + Math.sin(angle * 5 + ring * 0.52) * 0.045 + Math.sin(angle * 9) * 0.018;
            positions.push(Math.cos(angle) * profile[ring][0] * perturb, profile[ring][1], Math.sin(angle) * profile[ring][0] * perturb);
            uvs.push(slice / slices, ring / (profile.length - 1));
            if (ring < profile.length - 1 && slice < slices) {
                const a = ring * (slices + 1) + slice;
                const b = a + slices + 1;
                indices.push(a, a + 1, b, b, a + 1, b + 1);
            }
        }
    }
    const cap = positions.length / 3;
    positions.push(0, profile[0][1], 0);
    uvs.push(0.5, 0.5);
    for (let slice = 0; slice < slices; slice++) indices.push(cap, slice + 1, slice);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

export function createLeafGeometry() {
    const rows = 16;
    const columns = 6;
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const uvs = [];
    /** @type {number[]} */
    const indices = [];
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
        const t = row / rows;
        const u = column / columns;
        const side = u * 2 - 1;
        const width = Math.sin(t * Math.PI) * 0.54 * (0.85 + t * 0.22);
        positions.push(side * width + Math.sin(t * Math.PI) * 0.13, t * 2.3, Math.sin(t * Math.PI) * 0.18 - Math.abs(side) * width * 0.33);
        uvs.push(u, t);
        if (row < rows && column < columns) {
            const a = row * (columns + 1) + column;
            const b = a + columns + 1;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}
