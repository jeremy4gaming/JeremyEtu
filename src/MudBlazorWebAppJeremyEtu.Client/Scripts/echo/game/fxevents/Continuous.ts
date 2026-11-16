import type { FxPlayer, FxView, ParticleSink, ThemeFx } from './Types.ts';
import { CREAM, MINT } from './Palette.ts';
import { themeFxOf } from './Primitives.ts';

const REDUCED_AMBIENT = Object.freeze({ calm: true, alpha: 0.7 });
interface Timers {
    run: number;
    wall: number;
    wallPuff: number;
    glide: number;
    glideStar: number;
    charge: number;
    pound: number;
    speed: number;
    mote: number;
    slide: number;
    swim: number;
    wasSwimming: boolean;
}

const TIMERS = new WeakMap<ParticleSink, Timers>();
const timersOf = (particles: ParticleSink) => {
    let timers = TIMERS.get(particles);
    if (!timers) {
        timers = {
            run: 0,
            wall: 0,
            wallPuff: 0,
            glide: 0,
            glideStar: 0,
            charge: 0,
            pound: 0,
            speed: 0,
            mote: 0,
            slide: 0,
            swim: 0,
            wasSwimming: false,
        };
        TIMERS.set(particles, timers);
    }
    return timers;
};

// Dust kicked up behind a running hero.
function runDust(player: FxPlayer, particles: ParticleSink, t: Timers, theme: Readonly<ThemeFx>, reduced: boolean) {
    const speed = Math.abs(player.vx);
    if (player.grounded && speed > 6 && t.run <= 0) {
        t.run = (reduced ? 0.32 : 0.1) - Math.min(0.03, (speed - 6) * 0.006);
        const side = player.vx > 0 ? -1 : 1;
        particles.spawn(
            'dust',
            player.x + side * 0.3,
            player.y + 0.08,
            side * (0.5 + particles.random() * 1.1),
            0.3 + particles.random() * 0.5,
            { scale: 0.62, color: theme.dust, alpha: reduced ? 0.7 : 1, calm: reduced }
        );
    }
}

// Glissade : une gerbe de poussière serrée derrière le héros, et une traînée claire au ras du sol.
function slideFx(player: FxPlayer, particles: ParticleSink, t: Timers, theme: Readonly<ThemeFx>, reduced: boolean) {
    if (!((player.sliding ?? 0) > 0) || t.slide > 0) return;
    t.slide = reduced ? 0.16 : 0.035;
    const back = player.vx >= 0 ? -1 : 1;
    particles.spawn(
        'dust',
        player.x + back * 0.5,
        player.y + 0.1,
        back * (1.2 + particles.random() * 1.6),
        0.5 + particles.random(),
        {
            scale: 0.85,
            color: theme.dust,
            calm: reduced,
        }
    );
    if (!reduced)
        particles.spawn('streak', player.x + back * 0.2, player.y + 0.12 + particles.random() * 0.25, back * 2.5, 0, {
            scale: 0.6,
            alpha: 0.7,
        });
}

// Nage : des bulles qui montent du héros ; une gerbe à l'entrée dans l'eau et à la sortie.
function swimFx(player: FxPlayer, particles: ParticleSink, t: Timers, reduced: boolean) {
    const swimming = !!player.swimming;
    if (swimming !== t.wasSwimming) {
        t.wasSwimming = swimming;
        particles.fan('bubble', player.x, player.y + 1, {
            count: reduced ? 4 : 10,
            angle: Math.PI / 2,
            arc: 2.2,
            speed: 3.2,
            speedVar: 0.6,
            scale: 0.7,
            life: 0.7,
            calm: reduced,
        });
    }
    if (!swimming || t.swim > 0) return;
    t.swim = reduced ? 0.5 : 0.16;
    particles.spawn('bubble', player.x - player.facing * 0.3, player.y + 1.2, (particles.random() - 0.5) * 0.6, 0.9, {
        scale: 0.45 + particles.random() * 0.3,
        life: 1.2,
        calm: reduced,
    });
}

// Wall run: mint streaks trail below the hero, a little dust is scraped off the wall.
function wallRunFx(player: FxPlayer, particles: ParticleSink, t: Timers, theme: Readonly<ThemeFx>, reduced: boolean) {
    if (!player.wallRun) return;
    if (t.wall <= 0) {
        t.wall = reduced ? 0.14 : 0.055;
        particles.spawn('streak', player.x + player.wallDir * 0.35, player.y + 0.3 + particles.random() * 0.9, 0, 0.8, {
            scale: 0.75,
            alpha: 0.85,
            calm: reduced,
        });
    }
    if (t.wallPuff <= 0) {
        t.wallPuff = reduced ? 0.4 : 0.16;
        particles.spawn(
            'dust',
            player.x + player.wallDir * 0.4,
            player.y + 0.2 + particles.random() * 0.8,
            -player.wallDir * 0.5,
            -0.4,
            { scale: 0.5, color: theme.dust, alpha: 0.8, calm: reduced }
        );
    }
}

