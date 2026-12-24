// Skinks: small lizards on the backdrop edge that dart away within 6 u.
import { required } from '../../../shared/required.ts';
import type { JourneyState } from '../state.ts';
import { Z, MAX_SKINKS } from './constants.ts';
import { scaled, skinkX } from './conditions.ts';
import { shade } from './ink.ts';
import { put } from './pool.ts';
import { onScreen } from './view.ts';
import type { Ink, WildlifeFrame, WildlifeSystem } from './types.ts';

export function drawSkinks(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const plan = wildlife.plan,
        t = wildlife.time;
    if (plan.skinks === 0 || wildlife.dayW < 0.5 || wildlife.stormW > 0.3) return;
    const p = wildlife.palette;
    const skin = shade(
        wildlife.inks.skink,
        fog,
        p.skink,
        p.furDusk,
        wildlife.conditions.sunset * 0.4,
        0.08 + wildlife.haze
    );
    const skinks = scaled(plan.skinks, wildlife.density);
    for (let index = 0; index < skinks && index < MAX_SKINKS; index++) {
        const sx = skinkX(plan, index);
        if (required(wildlife.skinkDart[index], 'skinkDart[index]') < 0 && state.playing && x > sx - 6)
            wildlife.skinkDart[index] = t;
        const dart = required(wildlife.skinkDart[index], 'skinkDart[index]');
        const age = dart < 0 ? -1 : t - dart;
        if (age > 0.55 || !onScreen(frame, sx, 1)) continue;
        const run = Math.max(0, age);
        const px = sx + run * 3.2,
            pz = Z.skink - run * 4.5,
            py = required(wildlife.skinkGround[index], 'skinkGround[index]') + 0.04;
        const wiggle = Math.sin(t * (age >= 0 ? 40 : 3) + index * 2.1);
        put(wildlife.figures, px, py, pz, 0, 0.26, 0.055, 0.07, skin.r, skin.g, skin.b);
        put(wildlife.figures, px - 0.21, py + 0.005, pz, wiggle * 0.2, 0.2, 0.03, 0.03, skin.r, skin.g, skin.b);
    }
}
