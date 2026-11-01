// Réserve figée des défis de course : familles, limite par famille et définitions.
import { deepFreeze } from '../catalog/Freeze.ts';
import type { ChallengeDef } from './Types.ts';

export const CHALLENGE_COUNT = 3;

export const CHALLENGE_FAMILIES: Readonly<Record<string, string>> = deepFreeze<Record<string, string>>({
    flip: 'air',
    back: 'air',
    tricks: 'air',
    grab: 'air',
    grind: 'air',
    flow: 'flow',
    speed: 'flow',
    perfect: 'flow',
    combo: 'flow',
    chasm: 'hazard',
    close: 'hazard',
    hazard: 'hazard',
    survive: 'endurance',
    clean: 'endurance',
    score: 'endurance',
});
export const FAMILY_LIMIT = 2;

const FLIP = { kind: 'flip' };
// Goal shapes: event goals { on (type | [types]), where, eval: 'count', sum?, target }
// or { eval: 'sequence', steps, within }; tick goals { tick: 'time' | 'speed' |
// 'clean' | 'score' | 'perfects', target }.
export const CHALLENGES: ReadonlyArray<ChallengeDef> = deepFreeze<ChallengeDef[]>([
    // air — flips (front or back), back flips, trick volume, grabs, rails
    {
        id: 'C01',
        type: 'flip',
        tier: 1,
        label: 'Réussis 3 saltos',
        goal: { on: 'trick', where: FLIP, eval: 'count', target: 3 },
    },
    {
        id: 'C02',
        type: 'flip',
        tier: 2,
        label: 'Réussis un double salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C03',
        type: 'flip',
        tier: 3,
        label: 'Réussis un triple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C04',
        type: 'flip',
        tier: 4,
        label: 'Réussis 3 triples saltos',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 3 },
    },
    {
        id: 'C05',
        type: 'back',
        tier: 1,
        label: 'Réussis un salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
    },
    {
        id: 'C06',
        type: 'back',
        tier: 2,
        label: 'Réussis 4 saltos arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 4 },
    },
    {
        id: 'C07',
        type: 'back',
        tier: 3,
        label: 'Réussis un double salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back', turns: { min: 2 } }, eval: 'count', target: 1 },
    },
    // Back flip + grab on one landing: the flip and the grab tricks share one step's t.
    {
        id: 'C08',
        type: 'back',
        tier: 4,
        label: 'Salto arrière saisi',
        requires: ['reverse', 'grab'],
        goal: {
            eval: 'sequence',
            steps: [
                { type: 'trick', where: { kind: 'flip', direction: 'back' } },
                { type: 'trick', where: { kind: 'grab' } },
            ],
            within: 0.05,
            target: 1,
        },
    },
    {
        id: 'C09',
        type: 'tricks',
        tier: 1,
        label: 'Réussis 10 figures',
        goal: { on: 'trick', eval: 'count', target: 10 },
    },
    {
        id: 'C10',
        type: 'tricks',
        tier: 2,
        label: 'Réussis 30 figures',
        goal: { on: 'trick', eval: 'count', target: 30 },
    },
    {
        id: 'C11',
        type: 'tricks',
        tier: 3,
        label: 'Réussis 80 figures',
        goal: { on: 'trick', eval: 'count', target: 80 },
    },
    {
        id: 'C12',
        type: 'grab',
        tier: 1,
        label: 'Réussis 3 saisies',
        requires: ['grab'],
        goal: { on: 'trick', where: { kind: 'grab' }, eval: 'count', target: 3 },
    },
    {
        id: 'C13',
        type: 'grab',
        tier: 2,
        label: 'Réussis 2 saisies tendues',
        requires: ['grab'],
        goal: { on: 'trick', where: { kind: 'grab', variant: 'stretch' }, eval: 'count', target: 2 },
    },
    {
        id: 'C14',
        type: 'grind',
        tier: 1,
        label: 'Glisse sur 2 pierres',
        requires: ['grind'],
        goal: { on: 'trick', where: { kind: 'grind' }, eval: 'count', target: 2 },
    },
    {
        id: 'C15',
        type: 'grind',
        tier: 2,
        label: 'Réussis une cadence',
        requires: ['grind'],
        goal: { on: 'trick', where: { kind: 'cadence' }, eval: 'count', target: 1 },
    },
    // flow — Flow mode, speed, perfect launches, chains
    { id: 'C16', type: 'flow', tier: 1, label: 'Entre en Flow', goal: { on: 'flow:start', eval: 'count', target: 1 } },
    {
        id: 'C17',
        type: 'flow',
        tier: 2,
        label: 'Entre 2 fois en Flow',
        goal: { on: 'flow:start', eval: 'count', target: 2 },
    },
    {
        id: 'C18',
        type: 'flow',
        tier: 3,
        label: 'Entre 5 fois en Flow',
        goal: { on: 'flow:start', eval: 'count', target: 5 },
    },
    {
        id: 'C19',
        type: 'flow',
        tier: 4,
        label: 'Reste 60 s en Flow',
        goal: { on: 'flow:end', eval: 'count', sum: 'seconds', target: 60 },
    },
    { id: 'C20', type: 'speed', tier: 1, label: 'Atteins 30 m/s', goal: { tick: 'speed', target: 30 } },
    { id: 'C21', type: 'speed', tier: 2, label: 'Atteins 45 m/s', goal: { tick: 'speed', target: 45 } },
    { id: 'C22', type: 'speed', tier: 3, label: 'Atteins 50 m/s', goal: { tick: 'speed', target: 50 } },
    { id: 'C23', type: 'perfect', tier: 1, label: '3 envols parfaits', goal: { tick: 'perfects', target: 3 } },
    { id: 'C24', type: 'perfect', tier: 2, label: '20 envols parfaits', goal: { tick: 'perfects', target: 20 } },
    { id: 'C25', type: 'perfect', tier: 3, label: '60 envols parfaits', goal: { tick: 'perfects', target: 60 } },
    {
        id: 'C26',
        type: 'combo',
        tier: 1,
        label: 'Enchaîne ×3',
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C27',
        type: 'combo',
        tier: 2,
        label: 'Enchaîne ×4',
        goal: { on: 'combo:bank', where: { multiplier: { min: 4 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C28',
        type: 'combo',
        tier: 3,
        label: 'Enchaîne ×5',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C29',
        type: 'combo',
        tier: 4,
        label: 'Encaisse ×5 trois fois',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 3 },
    },
    // hazard — chasms, « au ras », obstacles
    {
        id: 'C30',
        type: 'chasm',
        tier: 1,
        label: 'Franchis 3 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 3 },
    },
    {
        id: 'C31',
        type: 'chasm',
        tier: 2,
        label: 'Franchis 8 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 8 },
    },
    {
        id: 'C32',
        type: 'chasm',
        tier: 3,
        label: 'Franchis 20 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 20 },
    },
    {
        id: 'C33',
        type: 'chasm',
        tier: 4,
        label: 'Franchis 40 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 40 },
    },
    {
        id: 'C34',
        type: 'close',
        tier: 2,
        label: 'Un passage AU RAS !',
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 1 },
    },
    {
        id: 'C35',
        type: 'close',
        tier: 3,
        label: '2 AU RAS ! en une course',
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 2 },
    },
    {
        id: 'C36',
        type: 'close',
        tier: 4,
        label: '3 AU RAS ! en une course',
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 3 },
    },
    {
        id: 'C37',
        type: 'hazard',
        tier: 1,
        label: 'Franchis 10 obstacles',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 10 },
    },
    {
        id: 'C38',
        type: 'hazard',
        tier: 2,
        label: 'Franchis 30 obstacles',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 30 },
    },
    {
        id: 'C39',
        type: 'hazard',
        tier: 3,
        label: 'Franchis 80 obstacles',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 80 },
    },
    // endurance — the storm, clean riding, score
    { id: 'C40', type: 'survive', tier: 1, label: 'Survis 3 min', goal: { tick: 'time', target: 180 } },
    { id: 'C41', type: 'survive', tier: 2, label: 'Survis 5 min', goal: { tick: 'time', target: 300 } },
    { id: 'C42', type: 'survive', tier: 3, label: 'Survis 8 min', goal: { tick: 'time', target: 480 } },
    { id: 'C43', type: 'survive', tier: 4, label: 'Survis 12 min', goal: { tick: 'time', target: 720 } },
    { id: 'C44', type: 'clean', tier: 1, label: '1000 m sans chute', goal: { tick: 'clean', target: 1000 } },
    { id: 'C45', type: 'clean', tier: 2, label: '1500 m sans chute', goal: { tick: 'clean', target: 1500 } },
    { id: 'C46', type: 'clean', tier: 3, label: '6000 m sans chute', goal: { tick: 'clean', target: 6000 } },
    { id: 'C47', type: 'clean', tier: 4, label: '10 000 m sans chute', goal: { tick: 'clean', target: 10000 } },
    { id: 'C48', type: 'score', tier: 1, label: 'Score 5 000', goal: { tick: 'score', target: 5000 } },
    { id: 'C49', type: 'score', tier: 2, label: 'Score 20 000', goal: { tick: 'score', target: 20000 } },
    { id: 'C50', type: 'score', tier: 3, label: 'Score 60 000', goal: { tick: 'score', target: 60000 } },
    { id: 'C51', type: 'score', tier: 4, label: 'Score 200 000', goal: { tick: 'score', target: 200000 } },
]);

const BY_ID = new Map(CHALLENGES.map((def) => [def.id, def]));
export function challengeById(id: string): ChallengeDef | null {
    return BY_ID.get(id) ?? null;
}
