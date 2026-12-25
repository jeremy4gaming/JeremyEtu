// « Sous le capot »: one course of Immersive, followed from the search of the robot to the check of the server. The
// page already holds the drawings of the first one; this script plays them with the code of the game.
import { toCourse } from '../../immersive/course.ts';
import type { LevelData } from '../../immersive/course.ts';
import { songOf } from '../../immersive/music/songs.ts';
import { required } from '../../shared/required.ts';
import { find } from '../find.ts';
import { startVitals } from '../vitals.ts';
import type { Report } from '../vitals.ts';
import { Bench } from './bench.ts';
import { ScreensView } from './lane-view.ts';
import { PlanView } from './plan-view.ts';
import { Player, calm, playWhenSeen } from './player.ts';
import { SCREENS, playOnScreen, stepsPerSecond } from './screens.ts';
import type { Attempt, Timing } from './screens.ts';
import { search, time } from './trials.ts';

/** Seconds: a search or a run lasts longer, so it is played faster than in the game. */
const SEARCH_SHOW = 14;
const SCREENS_SHOW = 9;

const count = new Intl.NumberFormat('fr-FR');
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

async function load(id: string) {
    const response = await fetch(`/api/immersive/levels/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error(`${id}: ${response.status}`);
    return (await response.json()) as LevelData;
}

export function startHood() {
    const picker = find<HTMLSelectElement>(document, '[data-course]');
    const searchPart = find(document, '[data-search]');
    const screensPart = find(document, '[data-screens]');
    const searchPlayer = new Player(searchPart, SEARCH_SHOW);
    const screensPlayer = new Player(screensPart, SCREENS_SHOW);
    const bench = new Bench(find(document, '[data-bench]'));
    const timing = () => find<HTMLInputElement>(screensPart, '[name="timing"]:checked').value as Timing;
    const say = (name: string, text: string) => (find(document, `[data-${name}]`).textContent = text);

    let shown: { level: LevelData; found: Attempt } | null = null;

    const openScreens = () => {
        if (!shown) return;
        const { level, found } = shown;
        const runs = SCREENS.map((hertz) => playOnScreen(found, hertz, timing()));
        screensPlayer.open(new ScreensView(find(screensPart, '[data-lanes]'), level, runs));
    };

    const open = (level: LevelData) => {
        const { tempo } = required(songOf(level.id), 'song');
        const course = toCourse(level);
        const milliseconds = time(course);
        const { button, trials, steps } = search(course);
        const found = { course, tempo, button };
        shown = { level, found };
        searchPlayer.open(new PlanView(find(searchPart, '[data-plan]'), level, { course, button, trials, steps }));
        openScreens();
        bench.open(level, found);
        say('tries', count.format(trials.length));
        say('steps', count.format(steps));
        say('time', milliseconds < 1 ? 'moins d’une ms' : `${decimal.format(milliseconds)} ms`);
        say('speed', `${decimal.format(steps / stepsPerSecond(tempo) / SEARCH_SHOW)} fois`);
    };

    /** Only the last choice counts, whatever the order of the answers. */
    const choose = async (id: string) => {
        try {
            const level = await load(id);
            if (picker.value !== id) return;
            open(level);
            say('trouble', '');
        } catch {
            say('trouble', 'Cette course n’a pas pu être chargée. Vérifie ta connexion, puis choisis-la à nouveau.');
        }
    };

    picker.addEventListener('change', () => {
        void choose(picker.value).then(() => calm.matches || searchPlayer.play());
    });
    for (const choice of screensPart.querySelectorAll('[name="timing"]')) {
        choice.addEventListener('change', () => {
            openScreens();
            if (!calm.matches) screensPlayer.play();
        });
    }

    void choose(picker.value).then(() => {
        playWhenSeen(find(searchPart, '[data-plan]'), searchPlayer);
        playWhenSeen(find(screensPart, '[data-lanes]'), screensPlayer);
    });
}

const seconds = (value: number) => `${(value / 1000).toFixed(2).replace('.', ',')} s`;
const WRITERS: Record<Parameters<Report>[0], (value: number) => string> = {
    lcp: seconds,
    cls: (value) => value.toFixed(3).replace('.', ','),
    inp: (value) => `${Math.round(value)} ms`,
};

export function showVitals() {
    startVitals((name, value) => {
        find(document, `[data-vital="${name}"]`).textContent =
            value === null ? 'pas mesuré par ce navigateur' : WRITERS[name](value);
    });
}
