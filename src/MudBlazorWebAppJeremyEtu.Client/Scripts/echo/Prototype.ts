import { EXPERIENCES, PALETTES, STORY, getBoard, getExperience, planSegments } from './Catalog.ts';
import { createBeatClock } from './BeatClock.ts';
import { createMusicPreview } from './MusicPreview.ts';
import { DEFAULT_SETTINGS, loadSettings, normalizeSettings, saveSettings, DEFAULT_BINDINGS, BINDING_LABELS, CONTROL_PRESETS, keyLabel, bindingConflict, isBindingKey } from './Settings.ts';
import type { BindingAction, Settings } from './Settings.ts';
import { createPreviewInput, joystickVector, keyToken, keyAction } from './PreviewInput.ts';
import type { ViewModel } from './Views.ts';
import { labView, menuView, gameplayView, musicView, infiniteView, storyView, resultsView, variantsView, interactionView, annotationsView, icon } from './Views.ts';

type PreviewScene = ReturnType<typeof import('./PreviewScene.ts').createPreviewScene>

function closestTo(event: Event, selector: string): HTMLElement | null {
    return event.target instanceof Element ? (event.target.closest(selector) as HTMLElement | null) : null;
}

// One instance per Blazor page / standalone host. DOM work never targets Journey,
// body styles, shared storage or a window-level game singleton.
export function createPrototype(mount: HTMLElement) {
    mount.innerHTML = labView();
    const root = mount.querySelector('.jn-lab') as HTMLElement;
    const pick = (selector: string) => (root.querySelector(selector) as HTMLElement);
    const abort = new AbortController();
    const signal = abort.signal;
    const stage = pick('.jn-scene');
    const canvasHost = pick('.jn-canvas-host');
    const screen = pick('.jn-screen');
    const feedback = pick('.jn-feedback');
    const live = pick('.jn-live');
    const bind = (name: string) => pick(`[data-bind="${name}"]`);
    let storage: Storage | null;
    try { storage = globalThis.localStorage; } catch { storage = null; }
    const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
    let settings = loadSettings(storage, motionQuery.matches);
    const query = new URL(globalThis.location.href).searchParams;
    const initialBoard = getBoard(query.get('maquette') ?? '').id;
    const model = {
        board: initialBoard,
        experience: getExperience(query.get('ile') ?? '').id,
        orientation: query.get('orientation') === 'landscape' ? 'landscape' : 'portrait',
        story: Math.min(STORY.length - 1, Math.max(0, Math.trunc(Number(query.get('chapitre')) || 0))),
        result: query.get('etat') === 'fin' ? 'fin' : 'pause',
        tier: Math.min(2, Math.max(0, Math.trunc(Number(query.get('palier')) || 0))),
        seed: 20261002, frozen: false, sound: false, immersion: false
    };
    if (initialBoard === 'infini') model.experience = 'infini';
    if (initialBoard === 'histoire') model.experience = 'histoire';
    if (initialBoard === 'musical' && getExperience(model.experience).kind !== 'musical') model.experience = 'jardins';
    const clock = createBeatClock({ bpm: getExperience(model.experience).bpm });
    let scene: PreviewScene | null = null;
    let disposed = false;
    let rendererGeneration = 0;
    let rendererLoading = false;
    let sceneModule: typeof import('./PreviewScene.ts') | null = null;
    let frame: number | null = null;
    let lastFrame = 0;
    let frames = 0;
    let lastStats = 0;
    let noticeTimer: ReturnType<typeof setTimeout> | null = null;
    let lastInteractiveBoard = ['menu', 'bilan'].includes(initialBoard) ? 'desktop' : initialBoard;
    const input = createPreviewInput(settings.bindings);
    const pointers: Map<number, HTMLElement> = new Map();
    const padPrevious: Record<string, boolean> = { jump: false, attack: false, pause: false };
    let joystickPointer: number | null = null;
    let joystickElement: HTMLElement | null = null;
    let joystickBounds: DOMRect | null = null;
    let downHeld = false;
    let capturingBinding: BindingAction | null = null;
    let rhythmNodes: HTMLElement[] = [];
    let rhythmBar: HTMLElement | null = null;
    let rhythmBeat: HTMLElement | null = null;
    let rhythmPlayhead: HTMLElement | null = null;
    let currentStep = -1;
    let soundGeneration = 0;

    const music = createMusicPreview({
        settings, track: getExperience(getExperience(model.experience).theme),
        onError: () => {
            if (disposed) return;
            model.sound = false;
            updateSound();
            announce('L’audio n’a pas démarré. Le rythme visuel reste disponible ; vous pouvez réessayer.');
        }
    });

    function announce(message: string, visible = true) {
        if (disposed) return;
        live.textContent = message;
        if (!visible) return;
        feedback.textContent = message;
        feedback.classList.add('is-visible');
        if (noticeTimer !== null) clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => {
            if (!disposed) feedback.classList.remove('is-visible');
            noticeTimer = null;
        }, 2100);
    }

    function blocked() {
        return model.frozen || document.hidden || model.board === 'bilan' || !!root.querySelector('dialog[open]');
    }

    function activeBeat() {
        return model.sound ? music.position() : clock.position();
    }

    function updateSound() {
        root.dataset.audio = model.sound ? music.snapshot().playing ? 'playing' : 'paused' : 'muted';
        for (const button of (root.querySelectorAll('[data-action="sound"]') as NodeListOf<HTMLElement>)) {
            button.setAttribute('aria-pressed', String(model.sound));
            button.setAttribute('aria-label', model.sound ? 'Couper l’esquisse musicale' : 'Écouter l’esquisse musicale originale');
            const glyph = button.querySelector('.jn-icon');
            if (glyph) glyph.outerHTML = icon(model.sound ? 'sound' : 'mute');
        }
        for (const label of root.querySelectorAll('[data-bind="sound-label"]')) label.textContent = model.sound ? 'Couper l’esquisse' : 'Écouter l’esquisse';
    }

    function updateStats() {
        root.dataset.previewFrames = String(frames);
        root.dataset.sceneStats = JSON.stringify(scene?.snapshot() ?? {});
        root.dataset.audio = model.sound ? music.snapshot().playing ? 'playing' : 'paused' : 'muted';
    }

    function startFrames() {
        if (disposed || frame !== null || document.hidden) return;
        lastFrame = 0;
        frame = requestAnimationFrame(tick);
    }

    function syncTransport() {
        if (disposed) return;
        if (blocked()) {
            clock.pause();
            music.pause();
        } else {
            clock.resume();
            if (model.sound && !music.snapshot().playing) {
                const generation = soundGeneration;
                music.play().then(success => {
                    if (disposed || generation !== soundGeneration) return;
                    if (!success) model.sound = false;
                    // A dialog/route may have changed while AudioContext resumed.
                    if (!model.sound) music.stop();
                    else if (blocked()) music.pause();
                    updateSound();
                });
            }
        }
        updateSound();
        startFrames();
    }

    const knobOf = (element: HTMLElement) => (element.querySelector('.jn-joystick-knob') as HTMLElement);

    function clearInputs() {
        input.reset();
        downHeld = false;
        for (const [id, button] of pointers) {
            button.classList.remove('is-pressed');
            if (button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
        }
        pointers.clear();
        if (joystickElement && joystickPointer !== null && joystickElement.hasPointerCapture?.(joystickPointer)) joystickElement.releasePointerCapture(joystickPointer);
        joystickPointer = null;
        joystickBounds = null;
        if (joystickElement) {
            joystickElement.classList.remove('is-pressed');
            knobOf(joystickElement).style.transform = 'translate(0, 0)';
        }
        joystickElement = null;
        root.dataset.stick = '0,0';
        for (const name of Object.keys(padPrevious)) padPrevious[name] = false;
    }

    function updateSettings(next: unknown, persist = true) {
        settings = persist ? saveSettings(next, storage) : normalizeSettings(next, motionQuery.matches);
        input.setBindings(settings.bindings);
        root.dataset.motion = settings.reducedMotion ? 'reduced' : 'full';
        root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
        root.dataset.guides = String(settings.guides);
        pick('[data-action="guides"]').setAttribute('aria-pressed', String(settings.guides));
        for (const input of (root.querySelectorAll('[data-setting]') as NodeListOf<HTMLInputElement>)) {
            const name = input.dataset.setting as keyof Settings;
            if (input.type === 'checkbox') input.checked = !!settings[name];
            else input.value = String(settings[name]);
        }
        for (const output of (root.querySelectorAll('[data-value]') as NodeListOf<HTMLElement>)) output.textContent = `${settings[(output.dataset.value as keyof Settings)]} %`;
        scene?.setSettings(settings);
        scene?.update(0, activeBeat(), false);
        music.setVolumes(settings);
        updateBindingLabels();
    }

    function updateBindingLabels() {
        for (const button of (root.querySelectorAll('[data-binding]') as NodeListOf<HTMLElement>)) {
            const action = button.dataset.binding as BindingAction;
            button.textContent = capturingBinding === action ? 'Appuyez sur une touche…' : keyLabel(settings.bindings[action]);
            button.setAttribute('aria-pressed', String(capturingBinding === action));
        }
        root.dataset.capture = capturingBinding ?? 'none';
        const hints = root.querySelectorAll('[data-key-hint]') as NodeListOf<HTMLElement>;
        for (const hint of hints) hint.textContent = keyLabel(settings.bindings[(hint.dataset.keyHint as BindingAction)]);
        for (const hint of (root.querySelectorAll('.jn-mouse-hint') as NodeListOf<HTMLElement>)) hint.hidden = !settings.mouseAttack;
        stage.setAttribute('aria-label', `Scène de démonstration : ${keyLabel(settings.bindings.left)} / ${keyLabel(settings.bindings.right)} pour se déplacer, ${keyLabel(settings.bindings.jump)} pour sauter et planer, ${keyLabel(settings.bindings.attack)}${settings.mouseAttack ? ' ou clic gauche' : ''} pour frapper, ${keyLabel(settings.bindings.run)} pour courir. Collisions non finalisées.`);
    }

    function captureBinding(action: BindingAction | null) {
        capturingBinding = action;
        updateBindingLabels();
        const message = root.querySelector('.jn-binding-message');
        if (message) message.textContent = action ? `${BINDING_LABELS[action]} : appuyez sur la nouvelle touche. Échap annule.` : 'Choisissez une action pour modifier sa touche.';
    }

    function sceneView() {
        const experience = getExperience(model.experience);
        return {
            board: model.board === 'bilan' ? 'desktop' : model.board,
            theme: experience.theme, orientation: model.orientation, story: model.story, tier: model.tier, seed: model.seed,
            segments: model.board === 'infini' ? planSegments(model.seed, model.tier) : null
        };
    }

    function writeLink() {
        const url = new URL(globalThis.location.href);
        url.searchParams.set('maquette', model.board);
        url.searchParams.set('ile', model.experience);
        if (model.board === 'mobile') url.searchParams.set('orientation', model.orientation);
        else url.searchParams.delete('orientation');
        if (model.board === 'histoire') url.searchParams.set('chapitre', String(model.story));
        else url.searchParams.delete('chapitre');
        if (model.board === 'bilan') url.searchParams.set('etat', model.result);
        else url.searchParams.delete('etat');
        if (model.board === 'infini') url.searchParams.set('palier', String(model.tier));
        else url.searchParams.delete('palier');
        history.replaceState(history.state, '', url);
        return url.href;
    }

    function render({ focus = false } = {}) {
        if (disposed) return;
        const board = getBoard(model.board);
        const experience = getExperience(model.experience);
        const palette = PALETTES[(experience.theme as keyof typeof PALETTES)];
        root.dataset.board = board.id;
        root.dataset.experience = experience.id;
        root.dataset.frozen = String(model.frozen);
        root.style.setProperty('--jn-accent', palette.accent);
        root.style.setProperty('--jn-paper', palette.light);
        bind('board-title').textContent = board.title;
        bind('board-subtitle').textContent = `${board.number} / ${board.subtitle}`;
        bind('board-description').textContent = board.description;
        bind('board-label').textContent = board.label;
        bind('board-number').innerHTML = `${board.number}<span>/ 07</span>`;
        for (const button of (root.querySelectorAll('.jn-board-nav [data-board]') as NodeListOf<HTMLElement>)) button.setAttribute('aria-current', button.dataset.board === board.id ? 'page' : 'false');
        bind('variants').innerHTML = variantsView(model);
        const views: Record<string, (model: ViewModel) => string> = { menu: menuView, desktop: gameplayView, mobile: gameplayView, musical: musicView, infini: infiniteView, histoire: storyView, bilan: resultsView };
        bind('screen').innerHTML = views[board.id](model);
        bind('annotations').innerHTML = annotationsView(board.id, model.orientation);
        bind('interaction').innerHTML = interactionView(model);
        bind('notes').innerHTML = board.notes.map(([title, text], index) => `<article><span>0${index + 1}</span><div><h2>${title}</h2><p>${text}</p></div></article>`).join('');
        bind('palette').innerHTML = (['stone', 'leaf', 'moss', 'horizon', 'light', 'accent', 'danger'] as (keyof typeof palette)[]).map(name => `<span style="background:${palette[name]}" title="${name} · ${palette[name]}"></span>`).join('');
        bind('palette-label').textContent = palette.label;
        screen.dataset.format = board.id === 'mobile' ? model.orientation : 'desktop';
        screen.setAttribute('aria-label', `${board.label}, maquette visuelle interactive`);
        const motion = pick('[data-action="motion"]');
        motion.setAttribute('aria-pressed', String(model.frozen));
        motion.setAttribute('aria-label', model.frozen ? 'Reprendre l’animation de la prévisualisation' : 'Figer l’animation de la prévisualisation');
        motion.innerHTML = `${icon(model.frozen ? 'play' : 'pause')}<span>${model.frozen ? 'Animer' : 'Figer'}</span>`;
        rhythmNodes = [...(root.querySelectorAll('[data-step]') as NodeListOf<HTMLElement>)];
        rhythmBar = bind('bar-count');
        rhythmBeat = bind('beat-count');
        rhythmPlayhead = (root.querySelector('.jn-rhythm-playhead') as HTMLElement | null);
        currentStep = -1;
        music.setTrack(getExperience(experience.theme));
        clock.setTempo(experience.bpm);
        clearInputs();
        scene?.setView(sceneView());
        scene?.setSettings(settings);
        scene?.update(0, activeBeat(), false);
        writeLink();
        updateBindingLabels();
        syncTransport();
        if (focus) bind('board-title').focus({ preventScroll: true });
    }

    function setBoard(id: string, focus = true) {
        const next = getBoard(id).id;
        if (!['menu', 'bilan'].includes(model.board)) lastInteractiveBoard = model.board;
        model.board = next;
        if (next === 'musical' && getExperience(model.experience).kind !== 'musical') model.experience = 'jardins';
        if (next === 'infini') model.experience = 'infini';
        if (next === 'histoire') model.experience = 'histoire';
        if (next === 'bilan') model.result = 'pause';
        render({ focus });
        announce(`Maquette ${getBoard(next).number} : ${getBoard(next).label}.`, false);
    }

    function previewSelected() {
        const experience = getExperience(model.experience);
        setBoard(experience.kind === 'musical' ? 'musical' : experience.kind);
    }

    function previewInput(kind: string, focus = false) {
        if (disposed || !['desktop', 'mobile', 'musical', 'infini', 'histoire'].includes(model.board) || root.querySelector('dialog[open]')) return;
        if (model.frozen) {
            model.frozen = false;
            root.dataset.frozen = 'false';
            const motion = pick('[data-action="motion"]');
            motion.setAttribute('aria-pressed', 'false');
            motion.setAttribute('aria-label', 'Figer l’animation de la prévisualisation');
            motion.innerHTML = `${icon('pause')}<span>Figer</span>`;
            syncTransport();
        }
        scene?.action(kind);
        music.effect(kind);
        root.dataset.lastInput = kind;
        const labels: Record<string, string> = { jump: 'Saut · maintenez pour prévisualiser le plané.', attack: 'Frappe · anticipation, contact et réaction du Ronceur.', sequence: 'Course → frappe → sauts → plané → réception. Chorégraphie de démonstration.', wallJump: 'Rebond au mur · aperçu de pose ; contacts muraux à développer.', groundPound: 'Attaque plongeante · aperçu de pose et d’impact.' };
        announce(labels[kind] ?? 'Déplacement · aperçu de mouvement.');
        if (focus) stage.focus({ preventScroll: true });
    }

    function readGamepad() {
        if (document.activeElement !== stage || !navigator.getGamepads || !['desktop', 'mobile', 'musical', 'infini', 'histoire'].includes(model.board)) { input.setGamepad(null); return; }
        let pad: Gamepad | null | undefined;
        try { pad = [...navigator.getGamepads()].find(item => item?.connected && item.mapping === 'standard'); }
        catch { return; }
        if (!pad) { input.setGamepad(null); return; }
        const buttons = pad.buttons;
        const pressed: Record<string, boolean> = {
            jump: !!buttons[0]?.pressed,
            attack: !!buttons[2]?.pressed,
            pause: !!buttons[9]?.pressed
        };
        const axis = joystickVector(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 1);
        input.setGamepad({ x: buttons[14]?.pressed ? -1 : buttons[15]?.pressed ? 1 : axis.x, y: buttons[12]?.pressed ? -1 : buttons[13]?.pressed ? 1 : axis.y, run: !!buttons[7]?.pressed || !!buttons[5]?.pressed, jump: pressed.jump });
        for (const name of Object.keys(pressed)) {
            if (pressed[name] && !padPrevious[name]) {
                if (name === 'pause') { setBoard('bilan', false); return; }
                previewInput(name);
            }
            padPrevious[name] = pressed[name];
        }
    }

    function tick(time: number) {
        frame = null;
        if (disposed || document.hidden) return;
        const dt = lastFrame ? Math.min(0.05, (time - lastFrame) / 1000) : 0;
        lastFrame = time;
        const beat = activeBeat();
        const stopped = blocked();
        if (!stopped) readGamepad();
        const intent = input.sample();
        if (intent.downHeld && !downHeld && scene?.isAirborne()) previewInput('groundPound');
        downHeld = intent.downHeld;
        scene?.setInput(intent);
        scene?.update(dt, beat, !stopped);
        if (rhythmNodes.length && rhythmBar && rhythmBeat && rhythmPlayhead) {
            const step = Math.floor(beat.beats) % 8;
            if (step !== currentStep) {
                if (currentStep >= 0) rhythmNodes[currentStep]?.classList.remove('is-active');
                rhythmNodes[step]?.classList.add('is-active');
                currentStep = step;
                rhythmBar.textContent = String((beat.bar - 1) % 12 + 1).padStart(2, '0');
                rhythmBeat.textContent = `${beat.beat + 1} / 4`;
            }
            rhythmPlayhead.style.transform = `scaleX(${(beat.beats % 8) / 8})`;
        }
        frames++;
        if (time - lastStats >= 1000 || stopped) { lastStats = time; updateStats(); }
        if (!blocked() && frame === null) frame = requestAnimationFrame(tick);
    }

    async function loadScene() {
        if (disposed || rendererLoading) return;
        rendererLoading = true;
        const generation = ++rendererGeneration;
        bind('renderer-status').textContent = 'Préparation de la scène 3D…';
        pick('[data-action="retry-renderer"]').hidden = true;
        try {
            sceneModule ??= await import('./PreviewScene.ts');
            const { createPreviewScene } = sceneModule;
            if (disposed || generation !== rendererGeneration) return;
            const created = createPreviewScene(canvasHost, sceneView());
            if (disposed || generation !== rendererGeneration) { created.dispose(); return; }
            scene?.dispose();
            scene = created;
            scene.setSettings(settings);
            scene.update(0, activeBeat(), false);
            root.dataset.renderer = 'webgl';
            bind('renderer-status').textContent = 'Scène Three.js · éclairage & personnage articulé';
            const canvas = canvasHost.querySelector('canvas') as HTMLCanvasElement;
            canvas.addEventListener('webglcontextlost', event => {
                if (disposed || generation !== rendererGeneration) return;
                event.preventDefault();
                scene?.dispose();
                scene = null;
                root.dataset.renderer = 'svg';
                bind('renderer-status').textContent = 'Contexte 3D interrompu · illustration originale disponible';
                pick('[data-action="retry-renderer"]').hidden = false;
                announce('La 3D s’est interrompue. Les interfaces restent consultables ; vous pouvez réessayer.');
            }, { signal });
            updateStats();
            startFrames();
        } catch (error) {
            if (disposed || generation !== rendererGeneration) return;
            root.dataset.renderer = 'svg';
            bind('renderer-status').textContent = 'Mode illustré · WebGL ou dépendance réseau indisponible';
            pick('[data-action="retry-renderer"]').hidden = false;
            // Only the local, fixed error description is announced. Network error
            // details are not inserted into markup or displayed as instructions.
            announce(error instanceof Error ? 'La scène 3D n’a pas démarré. Les maquettes illustrées restent utilisables.' : 'Prévisualisation illustrée active.');
        } finally {
            rendererLoading = false;
        }
    }

    function openDialog(selector: string) {
        clearInputs();
        (root.querySelector(selector) as HTMLDialogElement).showModal();
        syncTransport();
    }

    async function handleAction(button: HTMLElement) {
        const action = button.dataset.action;
        if (action === 'board') { setBoard(button.dataset.board ?? ''); return; }
        if (action === 'experience') { model.experience = getExperience(button.dataset.experience ?? '').id; render(); return; }
        if (action === 'preview') { previewSelected(); return; }
        if (action === 'track') { model.experience = getExperience(button.dataset.experience ?? '').id; render(); return; }
        if (action === 'orientation') { model.orientation = button.dataset.orientation === 'landscape' ? 'landscape' : 'portrait'; render(); return; }
        if (action === 'tier') { model.tier = Math.min(2, Math.max(0, Number(button.dataset.tier) || 0)); render(); return; }
        if (action === 'seed') { model.seed = (model.seed + 7919) >>> 0; render(); return; }
        if (action === 'story') { model.story = Math.min(2, Math.max(0, Number(button.dataset.story) || 0)); render(); return; }
        if (action === 'next-story' || action === 'previous-story') { model.story = (model.story + (action === 'next-story' ? 1 : 2)) % 3; render(); return; }
        if (action === 'result') { model.result = button.dataset.result === 'fin' ? 'fin' : 'pause'; render(); return; }
        if (action === 'settings') { openDialog('.jn-settings'); return; }
        if (action === 'references') { openDialog('.jn-references'); return; }
        if (action === 'reset-settings') { captureBinding(null); updateSettings({ ...DEFAULT_SETTINGS, reducedMotion: motionQuery.matches }); return; }
        if (action === 'rebind') { captureBinding(capturingBinding === button.dataset.binding ? null : (button.dataset.binding as BindingAction)); return; }
        if (action === 'bindings-preset') { captureBinding(null); updateSettings({ ...settings, bindings: CONTROL_PRESETS[(button.dataset.preset as keyof typeof CONTROL_PRESETS)] ?? DEFAULT_BINDINGS }); return; }
        if (action === 'guides') { updateSettings({ ...settings, guides: !settings.guides }); return; }
        if (action === 'immersion') {
            clearInputs();
            model.immersion = !model.immersion;
            root.dataset.immersion = String(model.immersion);
            pick('.jn-immersion-exit').hidden = !model.immersion;
            pick('.jn-toolbar [data-action="immersion"]').setAttribute('aria-pressed', String(model.immersion));
            if (model.immersion && model.board === 'mobile') {
                model.orientation = innerWidth > innerHeight ? 'landscape' : 'portrait';
                render();
            }
            syncTransport();
            if (model.immersion) stage.focus({ preventScroll: true });
            else bind('board-title').focus({ preventScroll: true });
            return;
        }
        if (action === 'motion') { model.frozen = !model.frozen; clearInputs(); render(); return; }
        if (action === 'sound') {
            soundGeneration++;
            model.sound = !model.sound;
            if (!model.sound) {
                const audibleSeconds = music.position().seconds;
                music.stop();
                // Continue visual time at the last audible beat, rather than
                // snapping the scene back to the original visual clock.
                clock.reset(getExperience(model.experience).bpm);
                clock.seek(audibleSeconds);
            }
            syncTransport();
            return;
        }
        if (action === 'jump' || action === 'attack' || action === 'sequence') { previewInput(action, true); return; }
        if (action === 'wall-jump') { previewInput('wallJump', true); return; }
        if (action === 'pause') { setBoard('bilan'); return; }
        if (action === 'resume' || action === 'replay') {
            if (action === 'replay') { clock.reset(); music.stop(); }
            model.frozen = false;
            setBoard(lastInteractiveBoard);
            return;
        }
        if (action === 'menu') { setBoard('menu'); return; }
        if (action === 'next-experience') {
            const index = EXPERIENCES.findIndex(experience => experience.id === model.experience);
            model.experience = EXPERIENCES[(index + 1) % EXPERIENCES.length].id;
            previewSelected();
            return;
        }
        if (action === 'retry-renderer') {
            // A failed ES-module fetch is cached as a rejection by the browser.
            // Reload only this independent page to truly retry its whole graph.
            // A lost WebGL context, with a loaded module, can recover in place.
            if (!sceneModule) globalThis.location.reload();
            else await loadScene();
            return;
        }
        if (action === 'share') {
            const url = writeLink();
            try {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable.');
                await navigator.clipboard.writeText(url);
                announce('Lien de la maquette copié.');
            } catch {
                const input = root.querySelector('.jn-share-fallback') as HTMLInputElement;
                input.hidden = false;
                input.value = url;
                input.focus();
                input.select();
                announce('Copiez le lien dans le champ affiché sous les intentions.');
            }
        }
    }

    root.addEventListener('click', event => {
        const button = closestTo(event, 'button[data-action], button[data-input]');
        if (!button || !root.contains(button)) return;
        if (button.dataset.input) {
            // Pointer gestures already fired on pointerdown. This branch is for
            // keyboard / assistive activation, so a click never doubles a jump.
            if (event.detail === 0) previewInput(button.dataset.input);
            return;
        }
        handleAction(button).catch(() => announce('Cette action n’a pas abouti. Réessayez sans quitter les maquettes.'));
    }, { signal });
    root.addEventListener('input', event => {
        const input = closestTo(event, '[data-setting]') as HTMLInputElement | null;
        if (!input || !root.contains(input)) return;
        updateSettings({ ...settings, [(input.dataset.setting as string)]: input.type === 'checkbox' ? input.checked : Number(input.value) });
    }, { signal });
    root.addEventListener('pointerdown', event => {
        const joystick = closestTo(event, '[data-joystick]');
        if (joystick && root.contains(joystick)) {
            if (joystickPointer !== null) return;
            event.preventDefault();
            joystickPointer = event.pointerId;
            joystickElement = joystick;
            joystickBounds = joystick.getBoundingClientRect();
            joystick.setPointerCapture?.(event.pointerId);
            joystick.classList.add('is-pressed');
            updateJoystick(event);
            return;
        }
        const button = closestTo(event, 'button[data-input]');
        if (!button || !root.contains(button)) return;
        event.preventDefault();
        button.setPointerCapture?.(event.pointerId);
        pointers.set(event.pointerId, button);
        input.setButton(button.dataset.input ?? '', true);
        button.classList.add('is-pressed');
        previewInput(button.dataset.input ?? '');
    }, { signal });
    function updateJoystick(event: PointerEvent) {
        if (event.pointerId !== joystickPointer || !joystickBounds || !joystickElement) return;
        const radius = Math.min(joystickBounds.width, joystickBounds.height) * 0.31;
        const vector = joystickVector(event.clientX - joystickBounds.left - joystickBounds.width / 2, event.clientY - joystickBounds.top - joystickBounds.height / 2, radius);
        input.setStick(vector.x, vector.y);
        knobOf(joystickElement).style.transform = `translate(${vector.visualX * radius}px, ${vector.visualY * radius}px)`;
        root.dataset.stick = `${vector.x.toFixed(2)},${vector.y.toFixed(2)}`;
        root.dataset.lastInput = Math.hypot(vector.x, vector.y) > 0.88 ? 'run' : 'move';
    }
    root.addEventListener('pointermove', updateJoystick, { signal });
    const releasePointer = (event: PointerEvent) => {
        if (event.pointerId === joystickPointer) {
            const element = joystickElement;
            joystickPointer = null;
            joystickBounds = null;
            joystickElement = null;
            input.setStick(0, 0);
            root.dataset.stick = '0,0';
            element?.classList.remove('is-pressed');
            if (element) {
                knobOf(element).style.transform = 'translate(0, 0)';
                if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
            }
            return;
        }
        const button = pointers.get(event.pointerId);
        if (!button) return;
        pointers.delete(event.pointerId);
        input.setButton(button.dataset.input ?? '', false);
        button.classList.remove('is-pressed');
        if (button.hasPointerCapture?.(event.pointerId)) button.releasePointerCapture(event.pointerId);
    };
    root.addEventListener('pointerup', releasePointer, { signal });
    root.addEventListener('pointercancel', releasePointer, { signal });
    root.addEventListener('lostpointercapture', releasePointer, { signal });
    const gameKeyDown = (event: KeyboardEvent) => {
        if (event.code === 'Escape') {
            event.preventDefault();
            if (model.board === 'bilan') setBoard(lastInteractiveBoard);
            else if (model.board !== 'menu' && model.board !== 'histoire') setBoard('bilan');
            return;
        }
        const kind = keyAction(event, settings.bindings);
        if (!kind || !['desktop', 'mobile', 'musical', 'infini', 'histoire'].includes(model.board) || root.querySelector('dialog[open]')) return;
        event.preventDefault();
        if (event.repeat) return;
        const pressed = input.pressKey(event);
        if (pressed === 'jump' || pressed === 'up' || pressed === 'attack') previewInput(pressed === 'up' ? 'jump' : pressed);
        else if (pressed === 'down' && scene?.isAirborne()) previewInput('groundPound');
        else if (pressed) root.dataset.lastInput = pressed === 'left' || pressed === 'right' ? 'move' : pressed;
    };
    stage.addEventListener('keydown', gameKeyDown, { signal });
    stage.addEventListener('keyup', event => input.releaseKey(event), { signal });
    stage.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'mouse') return;
        stage.focus({ preventScroll: true });
        if (event.button === 0 && settings.mouseAttack) previewInput('attack');
    }, { signal });
    root.addEventListener('keydown', event => { if (closestTo(event, '[data-joystick]')) gameKeyDown(event); }, { signal });
    root.addEventListener('keyup', event => { if (closestTo(event, '[data-joystick]')) input.releaseKey(event); }, { signal });
    root.addEventListener('keydown', event => {
        if (!capturingBinding || !root.querySelector('.jn-settings[open]')) return;
        if (event.key === 'Tab') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') { captureBinding(null); return; }
        const token = keyToken(event);
        const message = pick('.jn-binding-message');
        if (!isBindingKey(token)) { message.textContent = 'Cette touche est réservée au navigateur. Choisissez une lettre, une flèche ou un modificateur.'; return; }
        const conflict = bindingConflict(settings.bindings, capturingBinding, token);
        if (conflict) { message.textContent = `${keyLabel(token)} est déjà attribuée à « ${BINDING_LABELS[conflict]} ». Choisissez une autre touche ou appuyez sur Échap.`; return; }
        const action = capturingBinding;
        capturingBinding = null;
        updateSettings({ ...settings, bindings: { ...settings.bindings, [action]: token } });
        message.textContent = `${BINDING_LABELS[action]} : ${keyLabel(token)}. Configuration enregistrée pour Échos.`;
    }, { signal, capture: true });
    stage.addEventListener('blur', clearInputs, { signal });
    root.addEventListener('keydown', event => {
        if (event.code === 'Escape' && model.board === 'bilan' && !root.querySelector('dialog[open]') && event.target !== stage) {
            event.preventDefault();
            setBoard(lastInteractiveBoard);
        }
    }, { signal });
    for (const dialog of (root.querySelectorAll('dialog') as NodeListOf<HTMLDialogElement>)) {
        dialog.addEventListener('close', () => { captureBinding(null); syncTransport(); }, { signal });
        dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); }, { signal });
    }
    globalThis.addEventListener('blur', clearInputs, { signal });
    globalThis.addEventListener('resize', () => {
        if (!model.immersion || model.board !== 'mobile') return;
        const orientation = innerWidth > innerHeight ? 'landscape' : 'portrait';
        if (orientation === model.orientation) return;
        model.orientation = orientation;
        render();
    }, { signal });
    document.addEventListener('visibilitychange', () => {
        clearInputs();
        if (document.hidden && frame !== null) { cancelAnimationFrame(frame); frame = null; }
        syncTransport();
    }, { signal });

    updateSettings(settings, false);
    render();
    void loadScene();
    return {
        snapshot: () => ({ board: model.board, experience: model.experience, orientation: model.orientation, disposed, renderer: root.dataset.renderer ?? 'loading', frames, audio: music.snapshot(), scene: scene?.snapshot() ?? null }),
        async dispose() {
            if (disposed) return;
            disposed = true;
            rendererGeneration++;
            abort.abort();
            if (frame !== null) cancelAnimationFrame(frame);
            frame = null;
            if (noticeTimer !== null) clearTimeout(noticeTimer);
            clearInputs();
            for (const dialog of (root.querySelectorAll('dialog[open]') as NodeListOf<HTMLDialogElement>)) dialog.close();
            scene?.dispose();
            scene = null;
            await music.dispose();
            mount.replaceChildren();
        }
    };
}
