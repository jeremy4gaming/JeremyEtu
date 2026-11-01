import {
    clampUnit,
    reportIgnoredError,
    computeBounds,
    getBigCoinIndex,
    getShopItem,
    isBigCoin,
    isEditableTarget,
    normalizePlayerName,
    parsePayload,
} from '../immersive/util.ts';
import { createImmersiveConnection, isConnected } from '../immersive/realtime.ts';
import { audioProfileFor, visualProfileFor, themeKeyFor } from '../immersive/themes.ts';
import { applyCollisions, applyTriggers, checkCompletion as checkLevelCompletion } from '../immersive/gameplay.ts';
import { isOutOfBounds, progressPercent } from '../immersive/progress.ts';
import { cameraTarget, nextPlayerRotation, smoothCameraAxis } from '../immersive/motion.ts';
import { parseEconomy, parseGameSettings, serializeGameSettings } from '../immersive/storage.ts';
import { authHeaders, buildScorePayload } from '../immersive/api.ts';
import { localProfile, readStoredSession } from '../immersive/session.ts';
import { acceptsInput, isAlive, isFinished, isRaceRunning, hasStarted } from '../immersive/race-phase.ts';
import { crashRace, resetRace, resumeRace, startRace, togglePauseRace } from '../immersive/race-transitions.ts';
import {
    authFailureMessage,
    authSuccessMessage,
    colorPurchaseStatus,
    persistAccount,
    persistLocalProfile,
    requestAuth,
} from '../immersive/account.ts';
import {
    applyRendererQuality,
    createGroundGuide,
    createPlayerRig,
    createScene,
    createStarField,
    disposeStars,
    paintPlayerRig,
    resizeScene,
    viewportProfile,
} from '../immersive/scene.ts';
import { animateDecorations } from '../immersive/decor.ts';
import { createParticles } from '../immersive/effects.ts';
import { collectedCoinSet, countTotalBigCoins, economyBalance, economyView } from '../immersive/economy.ts';
import {
    clearRemotes,
    levelPresenceCounts,
    removeRemote,
    sortedOnlinePlayers,
    updateRemotes,
    upsertRemote,
} from '../immersive/presence.ts';
import { buildLevelLayout, levelPlayLength } from '../immersive/level-builder.ts';
import {
    applyAudioMix,
    bindAudioMix,
    closeAudio,
    playSfx,
    prepareAudio,
    scheduleMusicBeat,
} from '../immersive/sound.ts';
import { createResources } from '../immersive/resources.ts';
import {
    API_BASE,
    BIG_COIN_COUNT_PER_LEVEL,
    DEFAULT_CUBE_COLOR,
    HUB_URL,
    SETTINGS_STORAGE_KEY,
    WORLD,
} from '../immersive/config.ts';
import { disposeMesh, buildMeshForObject } from '../immersive/meshes.ts';
import { createImmersiveState } from '../immersive/state.ts';
import type { ObjectData } from '../immersive/gameplay.ts';
import type { LevelObjectData, VisualProfile } from '../immersive/level-builder.ts';
import type { PresenceData } from '../immersive/meshes.ts';
import type { DotNetRef, LoadedLevel, Quality } from '../immersive/state.ts';
import type { ColorRepresentation, Object3D, Scene, Vector3 } from 'three';

const state = createImmersiveState();

bindAudioMix(state.audio);

const gameplayEffects = {
    killPlayer,
    triggerHeldJumpIfReady,
    collectBigCoin,
    applyPortal,
    playSound,
    sendState,
    spawnPulse,
    broadcastLocalPresence,
    stopMusic,
    spawnFinishCelebration,
    submitScore,
    setMessage: (text: string) => {
        state.hud.message = text;
    },
};

export async function initializeImmersiveGame(dotNetRef: DotNetRef) {
    await disposeImmersiveGame();
    const lifecycleVersion = state.bridge.lifecycleVersion;
    state.bridge.dotNet = dotNetRef;
    const container = document.getElementById('threejs-container');
    state.view.container = container;
    if (!container) {
        return getSettingsSnapshot();
    }

    restoreGameSettings();
    initializeScene(container);
    // WebGPURenderer must be initialised (device request) before its first render.
    await state.view.renderer?.init();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    registerEvents(container);
    await restoreSession();
    await refreshGameData();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    await initializeRealtime();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    animate();
    return getSettingsSnapshot();
}

