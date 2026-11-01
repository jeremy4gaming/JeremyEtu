import { watchGpuLoss } from '../shared/GpuLoss.ts';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';

// Variables globales pour Three.js et l'état de l'application
export interface Segment {
    distance: number
    angle: number
    direction: THREE.Vector2
    startIndex: number
    endIndex: number
    relativeAngle?: number
}
type DisposableMaterial = THREE.Material & { map?: THREE.Texture | null }
export type Disposable = THREE.Object3D & { geometry?: THREE.BufferGeometry, material?: DisposableMaterial | DisposableMaterial[] }

let scene: THREE.Scene | null = null;
let camera: THREE.OrthographicCamera | null = null;
let renderer: WebGPURenderer | null = null;
let raycaster: THREE.Raycaster | null = null;
let mouse: THREE.Vector2 | null = null;
let points: THREE.Vector2[] = [];          // Tableau des points créés
let lines: THREE.Line[] = [];           // Tableau des lignes entre points
let labels: THREE.Sprite[] = [];          // Tableau des labels de distance
let angleLabels: THREE.Group[] = [];     // Tableau des labels d'angle
let canvas: HTMLCanvasElement | null = null;
let animationFrameId = 0;
let resizeObserver: ResizeObserver | null = null;
let resizeHandler: (() => void) | null = null;
let initializationId = 0;

// Configuration pour la conversion pixels vers millimètres
const PIXELS_PER_MM = 2;

// Variables pour le zoom
let zoomLevel = 1;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 10;

// Variables pour le déplacement des points (drag & drop)
let isDragging = false;
// Déplacement de la vue : appui prolongé sur le fond (hors d'un point) puis glisser.
let isPanning = false;
let panLastX = 0;
let panLastY = 0;
let draggedPointIndex = -1;
let pointMeshes: THREE.Object3D[] = []; // Stockage des références des objets 3D des points

// Variables pour conserver les mesures lors du déplacement
let originalSegments: Segment[] = []; // Segments avec distance, angle absolu et direction
let preservedAngleAtDraggedPoint: number | null = null; // Angle au point déplacé à conserver (si point intermédiaire)

// Variables d'optimisation des performances
let canvasCache: HTMLCanvasElement | null = null; // Cache du canvas pour les textures
let contextCache: CanvasRenderingContext2D | null = null; // Cache du contexte 2D
let tempVector2 = new THREE.Vector2(); // Vecteur temporaire réutilisable
let tempVector3 = new THREE.Vector3(); // Vecteur 3D temporaire réutilisable
let lastCanvasSize: { width: number, height: number, pixelRatio?: number } = { width: 0, height: 0 }; // Cache de la taille du canvas

/**
 * Fonction principale d'initialisation du système de dessin
 * Performance: Initialise une seule fois tous les objets réutilisables
 */
export async function initDrawing(canvasElement: HTMLCanvasElement) {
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
    isPanning = false;
    draggedPointIndex = -1;
    zoomLevel = 0.5;
    initializePerformanceCache();
    await waitForLayout();
    if (currentInitializationId !== initializationId || canvas !== canvasElement || !canvasElement.isConnected) {
        throw new Error("Initialisation du dessin annulee pendant la navigation.");
    }
    await startDrawing(canvasElement, currentInitializationId);
}

function waitForLayout(): Promise<void> {
    return new Promise<void>(resolve => {
        let firstFrame = 0;
        let secondFrame = 0;
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            cancelAnimationFrame(firstFrame);
            cancelAnimationFrame(secondFrame);
            clearTimeout(timeout);
            resolve();
        };
        // Background tabs suspend animation frames. Still finish initialization
        // instead of exhausting Blazor's JS interop timeout while the tab is hidden.
        const timeout = setTimeout(finish, 100);
        firstFrame = requestAnimationFrame(() => {
            secondFrame = requestAnimationFrame(finish);
        });
    });
}

function getContext2d(target: HTMLCanvasElement): CanvasRenderingContext2D {
    const context = target.getContext('2d');
    if (!context) throw new Error("Contexte 2D indisponible.");
    return context;
}

/**
 * Initialise le cache de performance pour éviter les créations d'objets répétées
 */
function initializePerformanceCache() {
    // Création d'un canvas cache pour les textures (évite les créations répétées)
    canvasCache = document.createElement('canvas');
    contextCache = getContext2d(canvasCache);
    
    // Optimisation du contexte 2D
    contextCache.imageSmoothingEnabled = false; // Désactive l'antialiasing pour les performances
}

/**
 * Configuration et démarrage de Three.js optimisé
 */
