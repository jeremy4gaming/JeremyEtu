import { authoredGroundEnd, computeLevelLength, difficultyOf, levelSeed } from './measure.ts';
import type { LayoutContext, Pit } from './types.ts';

export function generatedPits(ctx: LayoutContext, levelLength: number): Pit[] {
    const difficulty = difficultyOf(ctx.level);
    const groundEnd = authoredGroundEnd(ctx.level);
    const startX = Math.max(groundEnd + 22, computeLevelLength(ctx.level) + 16);
    const endX = levelLength - 22;
    const available = endX - startX;
    if (available < 55) {
        return [];
    }

    const seed = levelSeed(ctx);
    const pitWidth = difficulty <= 2 ? 1.85 : difficulty <= 3 ? 2.15 : difficulty <= 6 ? 2.65 : 3.05;
    const desiredCount = difficulty <= 3 ? 2 : difficulty <= 6 ? 3 : 4;
    const count = Math.max(1, Math.min(desiredCount, Math.floor(available / 44)));
    const interval = available / (count + 1);

    return Array.from({ length: count }, (_, index) => {
        const wiggle = (((seed >> (index * 3)) & 7) - 3) * 0.45;
        return {
            x: Math.round((startX + interval * (index + 1) + wiggle) * 10) / 10,
            width: pitWidth,
        };
    });
}

export function addGeneratedPitChallenge(ctx: LayoutContext, index: number, pit: Pit, difficulty: number) {
    const baseId = `duration-pit-${index}`;
    const platformColor = difficulty >= 7 ? ctx.visual.accent : ctx.visual.horizon;
    const gapCenter = pit.x + pit.width / 2;

    ctx.add({
        id: `${baseId}-coin`,
        type: 'Coin',
        x: gapCenter - 0.4,
        y: difficulty <= 3 ? 3.6 : 4.15,
        width: 0.78,
        height: 0.78,
        rotation: 0,
        color: '#facc15',
        solid: false,
        payload: '',
        zIndex: 4,
    });

    if (difficulty <= 3) {
        ctx.add({
            id: `${baseId}-step-after`,
            type: 'Block',
            x: pit.x + pit.width + 2.4,
            y: 0.45,
            width: 5.6,
            height: 0.65,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        return;
    }

    ctx.add({
        id: `${baseId}-step-before`,
        type: 'Block',
        x: pit.x - 5.3,
        y: 2.15,
        width: 3.8,
        height: 0.65,
        rotation: 0,
        color: platformColor,
        solid: true,
        payload: '',
        zIndex: 1,
    });
    ctx.add({
        id: `${baseId}-step-after`,
        type: 'Block',
        x: pit.x + pit.width + 1.8,
        y: difficulty <= 6 ? 2.85 : 3.25,
        width: 4.2,
        height: 0.65,
        rotation: 0,
        color: platformColor,
        solid: true,
        payload: '',
        zIndex: 1,
    });

    if (difficulty >= 7) {
        ctx.add({
            id: `${baseId}-upper-coin`,
            type: 'Coin',
            x: pit.x + pit.width + 3.2,
            y: 4.65,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
    }
}
