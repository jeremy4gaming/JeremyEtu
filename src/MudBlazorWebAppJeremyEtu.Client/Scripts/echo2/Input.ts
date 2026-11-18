// Clavier, souris et manette, sur les conventions des grands jeux de plateforme 3D :
// - manette : stick gauche pour courir, stick droit pour la caméra, bouton du bas (A, Croix) pour sauter,
//   gâchettes (LT/RT, L2/R2) pour s'accroupir comme ZL/ZR dans Odyssey, boutons de gauche et du haut (X/Y,
//   Carré/Triangle) pour frapper, LB / L1 pour recentrer la caméra, Start pour la pause, Select pour recommencer ;
// - clavier et souris : ZQSD / WASD pour courir (touches lues par position physique), la souris oriente la caméra
//   une fois capturée par un clic, Espace saute, Maj ou E accroupit, clic gauche, J ou X frappe ; flèches pour la
//   caméra sans souris, C recentre, Échap ou P met en pause, R recommence le coin.

const FORWARD = new Set(['KeyW']);
const BACK = new Set(['KeyS']);
const LEFT = new Set(['KeyA']);
const RIGHT = new Set(['KeyD']);
const CAM_LEFT = new Set(['ArrowLeft']);
const CAM_RIGHT = new Set(['ArrowRight']);
const CAM_UP = new Set(['ArrowUp']);
const CAM_DOWN = new Set(['ArrowDown']);
const JUMP = new Set(['Space', 'KeyK']);
const ATTACK = new Set(['KeyJ', 'KeyX']);
const CROUCH = new Set(['ShiftLeft', 'ShiftRight', 'KeyE']);
const RECENTER = new Set(['KeyC']);
const PAUSE = new Set(['Escape', 'KeyP']);
const RESTART = new Set(['KeyR']);
const GAME_KEYS = new Set([
    ...FORWARD,
    ...BACK,
    ...LEFT,
    ...RIGHT,
    ...CAM_LEFT,
    ...CAM_RIGHT,
    ...CAM_UP,
    ...CAM_DOWN,
    ...JUMP,
    ...ATTACK,
    ...CROUCH,
    ...RECENTER,
    ...PAUSE,
    ...RESTART,
]);
// Manette (disposition standard) : 0 bas, 2 gauche, 3 haut, 4 LB/L1, 6 LT/L2, 7 RT/R2, 8 Select, 9 Start.
const PAD_JUMP = 0;
const PAD_ATTACK = [2, 3];
const PAD_CROUCH = [6, 7];
const PAD_RECENTER = [4];
const PAD_PAUSE = 9;
const PAD_RESTART = 8;
const DEAD_ZONE = 0.2;

export type Rumble = 'land' | 'hit' | 'wall';
const RUMBLES: Record<Rumble, { duration: number; strongMagnitude: number; weakMagnitude: number }> = {
    land: { duration: 70, strongMagnitude: 0.45, weakMagnitude: 0.2 },
    hit: { duration: 90, strongMagnitude: 0.6, weakMagnitude: 0.5 },
    wall: { duration: 40, strongMagnitude: 0.1, weakMagnitude: 0.35 },
};

/** Ce que veut le joueur à cet instant, dans le repère de l'écran (y vers le haut / vers l'avant). */
export interface Frame {
    moveX: number;
    moveY: number;
    camX: number;
    camY: number;
    mouseX: number;
    mouseY: number;
    jumpPressed: boolean;
    jumpHeld: boolean;
    attackPressed: boolean;
    crouchPressed: boolean;
    crouchHeld: boolean;
    recenter: boolean;
    pause: boolean;
    restart: boolean;
}

export interface Controls {
    /** Lit la manette (une fois par image). */
    poll(): void;
    /** État du moment ; les appuis ponctuels et le mouvement de la souris ne sont rendus qu'une fois. */
    take(): Frame;
    rumble(kind: Rumble): void;
    readonly mouseCaptured: boolean;
    dispose(): void;
}