async function startDrawing(canvasElement: HTMLCanvasElement, currentInitializationId: number) {
    const rect = canvasElement.getBoundingClientRect();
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
    renderer = new WebGPURenderer({ 
        canvas: canvasElement, 
        antialias: true,
        powerPreference: "high-performance" // Utilise le GPU dédié si disponible
    });
    watchGpuLoss(renderer);
    renderer.setPixelRatio(lastCanvasSize.pixelRatio ?? 1);
    renderer.setSize(lastCanvasSize.width, lastCanvasSize.height, false);
    // WebGPURenderer must be initialised (device request) before its first render.
    await renderer.init();
    if (currentInitializationId !== initializationId) return;
    
    // Outils pour la détection de clics optimisés
    raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 10; // Augmente la zone de détection pour les performances
    mouse = new THREE.Vector2();
    
    // Attribution des gestionnaires d'événements avec optimisations
    canvasElement.addEventListener('dblclick', onDoubleClick, { passive: true });
    canvasElement.addEventListener('mousedown', onMouseDown, { passive: true });
    canvasElement.addEventListener('mousemove', onMouseMove, { passive: true });
    canvasElement.addEventListener('mouseup', onMouseUp, { passive: true });
    resizeHandler = throttle(onWindowResize, 100);
    window.addEventListener('resize', resizeHandler, { passive: true });
    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    window.addEventListener('mouseup', endPan, { passive: true });
    resizeObserver = new ResizeObserver(() => onWindowResize());
    resizeObserver.observe(canvasElement.parentElement || canvasElement);
    canvasElement.addEventListener('wheel', onMouseWheel, { passive: false });
    
    console.log("Three.js initialisé avec succès!");
    
    // Démarrage de la boucle de rendu
    animate();
}

/**
 * Fonction de throttling pour limiter la fréquence d'exécution des événements coûteux
 * @param func - Fonction à throttler
 * @param delay - Délai en millisecondes
 */
