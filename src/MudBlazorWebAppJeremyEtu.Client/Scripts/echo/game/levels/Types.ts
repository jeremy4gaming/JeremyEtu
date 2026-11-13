import type { Level, Platform } from '../Simulation.ts';

export type Medals = { gold: number; silver: number; bronze: number };
export type CourseLevel = Level & { medals?: Medals };
export type AuthoredLevel = Omit<Level, 'id' | 'title' | 'theme' | 'kind' | 'spawn' | 'portals' | 'revision'>;
export type TrackStep = number | [number, number, (Partial<Platform> | number)?];
