// The lights that a photo can take: an exposure, a saturation and a tint before tone mapping, applied to the whole picture.
import { Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { JourneyState } from '../state.ts';
import type { PhotoSession } from './session.ts';

export interface PhotoGrade {
    readonly id: string;
    readonly label: string;
    readonly exposure: number;
    readonly saturation: number;
    readonly tint: readonly [number, number, number];
}
/** The one of the game. */
export const NATURAL: PhotoGrade = { id: 'naturelle', label: 'Naturelle', exposure: 1, saturation: 1, tint: [1, 1, 1] };
export const PHOTO_GRADES: readonly PhotoGrade[] = [
    NATURAL,
    { id: 'aube', label: 'Aube dorée', exposure: 1.06, saturation: 1.12, tint: [1.07, 0.99, 0.87] },
    { id: 'encre', label: 'Encre', exposure: 1.1, saturation: 0, tint: [1.04, 1, 0.93] },
    { id: 'nuit', label: 'Nuit claire', exposure: 0.82, saturation: 0.7, tint: [0.86, 0.95, 1.1] },
];

/** What the pipeline of render.ts multiplies the picture by: neutral out of the photo mode. */
export const createGrade = () => ({ saturation: uniform(1), tint: uniform(new Vector3(1, 1, 1)) });
export type GradeUniforms = ReturnType<typeof createGrade>;

export function applyGrade({ renderer, grade }: JourneyState, { entry }: PhotoSession, chosen: PhotoGrade) {
    if (!renderer || !grade) return;
    renderer.toneMappingExposure = entry.exposure * chosen.exposure;
    grade.saturation.value = chosen.saturation;
    grade.tint.value.set(...chosen.tint);
}
