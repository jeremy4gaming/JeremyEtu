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

/** Flag planted where the best attempt on this level ended. */
export function createRecordFlag(x: number, percent: number) {
    const color = new THREE.Color('#ffbf69');
    const group = new THREE.Group();
    const pole = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 5, 0.07),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6 })
    );
    pole.position.y = 2.5;
    const label = createLabel(`Record ${percent} %`, color);
    label.position.y = 5.3;
    group.add(pole, label);
    group.position.set(x, 1, -1.1);
    return group;
}
