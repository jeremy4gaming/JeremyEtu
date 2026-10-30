// @ts-check
import { BOARDS, EXPERIENCES, PALETTES, STORY, getExperience, planSegments } from './Catalog.js';
import { BINDING_LABELS, DEFAULT_BINDINGS, keyLabel } from './Settings.js';

const BINDING_ENTRIES = /** @type {[import('./Settings.js').BindingAction, string][]} */ (Object.entries(BINDING_LABELS));

// All interpolated text comes from the local catalogue or normalized numbers.
// No response, query-string or storage text is inserted as HTML.
/**
 * @param {string} name
 * @param {string} [className]
 * @returns {string}
 */
export const icon = (name, className = '') => {
    /** @type {Record<string, string>} */
    const paths = {
        back: '<path d="m14 5-7 7 7 7M7 12h13"/>',
        play: '<path d="m9 5 10 7-10 7z"/>',
        pause: '<path d="M8 5v14M16 5v14"/>',
        settings: '<path d="M4 7h8m5 0h3M4 12h3m5 0h8M4 17h10m5 0h1"/><circle cx="14.5" cy="7" r="2"/><circle cx="9.5" cy="12" r="2"/><circle cx="16.5" cy="17" r="2"/>',
        sound: '<path d="M4 9v6h4l4 4V5L8 9zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
        mute: '<path d="M4 9v6h4l4 4V5L8 9zM17 9l5 6m0-6-5 6"/>',
        shard: '<path d="m12 3 5 9-5 9-5-9z"/>',
        jump: '<path d="M12 18V5m-5 5 5-5 5 5M5 21h14"/>',
        strike: '<path d="M5 14V9a2 2 0 0 1 4 0V6a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v6l-4 6H9l-4-7Z"/><path d="M9 10v3m4-5v5m4-3v3M3 4 1 2m18 2 2-2"/>',
        glide: '<path d="M3 12c5-9 13-9 18 0l-9-3-9 3ZM12 9v10m-4 0h8"/>',
        run: '<circle cx="15" cy="5" r="2"/><path d="m5 10 5-3 5 4 5 1m-8-3-2 6-5 5m5-5 6 2 1 4"/>',
        down: '<path d="M12 3v14m-5-5 5 5 5-5M5 21h14"/>',
        arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
        close: '<path d="m6 6 12 12M6 18 18 6"/>',
        circle: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
        link: '<path d="m9 15 6-6m-8 4-2 2a4 4 0 0 0 6 6l3-3m-3-12 2-2a4 4 0 0 1 6 6l-3 3"/>',
        book: '<path d="M3 5c4-2 7-1 9 1 2-2 5-3 9-1v14c-4-2-7-1-9 1-2-2-5-3-9-1zM12 6v14"/>',
        leaf: '<path d="M5 19C0 8 10 3 21 3c0 12-5 20-16 16Zm0 0L17 7"/>',
        reset: '<path d="M4 10a8 8 0 1 1 1 9M4 4v6h6"/>',
        left: '<path d="m14 5-7 7 7 7"/>',
        right: '<path d="m10 5 7 7-7 7"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
        expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
        check: '<path d="m5 12 4 4L19 6"/>',
        infinity: '<path d="M12 12C4-1-4 15 5 17c3 1 5-2 7-5 8-13 16 3 7 5-3 1-5-2-7-5Z"/>',
        mobile: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>',
        desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
        music: '<path d="M9 17V5l11-2v12M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>'
    };
    return `<svg class="jn-icon ${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name] ?? paths.circle}</svg>`;
};

/** @typedef {{ board: string, experience: string, orientation: string, story: number, result: string, tier: number, seed: number }} ViewModel */

const mark = '<svg class="jn-mark" viewBox="0 0 44 44" fill="none" aria-hidden="true"><path d="M8 34V23a14 14 0 0 1 28 0v11M14 34V23a8 8 0 0 1 16 0v11M5 36h34" stroke="currentColor" stroke-width="1.7"/><path d="M22 18v16m-4-11v11m8-11v11" stroke="currentColor" stroke-width="1.7"/><circle cx="22" cy="10" r="3" fill="currentColor"/></svg>';

