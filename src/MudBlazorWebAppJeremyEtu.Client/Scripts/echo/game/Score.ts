// Musical levels: a level written as a score. One token per beat, four beats per
// bar. The compiler turns it into the same platforms / enemies / pickups the
// simulation already understands, so nothing here touches physics or Three.js.
//
//   .  plain ground              o  a line of shards
//   s  a Ronceur to strike       f  a Luciole to strike
//   j  a one-beat gap            JJ a wide gap that needs the held leaf-veil
//   t  thorns                    m  a memory at the apex of a held jump
//
// Objects are placed so that the natural action lands on the beat: the player
// crosses beat line b at time b·60/bpm, a jump is pressed on the line, a strike
// lands on it. Nothing refuses an off-beat press; being on the beat only scores.
import { getExperience } from '../Catalog.ts';
import { required } from '../../shared/required.ts';

export const SCORE_UNIT = 3;
const LEAD_IN = 4;
// A target stands this far past its beat line: a punch pressed on the line connects about
// 55 ms later, and a player up to ~70 ms late still strikes before touching it.
export const STRIKE_REACH = 1.8;
// Thorns start this far past the line, so a jump up to ~70 ms late still clears them.
export const THORN_OFFSET = 1.2;
const GROUND_DEPTH = 8;

const phrases: Readonly<Record<string, string[]>> = Object.freeze({
    souffle: ['o.o.', 'o.o.', 'o.s.', 'o...'],
    frappes: ['s.s.', 'o.s.', 's.s.', 'o.o.'],
    sauts: ['..j.', 'o.j.', '..t.', 'o.j.'],
    melee: ['s.j.', 'o.t.', 's.s.', 'o.j.'],
    secrets: ['..m.', 'o.s.', '..m.', 'o...'],
    envol: ['s.f.', 'o.j.', 'f.s.', 'o.o.'],
    large: ['..JJ', 'o.s.', '..JJ', 'o.o.'],
    finale: ['s.j.', 's.t.', '..j.', 'o.o.'],
});
const phraseOf = (name: string) => required(phrases[name], `phrase ${name}`);

export interface Score {
    id: string;
    number: string;
    title: string;
    short: string;
    tag: string;
    theme: string;
    bpm: number;
    label: string;
    sequence: string[];
}

export const SCORES: readonly Score[] = Object.freeze([
    {
        id: 'cadence-aube',
        number: '06',
        title: 'Cadence d’aube',
        short: 'Cadence d’aube',
        tag: 'RYTHME I',
        theme: 'jardins',
        bpm: 96,
        label: '96 BPM · course rythmée',
        sequence: ['souffle', 'frappes', 'sauts', 'melee', 'secrets', 'melee', 'sauts', 'finale'],
    },
    {
        id: 'cadence-cuivre',
        number: '07',
        title: 'Cadence de cuivre',
        short: 'Cadence de cuivre',
        tag: 'RYTHME II',
        theme: 'marees',
        bpm: 112,
        label: '112 BPM · course rythmée',
        sequence: ['souffle', 'melee', 'frappes', 'large', 'secrets', 'envol', 'melee', 'large', 'sauts', 'finale'],
    },
    {
        id: 'cadence-verre',
        number: '08',
        title: 'Cadence de verre',
        short: 'Cadence de verre',
        tag: 'RYTHME III',
        theme: 'orage',
        bpm: 128,
        label: '128 BPM · course rythmée',
        sequence: [
            'souffle',
            'envol',
            'melee',
            'large',
            'frappes',
            'secrets',
            'envol',
            'large',
            'melee',
            'sauts',
            'envol',
            'finale',
        ],
    },
]);

export const isScore = (id: string) => SCORES.some((score) => score.id === id);
export const getScore = (id: string) => SCORES.find((score) => score.id === id) ?? null;
export const scoreSpeed = (score: Score) => (SCORE_UNIT * score.bpm) / 60;
export const scoreBars = (score: Score) => score.sequence.flatMap((name) => phraseOf(name));
export const scoreBeats = (score: Score) => scoreBars(score).join('').length;

