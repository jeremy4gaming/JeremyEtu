import { WORLD } from '../config.ts';
import { playLength } from '../progress.ts';
import { hashText } from '../util.ts';
import type { LayoutContext, LevelData } from './types.ts';

export function difficultyOf(level: LevelData | null | undefined) {
    return Math.max(1, Math.min(10, Number(level?.metadata?.difficulty) || 1));
}

export function computeLevelLength(level: LevelData) {
    return Math.max(...level.objects.map((object) => object.x + object.width), 30) + WORLD.levelPadding;
}

export function levelPlayLength(level: LevelData) {
    return playLength(level?.metadata?.length, computeLevelLength(level), level?.metadata?.difficulty);
}

export function levelSeed(ctx: LayoutContext) {
    return hashText(ctx.level.metadata?.id || ctx.levelId || 'level');
}

export function authoredGroundEnd(level: LevelData) {
    const groundBlocks = level.objects
        .filter(
            (object) =>
                object.type === 'Block' &&
                object.solid !== false &&
                Math.abs(object.y + object.height - WORLD.groundTop) <= 0.25 &&
                object.x >= -1
        )
        .sort((left, right) => left.x - right.x);

    let groundEnd = 0;
    for (const object of groundBlocks) {
        if (object.x > groundEnd + 1.5) {
            continue;
        }
        groundEnd = Math.max(groundEnd, object.x + object.width);
    }

    return Math.max(groundEnd, computeLevelLength(level) - WORLD.levelPadding);
}
