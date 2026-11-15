import * as THREE from 'three/webgpu';

// L'allure de la peau du terrain, par monde : palettes de repli (sans tuile peinte) et lavis des tuiles peintes.
// Palette de la peau, par monde. Jardins : terre chaude et herbe vive. Marées : pierre de quai moussue, algues.
// Orage : roche bleue givrée, liseré de givre. Les lignes de terre sont [profondeur, couleur, opacité].
export interface SkinPalette {
    earth: [number, string, number][];
    lip: [string, string, string, string];
    grass: string[];
    flowers: string[];
}
export const SKIN_PALETTES: Readonly<Record<string, SkinPalette>> = Object.freeze({
    jardins: {
        earth: [
            [0, '#6b5420', 1],
            [0.35, '#b5701f', 1],
            [1.5, '#92532a', 1],
            [3.4, '#5c4152', 0.96],
            [5.6, '#2f4d58', 0.72],
            [8.5, '#173340', 0],
        ],
        lip: ['#c6ee45', '#82d21e', '#3f9d12', '#1e5a14'],
        grass: ['#b6ee2e', '#8ddb1c', '#d3f24a', '#6cc41a'],
        flowers: ['#ff9bb8', '#ffe066', '#fff4e0', '#ff7a5c', '#c9a6ff'],
    },
    marees: {
        earth: [
            [0, '#4f5a3a', 1],
            [0.35, '#a8752f', 1],
            [1.5, '#8a5a32', 1],
            [3.4, '#4d4a56', 0.96],
            [5.6, '#27505e', 0.72],
            [8.5, '#12303d', 0],
        ],
        lip: ['#7fd6a8', '#3fae86', '#1f7a66', '#124a46'],
        grass: ['#6fd3a0', '#46b88c', '#9be3b8', '#2f9c7a'],
        flowers: ['#ffd27a', '#fff4e0', '#ff9a7a', '#a9e7ff'],
    },
    orage: {
        earth: [
            [0, '#3a4a7a', 1],
            [0.35, '#5a6fb0', 1],
            [1.5, '#3f5190', 1],
            [3.4, '#2b3566', 0.96],
            [5.6, '#1c2552', 0.72],
            [8.5, '#10163a', 0],
        ],
        lip: ['#f2fbff', '#b8e4ff', '#6aa9e0', '#2f5aa0'],
        grass: ['#d8f4ff', '#a9dcff', '#ffffff', '#7fc0f0'],
        flowers: ['#c9a6ff', '#ffffff', '#8fe7ff'],
    },
});
// Lavis par monde : le décor jouable baigne dans la teinte dominante du niveau (désaturé puis teinté), pour que le
// héros, les ennemis et les éclats, eux saturés, ressortent. `amount` est la part de teinte posée par-dessus.
export interface SkinWash {
    tint: string;
    saturate: number;
    brightness: number;
    amount: number;
}
export const SKIN_WASHES: Readonly<Record<string, SkinWash>> = Object.freeze({
    jardins: { tint: '#2f6a52', saturate: 0.55, brightness: 1.05, amount: 0.34 },
    marees: { tint: '#2a6a78', saturate: 0.6, brightness: 1.05, amount: 0.3 },
    orage: { tint: '#33408f', saturate: 0.8, brightness: 1.0, amount: 0.24 },
});
// Une copie lavée de la peinture : filtre de saturation, puis la teinte posée seulement sur les pixels peints.
export function washedTexture(source: THREE.Texture, grade: SkinWash): THREE.Texture {
    const image = source.image as CanvasImageSource & { width: number; height: number };
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d') as CanvasRenderingContext2D;
    g.filter = `saturate(${grade.saturate}) brightness(${grade.brightness})`;
    g.drawImage(image, 0, 0);
    g.filter = 'none';
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = grade.amount;
    g.fillStyle = grade.tint;
    g.fillRect(0, 0, canvas.width, canvas.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

// Fonds peints : une brume claire de la teinte du monde, d'autant plus épaisse que la couche est lointaine (parallaxe
// faible). Le ciel et les couches additives (rayons) ne sont pas touchés ; l'avant-plan peint est seulement désaturé.
export interface BackdropHaze {
    haze: string;
    saturate: number;
    amount: number;
}
export const BACKDROP_HAZES: Readonly<Record<string, BackdropHaze>> = Object.freeze({
    jardins: { haze: '#a9cdb4', saturate: 0.7, amount: 0.42 },
    marees: { haze: '#8fd3d6', saturate: 0.8, amount: 0.3 },
    orage: { haze: '#7b86c9', saturate: 0.85, amount: 0.3 },
});

export function hazedTexture(source: THREE.Texture, look: BackdropHaze, depth: number): THREE.Texture {
    return washedTexture(source, {
        tint: look.haze,
        saturate: look.saturate,
        brightness: 1,
        amount: Math.max(0, Math.min(0.8, look.amount * depth)),
    });
}
