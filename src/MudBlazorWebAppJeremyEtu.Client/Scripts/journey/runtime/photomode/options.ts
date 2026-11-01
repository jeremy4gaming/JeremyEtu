// Photo-mode options (grade, guides, UI, « Options » fold) and the keyboard-
// reachable toggles built on them.
import type { JourneyState } from '../State.ts';
import { applyGrade, gradeById, gradesAvailable } from './grade.ts';
import { photoOf, setStatus } from './session.ts';
import { renderToolbar } from './toolbar.ts';

// name: 'grade' (id) | 'guides' (bool) | 'ui' (bool) | 'expanded' (bool, the
// « Options » rows). Returns the applied value.
export function setPhotoOption(state: JourneyState | null | undefined, name: string, value: unknown) {
    const photo = photoOf(state);
    if (!state || !photo?.active) return null;
    if (name === 'grade') {
        if (!gradesAvailable(state)) return photo.grade;
        const grade = gradeById(value);
        photo.grade = grade.id;
        applyGrade(state, grade);
    } else if (name === 'guides') {
        photo.guides = !!value;
    } else if (name === 'ui') {
        photo.ui = !!value;
    } else if (name === 'expanded') {
        photo.expanded = !!value;
    } else return null;
    renderToolbar(state);
    return photo[name];
}

// Hiding the commands keeps one small « Afficher » button so keyboard and
// screen-reader users are never left without a focus target.
export function toggleUi(state: JourneyState) {
    const photo = photoOf(state);
    if (!photo) return;
    setPhotoOption(state, 'ui', !photo.ui);
    (photo.ui ? photo.dom?.hide : photo.dom?.show)?.focus({ preventScroll: true });
}

export function toggleGuides(state: JourneyState) {
    const on = setPhotoOption(state, 'guides', !photoOf(state)?.guides);
    setStatus(state, on ? 'Repères des tiers affichés.' : 'Repères masqués.');
}
