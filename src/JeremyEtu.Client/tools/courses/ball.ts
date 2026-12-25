// The parts where the ball goes from the floor to the ceiling and back.
import { STEPS_PER_SIGN } from './rhythm.ts';
import { figuresOf } from './score.ts';
import type { Part } from './score.ts';
import type { Space, Span } from './space.ts';
import type { Stage } from './stage.ts';
import { opposite } from './terrain.ts';
import type { Surface } from './terrain.ts';
import { dig, pile } from './traps.ts';

/** Height that the ball crosses in half a beat, and in a little less than a beat. */
const QUICK = 2;
const SLOW = 5;
/** Most spikes in a row: enough to see where the ball must not be. */
const ROW = 4;

export function layBall(stage: Stage, part: Part) {
    const { terrain, physics } = stage;
    const { size, x: from } = physics;
    const figures = figuresOf(part);
    const quick = figures.some(({ sign, length }) => sign !== '.' && length === 1);
    const left = terrain.surface(stage.side);
    const far = left.height + left.side * (size + (quick ? QUICK : SLOW));
    terrain.lay(opposite(left.side), from, far);

    const start = stage.step;
    const turns = figures.flatMap(({ sign, at, length }): (Span & { sign: string; surface: Surface })[] => {
        const surface = terrain.surface(stage.side);
        const turn = { sign, surface, from: physics.x, to: 0 };
        if (sign === 'x' || sign === 'o') {
            if (!physics.grounded) throw new Error('The ball has to turn while it is still in the air');
            stage.tap();
        } else if (sign !== '.') {
            throw new Error(`« ${sign} » is not a sign of the ball`);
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