function throttle<A extends unknown[]>(func: (...args: A) => void, delay: number) {
    let lastCall = 0;
    return function(this: unknown, ...args: A) {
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
    if (!canvas) return;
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
function onDoubleClick(event: MouseEvent) {
    if (!mouse || !camera) return;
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
 * @param event - Événement de souris
 * @param target - Vecteur de destination
 */
function calculateMousePosition(event: MouseEvent, target: THREE.Vector2) {
    if (!canvas) return;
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
function onMouseDown(event: MouseEvent) {
    if (event.detail === 2) return; // Ignorer si c'est un double-clic
    if (!mouse || !raycaster || !camera || !canvas) return;
    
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
    } else if (event.button === 0) {
        // Clic sur le fond : la vue suit la souris tant que le bouton reste enfoncé.
        isPanning = true;
        panLastX = event.clientX;
        panLastY = event.clientY;
        canvas.style.cursor = 'grabbing';
    }
}

/**
 * Déplacement de la caméra (unités monde) pour un glissement de la souris en pixels :
 * le dessin suit le curseur, donc la caméra va dans le sens opposé.
 */
export function panDelta(dxPixels: number, dyPixels: number, viewWidth: number, viewHeight: number, canvasWidth: number, canvasHeight: number) {
    if (!(canvasWidth > 0) || !(canvasHeight > 0)) return { x: 0, y: 0 };
    return { x: -dxPixels * (viewWidth / canvasWidth), y: dyPixels * (viewHeight / canvasHeight) };
}

function onWindowMouseMove(event: MouseEvent) {
    if (!isPanning || !camera || !canvas) return;
    if ((event.buttons & 1) === 0) {
        endPan();
        return;
    }
    const rect = canvas.getBoundingClientRect();
    const move = panDelta(event.clientX - panLastX, event.clientY - panLastY, camera.right - camera.left, camera.top - camera.bottom, rect.width, rect.height);
    camera.position.x += move.x;
    camera.position.y += move.y;
    panLastX = event.clientX;
    panLastY = event.clientY;
}

function endPan() {
    if (!isPanning) return;
    isPanning = false;
    if (canvas) canvas.style.cursor = 'default';
}

/**
 * Sauvegarde optimisée des distances et angles originaux avant déplacement
 * @param startIndex - Index du point à partir duquel sauvegarder
 */
function storeOriginalMeasurements(startIndex: number) {
    // Réinitialisation rapide des arrays (plus performant que = [])
    originalSegments.length = 0;
    preservedAngleAtDraggedPoint = null;

    // Calcul optimisé des segments avec réutilisation de vecteurs temporaires
    for (let i = startIndex; i < points.length - 1; i++) {
        const start = points[i];
        const end = points[i + 1];
        
        // Utilise un vecteur temporaire pour éviter les créations d'objets
        tempVector2.subVectors(end, start);
        
        const segment: Segment = {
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

}

/**
 * Gestionnaire optimisé de déplacement de la souris (drag)
 */
function onMouseMove(event: MouseEvent) {
    if (!isDragging || draggedPointIndex === -1) return;
    if (!mouse || !camera) return;
    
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
function onMouseUp(event: MouseEvent) {
    if (isDragging) {
        isDragging = false;
        draggedPointIndex = -1;
        if (canvas) canvas.style.cursor = 'default';
        
        // Nettoyage des données de sauvegarde
        originalSegments.length = 0;
        preservedAngleAtDraggedPoint = null;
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
    renderer.setPixelRatio(lastCanvasSize.pixelRatio ?? 1);
    renderer.setSize(lastCanvasSize.width, lastCanvasSize.height, false);
    
    // Mise à jour de la caméra
    updateCameraZoom();
}

/**
 * Propagation optimisée du déplacement en conservant les distances et angles
 * @param startIndex - Index du point déplacé
 */
function propagateMovementWithConservation(startIndex: number) {
    if (originalSegments.length === 0) return;

    let currentAbsAngleOfSegment: number;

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
function updateLineOptimized(lineIndex: number, startIndex: number, endIndex: number) {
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
function updateDistanceLabelOptimized(labelIndex: number, startIndex: number, endIndex: number) {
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
 * @param distanceMM - Distance en millimètres
 * @param sprite - Sprite à mettre à jour (peut être null pour création)
 * @returns Texture créée ou mise à jour
 */
function createOptimizedDistanceTexture(distanceMM: number, sprite: THREE.Sprite | null = null): THREE.Texture {
    // Crée un canvas temporaire pour cette texture spécifique
    const tempCanvas = document.createElement('canvas');
    const tempContext = getContext2d(tempCanvas);
    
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
function createOptimizedAngleText(group: THREE.Group, angleDegrees: number, startAngle: number, angleBetween: number, isClockwise: boolean) {
    // Crée un canvas temporaire pour cette texture spécifique
    const tempCanvas = document.createElement('canvas');
    const tempContext = getContext2d(tempCanvas);
    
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
 * @param point - Coordonnées du nouveau point
 */
function addPoint(point: THREE.Vector2) {
    const drawScene = requireScene();
    console.log(`Ajout du point ${points.length + 1} à la position:`, point.x, point.y);
    
    points.push(point);
    
    // Création optimisée du marqueur visuel du point
    const geometry = new THREE.CircleGeometry(5, 12); // Réduit le nombre de segments pour les performances
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const circle = new THREE.Mesh(geometry, material);
    circle.position.set(point.x, point.y, 0.2);
    drawScene.add(circle);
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
function createLineOptimized(start: THREE.Vector2, end: THREE.Vector2) {
    // Création directe du buffer pour de meilleures performances
    const positions = new Float32Array([
        start.x, start.y, 0,
        end.x, end.y, 0
    ]);
    
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    
    const material = new THREE.LineBasicMaterial({ color: 0x0000ff, linewidth: 3 });
    const line = new THREE.Line(geometry, material);
    requireScene().add(line);
    lines.push(line);
}

/**
 * Création optimisée d'un label de distance
 */
function createDistanceLabelOptimized(start: THREE.Vector2, end: THREE.Vector2) {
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
    
    requireScene().add(sprite);
    labels.push(sprite);
}

/**
 * Création optimisée d'un label d'angle
 */
function createAngleLabelOptimized(point1: THREE.Vector2, point2: THREE.Vector2, point3: THREE.Vector2) {
    createAngleLabelAtIndexOptimized(point1, point2, point3, angleLabels.length);
}

/**
 * Mise à jour optimisée d'un label d'angle
 */
function updateAngleLabelOptimized(angleLabelIndex: number, point1Index: number, point2Index: number, point3Index: number) {
    if (angleLabelIndex < angleLabels.length && angleLabelIndex >= 0) {
        const point1 = points[point1Index];
        const point2 = points[point2Index];
        const point3 = points[point3Index];
        
        // Suppression optimisée de l'ancien groupe
        requireScene().remove(angleLabels[angleLabelIndex]);
        
        // Recréation optimisée de l'angle
        createAngleLabelAtIndexOptimized(point1, point2, point3, angleLabelIndex);
    }
}

/**
 * Création optimisée d'un label d'angle à un index spécifique
 */
function createAngleLabelAtIndexOptimized(point1: THREE.Vector2, point2: THREE.Vector2, point3: THREE.Vector2, index: number) {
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
    
    requireScene().add(angleGroup);
    angleLabels[index] = angleGroup;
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

// ...existing code...

function requireScene() {
    if (!scene) throw new Error("Scène de dessin indisponible.");
    return scene;
}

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
        window.removeEventListener('mousemove', onWindowMouseMove);
        window.removeEventListener('mouseup', endPan);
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
        scene.traverse(node => {
            // Meshes, lines and sprites carry a geometry and material; groups carry neither.
            const object = node as Disposable;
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
    void renderer?.dispose().catch(error => console.warn('Libération du renderer échouée :', error));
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
        if (lastPointMesh) scene.remove(lastPointMesh);
    }
    
    // Suppression des éléments associés (ligne, labels)
    if (lines.length > 0) {
        const lastLine = lines.pop();
        if (lastLine) scene.remove(lastLine);
        const lastLabel = labels.pop();
        if (lastLabel) scene.remove(lastLabel);
        
        if (angleLabels.length > 0) {
            const lastAngleLabel = angleLabels.pop();
            if (lastAngleLabel) scene.remove(lastAngleLabel);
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
    // Recentre aussi la vue déplacée à la souris.
    camera?.position.set(0, 0, camera.position.z);
    updateCameraZoom();
}

/**
 * Gestionnaire de la molette de la souris pour le zoom
 */
function onMouseWheel(event: WheelEvent) {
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
