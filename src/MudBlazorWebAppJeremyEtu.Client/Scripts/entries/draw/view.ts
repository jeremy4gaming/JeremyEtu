import { state } from './state.ts';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 10;

/**
 * Met à jour et cache la taille du canvas pour éviter les recalculs répétés
 */
export function updateCanvasSize() {
    if (!state.canvas) return;
    const rect = state.canvas.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    state.lastCanvasSize = {
        width: rect.width,
        height: rect.height,
        pixelRatio: pixelRatio,
    };
}

/**
 * Gestionnaire optimisé de redimensionnement de la fenêtre
 */
export function onWindowResize() {
    if (!state.canvas?.isConnected || !state.renderer || !state.camera) {
        return;
    }
    const rect = state.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
        return;
    }
    // Mise à jour de la taille du canvas
    updateCanvasSize();

    // Mise à jour du renderer
    state.renderer.setPixelRatio(state.lastCanvasSize.pixelRatio ?? 1);
    state.renderer.setSize(state.lastCanvasSize.width, state.lastCanvasSize.height, false);

    // Mise à jour de la caméra
    updateCameraZoom();
}

export function zoomIn() {
    state.zoomLevel *= 0.8;
    state.zoomLevel = Math.max(MIN_ZOOM, state.zoomLevel);
    updateCameraZoom();
}

export function zoomOut() {
    state.zoomLevel *= 1.2;
    state.zoomLevel = Math.min(MAX_ZOOM, state.zoomLevel);
    updateCameraZoom();
}

export function resetZoom() {
    state.zoomLevel = 0.5;
    // Recentre aussi la vue déplacée à la souris.
    state.camera?.position.set(0, 0, state.camera.position.z);
    updateCameraZoom();
}

/**
 * Gestionnaire de la molette de la souris pour le zoom
 */
export function onMouseWheel(event: WheelEvent) {
    event.preventDefault();

    const zoomSpeed = 0.1;
    const delta = event.deltaY > 0 ? 1 + zoomSpeed : 1 - zoomSpeed;

    state.zoomLevel *= delta;
    state.zoomLevel = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, state.zoomLevel));

    updateCameraZoom();
}

/**
 * Mise à jour du zoom de la caméra
 */
function updateCameraZoom() {
    if (!state.canvas || !state.camera) return;
    const rect = state.canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    state.camera.left = (-width / 2) * state.zoomLevel;
    state.camera.right = (width / 2) * state.zoomLevel;
    state.camera.top = (height / 2) * state.zoomLevel;
    state.camera.bottom = (-height / 2) * state.zoomLevel;
    state.camera.updateProjectionMatrix();
}
