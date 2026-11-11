import * as THREE from 'three/webgpu';

export function getContext2d(target: HTMLCanvasElement): CanvasRenderingContext2D {
    const context = target.getContext('2d');
    if (!context) throw new Error('Contexte 2D indisponible.');
    return context;
}

/**
 * Création optimisée de texture de distance (réutilise le canvas cache)
 * @param distanceMM - Distance en millimètres
 * @param sprite - Sprite à mettre à jour (peut être null pour création)
 * @returns Texture créée ou mise à jour
 */
export function createOptimizedDistanceTexture(distanceMM: number, sprite: THREE.Sprite | null = null): THREE.Texture {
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
export function createOptimizedAngleText(
    group: THREE.Group,
    angleDegrees: number,
    startAngle: number,
    angleBetween: number,
    isClockwise: boolean
) {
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
