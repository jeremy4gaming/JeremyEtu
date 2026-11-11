import { gardens } from './Gardens.ts';
import type { AuthoredLevel } from './Types.ts';

// L'histoire reprend l'orée et les terrasses des jardins, jusqu'à 150 m : sans porte ni poursuite,
// sans ennemis au-delà de 142 m, avec trois souvenirs propres.
export function story(): AuthoredLevel {
    const result = gardens();
    result.length = 150;
    result.gates = [];
    result.switches = [];
    result.chases = [];
    result.enemies = result.enemies.filter((foe) => foe.x < 142);
    result.pickups = result.pickups.filter((pickup) => pickup.kind !== 'memory');
    result.pickups.push(
        { id: 'story-a', x: 18, y: 1.1, kind: 'memory' },
        { id: 'story-b', x: 82, y: 1.8, kind: 'memory' },
        { id: 'story-c', x: 144, y: 6.95, kind: 'memory' }
    );
    result.events = [
        { x: 0, text: 'I · Le silence', hint: 'Les îles avaient oublié leur chanson.' },
        { x: 53, text: 'II · La rencontre', hint: 'Une note attendait dans un roseau de cuivre.' },
        { x: 111, text: 'III · Le réveil', hint: 'Il a suffi de répondre. Le phare vous attend.' },
    ];
    return result;
}
