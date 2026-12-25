// « Atelier dessin »: one sheet at a time, driven by the buttons of DrawIsland.razor.
import { savePng, saveSvg } from '../draw/export.ts';
import { Workshop } from '../draw/workshop.ts';

interface PageCallbacks {
    invokeMethodAsync(method: 'OnSketchChanged', state: string): Promise<void>;
}

let workshop: Workshop | null = null;

export function initDrawing(sheet: SVGSVGElement, page: PageCallbacks) {
    disposeDrawing();
    workshop = new Workshop(sheet, (state) => {
        page.invokeMethodAsync('OnSketchChanged', JSON.stringify(state)).catch((error: unknown) =>
            console.warn('The page no longer hears of the drawing:', error)
        );
    });
}

export function disposeDrawing() {
    workshop?.dispose();
    workshop = null;
}

export const undo = () => workshop?.undo();
export const redo = () => workshop?.redo();
export const toggleClosed = () => workshop?.toggleClosed();
export const deletePoint = () => workshop?.deletePoint();
export const clearDrawing = () => workshop?.clear();
export const loadExample = () => workshop?.loadExample();
export const zoomIn = () => workshop?.zoom(1.25);
export const zoomOut = () => workshop?.zoom(0.8);
export const fitDrawing = () => workshop?.fit();
export const setSideLength = (side: number, length: number) => workshop?.setLength(side, length);
export const setCornerAngle = (corner: number, degrees: number) => workshop?.setAngle(corner, degrees);
export const setOptions = (step: number, keepShape: boolean) => workshop?.setOptions(step, keepShape);

export function exportSvg() {
    if (workshop) saveSvg(workshop.sketch);
}

export async function exportPng() {
    if (workshop) await savePng(workshop.sketch);
}
