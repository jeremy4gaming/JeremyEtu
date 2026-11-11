import * as THREE from 'three';
import { state } from './state.ts';
import { createOptimizedAngleText, createOptimizedDistanceTexture } from './texture.ts';
import { required } from '../../shared/required.ts';

const PIXELS_PER_MM = 2;

const pointAt = (index: number) => required(state.points[index], `points[${index}]`);

function requireScene() {
    if (!state.scene) throw new Error('Scène de dessin indisponible.');
    return state.scene;
}

/**
 * Ajout optimisé d'un nouveau point et création des éléments visuels associés
 * @param point - Coordonnées du nouveau point
 */
export function addPoint(point: THREE.Vector2) {
    const drawScene = requireScene();
    console.log(`Ajout du point ${state.points.length + 1} à la position:`, point.x, point.y);

    state.points.push(point);

    // Création optimisée du marqueur visuel du point
    const geometry = new THREE.CircleGeometry(5, 12); // Réduit le nombre de segments pour les performances
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const circle = new THREE.Mesh(geometry, material);
    circle.position.set(point.x, point.y, 0.2);
    drawScene.add(circle);
    state.pointMeshes.push(circle);

    // Création optimisée des éléments connectés
    if (state.points.length > 1) {
        const prevPoint = required(state.points[state.points.length - 2], 'points[length - 2]');
        createLineOptimized(prevPoint, point);
        createDistanceLabelOptimized(prevPoint, point);

        if (state.points.length > 2) {
            const prevPrevPoint = required(state.points[state.points.length - 3], 'points[length - 3]');
            createAngleLabelOptimized(prevPrevPoint, prevPoint, point);
        }
    }

    console.log(`Point ajouté. Total: ${state.points.length} points`);
}

/**
 * Création optimisée d'une ligne entre deux points
 */
function createLineOptimized(start: THREE.Vector2, end: THREE.Vector2) {
    // Création directe du buffer pour de meilleures performances
    const positions = new Float32Array([start.x, start.y, 0, end.x, end.y, 0]);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.LineBasicMaterial({ color: 0x0000ff, linewidth: 3 });
    const line = new THREE.Line(geometry, material);
    requireScene().add(line);
    state.lines.push(line);
}

/**
 * Création optimisée d'un label de distance
 */
function createDistanceLabelOptimized(start: THREE.Vector2, end: THREE.Vector2) {
    // Calculs optimisés
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const distanceMM = Math.round((distance / PIXELS_PER_MM) * 10) / 10;

    // Position optimisée
    const midX = (start.x + end.x) * 0.5;
    const midY = (start.y + end.y) * 0.5;
    const angle = Math.atan2(dy, dx);

    const perpX = -dy / distance;
    const perpY = dx / distance;
    const labelX = midX + perpX * 15;
    const labelY = midY + perpY * 15;

    // Création optimisée de la texture (sans passer null comme sprite)
    const texture = createOptimizedDistanceTexture(distanceMM);
    const material = new THREE.SpriteMaterial({ map: texture });
    const sprite = new THREE.Sprite(material);

    sprite.position.set(labelX, labelY, 0);
    sprite.scale.set(60, 15, 1);

    // Orientation optimisée
    let rotationAngle = angle;
    if (Math.abs(rotationAngle) > Math.PI / 2) {
        rotationAngle += Math.PI;
    }
    sprite.rotation.z = rotationAngle;

    requireScene().add(sprite);
    state.labels.push(sprite);
}

/**
 * Création optimisée d'un label d'angle
 */
function createAngleLabelOptimized(point1: THREE.Vector2, point2: THREE.Vector2, point3: THREE.Vector2) {
    createAngleLabelAtIndexOptimized(point1, point2, point3, state.angleLabels.length);
}

/**
 * Mise à jour optimisée d'un label d'angle
 */
function updateAngleLabelOptimized(
    angleLabelIndex: number,
    point1Index: number,
    point2Index: number,
    point3Index: number
) {
    if (angleLabelIndex < state.angleLabels.length && angleLabelIndex >= 0) {
        const point1 = pointAt(point1Index);
        const point2 = pointAt(point2Index);
        const point3 = pointAt(point3Index);

        // Suppression optimisée de l'ancien groupe
        requireScene().remove(required(state.angleLabels[angleLabelIndex], `angleLabels[${angleLabelIndex}]`));

        // Recréation optimisée de l'angle
        createAngleLabelAtIndexOptimized(point1, point2, point3, angleLabelIndex);
    }
}

/**
 * Création optimisée d'un label d'angle à un index spécifique
 */
