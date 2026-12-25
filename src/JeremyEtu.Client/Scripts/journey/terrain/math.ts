import { EMPTY } from './constants.ts';

export const round2 = (value: number) => Math.round(value * 100) / 100;
export const freezeList = <T>(list: T[]): readonly T[] => (list.length ? Object.freeze(list) : EMPTY);
