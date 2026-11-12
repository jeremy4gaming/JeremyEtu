import { getExperience } from '../../Catalog.ts';
import { getScore, scoreTrack } from '../Score.ts';
import type { Level, SimState } from '../Simulation.ts';
import { beginLoader, endLoader } from './loader.ts';
import { clearInput, notice } from './context.ts';
import type { GameContext } from './context.ts';
import { transport } from './audio.ts';
import { showChapter, showHints, updateHud } from './hud.ts';

const experienceOf = (id: string) => getExperience(id);

function trackFor(level: Level) {
    if (level.kind === 'hub') return experienceOf('jardins');
    const score = getScore(level.id);
    return score ? scoreTrack(score) : experienceOf(experienceOf(level.id).theme);
}

const settle = (ms = 60) =>
    new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, ms));
        setTimeout(resolve, ms + 120);
    });

// Enters a level once everything it needs is ready: pictures downloaded, textures on the GPU, shaders compiled.
// Input and the simulation stay blocked meanwhile, so the first second of play never stutters.
export async function enter(
    g: GameContext,
    next: SimState,
    { overlay = 'loading', delay = 250, title = null }: { overlay?: string; delay?: number; title?: string | null } = {}
) {
    const view = g.view;
    if (g.busy || !view) return;
    g.busy = true;
    const ticket = ++g.loadTicket;
    clearInput(g);
    g.music.pause();
    for (const dialog of g.dialogs('dialog[open]')) dialog.close();
    const loading = beginLoader(g, { weights: { art: 0.2, build: 0.25, warm: 0.55 }, overlay, delay, title });
    try {
        await view.prepare(next.level.theme, (fraction) => loading.report('art', fraction));
        loading.done('art');
        if (g.disposed || ticket !== g.loadTicket) return;
        // Let the bar paint before the level build blocks the thread, so it never freezes then jumps.
        loading.report('build', 0.1);
        await settle();
        load(g, next);
        loading.done('build');
        await settle();
        await view.warm((fraction) => loading.report('warm', fraction));
        loading.done('warm');
        await settle(220);
    } catch {
        /* the level still opens, with the fallback art */
    } finally {
        if (ticket === g.loadTicket && !g.disposed) {
            g.busy = false;
            g.transition = null;
            g.root.dataset['transition'] = 'false';
            endLoader(g);
            g.accumulator = 0;
            g.previousTime = 0;
            transport(g);
            g.stage.focus({ preventScroll: true });
        }
    }
}

export function load(g: GameContext, next: SimState) {
    g.state = next;
    clearInput(g);
    g.paused = false;
    for (const dialog of g.dialogs('dialog[open]')) dialog.close();
    g.captured = null;
    // The progress goes first: the gallery plates are painted with the stars when the world is built.
    g.view?.setProgress?.(g.progress);
    g.view?.load(g.state.level);
    g.view?.setSettings(g.settings);
    g.lastRevision = g.state.level.revision;
    g.music.stop();
    g.music.setTrack(trackFor(g.state.level));
    g.music.setMood?.(g.state.level.kind === 'hub' ? 'gallery' : 'level');
    g.lastBeat = -1;
    const event = g.state.level.events[0];
    g.field('chapter').textContent = event?.text ?? '';
    g.field('hint').textContent = event?.hint ?? '';
    showChapter(g);
    showHints(g);
    const url = new URL(location.href);
    if (g.state.level.kind === 'hub') url.searchParams.delete('level');
    else url.searchParams.set('level', g.state.level.id);
    history.replaceState(history.state, '', url);
    updateHud(g);
    transport(g);
    g.stage.focus({ preventScroll: true });
    if (g.state.level.autoRun && !g.sound) notice(g, 'Course rythmée : active la musique pour jouer sur le temps');
}
