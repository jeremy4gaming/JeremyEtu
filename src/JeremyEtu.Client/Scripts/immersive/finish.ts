// Both ends of a course: the ground before the start line, and the finish arch.
import * as THREE from 'three/webgpu';
import type { LevelObjectData } from './course.ts';
import { buildMeshForObject } from './meshes/object.ts';
import { glowing, gradient, halo, plain, roundedBox, solid } from './meshes/shapes.ts';
import type { Theme } from './themes.ts';

// Ground behind the start line: seen in the first seconds, never reached.
const RUNWAY = 40;

export function createRunway(objects: readonly LevelObjectData[], theme: Theme) {
    const first = objects.find((object) => object.type === 'Block' && object.x <= 0 && object.y <= -0.9);
    return buildMeshForObject(
        {
            type: 'Block',
            x: -RUNWAY,
            y: -1,
            width: RUNWAY,
            height: 2,
            color: first?.color ?? theme.horizon,
        },
        theme
    );
}

const BANNER = { columns: 10, rows: 2, cell: 0.36 };

function checkeredBanner(accent: THREE.Color) {
    const { columns, rows, cell } = BANNER;
    const ink = new THREE.Color('#080b16');
    const white = new THREE.Color('#ffffff');
    const width = columns * cell;
    const height = rows * cell;
    const parts = [plain(roundedBox(width + 0.24, height + 0.24, 0.3, 0.12), accent)];
    for (let index = 0; index < columns * rows; index += 1) {
        const column = index % columns;
        const row = Math.floor(index / columns);
        parts.push(
            plain(new THREE.BoxGeometry(cell, cell, 0.06), (column + row) % 2 === 0 ? ink : white).translate(
                (column + 0.5) * cell - width / 2,
                (row + 0.5) * cell - height / 2,
                0.16
            )
        );
    }
    return parts;
}

export function createFinishGate(x: number, color: string) {
    const accent = new THREE.Color(color);
    const dark = accent.clone().multiplyScalar(0.3);
    const post = () => gradient(roundedBox(0.42, 5.4, 0.7, 0.16), dark, accent);
    const banner = checkeredBanner(accent).map((part) => part.translate(0, 5.1, 0));
    const gate = solid([post().translate(-1.7, 2.7, 0), post().translate(1.7, 2.7, 0), ...banner]);

    const spinner = glowing(
        [1.15, 0.85, 0.55].map((radius, index) =>
            plain(new THREE.TorusGeometry(radius, 0.05, 8, 40, Math.PI * 1.35), accent).rotateZ(index * 2)
        )
    );
    spinner.position.y = 2.4;
    const light = halo(2.6, accent, 0.6);
    light.position.y = 2.4;

    const group = new THREE.Group();
    group.add(gate, spinner, light);
    // Behind the runner, who stops in the middle of it.
    group.position.set(x, 1, -1);
    group.userData = { type: 'FinishGate', spinner };
    return group;
}
