import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.js';

// Variables globales pour Three.js et l'état de l'application
let scene, camera, renderer, raycaster, mouse;
let points = [];          // Tableau des points créés
let lines = [];           // Tableau des lignes entre points
let labels = [];          // Tableau des labels de distance
let angleLabels = [];     // Tableau des labels d'angle
let canvas;
let animationFrameId = 0;
let resizeObserver = null;
let resizeHandler = null;
let initializationId = 0;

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
let preservedAngleAtDraggedPoint = null; // Angle au point déplacé à conserver (si point intermédiaire)
let preservedAngleAtPrevPoint = null; // Angle au point précédent à conserver

// Variables d'optimisation des performances
let canvasCache = null; // Cache du canvas pour les textures
let contextCache = null; // Cache du contexte 2D
let tempVector2 = new THREE.Vector2(); // Vecteur temporaire réutilisable
let tempVector3 = new THREE.Vector3(); // Vecteur 3D temporaire réutilisable
let lastCanvasSize = { width: 0, height: 0 }; // Cache de la taille du canvas

/**
 * Fonction principale d'initialisation du système de dessin
 * Performance: Initialise une seule fois tous les objets réutilisables
 */
export async function initDrawing(canvasElement) {
    disposeDrawing();
    const currentInitializationId = initializationId;
    canvas = canvasElement;
    if (!canvas?.isConnected) {
        throw new Error("Canvas de dessin indisponible.");
    }

    points = [];
    lines = [];
    labels = [];
    angleLabels = [];
    pointMeshes = [];
    isDragging = false;
    draggedPointIndex = -1;
    zoomLevel = 0.5;
    initializePerformanceCache();
    await waitForLayout();
    if (currentInitializationId !== initializationId || canvas !== canvasElement || !canvasElement.isConnected) {
        throw new Error("Initialisation du dessin annulee pendant la navigation.");
    }
    startDrawing();
}

function waitForLayout() {
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

/**
 * Initialise le cache de performance pour éviter les créations d'objets répétées
 */
function initializePerformanceCache() {
    // Création d'un canvas cache pour les textures (évite les créations répétées)
    canvasCache = document.createElement('canvas');
    contextCache = canvasCache.getContext('2d');
    
    // Optimisation du contexte 2D
    contextCache.imageSmoothingEnabled = false; // Désactive l'antialiasing pour les performances
}

/**
 * Configuration et démarrage de Three.js optimisé
 */
function startDrawing() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
        throw new Error("La zone de dessin n'a pas de dimensions valides.");
    }
    
    console.log("Canvas trouvé, initialisation de Three.js...");
    
    // Initialisation de la scène Three.js avec optimisations
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf0f0f0); // Fond gris clair
    
    // Mise en cache des dimensions pour éviter les recalculs
    updateCanvasSize();
    
    // Caméra orthographique optimisée pour une vue 2D parfaite
    const initialZoom = 0.5;
    camera = new THREE.OrthographicCamera(
        (-lastCanvasSize.width / 2) * initialZoom, 
        (lastCanvasSize.width / 2) * initialZoom,
        (lastCanvasSize.height / 2) * initialZoom, 
        (-lastCanvasSize.height / 2) * initialZoom,
        1, 1000
    );
    camera.position.z = 10;
    zoomLevel = initialZoom;
    
    // Configuration du renderer avec optimisations de performance
    renderer = new THREE.WebGLRenderer({ 
        canvas: canvas, 
        antialias: true,
        powerPreference: "high-performance", // Utilise le GPU dédié si disponible
        preserveDrawingBuffer: false // Optimisation mémoire
    });
    renderer.setPixelRatio(lastCanvasSize.pixelRatio);
    renderer.setSize(lastCanvasSize.width, lastCanvasSize.height, false);
    
    // Outils pour la détection de clics optimisés
    raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 10; // Augmente la zone de détection pour les performances
    mouse = new THREE.Vector2();
    
    // Attribution des gestionnaires d'événements avec optimisations
    canvas.addEventListener('dblclick', onDoubleClick, { passive: true });
    canvas.addEventListener('mousedown', onMouseDown, { passive: true });
    canvas.addEventListener('mousemove', onMouseMove, { passive: true });
    canvas.addEventListener('mouseup', onMouseUp, { passive: true });
    resizeHandler = throttle(onWindowResize, 100);
    window.addEventListener('resize', resizeHandler, { passive: true });
    resizeObserver = new ResizeObserver(() => onWindowResize());
    resizeObserver.observe(canvas.parentElement || canvas);
    canvas.addEventListener('wheel', onMouseWheel, { passive: false });
    
    console.log("Three.js initialisé avec succès!");
    
    // Démarrage de la boucle de rendu
    animate();
}