function initializeScene(container: HTMLElement) {
    const { scene, timer, camera, renderer } = createScene(container, state.settings.quality);
    Object.assign(state.view, { scene, timer, camera, renderer });
    state.view.particles = createParticles(scene, state.settings);
    state.view.stars = createStarField(scene, state.settings.quality);
    state.view.groundLine = createGroundGuide(scene);
    createPlayer(scene);
}

function createPlayer(scene: Scene) {
    state.presence.color = state.presence.color || pickPlayerColor();
    const { x, y } = state.race.physics;
    state.view.player = createPlayerRig(scene, state.presence.color, x, y);
}

async function initializeRealtime() {
    state.presence.color = pickPlayerColor();
    const connection = createImmersiveConnection(HUB_URL, {
        onPlayers: (players) => {
            clearRemotePlayers();
            if (Array.isArray(players)) {
                for (const player of players) {
                    upsertRemotePlayer(player);
                }
            }
        },
        onPlayerJoined: (player) => upsertRemotePlayer(player),
        onPlayerUpdated: (player) => upsertRemotePlayer(player),
        onPlayerLeft: (connectionId) => removeRemotePlayer(connectionId),
        onLevelPresence: (presence) => updateLevelPresence(presence),
        onReconnected: () => {
            void joinRealtimeLevel(true).catch((error) => reportIgnoredError('realtime.reconnect', error));
        },
        onClose: () => clearRemotePlayers(),
    });
    state.presence.connection = connection;

    try {
        await connection.start();
        if (state.presence.connection !== connection) {
            await connection.stop();
            return;
        }
        await connection.invoke('RequestLevelPresence');
        await joinRealtimeLevel(true);
    } catch (error) {
        reportIgnoredError('realtime.restore', error);
        state.hud.message = 'Multijoueur indisponible';
        await sendState();
    }
}

async function joinRealtimeLevel(forceBroadcast: boolean = false) {
    const connection = state.presence.connection;
    if (!connection || !isConnected(connection) || !state.level.id) {
        return;
    }

    try {
        await connection.invoke('JoinLevel', state.level.id, getPlayerName(), state.presence.color);
        broadcastLocalPresence(forceBroadcast);
    } catch (error) {
        reportIgnoredError('realtime.join', error);
        state.hud.message = 'Connexion multijoueur perdue';
        await sendState();
    }
}

function presenceFields() {
    const race = state.race;
    return {
        playerName: getPlayerName(),
        levelId: state.level.id || '',
        x: race.physics.x,
        y: race.physics.y,
        rotation: race.rotationZ,
        isAlive: isAlive(race),
        isPaused: !isRaceRunning(race),
        isLevelComplete: isFinished(race),
        mode: race.mode,
        progress: race.progress,
        attempts: race.attempts,
        color: state.presence.color,
    };
}

function broadcastLocalPresence(force: boolean = false) {
    const connection = state.presence.connection;
    if (!connection || !isConnected(connection) || !state.level.id) {
        return;
    }

    const now = performance.now();
    if (!force && now - state.presence.lastBroadcastAt < state.presence.broadcastIntervalMs) {
        return;
    }

    state.presence.lastBroadcastAt = now;
    connection
        .send('UpdatePlayer', {
            connectionId: '',
            ...presenceFields(),
            updatedAtUtc: new Date().toISOString(),
        })
        .catch(() => {
            state.hud.message = 'Synchronisation multijoueur interrompue';
            void sendState().catch((error) => reportIgnoredError('state.send', error));
        });
}

function stopRealtime() {
    clearRemotePlayers();
    const connection = state.presence.connection;
    state.presence.connection = null;
    if (!connection) {
        return;
    }

    connection.stop().catch(() => {});
}

function upsertRemotePlayer(player: unknown) {
    upsertRemote(
        state.presence.remotePlayers,
        state.view.scene,
        player as PresenceData | null | undefined,
        state.presence.connection?.connectionId
    );
}

function updateRemotePlayers(delta: number) {
    updateRemotes(state.presence.remotePlayers, delta);
}

function removeRemotePlayer(connectionId: unknown) {
    removeRemote(state.presence.remotePlayers, state.view.scene, connectionId as string);
}

function clearRemotePlayers() {
    clearRemotes(state.presence.remotePlayers, state.view.scene);
}

function updateLevelPresence(presence: unknown) {
    state.level.presence = levelPresenceCounts(presence);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}

