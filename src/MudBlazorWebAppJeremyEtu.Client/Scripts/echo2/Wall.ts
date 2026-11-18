// Brin au mur, d'après Super Mario Odyssey : glissade à gravité réduite sur un mur assez haut, saut au mur avec
// sa propre gravité et commandes bloquées un instant ; accroche aux rebords dans une fenêtre de hauteur, face au mur,
// déplacement le long du rebord, montée, saut vers le haut ou lâcher.

import { contacts, hangFree, HANG_DROP, ledgeOf, topOf } from './Collide.ts';
import { setMode, stick } from './Ground.ts';
import type { Room } from './Room.ts';
import { launchSpeed, type Tuning } from './Tuning.ts';
import { RADIUS, type Contact, type Intent, type State } from './Types.ts';

const DEG = Math.PI / 180;

const into = (c: Contact, intent: Intent) => -(c.nx * intent.moveX + c.nz * intent.moveZ);
const facing = (c: Contact, s: State) => -(c.nx * Math.sin(s.yaw) + c.nz * Math.cos(s.yaw));

/** Saut au mur, si Brin touche un mur assez haut ; renvoie vrai s'il a sauté. */
export function wallJump(s: State, t: Tuning): boolean {
    const c = s.wall;
    if (s.buffer <= 0 || !c || topOf(c) - s.y < t.wallMinHeight) return false;
    s.vy = t.wallJumpPower;
    s.gravity = t.wallJumpGravity;
    s.rising = false;
    s.holdLeft = 0;
    s.vx = c.nx * t.wallJumpPush;
    s.vz = c.nz * t.wallJumpPush;
    s.airCap = Math.max(t.airSpeedMin, t.wallJumpPush);
    s.yaw = Math.atan2(c.nx, c.nz);
    s.wallLock = t.wallJumpLock;
    s.jump = 'wall';
    s.wall = null;
    s.buffer = 0;
    s.chain = 0;
    setMode(s, 'air');
    s.events.push('wallJump');
    return true;
}

/** En l'air : mur touché, glissade si on pousse contre lui en descendant, puis accroche à un rebord. */
export function wallContact(s: State, room: Room, intent: Intent, t: Tuning): void {
    const found = contacts(s, room, intent.moveX, intent.moveZ).filter((c) => topOf(c) - s.y >= 0.3);
    const wall = found[0] ?? null;
    s.wall = wall;
    // Odyssey : on glisse sur un mur assez haut, poussé à moins de 60° de sa normale.
    const pushing = wall !== null && topOf(wall) - s.y >= t.wallMinHeight && into(wall, intent) > 0.5;
    if ((s.mode === 'air' || s.mode === 'glide') && pushing && s.vy <= 0) setMode(s, 'wall');
    else if (s.mode === 'wall' && (!pushing || s.vy > 0)) setMode(s, 'air');
    if (s.mode === 'wall' && wall) s.yaw = Math.atan2(-wall.nx, -wall.nz);
    tryGrab(s, room, intent, t, found);
}

function tryGrab(s: State, room: Room, intent: Intent, t: Tuning, found: Contact[]): void {
    if (s.vy > 0 || s.grabCooldown > 0 || s.mode === 'pound' || s.mode === 'dive') return;
    const cone = Math.cos(t.ledgeAngle * DEG);
    for (const c of found) {
        if ((into(c, intent) >= cone || facing(c, s) >= cone) && ledgeOf(s, room, t, c)) {
            grab(s, c);
            return;
        }
    }
}

function grab(s: State, c: Contact): void {
    s.wall = c;
    s.yaw = Math.atan2(-c.nx, -c.nz);
    s.y = topOf(c) - HANG_DROP;
    s.vx = s.vy = s.vz = 0;
    s.rising = false;
    s.jump = 'none';
    s.chain = 0;
    setMode(s, 'hang');
    s.events.push('grab');
}

/** Le long du rebord : on reste tant que le centre de Brin est au-dessus du rebord et que le corps est libre. */
function shimmy(s: State, room: Room, c: Contact, along: number, t: Tuning, dt: number): void {
    const tx = -c.nz;
    const tz = c.nx;
    const x = s.x + tx * along * t.shimmySpeed * dt;
    const z = s.z + tz * along * t.shimmySpeed * dt;
    const onX = tx !== 0;
    const lo = onX ? c.solid.x : c.solid.z;
    const hi = onX ? c.solid.x + c.solid.w : c.solid.z + c.solid.d;
    const centre = onX ? x : z;
    if (centre < lo || centre > hi || !hangFree(room, x, z, c)) return;
    s.x = x;
    s.z = z;
}

/** Suspendu ou en train de monter ; renvoie vrai si Brin y est encore. */
export function ledgeStep(s: State, room: Room, intent: Intent, t: Tuning, dt: number): boolean {
    const c = s.wall;
    s.vx = s.vy = s.vz = 0;
    if (!c) {
        setMode(s, 'air');
        return false;
    }
    if (s.mode === 'climb') {
        if (s.modeTime < t.climbTime) return true;
        s.y = topOf(c);
        s.x -= c.nx * (RADIUS * 2 + 0.05);
        s.z -= c.nz * (RADIUS * 2 + 0.05);
        s.wall = null;
        setMode(s, 'ground');
        s.events.push('climb');
        return false;
    }
    const push = into(c, intent);
    if (s.buffer > 0) {
        // Saut depuis le rebord : vers le haut, assez pour retomber dessus en avançant.
        s.vy = launchSpeed(t.gravity, HANG_DROP + 0.6);
        s.gravity = t.gravity;
        s.vx = -c.nx * 1.6;
        s.vz = -c.nz * 1.6;
        s.airCap = t.airSpeedMin;
        s.jump = 'ledge';
        s.buffer = 0;
        s.grabCooldown = 0.25;
        s.wall = null;
        setMode(s, 'air');
        s.events.push('jump');
        return false;
    }
    if (push > 0.5 && s.modeTime > 0.12) {
        setMode(s, 'climb');
        return true;
    }
    if (push < -0.5 || intent.crouchPressed) {
        s.grabCooldown = 0.3;
        s.wall = null;
        setMode(s, 'air');
        return false;
    }
    const { r } = stick(intent);
    const along = r > 0.3 ? -c.nz * intent.moveX + c.nx * intent.moveZ : 0;
    if (Math.abs(along) > 0.3) shimmy(s, room, c, along, t, dt);
    return true;
}
