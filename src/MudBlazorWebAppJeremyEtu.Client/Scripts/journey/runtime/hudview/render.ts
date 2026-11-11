// Rendu du HUD à chaque image : écrit le modèle dans le DOM, seulement en cas de changement.
import type { BadgeView, CalloutView, FlowView, HazardKind, HazardView, StormView } from '../HudModel.ts';
import { flushLive, queueLive } from './live.ts';
import { data, flag, gauge, number, refOf, scaleX, shown, text } from './writers.ts';
import type { Hud, HudRenderModel } from './types.ts';

// model: plain numbers/strings assembled by Hud.js (no allocation here beyond
// the strings that actually changed).
export function renderHud(hud: Hud, model: HudRenderModel, now: number) {
    text(hud, 'biome', model.biome);
    number(hud, 'distance', model.distance);
    number(hud, 'coins', model.coins);
    number(hud, 'score', model.score);
    number(hud, 'speed', model.speed);
    number(hud, 'online', model.online);
    scaleX(hud, 'progress', model.milestone);
    renderChallenges(hud, model);
    renderCombo(hud, model);
    renderNotices(hud, model);
    renderFlow(hud, model.flowV);
    renderStorm(hud, model.stormV);
    renderCallout(hud, model.callout, model.badge);
    renderHazard(hud, model.hazard, model.hazardY);
    // Touch button word: « Sauter » / « Plonger » while held on the ground
    // (data-pressed, set synchronously by Input.js) / « Figure » in the air.
    flag(hud, 'touch', 'air', model.air);
    flushLive(hud, now);
}

// Combo pill (zone A, under the score): multiplier, points at stake and the
// grounded grace line. data-live keeps its row reserved on desktop (no shift).
function renderCombo(hud: Hud, model: HudRenderModel) {
    const comboLive = model.comboMultiplier > 0;
    flag(hud, 'combo', 'live', comboLive);
    if (!comboLive) {
        hud.values['comboMult'] = 0;
        hud.values['grace'] = undefined;
        hud.live.comboOpen = false;
        return;
    }
    if (hud.values['comboMult'] !== model.comboMultiplier) {
        hud.values['comboMult'] = model.comboMultiplier;
        refOf(hud, 'comboMult').textContent = `×${model.comboMultiplier}`;
        hud.comboPulse = !hud.comboPulse;
        refOf(hud, 'comboMult').className = hud.comboPulse ? 'step-a' : 'step-b';
    }
    const points = model.comboPoints > 0 ? `+${hud.format.format(model.comboPoints)} en jeu` : 'combo';
    text(hud, 'comboPoints', points);
    scaleX(hud, 'grace', model.comboGrace);
    const closing = model.comboGrace <= 0.35;
    if (hud.values['closing'] !== closing) {
        hud.values['closing'] = closing;
        refOf(hud, 'combo').classList.toggle('closing', closing);
    }
    if (!hud.live.comboOpen && hud.mode !== 'zen') {
        hud.live.comboOpen = true;
        queueLive(hud, `Combo ×${model.comboMultiplier}`, 1);
    }
}

// Notice: a new message (or the same message re-announced) restarts the entry
// animation. Flow V4: a notice the trick callout or the style badge already
// shows is hidden (one place on screen) but still spoken.
function renderNotices(hud: Hud, model: HudRenderModel) {
    const noticeOn = model.notice !== null;
    shown(hud, 'notice', noticeOn && !model.noticeHidden);
    if (noticeOn && hud.noticeUntil !== model.noticeUntil) {
        hud.noticeUntil = model.noticeUntil;
        text(hud, 'notice', model.notice);
        hud.pulse = !hud.pulse;
        refOf(hud, 'notice').className = `hz-notice ${hud.pulse ? 'in-a' : 'in-b'}`;
        queueLive(hud, model.notice, model.noticePriority);
    }

    const routeOn = model.routeHint !== null;
    shown(hud, 'route', routeOn);
    if (routeOn) text(hud, 'routeText', model.routeHint);
    if (model.routeHint !== hud.live.lastRoute) {
        hud.live.lastRoute = model.routeHint;
        if (routeOn) queueLive(hud, model.routeHint, 1);
    }
    // Layouts with a single event slot (compact) read this: the route hint (a
    // decision) beats pickup notices; landing results and milestones beat the hint.
    const visibleNotice = noticeOn && !model.noticeHidden;
    const slot = visibleNotice && routeOn ? (model.noticePriority >= 1 ? 'notice' : 'route') : 'both';
    if (hud.values['slot'] !== slot) {
        hud.values['slot'] = slot;
        hud.root.dataset['slot'] = slot;
    }
    shown(hud, 'controls', model.showControls);
}