/** @param {{ theme: string }} experience */
function thumb(experience) {
    const p = PALETTES[/** @type {keyof typeof PALETTES} */ (experience.theme)];
    return `<svg class="jn-thumb" viewBox="0 0 200 95" aria-hidden="true"><path fill="${p.sky}" d="M0 0h200v95H0z"/><circle cx="143" cy="23" r="16" fill="${p.light}" opacity=".8"/><path d="m0 66 51-28 30 10 26-21 54 24 39-12v56H0z" fill="${p.distant}" opacity=".8"/><path d="m-7 81 20-23 80 2 13 35H0m125 14-11-50 79-4 17 43" fill="${p.stone}"/><path d="m-7 70 20-16 78 2 10 11-82 7zm121-23 75-4 17 10-79 4z" fill="${p.moss}"/><path d="M161 47V27a12 12 0 0 1 24 0v20M165 47V28a8 8 0 0 1 16 0v19" stroke="${p.accent}" stroke-width="2"/><path d="m92 45 3 5-3 5-3-5zm12-9 3 5-3 5-3-5zm12-3 3 5-3 5-3-5z" fill="${p.accent}"/><path d="M25 55V34m0 7C4 46 1 26 10 27c13-2 15 14 15 14Zm1-3c10-22 29-14 22-5-8 9-22 5-22 5Z" fill="${p.leaf}" stroke="${p.leaf}" stroke-width="2"/></svg>`;
}

