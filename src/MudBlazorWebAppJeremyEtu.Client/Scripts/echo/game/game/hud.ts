import { bossLabel } from '../BossScript.ts';
import { formatStars, starsFor, totalStars } from '../Progress.ts';
import { icon } from '../Icons.ts';
import type { SimState } from '../Simulation.ts';
import type { GameContext, HubPortal } from './context.ts';

export const letterRow = (letters: string[]) =>
    ['S', 'I', 'L', 'E'].map((letter) => (letters.includes(letter) ? letter : '·')).join('');

// Adaptive music: danger and combos raise the arrangement, the gallery stays calm.
function intensityFor(state: SimState) {
    const boss = state.boss && state.boss.phase !== 'idle';
    const danger = state.player.health === 1 || state.player.hurt > 0;
    return boss
        ? 0.95
        : danger
          ? 0.8
          : state.combo > 5
            ? 0.75
            : state.combo > 0
              ? 0.6
              : Math.abs(state.player.vx) > 7.5 || state.player.attack >= 0
                ? 0.6
                : 0.45;
}

function updateMode(g: GameContext, hub: boolean) {
    g.root.dataset['mode'] = hub ? 'hub' : 'play';
    g.root.dataset['level'] = g.state.level.id;
    g.root.dataset['kind'] = hub ? 'hub' : g.state.level.kind;
    g.$('.jg-stats').hidden = hub;
    g.$('.jg-score').hidden = hub;
    g.$('.jg-progress').hidden = hub;
    g.$('.jg-portal-hint').hidden = !hub || !g.state.nearPortal;
}

// Hub: the stars won so far, as a small badge next to the exit.
function updateStars(g: GameContext) {
    const totalStarsLine = g.root.querySelector<HTMLElement>('[data-field="total-stars"]');
    if (!totalStarsLine) return;
    const earned = totalStars(
        g.progress,
        g.state.level.portals.map((item) => item.id)
    );
    const possible = g.state.level.portals.length * 3;
    totalStarsLine.hidden = g.state.level.kind !== 'hub';
    const text = `${earned} / ${possible}`;
    if (totalStarsLine.dataset['text'] === text) return;
    totalStarsLine.dataset['text'] = text;
    totalStarsLine.innerHTML = `${icon('star', 'is-fill')}<b>${earned}</b><span>/ ${possible}</span>`;
    totalStarsLine.setAttribute('aria-label', `${earned} étoiles sur ${possible}`);
}

// A slot lights up once, with a pop, the moment its letter or memory is found.
function light(element: Element, on: boolean) {
    if (element.classList.contains('is-on') === on) return;
    element.classList.toggle('is-on', on);
    if (on) {
        element.classList.remove('is-new');
        void (element as HTMLElement).offsetWidth;
        element.classList.add('is-new');
    }
}

// Prisonniers : visible seulement dans un niveau qui a des cages.
function updateCages(g: GameContext) {
    const total = g.state.level.enemies.filter((foe) => foe.kind === 'cage').length;
    const box = g.$('[data-stat="cages"]');
    box.hidden = total === 0;
    if (!total) return;
    const count = g.state.rescued.length;
    g.$('[data-stat="cages-count"]').textContent = String(count);
    g.$('[data-stat="cages-total"]').textContent = `/ ${total}`;
    box.setAttribute('aria-label', `${count} prisonniers libérés sur ${total}`);
}

function updateCounters(g: GameContext) {
    g.$('[data-stat="score"]').textContent = g.state.score.toLocaleString('fr-FR');
    updateStars(g);
    g.$('[data-stat="shards"]').textContent = String(g.state.shards);
    for (const slot of g.all('[data-stat="letters"] .jg-slot'))
        light(slot, g.state.letters.includes(slot.dataset['letter'] ?? ''));
    const memoryTotal = g.state.level.pickups.filter((item) => item.kind === 'memory').length;
    g.all('[data-stat="orbs"] .jg-orb').forEach((orb, index) => {
        orb.hidden = index >= memoryTotal;
        light(orb, index < g.state.memories);
    });
    updateCages(g);
    const combo = g.$('[data-stat="combo"]');
    const show = g.state.combo >= 3;
    if (show) {
        const text = `×${g.state.combo}`;
        if (combo.textContent !== text) {
            combo.textContent = text;
            combo.classList.remove('is-new');
            void combo.offsetWidth;
            combo.classList.add('is-new');
        }
    }
    combo.hidden = !show;
}

function updateIntensity(g: GameContext) {
    if (g.music.setIntensity) g.music.setIntensity(g.state.level.kind === 'hub' ? 0.25 : intensityFor(g.state));
}

