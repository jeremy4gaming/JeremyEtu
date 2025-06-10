import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.171.0/build/three.module.js';

// Variables globales pour Three.js et l'état de l'application
let scene, camera, renderer, raycaster, mouse;
let points = [];          // Tableau des points créés
let lines = [];           // Tableau des lignes entre points
let labels = [];          // Tableau des labels de distance
let angleLabels = [];     // Tableau des labels d'angle
let canvas;

// Configuration pour la conversion pixels vers millimètres
const PIXELS_PER_MM = 2;

// Variables pour le zoom
let zoomLevel = 1;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 10;

// Variables pour le déplacement des points (drag & drop)
let isDragging = false;
let draggedPointIndex = -1;
let pointMeshes = []; // Stockage des références des objets 3D des points

// Variables pour conserver les mesures lors du déplacement
let originalSegments = []; // Segments avec distance, angle absolu et direction
let isDragStarted = false;

/**
 * Fonction principale d'initialisation du système de dessin
 */
export function initDrawing() {
    startDrawing();
}

/**
 * Configuration et démarrage de Three.js
 */
function startDrawing() {
    canvas = document.getElementById('drawingCanvas');
    
    // Initialisation de la scène Three.js
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf0f0f0); // Fond gris clair
    
    // Calcul des dimensions du canvas avec gestion de la haute résolution
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const pixelRatio = window.devicePixelRatio || 1;
    
    // Configuration du canvas pour éviter le flou sur les écrans haute résolution
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    
    // Caméra orthographique pour une vue 2D parfaite
    const initialZoom = 0.5; // Zoom initial pour voir les éléments plus grands
    camera = new THREE.OrthographicCamera(
        (-width / 2) * initialZoom, (width / 2) * initialZoom,
        (height / 2) * initialZoom, (-height / 2) * initialZoom,
        1, 1000
    );
    camera.position.z = 10;
    zoomLevel = initialZoom;
    
    // Configuration du renderer
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setSize(width * pixelRatio, height * pixelRatio, false);
    renderer.setPixelRatio(1); // Géré manuellement pour éviter les problèmes
    
    // Outils pour la détection de clics sur les objets
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();
    
    // Attribution des gestionnaires d'événements
    canvas.addEventListener('dblclick', onDoubleClick);     // Double-clic pour créer un point
    canvas.addEventListener('mousedown', onMouseDown);      // Début du déplacement d'un point
    canvas.addEventListener('mousemove', onMouseMove);      // Déplacement en cours
    canvas.addEventListener('mouseup', onMouseUp);          // Fin du déplacement
    window.addEventListener('resize', onWindowResize);      // Redimensionnement de la fenêtre
    canvas.addEventListener('wheel', onMouseWheel, { passive: false }); // Zoom avec la molette
    
    // Démarrage de la boucle de rendu
    animate();
}

/**
 * Gestionnaire de double-clic pour créer un nouveau point
 */
function onDoubleClick(event) {
    // Conversion des coordonnées écran vers coordonnées normalisées (-1 à 1)
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / canvas.clientWidth) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / canvas.clientHeight) * 2 + 1;
    
    // Conversion vers coordonnées monde 3D
    const vector = new THREE.Vector3(mouse.x, mouse.y, 0);
    vector.unproject(camera);
    
    const newPoint = new THREE.Vector2(vector.x, vector.y);
    addPoint(newPoint);
}

/**
 * Gestionnaire de début de déplacement d'un point
 */
function onMouseDown(event) {
    if (event.detail === 2) return; // Ignorer si c'est un double-clic
    
    // Conversion des coordonnées pour la détection
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / canvas.clientWidth) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / canvas.clientHeight) * 2 + 1;
    
    // Détection de clic sur un point existant
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(pointMeshes);
    
    if (intersects.length > 0) {
        // Début du déplacement
        isDragging = true;
        isDragStarted = false;
        draggedPointIndex = pointMeshes.indexOf(intersects[0].object);
        canvas.style.cursor = 'move';
        
        // Sauvegarde des mesures originales pour conservation
        storeOriginalMeasurements(draggedPointIndex);
    }
}

/**
 * Sauvegarde des distances et angles originaux avant déplacement
 * @param {number} startIndex - Index du point à partir duquel sauvegarder
 */
