import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.js';
import * as signalR from 'https://cdn.jsdelivr.net/npm/@microsoft/signalr@10.0.0/+esm';

const API_BASE = '/api/game';
const HUB_URL = '/hubs/immersive';
const WORLD = {
    gravity: -34,
    baseJump: 16.5,
    runSpeed: 8.5,
    startX: 0,
    playerSize: 1.2,
    groundTop: 1,
    cameraHeight: 5.8,
    cameraDistance: 11,
    levelPadding: 12,
    editorGrid: 1
};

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
    clock: null,
    animationFrameId: 0,
    resizeHandler: null,
    pointerHandler: null,
    keyDownHandler: null,
    keyUpHandler: null,
    player: null,
    playerBody: null,
    playerCore: null,
    remotePlayers: new Map(),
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
        pressed: false,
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
        enabled: true,
        volume: 0.18,
        musicTimer: 0,
        beat: 0,
        currentLevelId: null
    }
};

export async function initializeImmersiveGame(dotNetRef) {
    await disposeImmersiveGame();
    state.dotNet = dotNetRef;
    state.container = document.getElementById('threejs-container');
    if (!state.container) {
        return;
    }

    initializeScene();
    registerEvents();
    await restoreSession();
    await refreshGameData();
    await initializeRealtime();
    animate();
}

function initializeScene() {
    state.scene = new THREE.Scene();
    state.scene.fog = new THREE.FogExp2(0x030712, 0.025);
    state.clock = new THREE.Clock();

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

    state.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    state.renderer.setSize(width, height);
    state.renderer.outputColorSpace = THREE.SRGBColorSpace;
    state.container.innerHTML = '';
    state.container.appendChild(state.renderer.domElement);

    const ambient = new THREE.AmbientLight(0xa5f3fc, 0.8);
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(12, 16, 8);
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
    state.realtime.connection = new signalR.HubConnectionBuilder()
        .withUrl(HUB_URL)
        .withAutomaticReconnect()
        .build();

    state.realtime.connection.on('ReceivePlayers', players => {
        clearRemotePlayers();
        if (Array.isArray(players)) {
            for (const player of players) {
                upsertRemotePlayer(player);
            }
        }
    });
    state.realtime.connection.on('ReceivePlayerJoined', player => upsertRemotePlayer(player));
    state.realtime.connection.on('ReceivePlayerUpdated', player => upsertRemotePlayer(player));
    state.realtime.connection.on('ReceivePlayerLeft', connectionId => removeRemotePlayer(connectionId));
    state.realtime.connection.onreconnected(() => joinRealtimeLevel(true));
    state.realtime.connection.onclose(() => clearRemotePlayers());

    try {
        await state.realtime.connection.start();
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

async function stopRealtime() {
    clearRemotePlayers();
    const connection = state.realtime.connection;
    state.realtime.connection = null;
    if (!connection) {
        return;
    }

    try {
        await connection.stop();
    } catch {
    }
}

function createBackground() {
    const starGeometry = new THREE.BufferGeometry();
    const count = 1200;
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

    remote.presence = player;
    remote.target.set(Number(player.x) || 0, Number(player.y) || 0, 0);
    remote.rotation = Number(player.rotation) || 0;
    remote.group.visible = player.isAlive !== false && player.mode !== 'editor';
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
        label,
        labelText: trimLabel(player.playerName || 'Invite'),
        presence: player,
        target: group.position.clone(),
        rotation: Number(player.rotation) || 0
    };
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

function getPlayerName() {
    return state.profile?.displayName || 'Invite';
}

function normalizePlayerName(name) {
    const value = `${name || ''}`.trim();
    return value.length > 0 ? value.slice(0, 32) : 'Invite';
}

function getAudioProfile() {
    const theme = `${state.currentLevel?.metadata?.theme || ''}`.toLowerCase();
    if (theme.includes('coast')) {
        return { tempo: 124, waveform: 'triangle', bass: 98, scale: [0, 3, 5, 7, 10, 12], accent: '#38bdf8' };
    }
    if (theme.includes('garden')) {
        return { tempo: 112, waveform: 'sine', bass: 130.81, scale: [0, 2, 4, 7, 9, 12], accent: '#84cc16' };
    }
    if (theme.includes('circuit')) {
        return { tempo: 132, waveform: 'square', bass: 110, scale: [0, 2, 3, 7, 9, 12], accent: '#22d3ee' };
    }
    if (theme.includes('crystal')) {
        return { tempo: 118, waveform: 'sine', bass: 146.83, scale: [0, 2, 5, 7, 11, 12], accent: '#93c5fd' };
    }
    if (theme.includes('sunrise')) {
        return { tempo: 108, waveform: 'triangle', bass: 123.47, scale: [0, 4, 5, 7, 11, 12], accent: '#fbbf24' };
    }

    return { tempo: 126, waveform: 'sawtooth', bass: 116.54, scale: [0, 2, 5, 7, 9, 12], accent: '#22d3ee' };
}

function ensureAudio() {
    if (!state.audio.enabled) {
        return null;
    }

    if (state.audio.context) {
        if (state.audio.context.state === 'suspended') {
            state.audio.context.resume();
        }
        if (state.audio.master) {
            state.audio.master.gain.value = state.audio.volume;
        }
        return state.audio.context;
    }

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) {
        return null;
    }

    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = state.audio.volume;
    master.connect(context.destination);
    state.audio.context = context;
    state.audio.master = master;
    return context;
}

function noteFrequency(root, semitone) {
    return root * Math.pow(2, semitone / 12);
}

function playTone(frequency, duration = 0.12, type = 'sine', gain = 0.08, when = 0) {
    const context = ensureAudio();
    if (!context || !state.audio.master) {
        return;
    }

    const start = when || context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(state.audio.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}

function playNoise(duration = 0.08, gain = 0.05, when = 0) {
    const context = ensureAudio();
    if (!context || !state.audio.master) {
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
    filter.type = 'highpass';
    filter.frequency.value = 900;
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(state.audio.master);
    source.start(start);
    source.stop(start + duration);
}

function playSound(kind) {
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
    const context = ensureAudio();
    if (!context) {
        return;
    }

    const profile = getAudioProfile();
    const beat = state.audio.beat;
    const semitone = profile.scale[beat % profile.scale.length];
    const start = context.currentTime + 0.015;
    playTone(noteFrequency(profile.bass, beat % 4 === 0 ? -12 : -5), 0.09, 'sine', 0.055, start);
    if (beat % 2 === 0) {
        playTone(noteFrequency(profile.bass, semitone + 12), 0.12, profile.waveform, 0.045, start + 0.02);
    }
    if (beat % 4 === 2) {
        playNoise(0.045, 0.022, start + 0.03);
    }
    state.audio.beat += 1;
}

function startMusicForLevel(force = false) {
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
    scheduleMusicBeat();
    state.audio.musicTimer = window.setInterval(() => {
        if (!state.paused && state.runStarted && state.physics.alive && !state.levelCompleted) {
            scheduleMusicBeat();
        }
    }, beatMs);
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
        event.preventDefault();
        performPrimaryAction();
    };
    state.keyDownHandler = event => {
        if (event.repeat) {
            return;
        }

        if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
            state.input.pressed = true;
            performPrimaryAction();
        }

        if (event.code === 'KeyP') {
            togglePause();
        }

        if (event.code === 'KeyR') {
            restartLevel();
        }
    };
    state.keyUpHandler = event => {
        if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
            state.input.pressed = false;
            state.input.jumpConsumed = false;
        }
    };

    window.addEventListener('resize', state.resizeHandler);
    window.addEventListener('keydown', state.keyDownHandler);
    window.addEventListener('keyup', state.keyUpHandler);
    state.container.addEventListener('pointerdown', state.pointerHandler, { passive: false });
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
    rebuildLevel();
    await loadLeaderboard();
    resetRun(resetAttempts, false);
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

    addFinishGate();
    state.editor.objectCount = state.levelObjects.length;
}

