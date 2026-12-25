// The course of the last visit: the menu opens on it.
import { reportIgnoredError } from '../report.ts';
import { state } from './context.ts';

const STORAGE_KEY = 'immersive-course';

/** Null on a first visit, or when the course is no longer there. */
export function lastCourse() {
    try {
        const id = localStorage.getItem(STORAGE_KEY);
        return state.level.catalog.some((course) => course.id === id) ? id : null;
    } catch (error) {
        reportIgnoredError('course.restore', error);
        return null;
    }
}

export function keepCourse(id: string) {
    try {
        localStorage.setItem(STORAGE_KEY, id);
    } catch (error) {
        reportIgnoredError('course.save', error);
    }
}