function getPlayerName() {
    return state.session.profile?.displayName || 'Invite';
}

function getAudioProfile() {
    return audioProfileFor(getThemeKey());
}

function getVisualProfile() {
    return visualProfileFor(getThemeKey());
}

function getThemeKey() {
    return themeKeyFor(state.level.current?.metadata?.theme);
}

function playSound(kind: string) {
    playSfx(kind, getAudioProfile());
}

function stopMusic() {
    if (state.audio.musicTimer) {
        state.runtime.clearTimer(state.audio.musicTimer);
        state.audio.musicTimer = 0;
    }
}

function startMusicForLevel(force: boolean = false) {
    const context = prepareAudio('music');
    if (!context || !state.level.id) {
        return;
    }

    const profile = getAudioProfile();
    const beatMs = Math.round(60000 / profile.tempo);
    if (!force && state.audio.musicTimer && state.audio.currentLevelId === state.level.id) {
        return;
    }

    stopMusic();
    state.audio.currentLevelId = state.level.id;
    state.audio.beat = 0;
    state.audio.nextBeatTime = context.currentTime + 0.06;
    scheduleMusicBeat(profile);
    state.audio.musicTimer = state.runtime.interval(
        () => {
            if (isRaceRunning(state.race)) {
                while (state.audio.nextBeatTime < context.currentTime + 0.18) {
                    scheduleMusicBeat(getAudioProfile());
                }
            }
        },
        Math.min(50, Math.max(25, beatMs / 8))
    );
}

function pickPlayerColor() {
    const stored = sessionStorage.getItem('immersive-player-color');
    if (stored) {
        return stored;
    }

    const colors = ['#22d3ee', '#f472b6', '#a3e635', '#facc15', '#fb7185', '#c084fc'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    sessionStorage.setItem('immersive-player-color', color);
    return color;
}

function applyPlayerColor(color: string | null | undefined) {
    const safeColor = color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#22d3ee';
    state.presence.color = safeColor;
    sessionStorage.setItem('immersive-player-color', safeColor);
    paintPlayerRig(state.view.player, safeColor);
}

function getOnlinePlayers() {
    return sortedOnlinePlayers(
        {
            connectionId: state.presence.connection?.connectionId || 'local',
            ...presenceFields(),
            isLocal: true,
        },
        state.presence.remotePlayers
    );
}

function registerEvents(container: HTMLElement) {
    const { runtime } = state;
    runtime.listen(window, 'resize', () => handleResize());
    runtime.listen(
        container,
        'pointerdown',
        (rawEvent) => {
            const event = rawEvent as PointerEvent;
            if (event.pointerType === 'mouse' && event.button !== 0) {
                return;
            }

            event.preventDefault();
            state.race.input.pointerPressed = true;
            state.race.input.activePointerId = event.pointerId;
            performPrimaryAction();
        },
        { passive: false }
    );
    runtime.listen(window, 'pointerup', releasePointer);
    runtime.listen(window, 'pointercancel', releasePointer);
    runtime.listen(window, 'keydown', onKeyDown);
    runtime.listen(window, 'keyup', onKeyUp);
    runtime.listen(document, 'fullscreenchange', () => {
        void state.bridge.dotNet
            ?.invokeMethodAsync('OnFullscreenChanged', Boolean(document.fullscreenElement))
            .catch((error) => reportIgnoredError('fullscreen.notify', error));
    });
}

function releasePointer(rawEvent: Event) {
    const event = rawEvent as PointerEvent;
    const input = state.race.input;
    if (input.activePointerId !== null && event.pointerId !== input.activePointerId) {
        return;
    }

    input.pointerPressed = false;
    input.activePointerId = null;
    input.jumpConsumed = false;
}

function onKeyDown(rawEvent: Event) {
    const event = rawEvent as KeyboardEvent;
    if (isEditableTarget(event.target)) {
        return;
    }

    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
        state.race.input.keyboardPressed = true;
        if (!event.repeat) {
            performPrimaryAction();
        }
        event.preventDefault();
        return;
    }

    if (event.code === 'KeyP') {
        togglePause();
    }

    if (event.code === 'KeyR') {
        restartLevel();
    }
}

function onKeyUp(rawEvent: Event) {
    const event = rawEvent as KeyboardEvent;
    if (isEditableTarget(event.target)) {
        return;
    }

    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
        state.race.input.keyboardPressed = false;
        state.race.input.jumpConsumed = false;
        event.preventDefault();
    }
}