export function labView() {
    const navIcons = ['leaf', 'desktop', 'mobile', 'music', 'infinity', 'book', 'pause'];
    return `<div class="jn-lab" data-board="menu" data-motion="full" data-contrast="normal">
        <header class="jn-lab-header">
            <a class="jn-lab-brand" href="/" aria-label="Jeremy Lab, retour à l’accueil"><span>JL</span> <b>Jeremy Lab</b><span class="jn-brand-divider">/</span><span>Journey Next</span></a>
            <span class="jn-phase"><i></i> PHASE 01 · MAQUETTES</span>
            <a class="jn-existing" href="/journey">Horizons reste ici ${icon('arrow')}</a>
        </header>
        <div class="jn-workspace">
            <aside class="jn-sidebar">
                <div class="jn-sidebar-title"><span class="jn-overline">CARNET DE DIRECTION</span>${mark}<strong>Échos</strong><p>Les îles qui chantent.</p></div>
                <nav class="jn-board-nav" aria-label="Les sept maquettes">${BOARDS.map((board, index) => `<button type="button" data-action="board" data-board="${board.id}" aria-current="${index === 0 ? 'page' : 'false'}"><span class="jn-nav-number">${board.number}</span>${icon(navIcons[index])}<span>${board.label}</span><i></i></button>`).join('')}</nav>
                <div class="jn-sidebar-foot"><span class="jn-overline">ORIGINAL PAR CONCEPTION</span><p>Un mouvement précis.<br>Un monde qui respire.<br>Une musique qui guide.</p><button type="button" class="jn-text-button" data-action="references">Références & intentions ${icon('arrow')}</button></div>
            </aside>
            <div class="jn-main">
                <div class="jn-heading"><div><p class="jn-overline" data-bind="board-subtitle"></p><h1 tabindex="-1" data-bind="board-title"></h1><p class="jn-intro" data-bind="board-description"></p></div><span class="jn-page-number" data-bind="board-number">01<span>/ 07</span></span></div>
                <div class="jn-toolbar"><div class="jn-toolbar-label"><span class="jn-status-dot"></span><span data-bind="board-label">Menu principal</span><span class="jn-toolbar-tag">PROTOTYPE VISUEL</span></div><div class="jn-toolbar-actions"><button class="jn-tool" type="button" data-action="immersion" aria-pressed="false" aria-label="Prévisualiser la scène sur tout l’écran">${icon('expand')}<span>Immersion</span></button><button class="jn-tool" type="button" data-action="guides" aria-pressed="false" aria-label="Afficher les annotations de lecture">${icon('info')}<span>Annotations</span></button><button class="jn-tool" type="button" data-action="motion" aria-pressed="false" aria-label="Figer l’animation de la prévisualisation">${icon('pause')}<span>Figer</span></button><button class="jn-tool" type="button" data-action="share" aria-label="Copier le lien de cette maquette">${icon('link')}<span>Lien</span></button></div></div>
                <div class="jn-variant-bar" data-bind="variants"></div>
                <div class="jn-frame-well"><div class="jn-screen" data-format="desktop" role="region" aria-label="Prévisualisation interactive de la maquette">
                    <div class="jn-scene" tabindex="0" role="group" aria-label="Scène de démonstration : ZQSD pour se déplacer, Espace pour sauter, F ou clic gauche pour frapper, Maj pour courir. Maintenir le saut pour planer, S pour plonger. Collisions non finalisées."><img class="jn-fallback-art" src="/echo/art/archipel.svg" alt="Illustration originale : îles végétales, messager-graine et phare-résonateur dans un ciel d’aube." /><div class="jn-canvas-host"></div></div>
                    <div class="jn-scene-shade" aria-hidden="true"></div>
                    <div class="jn-screen-ui" data-bind="screen"></div>
                    <div class="jn-annotations" aria-hidden="true" data-bind="annotations"></div>
                    <span class="jn-demo-label">APERÇU · PAS DE COLLISIONS</span>
                    <div class="jn-feedback" role="status" aria-live="polite"></div>
                    <button type="button" class="jn-immersion-exit" data-action="immersion" aria-label="Quitter l’aperçu immersif et retrouver les sept maquettes" hidden>${icon('close')}<span>Maquettes</span></button>
                </div></div>
                <div class="jn-preview-footer"><span><i class="jn-status-dot"></i><span data-bind="renderer-status">Préparation de la scène 3D…</span><button type="button" class="jn-text-button" data-action="retry-renderer" hidden>Réessayer la 3D</button></span><span>Géométries, illustrations & mélodies originales</span></div>
                <div class="jn-interaction-bar" data-bind="interaction"></div>
                <section class="jn-design-notes" aria-label="Choix de conception" data-bind="notes"></section>
                <div class="jn-palette-row"><span class="jn-overline">PALETTE VIVANTE</span><div data-bind="palette"></div><span data-bind="palette-label"></span><button type="button" class="jn-text-button" data-action="settings">Lisibilité & audio ${icon('settings')}</button></div>
                <p class="jn-scope-note">Ces maquettes valident une direction, pas un jeu terminé. Le moteur de plateforme, les collisions et les cinq niveaux jouables constituent les étapes suivantes.</p>
                <output class="jn-live jn-sr-only" aria-live="polite"></output>
                <input class="jn-share-fallback" aria-label="Lien à copier de la maquette" readonly hidden />
            </div>
        </div>
        <dialog class="jn-dialog jn-settings" aria-labelledby="jn-settings-title"><form method="dialog"><header><div><span class="jn-overline">CONFORT DE PRÉVISUALISATION</span><h2 id="jn-settings-title">À votre rythme.</h2></div><button type="submit" class="jn-icon-button" aria-label="Fermer les réglages">${icon('close')}</button></header>
            <p>Les réglages concernent uniquement Échos. Horizons conserve les siens.</p>
            <fieldset><legend>Commandes desktop · touches modifiables</legend><div class="jn-binding-presets" role="group" aria-label="Préréglages du clavier">${[['zqsd', 'ZQSD'], ['wasd', 'WASD'], ['arrows', 'Flèches']].map(([id, label]) => `<button type="button" class="jn-tool" data-action="bindings-preset" data-preset="${id}">${label}</button>`).join('')}</div><div class="jn-bindings">${BINDING_ENTRIES.map(([action, label]) => `<div><span>${label}</span><button type="button" class="jn-binding" data-action="rebind" data-binding="${action}" aria-label="Modifier la touche : ${label}" aria-pressed="false">${keyLabel(DEFAULT_BINDINGS[action])}</button></div>`).join('')}</div><p class="jn-binding-message" role="status" aria-live="polite">Choisissez une action puis appuyez sur sa nouvelle touche. Échap annule.</p><label class="jn-check" for="jn-mouse-attack"><input id="jn-mouse-attack" type="checkbox" data-setting="mouseAttack" checked /><span><b>Frapper aussi avec le clic gauche</b><small>Uniquement dans la scène, jamais sur les menus ou les réglages.</small></span></label><p class="jn-controls-note">Mobile : joystick, Saut maintenu pour planer, Frappe. Pleine inclinaison pour courir ; bas en l’air pour plonger.</p></fieldset>
            <fieldset><legend>Audio de l’esquisse</legend>${[['master', 'Volume général'], ['music', 'Musique'], ['effects', 'Effets du saut'], ['ambient', 'Souffle ambiant']].map(([id, label]) => `<label class="jn-range" for="jn-${id}"><span>${label}</span><output data-value="${id}"></output><input id="jn-${id}" type="range" min="0" max="100" step="1" data-setting="${id}" /></label>`).join('')}</fieldset>
            <fieldset><legend>Lisibilité & mouvement</legend>${[['reducedMotion', 'Réduire les mouvements', 'Supprime balancement, particules et pulsations lumineuses.'], ['highContrast', 'Renforcer le contraste', 'Plaques HUD opaques et surfaces mieux séparées.'], ['guides', 'Afficher les annotations', 'Cadrage, chemin, danger et zones des pouces.']].map(([id, label, note]) => `<label class="jn-check" for="jn-${id}"><input id="jn-${id}" type="checkbox" data-setting="${id}" /><span><b>${label}</b><small>${note}</small></span></label>`).join('')}</fieldset>
            <div class="jn-dialog-actions"><button type="button" class="jn-button jn-button-secondary" data-action="reset-settings">Réglages par défaut</button><button type="submit" class="jn-button">Terminé ${icon('check')}</button></div>
        </form></dialog>
        <dialog class="jn-dialog jn-references" aria-labelledby="jn-references-title"><form method="dialog"><header><div><span class="jn-overline">PRINCIPES, PAS ASSETS</span><h2 id="jn-references-title">Inspirer. Pas reproduire.</h2></div><button type="submit" class="jn-icon-button" aria-label="Fermer les références">${icon('close')}</button></header><p>Rayman Legends inspire fluidité, enchaînements et niveaux-partitions. Échos invente son personnage, ses îles, ses animations et ses mélodies.</p><ul><li><a href="https://www.ubisoft.com/en-us/games/rayman-legends-retold" target="_blank" rel="noopener noreferrer">Ubisoft · Rayman Legends Retold ${icon('arrow')}</a><small>Annonce officielle : sortie affichée au 3 décembre 2026. Une référence de présentation, pas un jeu déjà testé.</small></li><li><a href="https://news.ubisoft.com/en-us/article/1EDh3olZPQOlu31obBGdP1/rayman-legends-retold-accessibility-spotlight" target="_blank" rel="noopener noreferrer">Ubisoft · accessibilité et lisibilité 3D ${icon('arrow')}</a><small>Contrastes, HUD, volumes indépendants et rythme non exclusivement sonore.</small></li><li><a href="https://designingsound.org/2017/12/06/rayman-fun-sound-music-an-interview-with-francois-dumas/" target="_blank" rel="noopener noreferrer">François Dumas · une grille comme une partition ${icon('arrow')}</a><small>Synchronisation musicale, échelles communes et rôle des respirations.</small></li><li><a href="https://www.gamedeveloper.com/design/secrets-design-in-rayman-legends" target="_blank" rel="noopener noreferrer">Stanislav Costiuc · apprendre à lire les secrets ${icon('arrow')}</a><small>Indices visuels cohérents, détours et souvenirs dans l’ordre spatial.</small></li></ul><p class="jn-reference-date">Recherche vérifiée le 2 octobre 2026 · Aucun asset propriétaire importé.</p><button type="submit" class="jn-button">Revenir aux maquettes ${icon('arrow')}</button></form></dialog>
    </div>`;
}

