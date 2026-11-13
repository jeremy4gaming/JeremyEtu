import { overlap, box, clamp, approach, cycleOn, emit, endWallRun, findFooting, isSolid, timing } from './Core.ts';
import { platformTop } from '../Levels.ts';
import { jump } from './Movement.ts';
import { MOVES, PLAYER } from './Tuning.ts';
import type { Intent, PlayerState, SimState, Updraft } from './Types.ts';

export function holdForHitstop(state: SimState, intent: Intent, dt: number) {
    // Impact freeze: the world holds still, but a press made during it is not lost.
    const player = state.player;
    state.hitstop = Math.max(0, state.hitstop - dt);
    if (intent.jumpPressed) player.jumpBuffer = PLAYER.buffer;
    if (intent.attackPressed) player.attackBuffer = MOVES.attackBuffer;
}

export function advanceClocks(state: SimState, intent: Intent, dt: number) {
    const player = state.player;
    state.previous.x = player.x;
    state.previous.y = player.y;
    state.time += dt;
    state.tick++;
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.hurt = Math.max(0, player.hurt - dt);
    player.landing = Math.max(0, player.landing - dt);
    player.coyote = player.grounded ? PLAYER.coyote : Math.max(0, player.coyote - dt);
    player.jumpBuffer = intent.jumpPressed ? PLAYER.buffer : Math.max(0, player.jumpBuffer - dt);
    player.attackBuffer = intent.attackPressed ? MOVES.attackBuffer : Math.max(0, player.attackBuffer - dt);
}

export function updateAttacks(state: SimState, dt: number) {
    const player = state.player;
    if (player.attack >= 0) {
        player.attack += dt;
        if (player.attack >= MOVES[player.attackKind].total) player.attack = -1;
    }
    // A punch can be followed up as soon as its hit has landed, so strikes chain into a combo.
    const followUp = player.attack >= 0 && player.attackKind === 'light' && player.attack >= MOVES.light.to + 0.03;
    if (player.attackBuffer > 0 && (player.attack < 0 || followUp) && player.hurt <= 0) {
        player.attack = 0;
        player.attackKind = 'light';
        player.attackId++;
        player.attackBuffer = 0;
        player.charging = true;
        player.charge = 0;
        emit(state, 'attack');
        timing(state, 'attack');
    }
}

function releaseCharge(state: SimState) {
    const player = state.player;
    if (player.attack < 0 && player.charge >= MOVES.chargeMin && player.hurt <= 0) {
        player.attack = 0;
        player.attackKind = 'heavy';
        player.attackId++;
        emit(state, 'heavy', { charge: player.charge });
    }
    player.charging = false;
    player.charge = 0;
}

function chargeUp(state: SimState, dt: number) {
    const player = state.player;
    const before = player.charge;
    player.charge = Math.min(MOVES.chargeFull, player.charge + dt);
    if (before < MOVES.chargeMin && player.charge >= MOVES.chargeMin) emit(state, 'charged');
}

// Holding strike after the quick punch charges a heavy punch released on key-up.
// It stays planted: charging adds reach and force, never forward travel.
export function updateCharge(state: SimState, intent: Intent, dt: number) {
    const player = state.player;
    if (!player.charging) return;
    if (!intent.attackHeld || player.hurt > 0) releaseCharge(state);
    else if (player.attack < 0) chargeUp(state, dt);
}

// A musical level scrolls at the tempo: the player always runs right at a fixed speed.
export function steer(state: SimState, intent: Intent) {
    const auto = state.level.autoRun;
    const axis = auto ? 1 : clamp(Number(intent.x) || 0, -1, 1);
    if (axis) state.player.facing = Math.sign(axis);
    return axis;
}

// Momentum: holding a direction builds speed from a walk up to a full run (Shift is only a shortcut
// to the run), so a chase never requires a modifier. Releasing or reversing bleeds it off.
function updateMomentum(player: PlayerState, intent: Intent, axis: number, dt: number) {
    if (!axis || (player.vx && Math.sign(player.vx) !== Math.sign(axis)))
        player.momentum = Math.max(0, player.momentum - dt * (player.grounded ? 4 : 1));
    else if (player.grounded || player.momentum > 0)
        player.momentum = Math.min(1, player.momentum + dt / PLAYER.rampTime);
    if (intent.run && axis) player.momentum = 1;
}

