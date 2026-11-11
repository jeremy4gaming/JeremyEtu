import { totalStars } from '../Progress.ts';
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

function bossHint(phase: string) {
    if (phase === 'stun') return 'Étourdi : frappez maintenant !';
    if (phase === 'telegraph') return 'Il lève les bras : sautez par-dessus l’onde.';
    return 'Gardez vos distances, attendez qu’il vacille.';
}

function updateMode(g: GameContext, hub: boolean) {
    g.root.dataset['mode'] = hub ? 'hub' : 'play';
    g.root.dataset['level'] = g.state.level.id;
    g.root.dataset['kind'] = hub ? 'hub' : g.state.level.kind;
    g.$('.jg-brand h1').textContent = hub ? 'La galerie des voix' : g.state.level.title;
    g.$('.jg-stats').hidden = hub;
    g.$('.jg-level-note').hidden = hub;
    g.$('.jg-hub-return').hidden = hub;
    g.$('.jg-progress').hidden = hub || g.state.level.kind === 'infini';
}

function updateStars(g: GameContext) {
    const totalStarsLine = g.root.querySelector<HTMLElement>('[data-field="total-stars"]');
    if (!totalStarsLine) return;
    const earned = totalStars(
        g.progress,
        g.state.level.portals.map((item) => item.id)
    );
    const possible = g.state.level.portals.length * 3;
    totalStarsLine.hidden = false;
    totalStarsLine.textContent =
        earned > 0
            ? `Étoiles : ${earned} / ${possible}`
            : 'Terminez un parcours, trouvez ses souvenirs, sans retour au jalon : 3 étoiles par tableau.';
}

function updateCounters(g: GameContext) {
    g.$('[data-stat="score"]').textContent = g.state.score.toLocaleString('fr-FR');
    updateStars(g);
    g.$('[data-stat="shards"]').textContent = String(g.state.shards);
    g.$('[data-stat="memories"]').textContent = String(g.state.memories);
    g.$('[data-stat="letters"]').textContent = letterRow(g.state.letters);
    g.$('[data-stat="memory-total"]').textContent = String(
        g.state.level.pickups.filter((item) => item.kind === 'memory').length
    );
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
    g.field('boss-hint').textContent = bossHint(boss.phase);
}

function updatePlayer(g: GameContext) {
    g.$('[data-stat="health"]').textContent = '●'.repeat(g.state.player.health) + '○'.repeat(3 - g.state.player.health);
    g.$('[data-stat="health"]').setAttribute('aria-label', `${g.state.player.health} points de vie sur trois`);
    updateBoss(g);
    g.$('.jg-progress i').style.width = `${Math.min(100, (g.state.player.x / g.state.level.length) * 100)}%`;
}

function updatePortals(g: GameContext) {
    const portals: HubPortal[] = g.state.level.portals;
    const portal = portals.find((item) => item.id === g.state.nearPortal);
    if (portal?.theme && g.view) void g.view.prepare(portal.theme);
    g.field('portal-title').textContent = portal ? (portal.title ?? '') : 'Approchez-vous d’un tableau.';
    g.field('portal-tag').textContent = portal ? (portal.label ?? '') : 'GALERIE JOUABLE';
    g.field('portal-help').textContent = portal
        ? 'Sautez dans la peinture pour commencer ce parcours.'
        : 'Déplacez-vous avec Q/D ou le joystick, puis sautez à l’intérieur.';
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
