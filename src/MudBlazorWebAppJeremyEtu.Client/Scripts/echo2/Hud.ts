// HUD épuré, sur les principes de Mario Odyssey (dessins et formes propres à Echo) : très peu d'éléments, dans les
// coins, et seulement quand ils servent.
// - En haut à gauche : éclats (cristal doré et compteur) et souvenirs (trois emplacements qui se remplissent).
//   Visibles quelques secondes après un ramassage, quand Brin s'arrête, et en pause ; effacés pendant qu'on joue.
// - En haut à droite : la vie, une pousse à trois feuilles (vert, puis jaune, puis orange). Visible tant qu'elle
//   n'est pas pleine, quelques secondes après un coup, quand Brin s'arrête et en pause.
// Ramasser fait « sauter » le compteur ; perdre une feuille secoue la pousse. Les lecteurs d'écran entendent les
// souvenirs trouvés et les feuilles perdues.

import { MAX_HEALTH, type SimEvent, type State } from './Types.ts';

/** Secondes d'affichage après un ramassage ou un coup. */
const SHOW_AFTER_EVENT = 3;
/** Secondes d'immobilité au sol avant que le HUD revienne. */
const IDLE_BEFORE_SHOW = 1.2;

export interface Hud {
    update(state: State, events: readonly SimEvent[], dt: number, paused: boolean): void;
    /** Automatique (quand il sert), toujours affiché, ou masqué. */
    setMode(mode: 'auto' | 'always' | 'hidden'): void;
    dispose(): void;
}

const CRYSTAL = `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1 22 13 12 31 2 13Z" fill="#ffd36a" stroke="#8a4b10" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 1 16 13 12 31 8 13Z" fill="#fff3c4" opacity=".75"/><path d="M2 13h20" stroke="#8a4b10" stroke-width="1.2"/></svg>`;
const ORB = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" class="e2-orb-fill"/><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 9.5a5 5 0 0 1 4-3" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" class="e2-orb-shine"/></svg>`;

/** Une feuille de la pousse : de la graine centrale vers l'extérieur, tournée de `angle` degrés. */
const leaf = (angle: number, i: number) =>
    `<g transform="rotate(${angle} 50 50)"><path data-leaf="${i}" d="M50 47 C38 34 40 14 50 6 C60 14 62 34 50 47Z"/><path d="M50 44 L50 13" class="e2-vein"/></g>`;
const SPROUT = `<svg viewBox="0 0 100 100" aria-hidden="true">${[0, 120, 240].map(leaf).join('')}<circle cx="50" cy="52" r="13" class="e2-seed"/><text x="50" y="57.5" text-anchor="middle" data-life-count>3</text></svg>`;

export function createHud(host: HTMLElement, totalMemories: number): Hud {
    const root = document.createElement('div');
    root.className = 'e2-hud';
    root.innerHTML = `
        <div class="e2-hud-left">
            <div class="e2-hud-shards">${CRYSTAL}<b data-hud="shards">0</b></div>
            <div class="e2-hud-memories">${Array.from({ length: totalMemories }, () => `<span class="e2-orb">${ORB}</span>`).join('')}</div>
        </div>
        <div class="e2-hud-life" role="img" aria-label="Vie : ${MAX_HEALTH} feuilles sur ${MAX_HEALTH}">${SPROUT}</div>
        <p class="e2-sr" aria-live="polite"></p>`;
    host.append(root);
    const left = root.querySelector('.e2-hud-left') as HTMLElement;
    const life = root.querySelector('.e2-hud-life') as HTMLElement;
    const shardsText = root.querySelector('[data-hud="shards"]') as HTMLElement;
    const shardsBox = root.querySelector('.e2-hud-shards') as HTMLElement;
    const orbs = [...root.querySelectorAll<HTMLElement>('.e2-orb')];
    const leaves = [...root.querySelectorAll<SVGPathElement>('[data-leaf]')];
    const lifeCount = root.querySelector('[data-life-count]') as SVGTextElement;
    const live = root.querySelector('.e2-sr') as HTMLElement;

    let countersFor = 0;
    let lifeFor = 0;
    let still = 0;
    let shown = { shards: -1, memories: -1, health: -1 };
    let mode: 'auto' | 'always' | 'hidden' = 'auto';

    /** Relance une animation CSS (même si elle vient de jouer). */
    const replay = (el: Element, name: string) => {
        el.classList.remove(name);
        void (el as HTMLElement).offsetWidth;
        el.classList.add(name);
    };

    const render = (s: State) => {
        if (s.shards !== shown.shards) {
            shardsText.textContent = String(s.shards);
            if (shown.shards >= 0 && s.shards > shown.shards) replay(shardsBox, 'e2-pop');
        }
        if (s.memories !== shown.memories) {
            orbs.forEach((orb, i) => orb.classList.toggle('e2-orb-on', i < s.memories));
            const found = orbs[s.memories - 1];
            if (shown.memories >= 0 && s.memories > shown.memories && found) {
                replay(found, 'e2-pop');
                live.textContent = `Souvenir trouvé : ${s.memories} sur ${totalMemories}.`;
            }
        }
        if (s.health !== shown.health) {
            leaves.forEach((l, i) => l.classList.toggle('e2-leaf-lost', i >= s.health));
            lifeCount.textContent = String(s.health);
            life.dataset['health'] = String(s.health);
            life.setAttribute('aria-label', `Vie : ${s.health} feuille${s.health > 1 ? 's' : ''} sur ${MAX_HEALTH}`);
            if (shown.health >= 0 && s.health < shown.health) {
                replay(life, 'e2-shake');
                live.textContent = `Une feuille perdue : ${s.health} sur ${MAX_HEALTH}.`;
            }
        }
        shown = { shards: s.shards, memories: s.memories, health: s.health };
    };

    return {
        update(s, events, dt, paused) {
            if (events.includes('shard') || events.includes('memory')) countersFor = SHOW_AFTER_EVENT;
            if (events.includes('hurt') || events.includes('revive')) lifeFor = SHOW_AFTER_EVENT;
            countersFor = Math.max(0, countersFor - dt);
            lifeFor = Math.max(0, lifeFor - dt);
            const idle = s.mode === 'ground' && Math.hypot(s.vx, s.vz) < 0.2;
            still = idle ? still + dt : 0;
            const resting = mode === 'always' || paused || still > IDLE_BEFORE_SHOW;
            root.hidden = mode === 'hidden';
            left.classList.toggle('e2-hud-on', resting || countersFor > 0);
            life.classList.toggle('e2-hud-on', resting || lifeFor > 0 || s.health < MAX_HEALTH);
            render(s);
        },
        setMode(next) {
            mode = next;
        },
        dispose() {
            root.remove();
        },
    };
}
