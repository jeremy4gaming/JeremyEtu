// The parts where a ball, or a bolt, goes from the floor to the ceiling and back.
import { STEPS_PER_SIGN } from './rhythm.ts';
import { figuresOf } from './score.ts';
import type { Part } from './score.ts';
import type { Space, Span } from './space.ts';
import type { Stage } from './stage.ts';
import { opposite } from './terrain.ts';
import type { Surface } from './terrain.ts';
import { dig, pile } from './traps.ts';

/** Height that a ball crosses in half a beat, and in a little less than a beat. A bolt needs no time. */
const QUICK = 2;
const SLOW = 5;
/** Most spikes in a row: enough to see where the ball must not be. */
const ROW = 4;

export function layBall(stage: Stage, part: Part) {
    const { terrain, physics } = stage;
    const { size, x: from } = physics;
    const figures = figuresOf(part);
    const quick = part.mode === 'Ball' && figures.some(({ sign, length }) => sign !== '.' && length === 1);
    /** The other side, this far from the one where it runs. */
    const layOther = (x: number, gap: number) => {
        const { side, height } = terrain.surface(stage.side);
        terrain.lay(opposite(side), x, height + side * (size + gap));
    };
    layOther(from, quick ? QUICK : SLOW);

    const start = stage.step;
    const turns = figures.flatMap(({ sign, at, length }): (Span & { sign: string; surface: Surface })[] => {
        const surface = terrain.surface(stage.side);
        const turn = { sign, surface, from: physics.x, to: 0 };
        if (/[xo2-9]/.test(sign)) {
            if (!physics.grounded) throw new Error('It has to turn while it is still in the air');
            // A ball that came late has nearly landed by then. A bolt looks for the wall when it leaves, even early.
            const ahead = part.mode === 'Bolt' ? stage.leeway * stage.stride + size / 2 : 0;
            if (/\d/.test(sign)) layOther(physics.x - ahead, Number(sign));
            stage.tap();
        } else if (sign !== '.') {
            throw new Error(`« ${sign} » is not a sign of a ball or of a bolt`);
        }
        stage.advance(start + (at + length) * STEPS_PER_SIGN);
        turn.to = physics.x;
        return sign === '.' ? [] : [turn];
    });
    const end = physics.x;
    return (space: Space) => {
        for (const [index, { sign, surface, from: leaves }] of turns.entries()) {
            // The ball comes back to this side with the next turn.
            const span = { from: leaves, to: turns[index + 1]?.to ?? end };
            if (sign === 'o') dig(stage, span, surface, space);
            else pile(stage, span, surface, space, { size, spikes: true, most: ROW });
        }
    };
}