async function restoreSession() {
    try {
        const session = readStoredSession(sessionStorage);
        state.session.token = session.token;
        state.session.profile = session.profile;
    } catch (error) {
        reportIgnoredError('session.restore', error);
        state.session.token = null;
        state.session.profile = null;
    }
    restoreEconomy();
}

function restoreEconomy() {
    try {
        const economy = parseEconomy(localStorage.getItem('immersive-economy'));
        state.economy.bigCoinsByLevel = economy.bigCoinsByLevel;
        state.economy.ownedColors = economy.ownedColors;
        applyPlayerColor(economy.selectedColor);
    } catch (error) {
        reportIgnoredError('economy.restore', error);
        state.economy.bigCoinsByLevel = {};
        state.economy.ownedColors = new Set([DEFAULT_CUBE_COLOR]);
        applyPlayerColor(DEFAULT_CUBE_COLOR);
    }
    updateTotalBigCoins();
}

function restoreGameSettings() {
    try {
        const settings = parseGameSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
        state.audio.enabled = settings.enabled;
        state.audio.musicVolume = settings.musicVolume;
        state.audio.sfxVolume = settings.sfxVolume;
        state.settings.quality = settings.quality;
        state.settings.reducedEffects = settings.reducedEffects;
    } catch (error) {
        reportIgnoredError('settings.restore', error);
        state.audio.enabled = true;
        state.audio.musicVolume = 0.62;
        state.audio.sfxVolume = 0.82;
        state.settings.quality = 'balanced';
        state.settings.reducedEffects = false;
    }
}

function saveGameSettings() {
    try {
        localStorage.setItem(
            SETTINGS_STORAGE_KEY,
            serializeGameSettings({
                enabled: state.audio.enabled,
                musicVolume: state.audio.musicVolume,
                sfxVolume: state.audio.sfxVolume,
                quality: state.settings.quality,
                reducedEffects: state.settings.reducedEffects,
            })
        );
    } catch (error) {
        reportIgnoredError('settings.save', error);
    }
}

function getSettingsSnapshot() {
    return {
        soundEnabled: state.audio.enabled,
        musicVolume: Math.round(state.audio.musicVolume * 100),
        sfxVolume: Math.round(state.audio.sfxVolume * 100),
        quality: state.settings.quality,
        reducedEffects: state.settings.reducedEffects,
        isFullscreen: Boolean(document.fullscreenElement),
    };
}

export function getGameSettings() {
    return getSettingsSnapshot();
}

function saveEconomy() {
    updateTotalBigCoins();
    localStorage.setItem(
        'immersive-economy',
        JSON.stringify({
            bigCoinsByLevel: state.economy.bigCoinsByLevel,
            ownedColors: [...state.economy.ownedColors],
            selectedColor: state.presence.color,
        })
    );
}

function updateTotalBigCoins() {
    state.economy.totalBigCoins = countTotalBigCoins(state.economy.bigCoinsByLevel);
}

function getCollectedBigCoinSet(levelId: string | null | undefined) {
    return collectedCoinSet(state.economy.bigCoinsByLevel, levelId);
}

function getEconomyBalance() {
    return economyBalance(state.economy);
}

function getEconomyState() {
    return economyView(state.economy, state.level.id, state.presence.color);
}

export async function refreshGameData() {
    await loadLevelIndex();
    if (!state.level.id && state.level.catalog.length > 0) {
        state.level.id = state.level.catalog[0].id;
    }
    if (state.level.id) {
        await loadLevel(state.level.id, false);
    }
    await sendState();
}

async function loadLevelIndex() {
    const response = await fetch(`${API_BASE}/levels`, { headers: createAuthHeaders() });
    if (!response.ok) {
        state.hud.message = 'Impossible de charger les niveaux.';
        return;
    }

    const levels = await response.json();
    state.level.catalog = Array.isArray(levels) ? levels : [];
}