function addFinishGate() {
    const levelLength = state.currentLevel?.metadata?.length || computeLevelLength();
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
    let geometry;
    let material;
    let mesh;

    switch (object.type) {
        case 'Block':
            geometry = new THREE.BoxGeometry(object.width, object.height, 1.2);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.18, metalness: 0.2, roughness: 0.45 });
            mesh = new THREE.Mesh(geometry, material);
            break;
        case 'Spike':
            geometry = new THREE.ConeGeometry(object.width * 0.5, object.height, 3);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.3 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.rotation.z = Math.PI;
            mesh.rotation.y = Math.PI / 4;
            break;
        case 'Saw':
            geometry = new THREE.CylinderGeometry(object.width * 0.45, object.width * 0.45, 0.45, 20, 1, false);
            material = new THREE.MeshStandardMaterial({ color, emissive: 0xffffff, emissiveIntensity: 0.15, metalness: 0.85, roughness: 0.22 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.rotation.x = Math.PI / 2;
            break;
        case 'Pad':
            geometry = new THREE.BoxGeometry(object.width, object.height, 1);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55 });
            mesh = new THREE.Mesh(geometry, material);
            break;
        case 'Ring':
            geometry = new THREE.TorusGeometry(object.width * 0.45, 0.12, 12, 40);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 });
            mesh = new THREE.Mesh(geometry, material);
            break;
        case 'Portal':
            geometry = new THREE.TorusGeometry(object.width * 0.4, 0.18, 16, 60);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1, transparent: true, opacity: 0.92 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.scale.y = object.height / Math.max(object.width, 0.01);
            break;
        case 'Coin':
            geometry = new THREE.CylinderGeometry(object.width * 0.5, object.width * 0.5, 0.28, 32);
            material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, metalness: 0.75, roughness: 0.22 });
            mesh = new THREE.Mesh(geometry, material);
            mesh.rotation.x = Math.PI / 2;
            break;
        case 'Decoration':
            geometry = new THREE.OctahedronGeometry(object.width * 0.5);
            material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4 });
            mesh = new THREE.Mesh(geometry, material);
            break;
        default:
            return null;
    }

    mesh.position.set(object.x + object.width / 2, object.y + object.height / 2, 0);
    mesh.rotation.z += THREE.MathUtils.degToRad(object.rotation || 0);
    mesh.userData = { type: object.type, id: object.id };
    return mesh;
}

