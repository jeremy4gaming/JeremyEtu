// @ts-check
import { gameShell } from './ShellView.js';
import { createSimulation, stepSimulation, enterCourse, returnToHub, placePlayer, FIXED_STEP } from './Simulation.js';
import { hubLevel, courseLevel } from './Levels.js';
import { SCORES, getScore, scoreTrack } from './Score.js';
import { syncAdjust } from './Sync.js';
import { createPhases, slowHint } from './Loading.js';
import { blankProgress, loadProgress, saveProgress, recordResult, totalStars, formatTime, medalFor } from './Progress.js';
/** @param {string[]} letters */
const letterRow = letters => ['S', 'I', 'L', 'E'].map(letter => letters.includes(letter) ? letter : '·').join('');
import { EXPERIENCES, getExperience } from '../Catalog.js';
import { createPreviewInput, keyAction, keyToken, joystickVector } from '../PreviewInput.js';
import { DEFAULT_SETTINGS, DEFAULT_BINDINGS, BINDING_LABELS, CONTROL_PRESETS, loadSettings, saveSettings, keyLabel, isBindingKey, bindingConflict } from '../Settings.js';
import { createMusicPreview } from '../MusicPreview.js';
import { icon } from '../Views.js';

/**
 * @typedef {import('./Simulation.js').SimState} SimState
 * @typedef {import('./Simulation.js').SimEvent} SimEvent
 * @typedef {import('./Simulation.js').Level} Level
 * @typedef {import('./Simulation.js').Portal & { theme?: string, title?: string, label?: string }} HubPortal
 * @typedef {import('./Levels.js').CourseLevel} CourseLevel
 * @typedef {import('./Progress.js').Progress} Progress
 * @typedef {import('./Loading.js').Phases} Phases
 * @typedef {import('../Settings.js').Settings} Settings
 * @typedef {import('../Settings.js').BindingAction} BindingAction
 * @typedef {Exclude<keyof Settings, 'bindings'>} SettingKey
 * @typedef {'master' | 'music' | 'effects' | 'ambient'} VolumeKey
 * @typedef {Awaited<ReturnType<typeof import('./WorldView.js').createWorldView>>} WorldViewHandle
 * @typedef {'jumpPressed' | 'attackPressed' | 'downPressed'} PendingKey
 * @typedef {'jump' | 'attack' | 'pause'} PadKey
 */

/**
 * @param {Event} event
 * @param {string} selector
 */
const closestOf = (event, selector) => event.target instanceof Element ? /** @type {HTMLElement | null} */ (event.target.closest(selector)) : null;

