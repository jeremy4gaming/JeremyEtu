import type { SimEvent } from '../Simulation.ts';
import { clearInput, notice } from './context.ts';
import type { GameContext, HubPortal } from './context.ts';
import { flashTiming, letterRow } from './hud.ts';
import { results } from './results.ts';

type EventHandler = (g: GameContext, event: SimEvent) => void;
type MusicEffect = Parameters<GameContext['music']['effect']>[0];

const MUSIC_EVENTS = [
    'jump',
    'wall-jump',
    'wall-run',
    'attack',
    'heavy',
    'charged',
    'enemy-hit',
    'guard',
    'shot-hit',
    'boss-hit',
    'boss-slam',
    'spring',
    'crumble',
    'pickup',
    'memory',
    'pound-land',
    'dash',
    'wisp',
];
const ATTACK_SOUND_EVENTS = ['attack', 'heavy', 'enemy-hit', 'shot-hit', 'boss-hit'];
const POUND_SOUND_EVENTS = ['pound-land', 'guard', 'boss-slam', 'crumble'];

function musicEffectFor(type: string): MusicEffect {
    if (ATTACK_SOUND_EVENTS.includes(type)) return 'attack';
    if (POUND_SOUND_EVENTS.includes(type)) return 'groundPound';
    return 'jump';
}

// Chaque type d'événement n'a qu'un seul gestionnaire, dans l'ordre d'origine : une table évite une chaîne de branches.
const EVENT_HANDLERS = new Map<string, EventHandler>([
    [
        'portal',
        (g, event) => {
            g.transition = { id: event.id ?? '', elapsed: 0 };
            clearInput(g);
            g.music.pause();
            g.root.dataset['transition'] = 'true';
            const portals: HubPortal[] = g.state.level.portals;
            g.$('.jg-transition strong').textContent = portals.find((item) => item.id === event.id)?.title ?? '';
        },
    ],
    [
        'chapter',
        (g, event) => {
            g.field('chapter').textContent = event.text ?? '';
            g.field('hint').textContent = event.hint ?? '';
        },
    ],
    [
        'memory',
        (g, event) => {
            g.music.stinger?.('memory');
            notice(g, `Souvenir retrouvé · ${event.count} / 3`);
        },
    ],
    ['letter', (g, event) => notice(g, `Lettre ${event.letter} · ${letterRow(g.state.letters)}`)],
    [
        'checkpoint',
        (g) => {
            g.music.stinger?.('checkpoint');
            notice(g, 'Jalon accordé · reprise ici en cas de chute.');
        },
    ],
    [
        'respawn',
        (g) => {
            if (g.state.level.autoRun) {
                g.music.seek(g.state.time);
                notice(g, 'La phrase reprend. Retrouvez le temps.');
            } else notice(g, 'La phrase vous attend. Reprenez au dernier jalon.');
            g.music.stinger?.('respawn');
        },
    ],
    [
        'timing',
        (g, event) => {
            if (event.perfect) flashTiming(g);
        },
    ],
    [
        'boss-start',
        (g) => {
            g.music.stinger?.('boss-start');
            notice(g, 'Le Gardien s’éveille. Il ne vacille qu’après avoir frappé le sol.');
        },
    ],
    [
        'boss-defeated',
        (g) => {
            g.music.stinger?.('boss-defeated');
            notice(g, 'Le Gardien s’effondre. L’arche est ouverte.');
        },
    ],
    ['stagger', (g) => notice(g, 'Étourdie : la Carapace s’ouvre à un coup rapide.')],
    ['switch', (g) => notice(g, 'Lanterne allumée : une porte s’ouvre, et quelque chose s’arme derrière.')],
    [
        'gate-open',
        (g) => {
            g.music.effect('memory', { melodic: !!g.state.level.autoRun });
            notice(g, 'Passage ouvert !');
        },
    ],
    [
        'cage-open',
        (g) => {
            g.music.effect('memory', { melodic: !!g.state.level.autoRun });
            notice(g, 'Cage ouverte : les lueurs sont libres. +450');
        },
    ],
    [
        'heart',
        (g) => {
            g.music.effect('memory', { melodic: !!g.state.level.autoRun });
            notice(g, 'Cœur retrouvé : +1 point de vie.');
        },
    ],
    ['finish', (g) => results(g)],
]);

export function eventFeedback(g: GameContext, event: SimEvent) {
    g.view?.effect(event, g.state.player);
    EVENT_HANDLERS.get(event.type)?.(g, event);
    if (MUSIC_EVENTS.includes(event.type))
        g.music.effect(musicEffectFor(event.type), { melodic: !!g.state.level.autoRun });
}
