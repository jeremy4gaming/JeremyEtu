import { vehicleAt } from '../course.ts';
import { reportIgnoredError } from '../report.ts';
import { getOnlinePlayers } from './players.ts';
import { getCollectedBigCoinSet, getEconomyState } from './economy-store.ts';
import { robotStandings } from './robots.ts';
import { state } from './context.ts';

/** Between two regular messages of a race. A crash is seen this long before the page covers it. */
const SYNC_MS = 520;

/** Tells the page what changed, without waiting for it. */
export function pushState() {
    void sendState().catch((error) => {
        state.bridge.sent = '';
        reportIgnoredError('state.send', error);
    });
}

export async function sendState() {
    const { bridge } = state;
    if (!bridge.dotNet) {
        return;
    }

    bridge.sent = describe();
    await bridge.dotNet.invokeMethodAsync('OnGameStateChanged', bridge.sent);
}

/**
 * Asked at every image: the page ranks the others as they go on, even when the player is in pause or has crashed. The menu
 * covers a finished race.
 */
export function syncRace() {
    const { race, bridge } = state;
    if (race.phase === 'lobby' || race.phase === 'finished') {
        return;
    }

    const { lastProgress, lastSyncAt } = race.sync;
    if (race.progress === lastProgress && performance.now() - lastSyncAt < SYNC_MS) {
        return;
    }

    holdSync();
    // In a pause, without anybody else, nothing changes.
    if (describe() !== bridge.sent) {
        pushState();
    }
}

/** The next regular message waits for its whole turn. */
export function holdSync() {
    state.race.sync = { lastProgress: state.race.progress, lastSyncAt: performance.now() };
}

/** The page explains the button of a new vehicle: two beats before its portal, there is still time to read. */
function vehicleSoon() {
    const { race, level } = state;
    const { x, speed, mode } = race.physics;
    return level.open ? vehicleAt(level.open.course, x + 2 * speed).mode : mode;
}

function describe() {
    const { race, level } = state;
    return JSON.stringify({
        hud: {
            levelId: level.open?.id ?? '',
            levelName: level.open?.name ?? 'Aucun niveau',
            progress: race.progress,
            attempts: race.attempts,
            vehicle: vehicleSoon(),
            isPaused: race.phase === 'paused',
            isGameOver: race.phase === 'crashed',
            isLevelComplete: race.phase === 'finished',
        },
        levels: level.catalog.map((entry) => ({
            id: entry.id,
            name: entry.name,
            difficulty: entry.difficulty,
            best: state.records[entry.id] ?? 0,
            coins: getCollectedBigCoinSet(entry.id).size,
        })),
        notice: state.notice,
        leaderboard: level.leaderboard,
        onlinePlayers: getOnlinePlayers(),
        robots: robotStandings(),
        levelPresence: level.presence,
        playerName: state.playerName,
        economy: getEconomyState(),
    });
}