/** @param {ViewModel} model */
export function menuView(model) {
    const selected = getExperience(model.experience);
    return `<div class="jn-game-top"><span class="jn-game-brand">${mark} JOURNEY · ÉCHOS</span>${screenTools()}</div>
        <section class="jn-title-screen" aria-label="Menu principal du futur jeu"><p class="jn-game-eyebrow">LES ÎLES QUI CHANTENT</p><h2>Échos<span>.</span></h2><p>Un pas. Une note.<br>Et le monde se réveille.</p><button class="jn-button jn-start" type="button" data-action="preview">Prévisualiser ${icon('arrow')}</button><span class="jn-selected-note">${selected.short} · ${selected.kind === 'musical' ? `${selected.bpm} BPM` : selected.difficulty}</span></section>
        <span class="jn-character-caption"><i></i>SILE<span>Messager-graine · céramique & lumière</span></span>
        <div class="jn-level-dock"><div class="jn-dock-heading"><span>CHOISISSEZ VOTRE ÎLE</span><span>3 musicaux · 1 infini · 1 histoire</span></div><div class="jn-level-cards">${EXPERIENCES.map(experience => `<button type="button" class="jn-level-card" data-action="experience" data-experience="${experience.id}" aria-pressed="${experience.id === selected.id}">${thumb(experience)}<span class="jn-level-card-copy"><small>${experience.tag}${experience.kind === 'musical' ? ` · ${experience.bpm} BPM` : ''}</small><b>${experience.short}</b><span>${experience.duration} ${icon(experience.id === selected.id ? 'check' : 'arrow')}</span></span></button>`).join('')}</div></div>`;
}