function storeOriginalMeasurements(startIndex) {
    originalSegments = [];
    
    // Stockage de chaque segment avec ses propriétés complètes
    for (let i = startIndex; i < points.length - 1; i++) {
        const start = points[i];
        const end = points[i + 1];
        const vector = new THREE.Vector2().subVectors(end, start);
        
        const segment = {
            distance: vector.length(),                    // Distance du segment
            angle: Math.atan2(vector.y, vector.x),      // Angle absolu du segment
            direction: vector.normalize(),               // Direction normalisée
            startIndex: i,
            endIndex: i + 1
        };
        
        originalSegments.push(segment);
    }
    
    // Calcul des angles relatifs entre segments consécutifs
    for (let i = 0; i < originalSegments.length - 1; i++) {
        const currentAngle = originalSegments[i].angle;
        const nextAngle = originalSegments[i + 1].angle;
        let relativeAngle = nextAngle - currentAngle;
        
        // Normalisation de l'angle entre -π et π
        while (relativeAngle > Math.PI) relativeAngle -= 2 * Math.PI;
        while (relativeAngle < -Math.PI) relativeAngle += 2 * Math.PI;
        
        originalSegments[i + 1].relativeAngle = relativeAngle;
    }
}

/**
 * Gestionnaire de déplacement de la souris (drag)
 */
function onMouseMove(event) {
    if (!isDragging || draggedPointIndex === -1) return;
    
    // Conversion des coordonnées
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / canvas.clientWidth) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / canvas.clientHeight) * 2 + 1;
    
    // Conversion vers coordonnées monde
    const vector = new THREE.Vector3(mouse.x, mouse.y, 0);
    vector.unproject(camera);
    
    const newPosition = new THREE.Vector2(vector.x, vector.y);
    
    // Mise à jour de la position du point déplacé
    points[draggedPointIndex] = newPosition;
    pointMeshes[draggedPointIndex].position.set(newPosition.x, newPosition.y, 0);
    
    // Propagation du déplacement avec conservation des mesures
    propagateMovementWithConservation(draggedPointIndex);
    
    // Mise à jour de l'affichage
    updateAllConnectedElements();
}

/**
 * Propagation du déplacement en conservant les distances et angles originaux
 * @param {number} startIndex - Index du point déplacé
 */
function propagateMovementWithConservation(startIndex) {
    if (originalSegments.length === 0 || startIndex >= points.length - 1) return;
    
    // Calcul de l'angle actuel du premier segment après le point déplacé
    let currentAngle;
    if (startIndex + 1 < points.length) {
        const firstSegment = originalSegments[0];
        const currentVector = new THREE.Vector2().subVectors(points[startIndex + 1], points[startIndex]);
        currentAngle = Math.atan2(currentVector.y, currentVector.x);
        
        // Ajustement de la position pour conserver la distance originale
        const direction = new THREE.Vector2(Math.cos(currentAngle), Math.sin(currentAngle));
        const newFirstPoint = points[startIndex].clone().add(direction.multiplyScalar(firstSegment.distance));
        points[startIndex + 1] = newFirstPoint;
        pointMeshes[startIndex + 1].position.set(newFirstPoint.x, newFirstPoint.y, 0);
    }
    
    // Recalcul de tous les points suivants en conservant les angles relatifs
    for (let i = 1; i < originalSegments.length; i++) {
        const segment = originalSegments[i];
        const pointIndex = startIndex + i + 1;
        
        if (pointIndex >= points.length) break;
        
        // Application de l'angle relatif original
        if (segment.relativeAngle !== undefined) {
            currentAngle += segment.relativeAngle;
        }
        
        // Calcul de la nouvelle position
        const direction = new THREE.Vector2(Math.cos(currentAngle), Math.sin(currentAngle));
        const startPoint = points[pointIndex - 1];
        const newPosition = startPoint.clone().add(direction.multiplyScalar(segment.distance));
        
        // Mise à jour du point
        points[pointIndex] = newPosition;
        pointMeshes[pointIndex].position.set(newPosition.x, newPosition.y, 0);
    }
}

/**
 * Gestionnaire de fin de déplacement
 */
function onMouseUp(event) {
    if (isDragging) {
        isDragging = false;
        draggedPointIndex = -1;
        canvas.style.cursor = 'default';
        
        // Nettoyage des données temporaires
        originalSegments = [];
        isDragStarted = false;
    }
}

