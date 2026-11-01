import { WORLD } from '../config.ts';
import { overlapsPit } from '../util.ts';
import { addGeneratedChallenge } from './challenges.ts';
import { authoredGroundEnd, computeLevelLength, difficultyOf, levelPlayLength, levelSeed } from './measure.ts';
import { addGeneratedPitChallenge, generatedPits } from './pits.ts';
import type { LayoutContext } from './types.ts';

export function addDurationExtensionGround(ctx: LayoutContext) {
    const levelLength = levelPlayLength(ctx.level);
    const groundEnd = authoredGroundEnd(ctx.level);
    if (levelLength <= groundEnd + 4) {
        return;
    }

    const pits = generatedPits(ctx, levelLength);
    let cursor = groundEnd;
    let segmentIndex = 0;

    for (const pit of pits) {
        addExtensionGroundSegment(ctx, segmentIndex, cursor, pit.x - cursor);
        ctx.add({
            id: `duration-pit-${segmentIndex}-marker`,
            type: 'Decoration',
            x: pit.x - 1.6,
            y: 2.45,
            width: 1.2,
            height: 1.2,
            rotation: 45,
            color: '#fbbf24',
            solid: false,
            payload: 'warning',
            zIndex: -1,
        });
        cursor = pit.x + pit.width;
        segmentIndex += 1;
    }

    addExtensionGroundSegment(ctx, segmentIndex, cursor, levelLength + WORLD.levelPadding - cursor);
}

function addExtensionGroundSegment(ctx: LayoutContext, index: number, x: number, width: number) {
    if (width <= 0.5) {
        return;
    }

    ctx.add({
        id: `duration-extension-ground-${index}`,
        type: 'Block',
        x,
        y: -1,
        width,
        height: 2,
        rotation: 0,
        color: ctx.visual.horizon,
        solid: true,
        payload: '',
        zIndex: -2,
    });
}

export function addDurationExtensionGameplay(ctx: LayoutContext) {
    const levelLength = levelPlayLength(ctx.level);
    const startX = Math.max(authoredGroundEnd(ctx.level) + 8, computeLevelLength(ctx.level) + 2);
    const endX = levelLength - 14;
    if (endX <= startX + 12) {
        return;
    }

    const difficulty = difficultyOf(ctx.level);
    const seed = levelSeed(ctx);
    const spacing = difficulty <= 3 ? 23 - difficulty * 1.5 : Math.max(11.5, 18 - difficulty * 0.55);
    const pits = generatedPits(ctx, levelLength);
    let sequence = 0;

    let lastPattern = -1;
    for (let x = startX; x < endX; x += spacing) {
        const challengeEnd = Math.min(endX, x + spacing);
        if (!overlapsPit(x, challengeEnd, pits)) {
            const isBreather = sequence > 0 && sequence % (difficulty >= 7 ? 4 : 3) === 0;
            lastPattern = addGeneratedChallenge(
                ctx,
                sequence,
                x,
                challengeEnd,
                difficulty,
                seed,
                lastPattern,
                isBreather
            );
        }
        sequence += 1;
    }

    pits.forEach((pit, index) => addGeneratedPitChallenge(ctx, index, pit, difficulty));
}