function screenTools() {
    return `<div class="jn-game-tools"><button type="button" class="jn-icon-button" data-action="sound" aria-pressed="false" aria-label="Écouter l’esquisse musicale originale">${icon('mute')}</button><button type="button" class="jn-icon-button" data-action="settings" aria-label="Ouvrir les réglages">${icon('settings')}</button></div>`;
}

/** @param {ViewModel} model */
function hud(model) {
    const experience = getExperience(model.experience);
    const infinite = model.board === 'infini';
    return `<div class="jn-game-top"><div class="jn-hud-score"><span class="jn-hud-icon">${icon('shard')}</span><div><small>${infinite ? 'DÉRIVE · SCORE' : 'ÉCLATS · SCORE'}</small><b>${infinite ? '24 860' : '12 480'}</b></div><span class="jn-hud-collect">${infinite ? '247' : '42'} <small>éclats</small></span><span class="jn-hud-combo">×${infinite ? '8' : '4'}<small>combo</small></span></div><div class="jn-hud-right">${screenTools()}<button type="button" class="jn-icon-button" data-action="pause" aria-label="Voir la maquette de pause">${icon('pause')}</button></div></div>
        <div class="jn-course-name"><i></i>${model.board === 'histoire' ? 'Le dernier phare' : infinite ? 'La dérive infinie' : experience.title}<span>${infinite ? '2 140 m · palier 2' : 'PHRASE 03 / 12'}<small>Données de démonstration</small></span></div>
        <div class="jn-memories" aria-label="Souvenirs : premier et troisième trouvés, deuxième à découvrir dans cet exemple"><span>${icon('leaf')}</span><span class="is-empty">${icon('leaf')}</span><span>${icon('leaf')}</span></div>
        <div class="jn-path-hint"><span>${icon('leaf')}</span><div>Un détour dans les feuilles.<small>La clochette indique la voie haute.</small></div></div>
        <div class="jn-resonance-notice" aria-hidden="true"><span>EN CADENCE</span><small>Courir. Frapper. Sauter. Planer.</small></div><span class="jn-foe-label">RONCEUR <small>Ennemi original · hors cadence</small></span>`;
}

