import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.js';
import * as signalR from 'https://cdn.jsdelivr.net/npm/@microsoft/signalr@10.0.0/+esm';

const API_BASE = '/api/game';
const HUB_URL = '/hubs/immersive';
const WORLD = {
    gravity: -34,
    baseJump: 15.25,
    runSpeed: 8.5,
    startX: 0,
    playerSize: 1.2,
    groundTop: 1,
    cameraHeight: 5.8,
    cameraDistance: 11,
    levelPadding: 12,
    editorGrid: 1
};

const LEVEL_DURATION = {
    minSeconds: 30,
    maxSeconds: 90
};

const BIG_COIN_COUNT_PER_LEVEL = 3;
const COLOR_SHOP = [
    { color: '#22d3ee', name: 'Cyan', price: 0 },
    { color: '#f472b6', name: 'Rose', price: 2 },
    { color: '#a3e635', name: 'Lime', price: 3 },
    { color: '#facc15', name: 'Or', price: 4 },
    { color: '#fb7185', name: 'Corail', price: 5 },
    { color: '#c084fc', name: 'Violet', price: 6 },
    { color: '#ffffff', name: 'Chrome', price: 8 },
    { color: '#38bdf8', name: 'Azur', price: 10 },
    { color: '#ef4444', name: 'Rouge neon', price: 12 }
];
const DEFAULT_CUBE_COLOR = COLOR_SHOP[0].color;
const SETTINGS_STORAGE_KEY = 'immersive-settings-v1';

function getViewportProfile() {
    const width = window.innerWidth || 0;
    const height = window.innerHeight || 0;
    const isMobile = width <= 900;
    const isPortrait = height >= width;

    if (isMobile && isPortrait) {
        return {
            playerLead: 2.7,
            lookAhead: 2.4,
            verticalBias: 0.9,
            verticalFrustumScale: 1.18,
            horizontalFrustumScale: 0.9
        };
    }

    if (isMobile) {
        return {
            playerLead: 3.8,
            lookAhead: 3.1,
            verticalBias: 0.45,
            verticalFrustumScale: 0.98,
            horizontalFrustumScale: 1.02
        };
    }

    return {
        playerLead: WORLD.cameraDistance * 0.45,
        lookAhead: 4,
        verticalBias: 0.35,
        verticalFrustumScale: 1,
        horizontalFrustumScale: 1
    };
}

const state = {
    dotNet: null,
    container: null,
    scene: null,
    camera: null,
    renderer: null,
    timer: null,
    animationFrameId: 0,
    resizeHandler: null,
    pointerHandler: null,
    pointerReleaseHandler: null,
    keyDownHandler: null,
    keyUpHandler: null,
    fullscreenHandler: null,
    player: null,
    playerBody: null,
    playerCore: null,
    remotePlayers: new Map(),
    levelPresence: {},
    particles: [],
    lights: [],
    stars: null,
    groundLine: null,
    finishGate: null,
    levelMeshes: [],
    levelObjects: [],
    levels: [],
    leaderboard: [],
    currentLevel: null,
    currentLevelId: null,
    profile: null,
    token: null,
    realtime: {
        connection: null,
        color: '#22d3ee',
        lastBroadcastAt: 0,
        broadcastIntervalMs: 80
    },
    mode: 'play',
    runStarted: false,
    paused: false,
    levelCompleted: false,
    attempts: 0,
    progress: 0,
    playerRotationZ: 0,
    message: 'Chargement...',
    selectedTool: {
        type: 'Block',
        x: 12,
        y: 1,
        width: 2,
        height: 2,
        rotation: 0,
        payload: '',
        color: '#5eead4',
        solid: true
    },
    input: {
        keyboardPressed: false,
        pointerPressed: false,
        activePointerId: null,
        jumpConsumed: false
    },
    physics: {
        x: WORLD.startX,
        y: WORLD.groundTop + WORLD.playerSize / 2,
        width: WORLD.playerSize,
        height: WORLD.playerSize,
        velocityY: 0,
        grounded: false,
        gravityDirection: 1,
        speed: WORLD.runSpeed,
        alive: true,
        usedRings: new Set(),
        usedPads: new Set(),
        collectedCoins: new Set(),
        portalTouches: new Map()
    },
    editor: {
        objectCount: 0,
        gridSize: WORLD.editorGrid
    },
    hudSync: {
        lastProgress: -1,
        lastSyncAt: 0
    },
    audio: {
        context: null,
        master: null,
        compressor: null,
        musicGain: null,
        sfxGain: null,
        enabled: true,
        musicVolume: 0.62,
        sfxVolume: 0.82,
        musicTimer: 0,
        nextBeatTime: 0,
        routingBus: 'sfx',
        beat: 0,
        currentLevelId: null
    },
    settings: {
        quality: 'balanced',
        reducedEffects: false
    },
    lifecycleVersion: 0,
    economy: {
        bigCoinsByLevel: {},
        ownedColors: new Set([DEFAULT_CUBE_COLOR]),
        totalBigCoins: 0
    }
};

export async function initializeImmersiveGame(dotNetRef) {
    await disposeImmersiveGame();
    const lifecycleVersion = state.lifecycleVersion;
    state.dotNet = dotNetRef;
    state.container = document.getElementById('threejs-container');
    if (!state.container) {
        return getSettingsSnapshot();
    }

    restoreGameSettings();
    initializeScene();
    registerEvents();
    await restoreSession();
    await refreshGameData();
    if (lifecycleVersion !== state.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    await initializeRealtime();
    if (lifecycleVersion !== state.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    animate();
    return getSettingsSnapshot();
}

function initializeScene() {
    state.scene = new THREE.Scene();
    state.scene.fog = new THREE.FogExp2(0x030712, 0.025);
    state.timer = new THREE.Timer();

    const width = state.container.clientWidth || window.innerWidth;
    const height = state.container.clientHeight || window.innerHeight;
    const viewport = getViewportProfile();
    state.camera = new THREE.OrthographicCamera(
        (width * viewport.horizontalFrustumScale) / -90,
        (width * viewport.horizontalFrustumScale) / 90,
        (height * viewport.verticalFrustumScale) / 90,
        (height * viewport.verticalFrustumScale) / -90,
        0.1,
        200
    );
    state.camera.position.set(6, WORLD.cameraHeight, WORLD.cameraDistance);
    state.camera.lookAt(6, 1, 0);

    state.renderer = new THREE.WebGLRenderer({ antialias: state.settings.quality !== 'performance', alpha: true, powerPreference: 'high-performance' });
    applyRendererQuality();
    state.renderer.setSize(width, height);
    state.renderer.outputColorSpace = THREE.SRGBColorSpace;
    state.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    state.renderer.toneMappingExposure = 1.12;
    state.renderer.shadowMap.enabled = state.settings.quality !== 'performance';
    state.renderer.shadowMap.type = THREE.PCFShadowMap;
    state.container.innerHTML = '';
    state.container.appendChild(state.renderer.domElement);

    const ambient = new THREE.AmbientLight(0xa5f3fc, 0.8);
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(12, 16, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -24;
    key.shadow.camera.right = 24;
    key.shadow.camera.top = 18;
    key.shadow.camera.bottom = -8;
    const rim = new THREE.PointLight(0x38bdf8, 18, 50, 2);
    rim.position.set(-6, 8, 4);
    state.scene.add(ambient, key, rim);
    state.lights = [ambient, key, rim];

    createBackground();
    createGroundGuide();
    createPlayer();
}

async function initializeRealtime() {
    state.realtime.color = pickPlayerColor();
    const connection = new signalR.HubConnectionBuilder()
        .withUrl(HUB_URL)
        .withAutomaticReconnect()
        .build();
    state.realtime.connection = connection;

    connection.on('ReceivePlayers', players => {
        clearRemotePlayers();
        if (Array.isArray(players)) {
            for (const player of players) {
                upsertRemotePlayer(player);
            }
        }
    });
    connection.on('ReceivePlayerJoined', player => upsertRemotePlayer(player));
    connection.on('ReceivePlayerUpdated', player => upsertRemotePlayer(player));
    connection.on('ReceivePlayerLeft', connectionId => removeRemotePlayer(connectionId));
    connection.on('ReceiveLevelPresence', presence => updateLevelPresence(presence));
    connection.onreconnected(() => joinRealtimeLevel(true));
    connection.onclose(() => clearRemotePlayers());

    try {
        await connection.start();
        if (state.realtime.connection !== connection) {
            await connection.stop();
            return;
        }
        await connection.invoke('RequestLevelPresence');
        await joinRealtimeLevel(true);
    } catch {
        state.message = 'Multijoueur indisponible';
        await sendState();
    }
}

async function joinRealtimeLevel(forceBroadcast = false) {
    if (!state.realtime.connection || state.realtime.connection.state !== signalR.HubConnectionState.Connected || !state.currentLevelId) {
        return;
    }

    try {
        await state.realtime.connection.invoke('JoinLevel', state.currentLevelId, getPlayerName(), state.realtime.color);
        broadcastLocalPresence(forceBroadcast);
    } catch {
        state.message = 'Connexion multijoueur perdue';
        await sendState();
    }
}

function broadcastLocalPresence(force = false) {
    const connection = state.realtime.connection;
    if (!connection || connection.state !== signalR.HubConnectionState.Connected || !state.currentLevelId) {
        return;
    }

    const now = performance.now();
    if (!force && now - state.realtime.lastBroadcastAt < state.realtime.broadcastIntervalMs) {
        return;
    }

    state.realtime.lastBroadcastAt = now;
    connection.send('UpdatePlayer', {
        connectionId: '',
        playerName: getPlayerName(),
        levelId: state.currentLevelId,
        x: state.physics.x,
        y: state.physics.y,
        rotation: state.playerRotationZ,
        isAlive: state.physics.alive,
        isPaused: state.paused || !state.runStarted,
        isLevelComplete: state.levelCompleted,
        mode: state.mode,
        progress: state.progress,
        attempts: state.attempts,
        color: state.realtime.color,
        updatedAtUtc: new Date().toISOString()
    }).catch(() => {
        state.message = 'Synchronisation multijoueur interrompue';
        sendState();
    });
}

function stopRealtime() {
    clearRemotePlayers();
    const connection = state.realtime.connection;
    state.realtime.connection = null;
    if (!connection) {
        return;
    }

    connection.stop().catch(() => {});
}

function createBackground() {
    const starGeometry = new THREE.BufferGeometry();
    const count = state.settings.quality === 'high' ? 1500 : state.settings.quality === 'performance' ? 420 : 900;
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
        positions[index * 3] = THREE.MathUtils.randFloat(-40, 220);
        positions[index * 3 + 1] = THREE.MathUtils.randFloat(-18, 20);
        positions[index * 3 + 2] = THREE.MathUtils.randFloat(-12, -2);
    }
    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const starMaterial = new THREE.PointsMaterial({ color: 0xdbeafe, size: 0.08, transparent: true, opacity: 0.9 });
    state.stars = new THREE.Points(starGeometry, starMaterial);
    state.scene.add(state.stars);
}

function createGroundGuide() {
    const material = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.3 });
    const points = [new THREE.Vector3(-200, 0, 0), new THREE.Vector3(400, 0, 0)];
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    state.groundLine = new THREE.Line(geometry, material);
    state.scene.add(state.groundLine);
}

function createPlayer() {
    const group = new THREE.Group();
    state.realtime.color = state.realtime.color || pickPlayerColor();
    const playerColor = new THREE.Color(state.realtime.color);
    const bodyGeometry = new THREE.BoxGeometry(WORLD.playerSize, WORLD.playerSize, WORLD.playerSize);
    const bodyMaterial = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: playerColor,
        emissiveIntensity: 0.45,
        metalness: 0.18,
        roughness: 0.32
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    group.add(body);

    const coreGeometry = new THREE.BoxGeometry(0.45, 0.45, 0.45);
    const coreMaterial = new THREE.MeshStandardMaterial({ color: playerColor, emissive: playerColor, emissiveIntensity: 1.2 });
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    group.add(core);

    group.position.set(state.physics.x, state.physics.y, 0);
    state.scene.add(group);
    state.player = group;
    state.playerBody = body;
    state.playerCore = core;
}

function upsertRemotePlayer(player) {
    if (!player?.connectionId || player.connectionId === state.realtime.connection?.connectionId) {
        return;
    }

    let remote = state.remotePlayers.get(player.connectionId);
    if (!remote) {
        remote = createRemotePlayer(player);
        state.remotePlayers.set(player.connectionId, remote);
        state.scene?.add(remote.group);
    }

    const previousColor = remote.presence?.color;
    remote.presence = player;
    remote.target.set(Number(player.x) || 0, Number(player.y) || 0, 0);
    remote.rotation = Number(player.rotation) || 0;
    remote.group.visible = player.isAlive !== false && player.mode !== 'editor';
    if (previousColor !== player.color) {
        updateRemoteAppearance(remote, player.color);
    }
    updateRemoteLabel(remote, player.playerName || 'Invite');
}

function createRemotePlayer(player) {
    const color = new THREE.Color(player.color || '#22d3ee');
    const group = new THREE.Group();
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(WORLD.playerSize, WORLD.playerSize, WORLD.playerSize),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.75, transparent: true, opacity: 0.42 })
    );
    const outline = new THREE.Mesh(
        new THREE.BoxGeometry(WORLD.playerSize * 1.08, WORLD.playerSize * 1.08, WORLD.playerSize * 1.08),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, wireframe: true })
    );
    const label = createPlayerLabel(player.playerName || 'Invite', color);

    group.add(outline, body, label);
    group.position.set(Number(player.x) || 0, Number(player.y) || 0, -0.2);
    return {
        group,
        body,
        label,
        labelText: trimLabel(player.playerName || 'Invite'),
        presence: player,
        target: group.position.clone(),
        rotation: Number(player.rotation) || 0
    };
}

function updateRemoteAppearance(remote, colorValue) {
    const color = new THREE.Color(colorValue || '#22d3ee');
    remote.body?.material?.color?.copy(color);
    remote.body?.material?.emissive?.copy(color);
    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(remote.labelText, color);
    remote.group.add(remote.label);
}

