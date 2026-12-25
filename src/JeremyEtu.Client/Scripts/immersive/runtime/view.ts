import { fitRatio, measureRenderQuality, restartMeasurement } from '../../shared/render-quality.ts';
import { applyRendererQuality, createPicture, finestPixelRatio, fitWindow } from '../scene.ts';
import { state } from './context.ts';

export function openPicture(container: HTMLElement) {
    const { view, settings, presence } = state;
    view.picture = createPicture(container, settings.quality, view.rendering, presence.color);
    view.density = window.devicePixelRatio;
}

export function handleResize() {
    const { picture, container } = state.view;
    if (!picture || !container) return;
    fitPicture();
    fitWindow(picture, container);
}

/** Another window, another display or another setting: the finest picture is not the same. */
export function fitPicture() {
    const { picture, container, rendering } = state.view;
    if (!picture || !container) return;
    state.view.density = window.devicePixelRatio;
    restartMeasurement(rendering);
    fitRatio(rendering, finestPixelRatio(container, state.settings.quality));
    applyRendererQuality(picture, state.settings.quality, rendering);
}

/** Asked at every image, with the seconds since the one before: draws less finely on a machine that cannot keep up. */
export function adaptPicture(elapsed: number) {
    const { view, settings, race } = state;
    const { picture, rendering } = view;
    // Some browsers go on asking for an image per second when the page is hidden.
    if (!picture || document.hidden) return;
    // A window that goes to a display of another density keeps its size: no event tells it.
    if (window.devicePixelRatio !== view.density) fitPicture();
    if (measureRenderQuality(rendering, elapsed, race.phase === 'running')) {
        applyRendererQuality(picture, settings.quality, rendering);
    }
}
