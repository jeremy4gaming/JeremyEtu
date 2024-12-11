import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.171.0/build/three.module.js';

let scene, camera, renderer, cube, ground, particleSystem;
let isJumping = false;
let velocity = 0;
const gravity = -0.01;
const jumpStrength = 0.2;
let isAnimating = false;
const obstacles = [];
let isColliding = false;

export function initThreeJS() {
    if (renderer) {
        disposeThreeJS();
    }

    // Force landscape orientation on mobile
    if (window.screen.orientation) {
        window.screen.orientation.lock('landscape').catch(err => console.log(err));
    }

    // Create a scene
    scene = new THREE.Scene();

    // Create a camera (Orthographic for 2D view)
    const aspect = window.innerWidth / window.innerHeight;
    const frustumSize = 20;
    camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2,
        frustumSize * aspect / 2,
        frustumSize / 2,
        frustumSize / -2,
        0.1,
        1000
    );
    camera.position.y = 5; // Position the camera to show the ground at the bottom quarter
    camera.position.z = 10; // Move the camera back to see the scene

    // Create a renderer and add it to the DOM
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    const container = document.getElementById('threejs-container');
    if (container) {
        container.appendChild(renderer.domElement);
        container.addEventListener('click', onContainerClick); // Add click event listener
        container.addEventListener('touchstart', onContainerClick); // Add touch event listener
    }

    // Add background color
    scene.background = new THREE.Color(0x87CEEB); // Sky blue color

    // Create a cube with basic color
    const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
    const cubeMaterial = new THREE.MeshBasicMaterial({ color: 0x00ff00 }); // Green color
    cube = new THREE.Mesh(cubeGeometry, cubeMaterial);
    cube.position.y = 1;
    scene.add(cube);

    // Create ground with texture
    const loader = new THREE.TextureLoader();
    const groundTexture = loader.load('https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/terrain/grasslight-big.jpg');
    groundTexture.wrapS = groundTexture.wrapT = THREE.RepeatWrapping;
    groundTexture.repeat.set(100, 1);
    const groundGeometry = new THREE.PlaneGeometry(1000, 10);
    const groundMaterial = new THREE.MeshStandardMaterial({ map: groundTexture });
    ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    scene.add(ground);

    // Create obstacles with texture
    createObstacles(loader);

    // Add lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(5, 10, 7.5);
    scene.add(directionalLight);

    // Create particle system
    createParticleSystem();

    // Handle window resize
    window.addEventListener('resize', onWindowResize, false);

    // Start the animation loop
    isAnimating = true;
    animate();
}

function createObstacles(loader) {
    const obstacleTexture = loader.load('https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/brick_diffuse.jpg');
    const obstacleGeometry = new THREE.ConeGeometry(0.3, 1, 4);
    const obstacleMaterial = new THREE.MeshStandardMaterial({ map: obstacleTexture });

    for (let i = 5; i < 100; i += 10) {
        const obstacle = new THREE.Mesh(obstacleGeometry, obstacleMaterial);
        obstacle.position.set(i, 0.5, 0); // Adjust position to place the base of the cone on the ground
        scene.add(obstacle);
        obstacles.push(obstacle);
    }
}

function createParticleSystem() {
    const particleCount = 1000;
    const particles = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);

    for (let i = 0; i < particleCount; i++) {
        positions[i * 3] = Math.random() * 100 - 50;
        positions[i * 3 + 1] = Math.random() * 10;
        positions[i * 3 + 2] = Math.random() * 10 - 5;
    }

    particles.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const particleMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 0.1 });
    particleSystem = new THREE.Points(particles, particleMaterial);
    scene.add(particleSystem);
}

function onWindowResize() {
    const aspect = window.innerWidth / window.innerHeight;
    const frustumSize = 20;
    camera.left = frustumSize * aspect / -2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = frustumSize / -2;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function onContainerClick() {
    jump();
}

export function jump() {
    if (!isJumping) {
        isJumping = true;
        velocity = jumpStrength;
    }
}

function checkCollision() {
    const cubeBox = new THREE.Box3().setFromObject(cube);
    for (const obstacle of obstacles) {
        const obstacleBox = new THREE.Box3().setFromObject(obstacle);
        if (cubeBox.intersectsBox(obstacleBox)) {
            return true;
        }
    }
    return false;
}

function animate() {
    if (!isAnimating) return;

    requestAnimationFrame(animate);

    // Move the cube forward if not colliding
    if (!isColliding) {
        cube.position.x += 0.05;
    }

    // Check for collisions
    isColliding = checkCollision();

    // Handle jumping
    if (isJumping) {
        cube.position.y += velocity;
        velocity += gravity;
        if (cube.position.y <= 1) {
            cube.position.y = 1;
            isJumping = false;
            velocity = 0;
        }
    }

    // Update camera position to follow the cube
    camera.position.x = cube.position.x + 5;
    camera.lookAt(cube.position.x + 5, 1, 0); // Look slightly ahead of the cube

    // Update particle system
    const positions = particleSystem.geometry.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
        positions[i] -= 0.1;
        if (positions[i] < -50) {
            positions[i] = 50;
        }
    }
    particleSystem.geometry.attributes.position.needsUpdate = true;

    // Render the scene from the perspective of the camera
    renderer.render(scene, camera);
}

export function checkThreeJSInstance() {
    return renderer ? true : false;
}

export function disposeThreeJS() {
    if (renderer) {
        isAnimating = false;
        renderer.dispose();
        renderer.domElement.remove();
        renderer = null;
    }
    // Remove event listener for window resize
    window.removeEventListener('resize', onWindowResize);
}

// Initialize Three.js when the page loads
window.onload = initThreeJS;