function createPlayerLabel(name, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(15, 23, 42, 0.72)';
    context.strokeStyle = `#${color.getHexString()}`;
    context.lineWidth = 4;
    context.roundRect(8, 10, 240, 48, 14);
    context.fill();
    context.stroke();
    context.fillStyle = '#f8fafc';
    context.font = '600 24px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(trimLabel(name), 128, 35, 214);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
    sprite.position.set(0, 1.35, 0);
    sprite.scale.set(2.4, 0.68, 1);
    return sprite;
}

function updateRemoteLabel(remote, name) {
    const labelText = trimLabel(name);
    if (remote.labelText === labelText) {
        return;
    }

    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(labelText, new THREE.Color(remote.presence.color || '#22d3ee'));
    remote.labelText = labelText;
    remote.group.add(remote.label);
}

function updateRemotePlayers(delta) {
    for (const remote of state.remotePlayers.values()) {
        remote.group.position.lerp(remote.target, Math.min(1, delta * 14));
        remote.group.rotation.z = THREE.MathUtils.lerp(remote.group.rotation.z, remote.rotation, Math.min(1, delta * 14));
    }
}

function removeRemotePlayer(connectionId) {
    const remote = state.remotePlayers.get(connectionId);
    if (!remote) {
        return;
    }

    state.scene?.remove(remote.group);
    remote.group.traverse(child => {
        if (child.isMesh || child.isSprite) {
            disposeMesh(child);
        }
    });
    state.remotePlayers.delete(connectionId);
}

function clearRemotePlayers() {
    for (const connectionId of [...state.remotePlayers.keys()]) {
        removeRemotePlayer(connectionId);
    }
}

function updateLevelPresence(presence) {
    const counts = {};
    if (Array.isArray(presence)) {
        for (const item of presence) {
            const levelId = item?.levelId || item?.LevelId;
            if (!levelId) {
                continue;
            }

            counts[levelId] = Number(item.playerCount ?? item.PlayerCount ?? 0) || 0;
        }
    }

    state.levelPresence = counts;
    sendState();
}

function getPlayerName() {
    return state.profile?.displayName || 'Invite';
}

function normalizePlayerName(name) {
    const value = `${name || ''}`.trim();
    return value.length > 0 ? value.slice(0, 32) : 'Invite';
}

function getThemeKey() {
    const theme = `${state.currentLevel?.metadata?.theme || ''}`.toLowerCase();
    if (theme.includes('volcan')) {
        return 'volcanic';
    }
    if (theme.includes('forest')) {
        return 'forest';
    }
    if (theme.includes('orbit')) {
        return 'orbit';
    }
    if (theme.includes('storm')) {
        return 'storm';
    }
    if (theme.includes('metro')) {
        return 'metro';
    }
    if (theme.includes('frost')) {
        return 'frost';
    }
    if (theme.includes('coast')) {
        return 'coast';
    }
    if (theme.includes('garden')) {
        return 'garden';
    }
    if (theme.includes('circuit')) {
        return 'circuit';
    }
    if (theme.includes('crystal')) {
        return 'crystal';
    }
    if (theme.includes('sunrise')) {
        return 'sunrise';
    }
    return 'neon';
}

function getAudioProfile() {
    switch (getThemeKey()) {
        case 'coast':
            return { tempo: 124, waveform: 'triangle', bass: 98, scale: [0, 3, 5, 7, 10, 12], melody: [12, 15, 19, 17, 15, 10, 12, 7], chord: [0, 7, 10], accent: '#38bdf8', secondary: '#fbbf24', beat: 'rolling' };
        case 'garden':
            return { tempo: 112, waveform: 'sine', bass: 130.81, scale: [0, 2, 4, 7, 9, 12], melody: [12, 16, 14, 19, 16, 12, 9, 7], chord: [0, 4, 7], accent: '#84cc16', secondary: '#f9a8d4', beat: 'soft' };
        case 'circuit':
            return { tempo: 132, waveform: 'square', bass: 110, scale: [0, 2, 3, 7, 9, 12], melody: [12, 15, 14, 19, 12, 15, 21, 19], chord: [0, 3, 7], accent: '#22d3ee', secondary: '#a3e635', beat: 'drive' };
        case 'crystal':
            return { tempo: 118, waveform: 'sine', bass: 146.83, scale: [0, 2, 5, 7, 11, 12], melody: [12, 19, 17, 23, 19, 14, 16, 12], chord: [0, 7, 11], accent: '#93c5fd', secondary: '#67e8f9', beat: 'sparkle' };
        case 'sunrise':
            return { tempo: 108, waveform: 'triangle', bass: 123.47, scale: [0, 4, 5, 7, 11, 12], melody: [12, 16, 19, 23, 19, 16, 12, 7], chord: [0, 4, 7], accent: '#fbbf24', secondary: '#fb7185', beat: 'warm' };
        case 'forest':
            return { tempo: 116, waveform: 'sine', bass: 103.83, scale: [0, 2, 4, 7, 9, 12], melody: [12, 14, 16, 19, 16, 14, 9, 7], chord: [0, 4, 9], accent: '#22c55e', secondary: '#facc15', beat: 'soft' };
        case 'frost':
            return { tempo: 122, waveform: 'triangle', bass: 138.59, scale: [0, 2, 5, 7, 10, 12], melody: [12, 17, 19, 22, 17, 14, 12, 10], chord: [0, 5, 10], accent: '#7dd3fc', secondary: '#c4b5fd', beat: 'sparkle' };
        case 'metro':
            return { tempo: 136, waveform: 'square', bass: 92.5, scale: [0, 3, 5, 7, 10, 12], melody: [12, 15, 17, 19, 22, 19, 15, 10], chord: [0, 3, 10], accent: '#f97316', secondary: '#22d3ee', beat: 'drive' };
        case 'orbit':
            return { tempo: 128, waveform: 'sawtooth', bass: 110, scale: [0, 2, 5, 7, 11, 12], melody: [12, 19, 23, 19, 17, 14, 11, 7], chord: [0, 7, 11], accent: '#a78bfa', secondary: '#38bdf8', beat: 'neon' };
        case 'storm':
            return { tempo: 142, waveform: 'square', bass: 87.31, scale: [0, 2, 3, 7, 8, 12], melody: [12, 15, 20, 19, 15, 12, 8, 7], chord: [0, 3, 8], accent: '#60a5fa', secondary: '#f43f5e', beat: 'drive' };
        case 'volcanic':
            return { tempo: 148, waveform: 'sawtooth', bass: 82.41, scale: [0, 1, 5, 7, 8, 12], melody: [12, 13, 17, 20, 19, 17, 13, 8], chord: [0, 5, 8], accent: '#f97316', secondary: '#ef4444', beat: 'drive' };
        default:
            return { tempo: 126, waveform: 'sawtooth', bass: 116.54, scale: [0, 2, 5, 7, 9, 12], melody: [12, 14, 17, 21, 19, 17, 14, 9], chord: [0, 5, 9], accent: '#22d3ee', secondary: '#c084fc', beat: 'neon' };
    }
}

function getVisualProfile() {
    const audio = getAudioProfile();
    switch (getThemeKey()) {
        case 'coast':
            return { kind: 'coast', sky: '#075985', horizon: '#0e7490', accent: audio.accent, secondary: audio.secondary, fog: 0x082f49 };
        case 'garden':
            return { kind: 'garden', sky: '#14532d', horizon: '#166534', accent: audio.accent, secondary: audio.secondary, fog: 0x052e16 };
        case 'circuit':
            return { kind: 'circuit', sky: '#111827', horizon: '#334155', accent: audio.accent, secondary: audio.secondary, fog: 0x020617 };
        case 'crystal':
            return { kind: 'crystal', sky: '#1e3a8a', horizon: '#312e81', accent: audio.accent, secondary: audio.secondary, fog: 0x172554 };
        case 'sunrise':
            return { kind: 'sunrise', sky: '#7c2d12', horizon: '#0f766e', accent: audio.accent, secondary: audio.secondary, fog: 0x431407 };
        case 'forest':
            return { kind: 'forest', sky: '#064e3b', horizon: '#14532d', accent: audio.accent, secondary: audio.secondary, fog: 0x022c22 };
        case 'frost':
            return { kind: 'frost', sky: '#0c4a6e', horizon: '#1e3a8a', accent: audio.accent, secondary: audio.secondary, fog: 0x082f49 };
        case 'metro':
            return { kind: 'metro', sky: '#18181b', horizon: '#312e81', accent: audio.accent, secondary: audio.secondary, fog: 0x09090b };
        case 'orbit':
            return { kind: 'orbit', sky: '#1e1b4b', horizon: '#0f172a', accent: audio.accent, secondary: audio.secondary, fog: 0x0f172a };
        case 'storm':
            return { kind: 'storm', sky: '#0f172a', horizon: '#1e293b', accent: audio.accent, secondary: audio.secondary, fog: 0x020617 };
        case 'volcanic':
            return { kind: 'volcanic', sky: '#3b0a0a', horizon: '#7f1d1d', accent: audio.accent, secondary: audio.secondary, fog: 0x1c0707 };
        default:
            return { kind: 'neon', sky: '#111827', horizon: '#0f766e', accent: audio.accent, secondary: audio.secondary, fog: 0x030712 };
    }
}

function ensureAudio() {
    if (!state.audio.enabled) {
        return null;
    }

    if (state.audio.context) {
        if (state.audio.context.state === 'suspended') {
            state.audio.context.resume();
        }
        applyAudioMix();
        return state.audio.context;
    }

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) {
        return null;
    }

    const context = new AudioContext();
    const master = context.createGain();
    const compressor = context.createDynamicsCompressor();
    const musicGain = context.createGain();
    const sfxGain = context.createGain();
    master.gain.value = 0.82;
    compressor.threshold.value = -14;
    compressor.knee.value = 16;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.2;
    musicGain.connect(master);
    sfxGain.connect(master);
    master.connect(compressor);
    compressor.connect(context.destination);
    state.audio.context = context;
    state.audio.master = master;
    state.audio.compressor = compressor;
    state.audio.musicGain = musicGain;
    state.audio.sfxGain = sfxGain;
    applyAudioMix();
    return context;
}

function applyAudioMix() {
    if (state.audio.musicGain) {
        state.audio.musicGain.gain.value = state.audio.enabled ? state.audio.musicVolume : 0;
    }
    if (state.audio.sfxGain) {
        state.audio.sfxGain.gain.value = state.audio.enabled ? state.audio.sfxVolume : 0;
    }
}

function getAudioDestination() {
    return state.audio.routingBus === 'music' ? state.audio.musicGain : state.audio.sfxGain;
}

function noteFrequency(root, semitone) {
    return root * Math.pow(2, semitone / 12);
}

function playTone(frequency, duration = 0.12, type = 'sine', gain = 0.08, when = 0, options = {}) {
    const context = ensureAudio();
    if (!context || !getAudioDestination()) {
        return;
    }

    const start = when || context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (options.detune) {
        oscillator.detune.setValueAtTime(options.detune, start);
    }

    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + (options.attack ?? 0.015));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    let output = envelope;
    if (options.filterFrequency) {
        const filter = context.createBiquadFilter();
        filter.type = options.filterType || 'lowpass';
        filter.frequency.setValueAtTime(options.filterFrequency, start);
        if (options.filterEndFrequency) {
            filter.frequency.exponentialRampToValueAtTime(Math.max(20, options.filterEndFrequency), start + duration);
        }
        filter.Q.value = options.q ?? 0.8;
        envelope.connect(filter);
        output = filter;
    }

    if (typeof options.pan === 'number' && context.createStereoPanner) {
        const panner = context.createStereoPanner();
        panner.pan.setValueAtTime(options.pan, start);
        output.connect(panner);
        output = panner;
    }

    oscillator.connect(envelope);
    output.connect(getAudioDestination());
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}

function playLayeredTone(frequency, duration, type, gain, when, options = {}) {
    playTone(frequency, duration, type, gain, when, options);
    if (options.spread) {
        playTone(frequency, duration * 0.94, type, gain * 0.42, when + 0.006, { ...options, detune: (options.detune || 0) - options.spread, pan: -0.18 });
        playTone(frequency, duration * 0.98, type, gain * 0.38, when + 0.01, { ...options, detune: (options.detune || 0) + options.spread, pan: 0.18 });
    }
}

function playPluck(frequency, when, gain, type = 'sawtooth', pan = 0, filter = 3400) {
    playLayeredTone(frequency, 0.11, type, gain, when, {
        attack: 0.004,
        filterFrequency: filter,
        filterEndFrequency: filter * 0.38,
        q: 1.4,
        spread: 9,
        pan
    });
}

function playSidechainChord(root, chord, transpose, start, step, groove, waveform = 'sawtooth') {
    chord.forEach((note, index) => {
        const pan = [-0.24, 0.08, 0.28][index % 3];
        const duck = index === 0 ? 0.18 : 0.12;
        playLayeredTone(noteFrequency(root, note + transpose), step * 1.15, waveform, groove.chordGain * 1.35, start + step * 0.72 + index * 0.01, {
            attack: 0.012,
            filterFrequency: groove.filter * 1.4,
            filterEndFrequency: groove.filter * 0.72,
            q: 0.9,
            spread: groove.spread + 4,
            pan
        });
        playLayeredTone(noteFrequency(root, note + transpose), step * 0.9, 'triangle', groove.chordGain * 0.62, start + step * 2.55 + duck, {
            attack: 0.015,
            filterFrequency: groove.filter,
            filterEndFrequency: groove.filter * 0.52,
            spread: groove.spread,
            pan: -pan * 0.7
        });
    });
}

