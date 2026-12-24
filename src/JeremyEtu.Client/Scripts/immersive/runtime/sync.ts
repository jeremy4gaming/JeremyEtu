import { acceptsInput, isAlive, isFinished } from '../race-phase.ts';
import { reportIgnoredError } from '../util.ts';
import { getOnlinePlayers } from './players.ts';
import { getCollectedBigCoinSet, getEconomyState } from './economy-store.ts';
import { robotStandings } from './robots.ts';
import { state } from './context.ts';

/** Tells the page what changed, without waiting for it. */
export function pushState() {
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}

export async function sendState() {
    if (!state.bridge.dotNet) {
        return;
    }

    const { race, level } = state;
    const payload = {
        hud: {
            levelId: level.current?.metadata.id || '',
            levelName: level.current?.metadata.name || 'Aucun niveau',
            progress: race.progress,
            attempts: race.attempts,
            isPaused: !acceptsInput(race),
            isGameOver: !isAlive(race),
            isLevelComplete: isFinished(race),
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
    };

    await state.bridge.dotNet.invokeMethodAsync('OnGameStateChanged', JSON.stringify(payload));
}
