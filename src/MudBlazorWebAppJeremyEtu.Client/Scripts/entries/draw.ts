import { watchGpuLoss } from '../shared/GpuLoss.ts';
import { required } from '../shared/required.ts';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { state } from './draw/state.ts';
import { throttle, waitForLayout } from './draw/layout.ts';
import { getContext2d } from './draw/texture.ts';
import { endPan, onDoubleClick, onMouseDown, onMouseMove, onMouseUp, onWindowMouseMove } from './draw/pointer.ts';
import { onMouseWheel, onWindowResize, updateCanvasSize } from './draw/view.ts';

export { panDelta } from './draw/layout.ts';
export type { Segment } from './draw/state.ts';
export { resetZoom, zoomIn, zoomOut } from './draw/view.ts';

type DisposableMaterial = THREE.Material & { map?: THREE.Texture | null };
export type Disposable = THREE.Object3D & {
    geometry?: THREE.BufferGeometry;
    material?: DisposableMaterial | DisposableMaterial[];
};

/**
 * Fonction principale d'initialisation du système de dessin
 * Performance: Initialise une seule fois tous les objets réutilisables
 */
export async function initDrawing(canvasElement: HTMLCanvasElement) {
    disposeDrawing();
    const currentInitializationId = state.initializationId;
    state.canvas = canvasElement;
    if (!state.canvas?.isConnected) {
        throw new Error('Canvas de dessin indisponible.');
    }

    state.points = [];
    state.lines = [];
    state.labels = [];
    state.angleLabels = [];
    state.pointMeshes = [];
    state.isDragging = false;
    state.isPanning = false;
    state.draggedPointIndex = -1;
    state.zoomLevel = 0.5;
    initializePerformanceCache();
    await waitForLayout();
    if (
        currentInitializationId !== state.initializationId ||
        state.canvas !== canvasElement ||
        !canvasElement.isConnected
    ) {
        throw new Error('Initialisation du dessin annulee pendant la navigation.');
    }
    await startDrawing(canvasElement, currentInitializationId);
}

/**
 * Initialise le cache de performance pour éviter les créations d'objets répétées
 */
function initializePerformanceCache() {
    // Création d'un canvas cache pour les textures (évite les créations répétées)
    state.canvasCache = document.createElement('canvas');
    state.contextCache = getContext2d(state.canvasCache);

    // Optimisation du contexte 2D
    state.contextCache.imageSmoothingEnabled = false; // Désactive l'antialiasing pour les performances
}

/**
 * Configuration et démarrage de Three.js optimisé
 */
async function startDrawing(canvasElement: HTMLCanvasElement, currentInitializationId: number) {
    const rect = canvasElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
        throw new Error("La zone de dessin n'a pas de dimensions valides.");
    }

    console.log('Canvas trouvé, initialisation de Three.js...');

    // Initialisation de la scène Three.js avec optimisations
    state.scene = new THREE.Scene();
    state.scene.background = new THREE.Color(0xf0f0f0); // Fond gris clair

    // Mise en cache des dimensions pour éviter les recalculs
    updateCanvasSize();

    // Caméra orthographique optimisée pour une vue 2D parfaite
    const initialZoom = 0.5;
    state.camera = new THREE.OrthographicCamera(
        (-state.lastCanvasSize.width / 2) * initialZoom,
        (state.lastCanvasSize.width / 2) * initialZoom,
        (state.lastCanvasSize.height / 2) * initialZoom,
        (-state.lastCanvasSize.height / 2) * initialZoom,
        1,
        1000
    );
    state.camera.position.z = 10;
    state.zoomLevel = initialZoom;

    // Configuration du renderer avec optimisations de performance
    state.renderer = new WebGPURenderer({
        canvas: canvasElement,
        antialias: true,
        powerPreference: 'high-performance', // Utilise le GPU dédié si disponible
    });
    watchGpuLoss(state.renderer);
    state.renderer.setPixelRatio(state.lastCanvasSize.pixelRatio ?? 1);
    state.renderer.setSize(state.lastCanvasSize.width, state.lastCanvasSize.height, false);
    // WebGPURenderer must be initialised (device request) before its first render.
    await state.renderer.init();
    if (currentInitializationId !== state.initializationId) return;

    // Outils pour la détection de clics optimisés
    state.raycaster = new THREE.Raycaster();
    state.raycaster.params.Points.threshold = 10; // Augmente la zone de détection pour les performances
    state.mouse = new THREE.Vector2();

    // Attribution des gestionnaires d'événements avec optimisations
    canvasElement.addEventListener('dblclick', onDoubleClick, { passive: true });
    canvasElement.addEventListener('mousedown', onMouseDown, { passive: true });
    canvasElement.addEventListener('mousemove', onMouseMove, { passive: true });
    canvasElement.addEventListener('mouseup', onMouseUp, { passive: true });
    state.resizeHandler = throttle(onWindowResize, 100);
    window.addEventListener('resize', state.resizeHandler, { passive: true });
    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    window.addEventListener('mouseup', endPan, { passive: true });
    state.resizeObserver = new ResizeObserver(() => onWindowResize());
    state.resizeObserver.observe(canvasElement.parentElement || canvasElement);
    canvasElement.addEventListener('wheel', onMouseWheel, { passive: false });

    console.log('Three.js initialisé avec succès!');

    // Démarrage de la boucle de rendu
    animate();
}