/** Stick en zone morte radiale, puis remis à l'échelle (petites inclinaisons = marche lente). */
export function radial(x: number, y: number, dead = DEAD_ZONE): { x: number; y: number } {
    const length = Math.hypot(x, y);
    if (length < dead) return { x: 0, y: 0 };
    const scaled = Math.min(1, (length - dead) / (1 - dead));
    return { x: (x / length) * scaled, y: (y / length) * scaled };
}

interface Pad {
    moveX: number;
    moveY: number;
    camX: number;
    camY: number;
    jump: boolean;
    attack: boolean;
    crouch: boolean;
    recenter: boolean;
    pause: boolean;
    restart: boolean;
}

/** Boutons dont on retient l'appui (passage de relâché à enfoncé). */
const EDGES = ['jump', 'attack', 'crouch', 'recenter', 'pause', 'restart'] as const;

const NO_PAD: Pad = {
    moveX: 0,
    moveY: 0,
    camX: 0,
    camY: 0,
    jump: false,
    attack: false,
    crouch: false,
    recenter: false,
    pause: false,
    restart: false,
};

/** Une gâchette compte comme enfoncée à mi-course, même si la manette ne la déclare pas « pressée ». */
const pulled = (gp: Gamepad, i: number) => Boolean(gp.buttons[i]?.pressed) || (gp.buttons[i]?.value ?? 0) > 0.5;

function readPad(gp: Gamepad): Pad {
    const button = (i: number) => pulled(gp, i);
    const move = radial(gp.axes[0] ?? 0, -(gp.axes[1] ?? 0));
    const cam = radial(gp.axes[2] ?? 0, -(gp.axes[3] ?? 0));
    const crossX = (button(15) ? 1 : 0) - (button(14) ? 1 : 0);
    const crossY = (button(12) ? 1 : 0) - (button(13) ? 1 : 0);
    return {
        moveX: crossX || move.x,
        moveY: crossY || move.y,
        camX: cam.x,
        camY: cam.y,
        jump: button(PAD_JUMP),
        attack: PAD_ATTACK.some(button),
        crouch: PAD_CROUCH.some(button),
        recenter: PAD_RECENTER.some(button),
        pause: button(PAD_PAUSE),
        restart: button(PAD_RESTART),
    };
}