/** @param {ViewModel} model */
export function gameplayView(model) {
    const mobile = model.board === 'mobile';
    return `${hud(model)}${mobile ? `<div class="jn-touch-band"><span class="jn-touch-hint">Saut maintenu : plané · joystick vers le bas : plongeon</span><div class="jn-joystick" data-joystick tabindex="0" role="group" aria-label="Joystick virtuel de déplacement. Glissez pour marcher, inclinez complètement pour courir. Bas en l’air pour l’attaque plongeante."><span class="jn-joystick-ring"></span><span class="jn-joystick-axis" aria-hidden="true"></span><span class="jn-joystick-knob" aria-hidden="true"></span><span class="jn-joystick-caption">DÉPLACER</span></div><div class="jn-touch-actions"><button type="button" class="jn-touch jn-touch-attack" data-input="attack" aria-label="Frapper le Ronceur de démonstration">${icon('strike')}<span>Frappe</span></button><button type="button" class="jn-touch jn-touch-jump" data-input="jump" aria-label="Sauter, maintenir pour prévisualiser le plané">${icon('jump')}<span>Saut</span></button></div></div>` : `<div class="jn-key-hints"><span><kbd data-key-hint="left">Q</kbd><kbd data-key-hint="right">D</kbd> Déplacer</span><span><kbd data-key-hint="jump">Espace</kbd> Saut / plané</span><span><kbd data-key-hint="attack">F</kbd><i class="jn-mouse-hint">/ clic gauche</i> Frappe</span><span><kbd data-key-hint="run">Maj</kbd> Courir</span><span><kbd data-key-hint="down">S</kbd> Plongeon</span></div>`}`;
}

/** @param {ViewModel} model */
export function musicView(model) {
    const experience = getExperience(model.experience);
    /** @type {Record<string, string>} */
    const stepIcon = { saut: 'jump', frappe: 'strike', course: 'run', plané: 'glide', plongeon: 'down', mur: 'jump', éclat: 'shard' };
    return `${hud(model)}<div class="jn-music-banner"><span class="jn-overline">NIVEAU-PARTITION · ${experience.tag}</span><strong>${experience.bpm}<small>BPM</small></strong><span>${experience.instrument}</span></div><div class="jn-rhythm-strip"><div class="jn-rhythm-title">${icon('music')}<span>PHRASE <b data-bind="bar-count">01</b></span><span class="jn-rhythm-beat" data-bind="beat-count">1 / 4</span></div><div class="jn-rhythm-steps">${(experience.pattern ?? []).map((step, index) => `<span data-step="${index}" class="jn-rhythm-step"><i>${icon(stepIcon[step] ?? 'circle')}</i><small>${step}</small></span>`).join('')}</div><span class="jn-rhythm-playhead" aria-hidden="true"></span></div>`;
}

/** @param {ViewModel} model */
export function infiniteView(model) {
    return `${gameplayView(model)}<div class="jn-infinite-badge">${icon('infinity')}<b>LA DÉRIVE</b><span>Une intention de génération, pas une course active.</span></div>`;
}

/** @param {ViewModel} model */
export function storyView(model) {
    const chapter = STORY[model.story];
    return `<div class="jn-game-top"><span class="jn-game-brand">${mark} LE DERNIER PHARE</span>${screenTools()}</div><div class="jn-story-heading"><span class="jn-overline">CHAPITRE ${chapter.chapter} · NARRATION VISUELLE</span><h2>${chapter.title}</h2></div><div class="jn-story-caption"><span>SILE · LE MESSAGER</span><p>« ${chapter.line} »</p><small>${chapter.caption}</small></div><div class="jn-story-dots" aria-label="Scènes de l’histoire">${STORY.map((item, index) => `<button type="button" data-action="story" data-story="${index}" aria-pressed="${index === model.story}" aria-label="Voir le chapitre ${item.chapter}, ${item.title}">${index + 1}</button>`).join('')}</div>`;
}