/**
 * Fonction d'animation principale (boucle de rendu)
 */
function animate() {
    state.animationFrameId = requestAnimationFrame(animate);
    if (state.renderer && state.scene && state.camera) {
        state.renderer.render(state.scene, state.camera);
    }
}

export function disposeDrawing() {
    state.initializationId += 1;
    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = 0;
    }
    state.resizeObserver?.disconnect();
    state.resizeObserver = null;
    if (state.resizeHandler) {
        window.removeEventListener('resize', state.resizeHandler);
        window.removeEventListener('mousemove', onWindowMouseMove);
        window.removeEventListener('mouseup', endPan);
        state.resizeHandler = null;
    }
    if (state.canvas) {
        state.canvas.removeEventListener('dblclick', onDoubleClick);
        state.canvas.removeEventListener('mousedown', onMouseDown);
        state.canvas.removeEventListener('mousemove', onMouseMove);
        state.canvas.removeEventListener('mouseup', onMouseUp);
        state.canvas.removeEventListener('wheel', onMouseWheel);
    }
    if (state.scene) {
        state.scene.traverse((node) => {
            // Meshes, lines and sprites carry a geometry and material; groups carry neither.
            const object = node as Disposable;
            object.geometry?.dispose();
            if (Array.isArray(object.material)) {
                object.material.forEach((material) => {
                    material.map?.dispose();
                    material.dispose();
                });
            } else {
                object.material?.map?.dispose();
                object.material?.dispose();
            }
        });
    }
    void state.renderer?.dispose().catch((error) => console.warn('Libération du renderer échouée :', error));
    state.renderer = null;
    state.scene = null;
    state.camera = null;
    state.raycaster = null;
    state.mouse = null;
    state.canvas = null;
}

// Fonctions exportées pour les boutons
export function clearDrawing() {
    if (!state.scene) return;

    // Suppression de tous les objets de la scène
    while (state.scene.children.length > 0) {
        state.scene.remove(required(state.scene.children[0], 'scene.children[0]'));
    }

    // Réinitialisation des tableaux
    state.points = [];
    state.lines = [];
    state.labels = [];
    state.angleLabels = [];
    state.pointMeshes = [];

    console.log('Dessin effacé');
}

export function undoLastPoint() {
    if (state.points.length === 0 || !state.scene) return;

    state.points.pop();

    // Suppression du dernier point visuel
    if (state.pointMeshes.length > 0) {
        const lastPointMesh = state.pointMeshes.pop();
        if (lastPointMesh) state.scene.remove(lastPointMesh);
    }

    // Suppression des éléments associés (ligne, labels)
    if (state.lines.length > 0) {
        const lastLine = state.lines.pop();
        if (lastLine) state.scene.remove(lastLine);
        const lastLabel = state.labels.pop();
        if (lastLabel) state.scene.remove(lastLabel);

        if (state.angleLabels.length > 0) {
            const lastAngleLabel = state.angleLabels.pop();
            if (lastAngleLabel) state.scene.remove(lastAngleLabel);
        }
    }

    console.log('Dernier point annulé');
}

// Test au chargement du module
console.log('=== MODULE DRAW.RAZOR.JS CHARGÉ ===');
console.log('Date/heure:', new Date().toLocaleString());
console.log('THREE.js disponible:', typeof THREE !== 'undefined');