// The audio track a score plays: the matching experience's melody at the score's tempo.
export function scoreTrack(score: Score) {
    return { ...getExperience(score.theme), id: score.id, bpm: score.bpm };
}

// Règles de temps : les obstacles gardent trois temps d'écart, aucune frappe ne suit immédiatement un obstacle,
// et un grand vide est suivi d'un temps d'appui.
function beatIssues(text: string): string[] {
    const issues: string[] = [];
    let lastHard = -99;
    for (let index = 0; index < text.length; index++) {
        const here = required(text[index], 'text[index]');
        const next = text[index + 1] ?? '.';
        if ('jJt'.includes(here)) {
            const second = here === 'J' && text[index - 1] === 'J';
            if (!second && index - lastHard < 3) issues.push(`obstacles closer than three beats at ${index}`);
            if (!second) lastHard = here === 'J' ? index + 1 : index;
        }
        if ('jt'.includes(here) && 'sf'.includes(next))
            issues.push(`a strike straight after an obstacle at beat ${index}`);
        if (here === 'J' && text[index - 1] === 'J' && !'.om'.includes(next))
            issues.push(`no landing beat after the wide gap at ${index}`);
    }
    return issues;
}

// Fairness rules, written down so a test (and a future editor) can enforce them.
// Obstacles are at least three beats apart: a player who holds the leaf-veil after
// a small jump travels about two and a half beats and must still land on ground.
export function validateScore(score: Score): string[] {
    const issues: string[] = [];
    const text = scoreBars(score).join('');
    if (!/^[.osfjJtm]+$/.test(text)) issues.push('unknown token');
    for (const run of text.matchAll(/J+/g))
        if (run[0].length !== 2) issues.push(`a wide gap spans exactly two beats (at ${run.index})`);
    issues.push(...beatIssues(text));
    if (!/^o?\.o?\./.test(text)) issues.push('the opening must give two calm beats');
    if (!/[.o]{2}$/.test(text)) issues.push('the ending must give two calm beats');
    return issues;
}

interface ScorePickup {
    id: string;
    x: number;
    y: number;
    kind: string;
}
interface ScoreFoe extends ScorePickup {
    patrol: number;
    bob?: number;
}
interface ScoreHazard {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}
interface ScorePlatform extends ScoreHazard {
    kind: string;
}
interface ScoreGap {
    from: number;
    to: number;
}

function scoreArc(
    pickups: ScorePickup[],
    prefix: string,
    x: number,
    y: number,
    count: number,
    spacing: number,
    lift: number
) {
    for (let index = 0; index < count; index++)
        pickups.push({
            id: `${prefix}-${index}`,
            x: x + index * spacing,
            y: y + Math.sin((index / Math.max(1, count - 1)) * Math.PI) * lift,
            kind: 'shard',
        });
}

// Chaque jeton devient ses objets, dans l'ordre des temps. Les vides sont renvoyés pour découper le sol.
function placeTokens(text: string, edge: number, pickups: ScorePickup[]) {
    const enemies: ScoreFoe[] = [];
    const hazards: ScoreHazard[] = [];
    const gaps: ScoreGap[] = [];
    let memory = 0;
    for (let index = 0; index < text.length; index++) {
        const beat = LEAD_IN + index;
        const x = beat * SCORE_UNIT;
        const token = text[index];
        if (token === 'o') scoreArc(pickups, `o${beat}`, x + 0.3, 1.0, 5, 0.55, 0.9);
        else if (token === 's') {
            enemies.push({ id: `s${beat}`, x: x + STRIKE_REACH, y: 0, kind: 'ronceur', patrol: 0 });
            scoreArc(pickups, `s${beat}`, x - 1.6, 1.2, 4, 0.5, 0.5);
        } else if (token === 'f')
            enemies.push({ id: `f${beat}`, x: x + STRIKE_REACH, y: 0.9, kind: 'luciole', patrol: 0, bob: 0.35 });
        else if (token === 'j') {
            gaps.push({ from: x + edge, to: x + edge + SCORE_UNIT });
            scoreArc(pickups, `j${beat}`, x + 0.2, 1.4, 6, 0.55, 1.5);
        } else if (token === 'J' && text[index - 1] !== 'J') {
            gaps.push({ from: x + edge, to: x + edge + SCORE_UNIT * 1.6 });
            scoreArc(pickups, `J${beat}`, x + 0.2, 1.4, 8, 0.7, 1.7);
        } else if (token === 't') {
            hazards.push({ id: `t${beat}`, x: x + THORN_OFFSET, y: 0, w: 1.3, h: 0.55 });
            scoreArc(pickups, `t${beat}`, x + 0.6, 1.4, 5, 0.55, 1.4);
        } else if (token === 'm') pickups.push({ id: `memory-${memory++}`, x: x + 1.8, y: 2.4, kind: 'memory' });
    }
    return { enemies, hazards, gaps };
}