function createAngleLabelAtIndexOptimized(
    point1: THREE.Vector2,
    point2: THREE.Vector2,
    point3: THREE.Vector2,
    index: number
) {
    // Calculs optimisés des vecteurs
    const v1x = point1.x - point2.x;
    const v1y = point1.y - point2.y;
    const v1Length = Math.sqrt(v1x * v1x + v1y * v1y);
    const v1NormX = v1x / v1Length;
    const v1NormY = v1y / v1Length;

    const v2x = point3.x - point2.x;
    const v2y = point3.y - point2.y;
    const v2Length = Math.sqrt(v2x * v2x + v2y * v2y);
    const v2NormX = v2x / v2Length;
    const v2NormY = v2y / v2Length;

    // Calculs optimisés des angles
    const angle1 = Math.atan2(v1NormY, v1NormX);

    const dotProduct = Math.max(-1, Math.min(1, v1NormX * v2NormX + v1NormY * v2NormY));
    let angleBetween = Math.acos(dotProduct);
    let angleDegrees = Math.round(((angleBetween * 180) / Math.PI) * 10) / 10;

    const crossProduct = v1NormX * v2NormY - v1NormY * v2NormX;

    // Création optimisée du groupe d'angle
    const angleGroup = new THREE.Group();

    // Création optimisée de l'arc
    createOptimizedArc(angleGroup, angle1, angleBetween, crossProduct < 0);

    // Création optimisée du texte d'angle
    createOptimizedAngleText(angleGroup, angleDegrees, angle1, angleBetween, crossProduct < 0);

    // Position du groupe
    angleGroup.position.set(point2.x, point2.y, 0);

    requireScene().add(angleGroup);
    state.angleLabels[index] = angleGroup;
}

/**
 * Création optimisée d'un arc pour les angles
 */
function createOptimizedArc(group: THREE.Group, startAngle: number, angleBetween: number, isClockwise: boolean) {
    const radius = 30;
    const segments = Math.max(8, Math.ceil(angleBetween / (Math.PI / 16))); // Segments adaptatifs
    const arcPoints: THREE.Vector3[] = [];

    const sweepAngle = isClockwise ? -angleBetween : angleBetween;

    // Génération optimisée des points
    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const currentAngle = startAngle + t * sweepAngle;
        const x = Math.cos(currentAngle) * radius;
        const y = Math.sin(currentAngle) * radius;
        arcPoints.push(new THREE.Vector3(x, y, 0));
    }

    // Création optimisée de la géométrie
    const arcLineGeometry = new THREE.BufferGeometry().setFromPoints(arcPoints);
    const arcLineMaterial = new THREE.LineBasicMaterial({ color: 0xff6600, linewidth: 3 });
    const arcLine = new THREE.Line(arcLineGeometry, arcLineMaterial);
    group.add(arcLine);
}

/**
 * Mise à jour optimisée de tous les éléments visuels (batch processing)
 */
export function updateAllConnectedElementsOptimized() {
    // Mise à jour des lignes - chaque ligne connecte le point i au point i+1
    for (let i = 0; i < state.lines.length && i < state.points.length - 1; i++) {
        updateLineOptimized(i, i, i + 1);
    }

    // Mise à jour des labels de distance - chaque label correspond à une ligne
    for (let i = 0; i < state.labels.length && i < state.points.length - 1; i++) {
        updateDistanceLabelOptimized(i, i, i + 1);
    }

    // Mise à jour des labels d'angle - chaque angle nécessite 3 points consécutifs
    for (let i = 0; i < state.angleLabels.length && i + 2 < state.points.length; i++) {
        updateAngleLabelOptimized(i, i, i + 1, i + 2);
    }
}

/**
 * Mise à jour optimisée d'une ligne spécifique (accès direct aux buffers)
 */
function updateLineOptimized(lineIndex: number, startIndex: number, endIndex: number) {
    if (lineIndex < state.lines.length) {
        const start = pointAt(startIndex);
        const end = pointAt(endIndex);

        // Accès direct au buffer pour de meilleures performances
        const line = required(state.lines[lineIndex], `lines[${lineIndex}]`);
        const attribute = required(line.geometry.attributes['position'], 'line position attribute');
        const positions = attribute.array;
        positions[0] = start.x;
        positions[1] = start.y;
        positions[3] = end.x;
        positions[4] = end.y;

        attribute.needsUpdate = true;
    }
}

/**
 * Mise à jour optimisée d'un label de distance (réutilise le canvas cache)
 */
function updateDistanceLabelOptimized(labelIndex: number, startIndex: number, endIndex: number) {
    if (labelIndex < state.labels.length) {
        const start = pointAt(startIndex);
        const end = pointAt(endIndex);

        // Calcul optimisé de la distance
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const distanceMM = Math.round((distance / PIXELS_PER_MM) * 10) / 10;

        // Calculs optimisés des positions
        const midX = (start.x + end.x) * 0.5;
        const midY = (start.y + end.y) * 0.5;
        const angle = Math.atan2(dy, dx);

        // Calcul de la position perpendiculaire optimisé
        const perpX = -dy / distance;
        const perpY = dx / distance;
        const labelX = midX + perpX * 15;
        const labelY = midY + perpY * 15;

        // Mise à jour directe de la position
        const label = required(state.labels[labelIndex], `labels[${labelIndex}]`);
        label.position.set(labelX, labelY, 0);

        // Orientation optimisée
        let rotationAngle = angle;
        if (Math.abs(rotationAngle) > Math.PI / 2) {
            rotationAngle += Math.PI;
        }
        label.rotation.z = rotationAngle;

        // Création optimisée de la texture (réutilise le canvas cache)
        createOptimizedDistanceTexture(distanceMM, label);
    }
}
