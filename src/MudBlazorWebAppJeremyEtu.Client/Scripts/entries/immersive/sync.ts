import { acceptsInput, isAlive, isFinished } from '../../immersive/race-phase.ts';
import { getOnlinePlayers } from './players.ts';
import { getEconomyState } from './economy-store.ts';
import { state } from './context.ts';

export async function sendState() {
    if (!state.bridge.dotNet) {
        return;
    }

    const { race, level, hud } = state;
    const payload = {
        hud: {
            levelId: level.current?.metadata?.id || '',
            levelName: level.current?.metadata?.name || 'Aucun niveau',
            progress: race.progress,
            attempts: race.attempts,
            isPaused: !acceptsInput(race),
            isGameOver: !isAlive(race),
            isLevelComplete: isFinished(race),
            mode: race.mode,
            message: hud.message,
        },
        levels: level.catalog.map((entry) => ({ id: entry.id, name: entry.name, difficulty: entry.difficulty })),
        leaderboard: level.leaderboard,
        onlinePlayers: getOnlinePlayers(),
        levelPresence: level.presence,
        profile: state.session.profile,
        economy: getEconomyState(),
    };

    await state.bridge.dotNet.invokeMethodAsync('OnGameStateChanged', JSON.stringify(payload));
}
