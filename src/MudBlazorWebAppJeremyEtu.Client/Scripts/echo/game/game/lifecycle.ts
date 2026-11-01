import { clearInput } from './context.ts';
import type { GameContext } from './context.ts';
import { transport } from './audio.ts';
import { applySettings } from './settings.ts';
import { startFrames } from './loop.ts';

export function bindLifecycle(g: GameContext) {
    for (const dialog of g.dialogs('dialog'))
        dialog.addEventListener(
            'close',
            () => {
                g.captured = null;
                clearInput(g);
                if (dialog.classList.contains('jg-pause')) g.paused = false;
                applySettings(g, g.settings, false);
                transport(g);
                g.stage.focus({ preventScroll: true });
            },
            { signal: g.signal }
        );
    globalThis.addEventListener('blur', () => clearInput(g), { signal: g.signal });
    document.addEventListener(
        'visibilitychange',
        () => {
            clearInput(g);
            if (document.hidden && g.frame !== null) {
                cancelAnimationFrame(g.frame);
                g.frame = null;
            }
            transport(g);
            startFrames(g);
        },
        { signal: g.signal }
    );
}