function updateBoss(g: GameContext) {
    const boss = g.state.boss && g.state.boss.phase !== 'idle' ? g.state.boss : null;
    const bossPanel = g.$('.jg-boss');
    bossPanel.hidden = !boss;
    if (!boss) return;
    g.$('i', bossPanel).style.width = `${(boss.hp / boss.maxHp) * 100}%`;
    g.$('.jg-boss-bar', bossPanel).setAttribute('aria-valuenow', String(boss.hp));
    const label = bossLabel(boss);
    const name = g.field('boss-name');
    if (name.textContent !== label.name) {
        name.textContent = label.name;
        g.$('.jg-boss-bar', bossPanel).setAttribute('aria-label', `Vie : ${label.name}`);
    }
    g.$('.jg-boss-bar', bossPanel).setAttribute('aria-valuemax', String(boss.maxHp));
    g.field('boss-hint').textContent = label.hint;
}

function updatePlayer(g: GameContext) {
    const health = g.state.player.health;
    g.all('[data-stat="health"] .jg-heart').forEach((heart, index) =>
        heart.classList.toggle('is-empty', index >= health)
    );
    g.$('[data-stat="health"]').setAttribute('aria-label', `${health} points de vie sur trois`);
    g.$('.jg-stats').dataset['low'] = String(health === 1);
    updateBoss(g);
    g.$('.jg-progress i').style.width = `${Math.min(100, (g.state.player.x / g.state.level.length) * 100)}%`;
}

// Hub: what the nearest painting is, and how to enter it.
function updatePortals(g: GameContext) {
    const portals: HubPortal[] = g.state.level.portals;
    const portal = portals.find((item) => item.id === g.state.nearPortal);
    if (portal?.theme && g.view) void g.view.prepare(portal.theme);
    if (!portal) return;
    const stars = starsFor(g.progress, portal.id);
    g.field('portal-title').textContent = portal.title ?? '';
    g.field('portal-tag').textContent = `${portal.difficulty ?? ''} · ${formatStars(stars)}`;
    g.$('.jg-portal-hint').dataset['tier'] = String(portal.tier ?? 1);
}

function updateDataset(g: GameContext, hub: boolean) {
    const { state, music, sound } = g;
    g.root.dataset['state'] = JSON.stringify({
        mode: hub ? 'hub' : 'play',
        level: state.level.id,
        time: state.time,
        x: state.player.x,
        y: state.player.y,
        vx: state.player.vx,
        vy: state.player.vy,
        grounded: state.player.grounded,
        gliding: state.player.gliding,
        wallRun: state.player.wallRun,
        charge: state.player.charge,
        boss: state.boss ? { hp: state.boss.hp, phase: state.boss.phase } : null,
        shots: state.shots.length,
        drift: state.level.autoRun && sound && music.snapshot().playing ? music.time() - state.time : null,
        timing: state.timing,
        health: state.player.health,
        nearPortal: state.nearPortal,
        entering: state.entering,
        score: state.score,
        shards: state.shards,
        memories: state.memories,
        enemies: state.foes.filter((foe) => foe.alive).length,
        nearestFoe: Math.min(
            99,
            ...state.foes
                .filter((foe) => foe.alive && foe.x > state.player.x - 0.5)
                .map((foe) => foe.x - state.player.x)
        ),
        deaths: state.deaths,
        finished: state.finished,
        checkpoint: state.checkpoint.x,
    });
    g.root.dataset['render'] = JSON.stringify(g.view?.snapshot() ?? {});
}

export function updateHud(g: GameContext) {
    const hub = g.state.level.kind === 'hub';
    updateMode(g, hub);
    updateCounters(g);
    updateIntensity(g);
    updatePlayer(g);
    if (hub) updatePortals(g);
    updateDataset(g, hub);
}

export function flashTiming(g: GameContext) {
    const element = g.field('timing');
    element.classList.remove('is-visible');
    void element.offsetWidth;
    element.classList.add('is-visible');
    if (g.timingTimer !== null) clearTimeout(g.timingTimer);
    g.timingTimer = setTimeout(() => {
        element.classList.remove('is-visible');
        g.timingTimer = null;
    }, 700);
}

// The beat indicator is visible even with the music off: the rhythm must not depend on sound.
export function pulseBeat(g: GameContext) {
    if (!g.state.level.autoRun) {
        if (g.lastBeat !== -1) {
            g.lastBeat = -1;
            g.root.dataset['beat'] = '';
        }
        return;
    }
    const beat = Math.floor((g.state.time * g.state.level.autoRun.bpm) / 60);
    if (beat === g.lastBeat) return;
    g.lastBeat = beat;
    g.root.dataset['beat'] = String(beat % 4);
    const pulse = g.$('.jg-beat');
    pulse.classList.remove('is-pulsing');
    void pulse.offsetWidth;
    pulse.classList.add('is-pulsing');
}

// The zone banner: the title of the stretch you just entered, then its hint, for a few seconds.
export function showChapter(g: GameContext) {
    const note = g.$('.jg-level-note');
    note.classList.remove('is-visible');
    if (!g.field('chapter').textContent) return;
    void note.offsetWidth;
    note.classList.add('is-visible');
}

// The control reminders only show when a level starts: after that the screen belongs to the game.
export function showHints(g: GameContext) {
    g.root.dataset['hints'] = 'on';
    const level = g.state.level.id;
    window.setTimeout(() => {
        if (!g.disposed && g.state.level.id === level) g.root.dataset['hints'] = 'off';
    }, 9000);
}