function playNoise(duration = 0.08, gain = 0.05, when = 0, filterType = 'highpass', frequency = 900) {
    const context = ensureAudio();
    if (!context || !getAudioDestination()) {
        return;
    }

    const start = when || context.currentTime;
    const buffer = context.createBuffer(1, Math.max(1, context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
        data[index] = Math.random() * 2 - 1;
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = buffer;
    filter.type = filterType;
    filter.frequency.value = frequency;
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(getAudioDestination());
    source.start(start);
    source.stop(start + duration);
}

function playPercussion(kind, when = 0) {
    const context = ensureAudio();
    if (!context || !getAudioDestination()) {
        return;
    }

    const start = when || context.currentTime;
    if (kind === 'kick') {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(120, start);
        oscillator.frequency.exponentialRampToValueAtTime(44, start + 0.12);
        envelope.gain.setValueAtTime(0.09, start);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
        oscillator.connect(envelope);
        envelope.connect(getAudioDestination());
        oscillator.start(start);
        oscillator.stop(start + 0.16);
        return;
    }

    if (kind === 'deepKick') {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(150, start);
        oscillator.frequency.exponentialRampToValueAtTime(38, start + 0.18);
        envelope.gain.setValueAtTime(0.12, start);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
        oscillator.connect(envelope);
        envelope.connect(getAudioDestination());
        oscillator.start(start);
        oscillator.stop(start + 0.24);
        playNoise(0.025, 0.018, start, 'lowpass', 180);
        return;
    }

    if (kind === 'hat') {
        playNoise(0.035, 0.018, start, 'highpass', 5200);
        return;
    }

    if (kind === 'openHat') {
        playNoise(0.11, 0.018, start, 'highpass', 4200);
        return;
    }

    if (kind === 'clap') {
        playNoise(0.045, 0.022, start, 'bandpass', 1700);
        playNoise(0.055, 0.018, start + 0.018, 'bandpass', 1900);
        return;
    }

    if (kind === 'impact') {
        playNoise(0.18, 0.036, start, 'lowpass', 520);
        playNoise(0.08, 0.024, start, 'bandpass', 2100);
        playTone(58, 0.22, 'sine', 0.06, start, { attack: 0.003, filterFrequency: 220, filterType: 'lowpass' });
        return;
    }

    playNoise(0.075, 0.034, start, 'bandpass', 1300);
}

function playSound(kind) {
    state.audio.routingBus = 'sfx';
    const profile = getAudioProfile();
    const root = profile.bass;
    switch (kind) {
        case 'start':
            playTone(noteFrequency(root, 12), 0.12, profile.waveform, 0.1);
            playTone(noteFrequency(root, 19), 0.18, profile.waveform, 0.08, state.audio.context?.currentTime + 0.08);
            break;
        case 'jump':
            playTone(noteFrequency(root, 12), 0.11, 'triangle', 0.08);
            playTone(noteFrequency(root, 19), 0.09, 'sine', 0.05, state.audio.context?.currentTime + 0.04);
            break;
        case 'pad':
            playTone(noteFrequency(root, 7), 0.16, 'square', 0.09);
            playTone(noteFrequency(root, 19), 0.22, 'sine', 0.07, state.audio.context?.currentTime + 0.05);
            break;
        case 'ring':
            playTone(noteFrequency(root, 16), 0.08, 'sine', 0.09);
            playTone(noteFrequency(root, 24), 0.14, 'sine', 0.06, state.audio.context?.currentTime + 0.06);
            break;
        case 'coin':
            playTone(noteFrequency(root, 24), 0.07, 'triangle', 0.08);
            playTone(noteFrequency(root, 28), 0.11, 'triangle', 0.05, state.audio.context?.currentTime + 0.05);
            break;
        case 'bigCoin':
            playTone(noteFrequency(root, 19), 0.1, 'triangle', 0.1);
            playTone(noteFrequency(root, 24), 0.14, 'sine', 0.08, state.audio.context?.currentTime + 0.05);
            playTone(noteFrequency(root, 31), 0.18, 'triangle', 0.06, state.audio.context?.currentTime + 0.11);
            break;
        case 'portal':
            playTone(noteFrequency(root, 5), 0.2, 'sawtooth', 0.07);
            playTone(noteFrequency(root, 17), 0.18, 'sine', 0.06, state.audio.context?.currentTime + 0.09);
            break;
        case 'death':
            playTone(noteFrequency(root, 5), 0.22, 'sawtooth', 0.1);
            playTone(noteFrequency(root, -5), 0.32, 'square', 0.07, state.audio.context?.currentTime + 0.08);
            playNoise(0.18, 0.06);
            break;
        case 'win':
            [12, 16, 19, 24].forEach((note, index) => playTone(noteFrequency(root, note), 0.18, 'triangle', 0.08, (state.audio.context?.currentTime || 0) + index * 0.09));
            playNoise(0.24, 0.035, (state.audio.context?.currentTime || 0) + 0.18);
            break;
    }
}

function stopMusic() {
    if (state.audio.musicTimer) {
        window.clearInterval(state.audio.musicTimer);
        state.audio.musicTimer = 0;
    }
}

function scheduleMusicBeat() {
    state.audio.routingBus = 'music';
    const context = ensureAudio();
    if (!context) {
        return;
    }

    const profile = getAudioProfile();
    const beat = state.audio.beat;
    const beatDuration = 60 / profile.tempo;
    const start = Math.max(context.currentTime + 0.04, state.audio.nextBeatTime || 0);
    const step = beatDuration / 4;
    const barBeat = beat % 16;
    const phrase = Math.floor(beat / 16) % 4;
    const sectionBeat = beat % 64;
    const groove = getGrooveSettings(profile.beat);

    scheduleDrums(groove, barBeat, sectionBeat, start, step);
    scheduleBassLine(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleHarmony(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleLead(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleArpeggio(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleEarCandy(profile, groove, barBeat, phrase, sectionBeat, start, step);

    state.audio.beat += 1;
    state.audio.nextBeatTime = start + beatDuration;
}

function getGrooveSettings(beat) {
    switch (beat) {
        case 'soft':
            return { kick: 'kick', snare: 'clap', density: 0.62, bassGain: 0.036, leadGain: 0.034, chordGain: 0.017, arpGain: 0.025, swing: 0.018, filter: 2100, spread: 5, dropLift: 1.04 };
        case 'sparkle':
            return { kick: 'kick', snare: 'snare', density: 0.84, bassGain: 0.042, leadGain: 0.041, chordGain: 0.019, arpGain: 0.032, swing: 0.012, filter: 3000, spread: 9, dropLift: 1.08 };
        case 'warm':
            return { kick: 'kick', snare: 'clap', density: 0.72, bassGain: 0.04, leadGain: 0.037, chordGain: 0.021, arpGain: 0.028, swing: 0.018, filter: 2500, spread: 7, dropLift: 1.06 };
        case 'rolling':
            return { kick: 'kick', snare: 'snare', density: 0.9, bassGain: 0.047, leadGain: 0.041, chordGain: 0.019, arpGain: 0.032, swing: 0.01, filter: 2850, spread: 10, dropLift: 1.1 };
        case 'drive':
            return { kick: 'deepKick', snare: 'snare', density: 1, bassGain: 0.058, leadGain: 0.048, chordGain: 0.019, arpGain: 0.037, swing: 0.006, filter: 3800, spread: 12, dropLift: 1.18 };
        default:
            return { kick: 'kick', snare: 'snare', density: 0.94, bassGain: 0.05, leadGain: 0.045, chordGain: 0.019, arpGain: 0.035, swing: 0.012, filter: 3400, spread: 11, dropLift: 1.14 };
    }
}

function scheduleDrums(groove, barBeat, sectionBeat, start, step) {
    const isDrop = sectionBeat >= 32;
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (barBeat % 4 === 0 || (groove.density > 0.95 && barBeat % 8 === 6)) {
        playPercussion(groove.kick, start);
    }
    if (isDrop && barBeat % 4 === 2 && groove.density > 0.88) {
        playPercussion(groove.kick, start + step * 1.9);
    }
    if (barBeat % 8 === 4 || (groove.density > 0.9 && barBeat % 16 === 14)) {
        playPercussion(groove.snare, start + step * 0.1);
    }
    if (barBeat % 2 === 1 || groove.density > 0.85) {
        playPercussion('hat', start + step * (barBeat % 2 === 0 ? 2 : 1.45));
    }
    if (isBuild && barBeat >= 8) {
        playPercussion('hat', start + step * 0.9);
        playPercussion('hat', start + step * 2.45);
    }
    if (barBeat % 8 === 7 && groove.density > 0.65) {
        playPercussion('openHat', start + step * 2.6);
    }
    if (sectionBeat === 32 || sectionBeat === 48) {
        playPercussion('impact', start);
    }
}

function scheduleBassLine(profile, groove, barBeat, phrase, sectionBeat, start, step) {
    const isDrop = sectionBeat >= 32;
    const progression = getChordProgression(phrase);
    const transpose = progression[Math.floor(barBeat / 4) % progression.length];
    const pattern = isDrop
        ? [0, 0, 12, 7, 0, 5, 7, 12, 0, 0, 12, 7, 5, 0, 7, phrase % 2 === 0 ? 12 : 10]
        : [0, 0, 7, 0, 5, 0, 7, 10, 0, 12, 7, 5, 0, 5, 7, phrase % 2 === 0 ? 10 : 12];
    const note = pattern[barBeat % pattern.length];
    const octave = barBeat % 4 === 0 ? -12 : -5;
    const gain = groove.bassGain * (isDrop ? groove.dropLift : 1);
    playTone(noteFrequency(profile.bass, note + transpose + octave), step * (isDrop ? 1.9 : 2.4), 'sine', gain, start, { attack: 0.006, filterFrequency: isDrop ? 540 : 420, filterType: 'lowpass' });
    if (isDrop && barBeat % 2 === 0) {
        playTone(noteFrequency(profile.bass, note + transpose), step * 0.9, 'sawtooth', gain * 0.34, start + step * 1.75, { attack: 0.004, filterFrequency: 760, filterEndFrequency: 360, filterType: 'lowpass' });
    }
    if (barBeat % 4 === 3 && groove.density > 0.7) {
        playTone(noteFrequency(profile.bass, pattern[(barBeat + 1) % pattern.length] + transpose - 5), step * 0.9, 'triangle', groove.bassGain * 0.52, start + step * 2.85, { attack: 0.006, filterFrequency: 720, filterType: 'lowpass' });
    }
}

function getChordProgression(phrase) {
    return phrase % 2 === 0 ? [0, -5, -8, -3] : [0, -3, -7, -5];
}

function scheduleHarmony(profile, groove, barBeat, phrase, sectionBeat, start, step) {
    if (barBeat % 4 !== 0) {
        if (sectionBeat >= 32 && barBeat % 4 === 2) {
            const progression = getChordProgression(phrase);
            const transpose = progression[Math.floor(barBeat / 4) % progression.length] + 12;
            playSidechainChord(profile.bass, profile.chord, transpose, start, step, groove, profile.waveform);
        }
        return;
    }

    const progression = getChordProgression(phrase);
    const inversion = progression[Math.floor(barBeat / 4) % progression.length] + (phrase % 2 === 0 ? 12 : 7);
    profile.chord.forEach((note, index) => {
        const pan = index === 0 ? -0.18 : index === 1 ? 0.12 : 0.22;
        playLayeredTone(noteFrequency(profile.bass, note + inversion), step * 3.4, 'triangle', groove.chordGain, start + index * 0.018, {
            attack: 0.03,
            filterFrequency: groove.filter,
            filterEndFrequency: groove.filter * 0.55,
            spread: groove.spread,
            pan
        });
    });
}

function scheduleLead(profile, groove, barBeat, phrase, sectionBeat, start, step) {
    const isDrop = sectionBeat >= 32;
    const melodyOffset = phrase * 2 + (isDrop ? 1 : 0);
    const shouldPlay = barBeat % 2 === 0 || (groove.density > 0.8 && barBeat % 4 === 3) || (isDrop && barBeat % 4 === 1);
    if (!shouldPlay) {
        return;
    }

    const melodyIndex = (barBeat + melodyOffset) % profile.melody.length;
    const semitone = profile.melody[melodyIndex] + (phrase === 3 && barBeat > 8 ? 12 : 0) + (isDrop && barBeat > 7 ? 12 : 0);
    const when = start + (barBeat % 2 === 0 ? step * 0.45 : step * 2.4 + groove.swing);
    playLayeredTone(noteFrequency(profile.bass, semitone), step * (isDrop ? 1.08 : 1.35), profile.waveform, groove.leadGain * (isDrop ? 1.18 : 1), when, {
        attack: 0.01,
        filterFrequency: groove.filter * (isDrop ? 1.7 : 1.25),
        filterEndFrequency: groove.filter * 0.85,
        spread: groove.spread,
        pan: barBeat % 4 === 0 ? -0.16 : 0.16
    });

    if (barBeat % 8 === 6 || profile.beat === 'sparkle' || (isDrop && barBeat % 4 === 1)) {
        const scaleNote = profile.scale[(barBeat + phrase) % profile.scale.length];
        playTone(noteFrequency(profile.bass, scaleNote + 24), step * 0.95, 'sine', groove.leadGain * 0.72, start + step * 2.2, { attack: 0.004, pan: 0.22 });
    }
}

function scheduleArpeggio(profile, groove, barBeat, phrase, sectionBeat, start, step) {
    const isDrop = sectionBeat >= 32;
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (!isDrop && !isBuild && profile.beat !== 'sparkle' && profile.beat !== 'neon') {
        return;
    }

    const progression = getChordProgression(phrase);
    const transpose = progression[Math.floor(barBeat / 4) % progression.length];
    const arpeggio = [0, 7, 12, 19, 24, 19, 12, 7];
    const hits = isDrop ? 4 : 2;
    for (let index = 0; index < hits; index += 1) {
        const note = arpeggio[(barBeat + index + phrase) % arpeggio.length] + transpose;
        const pan = index % 2 === 0 ? -0.2 : 0.2;
        playPluck(noteFrequency(profile.bass, note), start + step * (0.35 + index * 0.75), groove.arpGain * (isDrop ? 1.18 : 0.82), profile.waveform, pan, groove.filter * (isDrop ? 1.9 : 1.35));
    }
}

function scheduleEarCandy(profile, groove, barBeat, phrase, sectionBeat, start, step) {
    if (barBeat === 15) {
        for (let index = 0; index < 4; index += 1) {
            const note = profile.scale[(index + phrase) % profile.scale.length] + 24;
            playTone(noteFrequency(profile.bass, note), step * 0.7, 'sine', groove.leadGain * 0.42, start + step * (index * 0.72), { attack: 0.004, pan: index % 2 === 0 ? -0.22 : 0.22 });
        }
    }

    if (sectionBeat >= 28 && sectionBeat < 32) {
        const riseIndex = sectionBeat - 28;
        playNoise(step * (1.6 + riseIndex * 0.35), 0.012 + riseIndex * 0.004, start + step * 1.2, 'highpass', 2600 + riseIndex * 950);
        playTone(noteFrequency(profile.bass, 24 + riseIndex * 2), step * 0.75, 'sine', groove.leadGain * 0.35, start + step * 2.4, { attack: 0.004, pan: riseIndex % 2 === 0 ? -0.2 : 0.2 });
    }

    if ((profile.beat === 'drive' || profile.beat === 'neon') && barBeat % 8 === 3) {
        playNoise(step * 1.4, 0.014, start + step * 2.1, 'bandpass', 2400);
    }

    if (sectionBeat === 31 || sectionBeat === 63) {
        playNoise(step * 2.2, 0.026, start + step * 1.4, 'highpass', 5200);
    }
}

function startMusicForLevel(force = false) {
    state.audio.routingBus = 'music';
    const context = ensureAudio();
    if (!context || !state.currentLevelId) {
        return;
    }

    const profile = getAudioProfile();
    const beatMs = Math.round(60000 / profile.tempo);
    if (!force && state.audio.musicTimer && state.audio.currentLevelId === state.currentLevelId) {
        return;
    }

    stopMusic();
    state.audio.currentLevelId = state.currentLevelId;
    state.audio.beat = 0;
    state.audio.nextBeatTime = context.currentTime + 0.06;
    scheduleMusicBeat();
    state.audio.musicTimer = window.setInterval(() => {
        if (!state.paused && state.runStarted && state.physics.alive && !state.levelCompleted) {
            while (state.audio.nextBeatTime < context.currentTime + 0.18) {
                scheduleMusicBeat();
            }
        }
    }, Math.min(50, Math.max(25, beatMs / 8)));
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

function applyPlayerColor(color) {
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '#22d3ee';
    state.realtime.color = safeColor;
    sessionStorage.setItem('immersive-player-color', safeColor);
    const threeColor = new THREE.Color(safeColor);
    if (state.playerBody?.material) {
        state.playerBody.material.emissive?.copy(threeColor);
    }
    if (state.playerCore?.material) {
        state.playerCore.material.color?.copy(threeColor);
        state.playerCore.material.emissive?.copy(threeColor);
    }
}

function trimLabel(value) {
    const label = String(value || 'Invite').trim();
    return label.length <= 18 ? label : `${label.slice(0, 17)}...`;
}

function getOnlinePlayers() {
    const players = [{
        connectionId: state.realtime.connection?.connectionId || 'local',
        playerName: getPlayerName(),
        levelId: state.currentLevelId || '',
        x: state.physics.x,
        y: state.physics.y,
        rotation: state.playerRotationZ,
        isAlive: state.physics.alive,
        isPaused: state.paused || !state.runStarted,
        isLevelComplete: state.levelCompleted,
        mode: state.mode,
        progress: state.progress,
        attempts: state.attempts,
        color: state.realtime.color,
        isLocal: true
    }];

    for (const remote of state.remotePlayers.values()) {
        players.push({ ...remote.presence, isLocal: false });
    }

    return players.sort((left, right) => (right.progress || 0) - (left.progress || 0));
}

function registerEvents() {
    state.resizeHandler = () => handleResize();
    state.pointerHandler = event => {
        if (event.pointerType === 'mouse' && event.button !== 0) {
            return;
        }

        event.preventDefault();
        state.input.pointerPressed = true;
        state.input.activePointerId = event.pointerId;
        performPrimaryAction();
    };
    state.pointerReleaseHandler = event => {
        if (state.input.activePointerId !== null && event.pointerId !== state.input.activePointerId) {
            return;
        }

        state.input.pointerPressed = false;
        state.input.activePointerId = null;
        state.input.jumpConsumed = false;
    };
    state.keyDownHandler = event => {
        if (isEditableTarget(event.target)) {
            return;
        }

        if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
            state.input.keyboardPressed = true;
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
    };
    state.keyUpHandler = event => {
        if (isEditableTarget(event.target)) {
            return;
        }

        if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
            state.input.keyboardPressed = false;
            state.input.jumpConsumed = false;
            event.preventDefault();
        }
    };
    state.fullscreenHandler = () => {
        state.dotNet?.invokeMethodAsync('OnFullscreenChanged', Boolean(document.fullscreenElement));
    };

    window.addEventListener('resize', state.resizeHandler);
    window.addEventListener('keydown', state.keyDownHandler);
    window.addEventListener('keyup', state.keyUpHandler);
    window.addEventListener('pointerup', state.pointerReleaseHandler);
    window.addEventListener('pointercancel', state.pointerReleaseHandler);
    document.addEventListener('fullscreenchange', state.fullscreenHandler);
    state.container.addEventListener('pointerdown', state.pointerHandler, { passive: false });
}

function isEditableTarget(target) {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

async function restoreSession() {
    try {
        state.token = sessionStorage.getItem('immersive-token');
        const profile = sessionStorage.getItem('immersive-profile');
        state.profile = profile ? JSON.parse(profile) : null;
    } catch {
        state.token = null;
        state.profile = null;
    }
    restoreEconomy();
}

function restoreEconomy() {
    try {
        const saved = JSON.parse(localStorage.getItem('immersive-economy') || '{}');
        state.economy.bigCoinsByLevel = saved.bigCoinsByLevel && typeof saved.bigCoinsByLevel === 'object' ? saved.bigCoinsByLevel : {};
        const ownedColors = Array.isArray(saved.ownedColors) ? saved.ownedColors : [DEFAULT_CUBE_COLOR];
        state.economy.ownedColors = new Set(ownedColors.filter(isShopColor));
        state.economy.ownedColors.add(DEFAULT_CUBE_COLOR);
        const selectedColor = isShopColor(saved.selectedColor) && state.economy.ownedColors.has(saved.selectedColor) ? saved.selectedColor : DEFAULT_CUBE_COLOR;
        applyPlayerColor(selectedColor);
    } catch {
        state.economy.bigCoinsByLevel = {};
        state.economy.ownedColors = new Set([DEFAULT_CUBE_COLOR]);
        applyPlayerColor(DEFAULT_CUBE_COLOR);
    }
    updateTotalBigCoins();
}

function restoreGameSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
        state.audio.enabled = saved.soundEnabled !== false;
        state.audio.musicVolume = clampUnit(saved.musicVolume, 0.62);
        state.audio.sfxVolume = clampUnit(saved.sfxVolume, 0.82);
        state.settings.quality = ['performance', 'balanced', 'high'].includes(saved.quality) ? saved.quality : 'balanced';
        state.settings.reducedEffects = saved.reducedEffects === true;
    } catch {
        state.audio.enabled = true;
        state.audio.musicVolume = 0.62;
        state.audio.sfxVolume = 0.82;
        state.settings.quality = 'balanced';
        state.settings.reducedEffects = false;
    }
}

function saveGameSettings() {
    try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
            soundEnabled: state.audio.enabled,
            musicVolume: state.audio.musicVolume,
            sfxVolume: state.audio.sfxVolume,
            quality: state.settings.quality,
            reducedEffects: state.settings.reducedEffects
        }));
    } catch {
    }
}

function getSettingsSnapshot() {
    return {
        soundEnabled: state.audio.enabled,
        musicVolume: Math.round(state.audio.musicVolume * 100),
        sfxVolume: Math.round(state.audio.sfxVolume * 100),
        quality: state.settings.quality,
        reducedEffects: state.settings.reducedEffects,
        isFullscreen: Boolean(document.fullscreenElement)
    };
}

export function getGameSettings() {
    return getSettingsSnapshot();
}

function clampUnit(value, fallback = 0) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback;
}