/**
 * Fonction de throttling pour limiter la fréquence d'exécution des événements coûteux
 * @param {Function} func - Fonction à throttler
 * @param {number} delay - Délai en millisecondes
 */
function throttle(func, delay) {
    let lastCall = 0;
    return function(...args) {
        const now = Date.now();
        if (now - lastCall >= delay) {
            lastCall = now;
            func.apply(this, args);
        }
    };
}

/**
 * Met à jour et cache la taille du canvas pour éviter les recalculs répétés
 */
function updateCanvasSize() {
    const rect = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    
    lastCanvasSize = {
        width: rect.width,
        height: rect.height,
        pixelRatio: pixelRatio
    };
    
}

/**
 * Gestionnaire optimisé de double-clic pour créer un nouveau point
 */
function onDoubleClick(event) {
    // Utilise les vecteurs cache pour éviter les créations d'objets
    calculateMousePosition(event, mouse);
    
    // Conversion optimisée vers coordonnées monde 3D
    tempVector3.set(mouse.x, mouse.y, 0);
    tempVector3.unproject(camera);
    
    tempVector2.set(tempVector3.x, tempVector3.y);
    addPoint(tempVector2.clone()); // Clone uniquement nécessaire ici
}

/**
 * Calcule la position de la souris de manière optimisée (réutilise les objets)
 * @param {Event} event - Événement de souris
 * @param {THREE.Vector2} target - Vecteur de destination
 */
