// The scarf in the wind. Its model is two straight ends: each image bends them along a chain that trails behind the ride,
// where each link turns a little later than the one before it. The wind does not turn with the rider: in a somersault, the
// scarf draws the arc instead of turning with the body.
import * as THREE from 'three/webgpu';
import { required } from '../../shared/required.ts';
import { isMesh } from './shared.ts';

// Where the ends leave the neck, and how much they rise for a unit of length (tools/build_journey_assets.py).
const KNOT = { x: -0.08, y: 1 };
const RISE = 0.12;
const LINKS = 9;
const LINK = 0.2;
/** Between the two ends, away from the player. */
const BEHIND = 0.09;
/** Up to this speed, the ends hang. */
const WINDY = 16;

interface Wind {
    elapsed: number;
    delta: number;
    speed: number;
    /** Direction of the ride, in radians. */
    heading: number;
}

/** `scarf` keeps the place of the neck. The ends belong to this rider alone, unlike the rest of the model. */
export function createScarf(scarf: THREE.Object3D) {
    const ends = required(scarf.children.find(isMesh), 'scarf');
    const geometry = ends.geometry.clone();
    ends.geometry = geometry;
    ends.frustumCulled = false;
    const places = geometry.getAttribute('position');
    const rest = Array.from({ length: places.count }, (_, index) => {
        const along = KNOT.x - places.getX(index);
        return { along, across: places.getY(index) - KNOT.y - RISE * along, depth: places.getZ(index) };
    });
    // The short end is the one behind, and flutters on its own.
    const chains = [new Float64Array(LINKS), new Float64Array(LINKS)] as const;

    const bend = ({ elapsed, delta, speed, heading }: Wind, rotation: number) => {
        const force = Math.min(1, speed / WINDY);
        for (const [end, angles] of chains.entries()) {
            // Behind the ride, and a little above: heavier when it is slow.
            let ahead = -heading + 0.16 - (1 - force) * 0.9 - end * 0.14;
            for (let link = 0; link < LINKS; link++) {
                const flutter = Math.sin(elapsed * (9 + force * 4) - link * 0.95 + end * 2) * (0.05 + link * 0.035);
                const angle = angles[link] ?? 0;
                const next = angle + (ahead + flutter - angle) * (1 - Math.exp((-delta * 15) / (1 + link * 0.4)));
                angles[link] = next;
                ahead = next;
            }
        }
        for (const [index, { along, across, depth }] of rest.entries()) {
            const angles = chains[depth > BEHIND ? 0 : 1];
            let x = KNOT.x,
                y = KNOT.y,
                angle = 0,
                left = along;
            for (let link = 0; link < LINKS; link++) {
                angle = (angles[link] ?? 0) + rotation;
                const step = link === LINKS - 1 ? left : Math.min(left, LINK);
                x -= Math.cos(angle) * step;
                y += Math.sin(angle) * step;
                left -= step;
                if (left <= 0) break;
            }
            places.setXYZ(index, x + Math.sin(angle) * across, y + Math.cos(angle) * across, depth);
        }
        places.needsUpdate = true;
    };
    return bend;
}