function applyRendererQuality() {
    if (!state.renderer) {
        return;
    }
    const ratioCap = state.settings.quality === 'high' ? 2 : state.settings.quality === 'performance' ? 1 : 1.5;
    state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratioCap));
    state.renderer.shadowMap.enabled = state.settings.quality !== 'performance';
}

function saveEconomy() {
    updateTotalBigCoins();
    localStorage.setItem('immersive-economy', JSON.stringify({
        bigCoinsByLevel: state.economy.bigCoinsByLevel,
        ownedColors: [...state.economy.ownedColors],
        selectedColor: state.realtime.color
    }));
}

function updateTotalBigCoins() {
    state.economy.totalBigCoins = Object.values(state.economy.bigCoinsByLevel).reduce((total, coins) => {
        return total + Math.min(BIG_COIN_COUNT_PER_LEVEL, Array.isArray(coins) ? new Set(coins.map(String)).size : 0);
    }, 0);
}

function isShopColor(color) {
    return COLOR_SHOP.some(item => item.color.toLowerCase() === String(color || '').toLowerCase());
}

function getCollectedBigCoinSet(levelId) {
    const coins = state.economy.bigCoinsByLevel[levelId || ''] || [];
    return new Set(Array.isArray(coins) ? coins.map(String) : []);
}

function getEconomyBalance() {
    const spent = COLOR_SHOP.reduce((total, item) => total + (state.economy.ownedColors.has(item.color) ? item.price : 0), 0);
    return Math.max(0, state.economy.totalBigCoins - spent);
}

function getEconomyState() {
    const balance = getEconomyBalance();
    return {
        totalBigCoins: state.economy.totalBigCoins,
        currentLevelBigCoins: getCollectedBigCoinSet(state.currentLevelId).size,
        maxBigCoinsPerLevel: BIG_COIN_COUNT_PER_LEVEL,
        balance,
        shop: COLOR_SHOP.map(item => ({
            ...item,
            owned: state.economy.ownedColors.has(item.color),
            selected: state.realtime.color.toLowerCase() === item.color.toLowerCase(),
            affordable: balance >= item.price
        }))
    };
}

export async function refreshGameData() {
    await loadLevelIndex();
    if (!state.currentLevelId && state.levels.length > 0) {
        state.currentLevelId = state.levels[0].id;
    }
    if (state.currentLevelId) {
        await loadLevel(state.currentLevelId, false);
    }
    await sendState();
}

async function loadLevelIndex() {
    const response = await fetch(`${API_BASE}/levels`, { headers: createAuthHeaders() });
    if (!response.ok) {
        state.message = 'Impossible de charger les niveaux.';
        return;
    }

    const levels = await response.json();
    state.levels = Array.isArray(levels) ? levels : [];
}

export async function loadLevel(levelId, resetAttempts = true) {
    if (!levelId) {
        return;
    }

    const response = await fetch(`${API_BASE}/levels/${levelId}`, { headers: createAuthHeaders() });
    if (!response.ok) {
        state.message = 'Niveau introuvable.';
        await sendState();
        return;
    }

    state.currentLevel = await response.json();
    state.currentLevelId = state.currentLevel.metadata.id;
    if (resetAttempts) {
        state.attempts = 0;
    }
    rebuildLevel();
    await loadLeaderboard();
    resetRun(false, false);
    await joinRealtimeLevel(true);
    state.message = `${state.currentLevel.metadata.name} charge.`;
    await sendState();
}

async function loadLeaderboard() {
    if (!state.currentLevelId) {
        state.leaderboard = [];
        return;
    }

    const response = await fetch(`${API_BASE}/scores/level/${state.currentLevelId}`, { headers: createAuthHeaders() });
    state.leaderboard = response.ok ? await response.json() : [];
}

function rebuildLevel() {
    for (const mesh of state.levelMeshes) {
        state.scene.remove(mesh);
        disposeMesh(mesh);
    }

    state.levelMeshes = [];
    state.levelObjects = [];
    state.editor.objectCount = 0;
    state.finishGate = null;

    if (!state.currentLevel?.objects) {
        return;
    }

    const sortedObjects = [...state.currentLevel.objects].sort((left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0));
    for (const object of sortedObjects) {
        const mesh = buildMeshForObject(object);
        if (!mesh) {
            continue;
        }

        state.scene.add(mesh);
        state.levelMeshes.push(mesh);
        state.levelObjects.push({ data: object, mesh, bounds: computeBounds(object) });
    }

    addDurationExtensionGround();
    addDurationExtensionGameplay();
    addBigCoinsForLevel();
    addThemeScenery();
    addFinishGate();
    state.editor.objectCount = state.levelObjects.length;
}

function getLevelPlayLength() {
    const authoredLength = Math.max(Number(state.currentLevel?.metadata?.length) || 0, computeLevelLength());
    const minLength = WORLD.runSpeed * getLevelTargetDurationSeconds();
    const maxLength = WORLD.runSpeed * LEVEL_DURATION.maxSeconds;
    return Math.min(Math.max(authoredLength, minLength), maxLength);
}

function getLevelTargetDurationSeconds() {
    const difficulty = Math.max(1, Math.min(10, Number(state.currentLevel?.metadata?.difficulty) || 1));
    return Math.max(LEVEL_DURATION.minSeconds, Math.min(60, 27 + difficulty * 3.3));
}

function addDurationExtensionGround() {
    const levelLength = getLevelPlayLength();
    const groundEnd = getAuthoredGroundEnd();
    if (levelLength <= groundEnd + 4) {
        return;
    }

    const profile = getVisualProfile();
    const pits = getGeneratedPits(levelLength);
    let cursor = groundEnd;
    let segmentIndex = 0;

    for (const pit of pits) {
        addExtensionGroundSegment(segmentIndex, cursor, pit.x - cursor, profile.horizon);
        addGeneratedLevelObject({ id: `duration-pit-${segmentIndex}-marker`, type: 'Decoration', x: pit.x - 1.6, y: 2.45, width: 1.2, height: 1.2, rotation: 45, color: '#fbbf24', solid: false, payload: 'warning', zIndex: -1 });
        cursor = pit.x + pit.width;
        segmentIndex += 1;
    }

    addExtensionGroundSegment(segmentIndex, cursor, levelLength + WORLD.levelPadding - cursor, profile.horizon);
}

function addExtensionGroundSegment(index, x, width, color) {
    if (width <= 0.5) {
        return;
    }

    const object = {
        id: `duration-extension-ground-${index}`,
        type: 'Block',
        x,
        y: -1,
        width,
        height: 2,
        rotation: 0,
        color,
        solid: true,
        payload: '',
        zIndex: -2
    };
    const mesh = buildMeshForObject(object);
    if (!mesh) {
        return;
    }

    state.scene.add(mesh);
    state.levelMeshes.push(mesh);
    state.levelObjects.push({ data: object, mesh, bounds: computeBounds(object) });
}

