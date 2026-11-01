import { addCoinArc, addPadRing, addPlatformSpike, addSpikeRun, addStairs, addTwinPlatforms } from './patterns.ts';
import type { ChallengeFrame, LayoutContext } from './types.ts';
import { required } from '../../shared/required.ts';

export function addGeneratedChallenge(
    ctx: LayoutContext,
    sequence: number,
    startX: number,
    endX: number,
    difficulty: number,
    seed: number,
    lastPattern = -1,
    isBreather = false
) {
    const profile = ctx.visual;
    const width = Math.max(7, endX - startX);
    const pattern = choosePattern(sequence, seed, difficulty, lastPattern, isBreather);
    const accent = sequence % 2 === 0 ? profile.accent : profile.secondary;
    const baseId = `duration-${sequence}`;
    const frame: ChallengeFrame = {
        add: ctx.add,
        baseId,
        startX,
        width,
        difficulty,
        hazard: difficulty >= 7 ? '#fb7185' : '#ef4444',
        platformColor: difficulty >= 7 ? profile.accent : profile.horizon,
    };

    frame.add({
        id: `${baseId}-marker`,
        type: 'Decoration',
        x: startX + 1,
        y: 2.35,
        width: 1,
        height: 1,
        rotation: 45,
        color: accent,
        solid: false,
        payload: 'warning',
        zIndex: -1,
    });

    switch (pattern) {
        case 0:
            addSpikeRun(frame);
            break;
        case 1:
            addPlatformSpike(frame);
            break;
        case 2:
            addPadRing(frame);
            break;
        case 3:
            addTwinPlatforms(frame);
            break;
        case 5:
            addStairs(frame);
            break;
        default:
            addCoinArc(frame);
    }
    return pattern;
}

function choosePattern(sequence: number, seed: number, difficulty: number, lastPattern: number, isBreather: boolean) {
    let pattern = Math.abs((seed * 31 + sequence * 17 + difficulty * 13) % 6);
    if (difficulty <= 2) {
        pattern = required([0, 1, 4, 5][(sequence + seed) % 4], 'easy challenge pattern');
    } else if (difficulty <= 3) {
        pattern = required([0, 1, 2, 4, 5][(sequence + seed) % 5], 'mid challenge pattern');
    }
    if (pattern === lastPattern) {
        pattern = (pattern + 1 + (seed % 3)) % 6;
    }
    if (isBreather) {
        pattern = 5;
    }
    return pattern;
}
