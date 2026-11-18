// Clavier, souris, manette et écran tactile. Les touches et boutons de chaque action viennent des attributions du
// joueur (Bindings.ts, réglées dans le menu des commandes). Conventions par défaut, celles des grands jeux de
// plateforme 3D :
// - manette : stick gauche (ou croix) pour courir, stick droit pour la caméra, bouton du bas pour sauter, gâchettes pour
//   s'accroupir, boutons de gauche et du haut pour frapper, LB / L1 pour recentrer, Start pause, Select recommencer ;
// - clavier et souris : ZQSD / WASD (position physique) pour courir, la souris oriente la caméra (capturée par un clic,
//   ou bouton gardé en glissant), Espace saute, Maj ou E accroupit, clic gauche ou J frappe ; flèches pour la caméra,
//   C recentre, Échap ou P met en pause, R recommence le coin ;
// - tactile : joystick à gauche, glisser à droite pour la caméra, boutons (Touch.ts).

import { keyMap, type Action, type Bindings } from './Bindings.ts';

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

/** Ce que rend la couche tactile à chaque image (appuis déjà détectés, glissé de caméra remis à zéro). */
export interface TouchFrame {
    moveX: number;
    moveY: number;
    camDX: number;
    camDY: number;
    jumpHeld: boolean;
    crouchHeld: boolean;
    pressed: Partial<Record<'jump' | 'attack' | 'crouch' | 'recenter' | 'pause', boolean>>;
}

export interface TouchSource {
    take(): TouchFrame;
}

export type Device = 'keyboard' | 'pad' | 'touch';

export interface Controls {
    /** Lit la manette (une fois par image). */
    poll(): void;
    /** État du moment ; les appuis ponctuels et le mouvement de la souris ne sont rendus qu'une fois. */
    take(): Frame;
    rumble(kind: Rumble): void;
    readonly mouseCaptured: boolean;
    /** Le dernier appareil utilisé (pour l'aide affichée). */
    readonly device: Device;
    /** Faux pendant que le menu est ouvert : le jeu ne reçoit plus rien. */
    enabled: boolean;
    /** À appeler après une modification des attributions. */
    refresh(): void;
    setTouch(source: TouchSource | null): void;
    dispose(): void;
}

/** Stick en zone morte radiale, puis remis à l'échelle (petites inclinaisons = marche lente). */
export function radial(x: number, y: number, dead = DEAD_ZONE): { x: number; y: number } {
    const length = Math.hypot(x, y);
    if (length < dead) return { x: 0, y: 0 };
    const scaled = Math.min(1, (length - dead) / (1 - dead));
    return { x: (x / length) * scaled, y: (y / length) * scaled };
}

/** Une gâchette compte comme enfoncée à mi-course, même si la manette ne la déclare pas « pressée ». */
export const pulled = (gp: Gamepad, i: number) => Boolean(gp.buttons[i]?.pressed) || (gp.buttons[i]?.value ?? 0) > 0.5;

/** La première manette branchée, s'il y en a une. */
export function firstPad(): Gamepad | null {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    return [...pads].find((g): g is Gamepad => !!g?.connected) ?? null;
}

const BUTTON_ACTIONS = ['jump', 'attack', 'crouch', 'recenter', 'pause', 'restart'] as const;
type ButtonAction = (typeof BUTTON_ACTIONS)[number];

interface Pad {
    moveX: number;
    moveY: number;
    camX: number;
    camY: number;
    buttons: Record<ButtonAction, boolean>;
}

const noButtons = (): Record<ButtonAction, boolean> => ({
    jump: false,
    attack: false,
    crouch: false,
    recenter: false,
    pause: false,
    restart: false,
});
const NO_PAD: Pad = { moveX: 0, moveY: 0, camX: 0, camY: 0, buttons: noButtons() };
const EMPTY_TOUCH: TouchFrame = {
    moveX: 0,
    moveY: 0,
    camDX: 0,
    camDY: 0,
    jumpHeld: false,
    crouchHeld: false,
    pressed: {},
};
const touched = (t: TouchFrame) =>
    t.moveX !== 0 ||
    t.moveY !== 0 ||
    t.camDX !== 0 ||
    t.camDY !== 0 ||
    t.jumpHeld ||
    Object.values(t.pressed).some(Boolean);

function readPad(gp: Gamepad, b: Bindings): Pad {
    const button = (i: number) => pulled(gp, i);
    const move = radial(gp.axes[0] ?? 0, -(gp.axes[1] ?? 0));
    const cam = radial(gp.axes[2] ?? 0, -(gp.axes[3] ?? 0));
    const crossX = (button(15) ? 1 : 0) - (button(14) ? 1 : 0);
    const crossY = (button(12) ? 1 : 0) - (button(13) ? 1 : 0);
    const buttons = noButtons();
    for (const a of BUTTON_ACTIONS) buttons[a] = b.pad[a].some((i) => i !== null && button(i));
    const sensitivity = b.gamepad.sensitivity;
    return {
        moveX: crossX || move.x,
        moveY: crossY || move.y,
        camX: cam.x * sensitivity,
        camY: cam.y * sensitivity * (b.gamepad.invertY ? -1 : 1),
        buttons,
    };
}