function addDurationExtensionGameplay() {
    const levelLength = getLevelPlayLength();
    const startX = Math.max(getAuthoredGroundEnd() + 8, computeLevelLength() + 2);
    const endX = levelLength - 14;
    if (endX <= startX + 12) {
        return;
    }

    const profile = getVisualProfile();
    const difficulty = Math.max(1, Math.min(10, Number(state.currentLevel?.metadata?.difficulty) || 1));
    const seed = hashText(state.currentLevel?.metadata?.id || state.currentLevelId || 'level');
    const spacing = difficulty <= 3 ? 23 - difficulty * 1.5 : Math.max(11.5, 18 - difficulty * 0.55);
    const pits = getGeneratedPits(levelLength);
    let sequence = 0;

    let lastPattern = -1;
    for (let x = startX; x < endX; x += spacing) {
        const challengeEnd = Math.min(endX, x + spacing);
        if (!overlapsPit(x, challengeEnd, pits)) {
            const isBreather = sequence > 0 && sequence % (difficulty >= 7 ? 4 : 3) === 0;
            lastPattern = addGeneratedChallenge(sequence, x, challengeEnd, difficulty, profile, seed, lastPattern, isBreather);
        }
        sequence += 1;
    }

    pits.forEach((pit, index) => addGeneratedPitChallenge(index, pit, difficulty, profile));
}

function getGeneratedPits(levelLength) {
    const difficulty = Math.max(1, Math.min(10, Number(state.currentLevel?.metadata?.difficulty) || 1));
    const groundEnd = getAuthoredGroundEnd();
    const startX = Math.max(groundEnd + 22, computeLevelLength() + 16);
    const endX = levelLength - 22;
    const available = endX - startX;
    if (available < 55) {
        return [];
    }

    const seed = hashText(state.currentLevel?.metadata?.id || state.currentLevelId || 'level');
    const pitWidth = difficulty <= 2 ? 1.85 : difficulty <= 3 ? 2.15 : difficulty <= 6 ? 2.65 : 3.05;
    const desiredCount = difficulty <= 3 ? 2 : difficulty <= 6 ? 3 : 4;
    const count = Math.max(1, Math.min(desiredCount, Math.floor(available / 44)));
    const interval = available / (count + 1);

    return Array.from({ length: count }, (_, index) => {
        const wiggle = (((seed >> (index * 3)) & 7) - 3) * 0.45;
        return {
            x: Math.round((startX + interval * (index + 1) + wiggle) * 10) / 10,
            width: pitWidth
        };
    });
}

function overlapsPit(startX, endX, pits) {
    return pits.some(pit => startX < pit.x + pit.width + 4 && endX > pit.x - 4);
}

function addGeneratedPitChallenge(index, pit, difficulty, profile) {
    const baseId = `duration-pit-${index}`;
    const platformColor = difficulty >= 7 ? profile.accent : profile.horizon;
    const gapCenter = pit.x + pit.width / 2;

    addGeneratedLevelObject({ id: `${baseId}-coin`, type: 'Coin', x: gapCenter - 0.4, y: difficulty <= 3 ? 3.6 : 4.15, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });

    if (difficulty <= 3) {
        addGeneratedLevelObject({ id: `${baseId}-step-after`, type: 'Block', x: pit.x + pit.width + 2.4, y: 0.45, width: 5.6, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        return;
    }

    addGeneratedLevelObject({ id: `${baseId}-step-before`, type: 'Block', x: pit.x - 5.3, y: 2.15, width: 3.8, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
    addGeneratedLevelObject({ id: `${baseId}-step-after`, type: 'Block', x: pit.x + pit.width + 1.8, y: difficulty <= 6 ? 2.85 : 3.25, width: 4.2, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });

    if (difficulty >= 7) {
        addGeneratedLevelObject({ id: `${baseId}-upper-coin`, type: 'Coin', x: pit.x + pit.width + 3.2, y: 4.65, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
    }
}

function addGeneratedChallenge(sequence, startX, endX, difficulty, profile, seed, lastPattern = -1, isBreather = false) {
    const width = Math.max(7, endX - startX);
    let pattern = Math.abs((seed * 31 + sequence * 17 + difficulty * 13) % 6);
    if (difficulty <= 2) {
        pattern = [0, 1, 4, 5][(sequence + seed) % 4];
    } else if (difficulty <= 3) {
        pattern = [0, 1, 2, 4, 5][(sequence + seed) % 5];
    }
    if (pattern === lastPattern) {
        pattern = (pattern + 1 + (seed % 3)) % 6;
    }
    if (isBreather) {
        pattern = 5;
    }
    const accent = sequence % 2 === 0 ? profile.accent : profile.secondary;
    const hazard = difficulty >= 7 ? '#fb7185' : '#ef4444';
    const platformColor = difficulty >= 7 ? profile.accent : profile.horizon;
    const baseId = `duration-${sequence}`;

    addGeneratedLevelObject({ id: `${baseId}-marker`, type: 'Decoration', x: startX + 1, y: 2.35, width: 1, height: 1, rotation: 45, color: accent, solid: false, payload: 'warning', zIndex: -1 });

    if (pattern === 0) {
        const spikeSize = difficulty <= 3 ? 1.08 : 1.25;
        const spikeX = difficulty <= 3 ? startX + 4.2 : startX + 2.4;
        addGeneratedLevelObject({ id: `${baseId}-spike-a`, type: 'Spike', x: spikeX, y: 1, width: spikeSize, height: spikeSize, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
        if (difficulty >= 4) {
            addGeneratedLevelObject({ id: `${baseId}-spike-b`, type: 'Spike', x: startX + 4.2, y: 1, width: 1.2, height: 1.2, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
        }
        addGeneratedLevelObject({ id: `${baseId}-coin-a`, type: 'Coin', x: startX + width * 0.55, y: 3.4, width: 0.8, height: 0.8, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
        return pattern;
    }

    if (pattern === 1) {
        const platformWidth = difficulty <= 3 ? Math.min(5.6, width - 7) : Math.min(4.4, width - 4);
        const spikeOffset = difficulty <= 3 ? 7.2 : difficulty <= 6 ? 5.6 : 4.4;
        addGeneratedLevelObject({ id: `${baseId}-platform`, type: 'Block', x: startX + 3, y: difficulty <= 3 ? 2.7 : 3, width: platformWidth, height: 0.75, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        addGeneratedLevelObject({ id: `${baseId}-spike`, type: 'Spike', x: startX + width - spikeOffset, y: 1, width: difficulty <= 3 ? 1.08 : 1.3, height: difficulty <= 3 ? 1.08 : 1.3, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
        addGeneratedLevelObject({ id: `${baseId}-coin-a`, type: 'Coin', x: startX + 3.4, y: 4.7, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
        addGeneratedLevelObject({ id: `${baseId}-coin-b`, type: 'Coin', x: startX + 5.1, y: 4.7, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
        return pattern;
    }

    if (pattern === 2) {
        addGeneratedLevelObject({ id: `${baseId}-pad`, type: 'Pad', x: startX + 2.3, y: 1, width: 1.65, height: 0.35, rotation: 0, color: '#22c55e', solid: false, payload: '{"boost":19}', zIndex: 3 });
        addGeneratedLevelObject({ id: `${baseId}-ring`, type: 'Ring', x: startX + Math.min(6, width * 0.48), y: 3.7, width: 1.25, height: 1.25, rotation: 0, color: '#fde047', solid: false, payload: '{"boost":18}', zIndex: 3 });
        addGeneratedLevelObject({ id: `${baseId}-landing`, type: 'Block', x: startX + width - 6.2, y: 2.55, width: difficulty <= 3 ? 5.6 : 4.4, height: 0.75, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        addGeneratedLevelObject({ id: `${baseId}-coin`, type: 'Coin', x: startX + width - 3.2, y: 4.1, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
        return pattern;
    }

    if (pattern === 3) {
        addGeneratedLevelObject({ id: `${baseId}-platform-a`, type: 'Block', x: startX + 1.6, y: 2.75, width: 3, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        addGeneratedLevelObject({ id: `${baseId}-platform-b`, type: 'Block', x: startX + width - 5, y: 3.45, width: 3.6, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        addGeneratedLevelObject({ id: `${baseId}-spike-a`, type: 'Spike', x: startX + 7.1, y: 1, width: 1.15, height: 1.15, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
        if (difficulty >= 6) {
            addGeneratedLevelObject({ id: `${baseId}-saw`, type: 'Saw', x: startX + width - 2.5, y: 4.35, width: 1.2, height: 1.2, rotation: 0, color: '#e5e7eb', solid: true, payload: '', zIndex: 3 });
        }
        return pattern;
    }

    if (pattern === 5) {
        addGeneratedLevelObject({ id: `${baseId}-stair-low`, type: 'Block', x: startX + 2.4, y: 2.05, width: difficulty <= 3 ? 5.2 : 4.2, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        addGeneratedLevelObject({ id: `${baseId}-stair-high`, type: 'Block', x: startX + Math.min(width - 6, 8.4), y: difficulty <= 3 ? 2.85 : 3.35, width: difficulty <= 3 ? 5 : 4, height: 0.65, rotation: 0, color: platformColor, solid: true, payload: '', zIndex: 1 });
        addGeneratedLevelObject({ id: `${baseId}-coin-low`, type: 'Coin', x: startX + 3.9, y: 3.2, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
        addGeneratedLevelObject({ id: `${baseId}-coin-high`, type: 'Coin', x: startX + Math.min(width - 4.2, 10.2), y: difficulty <= 3 ? 4.1 : 4.65, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
        if (difficulty >= 6) {
            addGeneratedLevelObject({ id: `${baseId}-spike`, type: 'Spike', x: startX + width - 3.5, y: 1, width: 1.15, height: 1.15, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
        }
        return pattern;
    }

    addGeneratedLevelObject({ id: `${baseId}-coin-a`, type: 'Coin', x: startX + 2.5, y: 3.2, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
    addGeneratedLevelObject({ id: `${baseId}-coin-b`, type: 'Coin', x: startX + 4.2, y: 3.9, width: 0.78, height: 0.78, rotation: 0, color: '#facc15', solid: false, payload: '', zIndex: 4 });
    addGeneratedLevelObject({ id: `${baseId}-spike`, type: 'Spike', x: startX + width - (difficulty <= 6 ? 6.2 : 4.8), y: 1, width: 1.35, height: 1.35, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
    if (difficulty >= 8) {
        addGeneratedLevelObject({ id: `${baseId}-spike-b`, type: 'Spike', x: startX + width - 3.25, y: 1, width: 1.2, height: 1.2, rotation: 0, color: hazard, solid: true, payload: '', zIndex: 2 });
    }
    return pattern;
}

function addGeneratedLevelObject(object) {
    const mesh = buildMeshForObject(object);
    if (!mesh) {
        return;
    }

    state.scene.add(mesh);
    state.levelMeshes.push(mesh);
    state.levelObjects.push({ data: object, mesh, bounds: computeBounds(object) });
}

function addBigCoinsForLevel() {
    const levelLength = getLevelPlayLength();
    const difficulty = Math.max(1, Math.min(10, Number(state.currentLevel?.metadata?.difficulty) || 1));
    const seed = hashText(state.currentLevel?.metadata?.id || state.currentLevelId || 'level');
    const collected = getCollectedBigCoinSet(state.currentLevelId);

    [0.28, 0.58, 0.84].forEach((ratio, index) => {
        const offset = (((seed >>> (index * 4)) % 9) - 4) * 0.75;
        const object = {
            id: `big-coin-${index + 1}`,
            type: 'Coin',
            x: Math.max(12, Math.min(levelLength - 18, levelLength * ratio + offset)),
            y: getBigCoinY(index, difficulty, seed),
            width: 1.45,
            height: 1.45,
            rotation: 0,
            color: '#fbbf24',
            solid: false,
            payload: JSON.stringify({ bigCoin: true, index: index + 1 }),
            zIndex: 5
        };
        const mesh = buildMeshForObject(object);
        if (!mesh) {
            return;
        }

        mesh.visible = !collected.has(String(index + 1));
        state.scene.add(mesh);
        state.levelMeshes.push(mesh);
        state.levelObjects.push({ data: object, mesh, bounds: computeBounds(object) });
    });
}

function getBigCoinY(index, difficulty, seed) {
    if (difficulty <= 3) {
        return [2.55, 3.45, 3.05][index];
    }

    if (difficulty <= 6) {
        return [3.4, 4.35, 3.9][(index + seed) % 3];
    }

    return [4.2, 5.05, 3.7][(index + seed) % 3];
}

function hashText(text) {
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
        hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    }
    return hash;
}

function getAuthoredGroundEnd() {
    const groundBlocks = state.currentLevel.objects
        .filter(object => object.type === 'Block' && object.solid !== false && Math.abs(object.y + object.height - WORLD.groundTop) <= 0.25 && object.x >= -1)
        .sort((left, right) => left.x - right.x);

    let groundEnd = 0;
    for (const object of groundBlocks) {
        if (object.x > groundEnd + 1.5) {
            continue;
        }
        groundEnd = Math.max(groundEnd, object.x + object.width);
    }

    return Math.max(groundEnd, computeLevelLength() - WORLD.levelPadding);
}

function addThemeScenery() {
    const profile = getVisualProfile();
    state.scene.fog = new THREE.FogExp2(profile.fog, 0.018);
    const levelLength = getLevelPlayLength();
    const group = new THREE.Group();
    group.userData = { type: 'ThemeScenery', kind: profile.kind };

    const skyMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.sky), transparent: true, opacity: 0.34, depthWrite: false });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(levelLength + 60, 22), skyMaterial);
    sky.position.set(levelLength / 2, 5.6, -9.5);
    group.add(sky);

    const horizonMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.horizon), transparent: true, opacity: 0.28, depthWrite: false });
    const horizon = new THREE.Mesh(new THREE.PlaneGeometry(levelLength + 60, 4.5), horizonMaterial);
    horizon.position.set(levelLength / 2, -0.35, -8.8);
    group.add(horizon);

    const accentLine = createLineMesh(-8, levelLength + 12, 0.08, new THREE.Color(profile.accent), 0.42, -3.2);
    group.add(accentLine);

    const sceneryCount = state.settings.quality === 'high' ? 16 : state.settings.quality === 'performance' ? 7 : 12;
    for (let index = 0; index < sceneryCount; index += 1) {
        const x = 4 + index * (levelLength / Math.max(1, sceneryCount - 1));
        group.add(createSceneryElement(profile, x, index));
    }

    state.scene.add(group);
    state.levelMeshes.push(group);
}

function createLineMesh(startX, endX, y, color, opacity, z = -2.6) {
    const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(startX, y, z),
        new THREE.Vector3(endX, y, z)
    ]);
    return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

function createSceneryElement(profile, x, index) {
    const group = new THREE.Group();
    const accent = new THREE.Color(index % 2 === 0 ? profile.accent : profile.secondary);
    const muted = new THREE.Color(profile.horizon);
    const baseY = 1.2 + (index % 3) * 0.35;
    group.position.set(x, 0, -5.6 - (index % 4) * 0.45);
    group.userData = { kind: 'SceneryElement', pulse: 0.25 + (index % 4) * 0.08, spin: index % 2 === 0 ? 0.12 : -0.08 };

    if (profile.kind === 'garden' || profile.kind === 'forest') {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 2 + (index % 3) * 0.45, 8), new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.65 }));
        stem.position.y = baseY;
        const bloomGeometry = profile.kind === 'forest' ? new THREE.ConeGeometry(0.7 + (index % 3) * 0.08, 1.4, 5) : new THREE.IcosahedronGeometry(0.45 + (index % 3) * 0.1, 0);
        const bloom = new THREE.Mesh(bloomGeometry, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.72 }));
        bloom.position.y = baseY + 1.15;
        group.add(stem, bloom);
    } else if (profile.kind === 'circuit' || profile.kind === 'metro') {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2 + (index % 3) * 0.55, 0.18), new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.55 }));
        tower.position.y = baseY;
        const node = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.035, 8, 24), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9 }));
        node.position.y = baseY + 1.2;
        const wire = createLineMesh(-0.8, 0.8, baseY + 1.65, accent, 0.5, 0);
        group.add(tower, node, wire);
    } else if (profile.kind === 'crystal' || profile.kind === 'frost') {
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.45 + (index % 3) * 0.08, 2.1 + (index % 4) * 0.35, 5), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.58 }));
        shard.position.y = baseY + 0.65;
        shard.rotation.z = (index % 3 - 1) * 0.18;
        group.add(shard);
    } else if (profile.kind === 'sunrise') {
        const sun = new THREE.Mesh(new THREE.CircleGeometry(0.55 + (index % 4) * 0.08, 32), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.58, depthWrite: false }));
        sun.position.y = 3.2 + Math.sin(index) * 0.55;
        const cloud = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 0.1), new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.38 }));
        cloud.position.y = 2.5 + (index % 2) * 0.65;
        group.add(sun, cloud);
    } else if (profile.kind === 'coast') {
        const wave = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.035, 8, 36, Math.PI), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.65 }));
        wave.position.y = 1.3 + (index % 3) * 0.28;
        wave.rotation.z = Math.PI;
        const comet = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.2, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.secondary), transparent: true, opacity: 0.52 }));
        comet.position.set(0.35, 3.8 + (index % 4) * 0.35, 0);
        comet.rotation.z = -1.05;
        group.add(wave, comet);
    } else if (profile.kind === 'orbit') {
        const planet = new THREE.Mesh(new THREE.CircleGeometry(0.5 + (index % 3) * 0.12, 32), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.62, depthWrite: false }));
        planet.position.y = 2.2 + (index % 5) * 0.45;
        const orbit = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.018, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.secondary), transparent: true, opacity: 0.38 }));
        orbit.position.y = planet.position.y;
        orbit.rotation.z = 0.35;
        group.add(planet, orbit);
    } else if (profile.kind === 'storm') {
        const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.9 + (index % 3) * 0.25, 0.08), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.68 }));
        bolt.position.y = 2.6 + (index % 4) * 0.28;
        bolt.rotation.z = index % 2 === 0 ? 0.45 : -0.45;
        const cloud = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.28, 0.08), new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.46 }));
        cloud.position.y = bolt.position.y + 0.8;
        group.add(bolt, cloud);
    } else if (profile.kind === 'volcanic') {
        const vent = new THREE.Mesh(new THREE.ConeGeometry(0.55 + (index % 3) * 0.12, 1.8 + (index % 3) * 0.28, 5), new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.66 }));
        vent.position.y = baseY + 0.4;
        const ember = new THREE.Mesh(new THREE.CircleGeometry(0.18 + (index % 2) * 0.06, 16), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8, depthWrite: false }));
        ember.position.y = vent.position.y + 1.15;
        group.add(vent, ember);
    } else {
        const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.58 + (index % 3) * 0.08), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.64, wireframe: index % 2 === 0 }));
        diamond.position.y = 2.2 + (index % 4) * 0.45;
        group.add(diamond);
    }

    return group;
}