function cruiseSpeed(build: number) {
    return PLAYER.walk + (PLAYER.run - PLAYER.walk) * build * build * (3 - 2 * build);
}

// Le vent de la zone où se trouve le joueur : un décalage de vitesse cible, faible au sol.
function windOffset(state: SimState) {
    const player = state.player;
    const body = box(player);
    let push = 0;
    for (const zone of state.level.updrafts ?? []) {
        if (!zone.push || !overlap(body, zone) || (zone.gust && !cycleOn(zone.gust, state.time))) continue;
        push += zone.push;
    }
    return player.grounded ? push / 3 : push;
}

export function updateGroundSpeed(state: SimState, intent: Intent, dt: number, axis: number) {
    const player = state.player;
    const auto = state.level.autoRun;
    if (auto) {
        player.vx = auto.speed;
        return;
    }
    if (player.hurt > 0 || player.sliding > 0) return;
    const footing = player.grounded ? findFooting(state) : null;
    updateMomentum(player, intent, axis, dt);
    // A half-tilted stick (or a held walk) caps the speed: only a full push earns the run.
    // Une pente freine la montée et pousse la descente.
    const grade = footing && axis ? ((footing.rise ?? 0) / footing.w) * Math.sign(axis) : 0;
    const slopeFactor = clamp(1 - PLAYER.slopeDrag * grade, 0.85, 1.25);
    const target =
        Math.sign(axis) * Math.min(cruiseSpeed(player.momentum), Math.abs(axis) * PLAYER.run) * slopeFactor +
        windOffset(state);
    player.vx = approach(
        player.vx,
        target,
        dt * (player.grounded ? (axis ? 66 : 80) : PLAYER.airAccel) * (footing?.slick ? 0.25 : 1)
    );
}

function continueWallRun(state: SimState, axis: number) {
    const player = state.player;
    const climbing =
        player.wall === player.wallDir && axis === player.wallDir && player.wallRunTime < MOVES.wallRun.max;
    if (climbing) return;
    const topped = player.wall === 0 && axis === player.wallDir && player.wallRunTime < MOVES.wallRun.max;
    endWallRun(player);
    if (topped) {
        player.vy = MOVES.wallRun.vault;
        player.vx = player.facing * PLAYER.walk;
        emit(state, 'wall-vault');
    }
}

function startWallRun(state: SimState) {
    const player = state.player;
    player.wallRun = true;
    player.wallDir = player.wall;
    player.grounded = false;
    player.jumpArmed = false;
    player.gliding = false;
    player.coyote = 0;
    emit(state, 'wall-run');
}

// Running (or jumping) into a marked wall climbs it; reaching the top vaults over.
// The climb budget refills only on the ground, so a wall cannot be climbed forever.
export function updateWallRun(state: SimState, intent: Intent, axis: number) {
    const player = state.player;
    const pushing = player.wall !== 0 && axis === player.wall;
    if (player.wallRun) continueWallRun(state, axis);
    else if (
        pushing &&
        player.wallRunnable &&
        player.hurt <= 0 &&
        (intent.run || !player.grounded) &&
        player.wallRunTime < MOVES.wallRun.max
    )
        startWallRun(state);
}

function startPound(state: SimState) {
    const player = state.player;
    player.pounding = true;
    player.gliding = false;
    endWallRun(player);
    player.vy = -17;
    emit(state, 'pound');
    timing(state, 'pound');
}

export function updateJumpInput(state: SimState, intent: Intent) {
    const player = state.player;
    if (player.jumpBuffer > 0 && (player.grounded || player.coyote > 0 || player.wall))
        jump(state, player.wall && !player.grounded ? player.wall : 0);
    if (intent.downPressed && !player.grounded) startPound(state);
    if (!intent.jumpHeld && player.jumpHeld && player.vy > 0 && !player.jumpCut && !player.wallRun) {
        player.vy *= 0.53;
        player.jumpCut = true;
    }
    player.jumpHeld = !!intent.jumpHeld;
}

