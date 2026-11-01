// Photo-mode grades. Original grades, built only from cheap uniforms: exposure
// (renderer toneMappingExposure, multiplied) and, when Render.js exposes them
// (`state.grade = { saturation, tint }`, GameDirector), a saturation factor on
// top of the pipeline's own and a linear tint before tone mapping. Without those
// uniforms the ambiance group is not offered (exposure alone is not a grade).
import { required } from '../../../shared/required.ts';
import type { JourneyState } from '../State.ts';
import { photoOf } from './session.ts';
import type { PhotoGrade } from './session.ts';

export const PHOTO_GRADES: readonly [Readonly<PhotoGrade>, ...Readonly<PhotoGrade>[]] = Object.freeze([
    Object.freeze({ id: 'naturelle', label: 'Naturelle', exposure: 1, saturation: 1, tint: Object.freeze([1, 1, 1]) }),
    Object.freeze({
        id: 'aube',
        label: 'Aube dorée',
        exposure: 1.06,
        saturation: 1.12,
        tint: Object.freeze([1.07, 0.99, 0.87]),
    }),
    Object.freeze({ id: 'encre', label: 'Encre', exposure: 1.1, saturation: 0, tint: Object.freeze([1.04, 1, 0.93]) }),
    Object.freeze({
        id: 'nuit',
        label: 'Nuit claire',
        exposure: 0.82,
        saturation: 0.7,
        tint: Object.freeze([0.86, 0.95, 1.1]),
    }),
]);

export function gradeById(id: unknown) {
    return PHOTO_GRADES.find((grade) => grade.id === id) ?? PHOTO_GRADES[0];
}

export function gradeOf(state: JourneyState) {
    return state.grade;
}

export function gradesAvailable(state: JourneyState) {
    const grade = gradeOf(state);
    return !!(grade?.saturation && grade?.tint);
}

export function applyGrade(state: JourneyState, grade: Readonly<PhotoGrade>) {
    const photo = photoOf(state);
    if (state.renderer && photo && Number.isFinite(photo.entry?.exposure))
        state.renderer.toneMappingExposure = photo.entry.exposure * grade.exposure;
    const uniforms = gradeOf(state);
    if (!gradesAvailable(state) || !uniforms) return;
    uniforms.saturation.value = grade.saturation;
    const tint = uniforms.tint.value;
    if (tint?.set)
        tint.set(
            required(grade.tint[0], 'grade.tint[0]'),
            required(grade.tint[1], 'grade.tint[1]'),
            required(grade.tint[2], 'grade.tint[2]')
        );
}