function addFinishGate() {
    const levelLength = getLevelPlayLength();
    const themeColor = new THREE.Color(getAudioProfile().accent);
    const group = new THREE.Group();

    const postGeometry = new THREE.BoxGeometry(0.35, 5.2, 0.8);
    const postMaterial = new THREE.MeshStandardMaterial({ color: themeColor, emissive: themeColor, emissiveIntensity: 0.75, metalness: 0.25, roughness: 0.25 });
    const leftPost = new THREE.Mesh(postGeometry, postMaterial.clone());
    const rightPost = new THREE.Mesh(postGeometry, postMaterial.clone());
    leftPost.position.set(levelLength, 2.4, 0);
    rightPost.position.set(levelLength + 2.2, 2.4, 0);

    const bannerGeometry = new THREE.BoxGeometry(2.8, 0.35, 0.7);
    const bannerMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: themeColor, emissiveIntensity: 0.45 });
    const banner = new THREE.Mesh(bannerGeometry, bannerMaterial);
    banner.position.set(levelLength + 1.1, 4.8, 0);

    const ringGeometry = new THREE.TorusGeometry(1.05, 0.08, 12, 48);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: themeColor, transparent: true, opacity: 0.65 });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.position.set(levelLength + 1.1, 2.55, 0.05);

    group.add(leftPost, rightPost, banner, ring);
    group.userData = { type: 'FinishGate' };
    state.scene.add(group);
    state.finishGate = group;
    state.levelMeshes.push(group);
}

function buildMeshForObject(object) {
    const color = new THREE.Color(object.color || '#38bdf8');
    const profile = getVisualProfile();
    let geometry;
    let material;
    let mesh;

    switch (object.type) {
        case 'Block':
            geometry = new THREE.BoxGeometry(object.width, object.height, 1.2);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.24, metalness: 0.28, roughness: 0.38 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            addBlockDepth(mesh, object, color, profile);
            addObjectAccent(mesh, object, color, profile);
            break;
        case 'Spike':
            geometry = createSpikeGeometry(object.width, object.height);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.48, metalness: 0.18, roughness: 0.28 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            addSpikeFace(mesh, object, color);
            addHazardGlow(mesh, object, color);
            break;
        case 'Saw':
            geometry = new THREE.CylinderGeometry(object.width * 0.45, object.width * 0.45, 0.45, 20, 1, false);
            material = new THREE.MeshStandardMaterial({ color, emissive: 0xffffff, emissiveIntensity: 0.15, metalness: 0.85, roughness: 0.22 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.rotation.x = Math.PI / 2;
            addHazardGlow(mesh, object, color);
            break;
        case 'Pad':
            geometry = new THREE.BoxGeometry(object.width, object.height, 1);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.85, metalness: 0.35, roughness: 0.2 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.userData.pulse = 0.5;
            break;
        case 'Ring':
            geometry = new THREE.TorusGeometry(object.width * 0.45, 0.12, 12, 40);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.25, metalness: 0.2, roughness: 0.18 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.userData.pulse = 0.8;
            break;
        case 'Portal':
            geometry = new THREE.TorusGeometry(object.width * 0.4, 0.18, 16, 60);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.55, transparent: true, opacity: 0.92, metalness: 0.2, roughness: 0.14 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.scale.y = object.height / Math.max(object.width, 0.01);
            mesh.userData.pulse = 1;
            break;
        case 'Coin':
            geometry = new THREE.CylinderGeometry(object.width * 0.5, object.width * 0.5, isBigCoin(object) ? 0.42 : 0.28, 32);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: isBigCoin(object) ? 1.85 : 1.2, metalness: 0.75, roughness: 0.22 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.rotation.x = Math.PI / 2;
            mesh.userData.pulse = isBigCoin(object) ? 1.15 : 0.65;
            if (isBigCoin(object)) {
                addBigCoinGlow(mesh, object, color);
            }
            break;
        case 'Decoration':
            mesh = buildDecorationMesh(object, color, profile);
            break;
        default:
            return null;
    }

    mesh.position.set(object.x + object.width / 2, object.y + object.height / 2, 0);
    mesh.rotation.z += THREE.MathUtils.degToRad(object.rotation || 0);
    mesh.userData = { ...mesh.userData, type: object.type, id: object.id };
    return mesh;
}

function addBigCoinGlow(mesh, object, color) {
    const ring = new THREE.Mesh(
        new THREE.TorusGeometry(object.width * 0.58, 0.045, 10, 40),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    mesh.add(ring);
}

function addBlockDepth(mesh, object, color, profile) {
    const top = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, object.width - 0.08), 0.1, 1.24),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.accent).lerp(color, 0.35), transparent: true, opacity: 0.42 })
    );
    top.position.y = object.height / 2 + 0.055;

    const side = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, object.width - 0.12), Math.max(0.08, object.height * 0.28), 1.28),
        new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.58), transparent: true, opacity: 0.46 })
    );
    side.position.y = -object.height * 0.34;
    side.position.z = 0.04;
    mesh.add(side, top);
}

function createSpikeGeometry(width, height) {
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const halfDepth = 0.58;
    const vertices = new Float32Array([
        -halfWidth, -halfHeight, halfDepth,
        halfWidth, -halfHeight, halfDepth,
        0, halfHeight, halfDepth,
        -halfWidth, -halfHeight, -halfDepth,
        halfWidth, -halfHeight, -halfDepth,
        0, halfHeight, -halfDepth
    ]);
    const indices = [
        0, 1, 2,
        5, 4, 3,
        0, 3, 4,
        0, 4, 1,
        1, 4, 5,
        1, 5, 2,
        2, 5, 3,
        2, 3, 0
    ];

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

function addSpikeFace(mesh, object, color) {
    const face = new THREE.Mesh(
        createSpikeGeometry(object.width * 0.68, object.height * 0.68),
        new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), 0.38), transparent: true, opacity: 0.34 })
    );
    face.position.set(0, -object.height * 0.04, 0.61);
    const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(createSpikeGeometry(object.width * 1.01, object.height * 1.01)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22 })
    );
    edge.position.z = 0.02;
    mesh.add(face);
    mesh.add(edge);
}

function addObjectAccent(mesh, object, color, profile) {
    if (object.height > 1.1) {
        const edge = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(0.08, object.width - 0.18), 0.08, 1.26),
            new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.accent), transparent: true, opacity: 0.36 })
        );
        edge.position.y = object.height / 2 - 0.08;
        mesh.add(edge);
    }

    const inset = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, object.width * 0.82), Math.max(0.06, object.height * 0.16), 1.28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2 })
    );
    inset.position.y = -object.height * 0.18;
    mesh.add(inset);
}

function addHazardGlow(mesh, object, color) {
    const glow = new THREE.Mesh(
        new THREE.CircleGeometry(Math.max(object.width, object.height) * 0.52, 24),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false })
    );
    glow.position.z = -0.72;
    mesh.add(glow);
}

function buildDecorationMesh(object, color, profile) {
    let geometry;
    if (profile.kind === 'garden') {
        geometry = object.payload?.includes('flower') ? new THREE.IcosahedronGeometry(object.width * 0.45, 1) : new THREE.TetrahedronGeometry(object.width * 0.5, 0);
    } else if (profile.kind === 'circuit') {
        geometry = new THREE.TorusKnotGeometry(object.width * 0.28, 0.055, 48, 8);
    } else if (profile.kind === 'coast') {
        geometry = object.payload?.includes('comet') ? new THREE.ConeGeometry(object.width * 0.22, object.height, 12) : new THREE.OctahedronGeometry(object.width * 0.48, 1);
    } else if (profile.kind === 'sunrise') {
        geometry = object.payload?.includes('sun') ? new THREE.CircleGeometry(object.width * 0.45, 32) : new THREE.OctahedronGeometry(object.width * 0.42, 0);
    } else if (profile.kind === 'crystal') {
        geometry = new THREE.ConeGeometry(object.width * 0.42, object.height * 1.1, 5);
    } else {
        geometry = new THREE.OctahedronGeometry(object.width * 0.5, 1);
    }

    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.58, wireframe: profile.kind === 'circuit' || object.payload?.includes('warning') });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.pulse = 0.35;
    return mesh;
}

function computeBounds(object) {
    const bounds = {
        left: object.x,
        right: object.x + object.width,
        bottom: object.y,
        top: object.y + object.height
    };
    if (object.type === 'Spike') {
        const inset = object.width * 0.18;
        bounds.left += inset;
        bounds.right -= inset;
        bounds.top -= object.height * 0.08;
    } else if (object.type === 'Saw') {
        const inset = object.width * 0.1;
        bounds.left += inset;
        bounds.right -= inset;
        bounds.bottom += inset;
        bounds.top -= inset;
    }
    return bounds;
}

