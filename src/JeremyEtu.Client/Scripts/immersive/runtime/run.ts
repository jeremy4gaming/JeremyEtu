// A run of the player: its start, its steps and what each of them changes on screen.
import { createClock } from '../clock.ts';
import { createPhysics } from '../gameplay.ts';
import { WORLD } from '../config.ts';
import { createJumpInput } from '../input.ts';
import { resetRace } from '../race-transitions.ts';
import { getBigCoinIndex, isBigCoin } from '../util.ts';
import { playSound, startMusicForLevel, stopMusic } from './audio.ts';
import { state } from './context.ts';
import { getCollectedBigCoinSet } from './economy-store.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { placeRecordFlag } from './records.ts';
import { resetRobots } from './robots.ts';
import { lerp } from '../../shared/math.ts';

export function resetRun(resetAttempts = true, startImmediately = false) {
    const { race, level, view } = state;
    if (resetAttempts) {
        race.attempts += 1;
    }

    resetRace(race, startImmediately);
    race.progress = 0;
    race.physics = createPhysics();
    race.rotationZ = 0;
    race.clock = createClock(race.clock.shownAt);
    race.jumps = [];
    race.input = createJumpInput();
    race.sync.lastProgress = -1;
    race.sync.lastSyncAt = 0;
    state.presence.lastBroadcastAt = 0;

    for (const { data, mesh } of level.objects) {
        if (data.type === 'Coin') mesh.visible = !isCollected(data);
    }

    resetRobots();
    placeRecordFlag();
    view.look = null;
    rememberPose();
    syncPlayerTransform();
    if (startImmediately) {
        startMusicForLevel(true);
        playSound('start');
    } else {
        stopMusic();
    }
    broadcastLocalPresence(true);
}

const isCollected = (data: { type?: string; payload?: string | null }) =>
    isBigCoin(data) && getCollectedBigCoinSet(state.level.id).has(getBigCoinIndex(data));

/** Before a step: the screen shows the cube between this pose and the next one. */
export function rememberPose() {
    const { before, physics, rotationZ } = state.race;
    before.x = physics.x;
    before.y = physics.y;
    before.rotation = rotationZ;
}

/** Places the cube, `share` of the way between the last two steps. */
export function syncPlayerTransform(share = 1) {
    const player = state.view.player?.group;
    if (!player) {
        return;
    }

    const { physics, before, rotationZ } = state.race;
    player.position.set(lerp(before.x, physics.x, share), lerp(before.y, physics.y, share), 0);
    player.rotation.set(0, 0, lerp(before.rotation, rotationZ, share));
    const scale = physics.size / WORLD.playerSize;
    player.scale.set(scale, scale * physics.gravityDirection, scale);
}
