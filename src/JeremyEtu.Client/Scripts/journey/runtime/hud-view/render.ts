// Writes the model of the HUD into the page, only where it changed.
import type { HudModel } from '../hud/model.ts';
import { flushLive, queueLive } from './live.ts';
import { data, flag, gauge, number, refOf, scaleX, shown, text } from './writers.ts';
import type { Hud } from './types.ts';

export function renderHud(hud: Hud, model: HudModel, now: number) {
    text(hud, 'biome', model.biome);
    number(hud, 'distance', model.distance);
    number(hud, 'coins', model.coins);
    number(hud, 'score', model.score);
    number(hud, 'speed', model.speed);
    number(hud, 'online', model.online);
    scaleX(hud, 'progress', model.milestone);
    renderChallenges(hud, model);
    renderCombo(hud, model.combo);
    renderNotices(hud, model);
    renderFlow(hud, model.flow);
    renderStorm(hud, model.storm);
    renderCallout(hud, model.callout, model.badge);
    renderHazard(hud, model.hazard);
    // Touch button word: « Sauter » / « Plonger » while held on the ground
    // (data-pressed, set synchronously by input.ts) / « Figure » in the air.
    flag(hud, 'touch', 'air', model.air);
    flushLive(hud, now);
}

// Combo pill (zone A, under the score): multiplier, points at stake and the
// grounded grace line. data-live keeps its row reserved on desktop (no shift).
function renderCombo(hud: Hud, { multiplier, points, grace }: HudModel['combo']) {
    flag(hud, 'combo', 'live', multiplier > 0);
    if (multiplier === 0) {
        hud.values['comboMult'] = 0;
        hud.values['grace'] = undefined;
        hud.live.combo = false;
        return;
    }
    if (hud.values['comboMult'] !== multiplier) {
        hud.values['comboMult'] = multiplier;
        refOf(hud, 'comboMult').textContent = `×${multiplier}`;
        hud.pulse.combo = !hud.pulse.combo;
        refOf(hud, 'comboMult').className = hud.pulse.combo ? 'step-a' : 'step-b';
    }
    text(hud, 'comboPoints', points > 0 ? `+${hud.format.format(points)} en jeu` : 'combo');
    scaleX(hud, 'grace', grace);
    const closing = grace <= 0.35;
    if (hud.values['closing'] !== closing) {
        hud.values['closing'] = closing;
        refOf(hud, 'combo').classList.toggle('closing', closing);
    }
    if (!hud.live.combo && hud.mode !== 'zen') {
        hud.live.combo = true;
        queueLive(hud, `Combo ×${multiplier}`, 1);
    }
}

// A new notice, or the same one said again, plays its entrance again. One that is hidden is still read aloud.
function renderNotices(hud: Hud, model: HudModel) {
    const { notice, routeHint } = model;
    const noticeShown = notice !== null && !model.noticeHidden;
    shown(hud, 'notice', noticeShown);
    if (notice !== null && hud.noticeUntil !== model.noticeUntil) {
        hud.noticeUntil = model.noticeUntil;
        text(hud, 'notice', notice);
        hud.pulse.notice = !hud.pulse.notice;
        refOf(hud, 'notice').className = `hz-notice ${hud.pulse.notice ? 'in-a' : 'in-b'}`;
        queueLive(hud, notice, model.noticePriority);
    }

    shown(hud, 'route', routeHint !== null);
    if (routeHint !== null) text(hud, 'routeText', routeHint);
    if (routeHint !== hud.live.route) {
        hud.live.route = routeHint;
        if (routeHint !== null) queueLive(hud, routeHint, 1);
    }
    // Where there is room for one of them only (compact): the choice of a way comes before what was picked up, and after
    // the result of a landing or a milestone.
    const slot = noticeShown && routeHint !== null ? (model.noticePriority >= 1 ? 'notice' : 'route') : 'both';
    if (hud.values['slot'] !== slot) {
        hud.values['slot'] = slot;
        hud.root.dataset['slot'] = slot;
    }
    shown(hud, 'controls', model.showControls);
}

// Flow gauge (zone A row): bar = gauge, or time left while active; level I–III.
function renderFlow(hud: Hud, flow: HudModel['flow']) {
    shown(hud, 'flow', flow.on);
    const rootFlow = flow.active ? 'on' : 'off';
    if (hud.values['rootFlow'] !== rootFlow) {
        hud.values['rootFlow'] = rootFlow;
        hud.root.dataset['flow'] = rootFlow;
    }
    if (!flow.on) return;
    gauge(hud, 'flowFill', flow.bar);
    flag(hud, 'flow', 'active', flow.active);
    data(hud, 'flow', 'level', String(flow.level));
    flag(hud, 'flow', 'ready', flow.ready);
    text(hud, 'flowLabel', flow.label);
    text(hud, 'flowTime', flow.time);
    if (flow.active && !hud.live.flow) {
        hud.live.flow = true;
        queueLive(hud, flow.label, 1);
    } else if (!flow.active) hud.live.flow = false;
}

