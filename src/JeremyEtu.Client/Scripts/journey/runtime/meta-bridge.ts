// Between the runs and the progression of the player (../meta/progression.ts): it brings the events of the run, says what
// they have just earned, and keeps the save.
//
// The save is written when something is earned, at the end of a run and when the page is left, and only if it changed: a
// visit without a run leaves nothing behind.
import {
    applyEvent,
    beginRun,
    collectionView,
    createModel,
    equip,
    finishRun,
    progressView,
    swapMission,
} from '../meta/progression.ts';
import { browserStorage, loadSave, writeSave } from '../meta/save.ts';
import { announce } from './feedback.ts';
import { ghostPlan, storeGhost } from './meta-bridge/ghosts.ts';
import { createNotices, noticeFor } from './meta-bridge/notices.ts';
import { runResult } from './meta-bridge/result.ts';
import type { JourneyState } from './state.ts';

export type MetaBridge = ReturnType<typeof createMetaBridge>;

export function createMetaBridge(state: JourneyState, browser = browserStorage()) {
    const { save, storage, firstVisit } = loadSave(browser);
    const model = createModel(save);
    const notices = createNotices((text) => announce(state, text, 1));
    let kept = JSON.stringify(save);

    function flush() {
        const text = JSON.stringify(save);
        if (text === kept) return;
        writeSave(storage, text);
        kept = text;
    }

    const stopListening = state.events.listen((event) => {
        const effects = applyEvent(model, event);
        for (const effect of effects) {
            const text = noticeFor(effect, state.mode);
            if (text !== null) notices.say(text);
        }
        if (effects.length > 0) flush();
    });

    /** Null when no run was under way, and in Zen. */
    function endRun() {
        const { run } = model;
        if (!run) return null;
        notices.clear();
        const result = runResult(state);
        const report = finishRun(model, run, result);
        const beaten = report?.libre && result.score > (report.libre.previous?.score ?? 0);
        if (beaten && state.ghostTrace) storeGhost(save, storage, run.leg.levelId, state.ghostTrace);
        flush();
        return report;
    }

    return {
        save,
        flush,
        endRun,
        startRun: (levelId: string) => beginRun(model, state.mode, levelId),
        ghostPlan: (levelId: string, seed: number) => ghostPlan(save, storage, levelId, seed),
        progress: () => ({ ...progressView(save), firstLaunch: firstVisit }),
        /** What is new in it is only new once. */
        collection() {
            const view = collectionView(save);
            save.cosmetics.unseen = [];
            flush();
            return view;
        },
        /** Not during a run, which follows the missions that it started with. */
        swapMission(id: string) {
            if (model.run) return;
            swapMission(save, id);
            flush();
        },
        equip(id: string) {
            equip(save, id);
            flush();
        },
        /** A run that was under way counts for what it was. */
        dispose() {
            endRun();
            stopListening();
            flush();
        },
    };
}
