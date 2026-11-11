import type * as THREE from 'three/webgpu';
import { addPoint, updateAllConnectedElementsOptimized } from './geometry.ts';
import { panDelta } from './layout.ts';
import { state } from './state.ts';
import { propagateMovementWithConservation, storeOriginalMeasurements } from './drag.ts';
import { required } from '../../shared/required.ts';

/**
 * Gestionnaire optimisé de double-clic pour créer un nouveau point
 */
export function onDoubleClick(event: MouseEvent) {
    if (!state.mouse || !state.camera) return;
    // Utilise les vecteurs cache pour éviter les créations d'objets
    calculateMousePosition(event, state.mouse);

    // Conversion optimisée vers coordonnées monde 3D
    state.tempVector3.set(state.mouse.x, state.mouse.y, 0);
    state.tempVector3.unproject(state.camera);

    state.tempVector2.set(state.tempVector3.x, state.tempVector3.y);
    addPoint(state.tempVector2.clone()); // Clone uniquement nécessaire ici
}

/**
 * Calcule la position de la souris de manière optimisée (réutilise les objets)
 * @param event - Événement de souris
 * @param target - Vecteur de destination
 */
function calculateMousePosition(event: MouseEvent, target: THREE.Vector2) {
    if (!state.canvas) return;
    // Utilise getBoundingClientRect pour une position précise
    const rect = state.canvas.getBoundingClientRect();

    // Calcul de la position relative au canvas
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // Conversion en coordonnées normalisées (-1 à +1)
    target.x = (x / rect.width) * 2 - 1;
    target.y = -(y / rect.height) * 2 + 1;
}

/**
 * Gestionnaire optimisé de début de déplacement d'un point
 */
export function onMouseDown(event: MouseEvent) {
    if (event.detail === 2) return; // Ignorer si c'est un double-clic
    if (!state.mouse || !state.raycaster || !state.camera || !state.canvas) return;

    // Calcul optimisé de la position de la souris
    calculateMousePosition(event, state.mouse);

    // Détection optimisée de clic sur un point existant
    state.raycaster.setFromCamera(state.mouse, state.camera);
    const intersects = state.raycaster.intersectObjects(state.pointMeshes);

    const hit = intersects[0];
    if (hit !== undefined) {
        // Début du déplacement avec optimisations
        state.isDragging = true;
        state.draggedPointIndex = state.pointMeshes.indexOf(hit.object);
        state.canvas.style.cursor = 'move';

        // Sauvegarde optimisée des mesures originales
        storeOriginalMeasurements(state.draggedPointIndex);
    } else if (event.button === 0) {
        // Clic sur le fond : la vue suit la souris tant que le bouton reste enfoncé.
        state.isPanning = true;
        state.panLastX = event.clientX;
        state.panLastY = event.clientY;
        state.canvas.style.cursor = 'grabbing';
    }
}

export function onWindowMouseMove(event: MouseEvent) {
    if (!state.isPanning || !state.camera || !state.canvas) return;
    if ((event.buttons & 1) === 0) {
        endPan();
        return;
    }
    const rect = state.canvas.getBoundingClientRect();
    const move = panDelta(
        event.clientX - state.panLastX,
        event.clientY - state.panLastY,
        state.camera.right - state.camera.left,
        state.camera.top - state.camera.bottom,
        rect.width,
        rect.height
    );
    state.camera.position.x += move.x;
    state.camera.position.y += move.y;
    state.panLastX = event.clientX;
    state.panLastY = event.clientY;
}

export function endPan() {
    if (!state.isPanning) return;
    state.isPanning = false;
    if (state.canvas) state.canvas.style.cursor = 'default';
}

/**
 * Gestionnaire optimisé de déplacement de la souris (drag)
 */
export function onMouseMove(event: MouseEvent) {
    if (!state.isDragging || state.draggedPointIndex === -1) return;
    if (!state.mouse || !state.camera) return;

    // Calcul optimisé de la position
    calculateMousePosition(event, state.mouse);

    state.tempVector3.set(state.mouse.x, state.mouse.y, 0);
    state.tempVector3.unproject(state.camera);

    // Mise à jour directe de la position (évite la création d'objets)
    const index = state.draggedPointIndex;
    const point = required(state.points[index], `points[${index}]`);
    point.set(state.tempVector3.x, state.tempVector3.y);
    const mesh = required(state.pointMeshes[index], `pointMeshes[${index}]`);
    mesh.position.set(state.tempVector3.x, state.tempVector3.y, 0);

    // Propagation optimisée du déplacement
    propagateMovementWithConservation(state.draggedPointIndex);

    // Mise à jour optimisée de l'affichage (batch updates)
    updateAllConnectedElementsOptimized();
}

/**
 * Gestionnaire optimisé de fin de déplacement d'un point (mouse up)
 */
export function onMouseUp(_event: MouseEvent) {
    if (state.isDragging) {
        state.isDragging = false;
        state.draggedPointIndex = -1;
        if (state.canvas) state.canvas.style.cursor = 'default';

        // Nettoyage des données de sauvegarde
        state.originalSegments.length = 0;
        state.preservedAngleAtDraggedPoint = null;
    }
}
