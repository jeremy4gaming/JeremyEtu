import { harmonyAt } from '../MusicScores.ts';
import { nearestPitch } from './schedule.ts';
import { audible, seconds } from './session.ts';
import type { PreviewSession } from './session.ts';
import { register } from './voices.ts';
import { required } from '../../shared/required.ts';

const EFFECT_ALIASES: Record<string, string> = {
    jump: 'jump',
    wallJump: 'wallJump',
    wallVault: 'wallJump',
    land: 'land',
    attack: 'punch',
    punch: 'punch',
    enemyHit: 'punch',
    shotHit: 'punch',
    heavy: 'heavy',
    charged: 'heavy',
    bossHit: 'heavy',
    groundPound: 'pound',
    pound: 'pound',
    poundLand: 'pound',
    shockwave: 'pound',
    wallRun: 'wallRun',
    pickup: 'pickup',
    memory: 'memory',
    spring: 'spring',
    hurt: 'hurt',
    guard: 'guard',
    stagger: 'guard',
    bossSlam: 'bossSlam',
    crumble: 'crumble',
};
const camel = (text: unknown) => String(text).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const effectName = (kind: string) => EFFECT_ALIASES[camel(kind)] ?? 'jump';

// The harmony that effects and stingers use to stay in key: the root near middle C, and the
// third and fifth above it.
export function currentHarmony(s: PreviewSession) {
    const step = Math.floor(seconds(s) / s.score.stepSeconds);
    const harmony = harmonyAt(s.score, step);
    const root = nearestPitch(harmony.root, 62);
    return {
        harmony,
        root,
        third: root + required(harmony.intervals[1], 'harmony.intervals[1]'),
        fifth: root + required(harmony.intervals[2], 'harmony.intervals[2]'),
    };
}

// The pickup climbs a pentatonic ladder, one note per pickup, and resets after a pause.
function ladderNote(s: PreviewSession, harmony: ReturnType<typeof harmonyAt>) {
    const scale = harmony.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    const base = nearestPitch(harmony.tonic % 12, 69);
    const index = Math.min(s.ladder, 9) - (s.ladder > 9 ? s.ladder % 2 : 0);
    return base + required(scale[index % 5], 'scale[index % 5]') + 12 * Math.floor(index / 5);
}

// Every effect is pitched from the current chord; a melodic one lands on the next grid step.
export function playEffect(s: PreviewSession, kind: string, { melodic = false }: { melodic?: boolean } = {}) {
    if (!s.playing || s.disposed || !s.graph || s.context?.state !== 'running' || !audible(s, 'effects')) return;
    const name = effectName(kind);
    const now = s.context.currentTime;
    // A held key or a burst of events must not stack identical sounds.
    if (now - (s.lastEffect.get(name) ?? -10) < 0.035) return;
    s.lastEffect.set(name, now);
    let when = now + 0.004;
    if (melodic) {
        const clock = seconds(s);
        const wait = Math.ceil(clock / s.score.stepSeconds - 0.000001) * s.score.stepSeconds - clock;
        when = now + Math.max(0.004, wait < 0.05 ? wait : 0);
    }
    const { harmony, root, third, fifth } = currentHarmony(s);
    let note: number | undefined;
    if (name === 'pickup') {
        if (now - s.ladderAt > 1.6) s.ladder = 0;
        note = ladderNote(s, harmony);
        s.ladder++;
        s.ladderAt = now;
    }
    s.effectCount++;
    register(s, s.graph.kit.sfx(name, { when, root, third, fifth, note, velocity: 1 }), 4, 'effect');
}
