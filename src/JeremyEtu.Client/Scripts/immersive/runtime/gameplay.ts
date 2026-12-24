import { advance } from '../clock.ts';
import { STEP, jump, stepRun } from '../gameplay.ts';
import { API_BASE } from '../config.ts';
import { jumped, wantsJump } from '../input.ts';
import { nextPlayerRotation } from '../motion.ts';
import { isRaceRunning } from '../race-phase.ts';
import { completeRace, crashRace } from '../race-transitions.ts';
import { progressPercent } from '../progress.ts';
import type { LevelObject } from '../state.ts';
import { getBigCoinIndex, isBigCoin, parsePayload, reportIgnoredError } from '../util.ts';
import type { ColorRepresentation, Vector3 } from 'three/webgpu';
import { playSound, stopMusic } from './audio.ts';
import { courseLength, state } from './context.ts';
import { getCollectedBigCoinSet, saveEconomy } from './economy-store.ts';
import { loadLeaderboard } from './level.ts';
import { getPlayerName } from './players.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { saveRecord } from './records.ts';
import { rememberPose, syncPlayerTransform } from './run.ts';
import { pushState } from './sync.ts';

/** One image of the run: the steps it owes, then the cube between the last two. */
export function updateGameplay(delta: number) {
    const { race } = state;
    advance(race.clock, delta, playStep);
    syncPlayerTransform(isRaceRunning(race) ? race.clock.owed / STEP : 1);
    broadcastLocalPresence();
    maybeSyncHud();
}

/** False when the run is over. */
function playStep(step: number) {
    const { race, level } = state;
    rememberPose();
    if (wantsJump(race.input, step) && jump(race.physics)) {
        jumped(race.input);
        race.jumps.push(step);
        playSound('jump');
        spawnPulse(playerPosition(), '#22d3ee');
    }
    const alive = stepRun(race.physics, level.objects, touched);
    race.rotationZ = alive ? nextPlayerRotation(race.rotationZ, race.physics.grounded, STEP) : 0;
    race.progress = progressPercent(race.physics.x, courseLength());
    if (!alive) crash();
    else if (race.physics.x >= courseLength()) finish();
    return isRaceRunning(race);
}

const playerPosition = () => state.view.player?.group.position.clone();

const TOUCH = {
    Pad: { sound: 'pad', color: '#22c55e' },
    Ring: { sound: 'ring', color: '#fde047' },
    Portal: { sound: 'portal', color: '#38bdf8' },
    Coin: { sound: 'coin', color: '#facc15' },
} as const;

/** The rules have already moved the cube: this only shows it. */
function touched({ data, mesh }: LevelObject) {
    const { sound, color } = TOUCH[data.type as keyof typeof TOUCH];
    if (data.type === 'Coin') mesh.visible = false;
    if (isBigCoin(data)) collectBigCoin(getBigCoinIndex(data));
    playSound(isBigCoin(data) ? 'bigCoin' : sound);
    spawnPulse(mesh.position, data.color || PORTAL_COLOR[parsePayload(data.payload)['portalType'] as string] || color);
}

const PORTAL_COLOR: Record<string, string> = { Speed: '#a78bfa', Size: '#f472b6' };

function collectBigCoin(index: string) {
    const { level, economy } = state;
    const collected = getCollectedBigCoinSet(level.id);
    if (!level.id || collected.has(index)) {
        return;
    }

    collected.add(index);
    economy.bigCoinsByLevel[level.id] = [...collected].sort();
    saveEconomy();
    pushState();
}

function maybeSyncHud() {
    const { race } = state;
    const now = performance.now();
    if (race.progress !== race.sync.lastProgress || now - race.sync.lastSyncAt > 600) {
        race.sync.lastProgress = race.progress;
        race.sync.lastSyncAt = now;
        pushState();
    }
}

function finish() {
    state.race.progress = 100;
    completeRace(state.race);
    saveRecord();
    playSound('win');
    stopMusic();
    state.view.particles?.celebration(courseLength());
    broadcastLocalPresence(true);
    pushState();
    void submitScore().catch((error) => reportIgnoredError('score.submit', error));
}

function crash() {
    crashRace(state.race);
    saveRecord();
    state.race.crashedAt = performance.now();
    playSound('death');
    stopMusic();
    const position = playerPosition();
    if (position) state.view.particles?.burst(position, '#fb7185');
    broadcastLocalPresence(true);
    // The crash is seen before the message covers it.
    state.runtime.timeout(pushState, 520);
}

/** The jumps, not the result: the server plays the run again and works it out by itself. */
async function submitScore() {
    const { level, race } = state;
    const response = await fetch(`${API_BASE}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            playerName: getPlayerName(),
            levelId: level.id,
            attempts: race.attempts,
            jumps: race.jumps,
        }),
    });
    if (response.ok) await loadLeaderboard();
}

function spawnPulse(position: Vector3 | undefined, color: ColorRepresentation) {
    if (position) state.view.particles?.pulse(position, color);
}
