import type { FlowShape, MoodShape, StormShapeValues } from './types.ts';

export const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);

// Flow V4: Flow mode layer. Levels I/II/III add, in the key of the running
// theme and on its grid: I a driving kit (sixteenth hats, syncopated low
// thumps), II a sixteenth pluck arpeggio of chord tones, III a high string
// pad. `gentle` (Voyage) softens every tier and drops the thumps. Targets
// only; the scheduler glides each tier in over half a bar and out over a bar.
export const FLOW_LEVELS = 3;
export function flowShape(
    level: number,
    gentle = false,
    out: FlowShape = { level: 0, gentle: false, drums: 0, thumps: 0, arp: 0, pad: 0 }
): FlowShape {
    const depth = Number.isFinite(level) ? Math.max(0, Math.min(FLOW_LEVELS, Math.floor(level))) : 0;
    const scale = gentle ? 0.6 : 1;
    out.level = depth;
    out.gentle = gentle === true;
    out.drums = depth >= 1 ? scale : 0;
    out.thumps = depth >= 1 && !gentle ? 1 : 0;
    out.arp = depth >= 2 ? scale : 0;
    out.pad = depth >= 3 ? scale : 0;
    return out;
}
// Chord indices of the flow pluck per eighth: two sixteenths each, rising
// through the chord and turning at the top (one bar = one arch).
export const FLOW_ARP = [
    [1, 2],
    [3, 4],
    [2, 3],
    [4, 3],
    [1, 2],
    [3, 4],
    [4, 3],
    [2, 1],
];
export const FLOW_PLUCK_PAN = 0.28;
export const FLOW_PAD_PANS = [-0.72, 0.08, 0.72];

// Flow V4: storm pressure (Libre). danger 0..1 (Storm.js) darkens and softens
// the score as the front closes in: from danger STORM_SHAPE.from the tone
// low-pass closes toward STORM_SHAPE.tone at contact (monotonic) and the lead
// and optional voices dip (-3.7 dB at contact). tension 1 (warn 2) adds a
// low cello ostinato (3+3+2 accents), 2 (« dernière chance ») a heartbeat.
export const STORM_SHAPE = Object.freeze({ from: 0.4, tone: 1500, lead: 0.35 });
export function stormShape(
    danger: number,
    tension = 0,
    out: StormShapeValues = { danger: 0, tone: 0, lead: 0, ostinato: 0, heartbeat: 0 }
): StormShapeValues {
    const d = Number.isFinite(danger) ? Math.max(0, Math.min(1, danger)) : 0;
    const s = Math.max(0, (d - STORM_SHAPE.from) / (1 - STORM_SHAPE.from));
    const level = Number.isFinite(tension) ? Math.max(0, Math.min(2, Math.floor(tension))) : 0;
    out.danger = d;
    out.tone = s > 0 ? 20000 * (STORM_SHAPE.tone / 20000) ** s : 20000;
    out.lead = 1 - STORM_SHAPE.lead * s;
    out.ostinato = level >= 1 ? 1 : 0;
    out.heartbeat = level >= 2 ? 1 : 0;
    return out;
}

// Weather mood (R3). 0.5/0.5 is neutral and leaves the arrangement exactly as
// it was. Darker brightness closes a low-pass on the score (about 3.2 kHz at
// 0.12, the sandstorm) and softens the lead (-6 dB at 0.12); sparser density
// softens the optional voices (counter, shaker, fills) and opens the room
// (0.18 -> 0.28 at 0); fuller density lets a soft harp arpeggio in even at
// calm intensity (drizzle "rain"). Everything is baked into note volumes or
// slow parameter glides, so a mood change never cuts or clicks.
export const TONE_OPEN = 20000;
export const TONE_DARK = 1800;
export function moodShape(
    brightness: number,
    density: number,
    out: MoodShape = { lead: 0, sparse: 0, arpeggio: 0, room: 0, tone: 0 }
): MoodShape {
    out.lead = brightness < 0.5 ? 1 - (0.5 - brightness) * 1.3 : 1;
    out.sparse = density < 0.5 ? 1 - (0.5 - density) * 1.2 : 1;
    out.arpeggio = density > 0.5 ? (density - 0.5) * 1.2 : 0;
    out.room = 0.18 + (density < 0.5 ? (0.5 - density) * 0.2 : 0);
    out.tone = brightness < 0.5 ? TONE_DARK * (TONE_OPEN / TONE_DARK) ** (brightness / 0.5) : TONE_OPEN;
    return out;
}
