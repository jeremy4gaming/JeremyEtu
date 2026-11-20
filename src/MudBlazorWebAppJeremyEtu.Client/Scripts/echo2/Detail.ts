// Détail des matières (sans fichier image) : textures de mousse, de roche fissurée et d'écorce, générées au
// chargement et répétables sans couture, posées en projection triplanaire selon l'orientation de chaque surface
// (dessus : mousse ; flancs : roche ou terre ; troncs : écorce). Elles modulent la couleur de la palette (centrées
// autour de 1) et perturbent un peu la normale : la lumière accroche le relief.

import * as THREE from 'three';

/** Bruit de valeur périodique (période `p` cellules) : texture qui se répète sans couture. */
function periodicNoise(x: number, y: number, p: number): number {
    const h = (a: number, b: number) => {
        const s = Math.sin((((a % p) + p) % p) * 127.1 + (((b % p) + p) % p) * 311.7) * 43758.5453;
        return s - Math.floor(s);
    };
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = (x - xi) * (x - xi) * (3 - 2 * (x - xi));
    const v = (y - yi) * (y - yi) * (3 - 2 * (y - yi));
    const a = h(xi, yi);
    const b = h(xi + 1, yi);
    const c = h(xi, yi + 1);
    const d = h(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmP(x: number, y: number, p: number, octaves = 5): number {
    let sum = 0;
    let amp = 0.5;
    let f = 1;
    for (let o = 0; o < octaves; o += 1) {
        sum += amp * periodicNoise(x * f, y * f, p * f);
        amp *= 0.5;
        f *= 2;
    }
    return sum;
}

/** Fissures : distance aux bords des cellules de Voronoï (périodiques). */
function cracks(x: number, y: number, cells: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let d1 = 9;
    let d2 = 9;
    for (let j = -1; j <= 1; j += 1)
        for (let i = -1; i <= 1; i += 1) {
            const cx = xi + i;
            const cy = yi + j;
            const wx = ((cx % cells) + cells) % cells;
            const wy = ((cy % cells) + cells) % cells;
            const px = cx + periodicNoise(wx * 1.7, wy * 3.1, 1e6);
            const py = cy + periodicNoise(wx * 5.3, wy * 0.9, 1e6);
            const d = Math.hypot(px - x, py - y);
            if (d < d1) {
                d2 = d1;
                d1 = d;
            } else if (d < d2) d2 = d;
        }
    return d2 - d1;
}

function canvasTexture(size: number, shade: (u: number, v: number) => number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1)
        for (let x = 0; x < size; x += 1) {
            const v = Math.max(0, Math.min(255, Math.round(shade(x / size, y / size) * 255)));
            const i = (y * size + x) * 4;
            img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
            img.data[i + 3] = 255;
        }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
}

export interface DetailTextures {
    moss: THREE.Texture;
    rock: THREE.Texture;
    bark: THREE.Texture;
    dispose(): void;
}

export function createDetailTextures(): DetailTextures {
    const P = 8;
    // Mousse : grandes taches douces et fin grain (touffes).
    const moss = canvasTexture(256, (u, v) => {
        const big = fbmP(u * P, v * P, P, 4);
        const grain = periodicNoise(u * 64, v * 64, 64);
        return 0.35 + big * 0.5 + grain * 0.25;
    });
    // Roche : relief irrégulier, strates à peine marquées, quelques fissures fines et tordues (pas de pavés).
    const rock = canvasTexture(256, (u, v) => {
        const base = fbmP(u * P, v * P, P, 5);
        const warp = fbmP(u * 4 + 3, v * 4, 4, 3) * 0.6;
        const crack = cracks(u * 3 + warp, v * 9 + warp * 2, 3);
        const strata = Math.sin((v + base * 0.08) * Math.PI * 12) * 0.04;
        return 0.32 + base * 0.62 + strata - Math.max(0, 0.05 - crack) * 4;
    });
    // Écorce : sillons verticaux étirés.
    const bark = canvasTexture(256, (u, v) => {
        const grooves = fbmP(u * 24, v * 3, 24, 4);
        return 0.25 + Math.abs(grooves - 0.5) * 1.4 + periodicNoise(u * 64, v * 16, 64) * 0.15;
    });
    return {
        moss,
        rock,
        bark,
        dispose() {
            moss.dispose();
            rock.dispose();
            bark.dispose();
        },
    };
}

/**
 * Ajoute à un matériau le détail triplanaire : `top` sur les surfaces tournées vers le haut, `side` sur les flancs
 * (échelle en répétitions par case). La couleur est multipliée par le détail (moyenne ≈ 1), la normale un peu
 * perturbée selon sa pente.
 */
export function triplanar(
    material: THREE.MeshStandardMaterial,
    top: THREE.Texture,
    side: THREE.Texture,
    scale: { top: number; side: number },
    strength = 1
): void {
    const previous = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        previous(shader, renderer);
        shader.uniforms['tTop'] = { value: top };
        shader.uniforms['tSide'] = { value: side };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', 'varying vec3 vTriPos;\nvarying vec3 vTriNormal;\n#include <common>')
            .replace(
                '#include <worldpos_vertex>',
                `#include <worldpos_vertex>
                vTriPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vTriNormal = normalize(mat3(modelMatrix) * objectNormal);`
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                `uniform sampler2D tTop; uniform sampler2D tSide;
                varying vec3 vTriPos; varying vec3 vTriNormal;
                #include <common>`
            )
            .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                vec3 tw = pow(abs(normalize(vTriNormal)), vec3(4.0));
                tw /= (tw.x + tw.y + tw.z);
                float up = step(0.0, vTriNormal.y);
                float dTop = texture2D(tTop, vTriPos.xz * ${scale.top.toFixed(3)}).r;
                float dX = texture2D(tSide, vTriPos.zy * ${scale.side.toFixed(3)}).r;
                float dZ = texture2D(tSide, vTriPos.xy * ${scale.side.toFixed(3)}).r;
                float dY = mix(texture2D(tSide, vTriPos.xz * ${scale.side.toFixed(3)}).r, dTop, up);
                float detail = dX * tw.x + dY * tw.y + dZ * tw.z;
                diffuseColor.rgb *= mix(1.0, 0.45 + detail * 1.1, ${strength.toFixed(2)});`
            );
    };
    material.customProgramCacheKey = () => `triplanar-${scale.top}-${scale.side}-${strength}`;
}