/**
 * Mise à jour de tous les éléments visuels (lignes, labels de distance et d'angle)
 */
function updateAllConnectedElements() {
    // Mise à jour de toutes les lignes
    for (let i = 0; i < lines.length; i++) {
        updateLine(i, i + 1);
    }
    
    // Mise à jour de tous les labels de distance
    for (let i = 0; i < labels.length; i++) {
        updateDistanceLabel(i, i + 1);
    }
    
    // Mise à jour de tous les labels d'angle
    for (let i = 0; i < angleLabels.length; i++) {
        updateAngleLabel(i, i + 1, i + 2);
    }
}

/**
 * Mise à jour d'une ligne spécifique
 * @param {number} startIndex - Index du point de début
 * @param {number} endIndex - Index du point de fin
 */
function updateLine(startIndex, endIndex) {
    const lineIndex = startIndex;
    if (lineIndex < lines.length) {
        const start = points[startIndex];
        const end = points[endIndex];
        
        // Mise à jour des positions dans la géométrie
        const positions = lines[lineIndex].geometry.attributes.position.array;
        positions[0] = start.x;
        positions[1] = start.y;
        positions[2] = 0;
        positions[3] = end.x;
        positions[4] = end.y;
        positions[5] = 0;
        
        lines[lineIndex].geometry.attributes.position.needsUpdate = true;
    }
}

/**
 * Mise à jour d'un label de distance existant
 * @param {number} startIndex - Index du point de début
 * @param {number} endIndex - Index du point de fin
 */
function updateDistanceLabel(startIndex, endIndex) {
    const labelIndex = startIndex;
    if (labelIndex < labels.length) {
        const start = points[startIndex];
        const end = points[endIndex];
        const distance = start.distanceTo(end);
        const distanceMM = Math.round(distance / PIXELS_PER_MM * 10) / 10;
        
        // Position au milieu du segment
        const midpoint = new THREE.Vector2().addVectors(start, end).multiplyScalar(0.5);
        
        // Calcul de l'angle pour orienter le texte
        const vector = new THREE.Vector2().subVectors(end, start);
        const angle = Math.atan2(vector.y, vector.x);
        
        // Position au-dessus du segment (perpendiculaire)
        const perpendicular = new THREE.Vector2(-vector.y, vector.x).normalize();
        const labelPosition = midpoint.clone().add(perpendicular.multiplyScalar(15));
        
        // Mise à jour de la position du sprite
        labels[labelIndex].position.set(labelPosition.x, labelPosition.y, 0);
        
        // Orientation du sprite selon le vecteur (éviter l'envers)
        let rotationAngle = angle;
        if (Math.abs(rotationAngle) > Math.PI / 2) {
            rotationAngle += Math.PI;
        }
        labels[labelIndex].rotation.z = rotationAngle;
        
        // Recréation de la texture avec la nouvelle distance
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.width = 160;
        canvas.height = 40;
        
        context.clearRect(0, 0, 160, 40);
        context.fillStyle = 'rgba(255, 255, 255, 0.9)';
        context.fillRect(0, 0, 160, 40);
        context.strokeStyle = 'black';
        context.lineWidth = 1;
        context.strokeRect(0, 0, 160, 40);
        
        context.fillStyle = 'black';
        context.font = 'bold 16px Arial';
        context.textAlign = 'center';
        context.fillText(`${distanceMM}mm`, 80, 25);
        
        const texture = new THREE.CanvasTexture(canvas);
        labels[labelIndex].material.map = texture;
        labels[labelIndex].material.needsUpdate = true;
    }
}

/**
 * Mise à jour d'un label d'angle existant
 * @param {number} point1Index - Index du premier point
 * @param {number} point2Index - Index du point central
 * @param {number} point3Index - Index du troisième point
 */
function updateAngleLabel(point1Index, point2Index, point3Index) {
    const angleLabelIndex = point2Index - 1;
    if (angleLabelIndex < angleLabels.length && angleLabelIndex >= 0) {
        const point1 = points[point1Index];
        const point2 = points[point2Index];
        const point3 = points[point3Index];
        
        // Suppression de l'ancien groupe d'angle
        scene.remove(angleLabels[angleLabelIndex]);
        
        // Recréation de l'angle avec les nouvelles positions
        createAngleLabelAtIndex(point1, point2, point3, angleLabelIndex);
    }
}

