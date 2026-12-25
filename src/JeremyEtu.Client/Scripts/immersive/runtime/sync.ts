// What the page is told: where the game is, and what the player owns. Never in the middle of a run, whose HUD is in hud.ts.
import { reportIgnoredError } from '../report.ts';
import { state } from './context.ts';
import { getCollectedBigCoinSet, getEconomyState } from './economy-store.ts';
import { getGameSettings } from './settings.ts';

/** Tells the page what changed, without waiting for it. */
export function pushState() {
    state.bridge.dotNet
        ?.invokeMethodAsync('OnGameStateChanged', describe())
        .catch((error) => reportIgnoredError('state.send', error));
}

function describe() {
    const { race, level } = state;
    return JSON.stringify({
        run: {
            levelId: level.chosen,
            phase: race.phase,
            isStarting: level.startWhenOpen,
            progress: race.progress,
            attempts: race.attempts,
            isRecord: race.isRecord,
            place: race.beatenBy + 1,
        },
        levels: level.catalog.map(({ id, name, difficulty }) => ({
            id,
            name,
            difficulty,
            best: state.records[id] ?? 0,
            coins: getCollectedBigCoinSet(id).size,
        })),
        leaderboard: level.leaderboard,
        levelPresence: level.presence,
        notice: state.notice,
        playerName: state.playerName,
        economy: getEconomyState(),
        settings: getGameSettings(),
    });
}