export async function loadLevel(levelId: string | null | undefined, resetAttempts: boolean = true) {
    if (!levelId) {
        return;
    }

    const response = await fetch(`${API_BASE}/levels/${levelId}`, { headers: createAuthHeaders() });
    if (!response.ok) {
        state.hud.message = 'Niveau introuvable.';
        await sendState();
        return;
    }

    const loaded: LoadedLevel = await response.json();
    state.level.current = loaded;
    state.level.id = loaded.metadata.id ?? null;
    if (resetAttempts) {
        state.race.attempts = 0;
    }
    rebuildLevel();
    await loadLeaderboard();
    resetRun(false, false);
    await joinRealtimeLevel(true);
    state.hud.message = `${loaded.metadata.name} charge.`;
    await sendState();
}

async function loadLeaderboard() {
    if (!state.level.id) {
        state.level.leaderboard = [];
        return;
    }

    const response = await fetch(`${API_BASE}/scores/level/${state.level.id}`, { headers: createAuthHeaders() });
    state.level.leaderboard = response.ok ? await response.json() : [];
}

function rebuildLevel() {
    const { level, view } = state;
    const scene = view.scene;
    if (!scene) {
        return;
    }

    for (const mesh of level.meshes) {
        scene.remove(mesh);
        disposeMesh(mesh);
    }

    level.meshes = [];
    level.objects = [];
    level.finishGate = null;

    if (!level.current?.objects) {
        return;
    }

    const visual = getVisualProfile();
    const layout = buildLevelLayout(level.current, {
        levelId: level.id ?? '',
        visual,
        accent: getAudioProfile().accent,
        quality: state.settings.quality,
        collected: getCollectedBigCoinSet(level.id),
    });

    for (const entry of layout.objects) {
        addLevelObject(entry.object, entry.hidden, visual);
    }
    scene.fog = layout.fog;
    addLevelMesh(layout.scenery);
    addLevelMesh(layout.finishGate);
    level.finishGate = layout.finishGate;
}

function addLevelObject(object: LevelObjectData, hidden: boolean, visual: VisualProfile) {
    const mesh = buildMeshForObject(object, visual);
    if (!mesh) {
        return;
    }

    mesh.visible = !hidden;
    state.view.scene?.add(mesh);
    state.level.meshes.push(mesh);
    state.level.objects.push({ data: object, mesh, bounds: computeBounds(object) });
}

function addLevelMesh(group: Object3D) {
    state.view.scene?.add(group);
    state.level.meshes.push(group);
}

function getLevelPlayLength() {
    return state.level.current ? levelPlayLength(state.level.current) : 0;
}

function resetRun(resetAttempts = true, startImmediately = false) {
    const { race, level, view } = state;
    if (resetAttempts) {
        race.attempts += 1;
    }

    resetRace(race, startImmediately);
    race.progress = 0;
    const physics = race.physics;
    physics.x = WORLD.startX;
    physics.y = WORLD.groundTop + physics.height / 2;
    physics.width = WORLD.playerSize;
    physics.height = WORLD.playerSize;
    physics.velocityY = 0;
    physics.grounded = true;
    physics.gravityDirection = 1;
    physics.speed = WORLD.runSpeed;
    physics.usedRings = new Set();
    physics.usedPads = new Set();
    physics.collectedCoins = new Set();
    physics.portalTouches = new Map();
    race.input.jumpConsumed = false;
    race.rotationZ = 0;
    state.hud.message = startImmediately ? "C'est parti" : 'Touchez pour sauter';
    race.sync.lastProgress = -1;
    race.sync.lastSyncAt = 0;
    state.presence.lastBroadcastAt = 0;
    if (view.player) {
        view.player.group.rotation.set(0, 0, 0);
        view.player.group.scale.set(1, 1, 1);
    }

    for (const object of level.objects) {
        if (object.data.type === 'Coin') {
            object.mesh.visible =
                !isBigCoin(object.data) || !getCollectedBigCoinSet(level.id).has(getBigCoinIndex(object.data));
        }
    }

    syncPlayerTransform();
    if (startImmediately) {
        startMusicForLevel(true);
        playSound('start');
    } else {
        stopMusic();
    }
    broadcastLocalPresence(true);
}

function animate(timestamp?: number) {
    const { view, race } = state;
    if (!view.renderer || !view.scene || !view.camera) {
        return;
    }

    state.runtime.frame(animate);
    view.timer?.update(timestamp);
    const delta = Math.min(view.timer?.getDelta() ?? 0.016, 0.032);

    if (isRaceRunning(race) && race.mode === 'play' && state.level.current) {
        updateGameplay(delta);
    }

    updateDecorations(delta);
    updateRemotePlayers(delta);
    updateCamera(delta);
    view.renderer.render(view.scene, view.camera);
}

