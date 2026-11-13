import { formatTime, medalFor, recordResult, saveProgress } from '../Progress.ts';
import type { CourseLevel } from '../Levels.ts';
import { clearInput } from './context.ts';
import type { GameContext } from './context.ts';

const MEDAL_NAMES: Record<string, string> = {
    or: 'Médaille d’or',
    argent: 'Médaille d’argent',
    bronze: 'Médaille de bronze',
};

// The four letters as slots, lit when found (static markup: only the letters S I L E are ever inserted).
const letterSlots = (letters: string[]) =>
    ['S', 'I', 'L', 'E']
        .map((letter) => `<i class="jg-slot${letters.includes(letter) ? ' is-on' : ''}">${letter}</i>`)
        .join('');

// What the three stars ask for, with the ones earned ticked: the player always knows what to replay for.
function showGoals(g: GameContext, memoryTotal: number) {
    const done: Record<string, boolean> = {
        finish: true,
        memories: memoryTotal > 0 && g.state.memories >= memoryTotal,
        clean: g.state.deaths === 0,
    };
    for (const item of g.all('.jg-goals li')) item.classList.toggle('is-done', !!done[item.dataset['goal'] ?? '']);
}

export function results(g: GameContext) {
    clearInput(g);
    g.music.pause();
    g.field('result-title').textContent = g.state.level.title;
    const memoryTotal = g.state.level.pickups.filter((item) => item.kind === 'memory').length;
    g.$('[data-result="score"]').textContent = g.state.score.toLocaleString('fr-FR');
    g.$('[data-result="shards"]').textContent = String(g.state.shards);
    g.$('[data-result="memories"]').textContent = `${g.state.memories} / ${memoryTotal}`;
    g.$('[data-result="letters"]').innerHTML = letterSlots(g.state.letters);
    g.$('[data-result="time"]').textContent = formatTime(g.state.time);
    g.$('[data-result="deaths"]').textContent = String(g.state.deaths);
    const rhythm = g.field('result-timing');
    rhythm.hidden = !g.state.level.autoRun || !g.state.timing.total;
    if (!rhythm.hidden)
        rhythm.textContent = `Sur le temps : ${Math.round((g.state.timing.perfect / g.state.timing.total) * 100)} %`;
    const entry = recordResult(g.progress, g.state.level.id, {
        score: g.state.score,
        time: g.state.time,
        memories: g.state.memories,
        deaths: g.state.deaths,
        memoryTotal: memoryTotal,
        letters: g.state.letters,
        rescued: g.state.rescued,
        shards: g.state.shards,
        shardTotal: g.state.level.pickups.filter((item) => item.kind === 'shard').length,
    });
    saveProgress(g.progress, g.storage);
    g.view?.setProgress?.(g.progress);
    const stars = g.field('result-stars');
    stars.dataset['stars'] = String(entry.stars);
    stars.setAttribute('aria-label', `${entry.stars} étoile${entry.stars > 1 ? 's' : ''} sur 3`);
    showGoals(g, memoryTotal);
    const course: CourseLevel = g.state.level;
    const medal = medalFor(g.state.time, course.medals);
    const medalLine = g.field('result-medal');
    medalLine.hidden = !course.medals;
    medalLine.dataset['medal'] = medal ?? 'none';
    if (course.medals)
        medalLine.textContent = medal
            ? (MEDAL_NAMES[medal] ?? '')
            : `Médaille de bronze à moins de ${formatTime(course.medals.bronze)}`;
    g.dialogOf('.jg-results').showModal();
}
