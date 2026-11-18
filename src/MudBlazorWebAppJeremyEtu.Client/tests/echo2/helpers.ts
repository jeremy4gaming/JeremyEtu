// Aides communes aux tests d'Echo v2 : salle plate, intentions, simulation à pas fixe.
import { type Room, type Solid } from '../../Scripts/echo2/Room.ts';
import { IDLE, STEP, step, type Intent, type State } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING, type Tuning } from '../../Scripts/echo2/Tuning.ts';

export const T: Tuning = { ...DEFAULT_TUNING, glideOnHold: 0 };

export function flatRoom(extra: Solid[] = [], targets: Room['targets'] = []): Room {
    return {
        solids: [{ x: -100, y: -4, z: -100, w: 300, h: 4, d: 200 }, ...extra],
        targets,
        corners: [{ title: 'essai', hint: '', x: 0, y: 0, z: 0 }],
        marks: [],
        spawn: { x: 0, y: 0, z: 0 },
        killY: -30,
    };
}

export const intent = (patch: Partial<Intent> = {}): Intent => ({ ...IDLE, ...patch });

export function run(s: State, room: Room, t: Tuning, seconds: number, input: (s: State, i: number) => Intent) {
    const n = Math.round(seconds / STEP);
    for (let i = 0; i < n; i += 1) step(s, room, input(s, i), t);
}

/** Court vers +x à pleine vitesse pendant `seconds`. */
export function runUp(s: State, room: Room, seconds = 1.5) {
    run(s, room, T, seconds, () => intent({ moveX: 1 }));
}

export function peak(s: State, room: Room, t: Tuning, seconds: number, input: (s: State, i: number) => Intent): number {
    let top = s.y;
    run(s, room, t, seconds, (st, i) => {
        top = Math.max(top, st.y);
        return input(st, i);
    });
    return top;
}