/**
 * Création d'un label d'angle à un index spécifique
 * @param {THREE.Vector2} point1 - Premier point
 * @param {THREE.Vector2} point2 - Point central
 * @param {THREE.Vector2} point3 - Troisième point
 * @param {number} index - Index où placer le label
 */
function createAngleLabelAtIndex(point1, point2, point3, index) {
    // Calcul des vecteurs depuis le point central
    const vector1 = new THREE.Vector2().subVectors(point1, point2).normalize();
    const vector2 = new THREE.Vector2().subVectors(point3, point2).normalize();
    
    // Angles absolus des vecteurs
    const angle1 = Math.atan2(vector1.y, vector1.x);
    const angle2 = Math.atan2(vector2.y, vector2.x);
    
    // Calcul de l'angle entre les vecteurs (toujours ≤ 180°)
    let angleBetween = Math.acos(Math.max(-1, Math.min(1, vector1.dot(vector2))));
    let angleDegrees = angleBetween * 180 / Math.PI;
    angleDegrees = Math.round(angleDegrees * 10) / 10;
    
    // Détermination du sens de rotation (produit vectoriel en 2D)
    const crossProduct = vector1.x * vector2.y - vector1.y * vector2.x;
    
    // Création d'un nouveau groupe pour l'arc et le texte
    const angleGroup = new THREE.Group();
    
    // Création de l'arc de cercle
    const radius = 30;
    const arcPoints = [];
    const segments = 32;
    const visibleSegments = Math.ceil((angleBetween / (2 * Math.PI)) * segments);
    
    // Direction de l'arc selon le sens de rotation
    let startAngle = angle1;
    let sweepAngle = angleBetween;
    
    if (crossProduct < 0) {
        sweepAngle = -angleBetween; // Sens horaire
    }
    
    // Génération des points de l'arc
    for (let i = 0; i <= visibleSegments; i++) {
        const t = i / visibleSegments;
        const currentAngle = startAngle + t * sweepAngle;
        const x = Math.cos(currentAngle) * radius;
        const y = Math.sin(currentAngle) * radius;
        arcPoints.push(new THREE.Vector3(x, y, 0));
    }
    
    // Création de la ligne de l'arc
    const arcLineGeometry = new THREE.BufferGeometry().setFromPoints(arcPoints);
    const arcLineMaterial = new THREE.LineBasicMaterial({ 
        color: 0xff6600, 
        linewidth: 3
    });
    const arcLine = new THREE.Line(arcLineGeometry, arcLineMaterial);
    angleGroup.add(arcLine);
    
    // Création du texte de l'angle
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 100;
    canvas.height = 30;
    
    // Fond jaune pour distinguer des distances
    context.clearRect(0, 0, 100, 30);
    context.fillStyle = 'rgba(255, 255, 0, 0.9)';
    context.fillRect(0, 0, 100, 30);
    context.strokeStyle = 'black';
    context.lineWidth = 1;
    context.strokeRect(0, 0, 100, 30);
    
    // Texte de l'angle
    context.fillStyle = 'black';
    context.font = 'bold 14px Arial';
    context.textAlign = 'center';
    context.fillText(`${angleDegrees}°`, 50, 20);
    
    // Sprite pour le texte
    const texture = new THREE.CanvasTexture(canvas);
    const textMaterial = new THREE.SpriteMaterial({ map: texture });
    const textSprite = new THREE.Sprite(textMaterial);
    
    // Position du texte au milieu de l'arc, à l'extérieur
    const midAngle = startAngle + sweepAngle / 2;
    const textRadius = radius + 25;
    const textX = Math.cos(midAngle) * textRadius;
    const textY = Math.sin(midAngle) * textRadius;
    
    textSprite.position.set(textX, textY, 0);
    textSprite.scale.set(40, 12, 1);
    angleGroup.add(textSprite);
    
    // Position du groupe au point central
    angleGroup.position.set(point2.x, point2.y, 0);
    
    scene.add(angleGroup);
    angleLabels[index] = angleGroup;
}

/**
 * Gestionnaire de redimensionnement de la fenêtre
 */
