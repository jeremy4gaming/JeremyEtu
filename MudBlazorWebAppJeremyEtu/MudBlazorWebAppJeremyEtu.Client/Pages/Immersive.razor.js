import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.js';

const API_BASE = '/api/game';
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
    playerTrail: null,
    particles: [],
    lights: [],
    stars: null,
    groundLine: null,
    levelMeshes: [],
    levelObjects: [],
    levels: [],
    leaderboard: [],
    currentLevel: null,
    currentLevelId: null,
    profile: null,
    token: null,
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
    }
};

export async function initializeImmersiveGame(dotNetRef) {
    disposeImmersiveGame();
    state.dotNet = dotNetRef;
    state.container = document.getElementById('threejs-container');
    if (!state.container) {
        return;
    }

    initializeScene();
    registerEvents();
    await restoreSession();
    await refreshGameData();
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
    const bodyGeometry = new THREE.BoxGeometry(WORLD.playerSize, WORLD.playerSize, WORLD.playerSize);
    const bodyMaterial = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        metalness: 0.18,
        roughness: 0.32
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    group.add(body);

    const coreGeometry = new THREE.BoxGeometry(0.45, 0.45, 0.45);
    const coreMaterial = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x5eead4, emissiveIntensity: 1.2 });
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    group.add(core);

    const trailMaterial = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.22 });
    const trailGeometry = new THREE.PlaneGeometry(2.2, 0.25);
    const trail = new THREE.Mesh(trailGeometry, trailMaterial);
    trail.position.set(-1.3, -0.1, 0);
    group.add(trail);

    group.position.set(state.physics.x, state.physics.y, 0);
    state.scene.add(group);
    state.player = group;
    state.playerTrail = trail;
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

    state.editor.objectCount = state.levelObjects.length;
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
    if (state.player) {
        state.player.rotation.set(0, 0, 0);
    }

    for (const object of state.levelObjects) {
        if (object.data.type === 'Coin') {
            object.mesh.visible = true;
        }
    }

    syncPlayerTransform();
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
            spawnPulse(mesh.position, data.color || '#22c55e');
        } else if (data.type === 'Ring') {
            if (!state.physics.usedRings.has(data.id)) {
                const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 2);
                state.physics.velocityY = boost * state.physics.gravityDirection;
                state.physics.usedRings.add(data.id);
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
        spawnPulse(position, object.color || '#38bdf8');
        state.message = 'Gravite inversee';
        return;
    }

    if (portalType === 'Speed') {
        state.physics.speed = payload.speed || WORLD.runSpeed * 1.35;
        spawnPulse(position, object.color || '#a78bfa');
        state.message = 'Acceleration';
        return;
    }

    if (portalType === 'Size') {
        const size = payload.size || 0.8;
        state.physics.width = size;
        state.physics.height = size;
        state.player.scale.setScalar(size / WORLD.playerSize);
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
    state.message = 'Bravo ! Niveau termine';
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
    spawnBurst(state.player.position.clone(), '#fb7185');
    window.setTimeout(() => {
        sendState();
    }, 520);
}

function updateDecorations(delta) {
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
    if (state.playerTrail) {
        state.playerTrail.material.opacity = state.physics.grounded ? 0.18 : 0.38;
        state.playerTrail.scale.x = THREE.MathUtils.lerp(state.playerTrail.scale.x, state.physics.speed / WORLD.runSpeed, 0.08);
    }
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

export function performPrimaryAction() {
    if (state.mode === 'editor') {
        addEditorObject(JSON.stringify(state.selectedTool));
        return;
    }

    if (state.paused || !state.physics.alive) {
        return;
    }

    if (!state.runStarted) {
        state.runStarted = true;
        state.message = 'C est parti';
    }

    if (state.physics.grounded && !state.input.jumpConsumed) {
        state.physics.velocityY = WORLD.baseJump * state.physics.gravityDirection;
        state.physics.grounded = false;
        state.input.jumpConsumed = true;
        spawnPulse(state.player.position.clone(), '#22d3ee');
        state.message = 'Saut';
        sendState();
    }
}

export function restartLevel() {
    resetRun(true, true);
    state.paused = false;
    state.message = 'Nouvelle tentative';
    sendState();
}

export function togglePause() {
    state.paused = !state.paused;
    state.message = state.paused ? 'Pause' : 'Reprise';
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
    await sendState();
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
    if (mesh.geometry) {
        mesh.geometry.dispose();
    }
    if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) {
            material.dispose();
        }
    } else if (mesh.material) {
        mesh.material.dispose();
    }
}

export function disposeImmersiveGame() {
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