/** @param {ViewModel} model */
export function resultsView(model) {
    const results = model.result === 'fin';
    const experience = getExperience(model.experience);
    return `<div class="jn-game-top"><span class="jn-game-brand">${mark} JOURNEY · ÉCHOS</span>${screenTools()}</div><div class="jn-pause-scrim"></div><section class="jn-result-card" aria-labelledby="jn-result-title"><span class="jn-overline">${results ? 'L’ÎLE A RETROUVÉ SA VOIX' : 'LE VENT PEUT ATTENDRE'}</span><h2 id="jn-result-title">${results ? 'Belle résonance.' : 'Une respiration.'}</h2><p>${results ? experience.title : 'Le monde s’arrête avec vous.'}</p>${results ? `<div class="jn-medal" aria-hidden="true">${mark}<span>HARMONIE</span></div><div class="jn-result-stats"><div><span>Score</span><b>12 480</b></div><div><span>Cadence</span><b>92<small>%</small></b></div><div><span>Souvenirs</span><b>2<small>/3</small></b></div></div><p class="jn-result-example">Bilan d’exemple · aucune progression enregistrée</p><button type="button" class="jn-button" data-action="next-experience">Voir l’île suivante ${icon('arrow')}</button><div class="jn-result-row"><button type="button" class="jn-button jn-button-secondary" data-action="replay">${icon('reset')} Revoir l’aperçu</button><button type="button" class="jn-button jn-button-secondary" data-action="menu">Les îles</button></div>` : `<div class="jn-pause-summary">PHRASE 03 / 12<span>42 éclats · souvenirs 2 / 3</span><small>Données de démonstration</small></div><button type="button" class="jn-button" data-action="resume">${icon('play')} Reprendre l’aperçu</button><button type="button" class="jn-button jn-button-secondary" data-action="settings">${icon('settings')} Lisibilité & audio</button><div class="jn-result-row"><button type="button" class="jn-button jn-button-secondary" data-action="replay">${icon('reset')} Recommencer</button><button type="button" class="jn-button jn-button-secondary" data-action="menu">Les îles</button></div>`}</section>`;
}

/** @param {ViewModel} model */
export function variantsView(model) {
    if (model.board === 'mobile') return `<span>${icon('mobile')} Format mobile</span><div class="jn-segmented" role="group" aria-label="Orientation du mobile"><button type="button" data-action="orientation" data-orientation="portrait" aria-pressed="${model.orientation === 'portrait'}">Portrait · 390 × 694</button><button type="button" data-action="orientation" data-orientation="landscape" aria-pressed="${model.orientation === 'landscape'}">Paysage · 844 × 390</button></div>`;
    if (model.board === 'musical') return `<span>${icon('music')} Trois parcours</span><div class="jn-segmented" role="group" aria-label="Les trois niveaux musicaux">${EXPERIENCES.filter(experience => experience.kind === 'musical').map(experience => `<button type="button" data-action="track" data-experience="${experience.id}" aria-pressed="${model.experience === experience.id}">${experience.number} · ${experience.short}</button>`).join('')}</div>`;
    if (model.board === 'infini') return `<span>${icon('infinity')} Difficulté</span><div class="jn-segmented" role="group" aria-label="Palier de difficulté">${['Début', '2 km', '5 km'].map((label, index) => `<button type="button" data-action="tier" data-tier="${index}" aria-pressed="${model.tier === index}">${label}</button>`).join('')}</div><button type="button" class="jn-tool" data-action="seed">${icon('reset')} Graine ${model.seed}</button>`;
    if (model.board === 'histoire') return `<span>${icon('book')} Trois plans de narration</span><div class="jn-segmented" role="group" aria-label="Chapitre prévisualisé">${STORY.map((chapter, index) => `<button type="button" data-action="story" data-story="${index}" aria-pressed="${model.story === index}">${chapter.chapter} · ${chapter.title}</button>`).join('')}</div>`;
    if (model.board === 'bilan') return `<span>${icon('pause')} État de l’interface</span><div class="jn-segmented" role="group" aria-label="Pause ou fin de niveau"><button type="button" data-action="result" data-result="pause" aria-pressed="${model.result === 'pause'}">Pause</button><button type="button" data-action="result" data-result="fin" aria-pressed="${model.result === 'fin'}">Fin de niveau</button></div>`;
    return '';
}