function onWindowResize() {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const pixelRatio = window.devicePixelRatio || 1;
    
    // Réajustement de la taille physique du canvas
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    
    // Mise à jour de la caméra
    camera.left = (-width / 2) * zoomLevel;
    camera.right = (width / 2) * zoomLevel;
    camera.top = (height / 2) * zoomLevel;
    camera.bottom = (-height / 2) * zoomLevel;
    camera.updateProjectionMatrix();
    
    // Mise à jour du renderer
    renderer.setSize(width * pixelRatio, height * pixelRatio, false);
    renderer.setPixelRatio(1);
}

/**
 * Mise à jour des éléments connectés à un point spécifique
 * @param {number} pointIndex - Index du point modifié
 */
function updateConnectedElements(pointIndex) {
    // Mise à jour de la ligne précédente (si elle existe)
    if (pointIndex > 0) {
        updateLine(pointIndex - 1, pointIndex);
        updateDistanceLabel(pointIndex - 1, pointIndex);
    }
    
    // Mise à jour de la ligne suivante (si elle existe)
    if (pointIndex < points.length - 1) {
        updateLine(pointIndex, pointIndex + 1);
        updateDistanceLabel(pointIndex, pointIndex + 1);
    }
    
    // Mise à jour des angles
    if (pointIndex > 0 && pointIndex < points.length - 1) {
        // Angle au point courant
        updateAngleLabel(pointIndex - 1, pointIndex, pointIndex + 1);
    }
    
    if (pointIndex > 1) {
        // Angle au point précédent
        updateAngleLabel(pointIndex - 2, pointIndex - 1, pointIndex);
    }
    
    if (pointIndex < points.length - 2) {
        // Angle au point suivant
        updateAngleLabel(pointIndex, pointIndex + 1, pointIndex + 2);
    }
}

/**
 * Création d'un label de distance orienté selon le vecteur
 * @param {THREE.Vector2} start - Point de début
 * @param {THREE.Vector2} end - Point de fin
 */
function createDistanceLabel(start, end) {
    const distance = start.distanceTo(end);
    const distanceMM = Math.round(distance / PIXELS_PER_MM * 10) / 10;
    
    // Position au milieu du segment
    const midpoint = new THREE.Vector2().addVectors(start, end).multiplyScalar(0.5);
    
    // Calcul de l'angle pour orienter le texte
    const vector = new THREE.Vector2().subVectors(end, start);
    const angle = Math.atan2(vector.y, vector.x);
    
    // Création du canvas pour le texte
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 160;
    canvas.height = 40;
    
    // Fond avec bordure
    context.clearRect(0, 0, 160, 40);
    context.fillStyle = 'rgba(255, 255, 255, 0.9)';
    context.fillRect(0, 0, 160, 40);
    context.strokeStyle = 'black';
    context.lineWidth = 1;
    context.strokeRect(0, 0, 160, 40);
    
    // Texte de la distance
    context.fillStyle = 'black';
    context.font = 'bold 16px Arial';
    context.textAlign = 'center';
    context.fillText(`${distanceMM}mm`, 80, 25);
    
    // Création du sprite avec texture
    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({ map: texture });
    const sprite = new THREE.Sprite(material);
    
    // Position au-dessus du segment (perpendiculaire)
    const perpendicular = new THREE.Vector2(-vector.y, vector.x).normalize();
    const labelPosition = midpoint.clone().add(perpendicular.multiplyScalar(15));
    
    sprite.position.set(labelPosition.x, labelPosition.y, 0);
    sprite.scale.set(60, 15, 1);
    
    // Orientation du sprite selon le vecteur (éviter l'envers)
    let rotationAngle = angle;
    if (Math.abs(rotationAngle) > Math.PI / 2) {
        rotationAngle += Math.PI;
    }
    sprite.rotation.z = rotationAngle;
    
    scene.add(sprite);
    labels.push(sprite);
}

/**
 * Création d'un label d'angle avec arc de cercle
 * @param {THREE.Vector2} point1 - Premier point (début du premier vecteur)
 * @param {THREE.Vector2} point2 - Point central (sommet de l'angle)
 * @param {THREE.Vector2} point3 - Troisième point (fin du second vecteur)
 */