function computeBounds(object) {
    return {
        left: object.x,
        right: object.x + object.width,
        bottom: object.y,
        top: object.y + object.height
    };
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
    }

    for (const object of state.levelObjects) {
        if (object.data.type === 'Coin') {
            object.mesh.visible = true;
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

function animate() {
    if (!state.renderer || !state.scene || !state.camera) {
        return;
    }

    state.animationFrameId = window.requestAnimationFrame(animate);
    const delta = Math.min(state.clock?.getDelta() ?? 0.016, 0.032);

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
        } else if (gravityDirection === -1 && previousTop <= bounds.bottom + 0.15 && state.physics.velocityY >= 0) {
            state.physics.y = bounds.bottom - state.physics.height / 2;
            state.physics.velocityY = 0;
            state.physics.grounded = true;
            state.input.jumpConsumed = false;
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

function applyTriggers(previousX) {
    const playerBounds = getPlayerBounds();
    for (const object of state.levelObjects) {
        const { data, bounds, mesh } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        if (data.type === 'Pad') {
            const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 3);
            state.physics.velocityY = boost * state.physics.gravityDirection;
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
                playSound('coin');
                spawnPulse(mesh.position, data.color || '#facc15');
            }
        }
    }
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
    const levelLength = Math.max(state.currentLevel?.metadata?.length || 1, 1);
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
    const levelLength = state.currentLevel?.metadata?.length || 0;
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

        if (object.data.type === 'Decoration') {
            object.mesh.rotation.x += delta * 0.45;
            object.mesh.rotation.y += delta * 0.6;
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
    state.player.scale.y = state.physics.gravityDirection === 1 ? 1 : -1;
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
    const geometry = new THREE.RingGeometry(0.5, 0.62, 32);
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    state.scene.add(mesh);
    state.particles.push({ mesh, life: 0.45, maxLife: 0.45 });
}

function spawnBurst(position, color) {
    for (let index = 0; index < 12; index += 1) {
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
    const levelLength = state.currentLevel?.metadata?.length || state.physics.x;
    const basePosition = new THREE.Vector3(levelLength + 1.1, 2.7, 0);
    const colors = ['#22d3ee', '#facc15', '#fb7185', '#a3e635', '#c084fc', '#ffffff'];
    for (let index = 0; index < 36; index += 1) {
        const geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
        const material = new THREE.MeshBasicMaterial({ color: colors[index % colors.length], transparent: true, opacity: 0.95 });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(basePosition);
        state.scene.add(mesh);
        const angle = (index / 36) * Math.PI * 2;
        const speed = THREE.MathUtils.randFloat(2.5, 6.5);
        const direction = new THREE.Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed + 1.2, 0);
        state.particles.push({ mesh, life: 1.3, maxLife: 1.3, velocity: direction });
    }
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
    }

    if (state.physics.grounded && !state.input.jumpConsumed) {
        state.physics.velocityY = WORLD.baseJump * state.physics.gravityDirection;
        state.physics.grounded = false;
        state.input.jumpConsumed = true;
        playSound('jump');
        spawnPulse(state.player.position.clone(), '#22d3ee');
        state.message = 'Saut';
        broadcastLocalPresence(true);
        sendState();
    }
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
    applyPlayerColor(color);
    await joinRealtimeLevel(true);
    await broadcastLocalPresence(true);
    await sendState();
}

export function setSoundEnabled(enabled) {
    state.audio.enabled = enabled === true;
    if (!state.audio.enabled) {
        stopMusic();
    } else if (state.runStarted && !state.paused && state.physics.alive && !state.levelCompleted) {
        startMusicForLevel(true);
    }
}

export function setSoundVolume(volume) {
    const value = Math.max(0, Math.min(1, Number(volume) || 0));
    state.audio.volume = value;
    if (state.audio.master) {
        state.audio.master.gain.value = value;
    }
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
        profile: state.profile,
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
    await stopRealtime();
    stopMusic();

    if (state.animationFrameId) {
        window.cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = 0;
    }

    if (state.container && state.pointerHandler) {
        state.container.removeEventListener('pointerdown', state.pointerHandler);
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

    state.scene = null;
    state.camera = null;
    state.clock = null;
    state.container = null;
}
