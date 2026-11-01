// Types de la chaîne de combo (les règles qu'ils décrivent sont dans Combo.ts).
export type RailId = number | string;
// Trick count (or fatigue) per trick kind.
export type KindCounts = Record<string, number>;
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
    match: (tail: string[], combo: Combo) => boolean;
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
    sequence: string[];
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
    kind: string;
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
