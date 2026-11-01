import { state, type Segment } from './state.ts';
import { required } from '../../shared/required.ts';

const pointAt = (index: number) => required(state.points[index], `points[${index}]`);
const meshAt = (index: number) => required(state.pointMeshes[index], `pointMeshes[${index}]`);

/**
 * Sauvegarde optimisée des distances et angles originaux avant déplacement
 * @param startIndex - Index du point à partir duquel sauvegarder
 */
export function storeOriginalMeasurements(startIndex: number) {
    // Réinitialisation rapide des arrays (plus performant que = [])
    state.originalSegments.length = 0;
    state.preservedAngleAtDraggedPoint = null;

    // Calcul optimisé des segments avec réutilisation de vecteurs temporaires
    for (let i = startIndex; i < state.points.length - 1; i++) {
        const start = pointAt(i);
        const end = pointAt(i + 1);

        // Utilise un vecteur temporaire pour éviter les créations d'objets
        state.tempVector2.subVectors(end, start);

        const segment: Segment = {
            distance: state.tempVector2.length(),
            angle: Math.atan2(state.tempVector2.y, state.tempVector2.x),
            direction: state.tempVector2.clone().normalize(), // Clone nécessaire pour la conservation
            startIndex: i,
            endIndex: i + 1,
        };

        state.originalSegments.push(segment);
    }

    // Calcul optimisé des angles relatifs
    for (let i = 0; i < state.originalSegments.length - 1; i++) {
        const previous = required(state.originalSegments[i], `originalSegments[${i}]`);
        const next = required(state.originalSegments[i + 1], `originalSegments[${i + 1}]`);
        let relativeAngle = next.angle - previous.angle;

        // Normalisation optimisée de l'angle
        while (relativeAngle > Math.PI) relativeAngle -= 2 * Math.PI;
        while (relativeAngle < -Math.PI) relativeAngle += 2 * Math.PI;

        next.relativeAngle = relativeAngle;
    }

    // Calcul optimisé de l'angle au point déplacé (si intermédiaire)
    if (startIndex > 0 && startIndex < state.points.length - 1) {
        const p_prev = pointAt(startIndex - 1);
        const p_curr = pointAt(startIndex);
        const p_next = pointAt(startIndex + 1);

        // Calcul des angles avec réutilisation de calculs
        const angleIn = Math.atan2(p_curr.y - p_prev.y, p_curr.x - p_prev.x);
        const angleOut = Math.atan2(p_next.y - p_curr.y, p_next.x - p_curr.x);

        let angle = angleOut - angleIn;
        while (angle > Math.PI) angle -= 2 * Math.PI;
        while (angle < -Math.PI) angle += 2 * Math.PI;
        state.preservedAngleAtDraggedPoint = angle;
    }
}

/**
 * Propagation optimisée du déplacement en conservant les distances et angles
 * @param startIndex - Index du point déplacé
 */
export function propagateMovementWithConservation(startIndex: number) {
    if (state.originalSegments.length === 0) return;

    let currentAbsAngleOfSegment: number;

    // Gestion optimisée du premier segment
    if (startIndex + 1 < state.points.length) {
        const p_dragged = pointAt(startIndex);

        if (startIndex > 0 && startIndex < state.points.length - 1 && state.preservedAngleAtDraggedPoint !== null) {
            const p_prev = pointAt(startIndex - 1);

            // Calcul optimisé de l'angle avec réutilisation de variables
            const dx = p_dragged.x - p_prev.x;
            const dy = p_dragged.y - p_prev.y;
            const angle_v_dragged_from_prev = Math.atan2(dy, dx);

            currentAbsAngleOfSegment = angle_v_dragged_from_prev + state.preservedAngleAtDraggedPoint;
        } else {
            const p_next = pointAt(startIndex + 1);
            currentAbsAngleOfSegment = Math.atan2(p_next.y - p_dragged.y, p_next.x - p_dragged.x);
        }

        // Calcul optimisé de la nouvelle position
        const segmentInfo = required(state.originalSegments[0], 'originalSegments[0]');
        const cos = Math.cos(currentAbsAngleOfSegment);
        const sin = Math.sin(currentAbsAngleOfSegment);

        const nextPoint = pointAt(startIndex + 1);
        nextPoint.x = p_dragged.x + cos * segmentInfo.distance;
        nextPoint.y = p_dragged.y + sin * segmentInfo.distance;

        meshAt(startIndex + 1).position.set(nextPoint.x, nextPoint.y, 0);
    } else {
        return;
    }

    // Recalcul optimisé des points suivants
    for (let i = 1; i < state.originalSegments.length; i++) {
        const segmentData = required(state.originalSegments[i], `originalSegments[${i}]`);
        const pointToUpdateIndex = startIndex + i + 1;

        if (pointToUpdateIndex >= state.points.length) break;

        if (segmentData.relativeAngle !== undefined) {
            currentAbsAngleOfSegment += segmentData.relativeAngle;
        }

        // Calcul direct optimisé
        const cos = Math.cos(currentAbsAngleOfSegment);
        const sin = Math.sin(currentAbsAngleOfSegment);
        const previousPoint = pointAt(pointToUpdateIndex - 1);
        const currentPoint = pointAt(pointToUpdateIndex);

        currentPoint.x = previousPoint.x + cos * segmentData.distance;
        currentPoint.y = previousPoint.y + sin * segmentData.distance;

        meshAt(pointToUpdateIndex).position.set(currentPoint.x, currentPoint.y, 0);
    }
}