function createAngleLabel(point1, point2, point3) {
    // Calcul des vecteurs depuis le point central
    const vector1 = new THREE.Vector2().subVectors(point1, point2).normalize();
    const vector2 = new THREE.Vector2().subVectors(point3, point2).normalize();
    
    // Angles absolus des vecteurs
    const angle1 = Math.atan2(vector1.y, vector1.x);
    const angle2 = Math.atan2(vector2.y, vector2.x);
    
    // Calcul de l'angle entre les vecteurs (toujours ≤ 180°)
    let angleBetween = Math.acos(Math.max(-1, Math.min(1, vector1.dot(vector2))));
    let angleDegrees = angleBetween * 180 / Math.PI;
    angleDegrees = Math.round(angleDegrees * 10) / 10;
    
    // Détermination du sens de rotation (produit vectoriel en 2D)
    const crossProduct = vector1.x * vector2.y - vector1.y * vector2.x;
    
    // Groupe pour contenir l'arc et le texte
    const angleGroup = new THREE.Group();
    
    // Création de l'arc de cercle
    const radius = 30;
    const arcPoints = [];
    const segments = 32;
    const visibleSegments = Math.ceil((angleBetween / (2 * Math.PI)) * segments);
    
    // Direction de l'arc selon le sens de rotation
    let startAngle = angle1;
    let sweepAngle = angleBetween;
    
    if (crossProduct < 0) {
        sweepAngle = -angleBetween; // Sens horaire
    }
    
    // Génération des points de l'arc
    for (let i = 0; i <= visibleSegments; i++) {
        const t = i / visibleSegments;
        const currentAngle = startAngle + t * sweepAngle;
        const x = Math.cos(currentAngle) * radius;
        const y = Math.sin(currentAngle) * radius;
        arcPoints.push(new THREE.Vector3(x, y, 0));
    }
    
    // Création de la ligne de l'arc
    const arcLineGeometry = new THREE.BufferGeometry().setFromPoints(arcPoints);
    const arcLineMaterial = new THREE.LineBasicMaterial({ 
        color: 0xff6600, 
        linewidth: 3
    });
    const arcLine = new THREE.Line(arcLineGeometry, arcLineMaterial);
    angleGroup.add(arcLine);
    
    // Création du texte de l'angle
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 100;
    canvas.height = 30;
    
    // Fond jaune pour distinguer des distances
    context.clearRect(0, 0, 100, 30);
    context.fillStyle = 'rgba(255, 255, 0, 0.9)';
    context.fillRect(0, 0, 100, 30);
    context.strokeStyle = 'black';
    context.lineWidth = 1;
    context.strokeRect(0, 0, 100, 30);
    
    // Texte de l'angle
    context.fillStyle = 'black';
    context.font = 'bold 14px Arial';
    context.textAlign = 'center';
    context.fillText(`${angleDegrees}°`, 50, 20);
    
    // Sprite pour le texte
    const texture = new THREE.CanvasTexture(canvas);
    const textMaterial = new THREE.SpriteMaterial({ map: texture });
    const textSprite = new THREE.Sprite(textMaterial);
    
    // Position du texte au milieu de l'arc, à l'extérieur
    const midAngle = startAngle + sweepAngle / 2;
    const textRadius = radius + 25;
    const textX = Math.cos(midAngle) * textRadius;
    const textY = Math.sin(midAngle) * textRadius;
    
    textSprite.position.set(textX, textY, 0);
    textSprite.scale.set(40, 12, 1);
    angleGroup.add(textSprite);
    
    // Position du groupe au point central
    angleGroup.position.set(point2.x, point2.y, 0);
    
    scene.add(angleGroup);
    angleLabels.push(angleGroup);
}

/**
 * Ajout d'un nouveau point et création des éléments visuels associés
 * @param {THREE.Vector2} point - Coordonnées du nouveau point
 */
function addPoint(point) {
    points.push(point);
    
    // Création du marqueur visuel du point (cercle rouge)
    const geometry = new THREE.CircleGeometry(5, 16);
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const circle = new THREE.Mesh(geometry, material);
    circle.position.set(point.x, point.y, 0);
    scene.add(circle);
    pointMeshes.push(circle);
    
    // Création d'une ligne si c'est au moins le deuxième point
    if (points.length > 1) {
        const prevPoint = points[points.length - 2];
        createLine(prevPoint, point);
        createDistanceLabel(prevPoint, point);
        
        // Création de l'angle si c'est au moins le troisième point
        if (points.length > 2) {
            const prevPrevPoint = points[points.length - 3];
            createAngleLabel(prevPrevPoint, prevPoint, point);
        }
    }
}

