import { box, emit, overlap } from './Core.ts';
import { DOOR_COOLDOWN } from './Tuning.ts';
import type { Door, Intent, Room, SimState } from './Types.ts';

// Salles secrètes : des pièces construites avec les mêmes briques, loin à droite de la fin du niveau.
// Presser Haut devant une porte, au sol, emmène à sa porte jumelle (`to`). Mourir dans une salle ramène à la porte d'entrée.
export { DOOR_COOLDOWN };

export const roomAt = (state: SimState, x: number): Room | undefined =>
    (state.level.rooms ?? []).find((room) => x >= room.from && x <= room.to);

// Bornes en x où le joueur peut se tenir : le niveau, ou la salle où il se trouve.
export function xBounds(state: SimState): [number, number] {
    const room = state.room ? state.level.rooms?.find((item) => item.id === state.room) : undefined;
    if (room) return [room.from, room.to];
    return [-5, state.level.kind === 'hub' ? state.level.length - 3 : state.level.length + 2];
}

function travel(state: SimState, from: Door, to: Door) {
    const player = state.player;
    const entering = roomAt(state, to.x + to.w / 2);
    // On retient d'où l'on vient pour y revenir en cas de mort dans la salle.
    if (entering && !state.room) state.roomReturn = { x: from.x + from.w / 2, y: from.y };
    player.x = to.x + to.w / 2;
    player.y = to.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.hang = null;
    player.swing = null;
    state.room = entering ? entering.id : null;
    if (!entering) state.roomReturn = null;
    state.previous.x = player.x;
    state.previous.y = player.y;
    state.doorTimer = DOOR_COOLDOWN;
    emit(state, 'door', { x: player.x, y: player.y, id: to.id });
}

export function updateDoors(state: SimState, intent: Intent, dt: number) {
    state.doorTimer = Math.max(0, state.doorTimer - dt);
    const doors = state.level.doors ?? [];
    if (!doors.length || state.doorTimer > 0 || !state.player.grounded || (intent.y ?? 0) > -0.6) return;
    const body = box(state.player);
    for (const door of doors) {
        if (!overlap(body, door)) continue;
        const twin = doors.find((item) => item.id === door.to);
        if (twin) travel(state, door, twin);
        return;
    }
}
