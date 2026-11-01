// Partagé par les tests de caméra (journey-camera-*.test.ts) : cadences et
// cadres de référence. Le rig importe Camera.js (stub three) : il est donc
// importé en premier.
import { Cam } from './journey-camera-rig.ts';

export const FRAME = 1 / 60;
export const boundsOf = (w: number, h: number) => Cam.viewBounds(Cam.layoutClass(w, h), Cam.frustumViewHeight(w), h);
export const PORTRAIT = [390, 844] as const;
export const DESKTOP = [1280, 720] as const;
