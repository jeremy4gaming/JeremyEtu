// A lost GPU device or WebGL context (sleep, driver reset, tab discard on mobile) leaves a black canvas
// and three cannot rebuild the scene in place. The loss is shown as a message with a reload button.

export function showGpuLostNotice(host: HTMLElement) {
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

// WebGPURenderer (WebGPU device or its WebGL2 fallback): both loss signals, `onLost` runs once before the notice.
export function watchGpuLoss(renderer: { domElement: HTMLCanvasElement; backend?: unknown }, onLost?: () => void) {
    let reported = false;
    const report = () => {
        if (reported) return;
        reported = true;
        onLost?.();
        showGpuLostNotice(renderer.domElement.parentElement ?? document.body);
    };
    renderer.domElement.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        report();
    });
    const device = (renderer.backend as { device?: { lost?: Promise<{ reason?: string }> } } | undefined)?.device;
    void device?.lost?.then((info) => {
        if (info?.reason !== 'destroyed') report();
    });
}
