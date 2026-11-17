// Boss décrits par des données : un script est une liste de phases (choisies selon les points de vie restants),
// chaque phase une boucle d'étapes. L'interpréteur ne connaît que ces sept étapes ; ajouter un boss, c'est écrire
// une entrée de BOSS_SCRIPTS, pas du code. Règle de conception : toute attaque est précédée d'une étape `warn`,
// et seule l'étape `stun` ouvre une fenêtre de dégâts (Combat.strike lit foe.phase === 'stun').
import type { Foe, FoeHooks, FoeState } from './Foes.ts';
import { BOSS } from './Foes.ts';

export type BossStep =
    | { do: 'walk'; t: number; speed: number }
    | { do: 'warn'; t: number }
    | { do: 'waves'; speed: number; hold?: number }
    // `aim` : tirs droits vers le joueur (un boss perché tire vers le bas) ; `arc` : en cloche.
    | { do: 'volley'; count: number; gap: number; arc?: boolean; aim?: boolean }
    | { do: 'summon'; kind: string; count: number }
    | { do: 'move'; to: number; t: number }
    | { do: 'stun'; t: number }
    // Fait monter (ou baisser) l'eau `water` jusqu'à `to` mètres, à `speed` m/s ; l'étape finit quand elle y est.
    | { do: 'flood'; water: string; to: number; speed: number }
    // S'élève (ou redescend) à `to` mètres au-dessus de son sol, à `speed` m/s ; l'étape finit quand il y est.
    | { do: 'rise'; to: number; speed: number };

// `above` : la phase est active tant que les points de vie dépassent cette valeur.
export interface BossPhase {
    above: number;
    loop: BossStep[];
}
export interface BossScript {
    // Nom affiché sur la barre de vie, et consignes propres à ce boss (sinon celles par défaut, plus bas).
    name?: string;
    hints?: Partial<Record<BossStep['do'], string>>;
    phases: BossPhase[];
}

// Ce que la barre de vie dit, étape par étape, quand le script n'en dit pas plus.
const DEFAULT_HINTS: Record<BossStep['do'], string> = {
    walk: 'Gardez vos distances, attendez qu’il vacille.',
    move: 'Gardez vos distances, attendez qu’il vacille.',
    warn: 'Il se prépare : écartez-vous ou sautez.',
    waves: 'Sautez par-dessus l’onde.',
    volley: 'Frappez ses projectiles pour les lui renvoyer.',
    summon: 'Il appelle du renfort : écrasez-les.',
    stun: 'Étourdi : frappez maintenant !',
    flood: 'L’eau monte : nagez ou grimpez sur les gradins.',
    rise: 'Il s’élève : renvoyez ses tirs d’un coup de poing.',
};

// L'eau de l'arène de la Vanne-mère (posée par TidesV6.actVanne).
export const ARENA_FLOOD = 'arena-flood';

// Le vocabulaire de poses que le rendu connaît (idle, walk, telegraph, slam, stun).
const POSE: Record<BossStep['do'], string> = {
    walk: 'walk',
    warn: 'telegraph',
    waves: 'slam',
    volley: 'slam',
    summon: 'telegraph',
    move: 'walk',
    stun: 'stun',
    flood: 'telegraph',
    rise: 'walk',
};