function updateGameplay(delta: number) {
    const { race, level } = state;
    const physics = race.physics;
    if (!isAlive(race)) {
        return;
    }

    const previousX = physics.x;
    const previousBottom = physics.y - physics.height / 2;
    const previousTop = physics.y + physics.height / 2;

    physics.velocityY += WORLD.gravity * physics.gravityDirection * delta;
    physics.x += physics.speed * delta;
    physics.y += physics.velocityY * delta;
    physics.grounded = false;

    applyCollisions(race, level.objects, gameplayEffects, previousBottom, previousTop);
    applyTriggers(race, level.objects, gameplayEffects, previousX);
    checkOutOfBounds();
    syncPlayerTransform(delta);
    updateProgress();
    broadcastLocalPresence();
    maybeSyncHud();
    checkCompletion();
}

function triggerHeldJumpIfReady() {
    const input = state.race.input;
    if ((input.keyboardPressed || input.pointerPressed) && hasStarted(state.race) && isAlive(state.race)) {
        performJump();
    }
}

function collectBigCoin(object: ObjectData) {
    if (!state.level.id) {
        return;
    }

    const index = getBigCoinIndex(object);
    const collected = getCollectedBigCoinSet(state.level.id);
    if (collected.has(index)) {
        return;
    }

    collected.add(index);
    state.economy.bigCoinsByLevel[state.level.id] = [...collected].sort();
    state.hud.message = `Grosse piece ${collected.size}/${BIG_COIN_COUNT_PER_LEVEL} récupérée`;
    saveEconomy();
}

function applyPortal(object: ObjectData, position: Vector3) {
    const payload = parsePayload(object.payload);
    const portalType = payload.portalType || 'GravityFlip';
    const physics = state.race.physics;

    if (portalType === 'GravityFlip') {
        physics.gravityDirection *= -1;
        physics.velocityY = 0;
        playSound('portal');
        spawnPulse(position, object.color || '#38bdf8');
        state.hud.message = 'Gravité inversée';
        return;
    }

    if (portalType === 'Speed') {
        physics.speed = Number(payload.speed) || WORLD.runSpeed * 1.35;
        playSound('portal');
        spawnPulse(position, object.color || '#a78bfa');
        state.hud.message = 'Accélération';
        return;
    }

    if (portalType === 'Size') {
        const size = Number(payload.size) || 0.8;
        physics.width = size;
        physics.height = size;
        state.view.player?.group.scale.setScalar(size / WORLD.playerSize);
        playSound('portal');
        spawnPulse(position, object.color || '#f472b6');
        state.hud.message = 'Taille modifiée';
    }
}

function checkOutOfBounds() {
    if (isOutOfBounds(state.race.physics.y)) {
        killPlayer('Chute hors limite');
    }
}

function updateProgress() {
    state.race.progress = progressPercent(state.race.physics.x, getLevelPlayLength());
}

function maybeSyncHud() {
    const { race } = state;
    const now = performance.now();
    if (race.progress !== race.sync.lastProgress || now - race.sync.lastSyncAt > 600) {
        race.sync.lastProgress = race.progress;
        race.sync.lastSyncAt = now;
        void sendState().catch((error) => reportIgnoredError('state.send', error));
    }
}

function checkCompletion() {
    checkLevelCompletion(state.race, gameplayEffects, getLevelPlayLength());
}

async function submitScore() {
    const payload = buildScorePayload({
        profile: state.session.profile,
        level: state.level.current,
        attempts: state.race.attempts,
        progress: state.race.progress,
    });

    const response = await fetch(`${API_BASE}/scores`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...createAuthHeaders(),
        },
        body: JSON.stringify(payload),
    });

    if (response.ok) {
        await loadLeaderboard();
    }
}

function killPlayer(message: string) {
    crashRace(state.race);
    state.hud.message = message;
    playSound('death');
    stopMusic();
    if (state.view.player) {
        spawnBurst(state.view.player.group.position.clone(), '#fb7185');
    }
    broadcastLocalPresence(true);
    state.runtime.timeout(() => {
        void sendState().catch((error) => reportIgnoredError('state.send', error));
    }, 520);
}

function updateDecorations(delta: number) {
    const { view, level } = state;
    animateDecorations(
        { finishGate: level.finishGate, stars: view.stars, objects: level.objects, meshes: level.meshes },
        delta
    );
    view.particles?.update(delta);
}

