import { icon } from './Icons.ts';
import { BINDING_LABELS, DEFAULT_BINDINGS, keyLabel } from '../Settings.ts';
import type { BindingAction } from '../Settings.ts';

const BINDING_ENTRIES = Object.entries(BINDING_LABELS) as [BindingAction, string][];

export function gameShell() {
    return `<div class="jn-game" data-mode="hub" data-ready="loading">
        <div class="jg-stage" tabindex="0" role="application" aria-label="Échos, plateforme. ZQSD pour se déplacer, Espace pour sauter, F ou clic gauche pour frapper, maintenir pour charger. Courez contre une paroi marquée pour l’escalader. Approchez un tableau et sautez dedans pour entrer dans son niveau."><div class="jg-canvas"></div></div>
        <div class="jg-vignette" aria-hidden="true"></div>
        <header class="jg-header"><div class="jg-brand"><a href="/" aria-label="Retour à Jeremy Lab">${icon('back')}</a><h1>La galerie des voix</h1></div><div class="jg-tools"><button type="button" data-action="sound" aria-pressed="false" aria-label="Activer la musique originale">${icon('mute')}</button><button type="button" data-action="settings" aria-label="Commandes et paramètres">${icon('settings')}</button><button type="button" data-action="pause" aria-label="Mettre en pause">${icon('pause')}</button></div></header>
        <section class="jg-stats" aria-label="Progression du parcours" hidden><span>${icon('shard')} <b data-stat="score">0</b><small>score</small></span><span><b data-stat="shards">0</b><small>éclats</small></span><span class="jg-health" data-stat="health" aria-label="Trois points de vie"></span><span class="jg-letters" aria-label="Lettres collectées"><b data-stat="letters">····</b></span><span class="jg-memories"><b data-stat="memories">0</b><small>/ <span data-stat="memory-total">3</span> souvenirs</small></span></section>
        <div class="jg-hub-heading"><span>UN LIEU À PARCOURIR, PAS UN MENU À CLIQUER</span><p>Trois tableaux.<br>Trois longues traversées.</p><p class="jg-hub-stars" data-field="total-stars" hidden></p></div>
        <div class="jg-portal-hint" role="status"><span data-field="portal-tag">GALERIE JOUABLE</span><strong data-field="portal-title">Approchez-vous d’un tableau.</strong><p data-field="portal-help">Puis sautez à l’intérieur pour entrer dans le niveau.</p></div>
        <div class="jg-level-note" role="status" hidden><strong data-field="chapter"></strong><span data-field="hint"></span></div>
        <div class="jg-progress" aria-label="Progression du niveau" hidden><i></i></div>
        <div class="jg-beat" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="jg-timing" data-field="timing" role="status">SUR LE TEMPS</div>
        <div class="jg-boss" role="status" hidden><span data-field="boss-name">Le Gardien-racine</span><div class="jg-boss-bar" role="progressbar" aria-label="Vie du Gardien-racine" aria-valuemin="0" aria-valuemax="5" aria-valuenow="5"><i></i></div><small data-field="boss-hint"></small></div>
        <footer class="jg-keyboard"><span><kbd data-key="left">Q</kbd><kbd data-key="right">D</kbd> déplacer</span><span><kbd data-key="jump">Espace</kbd> saut</span><span><kbd data-key="attack">F</kbd> frapper</span><span><kbd data-key="run">Maj</kbd> courir</span><span><kbd data-key="down">S</kbd> plongeon</span></footer>
        <div class="jg-touch"><div class="jg-stick" data-joystick aria-label="Joystick virtuel de déplacement"><span class="jg-stick-rings"></span><span class="jg-stick-knob"></span><small>DÉPLACER · À FOND POUR COURIR</small></div><div class="jg-touch-buttons"><button type="button" data-button="attack" aria-label="Frapper">${icon('strike')}<span>Frappe</span></button><button type="button" data-button="jump" aria-label="Sauter, maintenir pour planer">${icon('jump')}<span>Saut</span></button></div></div>
        <button class="jg-hub-return" type="button" data-action="hub" hidden>${icon('back')} Retour aux tableaux</button>
        <div class="jg-notice" role="status" aria-live="polite"></div>
        <div class="jg-transition" role="status"><span>UNE NOUVELLE VOIX</span><strong></strong><i></i><div class="jg-load-bar" role="progressbar" aria-label="Chargement du niveau" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><small data-field="load-detail"></small></div>
        <div class="jg-loading" role="status"><strong>Ouverture de la galerie…</strong><span>Peintures originales, décors 2,5D et plateformes jouables.</span><div class="jg-load-bar" role="progressbar" aria-label="Chargement du jeu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><small data-field="load-detail">Préparation…</small><button type="button" data-action="reload" hidden>Réessayer</button><a href="/echo/maquettes" hidden>Consulter les maquettes</a></div>
        <dialog class="jg-pause" aria-labelledby="jg-pause-title"><div class="jg-dialog-header"><span>LE VENT PEUT ATTENDRE</span><h2 id="jg-pause-title">Une respiration.</h2></div><p>Votre parcours est en pause.</p><button class="jg-primary" type="button" data-action="resume">${icon('play')} Reprendre</button><button type="button" data-action="settings">${icon('settings')} Commandes & audio</button><button type="button" data-action="restart">${icon('reset')} Recommencer ce parcours</button><button type="button" data-action="hub">${icon('back')} Retour aux tableaux</button><a href="/journey">Retrouver Horizons, le jeu existant</a></dialog>
        <dialog class="jg-results" aria-labelledby="jg-results-title"><div class="jg-dialog-header"><span>UNE ÎLE A RETROUVÉ SA VOIX</span><h2 id="jg-results-title">Belle résonance.</h2></div><p data-field="result-title"></p><div class="jg-result-numbers"><span><small>Score</small><b data-result="score"></b></span><span><small>Éclats</small><b data-result="shards"></b></span><span><small>Souvenirs</small><b data-result="memories"></b></span></div><p class="jg-real-result">Résultat de votre parcours · <span data-result="time"></span></p><p class="jg-real-result" data-field="result-stars" hidden></p><p class="jg-real-result" data-field="result-medal" hidden></p><p class="jg-real-result">Lettres : <b data-result="letters">····</b></p><p class="jg-real-result" data-field="result-timing" hidden></p><button class="jg-primary" type="button" data-action="hub">Retour à la galerie ${icon('arrow')}</button><button type="button" data-action="restart">${icon('reset')} Rejouer le niveau</button></dialog>
        <dialog class="jg-settings" aria-labelledby="jg-settings-title"><form method="dialog"><div class="jg-dialog-header"><div><span>COMMANDES & CONFORT</span><h2 id="jg-settings-title">À votre rythme.</h2></div><button type="submit" aria-label="Fermer les réglages">${icon('close')}</button></div><p>Ces réglages concernent uniquement Échos. Horizons conserve les siens.</p>
            <fieldset><legend>Touches du clavier</legend><div class="jg-presets">${[
                ['zqsd', 'ZQSD'],
                ['wasd', 'WASD'],
                ['arrows', 'Flèches'],
            ]
                .map(
                    ([id, label]) => `<button type="button" data-action="preset" data-preset="${id}">${label}</button>`
                )
                .join(
                    ''
                )}</div>${BINDING_ENTRIES.map(([action, label]) => `<label class="jg-binding-row"><span>${label}</span><button type="button" data-action="rebind" data-binding="${action}" aria-label="Modifier la touche : ${label}">${keyLabel(DEFAULT_BINDINGS[action])}</button></label>`).join('')}<p class="jg-binding-message" role="status">Choisissez une action, puis appuyez sur sa nouvelle touche.</p><label class="jg-check"><input type="checkbox" data-setting="mouseAttack" checked /><span>Frapper aussi avec le clic gauche dans la scène</span></label></fieldset>
            <fieldset><legend>Audio original</legend>${[
                ['master', 'Général'],
                ['music', 'Musique'],
                ['effects', 'Effets'],
                ['ambient', 'Ambiance'],
            ]
                .map(
                    ([id, label]) =>
                        `<label class="jg-range"><span>${label}</span><output data-value="${id}"></output><input type="range" min="0" max="100" step="1" data-setting="${id}" /></label>`
                )
                .join(
                    ''
                )}</fieldset><fieldset><legend>Lisibilité</legend><label class="jg-check"><input type="checkbox" data-setting="reducedMotion" /><span>Réduire les mouvements décoratifs</span></label><label class="jg-check"><input type="checkbox" data-setting="highContrast" /><span>Renforcer le contraste du HUD</span></label></fieldset><div class="jg-settings-actions"><button type="button" data-action="defaults">Réglages par défaut</button><button class="jg-primary" type="submit">Terminé</button></div>
        </form></dialog>
    </div>`;
}
