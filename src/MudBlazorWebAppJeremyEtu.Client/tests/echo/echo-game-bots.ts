import { platformTop, surfaceAt } from '../../Scripts/echo/game/Levels.ts';
import { PLAYER } from '../../Scripts/echo/game/Simulation.ts';
import type { Intent, Platform, SimState } from '../../Scripts/echo/game/Simulation.ts';
import { STRIKE_REACH, THORN_OFFSET } from '../../Scripts/echo/game/Score.ts';
import { must } from './echo-game-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

type Player = SimState['player'];
type Boss = NonNullable<SimState['boss']>;

function inFront(player: Player, x: number, reach: number) {
    return x - player.x > 0 && x - player.x < reach;
}

function surfaceUnder(state: SimState) {
    const player = state.player;
    return state.level.platforms.find(
        (item) =>
            !item.broken &&
            player.x >= item.x &&
            player.x < item.x + item.w &&
            Math.abs(surfaceAt(item, player.x, state.time) - player.y) < 0.16
    );
}

function platformsAfter(state: SimState, surface: Platform) {
    return state.level.platforms
        .filter((item) => !item.broken && !item.oneWay && item.x > surface.x + surface.w - 0.5)
        .sort((a, b) => a.x - b.x);
}

// Rolling hillocks meet end to end: only a real void after the surface is an edge.
// And like a human, no jump is needed to drop down a short gap: the leaf-veil
// glide carries a walk off the edge. Jump only to rise or to cross a wide void.
function atEdge(state: SimState, surface: Platform | undefined): boolean {
    const player = state.player;
    const following = surface ? platformsAfter(state, surface) : [];
    const [after] = following;
    const gapAfter = surface && after ? after.x - (surface.x + surface.w) : Infinity;
    const nextTop = after ? surfaceAt(after, after.x, state.time) : -Infinity;
    const nearEnd = !!surface && surface.x + surface.w - player.x < 2.1 && gapAfter > 0.3;
    return nearEnd && (gapAfter > 4 || nextTop > player.y - 0.5);
}

function thornAhead(state: SimState) {
    return state.level.hazards.some((item) => inFront(state.player, item.x, 2.7));
}

function foesAhead(state: SimState) {
    return state.foes.filter((item) => item.alive && inFront(state.player, item.x, 2.6));
}

function foeInReach(state: SimState) {
    return state.foes.some((item) => item.alive && item.kind !== 'gardien' && inFront(state.player, item.x, 1.6));
}

function seedAhead(state: SimState) {
    return state.shots.some((item) => !item.solid && inFront(state.player, item.x, 1.7));
}

// A marked wall ahead is run up, never jumped at.
function cliffAhead(state: SimState) {
    return state.level.platforms.some(
        (item) =>
            item.runnable && inFront(state.player, item.x, 2.6) && platformTop(item, state.time) > state.player.y + 0.5
    );
}

// A Carapace in range is worth a charged heavy punch: hold until the charge is ready, then release.
// (Gardien excluded: charging at a moving boss only earns a guard spark.)
function guardAhead(state: SimState) {
    return state.foes.some(
        (item) =>
            item.alive &&
            item.kind === 'carapace' &&
            inFront(state.player, item.x, 2.9) &&
            Math.abs(item.y - state.player.y) < 2
    );
}

// A pawing charger telegraphs its dash: jump over it like any other low attack.
function dashWarning(state: SimState) {
    return state.foes.some(
        (item) => item.alive && item.charger && item.telegraph > 0 && inFront(state.player, item.x, 9)
    );
}

function lampAhead(state: SimState) {
    return (state.level.switches ?? []).some((item) => !item.on && inFront(state.player, item.x, 1.4));
}

// Right after releasing a charge the heavy punch is still playing: it killed the armour,
// so an armour-jump on the same step (or while it plays) would only launch into trouble.
// The release step itself predicts the heavy: charging, charged, and about to let go.
// Edges and thorns still jump. Pressing slightly early is kept by the jump buffer,
// like a human anticipating over rolling hills (no grounded requirement).
function armourJumpAllowed(player: Player) {
    const releasing = player.charging && player.charge >= 0.38 && player.attack < 0;
    const recovering = player.attackKind === 'heavy' && player.attack >= 0;
    return !recovering && !releasing;
}

// The reference route keeps a walking pace (6.8 m/s); only a cliff or a chase asks for the full run, which momentum now builds by itself.
function paceFor(state: SimState, cliff: boolean) {
    const player = state.player;
    return cliff || state.chase || player.wallRun || player.wall ? 1 : PLAYER.walk / PLAYER.run;
}