const SCRIPTS: Record<string, BossScript> = {
    // Le Gardien-racine d'origine : marche, lève les bras, frappe le sol (deux ondes), vacille. Enragé à 2 PV.
    gardien: {
        name: 'Le Gardien-racine',
        hints: { warn: 'Il lève les bras : préparez-vous à sauter l’onde.' },
        phases: [
            {
                above: 2,
                loop: [
                    { do: 'walk', t: 2.2, speed: 2.2 },
                    { do: 'warn', t: 0.8 },
                    { do: 'waves', speed: 9, hold: 0.25 },
                    { do: 'stun', t: 1.9 },
                ],
            },
            {
                above: 0,
                loop: [
                    { do: 'walk', t: 1.54, speed: 2.97 },
                    { do: 'warn', t: 0.8 },
                    { do: 'waves', speed: 10.8, hold: 0.25 },
                    { do: 'stun', t: 1.9 },
                ],
            },
        ],
    },
    // Jardins v6 : trois phases. Ondes seules ; puis des Semeurs invoqués ; puis une volée de graines que l'on peut renvoyer.
    'gardien-v6': {
        name: 'Le Gardien-racine',
        hints: { warn: 'Il lève les bras : préparez-vous à sauter l’onde.' },
        phases: [
            {
                above: 4,
                loop: [
                    { do: 'walk', t: 2.2, speed: 2.2 },
                    { do: 'warn', t: 0.8 },
                    { do: 'waves', speed: 9, hold: 0.25 },
                    { do: 'stun', t: 2.2 },
                ],
            },
            {
                above: 2,
                loop: [
                    { do: 'walk', t: 1.8, speed: 2.6 },
                    { do: 'warn', t: 0.6 },
                    { do: 'summon', kind: 'semeur', count: 2 },
                    { do: 'warn', t: 0.8 },
                    { do: 'waves', speed: 10, hold: 0.25 },
                    { do: 'stun', t: 2 },
                ],
            },
            {
                above: 0,
                loop: [
                    { do: 'walk', t: 1.6, speed: 2.6 },
                    { do: 'warn', t: 0.7 },
                    { do: 'volley', count: 3, gap: 0.5 },
                    { do: 'warn', t: 0.7 },
                    { do: 'waves', speed: 9.6, hold: 0.25 },
                    { do: 'stun', t: 2.2 },
                ],
            },
        ],
    },
    // Marées : la Vanne-mère, machine de marée. Lames d'eau doublées au tempo ; puis des Pinceurs lâchés de ses vannes ;
    // puis des boulets en cloche, que l'on renvoie d'un coup de poing.
    'vanne-mere': {
        name: 'La Vanne-mère',
        hints: {
            waves: 'Sautez ses lames d’eau.',
            volley: 'Boulets ! Écartez-vous de leur ombre, ou renvoyez-les.',
            stun: 'Elle crache sa vapeur : frappez-la !',
        },
        phases: [
            {
                above: 5,
                loop: [
                    { do: 'walk', t: 2, speed: 2.4 },
                    { do: 'warn', t: 0.7 },
                    { do: 'waves', speed: 9.5, hold: 0.25 },
                    { do: 'warn', t: 0.55 },
                    { do: 'waves', speed: 9.5, hold: 0.25 },
                    { do: 'stun', t: 2.2 },
                ],
            },
            {
                // L'arène inondée : la Vanne ouvre ses vannes, on nage ou on se réfugie sur les gradins ; des Sauteurs
                // jaillissent de l'eau et des boulets tombent en cloche. Elle reste à demi immergée, frappable à la nage.
                above: 2,
                loop: [
                    { do: 'flood', water: ARENA_FLOOD, to: 2.6, speed: 2 },
                    { do: 'walk', t: 1.2, speed: 2.4 },
                    { do: 'warn', t: 0.7 },
                    { do: 'summon', kind: 'sauteur', count: 2 },
                    { do: 'warn', t: 0.7 },
                    { do: 'volley', count: 2, gap: 0.7, arc: true },
                    { do: 'stun', t: 2.8 },
                ],
            },
            {
                // Elle vide l'arène d'un coup, puis se bat au sec, plus vite, boulets et lames d'eau.
                above: 0,
                loop: [
                    { do: 'flood', water: ARENA_FLOOD, to: 0, speed: 2.2 },
                    { do: 'walk', t: 1.4, speed: 3 },
                    { do: 'warn', t: 0.6 },
                    { do: 'volley', count: 3, gap: 0.45 },
                    { do: 'warn', t: 0.6 },
                    { do: 'waves', speed: 10, hold: 0.25 },
                    { do: 'stun', t: 2.2 },
                ],
            },
        ],
    },
    // Orage : le Cœur de l'orage. Ondes de foudre ; puis il recule et tire des salves droites ; puis ondes doublées
    // et éclats de glace en cloche.
    'coeur-orage': {
        name: 'Le Cœur de l’orage',
        hints: { waves: 'Sautez par-dessus la foudre qui court au sol.', stun: 'Il s’éteint un instant : frappez !' },
        phases: [
            {
                above: 5,
                loop: [
                    { do: 'walk', t: 2, speed: 2.2 },
                    { do: 'warn', t: 0.7 },
                    { do: 'waves', speed: 10, hold: 0.25 },
                    { do: 'stun', t: 2.1 },
                ],
            },
            {
                above: 2,
                loop: [
                    { do: 'walk', t: 1.2, speed: 2.6 },
                    { do: 'warn', t: 0.6 },
                    { do: 'volley', count: 4, gap: 0.4 },
                    { do: 'warn', t: 0.6 },
                    { do: 'waves', speed: 11, hold: 0.25 },
                    { do: 'stun', t: 2 },
                ],
            },
            {
                // Il s'élève au-dessus de l'arène et tire droit sur Sile : on ne l'atteint qu'en renvoyant ses tirs.
                // Puis il retombe, frappe le sol (foudre au sol à sauter) et reste étourdi : la fenêtre au poing.
                above: 0,
                loop: [
                    { do: 'rise', to: 3.2, speed: 3 },
                    { do: 'warn', t: 0.6 },
                    { do: 'volley', count: 3, gap: 0.7, aim: true },
                    { do: 'warn', t: 0.5 },
                    { do: 'volley', count: 3, gap: 0.7, aim: true },
                    { do: 'rise', to: 0, speed: 6 },
                    { do: 'warn', t: 0.5 },
                    { do: 'waves', speed: 10.5, hold: 0.2 },
                    { do: 'stun', t: 2.2 },
                ],
            },
        ],
    },
};