// A held jump hangs a moment at its apex: easier to aim a landing.
function updateAirborne(player: PlayerState, intent: Intent, axis: number, dt: number, draft: Updraft | undefined) {
    const hang =
        !player.gliding && intent.jumpHeld && !player.pounding && Math.abs(player.vy) < PLAYER.apexBand
            ? PLAYER.apexHang
            : 1;
    const spin = player.attack >= 0 && player.attackKind === 'light' && player.vy < 0 ? MOVES.air.gravity : 1;
    player.vy -= (player.gliding ? 8 : PLAYER.gravity * hang * spin) * dt;
    if (player.gliding)
        player.vy = draft ? Math.min(draft.cap ?? 5.5, player.vy + draft.lift * dt) : Math.max(-3.6, player.vy);
    if (player.wall && axis === player.wall && player.vy < 0 && !player.pounding) player.vy = Math.max(player.vy, -3);
    player.vy = Math.max(-25, player.vy);
}

// Holding jump in an updraft keeps the leaf-veil open and carries the player up with it.
export function updateVerticalMotion(state: SimState, intent: Intent, axis: number, dt: number) {
    const player = state.player;
    const draft = (state.level.updrafts ?? []).find((item) => item.lift > 0 && overlap(box(player), item));
    player.gliding =
        !player.grounded && !player.wallRun && (player.vy < 0 || !!draft) && !!intent.jumpHeld && !player.pounding;
    if (player.wallRun) {
        player.vy = MOVES.wallRun.speed;
        player.vx = player.wallDir * 2;
        player.wallRunTime += dt;
    } else if (!player.grounded) updateAirborne(player, intent, axis, dt, draft);
}

// Y a-t-il la place de se relever ? Un plafond entre les pieds et la hauteur debout l'interdit.
function canStand(state: SimState) {
    const player = state.player;
    const left = player.x - PLAYER.width / 2;
    const right = player.x + PLAYER.width / 2;
    return !state.level.platforms.some(
        (item) =>
            isSolid(item) &&
            !item.oneWay &&
            right > item.x &&
            left < item.x + item.w &&
            item.y > player.y + MOVES.slide.height - 0.01 &&
            item.y < player.y + PLAYER.height - 0.01 &&
            platformTop(item, state.time) > item.y
    );
}

function endSlide(player: PlayerState) {
    player.sliding = 0;
    player.height = PLAYER.height;
}

function slideOn(state: SimState, intent: Intent, dt: number) {
    const player = state.player;
    const footing = player.grounded ? findFooting(state) : null;
    const direction = Math.sign(player.vx) || player.facing;
    const downhill = !!footing && ((footing.rise ?? 0) / footing.w) * direction < -0.05;
    if (!downhill) {
        player.sliding -= dt;
        player.vx = direction * Math.max(0, Math.abs(player.vx) - MOVES.slide.friction * dt);
    }
    const over = player.sliding <= 0 || !intent.downHeld || !player.grounded || player.hurt > 0;
    if (!over) return;
    if (canStand(state) || !player.grounded) endSlide(player);
    else {
        // Sous un plafond bas, on continue de glisser au lieu de se coincer.
        player.sliding = 0.05;
        player.vx = direction * Math.max(MOVES.slide.floor, Math.abs(player.vx));
    }
}

// Glissade : Bas en pleine course. Boîte basse, plus vite au départ, elle passe sous les plafonds bas
// et renverse les ennemis ordinaires (World.touchFoe).
export function updateSlide(state: SimState, intent: Intent, dt: number) {
    const player = state.player;
    if (state.level.autoRun || state.level.kind === 'hub') return;
    if (player.sliding > 0) slideOn(state, intent, dt);
    else if (
        intent.downHeld &&
        player.grounded &&
        !player.wallRun &&
        player.hurt <= 0 &&
        Math.abs(player.vx) >= MOVES.slide.minSpeed
    ) {
        player.sliding = MOVES.slide.time;
        player.height = MOVES.slide.height;
        player.vx *= MOVES.slide.boost;
        player.facing = Math.sign(player.vx) || player.facing;
        emit(state, 'slide', { x: player.x, y: player.y, direction: player.facing });
    }
}
