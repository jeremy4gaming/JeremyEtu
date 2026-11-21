// Champs des menus d'options (curseurs, listes, cases) et les onglets « Affichage » et « Audio », en HTML.

import type { AudioOptions } from './AudioSettings.ts';
import type { Video } from './Bindings.ts';

/** Valeur d'un curseur, lisible : facteur (× 1,25), pourcentage (80 %) ou degrés (55°). */
export type Format = 'x' | 'pct' | 'deg';
export const formatValue = (value: number, format: Format) =>
    format === 'pct'
        ? `${Math.round(value * 100)} %`
        : format === 'deg'
          ? `${Math.round(value)}°`
          : `${value.toFixed(2).replace('.', ',')} ×`;

export const range = (
    key: string,
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    format: Format = 'x'
) =>
    `<label class="e2-opt"><span>${label}</span><input type="range" data-opt="${key}" data-format="${format}" min="${min}" max="${max}" step="${step}" value="${value}" /><output>${formatValue(value, format)}</output></label>`;
export const select = (key: string, label: string, value: string | number, choices: [string | number, string][]) =>
    `<label class="e2-opt"><span>${label}</span><select data-opt="${key}"${typeof value === 'number' ? ' data-num' : ''}>${choices
        .map(([v, text]) => `<option value="${v}"${v === value ? ' selected' : ''}>${text}</option>`)
        .join('')}</select><span></span></label>`;
export const check = (key: string, label: string, value: boolean) =>
    `<label class="e2-opt e2-opt-check"><input type="checkbox" data-opt="${key}"${value ? ' checked' : ''} /><span>${label}</span></label>`;

export const videoPanel = (v: Video) => {
    return `<h3>Performances</h3>
        ${select('video.fps', 'Compteur d’images', v.fps, [
            ['off', 'Masqué'],
            ['fps', 'Images par seconde'],
            ['detail', 'Détaillé (temps d’image, 1 % low)'],
        ])}
        ${select('video.frameCap', 'Limite d’images par seconde', v.frameCap, [
            [0, 'Aucune (écran)'],
            [120, '120'],
            [60, '60'],
            [30, '30'],
        ])}
        <h3>Qualité</h3>
        ${select('video.quality', 'Préréglage', v.quality, [
            ['low', 'Basse (sans ombres)'],
            ['medium', 'Moyenne'],
            ['high', 'Haute'],
            ['ultra', 'Ultra (occlusion ambiante)'],
        ])}
        ${range('video.scale', 'Échelle de rendu', v.scale, 0.5, 1, 0.05, 'pct')}
        ${check('video.effects', 'Effets (poussière, étincelles, vent)', v.effects)}
        <h3>Caméra et écran</h3>
        ${range('video.fov', 'Champ de vision', v.fov, 40, 75, 1, 'deg')}
        ${check('video.shake', 'Tremblement de la caméra aux impacts', v.shake)}
        ${select('video.hud', 'HUD', v.hud, [
            ['auto', 'Automatique (quand il sert)'],
            ['always', 'Toujours affiché'],
            ['hidden', 'Masqué'],
        ])}
        <p class="e2-menu-hint">Préréglage : finesse de l’image, taille des ombres et densité des particules. L’échelle de
        rendu calcule moins de pixels (image plus douce, jeu plus fluide sur un appareil modeste). Le tremblement de la
        caméra est coupé d’office si le système demande de réduire les animations.</p>`;
};

export const audioPanel = (a: AudioOptions) => `<h3>Volumes</h3>
        ${range('audio.master', 'Volume général', a.master, 0, 1, 0.05, 'pct')}
        ${range('audio.effects', 'Effets (pas, sauts, objets)', a.effects, 0, 1, 0.05, 'pct')}
        ${range('audio.ambience', 'Ambiance (forêt, eau, oiseaux)', a.ambience, 0, 1, 0.05, 'pct')}
        ${range('audio.music', 'Musique', a.music, 0, 1, 0.05, 'pct')}
        ${range('audio.ui', 'Interface (menus)', a.ui, 0, 1, 0.05, 'pct')}
        <h3>Sortie</h3>
        ${check('audio.mono', 'Son mono (un seul haut-parleur, une seule oreille)', a.mono)}
        <p class="e2-menu-hint">Le son démarre au premier appui sur une touche, un bouton ou l’écran (règle des
        navigateurs). Il est spatialisé autour de la caméra : un casque rend mieux la place des sons. En mono, tout est
        mélangé sur les deux côtés ; la distance reste audible.</p>`;
