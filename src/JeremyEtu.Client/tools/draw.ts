// Writes the drawings that the pages hold before any script runs (npm run draw): the dunes of the home page, the fall of
// the page that does not exist, the dunes of a career, and the course that « Sous le capot » follows. The scripts go on from there with the same
// functions. Run it after a change of a drawing or of the rules of a game: tests/site/drawings.test.ts fails when a file
// is out of date.
import { writeFileSync } from 'node:fs';
import { toCourse } from '../Scripts/immersive/course.ts';
import { songOf } from '../Scripts/immersive/music/songs.ts';
import { writeRequest } from '../Scripts/site/hood/bench.ts';
import { drawLane, drawPlan, drawScreens, percent } from '../Scripts/site/hood/drawings.ts';
import { SCREENS, playOnScreen, replay } from '../Scripts/site/hood/screens.ts';
import { toMarkup } from '../Scripts/site/hood/shapes.ts';
import { search } from '../Scripts/site/hood/trials.ts';
import { CLIMB, climbMarkup } from '../Scripts/site/relief/climb.ts';
import { fallMarkup } from '../Scripts/site/relief/fall.ts';
import { sceneMarkup } from '../Scripts/site/relief/markup.ts';
import { openScene } from '../Scripts/site/relief/scene.ts';
import { required } from '../Scripts/shared/required.ts';
import { readLevels } from './courses/files.ts';

/** Neither the easiest nor the hardest: enough tries to see the robot think, and a different end on each screen. */
const FIRST_COURSE = 'comet-coast';

const folder = new URL('../../JeremyEtu/Components/Drawings/', import.meta.url);
const count = new Intl.NumberFormat('fr-FR');
const levels = await readLevels();
const lines = (parts: readonly string[]) => parts.join('\n');

function relief() {
    return `<svg class="relief" role="img" aria-label="Coupe des dunes d’Horizons : un glisseur en plein saut, avec la longueur et la hauteur du saut" width="100%" height="100%">
${sceneMarkup(openScene())}
</svg>`;
}

const fall =
    () => `<svg class="relief" role="img" aria-label="Un glisseur tombe du bord du plan : une chute de 404 mètres" width="100%" height="100%">
${fallMarkup()}
</svg>`;

const climb = () => `<svg class="climb" viewBox="0 0 ${CLIMB.width} ${CLIMB.height}" aria-hidden="true">
${climbMarkup()}
</svg>`;

function hood() {
    const level = required(
        levels.find(({ id }) => id === FIRST_COURSE),
        FIRST_COURSE
    );
    const found = search(toCourse(level));
    const { trials, steps, button } = found;
    const attempt = { ...found, tempo: required(songOf(FIRST_COURSE), 'song').tempo };
    const runs = SCREENS.map((hertz) => playOnScreen(attempt, hertz, 'image'));
    const run = replay(attempt);
    return {
        CourseChoices: lines(
            levels
                .toSorted((a, b) => a.difficulty - b.difficulty)
                .map(({ id, name }) => {
                    const chosen = id === FIRST_COURSE ? ' selected' : '';
                    return `<option value="${id}"${chosen}>${name}</option>`;
                })
        ),
        CoursePlan: `<div class="plan" data-plan role="img" aria-label="Plan de la course ${level.name} : les essais ratés du robot, et le chemin qu’il a trouvé">
${lines(drawPlan(level, found).map(toMarkup))}
</div>
<dl class="counts">
<div><dt>Essais</dt><dd data-tries>${count.format(trials.length)}</dd></div>
<div><dt>Pas joués</dt><dd data-steps>${count.format(steps)}</dd></div>
<div><dt>Sur ton appareil</dt><dd data-time>—</dd></div>
<div><dt>Montré ici en accéléré</dt><dd data-speed>—</dd></div>
</dl>`,
        CourseScreens: `<ul class="lanes" data-lanes>
${lines(drawScreens(level, runs).map(toMarkup))}
</ul>`,
        CourseRequest: `<textarea id="demande" rows="8" spellcheck="false" autocapitalize="off" autocomplete="off">
${writeRequest({ levelId: FIRST_COURSE, button })}</textarea>`,
        CourseReplay: `<div class="own-lane" data-lane>
<span>La même demande, rejouée par ton navigateur</span>${toMarkup(drawLane(level, run))}<strong>${percent(run.percentage)}</strong>
</div>`,
    };
}

export const drawings = (): Record<string, string> =>
    Object.fromEntries(
        Object.entries({ Relief: relief(), Fall: fall(), Climb: climb(), ...hood() }).map(([name, markup]) => [
            name,
            `@* Written by tools/draw.ts. *@\n${markup}\n`,
        ])
    );

export const fileOf = (name: string) => new URL(`${name}.razor`, folder);

if (import.meta.main) {
    for (const [name, markup] of Object.entries(drawings())) writeFileSync(fileOf(name), markup);
}
