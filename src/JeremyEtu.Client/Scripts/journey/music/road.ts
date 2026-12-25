// What the score sees of the run each time that it writes a step. It knows nothing else of the game.

/** A jump, in seconds. */
export interface Flight {
    readonly since: number;
    /** Until the board touches the sand. Infinite when nothing tells it: under the wing, or over the void. */
    readonly left: number;
}

export interface Road {
    /** In metres per second. */
    readonly speed: number;
    /** The multiplier of the chain under way, 0 without one. */
    readonly chain: number;
    readonly flow: boolean;
    /** The rider gets up. */
    readonly fallen: boolean;
    /** Null on the sand, or on a rail. */
    readonly flight: Flight | null;
    /** From 0, in the hollows, to 1. */
    readonly height: number;
    /** In seconds, until the crest that ends the act. */
    readonly crest: number;
    /** The landscape behind it. Null at the end of the Voyage. */
    readonly beyond: string | null;
}