function updateCamera(delta: number) {
    const viewport = viewportProfile();
    const { camera } = state.view;
    if (!camera) {
        return;
    }

    const target = cameraTarget(state.race.physics, viewport);
    camera.position.x = smoothCameraAxis(camera.position.x, target.x, delta);
    camera.position.y = smoothCameraAxis(camera.position.y, target.y, delta);
    camera.lookAt(camera.position.x + viewport.lookAhead, state.race.physics.y, 0);
}

function syncPlayerTransform(delta: number = 0.016) {
    const player = state.view.player?.group;
    if (!player) {
        return;
    }

    const { race } = state;
    const physics = race.physics;
    race.rotationZ = nextPlayerRotation(
        race.rotationZ,
        {
            runStarted: hasStarted(race),
            alive: isAlive(race),
            grounded: physics.grounded,
        },
        delta
    );

    player.position.set(physics.x, physics.y, 0);
    player.rotation.x = 0;
    player.rotation.y = 0;
    player.rotation.z = race.rotationZ;
    const sizeScale = physics.width / WORLD.playerSize;
    player.scale.set(sizeScale, sizeScale * physics.gravityDirection, sizeScale);
}

function spawnPulse(position: Vector3, color: ColorRepresentation) {
    state.view.particles?.pulse(position, color);
}

function spawnBurst(position: Vector3, color: ColorRepresentation) {
    state.view.particles?.burst(position, color);
}

function spawnFinishCelebration() {
    state.view.particles?.celebration(getLevelPlayLength());
}

export function performPrimaryAction() {
    const { race } = state;
    if (!acceptsInput(race)) {
        return;
    }

    if (race.phase === 'lobby') {
        startMusicForLevel(true);
        playSound('start');
        startRace(race);
        state.hud.message = "C'est parti";
        state.bridge.dotNet?.invokeMethodAsync('OnGameStartedByInput').catch(() => {});
    }

    performJump();
}

function performJump() {
    const { race } = state;
    const physics = race.physics;
    if (!physics.grounded || race.input.jumpConsumed) {
        return false;
    }

    physics.velocityY = WORLD.baseJump * physics.gravityDirection;
    physics.grounded = false;
    race.input.jumpConsumed = true;
    playSound('jump');
    if (state.view.player) {
        spawnPulse(state.view.player.group.position.clone(), '#22d3ee');
    }
    state.hud.message = 'Saut';
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
    return true;
}

export function restartLevel() {
    resetRun(true, true);
    resumeRace(state.race);
    state.hud.message = 'Nouvelle tentative';
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}

export function togglePause() {
    togglePauseRace(state.race);
    state.hud.message = state.race.phase === 'paused' ? 'Pause' : 'Reprise';
    if (isRaceRunning(state.race)) {
        startMusicForLevel();
    }
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}

export async function authenticate(payload: string) {
    const { mode, userName, password } = JSON.parse(payload);
    const auth = await requestAuth(mode, userName, password);
    if (!auth) {
        state.hud.message = authFailureMessage(mode);
        await sendState();
        return;
    }

    state.session.token = auth.token;
    state.session.profile = auth.profile;
    persistAccount(sessionStorage, auth.token, auth.profile);
    state.hud.message = authSuccessMessage(mode, auth.profile.displayName);
    await joinRealtimeLevel(true);
    await sendState();
}

export async function setPlayerName(name: unknown) {
    const displayName = normalizePlayerName(name);
    state.session.token = null;
    state.session.profile = localProfile(displayName);
    persistLocalProfile(sessionStorage, state.session.profile);
    state.hud.message = `Nom du joueur: ${displayName}`;
    await joinRealtimeLevel(true);
    broadcastLocalPresence(true);
    await sendState();
}

export async function setPlayerColor(color: string) {
    const item = getShopItem(color);
    if (item && !state.economy.ownedColors.has(item.color)) {
        await buyCubeColor(item.color);
        return;
    }

    await selectCubeColor(item?.color || color);
}

export async function buyCubeColor(color: string) {
    const item = getShopItem(color);
    if (!item) {
        return false;
    }

    const status = colorPurchaseStatus(item, state.economy.ownedColors, getEconomyBalance());
    if (status === 'insufficient') {
        state.hud.message = 'Pas assez de grosses pièces';
        await sendState();
        return false;
    }

    if (status === 'affordable') {
        state.economy.ownedColors.add(item.color);
        saveEconomy();
        state.hud.message = `${item.name} débloquée`;
    }

    await selectCubeColor(item.color);
    return true;
}