function resetRun(resetAttempts = true, startImmediately = false) {
    if (resetAttempts) {
        state.attempts += 1;
    }

    state.runStarted = startImmediately;
    state.levelCompleted = false;
    state.progress = 0;
    state.paused = false;
    state.physics.x = WORLD.startX;
    state.physics.y = WORLD.groundTop + state.physics.height / 2;
    state.physics.width = WORLD.playerSize;
    state.physics.height = WORLD.playerSize;
    state.physics.velocityY = 0;
    state.physics.grounded = true;
    state.physics.gravityDirection = 1;
    state.physics.speed = WORLD.runSpeed;
    state.physics.alive = true;
    state.physics.usedRings = new Set();
    state.physics.usedPads = new Set();
    state.physics.collectedCoins = new Set();
    state.physics.portalTouches = new Map();
    state.input.jumpConsumed = false;
    state.playerRotationZ = 0;
    state.message = startImmediately ? 'C est parti' : 'Touchez pour sauter';
    state.hudSync.lastProgress = -1;
    state.hudSync.lastSyncAt = 0;
    state.realtime.lastBroadcastAt = 0;
    if (state.player) {
        state.player.rotation.set(0, 0, 0);
        state.player.scale.set(1, 1, 1);
    }

    for (const object of state.levelObjects) {
        if (object.data.type === 'Coin') {
            object.mesh.visible = !isBigCoin(object.data) || !getCollectedBigCoinSet(state.currentLevelId).has(getBigCoinIndex(object.data));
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

function animate(timestamp) {
    if (!state.renderer || !state.scene || !state.camera) {
        return;
    }

    state.animationFrameId = window.requestAnimationFrame(animate);
    state.timer?.update(timestamp);
    const delta = Math.min(state.timer?.getDelta() ?? 0.016, 0.032);

    if (!state.paused && state.mode === 'play' && state.currentLevel && state.runStarted) {
        updateGameplay(delta);
    }

    updateDecorations(delta);
    updateRemotePlayers(delta);
    updateCamera(delta);
    state.renderer.render(state.scene, state.camera);
}

function updateGameplay(delta) {
    const physics = state.physics;
    if (!physics.alive) {
        return;
    }

    const previousY = physics.y;
    const previousX = physics.x;
    const previousBottom = physics.y - physics.height / 2;
    const previousTop = physics.y + physics.height / 2;

    physics.velocityY += WORLD.gravity * physics.gravityDirection * delta;
    physics.x += physics.speed * delta;
    physics.y += physics.velocityY * delta;
    physics.grounded = false;

    applyCollisions(previousBottom, previousTop);
    applyTriggers(previousX);
    checkOutOfBounds();
    syncPlayerTransform(delta);
    updateProgress();
    broadcastLocalPresence();
    maybeSyncHud();
    checkCompletion();
}

function applyCollisions(previousBottom, previousTop) {
    const playerBounds = getPlayerBounds();
    for (const object of state.levelObjects) {
        const { data, bounds } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        if (data.type === 'Spike' || data.type === 'Saw') {
            killPlayer('Collision fatale');
            return;
        }

        if (data.type !== 'Block' || data.solid === false) {
            continue;
        }

        const gravityDirection = state.physics.gravityDirection;
        const overlapX = Math.min(playerBounds.right, bounds.right) - Math.max(playerBounds.left, bounds.left);
        const overlapY = Math.min(playerBounds.top, bounds.top) - Math.max(playerBounds.bottom, bounds.bottom);

        if (overlapX <= 0 || overlapY <= 0) {
            continue;
        }

        if (gravityDirection === 1 && previousBottom >= bounds.top - 0.15 && state.physics.velocityY <= 0) {
            state.physics.y = bounds.top + state.physics.height / 2;
            state.physics.velocityY = 0;
            state.physics.grounded = true;
            state.input.jumpConsumed = false;
            triggerHeldJumpIfReady();
        } else if (gravityDirection === -1 && previousTop <= bounds.bottom + 0.15 && state.physics.velocityY >= 0) {
            state.physics.y = bounds.bottom - state.physics.height / 2;
            state.physics.velocityY = 0;
            state.physics.grounded = true;
            state.input.jumpConsumed = false;
            triggerHeldJumpIfReady();
        } else if (overlapY < overlapX) {
            if (playerBounds.left < bounds.left) {
                state.physics.x = bounds.left - state.physics.width / 2 - 0.01;
            } else {
                state.physics.x = bounds.right + state.physics.width / 2 + 0.01;
            }
            state.physics.velocityY = Math.min(state.physics.velocityY, 0);
        } else {
            killPlayer('Ecrasement');
            return;
        }
    }
}

function triggerHeldJumpIfReady() {
    if ((state.input.keyboardPressed || state.input.pointerPressed) && state.runStarted && state.physics.alive) {
        performJump();
    }
}

function applyTriggers(previousX) {
    const playerBounds = getPlayerBounds();
    for (const object of state.levelObjects) {
        const { data, bounds, mesh } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        if (data.type === 'Pad') {
            if (state.physics.usedPads.has(data.id)) {
                continue;
            }

            const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 3);
            state.physics.velocityY = boost * state.physics.gravityDirection;
            state.physics.usedPads.add(data.id);
            playSound('pad');
            spawnPulse(mesh.position, data.color || '#22c55e');
        } else if (data.type === 'Ring') {
            if (!state.physics.usedRings.has(data.id)) {
                const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 2);
                state.physics.velocityY = boost * state.physics.gravityDirection;
                state.physics.usedRings.add(data.id);
                playSound('ring');
                spawnPulse(mesh.position, data.color || '#fde047');
            }
        } else if (data.type === 'Portal') {
            const lastTouch = state.physics.portalTouches.get(data.id) ?? -1000;
            if (Math.abs(state.physics.x - previousX) < 0.02 || performance.now() - lastTouch < 350) {
                continue;
            }

            state.physics.portalTouches.set(data.id, performance.now());
            applyPortal(data, mesh.position);
        } else if (data.type === 'Coin') {
            if (!state.physics.collectedCoins.has(data.id)) {
                state.physics.collectedCoins.add(data.id);
                mesh.visible = false;
                if (isBigCoin(data)) {
                    collectBigCoin(data);
                    playSound('bigCoin');
                } else {
                    playSound('coin');
                }
                spawnPulse(mesh.position, data.color || '#facc15');
                sendState();
            }
        }
    }
}

function isBigCoin(object) {
    return parsePayload(object.payload).bigCoin === true;
}

function getBigCoinIndex(object) {
    return String(Math.max(1, Math.min(BIG_COIN_COUNT_PER_LEVEL, Number(parsePayload(object.payload).index) || 1)));
}

function collectBigCoin(object) {
    if (!state.currentLevelId) {
        return;
    }

    const index = getBigCoinIndex(object);
    const collected = getCollectedBigCoinSet(state.currentLevelId);
    if (collected.has(index)) {
        return;
    }

    collected.add(index);
    state.economy.bigCoinsByLevel[state.currentLevelId] = [...collected].sort();
    state.message = `Grosse piece ${collected.size}/${BIG_COIN_COUNT_PER_LEVEL} recuperee`;
    saveEconomy();
}

function applyPortal(object, position) {
    const payload = parsePayload(object.payload);
    const portalType = payload.portalType || 'GravityFlip';

    if (portalType === 'GravityFlip') {
        state.physics.gravityDirection *= -1;
        state.physics.velocityY = 0;
        playSound('portal');
        spawnPulse(position, object.color || '#38bdf8');
        state.message = 'Gravite inversee';
        return;
    }

    if (portalType === 'Speed') {
        state.physics.speed = payload.speed || WORLD.runSpeed * 1.35;
        playSound('portal');
        spawnPulse(position, object.color || '#a78bfa');
        state.message = 'Acceleration';
        return;
    }

    if (portalType === 'Size') {
        const size = payload.size || 0.8;
        state.physics.width = size;
        state.physics.height = size;
        state.player.scale.setScalar(size / WORLD.playerSize);
        playSound('portal');
        spawnPulse(position, object.color || '#f472b6');
        state.message = 'Taille modifiee';
    }
}

function checkOutOfBounds() {
    if (state.physics.y < -15 || state.physics.y > 20) {
        killPlayer('Chute hors limite');
    }
}

function updateProgress() {
    const levelLength = Math.max(getLevelPlayLength(), 1);
    state.progress = Math.min(100, Math.round((state.physics.x / levelLength) * 100));
}

function maybeSyncHud() {
    const now = performance.now();
    if (state.progress !== state.hudSync.lastProgress || now - state.hudSync.lastSyncAt > 600) {
        state.hudSync.lastProgress = state.progress;
        state.hudSync.lastSyncAt = now;
        sendState();
    }
}

function checkCompletion() {
    const levelLength = getLevelPlayLength();
    if (state.physics.x < levelLength) {
        return;
    }

    state.progress = 100;
    state.paused = true;
    state.levelCompleted = true;
    state.message = 'Arrivee franchie ! Niveau termine';
    playSound('win');
    stopMusic();
    spawnFinishCelebration();
    broadcastLocalPresence(true);
    submitScore();
    sendState();
}

async function submitScore() {
    const payload = {
        playerId: state.profile?.id || 'guest',
        playerName: state.profile?.displayName || 'Guest',
        levelId: state.currentLevel?.metadata?.id || 'unknown',
        levelName: state.currentLevel?.metadata?.name || 'Unknown',
        attempts: state.attempts,
        accuracy: Math.max(0, 100 - (state.attempts - 1) * 5),
        percentage: state.progress,
        stars: Math.max(1, state.currentLevel?.metadata?.difficulty || 1)
    };

    const response = await fetch(`${API_BASE}/scores`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...createAuthHeaders()
        },
        body: JSON.stringify(payload)
    });

    if (response.ok) {
        await loadLeaderboard();
    }
}

function killPlayer(message) {
    state.physics.alive = false;
    state.runStarted = false;
    state.paused = true;
    state.levelCompleted = false;
    state.message = message;
    playSound('death');
    stopMusic();
    spawnBurst(state.player.position.clone(), '#fb7185');
    broadcastLocalPresence(true);
    window.setTimeout(() => {
        sendState();
    }, 520);
}

function updateDecorations(delta) {
    if (state.finishGate) {
        const ring = state.finishGate.children[3];
        if (ring) {
            ring.rotation.z -= delta * 1.8;
            ring.scale.setScalar(1 + Math.sin(performance.now() / 180) * 0.035);
        }
    }

    if (state.stars) {
        state.stars.position.x -= delta * 1.5;
        if (state.stars.position.x < -20) {
            state.stars.position.x = 0;
        }
    }

    for (const object of state.levelObjects) {
        if (!object.mesh.visible) {
            continue;
        }

        if (object.data.type === 'Saw' || object.data.type === 'Coin' || object.data.type === 'Ring' || object.data.type === 'Portal') {
            object.mesh.rotation.z += delta * (object.data.type === 'Portal' ? -2.2 : 3.8);
        }

        if (object.mesh.userData?.pulse) {
            const pulse = 1 + Math.sin(performance.now() / 170 + object.mesh.position.x) * object.mesh.userData.pulse * 0.035;
            object.mesh.scale.set(pulse, pulse, pulse);
        }

        if (object.data.type === 'Decoration') {
            object.mesh.rotation.x += delta * 0.45;
            object.mesh.rotation.y += delta * 0.6;
        }
    }

    for (const mesh of state.levelMeshes) {
        if (mesh.userData?.type !== 'ThemeScenery') {
            continue;
        }

        for (const child of mesh.children) {
            if (!child.userData?.kind) {
                continue;
            }

            child.rotation.z += delta * child.userData.spin;
            const pulse = 1 + Math.sin(performance.now() / 360 + child.position.x) * child.userData.pulse * 0.08;
            child.scale.setScalar(pulse);
        }
    }

    for (let index = state.particles.length - 1; index >= 0; index -= 1) {
        const particle = state.particles[index];
        particle.life -= delta;
        particle.mesh.material.opacity = Math.max(particle.life / particle.maxLife, 0);
        particle.mesh.scale.addScalar(delta * 2.5);
        if (particle.velocity) {
            particle.mesh.position.addScaledVector(particle.velocity, delta);
        }
        if (particle.life <= 0) {
            state.scene.remove(particle.mesh);
            disposeMesh(particle.mesh);
            state.particles.splice(index, 1);
        }
    }
}

function updateCamera(delta) {
    const viewport = getViewportProfile();
    const targetX = state.physics.x + viewport.playerLead;
    const targetY = state.physics.y + WORLD.cameraHeight * viewport.verticalBias * state.physics.gravityDirection;
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, targetX, 1 - Math.pow(0.001, delta));
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, targetY, 1 - Math.pow(0.001, delta));
    state.camera.lookAt(state.camera.position.x + viewport.lookAhead, state.physics.y, 0);
}

function syncPlayerTransform(delta = 0.016) {
    if (!state.player) {
        return;
    }

    if (!state.runStarted || !state.physics.alive) {
        state.playerRotationZ = 0;
    } else if (!state.physics.grounded) {
        state.playerRotationZ += delta * 7.2;
    } else {
        const quarterTurn = Math.PI / 2;
        const snappedRotation = Math.round(state.playerRotationZ / quarterTurn) * quarterTurn;
        state.playerRotationZ = THREE.MathUtils.lerp(state.playerRotationZ, snappedRotation, Math.min(1, delta * 18));
        if (Math.abs(state.playerRotationZ - snappedRotation) < 0.01) {
            state.playerRotationZ = snappedRotation;
        }
    }

    state.player.position.set(state.physics.x, state.physics.y, 0);
    state.player.rotation.x = 0;
    state.player.rotation.y = 0;
    state.player.rotation.z = state.playerRotationZ;
    const sizeScale = state.physics.width / WORLD.playerSize;
    state.player.scale.set(sizeScale, sizeScale * state.physics.gravityDirection, sizeScale);
}

function getPlayerBounds() {
    return {
        left: state.physics.x - state.physics.width / 2,
        right: state.physics.x + state.physics.width / 2,
        bottom: state.physics.y - state.physics.height / 2,
        top: state.physics.y + state.physics.height / 2
    };
}

function intersects(left, right) {
    return left.left < right.right && left.right > right.left && left.bottom < right.top && left.top > right.bottom;
}

function spawnPulse(position, color) {
    if (state.settings.reducedEffects || state.particles.length >= getParticleLimit()) {
        return;
    }
    const geometry = new THREE.RingGeometry(0.5, 0.62, 32);
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    state.scene.add(mesh);
    state.particles.push({ mesh, life: 0.45, maxLife: 0.45 });
}

