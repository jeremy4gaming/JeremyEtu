import { BOSS_SCRIPTS } from '../../Scripts/echo/game/BossScript.ts';
import { SAUTEUR } from '../../Scripts/echo/game/FoeExtras.ts';
import { cycleOn } from '../../Scripts/echo/game/simulation/Core.ts';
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

// Time left in the boss's stun, read from its script like a player reads the wobble slowing down.
function stunLeft(boss: Boss) {
    const script = BOSS_SCRIPTS[boss.script ?? boss.kind];
    const loop = script?.phases[Math.max(0, boss.scriptPhase)]?.loop ?? [];
    const step = loop[boss.step % Math.max(1, loop.length)];
    return step?.do === 'stun' ? step.t - boss.t : 9;
}

function bossIntent(state: SimState, boss: Boss): Intent {
    const player = state.player;
    const gap = boss.x - player.x;
    const wave = state.shots.some(
        (item) => item.solid && (item.x - player.x) * item.vx < 0 && Math.abs(item.x - player.x) < 3.2
    );
    if (wave && player.grounded) return { x: 0, jumpPressed: true, jumpHeld: true };
    // A wave still rolling towards the player: let it come and jump it standing, rather than run into it.
    const incoming = state.shots.some(
        (item) => item.solid && (item.x - player.x) * item.vx < 0 && Math.abs(item.x - player.x) < 9
    );
    // Airborne over a wave, keep the jump held: letting go cuts the jump short and lands on the wave.
    const jumpHeld = !player.grounded;
    // A seed volley is punched back at the boss (it bounces off the fist and hurts its sender).
    // Measured in 2D: a boss perched in the air fires down at an angle.
    const seed = state.shots.some(
        (item) =>
            !item.solid &&
            !item.friendly &&
            (item.x - player.x) * item.vx < 0 &&
            Math.hypot(item.x - player.x, item.y - (player.y + 1)) < 2.3
    );
    if (seed) return { x: (Math.sign(gap) || 1) * 0.01, attackPressed: player.attack < 0, jumpHeld };
    // The stun is ending: step back before the boss walks into the player.
    if (boss.phase === 'stun' && stunLeft(boss) < 0.45 && Math.abs(gap) < 5)
        return { x: -Math.sign(gap) || -1, run: true };
    if (boss.phase === 'stun' && incoming && Math.abs(gap) > 5) return { x: 0, jumpHeld };
    if (boss.phase === 'stun')
        return gap > 1.9 ? { x: 1, run: true, jumpHeld } : { x: 0.01, attackPressed: player.attack < 0, jumpHeld };
    return { x: gap < 7 ? -1 : 0, run: gap < 7, jumpHeld };
}

// --- Les verbes ajoutés : liane, rétablissement, glissade, muret ---------------------------------------------

// Sur une liane : pomper dans le sens du balancier, lâcher en bout de course vers l'avant.
function swingIntent(state: SimState): Intent | null {
    const swing = state.player.swing;
    if (!swing) return null;
    if (swing.angle > 0.6 && swing.speed > 0.5) return { x: 1, jumpPressed: true, jumpHeld: true };
    return { x: Math.sign(swing.speed) || 1, jumpHeld: true };
}

// Dans l'eau : une brasse dès que l'on redescend, vers l'avant ; près de la surface, la brasse devient un bond dehors.
function swimIntent(state: SimState): Intent | null {
    const player = state.player;
    if (!player.swimming) return null;
    return { x: 1, jumpPressed: player.vy < 0.5, jumpHeld: true };
}

// Un Pinceur devant, au même niveau : son dos rebondit, on le renverse en glissant.
function pincerAhead(state: SimState) {
    const player = state.player;
    return state.foes.some(
        (item) =>
            item.alive && item.kind === 'pinceur' && inFront(player, item.x, 3.4) && Math.abs(item.y - player.y) < 0.8
    );
}

// Ce qui frappe au tempo (jet, Sauteur) se passe dans l'accalmie : on regarde la mesure, puis on y va.
const SOON = [0, 0.25, 0.5, 0.75];
function sauteurUp(foe: SimState['foes'][number], later: number) {
    const t = (foe.clock + later + ((foe.originX * 0.37) % 1)) % SAUTEUR.period;
    return t < SAUTEUR.air;
}
function timedDangerAhead(state: SimState) {
    const player = state.player;
    const jet = state.level.hazards.some(
        (item) =>
            item.jet &&
            inFront(player, item.x, 3.9) &&
            Math.abs(item.y - player.y) < 1.5 &&
            SOON.some((later) => cycleOn(required(item.jet, 'jet'), state.time + later))
    );
    const leaper = state.foes.some(
        (item) =>
            item.alive &&
            item.kind === 'sauteur' &&
            item.x - player.x > -0.8 &&
            item.x - player.x < 4.6 &&
            SOON.some((later) => sauteurUp(item, later))
    );
    return jet || leaper || flashTooLate(state);
}

