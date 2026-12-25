// What stands on the ground along a course: the finish arch, and the flag of the best try.
import * as THREE from 'three/webgpu';
import { createLabel } from './label.ts';
import { INK, WHITE, glow, gradient, halo, plain, roundedBox, shade, shining, solid } from './shapes.ts';

const BANNER = { columns: 10, rows: 2, cell: 0.36 };

function checkeredBanner(accent: THREE.Color) {
    const { columns, rows, cell } = BANNER;
    const width = columns * cell;
    const height = rows * cell;
    const squares = Array.from({ length: columns * rows }, (_, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        return plain(new THREE.BoxGeometry(cell, cell, 0.06), (column + row) % 2 === 0 ? INK : WHITE).translate(
            (column + 0.5) * cell - width / 2,
            (row + 0.5) * cell - height / 2,
            0.16
        );
    });
    return [plain(roundedBox(width + 0.24, height + 0.24, 0.3, 0.12), accent), ...squares];
}

/** The runner stops in the middle of it, in front of its posts. */
export function createFinishArch(x: number, floor: number, accent: THREE.Color) {
    const post = () => gradient(roundedBox(0.42, 5.4, 0.7, 0.16), shade(accent, 0.3), accent);
    const banner = checkeredBanner(accent).map((part) => part.translate(0, 5.1, 0));
    const arch = solid([post().translate(-1.7, 2.7, 0), post().translate(1.7, 2.7, 0), ...banner]);
    arch.add(shining([halo(3, accent, 0.6).translate(0, 2.4, 0)], glow()));
    arch.position.set(x, floor, -1);
    return arch;
}

export function createRecordFlag(x: number, floor: number, percent: number) {
    const color = new THREE.Color('#ffbf69');
    const group = new THREE.Group();
    const pole = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 5, 0.07),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6 })
    );
    pole.position.y = 2.5;
    const label = createLabel(`Record ${percent} %`, color);
    label.position.y = 5.3;
    group.add(pole, label);
    group.position.set(x, floor, -1.1);
    return group;
}