// Flow gauge (zone A row): bar = gauge, or time left while active; level I–III.
function renderFlow(hud: Hud, flow: FlowView) {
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
// the left-edge glow follows the warn level (opacity only). V6 (ISS-038): hidden
// until the chase starts (storm.active); root data-storm=on|off frees the
// portrait strip; data-rise=on for STORM_RISE_S plays the entrance and the word
// « La tempête se lève » (also spoken once).
function renderStorm(hud: Hud, storm: StormView) {
    const visible = storm.on && storm.active !== false;
    shown(hud, 'storm', visible);
    const rootStorm = visible ? 'on' : 'off';
    if (hud.values['rootStorm'] !== rootStorm) {
        hud.values['rootStorm'] = rootStorm;
        hud.root.dataset['storm'] = rootStorm;
    }
    const warn = String(storm.warn);
    data(hud, 'stormEdge', 'warn', visible ? warn : '0');
    const rising = visible && storm.rising === true;
    flag(hud, 'stormEdge', 'rise', rising);
    if (!visible) {
        hud.live.stormRise = false;
        return;
    }
    flag(hud, 'storm', 'rise', rising);
    if (rising && !hud.live.stormRise) {
        hud.live.stormRise = true;
        queueLive(hud, storm.label, 1);
    }
    gauge(hud, 'stormFill', storm.danger);
    data(hud, 'storm', 'warn', warn);
    text(hud, 'stormLabel', storm.label);
    text(hud, 'stormText', `${hud.format.format(storm.gap)} m`);
}

// Single trick callout: badge (« Parfait » / « Au ras ! »), name, points, tags.
// Each new key restarts its pop (class swap, like the notice).
function renderCallout(hud: Hud, callout: CalloutView, badge: BadgeView) {
    const on = callout.on || badge.on;
    flag(hud, 'trick', 'on', on);
    if (hud.root.dataset['callout'] !== (on ? 'on' : 'off')) hud.root.dataset['callout'] = on ? 'on' : 'off';
    shown(hud, 'badge', badge.on);
    if (badge.on && hud.values['badgeKey'] !== badge.key) {
        hud.values['badgeKey'] = badge.key;
        text(hud, 'badgeText', badge.text);
        text(hud, 'badgeDetail', badge.detail);
        hud.badgePulse = !hud.badgePulse;
        refOf(hud, 'badge').className = `hz-trick-badge ${hud.badgePulse ? 'in-a' : 'in-b'}`;
        refOf(hud, 'badge').dataset['kind'] = badge.kind;
    }
    if (!callout.on) {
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
        hud.trickPulse = !hud.trickPulse;
        refOf(hud, 'trick').className = `hz-trick ${hud.trickPulse ? 'in-a' : 'in-b'}`;
    }
}

// Right-edge hazard marker: icon + word (+ metres in Libre), at rider height.
const HAZARD_ICON: Readonly<Record<HazardKind, string>> = Object.freeze({
    gap: '#hz-i-chasm',
    rock: '#hz-i-rock',
    pillar: '#hz-i-rock',
});

function renderHazard(hud: Hud, hazard: HazardView, y: number) {
    shown(hud, 'hazard', hazard.on);
    if (!hazard.on) return;
    if (hud.values['hazardKind'] !== hazard.kind) {
        hud.values['hazardKind'] = hazard.kind;
        refOf(hud, 'hazard').dataset['kind'] = hazard.kind;
        refOf(hud, 'hazardIcon').setAttribute('href', HAZARD_ICON[hazard.kind || 'gap']);
    }
    text(hud, 'hazardLabel', hazard.label);
    text(hud, 'hazardDistance', hazard.distance);
    if (hud.values['hazardY'] !== y) {
        hud.values['hazardY'] = y;
        refOf(hud, 'hazard').style.transform = `translate3d(0, ${y}px, 0)`;
    }
}

// Challenges: three rows (desktop list) and three dots (compact / portrait).
// A row that turns done plays the tick once (class, CSS animation).
function renderChallenges(hud: Hud, model: HudRenderModel) {
    const rows = model.challenges;
    for (let index = 0; index < 3; index++) {
        const row = rows[index];
        const done = !!row?.on && row.done;
        const key = `m${index}`;
        if (hud.values[key] !== done) {
            hud.values[key] = done;
            refOf(hud, key).classList.toggle('done', done);
        }
        const li = `c${index}`;
        shown(hud, li, !!row?.on);
        if (!row?.on) continue;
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
    text(hud, 'masteryText', model.masteryText);
}