// Le sol entre les vides, puis le dernier tronçon jusqu'à l'arrivée.
function groundSegments(gaps: ScoreGap[], length: number): ScorePlatform[] {
    const platforms: ScorePlatform[] = [];
    let cursor = -8;
    for (const gap of gaps) {
        platforms.push({
            id: `g${platforms.length}`,
            x: cursor,
            y: -GROUND_DEPTH,
            w: gap.from - cursor,
            h: GROUND_DEPTH,
            kind: 'ground',
        });
        cursor = gap.to;
    }
    platforms.push({
        id: `g${platforms.length}`,
        x: cursor,
        y: -GROUND_DEPTH,
        w: length + 14 - cursor,
        h: GROUND_DEPTH,
        kind: 'ground',
    });
    return platforms;
}

// Checkpoints sit on phrase boundaries, with the time the music should return to.
function phraseMarkers(score: Score) {
    const checkpoints: { x: number; y: number; time: number }[] = [{ x: 0, y: 0, time: 0 }];
    const events: { x: number; text: string; hint: string }[] = [];
    let beats = LEAD_IN;
    score.sequence.forEach((name, phrase) => {
        if (phrase > 0 && phrase % 2 === 0)
            checkpoints.push({ x: beats * SCORE_UNIT, y: 0, time: (beats * 60) / score.bpm });
        if (phrase > 0)
            events.push({
                x: beats * SCORE_UNIT,
                text: `Phrase ${phrase + 1} · ${name}`,
                hint: 'Restez sur le temps ; une fausse note ne ferme jamais la porte.',
            });
        beats += phraseOf(name).join('').length;
    });
    return { checkpoints, events };
}

export function scoreLevel(id: string) {
    const score = getScore(id);
    if (!score) throw new Error(`Unknown score ${id}`);
    const speed = scoreSpeed(score);
    const edge = speed * 0.12;
    const text = scoreBars(score).join('');
    const total = LEAD_IN + text.length;
    const pickups: ScorePickup[] = [];
    scoreArc(pickups, 'count-in', 3, 1.0, 5, 1.2, 0.5);
    const { enemies, hazards, gaps } = placeTokens(text, edge, pickups);
    const length = total * SCORE_UNIT + 6;
    const { checkpoints, events } = phraseMarkers(score);
    return {
        id: score.id,
        title: score.title,
        theme: score.theme,
        kind: 'rhythm',
        bpm: score.bpm,
        platforms: groundSegments(gaps, length),
        pickups,
        enemies,
        hazards,
        checkpoints,
        events: [
            {
                x: 0,
                text: score.title,
                hint: `${score.bpm} BPM · la course suit la musique : sautez et frappez sur le temps.`,
            },
            ...events,
        ],
        length,
        spawn: { x: 0, y: 0 },
        portals: [],
        springs: [],
        updrafts: [],
        seed: 1,
        revision: 0,
        autoRun: { speed, unit: SCORE_UNIT, bpm: score.bpm },
        beats: total,
    };
}