// Storm meter: bar (--hz-v = danger), pips = warn level (shape), word + metres;
// the left-edge glow follows the warn level (opacity only). Hidden
// until the chase starts; root data-storm=on|off frees the
// portrait strip; data-rise=on for STORM_RISE_S plays the entrance and the word
// « La tempête se lève » (also spoken once).
function renderStorm(hud: Hud, storm: HudModel['storm']) {
    shown(hud, 'storm', storm.on);
    const rootStorm = storm.on ? 'on' : 'off';
    if (hud.values['rootStorm'] !== rootStorm) {
        hud.values['rootStorm'] = rootStorm;
        hud.root.dataset['storm'] = rootStorm;
    }
    const warn = String(storm.warn);
    data(hud, 'stormEdge', 'warn', storm.on ? warn : '0');
    flag(hud, 'stormEdge', 'rise', storm.rising);
    if (!storm.on) {
        hud.live.storm = false;
        return;
    }
    flag(hud, 'storm', 'rise', storm.rising);
    if (storm.rising && !hud.live.storm) {
        hud.live.storm = true;
        queueLive(hud, storm.label, 1);
    }
    gauge(hud, 'stormFill', storm.danger);
    data(hud, 'storm', 'warn', warn);
    text(hud, 'stormLabel', storm.label);
    text(hud, 'stormText', `${hud.format.format(storm.gap)} m`);
}

// The trick, and its badge above. A new key plays its entrance again, like the notice.
function renderCallout(hud: Hud, callout: HudModel['callout'], badge: HudModel['badge']) {
    const on = callout !== null || badge !== null;
    flag(hud, 'trick', 'on', on);
    if (hud.root.dataset['callout'] !== (on ? 'on' : 'off')) hud.root.dataset['callout'] = on ? 'on' : 'off';
    shown(hud, 'badge', badge !== null);
    if (badge && hud.values['badgeKey'] !== badge.key) {
        hud.values['badgeKey'] = badge.key;
        text(hud, 'badgeText', badge.text);
        text(hud, 'badgeDetail', badge.detail);
        hud.pulse.badge = !hud.pulse.badge;
        refOf(hud, 'badge').className = `hz-trick-badge ${hud.pulse.badge ? 'in-a' : 'in-b'}`;
        refOf(hud, 'badge').dataset['kind'] = badge.kind;
    }
    if (!callout) {
        text(hud, 'trickName', '');
        text(hud, 'trickPoints', '');
        for (let i = 0; i < 3; i++) shown(hud, `tag${i}`, false);
        hud.values['trickKey'] = undefined;
        return;
    }
    text(hud, 'trickPoints', callout.points);
    for (let i = 0; i < 3; i++) {
        const tag = callout.tags[i];
        shown(hud, `tag${i}`, !!tag);
        if (tag) text(hud, `tag${i}`, tag);
    }
    if (hud.values['trickKey'] !== callout.key) {
        hud.values['trickKey'] = callout.key;
        text(hud, 'trickName', callout.name);
        hud.pulse.trick = !hud.pulse.trick;
        refOf(hud, 'trick').className = `hz-trick ${hud.pulse.trick ? 'in-a' : 'in-b'}`;
    }
}

// Right-edge hazard marker: icon + word (+ metres in Libre), at rider height.
function renderHazard(hud: Hud, hazard: HudModel['hazard']) {
    shown(hud, 'hazard', hazard !== null);
    if (!hazard) return;
    if (hud.values['hazardKind'] !== hazard.kind) {
        hud.values['hazardKind'] = hazard.kind;
        refOf(hud, 'hazard').dataset['kind'] = hazard.kind;
        refOf(hud, 'hazardIcon').setAttribute('href', hazard.kind === 'gap' ? '#hz-i-chasm' : '#hz-i-rock');
    }
    text(hud, 'hazardLabel', hazard.label);
    text(hud, 'hazardDistance', hazard.distance);
    if (hud.values['hazardY'] !== hazard.y) {
        hud.values['hazardY'] = hazard.y;
        refOf(hud, 'hazard').style.transform = `translate3d(0, ${hazard.y}px, 0)`;
    }
}

// Challenges: three rows (desktop list) and three dots (compact / portrait).
// A row that turns done plays the tick once (class, CSS animation).
function renderChallenges(hud: Hud, { challenges, challengeText }: HudModel) {
    for (let index = 0; index < 3; index++) {
        const row = challenges[index];
        const done = row?.done === true;
        const key = `m${index}`;
        if (hud.values[key] !== done) {
            hud.values[key] = done;
            refOf(hud, key).classList.toggle('done', done);
        }
        const li = `c${index}`;
        shown(hud, li, row !== undefined);
        if (!row) continue;
        text(hud, `${li}Label`, row.label);
        text(hud, `${li}Count`, row.count);
        const state = done ? 'on' : 'off';
        const previous = hud.values[`${li}:done`];
        if (previous !== state) {
            data(hud, li, 'done', state);
            // Tick only on a live transition (not when the HUD first fills).
            refOf(hud, li).classList.toggle('tick', previous === 'off' && done);
        }
    }
    text(hud, 'masteryText', challengeText);
}
