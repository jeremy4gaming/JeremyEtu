// A run of the player: its start, its steps, and what each of them changes on screen.
import { Color } from 'three/webgpu';
import { advance, createClock, timeOf } from '../clock.ts';
import { STEPS_PER_BEAT, moveButton, stepRun } from '../gameplay.ts';
import type { ObjectType } from '../gameplay.ts';
import { colorOf } from '../meshes/devices.ts';
import type { StageObject } from '../meshes/stage.ts';
import { between, nextRotation, poseOf } from '../motion.ts';
import { progressPercent } from '../progress.ts';
import type { SfxKind } from '../sound/sfx.ts';
import { createRun } from '../state.ts';
import type { OpenLevel } from '../state.ts';
import { crashSong, followSong, playSound, stopSong } from './audio.ts';
import { courseId, state } from './context.ts';
import { getCollectedBigCoinSet, saveEconomy } from './economy-store.ts';
import { resetHud, showCoins, showCrash } from './hud.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { placeRecordFlag, saveRecord } from './records.ts';
import { resetRobots } from './robots.ts';
import { submitScore } from './scores.ts';
import { pushState } from './sync.ts';

/** Seconds between the press on Play and the first beat: the cube comes from behind the line, and the song gets ready. */
const RUN_UP = 0.25;

/** Puts the runner back at the start, for a run or for the menu. */
export function resetRun(starts: boolean) {
    const { race, level, view, presence } = state;
    if (starts) race.attempts += 1;
    race.phase = starts ? 'running' : 'lobby';
    race.progress = 0;
    Object.assign(race, createRun());
    if (level.open) race.clock = createClock(level.open.song.tempo, race.clock.shownAt, starts ? RUN_UP : 0);
    presence.lastBroadcastAt = 0;

    const collected = getCollectedBigCoinSet(courseId());
    for (const { data, mesh } of level.open?.stage.objects ?? []) {
        if (mesh) mesh.visible = data.type !== 'BigCoin' || !collected.has(String(data.value));
    }
    resetRobots();
    resetHud();
    placeRecordFlag();
    view.look = null;
    view.picture?.trail.clear();
    view.picture?.effects.clear();
    stopSong();
    broadcastLocalPresence(true);
}

/** One image of the run: the steps that it owes, then its song. */
export function playImage(open: OpenLevel, delta: number) {
    advance(state.race.clock, delta, (step) => playStep(open, step));
    // On the image of a crash, the song is already dying away.
    if (state.race.phase === 'running') followSong(timeOf(state.race.clock));
    broadcastLocalPresence();
}

/** Where the player is on this image. */
export function playerPose() {
    const { phase, before, now, clock } = state.race;
    return phase === 'running' || phase === 'paused' ? between(before, now, clock.owed / clock.stepLength) : now;
}

/** False when the run is over. */
function playStep({ course }: OpenLevel, step: number) {
    const { race } = state;
    const { physics, button } = race;
    // As playRun does it (gameplay.ts), and the server after it.
    for (; button[race.moved] === step; race.moved += 1) moveButton(physics);
    const alive = stepRun(physics, course.around(physics.x), touched);
    if (physics.grounded || physics.mode !== 'Cube') race.thrown = false;
    race.before = race.now;
    race.now = poseOf(physics, nextRotation(race.now.rotation, physics, 1 / STEPS_PER_BEAT));
    race.progress = progressPercent(physics.x, course.length);
    if (!alive) crash();
    else if (physics.x >= course.length) finish();
    return race.phase === 'running';
}

const SOUNDS: Partial<Record<ObjectType, SfxKind>> = {
    Pad: 'pad',
    GravityPad: 'pad',
    Ring: 'ring',
    GravityRing: 'ring',
    Coin: 'coin',
    BigCoin: 'bigCoin',
};

const THROWS: readonly ObjectType[] = ['Pad', 'Ring', 'GravityPad', 'GravityRing'];

/** The rules have already moved the runner: this only shows it. */
function touched({ data, mesh }: StageObject) {
    const { race, settings, view } = state;
    const taken = data.type === 'Coin' || data.type === 'BigCoin';
    if (taken && mesh) mesh.visible = false;
    if (data.type === 'BigCoin') collectBigCoin(String(data.value));
    if (THROWS.includes(data.type)) race.thrown = true;
    playSound(SOUNDS[data.type] ?? 'portal');

    const { effects } = view.picture ?? {};
    if (!effects || settings.reducedEffects) return;
    const place = { x: data.x + data.width / 2, y: data.y + data.height / 2 };
    const color = colorOf(data);
    if (data.type === 'Coin') {
        effects.burst(place, color, 4, 5);
    } else {
        effects.burst(place, color, 14, 8);
        effects.wave(place, color, taken ? 4 : data.height + 2);
    }
}

function collectBigCoin(index: string) {
    const { economy } = state;
    const id = courseId();
    const collected = getCollectedBigCoinSet(id);
    if (!id || collected.has(index)) return;
    collected.add(index);
    economy.bigCoinsByLevel[id] = [...collected].toSorted();
    saveEconomy();
    showCoins();
}

function finish() {
    const { race, settings, view } = state;
    race.progress = 100;
    race.phase = 'finished';
    race.endedAt = performance.now();
    saveRecord();
    playSound('win');
    if (!settings.reducedEffects) view.picture?.effects.celebrate({ x: race.now.x, y: race.now.y + 2 });
    broadcastLocalPresence(true);
    pushState();
    void submitScore();
}

function crash() {
    const { race, settings, view, presence } = state;
    // Without a single press, nobody plays any more: the game does not start again on its own.
    race.phase = race.button.length > 0 ? 'crashed' : 'stopped';
    race.endedAt = performance.now();
    saveRecord();
    showCrash();
    playSound('crash');
    crashSong();
    if (!settings.reducedEffects) view.picture?.effects.crash(race.now, new Color(presence.color));
    broadcastLocalPresence(true);
    if (race.phase === 'stopped') pushState();
}
