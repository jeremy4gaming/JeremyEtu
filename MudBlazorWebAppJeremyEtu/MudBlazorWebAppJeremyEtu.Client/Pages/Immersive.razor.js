// Import the necessary Three.js modules
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.150.1/build/three.module.js';

let cube;

export function initThreeJS() {
    // Create a scene
    const scene = new THREE.Scene();

    // Create a camera
    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 5;

    // Create a renderer and add it to the DOM
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);

    // Create a geometry and a material, then combine them into a mesh
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
    cube = new THREE.Mesh(geometry, material);

    // Add the mesh to the scene
    scene.add(cube);

    // Create an animation loop
    function animate() {
        requestAnimationFrame(animate);

        // Render the scene from the perspective of the camera
        renderer.render(scene, camera);
    }

    // Start the animation loop
    animate();

    // Handle window resize
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });
}

export function moveCube(direction) {
    switch (direction) {
        case 'up':
            cube.position.y += 0.1;
            break;
        case 'down':
            cube.position.y -= 0.1;
            break;
        case 'left':
            cube.position.x -= 0.1;
            break;
        case 'right':
            cube.position.x += 0.1;
            break;
    }
}

// Initialize Three.js when the page loads
window.onload = initThreeJS;