import { icon } from './Icons.ts';
import { BINDING_LABELS, DEFAULT_BINDINGS, keyLabel } from '../Settings.ts';
import type { BindingAction } from '../Settings.ts';

const BINDING_ENTRIES = Object.entries(BINDING_LABELS) as [BindingAction, string][];
const hearts = [0, 1, 2].map(() => `<i class="jg-heart">${icon('heart', 'is-fill')}</i>`).join('');
const letterSlots = ['S', 'I', 'L', 'E']
    .map((letter) => `<i class="jg-slot" data-letter="${letter}">${letter}</i>`)
    .join('');
const orbs = [0, 1, 2].map(() => '<i class="jg-orb"></i>').join('');
const stars = [0, 1, 2].map(() => `<i class="jg-star">${icon('star', 'is-fill')}</i>`).join('');

// The whole interface of the game, as one string. Text is short and in the imperative, like a game's.
// Sizes follow the height of the window (see EchoGame.css), so the interface reads at any resolution.
export function gameShell() {
    return `<div class="jn-game" data-mode="hub" data-ready="loading" data-hints="off">
        <div class="jg-stage" tabindex="0" role="application" aria-label="Echo, plateforme. ZQSD pour se déplacer, Espace pour sauter, F ou clic gauche pour frapper, maintenir pour charger. Courez contre une paroi marquée pour l’escalader. Approchez un tableau et sautez dedans pour entrer dans son niveau."><div class="jg-canvas"></div></div>
        <div class="jg-vignette" aria-hidden="true"></div>
        <header class="jg-header"><a class="jg-round jg-back" href="/" aria-label="Quitter Echo">${icon('back')}</a><p class="jg-hub-stars" data-field="total-stars" hidden></p><div class="jg-tools"><button type="button" class="jg-round" data-action="sound" aria-pressed="false" aria-label="Activer la musique">${icon('mute')}</button><button type="button" class="jg-round" data-action="settings" aria-label="Options">${icon('settings')}</button><button type="button" class="jg-round" data-action="pause" aria-label="Pause">${icon('pause')}</button></div></header>
        <section class="jg-stats" aria-label="Progression du niveau" hidden><div class="jg-health" data-stat="health" role="img" aria-label="3 points de vie sur 3">${hearts}</div><div class="jg-gems"><span class="jg-gem">${icon('shard', 'is-fill')}</span><b data-stat="shards">0</b></div><div class="jg-slots" data-stat="letters" role="img" aria-label="Lettres collectées">${letterSlots}</div><div class="jg-orbs" data-stat="orbs" role="img" aria-label="Souvenirs">${orbs}</div><div class="jg-gems jg-cages" data-stat="cages" role="img" aria-label="Prisonniers libérés" hidden><span class="jg-cage-label">Cages</span><b data-stat="cages-count">0</b><span class="jg-cage-total" data-stat="cages-total">/ 0</span></div><div class="jg-combo" data-stat="combo" hidden></div></section>
        <p class="jg-score" hidden><b data-stat="score">0</b></p>
        <div class="jg-level-note" role="status"><strong data-field="chapter"></strong><span data-field="hint"></span></div>
        <div class="jg-portal-hint" role="status" hidden><span data-field="portal-tag"></span><strong data-field="portal-title"></strong><p><kbd data-key="jump">Espace</kbd><span data-field="portal-help">Saute pour entrer</span></p></div>
        <div class="jg-progress" aria-label="Progression du niveau" hidden><i></i></div>
        <div class="jg-beat" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="jg-timing" data-field="timing" role="status">PARFAIT</div>
        <div class="jg-boss" role="status" hidden><span data-field="boss-name">Le Gardien-racine</span><div class="jg-boss-bar" role="progressbar" aria-label="Vie du Gardien-racine" aria-valuemin="0" aria-valuemax="5" aria-valuenow="5"><i></i></div><small data-field="boss-hint"></small></div>
        <footer class="jg-keyboard"><span><kbd data-key="left">Q</kbd><kbd data-key="right">D</kbd>Bouger</span><span><kbd data-key="jump">Espace</kbd>Sauter</span><span><kbd data-key="attack">F</kbd>Frapper</span><span><kbd data-key="run">Maj</kbd>Courir</span><span><kbd data-key="down">S</kbd>Plonger</span></footer>
        <div class="jg-touch"><div class="jg-stick" data-joystick aria-label="Joystick virtuel de déplacement"><span class="jg-stick-rings"></span><span class="jg-stick-knob"></span></div><div class="jg-touch-buttons"><button type="button" data-button="attack" aria-label="Frapper">${icon('strike')}<span>Frapper</span></button><button type="button" data-button="jump" aria-label="Sauter, maintenir pour planer">${icon('jump')}<span>Sauter</span></button></div></div>
        <div class="jg-notice" role="status" aria-live="polite"></div>
        <div class="jg-transition" role="status"><span>NIVEAU</span><strong></strong><i></i><div class="jg-load-bar" role="progressbar" aria-label="Chargement du niveau" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><small data-field="load-detail"></small></div>
        <div class="jg-loading" role="status"><span class="jg-logo">Echo</span><strong>Chargement</strong><div class="jg-load-bar" role="progressbar" aria-label="Chargement du jeu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><small data-field="load-detail">Préparation…</small><p class="jg-tip" data-field="tip"></p><button type="button" data-action="reload" hidden>Réessayer</button><a href="/" hidden>Retour à l’accueil</a></div>
        <dialog class="jg-pause" aria-labelledby="jg-pause-title"><header class="jg-card-head"><span data-field="pause-level"></span><h2 id="jg-pause-title">Pause</h2></header><dl class="jg-chips" data-scope="level"><div><dt>Temps</dt><dd data-pause="time">0:00</dd></div><div><dt>Éclats</dt><dd data-pause="shards">0</dd></div><div><dt>Souvenirs</dt><dd data-pause="memories">0 / 3</dd></div></dl><nav class="jg-menu"><button class="jg-primary" type="button" data-action="resume">${icon('play')}Reprendre</button><button type="button" data-action="restart" data-scope="level">${icon('reset')}Recommencer</button><button type="button" data-action="settings">${icon('settings')}Options</button><button type="button" data-action="hub" data-scope="level">${icon('back')}Quitter le niveau</button></nav></dialog>
        <dialog class="jg-results" aria-labelledby="jg-results-title"><header class="jg-card-head"><span>Niveau terminé</span><h2 id="jg-results-title" data-field="result-title"></h2></header><div class="jg-stars" data-field="result-stars" data-stars="0" role="img" aria-label="0 étoile sur 3">${stars}</div><p class="jg-medal" data-field="result-medal" hidden></p><ul class="jg-goals"><li data-goal="finish">Atteindre l’arche</li><li data-goal="memories">Trouver tous les souvenirs</li><li data-goal="clean">Finir sans retour au jalon</li></ul><ul class="jg-tally"><li><span>Temps</span><b data-result="time"></b></li><li><span>Éclats</span><b data-result="shards"></b></li><li><span>Souvenirs</span><b data-result="memories"></b></li><li><span>Lettres</span><b class="jg-slots" data-result="letters"></b></li><li><span>Retours au jalon</span><b data-result="deaths"></b></li><li class="jg-total"><span>Score</span><b data-result="score"></b></li></ul><p class="jg-rhythm" data-field="result-timing" hidden></p><nav class="jg-menu is-row"><button class="jg-primary" type="button" data-action="hub">Continuer${icon('arrow')}</button><button type="button" data-action="restart">${icon('reset')}Rejouer</button></nav></dialog>
        <dialog class="jg-settings" aria-labelledby="jg-settings-title"><form method="dialog"><header class="jg-card-head"><span>Echo</span><h2 id="jg-settings-title">Options</h2><button type="submit" class="jg-round jg-close" aria-label="Fermer les options">${icon('close')}</button></header>
            <fieldset><legend>Clavier</legend><div class="jg-presets">${[
                ['zqsd', 'ZQSD'],
                ['wasd', 'WASD'],
                ['arrows', 'Flèches'],
            ]
                .map(
                    ([id, label]) => `<button type="button" data-action="preset" data-preset="${id}">${label}</button>`
                )
                .join(
                    ''
                )}</div>${BINDING_ENTRIES.map(([action, label]) => `<label class="jg-binding-row"><span>${label}</span><button type="button" data-action="rebind" data-binding="${action}" aria-label="Modifier la touche : ${label}">${keyLabel(DEFAULT_BINDINGS[action])}</button></label>`).join('')}<p class="jg-binding-message" role="status">Choisis une action, puis appuie sur sa nouvelle touche.</p><label class="jg-check"><input type="checkbox" data-setting="mouseAttack" checked /><span>Frapper avec le clic gauche</span></label></fieldset>
            <fieldset><legend>Audio</legend>${[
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
                )}</fieldset><fieldset><legend>Confort</legend><label class="jg-check"><input type="checkbox" data-setting="reducedMotion" /><span>Réduire les mouvements</span></label><label class="jg-check"><input type="checkbox" data-setting="highContrast" /><span>Contraste renforcé</span></label></fieldset><div class="jg-settings-actions"><button type="button" data-action="defaults">Par défaut</button><button class="jg-primary" type="submit">Terminé</button></div>
        </form></dialog>
    </div>`;
}
