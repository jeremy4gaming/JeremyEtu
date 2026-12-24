// What the save shows that the player has done: some achievements and most cosmetics reward it.
import type { LifetimeKey } from '../save/shape.ts';

export type Feat =
    | { kind: 'level'; level: number }
    | { kind: 'stars'; stars: number }
    /** This medal or a better one, in so many landscapes. */
    | { kind: 'medal'; tier: number; count: number }
    | { kind: 'mission'; id: string }
    | { kind: 'achievement'; id: string }
    /** Its end: the one of the last chapter is the end of the Voyage. */
    | { kind: 'chapter'; id: string }
    /** All of them. */
    | { kind: 'memories' }
    /** So many metres in one run, in each of the four landscapes of Libre. */
    | { kind: 'everywhere'; meters: number }
    /** The three challenges of a run, in each of the four landscapes of Libre. */
    | { kind: 'mastered' }
    /** Each kind of trick, at least once. */
    | { kind: 'trickKinds' }
    | { kind: 'zen'; seconds: number }
    | { kind: 'lifetime'; key: LifetimeKey; value: number };