export function createControls(target: Window, surface: HTMLElement): Controls {
    const held = new Set<string>();
    const pressed = { jump: false, attack: false, crouch: false, recenter: false, pause: false, restart: false };
    let pad: Pad = NO_PAD;
    let padWas: Pad = NO_PAD;
    let mouseX = 0;
    let mouseY = 0;
    let usingPad = false;
    let actuator: GamepadHapticActuator | null = null;

    const any = (keys: Set<string>) => [...keys].some((k) => held.has(k));
    /** Deux axes au clavier (diagonale ramenée à 1), sinon ceux de la manette. */
    const keyAxes = (
        pos: Set<string>,
        neg: Set<string>,
        up: Set<string>,
        down: Set<string>,
        padX: number,
        padY: number
    ) => {
        const x = (any(pos) ? 1 : 0) - (any(neg) ? 1 : 0);
        const y = (any(up) ? 1 : 0) - (any(down) ? 1 : 0);
        if (!x && !y) return { x: padX, y: padY };
        const length = Math.hypot(x, y);
        return { x: x / length, y: y / length };
    };
    const captured = () => document.pointerLockElement === surface;

    const keydown = (event: KeyboardEvent) => {
        if (!GAME_KEYS.has(event.code) || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        if (!event.repeat) {
            if (JUMP.has(event.code)) pressed.jump = true;
            if (ATTACK.has(event.code)) pressed.attack = true;
            if (CROUCH.has(event.code)) pressed.crouch = true;
            if (RECENTER.has(event.code)) pressed.recenter = true;
            if (PAUSE.has(event.code)) pressed.pause = true;
            if (RESTART.has(event.code)) pressed.restart = true;
        }
        held.add(event.code);
        usingPad = false;
    };
    const keyup = (event: KeyboardEvent) => held.delete(event.code);
    const blur = () => held.clear();
    // Caméra à la souris, de deux façons : souris capturée (premier clic gauche), ou bouton gardé en glissant (gauche
    // ou droit). La seconde marche même quand le navigateur refuse la capture (il peut le faire, par exemple juste
    // après Échap) : on n'est jamais privé de caméra.
    let dragging = false;
    const mousedown = (event: MouseEvent) => {
        if (event.button !== 0 && event.button !== 2) return;
        usingPad = false;
        dragging = true;
        if (event.button !== 0) return;
        // Premier clic : capture la souris pour la caméra ; ensuite, le clic gauche frappe.
        if (!captured()) {
            const request = surface.requestPointerLock?.() as Promise<void> | undefined;
            void request?.catch(() => undefined);
            return;
        }
        pressed.attack = true;
    };
    const mouseup = () => {
        dragging = false;
    };
    const mousemove = (event: MouseEvent) => {
        if (!captured() && !(dragging && event.buttons !== 0)) return;
        mouseX += event.movementX;
        mouseY += event.movementY;
    };
    const contextmenu = (event: Event) => event.preventDefault(); // clic droit : glisser pour tourner la caméra
    target.addEventListener('keydown', keydown);
    target.addEventListener('keyup', keyup);
    target.addEventListener('blur', blur);
    surface.addEventListener('mousedown', mousedown);
    surface.addEventListener('contextmenu', contextmenu);
    target.addEventListener('mouseup', mouseup);
    target.addEventListener('mousemove', mousemove);

    return {
        get mouseCaptured() {
            return captured();
        },
        poll() {
            const gamepads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
            const gp = [...gamepads].find((g) => g?.connected);
            padWas = pad;
            pad = gp ? readPad(gp) : NO_PAD;
            actuator = gp?.vibrationActuator ?? null;
            for (const key of EDGES) if (pad[key] && !padWas[key]) pressed[key] = true;
            if (pad.moveX || pad.moveY || pad.camX || pad.camY || pad.jump || pad.attack) usingPad = true;
        },
        take() {
            const move = keyAxes(RIGHT, LEFT, FORWARD, BACK, pad.moveX, pad.moveY);
            const cam = keyAxes(CAM_RIGHT, CAM_LEFT, CAM_UP, CAM_DOWN, pad.camX, pad.camY);
            const frame: Frame = {
                moveX: move.x,
                moveY: move.y,
                camX: cam.x,
                camY: cam.y,
                mouseX,
                mouseY,
                jumpPressed: pressed.jump,
                jumpHeld: any(JUMP) || pad.jump,
                attackPressed: pressed.attack,
                crouchPressed: pressed.crouch,
                crouchHeld: any(CROUCH) || pad.crouch,
                recenter: pressed.recenter,
                pause: pressed.pause,
                restart: pressed.restart,
            };
            mouseX = 0;
            mouseY = 0;
            pressed.jump = pressed.attack = pressed.crouch = pressed.recenter = pressed.pause = pressed.restart = false;
            return frame;
        },
        rumble(kind) {
            if (!usingPad || !actuator) return;
            void actuator.playEffect('dual-rumble', RUMBLES[kind]).catch(() => undefined);
        },
        dispose() {
            target.removeEventListener('keydown', keydown);
            target.removeEventListener('keyup', keyup);
            target.removeEventListener('blur', blur);
            surface.removeEventListener('mousedown', mousedown);
            surface.removeEventListener('contextmenu', contextmenu);
            target.removeEventListener('mouseup', mouseup);
            target.removeEventListener('mousemove', mousemove);
            if (captured()) document.exitPointerLock();
        },
    };
}
