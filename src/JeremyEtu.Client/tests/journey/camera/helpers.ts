// Shared by the camera tests: the length of an image, and the two screens they start from.
import { Cam } from './rig.ts';
import { viewBounds } from '../../../Scripts/journey/runtime/camera/layout.ts';

export const FRAME = 1 / 60;
export const boundsOf = (w: number, h: number) => viewBounds(Cam.layoutClass(w, h), Cam.frustumViewHeight(w), h);
export const PORTRAIT = [390, 844] as const;
export const DESKTOP = [1280, 720] as const;