function jumpAhead(state: SimState, cliff: boolean) {
    const armour = foesAhead(state).some((item) => item.kind === 'carapace');
    const jump = atEdge(state, surfaceUnder(state)) || thornAhead(state) || (armour && armourJumpAllowed(state.player));
    return jump && !cliff;
}

// Like a human, the leaf-veil is opened to cross a void and closed again to land: holding it over
// solid ground would float past the very platform the jump was aimed at.
function veilOpen(state: SimState) {
    const player = state.player;
    if (player.grounded || player.vy > 0) return true;
    return !state.level.platforms.some(
        (item) =>
            !item.broken &&
            player.x >= item.x &&
            player.x <= item.x + item.w - 0.8 &&
            surfaceAt(item, player.x, state.time) <= player.y + 0.05 &&
            surfaceAt(item, player.x, state.time) > player.y - 7
    );
}

function bossIntent(state: SimState, boss: Boss): Intent {
    const player = state.player;
    const gap = boss.x - player.x;
    const wave = state.shots.some(
        (item) => item.solid && (item.x - player.x) * item.vx < 0 && Math.abs(item.x - player.x) < 3.2
    );
    if (wave && player.grounded) return { x: 0, jumpPressed: true, jumpHeld: true };
    if (boss.phase === 'stun') return gap > 1.9 ? { x: 1 } : { x: 0.01, attackPressed: player.attack < 0 };
    return { x: gap < 7 ? -1 : 0, run: gap < 7 };
}

// Simple honest player: runs right, jumps before edges and thorns, strikes Ronceurs ahead,
// runs up marked walls, jumps over armour, punches seeds away and fights the Gardien.
function play(state: SimState, landing: boolean): Intent {
    const player = state.player;
    const boss = state.boss && state.boss.phase !== 'idle' ? state.boss : null;
    if (boss) return bossIntent(state, boss);
    const cliff = cliffAhead(state);
    const pace = paceFor(state, cliff);
    if (lampAhead(state)) return { x: 0.5, jumpHeld: true, attackPressed: player.attack < 0 };
    if (guardAhead(state) && player.charge < 0.45)
        return { x: 0, attackPressed: player.attack < 0 && !player.charging, attackHeld: true, jumpHeld: true };
    const attack = foeInReach(state) || seedAhead(state);
    const jumpHeld = !landing || veilOpen(state);
    if (dashWarning(state) && player.grounded)
        return { x: pace, run: cliff || !!state.chase, jumpPressed: true, jumpHeld, attackPressed: attack };
    return { x: pace, run: cliff, jumpPressed: jumpAhead(state, cliff), jumpHeld, attackPressed: attack };
}

export const bot = (state: SimState): Intent => play(state, false);
// Same player, but closes the leaf-veil over solid ground to land where the jump was aimed:
// needed where platforms are short and a floating jump would sail past them (the bramble chase).
export const landingBot = (state: SimState): Intent => play(state, true);

// A player who acts on the beat lines: jumps on the line before a gap or thorns (holding the
// leaf-veil only over wide gaps), strikes on the line before a foe. A positive shift acts later.
export function rhythmBot(state: SimState, shift = 0): Intent {
    const player = state.player;
    const v = must(state.level.autoRun).speed;
    const lead = -shift * v;
    const platforms = state.level.platforms;
    const gaps = platforms.slice(1).map((item, index) => {
        const previous = required(platforms[index], 'platforms[index]');
        return { from: previous.x + previous.w, to: item.x };
    });
    const next = gaps.find((gap) => gap.to > player.x);
    const jumpEdge =
        !!next && player.grounded && next.from - player.x < v * 0.12 + lead && next.from - player.x > -v * 0.1;
    const thorn =
        player.grounded &&
        state.level.hazards.some(
            (item) => item.x - THORN_OFFSET - player.x < lead && item.x - THORN_OFFSET - player.x > lead - 0.08
        );
    const foe = state.foes.find(
        (item) => item.alive && item.x - STRIKE_REACH - player.x < lead && item.x - player.x > 0.3
    );
    const gliding = gaps.some((gap) => gap.to - gap.from > 4 && player.x > gap.from - 1.2 && player.x < gap.to + 0.4);
    return { jumpPressed: jumpEdge || thorn, jumpHeld: gliding, attackPressed: !!foe };
}
