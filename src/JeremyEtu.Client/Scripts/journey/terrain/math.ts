import { EMPTY } from './constants.ts';

export const freezeList = <T>(list: T[]): readonly T[] => (list.length ? Object.freeze(list) : EMPTY);
