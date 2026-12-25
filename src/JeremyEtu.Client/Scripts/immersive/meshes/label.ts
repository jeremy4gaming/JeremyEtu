// A name, or a few words, that hang in the scene.
import * as THREE from 'three/webgpu';

export function createLabel(text: string, color: THREE.Color) {
    const canvas = document.createElement('canvas');
    canvas.width = 224;
    canvas.height = 72;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas context unavailable');
    context.fillStyle = 'rgba(8, 11, 22, 0.78)';
    context.strokeStyle = `#${color.getHexString()}`;
    context.lineWidth = 4;
    context.roundRect(6, 8, 212, 56, 28);
    context.fill();
    context.stroke();
    context.fillStyle = '#f8fafc';
    context.font = '700 32px "Space Grotesk", system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 112, 38, 184);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false })
    );
    // A name stays readable in front of the platforms.
    sprite.renderOrder = 1;
    sprite.scale.set(2.3, 0.74, 1);
    return sprite;
}

/** The name of a runner, over its head. */
export function createNameLabel(name: string, color: THREE.ColorRepresentation) {
    const label = createLabel(name, new THREE.Color(color));
    label.position.y = 1.15;
    return label;
}
