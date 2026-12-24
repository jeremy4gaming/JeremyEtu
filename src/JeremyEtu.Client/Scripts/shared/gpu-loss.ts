// A lost GPU device or WebGL context (sleep, driver reset, tab discard on mobile) leaves a black canvas
// and three cannot rebuild the scene in place. The loss is shown as a message with a reload button.

import type { WebGPURenderer } from 'three/webgpu';

function showGpuLostNotice(host: HTMLElement) {
    if (host.querySelector('.gpu-lost')) return;
    const notice = document.createElement('div');
    notice.setAttribute('role', 'alert');
    notice.className = 'gpu-lost';
    notice.style.cssText =
        'position:absolute;inset:0;display:grid;place-content:center;align-content:center;gap:20px;text-align:center;padding:24px;background:rgba(20,16,28,.86);color:#fff;z-index:10';
    const message = document.createElement('p');
    message.textContent = 'Le rendu graphique a été interrompu (carte graphique ou onglet mis en veille).';
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Recharger la scène';
    reload.style.cssText =
        'justify-self:center;padding:12px 28px;border-radius:999px;border:1px solid rgba(255,255,255,.6);background:rgba(255,255,255,.12);color:#fff;font:inherit;cursor:pointer';
    reload.addEventListener('click', () => globalThis.location.reload());
    notice.append(message, reload);
    host.append(notice);
}

type LosableRenderer = Pick<WebGPURenderer, 'onDeviceLost' | 'setAnimationLoop'>;

// Call it before renderer.init(): three reports the loss through onDeviceLost for both of its backends,
// and the device it watches only exists once init() has resolved.
export function watchGpuLoss(renderer: LosableRenderer, host: HTMLElement) {
    const markLost = renderer.onDeviceLost;
    renderer.onDeviceLost = (info) => {
        // three's own handler logs the loss and turns every later render() into a no-op.
        markLost.call(renderer, info);
        stopAnimationLoop(renderer);
        // The page may have been left meanwhile.
        if (host.isConnected) showGpuLostNotice(host);
    };
}

export function stopAnimationLoop(renderer: Pick<WebGPURenderer, 'setAnimationLoop'>) {
    // Rejects only when init() failed, which its own caller already reports.
    renderer.setAnimationLoop(null).catch(() => {});
}