// Une rangée de planches d'éclair : on part depuis le sol ferme au début d'un éclair, jamais à sa fin.
function flashTooLate(state: SimState) {
    const player = state.player;
    if (surfaceUnder(state)?.blink) return false;
    return state.level.platforms.some((item) => {
        if (!item.blink || !inFront(player, item.x, 4.5) || Math.abs(platformTop(item) - player.y) > 1) return false;
        const period = item.blink.on + item.blink.off;
        const into = (state.time + (item.blink.phase ?? 0)) % period;
        return into > item.blink.on - 2;
    });
}

function waitForBeat(state: SimState): Intent | null {
    return state.player.grounded && timedDangerAhead(state) ? { x: 0, jumpHeld: true } : null;
}

// Une racine basse devant (ou au-dessus) : il faut glisser dessous.
function lowRoofAhead(state: SimState) {
    const player = state.player;
    return state.level.platforms.some(
        (item) =>
            !item.oneWay &&
            !item.broken &&
            item.kind !== 'ground' &&
            item.x + item.w > player.x - 0.6 &&
            item.x - player.x < 3.2 &&
            item.y > player.y + 0.85 &&
            item.y < player.y + PLAYER.height
    );
}

function slideNow(state: SimState) {
    return state.player.grounded && (lowRoofAhead(state) || pincerAhead(state));
}

// Un muret devant, trop haut pour une marche et sans marque : on saute, quitte à se rattraper au bord.
function stepAhead(state: SimState) {
    const player = state.player;
    return state.level.platforms.some(
        (item) =>
            item.kind === 'ground' &&
            !item.runnable &&
            inFront(player, item.x, 1.3) &&
            surfaceAt(item, item.x, state.time) > player.y + 0.5
    );
}

// Un creux devant (sol plus bas) avec un sol à hauteur un peu plus loin : on le saute au lieu d'y descendre.
function dipAhead(state: SimState, surface: Platform | undefined) {
    if (!surface) return false;
    const player = state.player;
    const end = surface.x + surface.w;
    if (end - player.x > 1.6) return false;
    const next = state.level.platforms.find(
        (item) => item.kind === 'ground' && Math.abs(item.x - end) < 0.2 && surfaceAt(item, item.x) < player.y - 1.2
    );
    if (!next) return false;
    return state.level.platforms.some(
        (item) =>
            item.kind === 'ground' &&
            item.x >= next.x + next.w - 0.2 &&
            item.x - end < 6 &&
            surfaceAt(item, item.x) > player.y - 0.6
    );
}

// A low wall to hop or a dip to jump over, seen from the ground.
function hopAhead(state: SimState) {
    return state.player.grounded && (stepAhead(state) || dipAhead(state, surfaceUnder(state)));
}

// Simple honest player: runs right, jumps before edges and thorns, strikes Ronceurs ahead,
// runs up marked walls, jumps over armour, punches seeds away and fights the Gardien.
// It also swings on vines, pulls itself up from a ledge, slides under low roots and hops low walls.
// Hanging from a ledge, swinging on a vine or fighting a boss: each takes over the controls.
function takenOver(state: SimState): Intent | null {
    if (state.player.hang) return { x: 1, jumpPressed: true, jumpHeld: true };
    const swinging = swingIntent(state) ?? swimIntent(state);
    if (swinging) return swinging;
    const boss = state.boss && state.boss.phase !== 'idle' ? state.boss : null;
    return boss ? bossIntent(state, boss) : null;
}

function play(state: SimState, landing: boolean): Intent {
    const special = takenOver(state) ?? waitForBeat(state);
    if (special) return special;
    const player = state.player;
    const cliff = cliffAhead(state);
    const pace = paceFor(state, cliff);
    if (lampAhead(state)) return { x: 0.5, jumpHeld: true, attackPressed: player.attack < 0 };
    if (guardAhead(state) && player.charge < 0.45)
        return { x: 0, attackPressed: player.attack < 0 && !player.charging, attackHeld: true, jumpHeld: true };
    const attack = foeInReach(state) || seedAhead(state);
    const jumpHeld = !landing || veilOpen(state);
    if (slideNow(state)) return { x: 1, run: true, downHeld: true, attackPressed: attack };
    if (dashWarning(state) && player.grounded)
        return { x: pace, run: cliff || !!state.chase, jumpPressed: true, jumpHeld, attackPressed: attack };
    const hop = !cliff && hopAhead(state);
    return { x: pace, run: cliff, jumpPressed: hop || jumpAhead(state, cliff), jumpHeld, attackPressed: attack };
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