/**
 * Création d'une ligne entre deux points
 * @param {THREE.Vector2} start - Point de début
 * @param {THREE.Vector2} end - Point de fin
 */
function createLine(start, end) {
    const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(start.x, start.y, 0),
        new THREE.Vector3(end.x, end.y, 0)
    ]);
    
    const material = new THREE.LineBasicMaterial({ color: 0x0000ff, linewidth: 3 });
    const line = new THREE.Line(geometry, material);
    scene.add(line);
    lines.push(line);
}

/**
 * Fonction de nettoyage appelée lors de l'effacement du dessin
 */
export function clearDrawing() {
    if (!scene) return;
    
    // Suppression de tous les objets de la scène
    while(scene.children.length > 0) {
        scene.remove(scene.children[0]);
    }
    
    // Réinitialisation des tableaux
    points = [];
    lines = [];
    labels = [];
    angleLabels = [];
    pointMeshes = [];
}

/**
 * Annulation du dernier point créé
 */
export function undoLastPoint() {
    if (points.length === 0 || !scene) return;
    
    points.pop();
    
    // Suppression du dernier point visuel
    if (pointMeshes.length > 0) {
        const lastPointMesh = pointMeshes.pop();
        scene.remove(lastPointMesh);
    }
    
    // Suppression des éléments associés (ligne, labels)
    if (lines.length > 0) {
        scene.remove(lines.pop());
        scene.remove(labels.pop());
        
        if (angleLabels.length > 0) {
            scene.remove(angleLabels.pop());
        }
    }
}

/**
 * Réinitialisation du dessin (suppression de tous les points, lignes et labels)
 */
export function resetDrawing() {
    // Suppression de tous les points
    for (let i = 0; i < pointMeshes.length; i++) {
        scene.remove(pointMeshes[i]);
    }
    points = [];
    pointMeshes = [];
    
    // Suppression de toutes les lignes
    for (let i = 0; i < lines.length; i++) {
        scene.remove(lines[i]);
    }
    lines = [];
    
    // Suppression de tous les labels de distance
    for (let i = 0; i < labels.length; i++) {
        scene.remove(labels[i]);
    }
    labels = [];
    
    // Suppression de tous les labels d'angle
    for (let i = 0; i < angleLabels.length; i++) {
        scene.remove(angleLabels[i]);
    }
    angleLabels = [];
}

/**
 * Réinitialisation de la caméra et du zoom
 */
export function resetCamera() {
    // Réinitialisation de la position de la caméra
    camera.position.set(0, 0, 10);
    zoomLevel = 1;
    
    // Réinitialisation des matrices de projection et de vue
    camera.updateProjectionMatrix();
}

/**
 * Zoom avant (augmentation du niveau de zoom)
 */
export function zoomIn() {
    zoomLevel *= 0.8; // Réduction de la valeur pour zoomer avant
    zoomLevel = Math.max(MIN_ZOOM, zoomLevel);
    updateCameraZoom();
}

/**
 * Zoom arrière (diminution du niveau de zoom)
 */
export function zoomOut() {
    zoomLevel *= 1.2; // Augmentation de la valeur pour dézoomer
    zoomLevel = Math.min(MAX_ZOOM, zoomLevel);
    updateCameraZoom();
}

/**
 * Retour au zoom initial
 */
export function resetZoom() {
    zoomLevel = 0.5; // Retour au zoom initial
    updateCameraZoom();
}

/**
 * Gestionnaire de la molette de la souris pour le zoom
 */
function onMouseWheel(event) {
    event.preventDefault();
    
    const zoomSpeed = 0.1;
    const delta = event.deltaY > 0 ? 1 + zoomSpeed : 1 - zoomSpeed;
    
    zoomLevel *= delta;
    zoomLevel = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomLevel));
    
    updateCameraZoom();
}

/**
 * Mise à jour du zoom de la caméra
 */
function updateCameraZoom() {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    
    camera.left = (-width / 2) * zoomLevel;
    camera.right = (width / 2) * zoomLevel;
    camera.top = (height / 2) * zoomLevel;
    camera.bottom = (-height / 2) * zoomLevel;
    camera.updateProjectionMatrix();
}

/**
 * Fonction d'animation principale (boucle de rendu)
 */
function animate() {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
}
