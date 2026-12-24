// Types of the combo chain (combo.ts has the rules that they describe).
/** How the rider touches the ground. */
export type LandingKind = 'clean' | 'ordinary' | 'difficult' | 'wipeout';
/** What makes the rider fall, when it is not the landing itself. */
export type FallCause = 'chasm' | 'rock' | 'pillar';
export type ComboLossCause = 'lateGrab' | 'difficult' | 'wipeout' | 'obstacle';

/** `reverse` is the back flip, `stretch` the grab held at the top, `flipGrab` the bonus of both in one jump. */
export type ComboKind = 'flip' | 'reverse' | 'grab' | 'stretch' | 'grind' | 'cadence' | 'flipGrab';
export type StyleSource = 'perfect' | 'boost' | 'hazard' | 'close';

export type RailId = number | string;
// Trick count (or fatigue) per trick kind.
export type KindCounts = Record<ComboKind, number>;
export interface TrickSpec {
    points: number;
    links: number;
    perTurn: boolean;
    grace: 'full' | 'hold' | 'release';
    rail?: boolean;
    repeat?: readonly number[];
    bonus?: boolean;
}
export interface ChainName {
    id: string;
    bit: number;
    name: string;
    bonus: number;
    match: (tail: ComboKind[], combo: Combo) => boolean;
}
export interface Combo {
    links: number;
    pending: number;
    grace: number;
    tricks: number;
    support: number;
    relics: number;
    kinds: KindCounts;
    variety: number;
    hold: boolean;
    held: number;
    rail: RailId | null;
    railAccrued: number;
    rails: RailId[];
    cadences: RailId[];
    fatigue: KindCounts;
    style: number;
    named: number;
    sequence: ComboKind[];
}
export interface TrickParams {
    turns?: number;
    scale?: number;
    railId?: RailId | null;
    skyway?: boolean;
    points?: number;
    links?: number;
}
export interface TrickResult {
    kind: ComboKind;
    trick: boolean;
    points: number;
    links: number;
    variety: boolean;
    repeat: number;
    factor: number;
    opened: boolean;
    multiplier: number;
}
export interface ComboBank {
    points: number;
    multiplier: number;
    links: number;
}