export const BOSS_SCRIPTS: Readonly<Record<string, BossScript>> = SCRIPTS;
// Enregistre (ou remplace) le script d'un boss : c'est ainsi qu'un nouveau boss s'ajoute, et que les tests en fabriquent.
export function defineBossScript(key: string, script: BossScript) {
    SCRIPTS[key] = script;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const arenaOf = (foe: Foe) => foe.arena ?? { from: foe.originX - 8, to: foe.originX + 8 };

function fireWaves(foe: Foe, speed: number, hooks: FoeHooks) {
    for (const direction of [-1, 1])
        hooks.shoot({
            kind: 'wave',
            x: foe.x + direction * 1.5,
            y: foe.y + BOSS.wave.h / 2,
            vx: direction * speed,
            vy: 0,
            w: BOSS.wave.w,
            h: BOSS.wave.h,
            life: BOSS.wave.life,
            solid: true,
        });
    hooks.emit('boss-slam', { x: foe.x, y: foe.y });
}

// Ce qui se passe une seule fois, à l'entrée d'une étape.
function enter(state: FoeState, foe: Foe, step: BossStep, hooks: FoeHooks) {
    foe.phase = POSE[step.do];
    foe.entered = true;
    foe.sub = 0;
    if (step.do === 'warn') hooks.emit('telegraph', { x: foe.x, y: foe.y + 2.2, kind: foe.kind });
    else if (step.do === 'waves') fireWaves(foe, step.speed, hooks);
    else if (step.do === 'move') foe.vx = foe.x;
    else if (step.do === 'summon') summon(foe, step, hooks);
    else if (step.do === 'flood') hooks.emit('boss-flood', { x: foe.x, y: foe.y, id: step.water });
    foe.facing = state.player.x < foe.x ? -1 : 1;
}

function summon(foe: Foe, step: Extract<BossStep, { do: 'summon' }>, hooks: FoeHooks) {
    hooks.emit('telegraph', { x: foe.x, y: foe.y + 2.2, kind: foe.kind });
    if (!hooks.spawn) return;
    for (let index = 0; index < step.count; index++) {
        foe.spawned = (foe.spawned ?? 0) + 1;
        hooks.spawn({
            id: `${foe.id}-s${foe.spawned}`,
            kind: step.kind,
            x: foe.x + (index % 2 === 0 ? -1 : 1) * (3 + index),
            y: foe.y,
            patrol: step.kind === 'bourdon' ? 1.5 : 0,
        });
    }
}

type Of<K extends BossStep['do']> = Extract<BossStep, { do: K }>;
type Ctx = { state: FoeState; foe: Foe; dt: number; hooks: FoeHooks };

const faceTarget = ({ state, foe }: Ctx) => {
    foe.facing = state.player.x < foe.x ? -1 : 1;
};

function runWalk(ctx: Ctx, step: Of<'walk'>) {
    const { foe, dt } = ctx;
    faceTarget(ctx);
    const arena = arenaOf(foe);
    foe.x = clamp(foe.x + foe.facing * step.speed * dt, arena.from, arena.to);
    return foe.t >= step.t;
}

const AIM_SLOPE = 0.42;

// Vitesse d'un tir droit de `speed` m/s vers un point à (dx, dy).
function aimAt(dx: number, dy: number, speed: number) {
    const length = Math.hypot(dx, dy) || 1;
    return { vx: (dx / length) * speed, vy: (dy / length) * speed };
}

function runRise({ foe, dt }: Ctx, step: Of<'rise'>) {
    const target = foe.baseY + step.to;
    const delta = target - foe.y;
    const move = step.speed * dt;
    foe.y = Math.abs(delta) <= move ? target : foe.y + Math.sign(delta) * move;
    return foe.y === target;
}

function runVolley(ctx: Ctx, step: Of<'volley'>) {
    const { state, foe, hooks } = ctx;
    const due = Math.min(Math.floor(foe.t / step.gap) + 1, step.count);
    while (foe.sub < due) {
        foe.sub++;
        const dx = state.player.x - foe.x;
        const y = foe.y + 1.6;
        // Visé vers le bas du corps, avec une pente bornée : le tir arrive de face, à hauteur de poing, jamais sur la tête.
        const aim = aimAt(dx, Math.max(state.player.y + 0.7 - y, -AIM_SLOPE * Math.abs(dx)), 7.5);
        hooks.shoot({
            kind: step.arc ? 'ice' : 'seed',
            x: foe.x + Math.sign(dx || 1) * 1.2,
            y,
            vx: step.arc ? clamp(dx / 0.82, -9, 9) : step.aim ? aim.vx : Math.sign(dx || 1) * 7.5,
            vy: step.arc ? 9 : step.aim ? aim.vy : 0,
            w: 0.42,
            h: 0.42,
            life: 3.5,
            solid: false,
            ...(step.arc ? { gravity: 22 } : {}),
        });
    }
    return foe.t >= step.gap * step.count;
}

function runMove({ foe }: Ctx, step: Of<'move'>) {
    const arena = arenaOf(foe);
    const from = foe.vx ?? foe.x;
    foe.x = clamp(from + (step.to - from) * Math.min(1, foe.t / step.t), arena.from, arena.to);
    return foe.t >= step.t;
}

function runFlood(ctx: Ctx, step: Of<'flood'>) {
    const { state, foe, dt, hooks } = ctx;
    faceTarget(ctx);
    const water = state.level?.waters?.find((item) => item.id === step.water);
    if (!water) return true;
    water.rest ??= water.h;
    const delta = step.to - water.h;
    const move = step.speed * dt;
    water.h = Math.abs(delta) <= move ? step.to : water.h + Math.sign(delta) * move;
    if (water.h !== step.to) return false;
    // L'eau retirée, les créatures qu'elle portait n'ont plus où vivre.
    if (step.to <= 0 && delta !== 0) hooks.dismiss?.(foe.id);
    return true;
}

// Une étape par image : rend vrai quand elle est terminée.
function run(state: FoeState, foe: Foe, step: BossStep, dt: number, hooks: FoeHooks): boolean {
    const ctx: Ctx = { state, foe, dt, hooks };
    switch (step.do) {
        case 'walk':
            return runWalk(ctx, step);
        case 'warn':
            faceTarget(ctx);
            return foe.t >= step.t;
        case 'waves':
            return foe.t >= (step.hold ?? 0.25);
        case 'volley':
            return runVolley(ctx, step);
        case 'summon':
            return foe.t >= 0.8;
        case 'move':
            return runMove(ctx, step);
        case 'stun':
            return foe.t >= step.t;
        case 'flood':
            return runFlood(ctx, step);
        case 'rise':
            return runRise(ctx, step);
    }
}

function phaseIndex(script: BossScript, foe: Foe) {
    const index = script.phases.findIndex((phase) => foe.hp > phase.above);
    return index < 0 ? script.phases.length - 1 : index;
}

// Une phase ne change qu'au début d'une boucle : un coup qui franchit un seuil pendant l'étourdissement ne le coupe pas.
function activePhase(script: BossScript, foe: Foe) {
    const wanted = phaseIndex(script, foe);
    const old = script.phases[foe.scriptPhase];
    if (!old || foe.step % Math.max(1, old.loop.length) === 0) return wanted;
    return foe.scriptPhase;
}

// Une pose imposée de l'extérieur (essais, mise au point) : l'interpréteur reprend à l'étape qui lui correspond.
function adopt(script: BossScript, foe: Foe) {
    const index = phaseIndex(script, foe);
    foe.scriptPhase = index;
    foe.step = Math.max(
        0,
        (script.phases[index]?.loop ?? []).findIndex((step) => POSE[step.do] === foe.phase)
    );
    foe.entered = true;
}

// Réveil (le joueur entre dans l'arène) puis boucle d'étapes de la phase courante.
export function thinkScripted(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks, script: BossScript) {
    if (foe.phase === 'idle') {
        if (Math.abs(state.player.x - foe.x) >= BOSS.wake) return;
        foe.phase = 'walk';
        foe.step = 0;
        foe.t = 0;
        foe.entered = false;
        // -2 : réveillé normalement (pas une pose imposée de l'extérieur, que `adopt` reconnaît à -1).
        foe.scriptPhase = -2;
        hooks.emit('boss-start', { x: foe.x });
        return;
    }
    if (foe.scriptPhase === -1 && !foe.entered) adopt(script, foe);
    const current = activePhase(script, foe);
    if (current !== foe.scriptPhase) {
        foe.scriptPhase = current;
        foe.step = 0;
        foe.t = 0;
        foe.entered = false;
    }
    const loop = script.phases[current]?.loop ?? [];
    const step = loop[foe.step % Math.max(1, loop.length)];
    if (!step) return;
    foe.t += dt;
    if (!foe.entered) enter(state, foe, step, hooks);
    if (run(state, foe, step, dt, hooks)) {
        foe.step++;
        foe.t = 0;
        foe.entered = false;
        const next = loop[foe.step % loop.length];
        if (next) enter(state, foe, next, hooks);
    }
}

// Nom et consigne de la barre de vie, d'après l'étape que le boss joue en ce moment.
export function bossLabel(foe: Foe): { name: string; hint: string } {
    const script = BOSS_SCRIPTS[foe.script ?? foe.kind] ?? BOSS_SCRIPTS['gardien'];
    const loop = script?.phases[Math.max(0, foe.scriptPhase)]?.loop ?? [];
    const step = loop[foe.step % Math.max(1, loop.length)];
    const kind: BossStep['do'] = foe.phase === 'stun' ? 'stun' : (step?.do ?? 'walk');
    return { name: script?.name ?? 'Le Gardien-racine', hint: script?.hints?.[kind] ?? DEFAULT_HINTS[kind] };
}