// Playable instance: no game singleton, legacy Journey import, server API or
// interop in the frame loop. The retained lab has its own independent entry.
/** @param {HTMLElement} mount */
export function createGame(mount) {
    mount.innerHTML = gameShell();
    const root = /** @type {HTMLElement} */ (mount.querySelector('.jn-game'));
    // The shell rendered above always contains the elements selected below.
    /** @param {string} selector @param {ParentNode} [parent] */
    const $ = (selector, parent = root) => /** @type {HTMLElement} */ (parent.querySelector(selector));
    /** @param {string} selector */
    const all = selector => /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(selector));
    /** @param {string} selector */
    const dialogs = selector => /** @type {NodeListOf<HTMLDialogElement>} */ (root.querySelectorAll(selector));
    /** @param {string} selector */
    const dialogOf = selector => /** @type {HTMLDialogElement} */ ($(selector));
    const stage = $('.jg-stage');
    const abort = new AbortController(); const signal = abort.signal;
    /** @type {Storage | null} */
    let storage; try { storage = globalThis.localStorage; } catch { storage = null; }
    let settings = loadSettings(storage, matchMedia('(prefers-reduced-motion: reduce)').matches);
    const input = createPreviewInput(settings.bindings);
    const query = new URL(location.href).searchParams;
    const directLevel = EXPERIENCES.find(item => item.id === query.get('level')) ?? SCORES.find(item => item.id === query.get('level'));
    let state = createSimulation(directLevel ? courseLevel(directLevel.id) : hubLevel());
    // QA only: /echo?level=orage&debug&x=140 starts a course near a given position.
    if (directLevel && query.has('debug') && Number.isFinite(Number(query.get('x')))) placePlayer(state, Number(query.get('x')));
    /** @type {Progress} */
    let progress = blankProgress();
    /** @type {WorldViewHandle | null} */
    let view = null; let disposed = false;
    /** @type {number | null} */
    let frame = null; let previousTime = 0; let accumulator = 0;
    /** @type {{ id: string, elapsed: number } | null} */
    let transition = null;
    /** @type {number | undefined} */
    let loaderTimer;
    /** @type {number | undefined} */
    let slowTimer;
    /** @type {Phases | null} */
    let phases = null;
    let busy = true; let loadTicket = 0; let loaderSince = performance.now();
    /** @type {BindingAction | null} */
    let captured = null;
    let paused = false; let sound = false; let soundVersion = 0; let lastHud = 0; let lastRevision = -1;
    /** @type {number | null} */
    let timingTimer = null;
    let lastBeat = -1;
    /** @type {number | null} */
    let stickPointer = null;
    /** @type {DOMRect | null} */
    let stickBounds = null;
    /** @type {number | null} */
    let noticeTimer = null;
    /** @type {number | null} */
    let mouseAttack = null;
    /** @type {Map<number, HTMLElement>} */
    const heldPointers = new Map();
    /** @type {Record<PendingKey, boolean>} */
    const pending = { jumpPressed: false, attackPressed: false, downPressed: false };
    /** @type {Record<PadKey, boolean>} */
    const padPrevious = { jump: false, attack: false, pause: false }; let downWasHeld = false;
    /** @param {string} name */
    const field = name => $(`[data-field="${name}"]`);
    const music = createMusicPreview({ settings, onError: () => { sound = false; updateSound(); notice('Le son n’a pas démarré. Le parcours reste jouable en silence.'); } });

    /** @param {string} text */
    function notice(text) {
        if (disposed) return;
        const element = $('.jg-notice'); element.textContent = text; element.classList.add('is-visible');
        if (noticeTimer !== null) clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { element.classList.remove('is-visible'); noticeTimer = null; }, 2400);
    }
    function blocked() { return busy || paused || document.hidden || !!root.querySelector('dialog[open]') || !view; }
    function clearInput() {
        input.reset(); accumulator = 0; downWasHeld = false; mouseAttack = null;
        for (const key of /** @type {PendingKey[]} */ (Object.keys(pending))) pending[key] = false;
        for (const [id, button] of heldPointers) { button.classList.remove('is-pressed'); if (button.hasPointerCapture?.(id)) button.releasePointerCapture(id); }
        heldPointers.clear();
        const stick = $('.jg-stick'); const id = stickPointer; stickPointer = null; stickBounds = null;
        if (id !== null && stick.hasPointerCapture?.(id)) stick.releasePointerCapture(id);
        stick.classList.remove('is-pressed'); $('.jg-stick-knob').style.transform = 'translate(0,0)'; root.dataset.stick = '0,0';
        for (const key of /** @type {PadKey[]} */ (Object.keys(padPrevious))) padPrevious[key] = false;
    }
    function updateSound() {
        const button = $('[data-action="sound"]'); button.innerHTML = icon(sound ? 'sound' : 'mute'); button.setAttribute('aria-pressed', String(sound));
        root.dataset.audio = sound ? music.snapshot().playing ? 'playing' : 'paused' : 'muted';
    }
    async function resumeSound() {
        const version = soundVersion;
        if (!sound || blocked()) return;
        const ok = await music.play();
        if (disposed || version !== soundVersion) return;
        if (!ok) sound = false;
        if (blocked() || !sound) music.pause();
        updateSound();
    }
    function transport() { if (blocked() || transition) music.pause(); else if (sound) void resumeSound(); updateSound(); }
    /** @param {Settings} next @param {boolean} [persist] */
    function applySettings(next, persist = true) {
        settings = persist ? saveSettings(next, storage) : next; input.setBindings(settings.bindings); view?.setSettings(settings); music.setVolumes(settings);
        root.dataset.contrast = settings.highContrast ? 'high' : 'normal'; root.dataset.motion = settings.reducedMotion ? 'reduced' : 'full';
        for (const element of /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll('[data-setting]'))) { const value = settings[/** @type {SettingKey} */ (element.dataset.setting)]; if (element.type === 'checkbox') element.checked = Boolean(value); else element.value = String(value); }
        for (const element of all('[data-value]')) element.textContent = `${settings[/** @type {VolumeKey} */ (element.dataset.value)]} %`;
        for (const button of all('[data-binding]')) { button.textContent = captured === button.dataset.binding ? 'Nouvelle touche…' : keyLabel(settings.bindings[/** @type {BindingAction} */ (button.dataset.binding)]); button.setAttribute('aria-pressed', String(captured === button.dataset.binding)); }
        for (const element of all('[data-key]')) element.textContent = keyLabel(settings.bindings[/** @type {BindingAction} */ (element.dataset.key)]);
        root.dataset.capture = captured ?? 'none';
    }
    function updateHud() {
        const hub = state.level.kind === 'hub'; root.dataset.mode = hub ? 'hub' : 'play'; root.dataset.level = state.level.id; root.dataset.kind = hub ? 'hub' : state.level.kind;
        $('.jg-brand h1').textContent = hub ? 'La galerie des voix' : state.level.title;
        $('.jg-stats').hidden = hub; $('.jg-level-note').hidden = hub;
        $('.jg-hub-return').hidden = hub; $('.jg-progress').hidden = hub || state.level.kind === 'infini';
        $('[data-stat="score"]').textContent = state.score.toLocaleString('fr-FR');
        const totalStarsLine = /** @type {HTMLElement | null} */ (root.querySelector('[data-field="total-stars"]'));
        if (totalStarsLine) {
            const earned = totalStars(progress, state.level.portals.map(item => item.id));
            const possible = state.level.portals.length * 3;
            totalStarsLine.hidden = false;
            totalStarsLine.textContent = earned > 0 ? `Étoiles : ${earned} / ${possible}` : 'Terminez un parcours, trouvez ses souvenirs, sans retour au jalon : 3 étoiles par tableau.';
        }
        $('[data-stat="shards"]').textContent = String(state.shards); $('[data-stat="memories"]').textContent = String(state.memories);
        $('[data-stat="letters"]').textContent = letterRow(state.letters); $('[data-stat="memory-total"]').textContent = String(state.level.pickups.filter(item => item.kind === 'memory').length);
        // Adaptive music: danger and combos raise the arrangement, the gallery stays calm.
        if (music.setIntensity) {
            const boss = state.boss && state.boss.phase !== 'idle';
            const danger = state.player.health === 1 || state.player.hurt > 0;
            const energy = boss ? 0.95 : danger ? 0.8 : state.combo > 5 ? 0.75 : state.combo > 0 ? 0.6 : Math.abs(state.player.vx) > 7.5 || state.player.attack >= 0 ? 0.6 : 0.45;
            music.setIntensity(state.level.kind === 'hub' ? 0.25 : energy);
        }
        $('[data-stat="health"]').textContent = '●'.repeat(state.player.health) + '○'.repeat(3 - state.player.health);
        $('[data-stat="health"]').setAttribute('aria-label', `${state.player.health} points de vie sur trois`);
        const boss = state.boss && state.boss.phase !== 'idle' ? state.boss : null; const bossPanel = $('.jg-boss'); bossPanel.hidden = !boss;
        if (boss) {
            $('i', bossPanel).style.width = `${boss.hp / boss.maxHp * 100}%`; $('.jg-boss-bar', bossPanel).setAttribute('aria-valuenow', String(boss.hp));
            field('boss-hint').textContent = boss.phase === 'stun' ? 'Étourdi : frappez maintenant !' : boss.phase === 'telegraph' ? 'Il lève les bras : sautez par-dessus l’onde.' : 'Gardez vos distances, attendez qu’il vacille.';
        }
        $('.jg-progress i').style.width = `${Math.min(100, state.player.x / state.level.length * 100)}%`;
        if (hub) {
            /** @type {HubPortal[]} */
            const portals = state.level.portals;
            const portal = portals.find(item => item.id === state.nearPortal);
            if (portal?.theme && view) void view.prepare(portal.theme);
            field('portal-title').textContent = portal ? portal.title ?? '' : 'Approchez-vous d’un tableau.';
            field('portal-tag').textContent = portal ? portal.label ?? '' : 'GALERIE JOUABLE';
            field('portal-help').textContent = portal ? 'Sautez dans la peinture pour commencer ce parcours.' : 'Déplacez-vous avec Q/D ou le joystick, puis sautez à l’intérieur.';
        }
        root.dataset.state = JSON.stringify({ mode: hub ? 'hub' : 'play', level: state.level.id, time: state.time, x: state.player.x, y: state.player.y, vx: state.player.vx, vy: state.player.vy, grounded: state.player.grounded, gliding: state.player.gliding, wallRun: state.player.wallRun, charge: state.player.charge, boss: state.boss ? { hp: state.boss.hp, phase: state.boss.phase } : null, shots: state.shots.length, drift: state.level.autoRun && sound && music.snapshot().playing ? music.time() - state.time : null, timing: state.timing, health: state.player.health, nearPortal: state.nearPortal, entering: state.entering, score: state.score, shards: state.shards, memories: state.memories, enemies: state.foes.filter(foe => foe.alive).length, nearestFoe: Math.min(99, ...state.foes.filter(foe => foe.alive && foe.x > state.player.x - 0.5).map(foe => foe.x - state.player.x)), deaths: state.deaths, finished: state.finished, checkpoint: state.checkpoint.x });
        root.dataset.render = JSON.stringify(view?.snapshot() ?? {});
    }
    /** @type {Record<string, string>} */
    const LOAD_LABELS = { code: 'Lancement du moteur…', models: 'Réveil des personnages…', art: 'Peinture du décor…', warm: 'Allumage des lumières…' };
    /** @param {number} fraction @param {string} phase @param {string} [label] */
    function paintLoader(fraction, phase, label) {
        const percent = Math.round(fraction * 100);
        for (const bar of all('.jg-load-bar')) { /** @type {HTMLElement} */ (bar.firstElementChild).style.width = `${percent}%`; bar.setAttribute('aria-valuenow', String(percent)); }
        const hint = slowHint((performance.now() - loaderSince) / 1000);
        for (const element of all('[data-field="load-detail"]')) element.textContent = hint || (label ? `${label} ${percent} %` : '');
        root.dataset.load = String(percent);
    }
    // overlay 'loading' covers the whole game (start, restart, back to the gallery) and appears only after `delay` ms,
    // so a quick load never flashes a screen; 'transition' reuses the painting fade, whose bar fades in on its own.
    /** @param {{ weights: Record<string, number>, overlay?: string, delay?: number, title?: string | null }} options */
    function beginLoader({ weights, overlay = 'loading', delay = 0, title = null }) {
        clearTimeout(loaderTimer); clearInterval(slowTimer);
        loaderSince = performance.now(); const current = phases = createPhases(weights, paintLoader, LOAD_LABELS); paintLoader(0, Object.keys(weights)[0], LOAD_LABELS[Object.keys(weights)[0]]);
        const screen = $('.jg-loading');
        if (title) $('strong', screen).textContent = title;
        if (overlay === 'loading') { if (delay) loaderTimer = setTimeout(() => { screen.hidden = false; }, delay); else screen.hidden = false; }
        else root.dataset.loading = 'true';
        slowTimer = setInterval(() => paintLoader(current.fraction, current.phase, LOAD_LABELS[current.phase]), 1000);
        return current;
    }
    function endLoader() { clearTimeout(loaderTimer); clearInterval(slowTimer); $('.jg-loading').hidden = true; root.dataset.loading = 'false'; }
    // Enters a level once everything it needs is ready: pictures downloaded, textures on the GPU, shaders compiled.
    // Input and the simulation stay blocked meanwhile, so the first second of play never stutters.
    /** @param {SimState} next @param {{ overlay?: string, delay?: number, title?: string | null }} [options] */
    async function enter(next, { overlay = 'loading', delay = 250, title = null } = {}) {
        if (busy || !view) return;
        busy = true; const ticket = ++loadTicket;
        clearInput(); music.pause();
        for (const dialog of dialogs('dialog[open]')) dialog.close();
        beginLoader({ weights: { art: 0.55, warm: 0.45 }, overlay, delay, title });
        try {
            await view.prepare(next.level.theme, fraction => phases?.report('art', fraction)); phases?.done('art');
            if (disposed || ticket !== loadTicket) return;
            load(next);
            await view.warm(fraction => phases?.report('warm', fraction)); phases?.done('warm');
        } catch { /* the level still opens, with the fallback art */ }
        finally {
            if (ticket === loadTicket && !disposed) {
                busy = false; transition = null; root.dataset.transition = 'false'; endLoader();
                accumulator = 0; previousTime = 0; transport(); stage.focus({ preventScroll: true });
            }
        }
    }
    /** @param {SimState} next */
    function load(next) {
        state = next; clearInput(); paused = false;
        for (const dialog of dialogs('dialog[open]')) dialog.close();
        captured = null;
        view?.load(state.level); view?.setSettings(settings); view?.setProgress?.(progress); lastRevision = state.level.revision;
        music.stop(); music.setTrack(trackFor(state.level)); music.setMood?.(state.level.kind === 'hub' ? 'gallery' : 'level'); lastBeat = -1;
        const event = state.level.events[0]; field('chapter').textContent = event?.text ?? ''; field('hint').textContent = event?.hint ?? '';
        const url = new URL(location.href); if (state.level.kind === 'hub') url.searchParams.delete('level'); else url.searchParams.set('level', state.level.id); history.replaceState(history.state, '', url);
        updateHud(); transport(); stage.focus({ preventScroll: true });
        if (state.level.autoRun && !sound) notice('Course rythmée : activez la musique pour jouer sur le temps. Le métronome reste visible en silence.');
    }
    /** @param {Level} level */
    function trackFor(level) {
        if (level.kind === 'hub') return getExperience('jardins');
        const score = getScore(level.id);
        return score ? scoreTrack(score) : getExperience(getExperience(level.id).theme);
    }
    function results() {
        clearInput(); music.pause();
        field('result-title').textContent = state.level.title;
        /** @type {('score' | 'shards')[]} */
        const totals = ['score', 'shards'];
        for (const name of totals) $(`[data-result="${name}"]`).textContent = state[name].toLocaleString('fr-FR');
        const memoryTotal = state.level.pickups.filter(item => item.kind === 'memory').length;
        $('[data-result="memories"]').textContent = `${state.memories} / ${memoryTotal}`;
        $('[data-result="letters"]').textContent = letterRow(state.letters);
        const rhythm = field('result-timing'); rhythm.hidden = !state.level.autoRun;
        if (state.level.autoRun) rhythm.textContent = state.timing.total ? `Sur le temps : ${Math.round(state.timing.perfect / state.timing.total * 100)} % (${state.timing.perfect} / ${state.timing.total} actions)` : '';
        $('[data-result="time"]').textContent = `${formatTime(state.time)} · ${state.deaths} retour${state.deaths > 1 ? 's' : ''} au jalon`;
        const entry = recordResult(progress, state.level.id, { score: state.score, time: state.time, memories: state.memories, deaths: state.deaths, memoryTotal: memoryTotal, letters: state.letters });
        saveProgress(progress, storage);
        view?.setProgress?.(progress);
        const stars = field('result-stars'); stars.hidden = false;
        stars.textContent = entry.stars >= 3 ? `★★★ Parcours parfait.` : entry.stars === 2 ? `★★☆ Encore un effort pour la troisième étoile.` : `★☆☆ Belle arrivée. Rejouez pour les souvenirs et le sans-faute.`;
        /** @type {CourseLevel} */
        const course = state.level;
        const medal = medalFor(state.time, course.medals);
        const medalLine = field('result-medal'); medalLine.hidden = !course.medals;
        if (course.medals) medalLine.textContent = medal ? `Médaille ${medal} · ${formatTime(state.time)}` : `Pas de médaille cette fois. Le bronze se joue en moins de ${course.medals.bronze} s.`;
        dialogOf('.jg-results').showModal();
    }
    function pause() {
        if (busy || transition || state.finished) return;
        paused = !paused; clearInput();
        const dialog = dialogOf('.jg-pause'); if (paused && !dialog.open) dialog.showModal(); else if (!paused && dialog.open) dialog.close();
        transport(); if (!paused) stage.focus({ preventScroll: true });
    }
    function flashTiming() {
        const element = field('timing'); element.classList.remove('is-visible'); void element.offsetWidth; element.classList.add('is-visible');
        if (timingTimer !== null) clearTimeout(timingTimer);
        timingTimer = setTimeout(() => { element.classList.remove('is-visible'); timingTimer = null; }, 700);
    }
    // The beat indicator is visible even with the music off: the rhythm must not depend on sound.
    function pulseBeat() {
        if (!state.level.autoRun) { if (lastBeat !== -1) { lastBeat = -1; root.dataset.beat = ''; } return; }
        const beat = Math.floor(state.time * state.level.autoRun.bpm / 60);
        if (beat === lastBeat) return;
        lastBeat = beat; root.dataset.beat = String(beat % 4);
        const pulse = $('.jg-beat'); pulse.classList.remove('is-pulsing'); void pulse.offsetWidth; pulse.classList.add('is-pulsing');
    }
    /** @param {SimEvent} event */
    function eventFeedback(event) {
        view?.effect(event, state.player);
        if (event.type === 'portal') {
            transition = { id: event.id ?? '', elapsed: 0 }; clearInput(); music.pause(); root.dataset.transition = 'true';
            /** @type {HubPortal[]} */
            const portals = state.level.portals;
            $('.jg-transition strong').textContent = portals.find(item => item.id === event.id)?.title ?? '';
        } else if (event.type === 'chapter') { field('chapter').textContent = event.text ?? ''; field('hint').textContent = event.hint ?? ''; }
        else if (event.type === 'memory') { music.stinger?.('memory'); notice(`Souvenir retrouvé · ${event.count} / 3`); }
        else if (event.type === 'letter') notice(`Lettre ${event.letter} · ${letterRow(state.letters)}`);
        else if (event.type === 'checkpoint') { music.stinger?.('checkpoint'); notice('Jalon accordé · reprise ici en cas de chute.'); }
        else if (event.type === 'respawn') {
            if (state.level.autoRun) { music.seek(state.time); notice('La phrase reprend. Retrouvez le temps.'); }
            else notice('La phrase vous attend. Reprenez au dernier jalon.');
            music.stinger?.('respawn');
        }
        else if (event.type === 'timing') { if (event.perfect) flashTiming(); }
        else if (event.type === 'boss-start') { music.stinger?.('boss-start'); notice('Le Gardien s’éveille. Il ne vacille qu’après avoir frappé le sol.'); }
        else if (event.type === 'boss-defeated') { music.stinger?.('boss-defeated'); notice('Le Gardien s’effondre. L’arche est ouverte.'); }
        else if (event.type === 'stagger') notice('Étourdie : la Carapace s’ouvre à un coup rapide.');
        else if (event.type === 'gate-open') { music.effect('memory', { melodic: !!state.level.autoRun }); notice('Passage ouvert !'); }
        else if (event.type === 'cage-open') { music.effect('memory', { melodic: !!state.level.autoRun }); notice('Cage ouverte : les lueurs sont libres. +450'); }
        else if (event.type === 'heart') { music.effect('memory', { melodic: !!state.level.autoRun }); notice('Cœur retrouvé : +1 point de vie.'); }
        else if (event.type === 'finish') results();
        if (['jump', 'wall-jump', 'wall-run', 'attack', 'heavy', 'charged', 'enemy-hit', 'guard', 'shot-hit', 'boss-hit', 'boss-slam', 'spring', 'crumble', 'pickup', 'memory', 'pound-land', 'dash', 'wisp'].includes(event.type)) music.effect(['attack', 'heavy', 'enemy-hit', 'shot-hit', 'boss-hit'].includes(event.type) ? 'attack' : ['pound-land', 'guard', 'boss-slam', 'crumble'].includes(event.type) ? 'groundPound' : 'jump', { melodic: !!state.level.autoRun });
    }
    function gamepad() {
        if (document.activeElement !== stage || !navigator.getGamepads) { input.setGamepad(null); return; }
        /** @type {Gamepad | null | undefined} */
        let pad; try { pad = [...navigator.getGamepads()].find(item => item?.connected && item.mapping === 'standard'); } catch { return; }
        if (!pad) { input.setGamepad(null); return; }
        const axis = joystickVector(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 1); const buttons = pad.buttons;
        input.setGamepad({ x: buttons[14]?.pressed ? -1 : buttons[15]?.pressed ? 1 : axis.x, y: buttons[12]?.pressed ? -1 : buttons[13]?.pressed ? 1 : axis.y, run: !!buttons[7]?.pressed || !!buttons[5]?.pressed, jump: !!buttons[0]?.pressed });
        const pressed = { jump: !!buttons[0]?.pressed, attack: !!buttons[2]?.pressed, pause: !!buttons[9]?.pressed };
        for (const name of /** @type {PadKey[]} */ (Object.keys(pressed))) { if (pressed[name] && !padPrevious[name]) { if (name === 'pause') pause(); else pending[name === 'jump' ? 'jumpPressed' : 'attackPressed'] = true; } padPrevious[name] = pressed[name]; }
    }
    /** @param {number} time */
    function tick(time) {
        frame = null; if (disposed) return;
        const delta = previousTime ? Math.min(0.12, (time - previousTime) / 1000) : 0; previousTime = time;
        if (!blocked()) {
            if (transition) {
                transition.elapsed += delta;
                // The next theme's pictures start downloading during the fade; the level opens once everything is ready.
                const hubPortals = /** @type {HubPortal[]} */ (state.level.portals);
                const upcoming = hubPortals.find(item => item.id === transition?.id)?.theme;
                if (upcoming) void view?.prepare(upcoming);
                if (transition.elapsed >= 0.42) void enter(enterCourse(state, transition.id), { overlay: 'transition' });
            } else {
                gamepad(); const held = input.sample();
                // The audio clock is the master in a musical level: absorb small drift, move the music on a big one.
                if (state.level.autoRun && sound && music.snapshot().playing) { const fix = syncAdjust(music.time() - state.time); if (fix.seek) music.seek(state.time); else accumulator += fix.nudge; }
                if (held.downHeld && !downWasHeld) pending.downPressed = true; downWasHeld = held.downHeld;
                accumulator += delta;
                while (accumulator >= FIXED_STEP && !blocked() && !transition) {
                    stepSimulation(state, { ...held, ...pending });
                    for (const name of /** @type {PendingKey[]} */ (Object.keys(pending))) pending[name] = false;
                    for (const event of state.events) eventFeedback(event);
                    accumulator -= FIXED_STEP;
                    if (state.level.revision !== lastRevision) { view?.load(state.level, true); lastRevision = state.level.revision; }
                }
            }
        }
        pulseBeat();
        view?.render(state, blocked() ? 0 : delta);
        if (time - lastHud > 180) { lastHud = time; updateHud(); }
        if (!document.hidden) frame = requestAnimationFrame(tick);
    }
    function startFrames() { if (frame === null && !disposed && !document.hidden) { previousTime = 0; frame = requestAnimationFrame(tick); } }
    /** @param {string | null} kind */
    function action(kind) { if (blocked() || transition) return; if (kind === 'jump' || kind === 'up') pending.jumpPressed = true; else if (kind === 'attack') pending.attackPressed = true; else if (kind === 'down') pending.downPressed = true; }

    root.addEventListener('click', event => {
        const button = closestOf(event, 'button[data-action]'); if (!button) return;
        const name = button.dataset.action;
        if (name === 'pause' || name === 'resume') pause();
        else if (name === 'settings') { clearInput(); dialogOf('.jg-settings').showModal(); transport(); }
        else if (name === 'restart') { const next = state.level.kind === 'hub' ? createSimulation(hubLevel()) : createSimulation(courseLevel(state.level.id, state.level.seed)); next.lastHubX = state.lastHubX; void enter(next, { title: state.level.kind === 'hub' ? 'La galerie des voix' : state.level.title }); }
        else if (name === 'hub') { if (state.level.kind === 'infini' && !state.finished && state.time > 1) { state.finished = true; state.endReason = 'halt'; results(); } else void enter(returnToHub(state), { title: 'Retour à la galerie…' }); }
        else if (name === 'sound') { soundVersion++; sound = !sound; if (!sound) music.stop(); transport(); }
        else if (name === 'defaults') { captured = null; applySettings({ ...DEFAULT_SETTINGS }); }
        else if (name === 'preset') { captured = null; applySettings({ ...settings, bindings: CONTROL_PRESETS[/** @type {keyof typeof CONTROL_PRESETS} */ (button.dataset.preset)] ?? DEFAULT_BINDINGS }); }
        else if (name === 'rebind') { captured = captured === button.dataset.binding ? null : /** @type {BindingAction | undefined} */ (button.dataset.binding) ?? null; applySettings(settings, false); $('.jg-binding-message').textContent = captured ? 'Appuyez sur la nouvelle touche. Échap annule.' : 'Choisissez une action.'; }
        else if (name === 'reload') location.reload();
    }, { signal });
    root.addEventListener('input', event => { const control = /** @type {HTMLInputElement | null} */ (closestOf(event, '[data-setting]')); if (control) applySettings({ ...settings, [control.dataset.setting ?? '']: control.type === 'checkbox' ? control.checked : Number(control.value) }); }, { signal });
    root.addEventListener('keydown', event => {
        if (!captured || !root.querySelector('.jg-settings[open]')) return;
        if (event.key === 'Tab') return; event.preventDefault(); event.stopPropagation();
        if (event.key === 'Escape') { captured = null; applySettings(settings, false); return; }
        const token = keyToken(event); const message = $('.jg-binding-message');
        if (!isBindingKey(token)) { message.textContent = 'Cette touche est réservée au navigateur.'; return; }
        const conflict = bindingConflict(settings.bindings, captured, token);
        if (conflict) { message.textContent = `${keyLabel(token)} est déjà attribuée à « ${BINDING_LABELS[conflict]} ».`; return; }
        const target = captured; captured = null; applySettings({ ...settings, bindings: { ...settings.bindings, [target]: token } }); message.textContent = 'Configuration enregistrée pour Échos.';
    }, { signal, capture: true });
    stage.addEventListener('keydown', event => {
        if (event.code === 'Escape') { event.preventDefault(); pause(); return; }
        if (!keyAction(event, settings.bindings) || blocked()) return; event.preventDefault();
        // A key already held when the stage gains focus arrives as a repeat: it
        // must still move the character, but one-shot actions fire only once.
        const pressed = input.pressKey(event); if (!event.repeat) action(pressed);
    }, { signal });
    stage.addEventListener('keyup', event => input.releaseKey(event), { signal });
    stage.addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse') return; stage.focus({ preventScroll: true }); if (event.button === 0 && settings.mouseAttack && !blocked()) { mouseAttack = event.pointerId; input.setButton('attack', true); action('attack'); } }, { signal });
    stage.addEventListener('blur', clearInput, { signal });
    /** @param {PointerEvent} event */
    function moveStick(event) {
        if (event.pointerId !== stickPointer || !stickBounds) return;
        const radius = stickBounds.width * 0.30; const value = joystickVector(event.clientX - stickBounds.left - stickBounds.width / 2, event.clientY - stickBounds.top - stickBounds.height / 2, radius);
        input.setStick(value.x, value.y); $('.jg-stick-knob').style.transform = `translate(${value.visualX * radius}px,${value.visualY * radius}px)`; root.dataset.stick = `${value.x.toFixed(2)},${value.y.toFixed(2)}`;
    }
    root.addEventListener('pointerdown', event => {
        const stick = closestOf(event, '[data-joystick]');
        if (stick && !blocked() && stickPointer === null) { event.preventDefault(); stickPointer = event.pointerId; stickBounds = stick.getBoundingClientRect(); stick.setPointerCapture(event.pointerId); stick.classList.add('is-pressed'); moveStick(event); return; }
        const button = closestOf(event, '[data-button]');
        if (button && !blocked()) { event.preventDefault(); button.setPointerCapture(event.pointerId); heldPointers.set(event.pointerId, button); button.classList.add('is-pressed'); input.setButton(button.dataset.button ?? '', true); action(button.dataset.button ?? ''); }
    }, { signal });
    root.addEventListener('pointermove', moveStick, { signal });
    /** @param {PointerEvent} event */
    const release = event => {
        if (event.pointerId === mouseAttack) { mouseAttack = null; input.setButton('attack', false); }
        if (event.pointerId === stickPointer) { const stick = $('.jg-stick'); stickPointer = null; stickBounds = null; input.setStick(0, 0); root.dataset.stick = '0,0'; stick.classList.remove('is-pressed'); $('.jg-stick-knob').style.transform = 'translate(0,0)'; if (stick.hasPointerCapture(event.pointerId)) stick.releasePointerCapture(event.pointerId); }
        const button = heldPointers.get(event.pointerId); if (button) { heldPointers.delete(event.pointerId); input.setButton(button.dataset.button ?? '', false); button.classList.remove('is-pressed'); if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId); }
    };
    for (const type of /** @type {['pointerup', 'pointercancel', 'lostpointercapture']} */ (['pointerup', 'pointercancel', 'lostpointercapture'])) root.addEventListener(type, release, { signal });
    for (const dialog of dialogs('dialog')) dialog.addEventListener('close', () => { captured = null; clearInput(); if (dialog.classList.contains('jg-pause')) paused = false; applySettings(settings, false); transport(); stage.focus({ preventScroll: true }); }, { signal });
    globalThis.addEventListener('blur', clearInput, { signal });
    document.addEventListener('visibilitychange', () => { clearInput(); if (document.hidden && frame !== null) { cancelAnimationFrame(frame); frame = null; } transport(); startFrames(); }, { signal });
    progress = loadProgress(storage);
    applySettings(settings, false); updateHud();
    void (async () => {
        try {
            const loading = beginLoader({ weights: { code: 0.12, models: 0.3, art: 0.28, warm: 0.3 } });
            loading.report('code', 0.15);
            const { createWorldView } = await import('./WorldView.js'); if (disposed) return;
            loading.report('code', 0.7);
            view = await createWorldView($('.jg-canvas')); if (disposed) { view.dispose(); return; }
            loading.done('code');
            await view.models(fraction => loading.report('models', fraction)); loading.done('models');
            await view.prepare(state.level.theme, fraction => loading.report('art', fraction)); loading.done('art');
            if (disposed) return;
            load(state);
            await view.warm(fraction => loading.report('warm', fraction)); loading.done('warm');
            if (disposed) return;
            busy = false; endLoader(); root.dataset.ready = 'true';
            if (query.has('debug')) Object.assign(globalThis, { __echos: { view, get state() { return state; } } });
            transport(); stage.focus({ preventScroll: true }); startFrames();
        } catch {
            if (disposed) return;
            clearInterval(slowTimer);
            root.dataset.ready = 'error'; $('.jg-loading').hidden = false; $('.jg-loading strong').textContent = 'La galerie n’a pas pu s’ouvrir.'; $('.jg-loading span').textContent = 'WebGL ou une dépendance réseau est indisponible. Réessayez ou consultez les maquettes.'; $('.jg-load-bar').hidden = true; $('[data-field="load-detail"]').textContent = ''; $('.jg-loading button').hidden = false; $('.jg-loading a').hidden = false;
        }
    })();
    return {
        snapshot: () => ({ level: state.level.id, player: { ...state.player }, score: state.score, time: state.time, disposed, render: view?.snapshot() }),
        async dispose() { if (disposed) return; disposed = true; abort.abort(); if (frame !== null) cancelAnimationFrame(frame); if (noticeTimer !== null) clearTimeout(noticeTimer); clearTimeout(loaderTimer); clearInterval(slowTimer); if (timingTimer !== null) clearTimeout(timingTimer); clearInput(); view?.dispose(); await music.dispose(); mount.replaceChildren(); }
    };
}