function calculateMousePosition(event, target) {
    // Utilise getBoundingClientRect pour une position précise
    const rect = canvas.getBoundingClientRect();
    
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
function onMouseDown(event) {
    if (event.detail === 2) return; // Ignorer si c'est un double-clic
    
    // Calcul optimisé de la position de la souris
    calculateMousePosition(event, mouse);
    
    // Détection optimisée de clic sur un point existant
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(pointMeshes);
    
    if (intersects.length > 0) {
        // Début du déplacement avec optimisations
        isDragging = true;
        draggedPointIndex = pointMeshes.indexOf(intersects[0].object);
        canvas.style.cursor = 'move';
        
        // Sauvegarde optimisée des mesures originales
        storeOriginalMeasurements(draggedPointIndex);
    }
}

/**
 * Sauvegarde optimisée des distances et angles originaux avant déplacement
 * @param {number} startIndex - Index du point à partir duquel sauvegarder
 */
function storeOriginalMeasurements(startIndex) {
    // Réinitialisation rapide des arrays (plus performant que = [])
    originalSegments.length = 0;
    preservedAngleAtDraggedPoint = null;
    preservedAngleAtPrevPoint = null;

    // Calcul optimisé des segments avec réutilisation de vecteurs temporaires
    for (let i = startIndex; i < points.length - 1; i++) {
        const start = points[i];
        const end = points[i + 1];
        
        // Utilise un vecteur temporaire pour éviter les créations d'objets
        tempVector2.subVectors(end, start);
        
        const segment = {
            distance: tempVector2.length(),
            angle: Math.atan2(tempVector2.y, tempVector2.x),
            direction: tempVector2.clone().normalize(), // Clone nécessaire pour la conservation
            startIndex: i,
            endIndex: i + 1
        };
        
        originalSegments.push(segment);
    }
    
    // Calcul optimisé des angles relatifs
    for (let i = 0; i < originalSegments.length - 1; i++) {
        let relativeAngle = originalSegments[i + 1].angle - originalSegments[i].angle;
        
        // Normalisation optimisée de l'angle
        while (relativeAngle > Math.PI) relativeAngle -= 2 * Math.PI;
        while (relativeAngle < -Math.PI) relativeAngle += 2 * Math.PI;
        
        originalSegments[i + 1].relativeAngle = relativeAngle;
    }

    // Calcul optimisé de l'angle au point déplacé (si intermédiaire)
    if (startIndex > 0 && startIndex < points.length - 1) {
        const p_prev = points[startIndex - 1];
        const p_curr = points[startIndex];
        const p_next = points[startIndex + 1];

        // Calcul des angles avec réutilisation de calculs
        const angleIn = Math.atan2(p_curr.y - p_prev.y, p_curr.x - p_prev.x);
        const angleOut = Math.atan2(p_next.y - p_curr.y, p_next.x - p_curr.x);
        
        let angle = angleOut - angleIn;
        while (angle > Math.PI) angle -= 2 * Math.PI;
        while (angle < -Math.PI) angle += 2 * Math.PI;
        preservedAngleAtDraggedPoint = angle;
    }

    // Calcul optimisé de l'angle au point précédent
    if (startIndex > 1) {
        const p_prevprev = points[startIndex - 2];
        const p_prev = points[startIndex - 1];
        const p_curr = points[startIndex];

        const angleIn = Math.atan2(p_prev.y - p_prevprev.y, p_prev.x - p_prevprev.x);
        const angleOut = Math.atan2(p_curr.y - p_prev.y, p_curr.x - p_prev.x);
        
        let angle = angleOut - angleIn;
        while (angle > Math.PI) angle -= 2 * Math.PI;
        while (angle < -Math.PI) angle += 2 * Math.PI;
        preservedAngleAtPrevPoint = angle;
    }
}

/**
 * Gestionnaire optimisé de déplacement de la souris (drag)
 */
function onMouseMove(event) {
    if (!isDragging || draggedPointIndex === -1) return;
    
    // Calcul optimisé de la position
    calculateMousePosition(event, mouse);
    
    tempVector3.set(mouse.x, mouse.y, 0);
    tempVector3.unproject(camera);
    
    // Mise à jour directe de la position (évite la création d'objets)
    const point = points[draggedPointIndex];
    point.set(tempVector3.x, tempVector3.y);
    pointMeshes[draggedPointIndex].position.set(tempVector3.x, tempVector3.y, 0);
    
    // Propagation optimisée du déplacement
    propagateMovementWithConservation(draggedPointIndex);
    
    // Mise à jour optimisée de l'affichage (batch updates)
    updateAllConnectedElementsOptimized();
}

/**
 * Gestionnaire optimisé de fin de déplacement d'un point (mouse up)
 */
function onMouseUp(event) {
    if (isDragging) {
        isDragging = false;
        draggedPointIndex = -1;
        canvas.style.cursor = 'default';
        
        // Nettoyage des données de sauvegarde
        originalSegments.length = 0;
        preservedAngleAtDraggedPoint = null;
        preservedAngleAtPrevPoint = null;
    }
}

/**
 * Gestionnaire optimisé de redimensionnement de la fenêtre
 */
function onWindowResize() {
    if (!canvas?.isConnected || !renderer || !camera) {
        return;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
        return;
    }
    // Mise à jour de la taille du canvas
    updateCanvasSize();
    
    // Mise à jour du renderer
    renderer.setPixelRatio(lastCanvasSize.pixelRatio);
    renderer.setSize(lastCanvasSize.width, lastCanvasSize.height, false);
    
    // Mise à jour de la caméra
    updateCameraZoom();
}

/**
 * Propagation optimisée du déplacement en conservant les distances et angles
 * @param {number} startIndex - Index du point déplacé
 */
function propagateMovementWithConservation(startIndex) {
    if (originalSegments.length === 0) return;

    let currentAbsAngleOfSegment;

    // Gestion optimisée du premier segment
    if (startIndex + 1 < points.length) {
        const p_dragged = points[startIndex];

        if (startIndex > 0 && startIndex < points.length - 1 && preservedAngleAtDraggedPoint !== null) {
            const p_prev = points[startIndex - 1];
            
            // Calcul optimisé de l'angle avec réutilisation de variables
            const dx = p_dragged.x - p_prev.x;
            const dy = p_dragged.y - p_prev.y;
            const angle_v_dragged_from_prev = Math.atan2(dy, dx);
            
            currentAbsAngleOfSegment = angle_v_dragged_from_prev + preservedAngleAtDraggedPoint;
        } else {
            const p_next = points[startIndex + 1];
            currentAbsAngleOfSegment = Math.atan2(p_next.y - p_dragged.y, p_next.x - p_dragged.x);
        }

        // Calcul optimisé de la nouvelle position
        const segmentInfo = originalSegments[0];
        const cos = Math.cos(currentAbsAngleOfSegment);
        const sin = Math.sin(currentAbsAngleOfSegment);
        
        const nextPoint = points[startIndex + 1];
        nextPoint.x = p_dragged.x + cos * segmentInfo.distance;
        nextPoint.y = p_dragged.y + sin * segmentInfo.distance;
        
        pointMeshes[startIndex + 1].position.set(nextPoint.x, nextPoint.y, 0);
    } else {
        return; 
    }

    // Recalcul optimisé des points suivants
    for (let i = 1; i < originalSegments.length; i++) {
        const segmentData = originalSegments[i];
        const pointToUpdateIndex = startIndex + i + 1;
        
        if (pointToUpdateIndex >= points.length) break;
        
        if (segmentData.relativeAngle !== undefined) {
            currentAbsAngleOfSegment += segmentData.relativeAngle;
        }
        
        // Calcul direct optimisé
        const cos = Math.cos(currentAbsAngleOfSegment);
        const sin = Math.sin(currentAbsAngleOfSegment);
        const previousPoint = points[pointToUpdateIndex - 1];
        const currentPoint = points[pointToUpdateIndex];
        
        currentPoint.x = previousPoint.x + cos * segmentData.distance;
        currentPoint.y = previousPoint.y + sin * segmentData.distance;
        
        pointMeshes[pointToUpdateIndex].position.set(currentPoint.x, currentPoint.y, 0);
    }
}

/**
 * Mise à jour optimisée de tous les éléments visuels (batch processing)
 */
function updateAllConnectedElementsOptimized() {
    // Mise à jour des lignes - chaque ligne connecte le point i au point i+1
    for (let i = 0; i < lines.length && i < points.length - 1; i++) {
        updateLineOptimized(i, i, i + 1);
    }
    
    // Mise à jour des labels de distance - chaque label correspond à une ligne
    for (let i = 0; i < labels.length && i < points.length - 1; i++) {
        updateDistanceLabelOptimized(i, i, i + 1);
    }
    
    // Mise à jour des labels d'angle - chaque angle nécessite 3 points consécutifs
    for (let i = 0; i < angleLabels.length && i + 2 < points.length; i++) {
        updateAngleLabelOptimized(i, i, i + 1, i + 2);
    }
}

/**
 * Mise à jour optimisée d'une ligne spécifique (accès direct aux buffers)
 */
function updateLineOptimized(lineIndex, startIndex, endIndex) {
    if (lineIndex < lines.length) {
        const start = points[startIndex];
        const end = points[endIndex];
        
        // Accès direct au buffer pour de meilleures performances
        const positions = lines[lineIndex].geometry.attributes.position.array;
        positions[0] = start.x;
        positions[1] = start.y;
        positions[3] = end.x;
        positions[4] = end.y;
        
        lines[lineIndex].geometry.attributes.position.needsUpdate = true;
    }
}

/**
 * Mise à jour optimisée d'un label de distance (réutilise le canvas cache)
 */
function updateDistanceLabelOptimized(labelIndex, startIndex, endIndex) {
    if (labelIndex < labels.length) {
        const start = points[startIndex];
        const end = points[endIndex];
        
        // Calcul optimisé de la distance
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const distanceMM = Math.round(distance / PIXELS_PER_MM * 10) / 10;
        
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
        const label = labels[labelIndex];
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

/**
 * Création optimisée de texture de distance (réutilise le canvas cache)
 * @param {number} distanceMM - Distance en millimètres
 * @param {THREE.Sprite} sprite - Sprite à mettre à jour (peut être null pour création)
 * @returns {THREE.Texture} - Texture créée ou mise à jour
 */
function createOptimizedDistanceTexture(distanceMM, sprite = null) {
    // Crée un canvas temporaire pour cette texture spécifique
    const tempCanvas = document.createElement('canvas');
    const tempContext = tempCanvas.getContext('2d');
    
    tempCanvas.width = 160;
    tempCanvas.height = 40;
    
    // Clear optimisé
    tempContext.clearRect(0, 0, 160, 40);
    
    // Fond avec bordure (optimisé)
    tempContext.fillStyle = 'rgba(255, 255, 255, 0.9)';
    tempContext.fillRect(0, 0, 160, 40);
    tempContext.strokeStyle = 'black';
    tempContext.lineWidth = 1;
    tempContext.strokeRect(0, 0, 160, 40);
    
    // Texte optimisé
    tempContext.fillStyle = 'black';
    tempContext.font = 'bold 16px Arial';
    tempContext.textAlign = 'center';
    tempContext.fillText(`${distanceMM}mm`, 80, 25);
    
    // Création d'une nouvelle texture pour chaque label
    const texture = new THREE.CanvasTexture(tempCanvas);
    
    if (sprite && sprite.material) {
        // Dispose de l'ancienne texture pour éviter les fuites mémoire
        if (sprite.material.map) {
            sprite.material.map.dispose();
        }
        sprite.material.map = texture;
        sprite.material.needsUpdate = true;
    }
    
    return texture;
}

/**
 * Création optimisée du texte d'angle
 */
function createOptimizedAngleText(group, angleDegrees, startAngle, angleBetween, isClockwise) {
    // Crée un canvas temporaire pour cette texture spécifique
    const tempCanvas = document.createElement('canvas');
    const tempContext = tempCanvas.getContext('2d');
    
    tempCanvas.width = 100;
    tempCanvas.height = 30;
    
    tempContext.clearRect(0, 0, 100, 30);
    tempContext.fillStyle = 'rgba(255, 255, 0, 0.9)';
    tempContext.fillRect(0, 0, 100, 30);
    tempContext.strokeStyle = 'black';
    tempContext.lineWidth = 1;
    tempContext.strokeRect(0, 0, 100, 30);
    
    tempContext.fillStyle = 'black';
    tempContext.font = 'bold 14px Arial';
    tempContext.textAlign = 'center';
    tempContext.fillText(`${angleDegrees}°`, 50, 20);
    
    // Création optimisée du sprite avec texture unique
    const texture = new THREE.CanvasTexture(tempCanvas);
    const textMaterial = new THREE.SpriteMaterial({ map: texture });
    const textSprite = new THREE.Sprite(textMaterial);
    
    // Position optimisée du texte
    const sweepAngle = isClockwise ? -angleBetween : angleBetween;
    const midAngle = startAngle + sweepAngle / 2;
    const textRadius = 55; // 30 + 25
    const textX = Math.cos(midAngle) * textRadius;
    const textY = Math.sin(midAngle) * textRadius;
    
    textSprite.position.set(textX, textY, 0);
    textSprite.scale.set(40, 12, 1);
    group.add(textSprite);
}

/**
 * Ajout optimisé d'un nouveau point et création des éléments visuels associés
 * @param {THREE.Vector2} point - Coordonnées du nouveau point
 */
function addPoint(point) {
    console.log(`Ajout du point ${points.length + 1} à la position:`, point.x, point.y);
    
    points.push(point);
    
    // Création optimisée du marqueur visuel du point
    const geometry = new THREE.CircleGeometry(5, 12); // Réduit le nombre de segments pour les performances
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const circle = new THREE.Mesh(geometry, material);
    circle.position.set(point.x, point.y, 0.2);
    scene.add(circle);
    pointMeshes.push(circle);
    
    // Création optimisée des éléments connectés
    if (points.length > 1) {
        const prevPoint = points[points.length - 2];
        createLineOptimized(prevPoint, point);
        createDistanceLabelOptimized(prevPoint, point);
        
        if (points.length > 2) {
            const prevPrevPoint = points[points.length - 3];
            createAngleLabelOptimized(prevPrevPoint, prevPoint, point);
        }
    }
    
    console.log(`Point ajouté. Total: ${points.length} points`);
}

/**
 * Création optimisée d'une ligne entre deux points
 */
function createLineOptimized(start, end) {
    // Création directe du buffer pour de meilleures performances
    const positions = new Float32Array([
        start.x, start.y, 0,
        end.x, end.y, 0
    ]);
    
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    
    const material = new THREE.LineBasicMaterial({ color: 0x0000ff, linewidth: 3 });
    const line = new THREE.Line(geometry, material);
    scene.add(line);
    lines.push(line);
}

/**
 * Création optimisée d'un label de distance
 */
function createDistanceLabelOptimized(start, end) {
    // Calculs optimisés
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const distanceMM = Math.round(distance / PIXELS_PER_MM * 10) / 10;
    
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
    
    scene.add(sprite);
    labels.push(sprite);
}

/**
 * Création optimisée d'un label d'angle
 */
function createAngleLabelOptimized(point1, point2, point3) {
    createAngleLabelAtIndexOptimized(point1, point2, point3, angleLabels.length);
}

/**
 * Mise à jour optimisée d'un label d'angle
 */
function updateAngleLabelOptimized(angleLabelIndex, point1Index, point2Index, point3Index) {
    if (angleLabelIndex < angleLabels.length && angleLabelIndex >= 0) {
        const point1 = points[point1Index];
        const point2 = points[point2Index];
        const point3 = points[point3Index];
        
        // Suppression optimisée de l'ancien groupe
        scene.remove(angleLabels[angleLabelIndex]);
        
        // Recréation optimisée de l'angle
        createAngleLabelAtIndexOptimized(point1, point2, point3, angleLabelIndex);
    }
}

/**
 * Création optimisée d'un label d'angle à un index spécifique
 */
function createAngleLabelAtIndexOptimized(point1, point2, point3, index) {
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
    const angle2 = Math.atan2(v2NormY, v2NormX);
    
    const dotProduct = Math.max(-1, Math.min(1, v1NormX * v2NormX + v1NormY * v2NormY));
    let angleBetween = Math.acos(dotProduct);
    let angleDegrees = Math.round(angleBetween * 180 / Math.PI * 10) / 10;
    
    const crossProduct = v1NormX * v2NormY - v1NormY * v2NormX;
    
    // Création optimisée du groupe d'angle
    const angleGroup = new THREE.Group();
    
    // Création optimisée de l'arc
    createOptimizedArc(angleGroup, angle1, angleBetween, crossProduct < 0);
    
    // Création optimisée du texte d'angle
    createOptimizedAngleText(angleGroup, angleDegrees, angle1, angleBetween, crossProduct < 0);
    
    // Position du groupe
    angleGroup.position.set(point2.x, point2.y, 0);
    
    scene.add(angleGroup);
    angleLabels[index] = angleGroup;
}

/**
 * Création optimisée d'un arc pour les angles
 */
function createOptimizedArc(group, startAngle, angleBetween, isClockwise) {
    const radius = 30;
    const segments = Math.max(8, Math.ceil(angleBetween / (Math.PI / 16))); // Segments adaptatifs
    const arcPoints = [];
    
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

// ...existing code...

/**
 * Fonction d'animation principale (boucle de rendu)
 */
function animate() {
    animationFrameId = requestAnimationFrame(animate);
    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

export function disposeDrawing() {
    initializationId += 1;
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
    }
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (resizeHandler) {
        window.removeEventListener('resize', resizeHandler);
        resizeHandler = null;
    }
    if (canvas) {
        canvas.removeEventListener('dblclick', onDoubleClick);
        canvas.removeEventListener('mousedown', onMouseDown);
        canvas.removeEventListener('mousemove', onMouseMove);
        canvas.removeEventListener('mouseup', onMouseUp);
        canvas.removeEventListener('wheel', onMouseWheel);
    }
    if (scene) {
        scene.traverse(object => {
            object.geometry?.dispose();
            if (Array.isArray(object.material)) {
                object.material.forEach(material => {
                    material.map?.dispose();
                    material.dispose();
                });
            } else {
                object.material?.map?.dispose();
                object.material?.dispose();
            }
        });
    }
    renderer?.dispose();
    renderer = null;
    scene = null;
    camera = null;
    raycaster = null;
    mouse = null;
    canvas = null;
}

// Fonctions exportées pour les boutons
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
    
    console.log("Dessin effacé");
}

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
    
    console.log("Dernier point annulé");
}

export function zoomIn() {
    zoomLevel *= 0.8;
    zoomLevel = Math.max(MIN_ZOOM, zoomLevel);
    updateCameraZoom();
}

export function zoomOut() {
    zoomLevel *= 1.2;
    zoomLevel = Math.min(MAX_ZOOM, zoomLevel);
    updateCameraZoom();
}

export function resetZoom() {
    zoomLevel = 0.5;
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
    if (!canvas || !camera) return;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    
    camera.left = (-width / 2) * zoomLevel;
    camera.right = (width / 2) * zoomLevel;
    camera.top = (height / 2) * zoomLevel;
    camera.bottom = (-height / 2) * zoomLevel;
    camera.updateProjectionMatrix();
}

// Test au chargement du module
console.log("=== MODULE DRAW.RAZOR.JS CHARGÉ ===");
console.log("Date/heure:", new Date().toLocaleString());
console.log("THREE.js disponible:", typeof THREE !== 'undefined');
