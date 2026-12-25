// Writes the model of the HUD into the page, only where it changed.
import type { HudModel } from '../hud/model.ts';
import { flushLive, queueLive } from './live.ts';
import type { Hud } from './types.ts';
import { changed, data, flag, refOf, replay, share, shown, text } from './writers.ts';

export function renderHud(hud: Hud, model: HudModel, now: number) {
    renderTally(hud, model);
    renderWay(hud, model.way);
    renderMessage(hud, model.message);
    renderTrick(hud, model.trick);
    renderGoals(hud, model.goals);
    renderHazard(hud, model.hazard);
    // The word on the button follows the gesture; input.ts writes there whether it is held.
    flag(hud, 'touch', 'air', model.air);
    flushLive(hud, now);
}

function renderTally(hud: Hud, { tally, combo, flow }: HudModel) {
    shown(hud, 'run', tally !== null);
    if (!tally) return;
    text(hud, 'count', hud.format.format(tally.count));
    text(hud, 'beside', tally.beside);
    data(hud, 'flow', 'level', String(flow.level));
    share(hud, 'flow', flow.share);
    text(hud, 'flowLabel', flow.label);
    shown(hud, 'combo', combo !== null);
    if (!combo) return;
    text(hud, 'chain', `+${hud.format.format(combo.points)} ×${combo.multiplier}`);
    if (changed(hud, 'multiplier', combo.multiplier)) replay(hud, 'combo');
    share(hud, 'grace', combo.grace);
    flag(hud, 'combo', 'closing', combo.grace <= 0.35);
}

function renderWay(hud: Hud, way: HudModel['way']) {
    shown(hud, 'way', way !== null);
    if (!way) return;
    data(hud, 'way', 'kind', way.kind);
    data(hud, 'way', 'warn', String(way.warn));
    share(hud, 'way', way.at);
    text(hud, 'wayLabel', way.label);
    for (let i = 0; i < 3; i++) {
        const key = `mark${i}`,
            mark = way.marks[i];
        shown(hud, key, mark !== undefined);
        if (!mark) continue;
        share(hud, key, mark.at);
        flag(hud, key, 'found', mark.found);
    }
}

/** One said again comes in again. One that the trick already shows is only read aloud. */
function renderMessage(hud: Hud, message: HudModel['message']) {
    shown(hud, 'message', message !== null && !message.hidden);
    if (!message || !changed(hud, 'message', message.key)) return;
    data(hud, 'message', 'kind', message.kind);
    text(hud, 'messageLead', message.lead);
    text(hud, 'messageText', message.text);
    replay(hud, 'message');
    queueLive(hud, message.lead ? `${message.lead} · ${message.text}` : message.text, message.priority);
}

/** It fades away with its words. */
function renderTrick(hud: Hud, trick: HudModel['trick']) {
    flag(hud, 'trick', 'on', trick !== null);
    if (!trick) return;
    text(hud, 'trickName', trick.name);
    text(hud, 'trickDetail', trick.detail);
    if (changed(hud, 'trick', trick.key)) replay(hud, 'trick');
}

function renderGoals(hud: Hud, goals: HudModel['goals']) {
    flag(hud, 'goals', 'on', goals.length > 0);
    for (const [index, goal] of goals.entries()) text(hud, `goal${index}`, goal);
}

/** At the height of the rider, on the right edge. */
function renderHazard(hud: Hud, hazard: HudModel['hazard']) {
    shown(hud, 'hazard', hazard !== null);
    if (!hazard) return;
    text(hud, 'hazardLabel', hazard.label);
    if (changed(hud, 'hazard', hazard.y)) refOf(hud, 'hazard').style.transform = `translateY(${hazard.y}px)`;
}
