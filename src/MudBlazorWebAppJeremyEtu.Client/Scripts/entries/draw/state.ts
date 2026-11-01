import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';

export interface Segment {
    distance: number;
    angle: number;
    direction: THREE.Vector2;
    startIndex: number;
    endIndex: number;
    relativeAngle?: number;
}

// État partagé du système de dessin : les modules de ce dossier le lisent et l'écrivent ici.
export interface DrawState {
    scene: THREE.Scene | null;
    camera: THREE.OrthographicCamera | null;
    renderer: WebGPURenderer | null;
    raycaster: THREE.Raycaster | null;
    mouse: THREE.Vector2 | null;
    points: THREE.Vector2[];
    lines: THREE.Line[];
    labels: THREE.Sprite[];
    angleLabels: THREE.Group[];
    canvas: HTMLCanvasElement | null;
    animationFrameId: number;
    resizeObserver: ResizeObserver | null;
    resizeHandler: (() => void) | null;
    initializationId: number;
    zoomLevel: number;
    isDragging: boolean;
    isPanning: boolean;
    panLastX: number;
    panLastY: number;
    draggedPointIndex: number;
    pointMeshes: THREE.Object3D[];
    originalSegments: Segment[];
    preservedAngleAtDraggedPoint: number | null;
    canvasCache: HTMLCanvasElement | null;
    contextCache: CanvasRenderingContext2D | null;
    tempVector2: THREE.Vector2;
    tempVector3: THREE.Vector3;
    lastCanvasSize: { width: number; height: number; pixelRatio?: number };
}

export const state: DrawState = {
    scene: null,
    camera: null,
    renderer: null,
    raycaster: null,
    mouse: null,
    points: [],
    lines: [],
    labels: [],
    angleLabels: [],
    canvas: null,
    animationFrameId: 0,
    resizeObserver: null,
    resizeHandler: null,
    initializationId: 0,
    zoomLevel: 1,
    isDragging: false,
    isPanning: false,
    panLastX: 0,
    panLastY: 0,
    draggedPointIndex: -1,
    pointMeshes: [],
    originalSegments: [],
    preservedAngleAtDraggedPoint: null,
    canvasCache: null,
    contextCache: null,
    tempVector2: new THREE.Vector2(),
    tempVector3: new THREE.Vector3(),
    lastCanvasSize: { width: 0, height: 0 },
};