function spawnBurst(position, color) {
    if (state.settings.reducedEffects) {
        return;
    }
    const count = state.settings.quality === 'high' ? 16 : state.settings.quality === 'performance' ? 6 : 10;
    for (let index = 0; index < count; index += 1) {
        const geometry = new THREE.BoxGeometry(0.18, 0.18, 0.18);
        const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(position);
        state.scene.add(mesh);
        const direction = new THREE.Vector3(THREE.MathUtils.randFloatSpread(5), THREE.MathUtils.randFloatSpread(5), 0);
        state.particles.push({ mesh, life: 0.8, maxLife: 0.8, velocity: direction });
    }
}

function spawnFinishCelebration() {
    const levelLength = getLevelPlayLength();
    const basePosition = new THREE.Vector3(levelLength + 1.1, 2.7, 0);
    const colors = ['#22d3ee', '#facc15', '#fb7185', '#a3e635', '#c084fc', '#ffffff'];
    const count = state.settings.reducedEffects ? 10 : state.settings.quality === 'high' ? 44 : state.settings.quality === 'performance' ? 16 : 30;
    for (let index = 0; index < count; index += 1) {
        const geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
        const material = new THREE.MeshBasicMaterial({ color: colors[index % colors.length], transparent: true, opacity: 0.95 });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(basePosition);
        state.scene.add(mesh);
        const angle = (index / count) * Math.PI * 2;
        const speed = THREE.MathUtils.randFloat(2.5, 6.5);
        const direction = new THREE.Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed + 1.2, 0);
        state.particles.push({ mesh, life: 1.3, maxLife: 1.3, velocity: direction });
    }
}

function getParticleLimit() {
    return state.settings.quality === 'high' ? 180 : state.settings.quality === 'performance' ? 45 : 100;
}

export function performPrimaryAction() {
    if (state.mode === 'editor') {
        addEditorObject(JSON.stringify(state.selectedTool));
        return;
    }

    if (state.paused || !state.physics.alive) {
        return;
    }

    if (!state.runStarted) {
        startMusicForLevel(true);
        playSound('start');
        state.runStarted = true;
        state.message = 'C est parti';
        state.dotNet?.invokeMethodAsync('OnGameStartedByInput').catch(() => {});
    }

    performJump();
}

function performJump() {
    if (!state.physics.grounded || state.input.jumpConsumed) {
        return false;
    }

    state.physics.velocityY = WORLD.baseJump * state.physics.gravityDirection;
    state.physics.grounded = false;
    state.input.jumpConsumed = true;
    playSound('jump');
    spawnPulse(state.player.position.clone(), '#22d3ee');
    state.message = 'Saut';
    broadcastLocalPresence(true);
    sendState();
    return true;
}

export function restartLevel() {
    resetRun(true, true);
    state.paused = false;
    state.message = 'Nouvelle tentative';
    broadcastLocalPresence(true);
    sendState();
}

export function togglePause() {
    state.paused = !state.paused;
    state.message = state.paused ? 'Pause' : 'Reprise';
    if (!state.paused && state.runStarted && state.physics.alive && !state.levelCompleted) {
        startMusicForLevel();
    }
    broadcastLocalPresence(true);
    sendState();
}

export function setMode(mode) {
    state.mode = mode === 'editor' ? 'editor' : 'play';
    state.paused = state.mode === 'editor';
    if (state.mode === 'editor') {
        state.runStarted = false;
        state.message = 'Mode editeur';
    } else {
        state.runStarted = true;
        state.message = 'Mode jeu';
    }
    broadcastLocalPresence(true);
    sendState();
}

export function setSelectedTool(payload) {
    try {
        const tool = JSON.parse(payload);
        state.selectedTool = { ...state.selectedTool, ...tool };
    } catch {
        state.selectedTool = { ...state.selectedTool };
    }
}

export function addEditorObject(payload) {
    if (!state.currentLevel) {
        return;
    }

    const tool = payload ? JSON.parse(payload) : state.selectedTool;
    const grid = state.editor.gridSize;
    const object = {
        id: `editor-${crypto.randomUUID()}`,
        type: tool.type,
        x: snapToGrid(tool.x, grid),
        y: snapToGrid(tool.y, grid),
        width: Math.max(grid, snapToGrid(tool.width, grid)),
        height: Math.max(grid * 0.5, snapToGrid(tool.height, grid)),
        rotation: tool.rotation || 0,
        color: tool.color || '#5eead4',
        solid: tool.solid !== false,
        payload: tool.payload || '',
        zIndex: tool.type === 'Decoration' ? -1 : 1
    };

    state.currentLevel.objects.push(object);
    rebuildLevel();
    state.message = `${tool.type} ajoute`;
    sendState();
}

export function clearEditorLevel() {
    if (!state.currentLevel) {
        return;
    }

    state.currentLevel.objects = [];
    rebuildLevel();
    state.message = 'Niveau vide';
    sendState();
}

export async function saveEditorLevel(payload) {
    if (!state.currentLevel) {
        return;
    }

    const options = JSON.parse(payload);
    const levelId = slugify(options.name || state.currentLevel.metadata.name || 'custom-level');
    const level = {
        metadata: {
            id: levelId,
            name: options.name || state.currentLevel.metadata.name,
            author: options.author || state.profile?.displayName || 'Guest',
            version: '1.0.0',
            difficulty: options.difficulty || state.currentLevel.metadata.difficulty || 1,
            length: computeLevelLength(),
            theme: options.theme || state.currentLevel.metadata.theme || 'Neon',
            isPublished: options.isPublished ?? true,
            updatedAtUtc: new Date().toISOString()
        },
        objects: state.currentLevel.objects
    };

    const response = await fetch(`${API_BASE}/levels`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...createAuthHeaders()
        },
        body: JSON.stringify({
            name: level.metadata.name,
            theme: level.metadata.theme,
            difficulty: level.metadata.difficulty,
            isPublished: level.metadata.isPublished,
            level
        })
    });

    if (response.ok) {
        state.currentLevel = await response.json();
        state.currentLevelId = state.currentLevel.metadata.id;
        await loadLevelIndex();
        await loadLeaderboard();
        state.message = 'Niveau sauvegarde';
    } else {
        state.message = 'Echec de sauvegarde';
    }

    await sendState();
}

export async function authenticate(payload) {
    const { mode, userName, password } = JSON.parse(payload);
    const response = await fetch(`${API_BASE}/auth/${mode}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ userName, password })
    });

    if (!response.ok) {
        state.message = mode === 'login' ? 'Connexion refusee' : 'Inscription impossible';
        await sendState();
        return;
    }

    const auth = await response.json();
    state.token = auth.token;
    state.profile = auth.profile;
    try {
        sessionStorage.setItem('immersive-token', state.token);
        sessionStorage.setItem('immersive-profile', JSON.stringify(state.profile));
    } catch {
    }
    state.message = `${mode === 'login' ? 'Connecte' : 'Compte cree'}: ${auth.profile.displayName}`;
    joinRealtimeLevel(true);
    await sendState();
}

export async function setPlayerName(name) {
    const displayName = normalizePlayerName(name);
    state.token = null;
    state.profile = {
        id: displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'guest',
        displayName,
        bio: 'Session locale'
    };

    try {
        sessionStorage.removeItem('immersive-token');
        sessionStorage.setItem('immersive-profile', JSON.stringify(state.profile));
    } catch {
    }

    state.message = `Nom du joueur: ${displayName}`;
    await joinRealtimeLevel(true);
    await broadcastLocalPresence(true);
    await sendState();
}

export async function setPlayerColor(color) {
    const item = getShopItem(color);
    if (item && !state.economy.ownedColors.has(item.color)) {
        await buyCubeColor(item.color);
        return;
    }

    applyPlayerColor(item?.color || color);
    saveEconomy();
    await joinRealtimeLevel(true);
    await broadcastLocalPresence(true);
    await sendState();
}

export async function buyCubeColor(color) {
    const item = getShopItem(color);
    if (!item) {
        return false;
    }

    if (!state.economy.ownedColors.has(item.color)) {
        const balance = getEconomyBalance();
        if (balance < item.price) {
            state.message = 'Pas assez de grosses pieces';
            await sendState();
            return false;
        }

        state.economy.ownedColors.add(item.color);
        saveEconomy();
        state.message = `${item.name} debloquee`;
    }

    applyPlayerColor(item.color);
    saveEconomy();
    await joinRealtimeLevel(true);
    await broadcastLocalPresence(true);
    await sendState();
    return true;
}

function getShopItem(color) {
    return COLOR_SHOP.find(item => item.color.toLowerCase() === String(color || '').toLowerCase());
}

export function setSoundEnabled(enabled) {
    state.audio.enabled = enabled === true;
    applyAudioMix();
    saveGameSettings();
    if (!state.audio.enabled) {
        stopMusic();
    } else if (state.runStarted && !state.paused && state.physics.alive && !state.levelCompleted) {
        startMusicForLevel(true);
    }
}

export function setMusicVolume(volume) {
    state.audio.musicVolume = clampUnit(volume, state.audio.musicVolume);
    applyAudioMix();
    saveGameSettings();
}

export function setSfxVolume(volume) {
    state.audio.sfxVolume = clampUnit(volume, state.audio.sfxVolume);
    applyAudioMix();
    saveGameSettings();
}

export function setQuality(quality) {
    state.settings.quality = ['performance', 'balanced', 'high'].includes(quality) ? quality : 'balanced';
    applyRendererQuality();
    saveGameSettings();
    if (state.currentLevel) {
        rebuildLevel();
        resetRun(false, false);
    }
}

export function setReducedEffects(enabled) {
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
    } catch {
    }
    return Boolean(document.fullscreenElement);
}

function computeLevelLength() {
    return Math.max(...state.currentLevel.objects.map(object => object.x + object.width), 30) + WORLD.levelPadding;
}

function snapToGrid(value, grid) {
    return Math.round((Number(value) || 0) / grid) * grid;
}

function parsePayload(payload) {
    if (!payload) {
        return {};
    }

    try {
        return JSON.parse(payload);
    } catch {
        return {};
    }
}

function readPayloadNumber(payload, key, fallback) {
    const parsed = parsePayload(payload);
    const value = Number(parsed[key]);
    return Number.isFinite(value) ? value : fallback;
}

function createAuthHeaders() {
    return state.token ? { Authorization: `Bearer ${state.token}` } : {};
}

function slugify(value) {
    return String(value || 'level')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'level';
}

async function sendState() {
    if (!state.dotNet) {
        return;
    }

    const payload = {
        hud: {
            levelId: state.currentLevel?.metadata?.id || '',
            levelName: state.currentLevel?.metadata?.name || 'Aucun niveau',
            progress: state.progress,
            attempts: state.attempts,
            isPaused: state.paused,
            isGameOver: !state.physics.alive,
            isLevelComplete: state.levelCompleted,
            mode: state.mode,
            message: state.message
        },
        levels: state.levels.map(level => ({ id: level.id, name: level.name, difficulty: level.difficulty })),
        leaderboard: state.leaderboard,
        onlinePlayers: getOnlinePlayers(),
        levelPresence: state.levelPresence,
        profile: state.profile,
        economy: getEconomyState(),
        editor: {
            objectCount: state.editor.objectCount,
            gridSize: state.editor.gridSize
        }
    };

    await state.dotNet.invokeMethodAsync('OnGameStateChanged', JSON.stringify(payload));
}

function handleResize() {
    if (!state.camera || !state.renderer || !state.container) {
        return;
    }

    const width = state.container.clientWidth || window.innerWidth;
    const height = state.container.clientHeight || window.innerHeight;
    const viewport = getViewportProfile();
    state.camera.left = (width * viewport.horizontalFrustumScale) / -90;
    state.camera.right = (width * viewport.horizontalFrustumScale) / 90;
    state.camera.top = (height * viewport.verticalFrustumScale) / 90;
    state.camera.bottom = (height * viewport.verticalFrustumScale) / -90;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height);
}

function disposeMesh(mesh) {
    if (mesh.children?.length) {
        for (const child of mesh.children) {
            disposeMesh(child);
        }
    }
    if (mesh.geometry) {
        mesh.geometry.dispose();
    }
    if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) {
            material.map?.dispose();
            material.dispose();
        }
    } else if (mesh.material) {
        mesh.material.map?.dispose();
        mesh.material.dispose();
    }
}

export async function disposeImmersiveGame() {
    state.lifecycleVersion += 1;
    state.dotNet = null;
    stopRealtime();
    stopMusic();

    if (state.animationFrameId) {
        window.cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = 0;
    }

    if (state.container && state.pointerHandler) {
        state.container.removeEventListener('pointerdown', state.pointerHandler);
    }
    if (state.pointerReleaseHandler) {
        window.removeEventListener('pointerup', state.pointerReleaseHandler);
        window.removeEventListener('pointercancel', state.pointerReleaseHandler);
    }
    if (state.resizeHandler) {
        window.removeEventListener('resize', state.resizeHandler);
    }
    if (state.keyDownHandler) {
        window.removeEventListener('keydown', state.keyDownHandler);
    }
    if (state.keyUpHandler) {
        window.removeEventListener('keyup', state.keyUpHandler);
    }
    state.input.keyboardPressed = false;
    state.input.pointerPressed = false;
    state.input.activePointerId = null;
    if (state.fullscreenHandler) {
        document.removeEventListener('fullscreenchange', state.fullscreenHandler);
        state.fullscreenHandler = null;
    }

    for (const mesh of state.levelMeshes) {
        disposeMesh(mesh);
    }
    state.levelMeshes = [];
    state.levelObjects = [];
    state.finishGate = null;

    for (const particle of state.particles) {
        disposeMesh(particle.mesh);
    }
    state.particles = [];

    if (state.stars) {
        state.stars.geometry.dispose();
        state.stars.material.dispose();
        state.stars = null;
    }

    if (state.player) {
        state.player.traverse(child => {
            if (child.isMesh) {
                disposeMesh(child);
            }
        });
        state.scene?.remove(state.player);
        state.player = null;
    }

    if (state.renderer) {
        state.renderer.dispose();
        state.renderer.domElement.remove();
        state.renderer = null;
    }

    if (state.audio.context) {
        try {
            await state.audio.context.close();
        } catch {
        }
        state.audio.context = null;
        state.audio.master = null;
        state.audio.compressor = null;
        state.audio.musicGain = null;
        state.audio.sfxGain = null;
    }

    state.scene = null;
    state.camera = null;
    state.timer = null;
    state.container = null;
}
