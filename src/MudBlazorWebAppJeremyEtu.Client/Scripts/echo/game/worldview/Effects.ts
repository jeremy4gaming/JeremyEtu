import type { SimEvent } from '../Simulation.ts';
import type { World } from './Build.ts';
import type { ViewState } from './Types.ts';

export function applyEventFeedback(world: World, view: ViewState, event: SimEvent) {
    const x = event.x ?? 0;
    const y = event.y ?? 0;
    if (event.type === 'enemy-hit') {
        world.glow.position.set(x, y + 0.8, 4.6);
        view.hitAge = 0;
        view.shake = Math.max(view.shake, event.heavy ? 0.7 : 0.25);
    } else if (event.type === 'shockwave') {
        world.wave.position.set(x, y + 0.15, 4.9);
        view.waveAge = 0;
        view.waveRadius = event.radius ?? 0;
        view.shake = Math.max(view.shake, 0.6);
    } else if (event.type === 'hurt') {
        view.shake = Math.max(view.shake, 0.4);
        world.heroActor?.hurt();
    } else if (event.type === 'guard') {
        world.glow.position.set(x, y, 4.6);
        view.hitAge = 0;
    } else if (event.type === 'boss-hit') {
        world.glow.position.set(x, y, 4.6);
        view.hitAge = 0;
        view.shake = Math.max(view.shake, 0.6);
    } else if (event.type === 'boss-slam') {
        world.wave.position.set(x, y + 0.15, 4.9);
        view.waveAge = 0;
        view.waveRadius = 6;
        view.shake = Math.max(view.shake, 1);
    }
}