async function selectCubeColor(color: string) {
    applyPlayerColor(color);
    saveEconomy();
    await joinRealtimeLevel(true);
    broadcastLocalPresence(true);
    await sendState();
}

export function setSoundEnabled(enabled: unknown) {
    state.audio.enabled = enabled === true;
    applyAudioMix();
    saveGameSettings();
    if (!state.audio.enabled) {
        stopMusic();
    } else if (isRaceRunning(state.race)) {
        startMusicForLevel(true);
    }
}

export function setMusicVolume(volume: unknown) {
    state.audio.musicVolume = clampUnit(volume, state.audio.musicVolume);
    applyAudioMix();
    saveGameSettings();
}

export function setSfxVolume(volume: unknown) {
    state.audio.sfxVolume = clampUnit(volume, state.audio.sfxVolume);
    applyAudioMix();
    saveGameSettings();
}

export function setQuality(quality: string) {
    const qualities: Quality[] = ['performance', 'balanced', 'high'];
    state.settings.quality = qualities.find((candidate) => candidate === quality) ?? 'balanced';
    if (state.view.renderer) {
        applyRendererQuality(state.view.renderer, state.settings.quality);
    }
    saveGameSettings();
    if (state.level.current) {
        rebuildLevel();
        resetRun(false, false);
    }
}

export function setReducedEffects(enabled: unknown) {
    state.settings.reducedEffects = enabled === true;
    saveGameSettings();
}

export async function toggleFullscreen() {
    try {
        if (document.fullscreenElement) {
            await document.exitFullscreen();
        } else {
            await document.documentElement.requestFullscreen();
        }
    } catch (error) {
        reportIgnoredError('fullscreen.toggle', error);
    }
    return Boolean(document.fullscreenElement);
}

function createAuthHeaders() {
    return authHeaders(state.session.token);
}

async function sendState() {
    if (!state.bridge.dotNet) {
        return;
    }

    const { race, level, hud } = state;
    const payload = {
        hud: {
            levelId: level.current?.metadata?.id || '',
            levelName: level.current?.metadata?.name || 'Aucun niveau',
            progress: race.progress,
            attempts: race.attempts,
            isPaused: !acceptsInput(race),
            isGameOver: !isAlive(race),
            isLevelComplete: isFinished(race),
            mode: race.mode,
            message: hud.message,
        },
        levels: level.catalog.map((entry) => ({ id: entry.id, name: entry.name, difficulty: entry.difficulty })),
        leaderboard: level.leaderboard,
        onlinePlayers: getOnlinePlayers(),
        levelPresence: level.presence,
        profile: state.session.profile,
        economy: getEconomyState(),
    };

    await state.bridge.dotNet.invokeMethodAsync('OnGameStateChanged', JSON.stringify(payload));
}

function handleResize() {
    const { scene, timer, camera, renderer, container } = state.view;
    if (!scene || !timer || !camera || !renderer || !container) {
        return;
    }

    resizeScene({ scene, timer, camera, renderer }, container);
}

export async function disposeImmersiveGame() {
    const { bridge, view, level, race } = state;
    bridge.lifecycleVersion += 1;
    bridge.dotNet = null;
    stopRealtime();
    stopMusic();
    state.runtime.release();
    state.runtime = createResources(window);

    race.input.keyboardPressed = false;
    race.input.pointerPressed = false;
    race.input.activePointerId = null;

    for (const mesh of level.meshes) {
        disposeMesh(mesh);
    }
    level.meshes = [];
    level.objects = [];
    level.finishGate = null;

    view.particles?.clear();
    view.particles = null;

    if (view.stars) {
        disposeStars(view.stars);
        view.stars = null;
    }

    if (view.player) {
        view.player.group.traverse((child) => {
            if ((child as { isMesh?: boolean }).isMesh) {
                disposeMesh(child);
            }
        });
        view.scene?.remove(view.player.group);
        view.player = null;
    }

    if (view.renderer) {
        await view.renderer.dispose();
        view.renderer.domElement.remove();
        view.renderer = null;
    }

    await closeAudio();

    view.scene = null;
    view.camera = null;
    view.timer = null;
    view.container = null;
}