export function createControls(target: Window, surface: HTMLElement, bindings: Bindings): Controls {
    const held = new Set<string>();
    const pressed = noButtons();
    let keys = keyMap(bindings);
    let pad: Pad = NO_PAD;
    let padWas: Pad = NO_PAD;
    let mouseX = 0;
    let mouseY = 0;
    let device: Device = 'keyboard';
    let enabled = true;
    let touch: TouchSource | null = null;
    let actuator: GamepadHapticActuator | null = null;

    const isHeld = (action: Action) => bindings.keys[action].some((c) => c !== null && held.has(c));
    /** Deux axes au clavier (diagonale ramenée à 1), sinon ceux de la manette. */
    const keyAxes = (pos: Action, neg: Action, up: Action, down: Action, padX: number, padY: number) => {
        const x = (isHeld(pos) ? 1 : 0) - (isHeld(neg) ? 1 : 0);
        const y = (isHeld(up) ? 1 : 0) - (isHeld(down) ? 1 : 0);
        if (!x && !y) return { x: padX, y: padY };
        const length = Math.hypot(x, y);
        return { x: x / length, y: y / length };
    };
    const captured = () => document.pointerLockElement === surface;
    /** Appui ponctuel venu du clavier, de la souris, de la manette ou de l'écran tactile. */
    const tapped = (t: TouchFrame, a: ButtonAction) =>
        pressed[a] || (a !== 'restart' && t.pressed[a as keyof TouchFrame['pressed']] === true);
    const compose = (t: TouchFrame): Frame => {
        const move = keyAxes('right', 'left', 'forward', 'back', t.moveX || pad.moveX, t.moveY || pad.moveY);
        const cam = keyAxes('camRight', 'camLeft', 'camUp', 'camDown', pad.camX, pad.camY);
        return {
            moveX: move.x,
            moveY: move.y,
            camX: cam.x,
            camY: cam.y,
            mouseX: mouseX + t.camDX,
            mouseY: mouseY + t.camDY,
            jumpPressed: tapped(t, 'jump'),
            jumpHeld: isHeld('jump') || pad.buttons.jump || t.jumpHeld,
            attackPressed: tapped(t, 'attack'),
            crouchPressed: tapped(t, 'crouch'),
            crouchHeld: isHeld('crouch') || pad.buttons.crouch || t.crouchHeld,
            recenter: tapped(t, 'recenter'),
            pause: tapped(t, 'pause'),
            restart: tapped(t, 'restart'),
        };
    };

    /** Une touche (ou un bouton de souris) vient d'être enfoncée : appuis ponctuels des actions qui l'utilisent. */
    const press = (code: string) => {
        for (const action of keys.get(code) ?? [])
            if ((BUTTON_ACTIONS as readonly string[]).includes(action)) pressed[action as ButtonAction] = true;
    };

    const keydown = (event: KeyboardEvent) => {
        if (!enabled || !keys.has(event.code) || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        if (!event.repeat) press(event.code);
        held.add(event.code);
        device = 'keyboard';
    };
    const keyup = (event: KeyboardEvent) => held.delete(event.code);
    const blur = () => held.clear();

    // Caméra à la souris, de deux façons : souris capturée (premier clic gauche), ou bouton gardé en glissant (gauche
    // ou droit). La seconde marche même quand le navigateur refuse la capture (il peut le faire, par exemple juste
    // après Échap) : on n'est jamais privé de caméra.
    let dragging = false;
    const mousedown = (event: MouseEvent) => {
        if (!enabled) return;
        device = 'keyboard';
        dragging = event.button === 0 || event.button === 2;
        const code = `Mouse${event.button}`;
        // Premier clic gauche : capture la souris pour la caméra (ne frappe pas encore).
        if (event.button === 0 && !captured()) {
            const request = surface.requestPointerLock?.() as Promise<void> | undefined;
            void request?.catch(() => undefined);
            return;
        }
        if (keys.has(code)) {
            press(code);
            held.add(code);
        }
    };
    const mouseup = (event: MouseEvent) => {
        dragging = false;
        held.delete(`Mouse${event.button}`);
    };
    const mousemove = (event: MouseEvent) => {
        if (!enabled || (!captured() && !(dragging && event.buttons !== 0))) return;
        const sensitivity = bindings.mouse.sensitivity;
        mouseX += event.movementX * sensitivity;
        mouseY += event.movementY * sensitivity * (bindings.mouse.invertY ? -1 : 1);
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
        get device() {
            return device;
        },
        get enabled() {
            return enabled;
        },
        set enabled(value: boolean) {
            enabled = value;
            // Les boutons encore tenus en revenant au jeu (A pour « Fermer », Start) ne comptent pas comme un appui.
            const gp = firstPad();
            pad = value && gp ? readPad(gp, bindings) : NO_PAD;
            if (!value) {
                held.clear();
                Object.assign(pressed, noButtons());
                mouseX = mouseY = 0;
                dragging = false;
            }
        },
        refresh() {
            keys = keyMap(bindings);
            held.clear();
        },
        setTouch(source) {
            touch = source;
        },
        poll() {
            const gp = firstPad();
            padWas = pad;
            pad = gp && enabled ? readPad(gp, bindings) : NO_PAD;
            actuator = gp?.vibrationActuator ?? null;
            for (const a of BUTTON_ACTIONS) if (pad.buttons[a] && !padWas.buttons[a]) pressed[a] = true;
            if (pad.moveX || pad.moveY || pad.camX || pad.camY || Object.values(pad.buttons).some(Boolean))
                device = 'pad';
        },
        take() {
            const t = (enabled && touch?.take()) || EMPTY_TOUCH;
            if (touched(t)) device = 'touch';
            const frame = compose(t);
            mouseX = 0;
            mouseY = 0;
            Object.assign(pressed, noButtons());
            return frame;
        },
        rumble(kind) {
            if (device !== 'pad' || !actuator || !bindings.gamepad.vibration) return;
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