/** @param {ViewModel} model */
export function interactionView(model) {
    if (model.board === 'menu') return `<span>${icon('info')} Sélectionnez une île, puis « Prévisualiser ».</span><button class="jn-tool" type="button" data-action="sound">${icon('sound')}<span data-bind="sound-label">Écouter l’esquisse</span></button>`;
    if (model.board === 'infini') return `<div class="jn-segment-plan">${planSegments(model.seed, model.tier).map(segment => `<div><small>SEGMENT ${String(segment.id + 1).padStart(2, '0')} · ${segment.beats} TEMPS</small><b>${segment.label}</b><span>${segment.hazards ? `${segment.hazards} obstacle${segment.hazards > 1 ? 's' : ''} annoncé${segment.hazards > 1 ? 's' : ''}` : 'Respiration · sans obstacle'}</span></div>`).join('')}</div>`;
    if (model.board === 'histoire') return `<span>${icon('book')} Plan ${model.story + 1} / 3 · aucune progression sauvegardée</span><div><button type="button" class="jn-tool" data-action="previous-story">${icon('left')} Plan précédent</button><button type="button" class="jn-tool" data-action="next-story">Plan suivant ${icon('right')}</button></div>`;
    if (model.board === 'bilan') return `<span>${icon('info')} Exemple de navigation et de résultats, pas une fin de partie réelle.</span>`;
    return `<span>${icon('info')} ZQSD / joystick · démonstration, pas encore un niveau jouable</span><div><button type="button" class="jn-tool" data-action="sequence">${icon('play')} Enchaînement</button><button type="button" class="jn-tool" data-action="attack">${icon('strike')} Frappe</button><button type="button" class="jn-tool" data-action="wall-jump">${icon('jump')} Rebond au mur</button><button type="button" class="jn-tool" data-action="sound">${icon('sound')}<span data-bind="sound-label">Écouter l’esquisse</span></button></div>`;
}

/**
 * @param {string} board
 * @param {string} orientation
 */
export function annotationsView(board, orientation) {
    if (board === 'menu') return '<span class="jn-annotation jn-ann-title">01 · Une invitation, pas cinq boutons concurrents</span><span class="jn-annotation jn-ann-character">02 · Silhouette originale, membres reliés</span>';
    if (board === 'mobile') return `<span class="jn-annotation jn-ann-hud">01 · Score compact, plaque contrastée</span><span class="jn-annotation jn-ann-path">02 · Île suivante visible</span><div class="jn-safe-zone"><span>03 · Zone réservée aux pouces · ${orientation === 'portrait' ? '56–68' : '56'} px minimum</span></div>`;
    if (board === 'histoire') return '<span class="jn-annotation jn-ann-gate">01 · Le phare change avec le récit</span><span class="jn-annotation jn-ann-caption">02 · Sous-titres sur fond opaque</span>';
    if (board === 'bilan') return '<span class="jn-annotation jn-ann-title">01 · Une action principale, sorties explicites</span>';
    return '<span class="jn-annotation jn-ann-hud">01 · Score / éclats / combo</span><span class="jn-annotation jn-ann-path">02 · Regard vers la réception</span><span class="jn-annotation jn-ann-secret">03 · Indice du détour haut</span><span class="jn-annotation jn-ann-danger">04 · Ronceur : frapper, sauter ou contourner</span>';
}
