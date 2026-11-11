import { icon } from '../Icons.ts';
import { blocked } from './context.ts';
import type { GameContext } from './context.ts';

export function updateSound(g: GameContext) {
    const button = g.$('[data-action="sound"]');
    button.innerHTML = icon(g.sound ? 'sound' : 'mute');
    button.setAttribute('aria-pressed', String(g.sound));
    g.root.dataset['audio'] = g.sound ? (g.music.snapshot().playing ? 'playing' : 'paused') : 'muted';
}

export async function resumeSound(g: GameContext) {
    const version = g.soundVersion;
    if (!g.sound || blocked(g)) return;
    const ok = await g.music.play();
    if (g.disposed || version !== g.soundVersion) return;
    if (!ok) g.sound = false;
    if (blocked(g) || !g.sound) g.music.pause();
    updateSound(g);
}

export function transport(g: GameContext) {
    if (blocked(g) || g.transition) g.music.pause();
    else if (g.sound) void resumeSound(g);
    updateSound(g);
}