// A glide sheds leaves (and the odd glint) behind it.
function glideFx(player: FxPlayer, particles: ParticleSink, t: Timers, theme: Readonly<ThemeFx>, reduced: boolean) {
    if (!player.gliding) return;
    if (t.glide <= 0) {
        t.glide = reduced ? 0.3 : 0.11;
        particles.spawn(
            theme.trail,
            player.x - player.facing * 0.45,
            player.y + 1.1 + particles.random() * 0.4,
            -player.facing * (0.5 + particles.random()),
            -0.2,
            { scale: 0.62, calm: reduced }
        );
    }
    if (!reduced && t.glideStar <= 0) {
        t.glideStar = 0.3;
        particles.spawn(
            'sparkle',
            player.x - player.facing * 0.7,
            player.y + 1 + particles.random() * 0.6,
            -player.facing * 0.6,
            0.1,
            { scale: 0.32, color: CREAM }
        );
    }
}

// Charging: motes of the hero's own mint energy gather on the chest.
function chargeFx(player: FxPlayer, particles: ParticleSink, t: Timers, reduced: boolean) {
    if (!(player.charging && player.charge > 0.1 && t.charge <= 0)) return;
    t.charge = reduced ? 0.22 : 0.075;
    const angle = particles.random() * 6.2832;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const cx = player.x + player.facing * 0.3;
    const cy = player.y + 1.1;
    particles.spawn('gather', cx + c * 1.35, cy + s * 1.35, -c * 3.3, -s * 3.3, {
        scale: 0.7,
        color: MINT,
        calm: reduced,
    });
}

// Pound: speed streaks above the falling hero, head down.
function poundFx(player: FxPlayer, particles: ParticleSink, t: Timers, reduced: boolean) {
    if (!(player.pounding && t.pound <= 0)) return;
    t.pound = reduced ? 0.14 : 0.05;
    particles.spawn(
        'streak',
        player.x + (particles.random() - 0.5) * 0.9,
        player.y + 1.7 + particles.random() * 1.1,
        0,
        -0.5,
        {
            scale: 1.1,
            color: [0.84, 1, 0.92],
            alpha: 0.8,
            calm: reduced,
        }
    );
}

// Speed lines, only at full tilt and only when motion is welcome: faint, sparse, left where they appeared.
function speedLines(player: FxPlayer, particles: ParticleSink, t: Timers, reduced: boolean) {
    const speed = Math.abs(player.vx);
    if (reduced || !(speed > 9.8 && !player.wallRun && t.speed <= 0)) return;
    t.speed = 0.24;
    particles.spawn(
        'streak',
        player.x + (particles.random() - 0.35) * 11,
        player.y + 0.2 + particles.random() * 3.2,
        0,
        0,
        {
            scale: 2.1,
            alpha: 0.28,
            color: CREAM,
            rot: 0,
            calm: false,
            life: 1.1,
        }
    );
}

// Ambient motes of the world, scattered over the visible area.
function ambientMotes(
    player: FxPlayer,
    particles: ParticleSink,
    t: Timers,
    theme: Readonly<ThemeFx>,
    reduced: boolean,
    view: FxView | null | undefined
) {
    if (t.mote <= 0) {
        t.mote = reduced ? 0.8 : 0.3;
        const x = view ? view.x + (particles.random() - 0.5) * view.w : player.x + (particles.random() - 0.4) * 28;
        const y = view
            ? view.y + (particles.random() - 0.5) * view.h * 0.8
            : player.y + 1 + (particles.random() - 0.5) * 10;
        particles.ambient(x, y, theme.ambient, reduced ? REDUCED_AMBIENT : null);
    }
}

export function fxContinuous(
    player: FxPlayer,
    state: { level?: { theme?: string } | null } | null | undefined,
    particles: ParticleSink,
    dt: number,
    options: { reduced?: boolean; view?: FxView | null } | null = null
) {
    const reduced = !!(options && options.reduced);
    const view = options ? options.view : null;
    const t = timersOf(particles);
    const theme = themeFxOf(state?.level?.theme ?? '');
    t.run -= dt;
    t.wall -= dt;
    t.wallPuff -= dt;
    t.glide -= dt;
    t.glideStar -= dt;
    t.charge -= dt;
    t.pound -= dt;
    t.speed -= dt;
    t.mote -= dt;
    t.slide -= dt;
    t.swim -= dt;
    runDust(player, particles, t, theme, reduced);
    slideFx(player, particles, t, theme, reduced);
    swimFx(player, particles, t, reduced);
    wallRunFx(player, particles, t, theme, reduced);
    glideFx(player, particles, t, theme, reduced);
    chargeFx(player, particles, t, reduced);
    poundFx(player, particles, t, reduced);
    speedLines(player, particles, t, reduced);
    ambientMotes(player, particles, t, theme, reduced, view);
}
