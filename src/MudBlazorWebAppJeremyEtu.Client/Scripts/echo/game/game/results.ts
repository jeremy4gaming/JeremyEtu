import { formatTime, medalFor, recordResult, saveProgress } from '../Progress.ts';
import type { CourseLevel } from '../Levels.ts';
import { clearInput } from './context.ts';
import type { GameContext } from './context.ts';
import { letterRow } from './hud.ts';

export function results(g: GameContext) {
    clearInput(g);
    g.music.pause();
    g.field('result-title').textContent = g.state.level.title;
    const totals: ('score' | 'shards')[] = ['score', 'shards'];
    for (const name of totals) g.$(`[data-result="${name}"]`).textContent = g.state[name].toLocaleString('fr-FR');
    const memoryTotal = g.state.level.pickups.filter((item) => item.kind === 'memory').length;
    g.$('[data-result="memories"]').textContent = `${g.state.memories} / ${memoryTotal}`;
    g.$('[data-result="letters"]').textContent = letterRow(g.state.letters);
    const rhythm = g.field('result-timing');
    rhythm.hidden = !g.state.level.autoRun;
    if (g.state.level.autoRun)
        rhythm.textContent = g.state.timing.total
            ? `Sur le temps : ${Math.round((g.state.timing.perfect / g.state.timing.total) * 100)} % (${g.state.timing.perfect} / ${g.state.timing.total} actions)`
            : '';
    g.$('[data-result="time"]').textContent =
        `${formatTime(g.state.time)} · ${g.state.deaths} retour${g.state.deaths > 1 ? 's' : ''} au jalon`;
    const entry = recordResult(g.progress, g.state.level.id, {
        score: g.state.score,
        time: g.state.time,
        memories: g.state.memories,
        deaths: g.state.deaths,
        memoryTotal: memoryTotal,
        letters: g.state.letters,
    });
    saveProgress(g.progress, g.storage);
    g.view?.setProgress?.(g.progress);
    const stars = g.field('result-stars');
    stars.hidden = false;
    stars.textContent =
        entry.stars >= 3
            ? `★★★ Parcours parfait.`
            : entry.stars === 2
              ? `★★☆ Encore un effort pour la troisième étoile.`
              : `★☆☆ Belle arrivée. Rejouez pour les souvenirs et le sans-faute.`;
    const course: CourseLevel = g.state.level;
    const medal = medalFor(g.state.time, course.medals);
    const medalLine = g.field('result-medal');
    medalLine.hidden = !course.medals;
    if (course.medals)
        medalLine.textContent = medal
            ? `Médaille ${medal} · ${formatTime(g.state.time)}`
            : `Pas de médaille cette fois. Le bronze se joue en moins de ${course.medals.bronze} s.`;
    g.dialogOf('.jg-results').showModal();
}
