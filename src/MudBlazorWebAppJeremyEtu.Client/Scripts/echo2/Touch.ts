// Commandes tactiles (téléphone, tablette) : joystick à gauche, qui apparaît là où le pouce se pose ; glisser dans la
// moitié droite de l'écran tourne la caméra ; boutons à droite : Sauter (tenir pour planer), Frapper, S'accroupir,
// Recentrer ; Pause en haut. Taille, opacité, sensibilité et côté (gaucher) se règlent dans le menu des commandes.
// Seuls les doigts et les stylets sont lus : la souris garde ses propres commandes.

import { joystick, type Bindings } from './Bindings.ts';
import type { TouchFrame, TouchSource } from './Input.ts';

/** Rayon du joystick à la taille 1 (pixels CSS). */
const STICK_RADIUS = 56;
/** Degrés de caméra par pixel glissé, à la sensibilité 1 (rapporté au réglage de la souris par le jeu). */
const CAM_SCALE = 1.4;

type Button = 'jump' | 'attack' | 'crouch' | 'recenter' | 'pause';
const BUTTONS: { id: Button; label: string }[] = [
    { id: 'jump', label: 'Sauter' },
    { id: 'attack', label: 'Frapper' },
    { id: 'crouch', label: 'Accroupi' },
    { id: 'recenter', label: 'Caméra' },
    { id: 'pause', label: 'Pause' },
];

export interface TouchControls extends TouchSource {
    /** Applique les réglages (affichage, taille, opacité, côté). */
    refresh(): void;
    /** Vrai si les commandes tactiles sont affichées. */
    readonly visible: boolean;
    dispose(): void;
}

export function createTouch(
    host: HTMLElement,
    bindings: Bindings,
    onVisible: (visible: boolean) => void
): TouchControls {
    const layer = document.createElement('div');
    layer.className = 'e2-touch';
    layer.hidden = true;
    layer.innerHTML = `
        <div class="e2-touch-stick" aria-hidden="true"><div class="e2-touch-base"><div class="e2-touch-knob"></div></div></div>
        <div class="e2-touch-cam" aria-hidden="true"></div>
        ${BUTTONS.map((b) => `<button type="button" class="e2-tb e2-tb-${b.id}" data-touch="${b.id}" aria-label="${b.label}">${b.label}</button>`).join('')}`;
    host.append(layer);
    const stickZone = layer.querySelector('.e2-touch-stick') as HTMLElement;
    const base = layer.querySelector('.e2-touch-base') as HTMLElement;
    const knob = layer.querySelector('.e2-touch-knob') as HTMLElement;
    const camZone = layer.querySelector('.e2-touch-cam') as HTMLElement;

    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    let touchSeen = coarse;
    let visible = false;

    const stick = { id: -1, cx: 0, cy: 0, x: 0, y: 0 };
    const cam = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
    const held = new Map<number, Button>();
    const pressed: TouchFrame['pressed'] = {};

    /** Garde le doigt même s'il sort de l'élément (sans échouer si le navigateur refuse la capture). */
    const capture = (el: Element, id: number) => {
        try {
            el.setPointerCapture(id);
        } catch {
            // pointeur déjà relâché : rien à capturer
        }
    };
    const isTouch = (e: PointerEvent) => e.pointerType === 'touch' || e.pointerType === 'pen';
    const radius = () => STICK_RADIUS * bindings.touch.size;

    const showStick = (on: boolean) => {
        base.classList.toggle('e2-touch-active', on);
        if (!on) knob.style.transform = '';
    };

    stickZone.addEventListener('pointerdown', (e) => {
        if (!isTouch(e) || stick.id >= 0) return;
        e.preventDefault();
        capture(stickZone, e.pointerId);
        const zone = stickZone.getBoundingClientRect();
        const r = radius();
        // Le joystick naît sous le pouce (sans dépasser du bord de l'écran).
        stick.id = e.pointerId;
        stick.cx = Math.min(zone.right - r, Math.max(zone.left + r, e.clientX));
        stick.cy = Math.min(zone.bottom - r, Math.max(zone.top + r, e.clientY));
        stick.x = stick.y = 0;
        base.style.left = `${stick.cx - zone.left}px`;
        base.style.top = `${stick.cy - zone.top}px`;
        showStick(true);
    });
    stickZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== stick.id) return;
        const r = radius();
        const dx = e.clientX - stick.cx;
        const dy = e.clientY - stick.cy;
        const v = joystick(dx, dy, r);
        stick.x = v.x;
        stick.y = v.y;
        const length = Math.hypot(dx, dy);
        const k = length > r ? r / length : 1;
        knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    });
    const stickUp = (e: PointerEvent) => {
        if (e.pointerId !== stick.id) return;
        stick.id = -1;
        stick.x = stick.y = 0;
        showStick(false);
    };
    stickZone.addEventListener('pointerup', stickUp);
    stickZone.addEventListener('pointercancel', stickUp);

    camZone.addEventListener('pointerdown', (e) => {
        if (!isTouch(e) || cam.id >= 0) return;
        e.preventDefault();
        capture(camZone, e.pointerId);
        Object.assign(cam, { id: e.pointerId, x: e.clientX, y: e.clientY });
    });
    camZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== cam.id) return;
        const k = CAM_SCALE * bindings.touch.sensitivity;
        cam.dx += (e.clientX - cam.x) * k;
        cam.dy += (e.clientY - cam.y) * k;
        cam.x = e.clientX;
        cam.y = e.clientY;
    });
    const camUp = (e: PointerEvent) => {
        if (e.pointerId === cam.id) cam.id = -1;
    };
    camZone.addEventListener('pointerup', camUp);
    camZone.addEventListener('pointercancel', camUp);

    for (const el of layer.querySelectorAll<HTMLButtonElement>('[data-touch]')) {
        const id = el.dataset['touch'] as Button;
        el.addEventListener('pointerdown', (e) => {
            if (!isTouch(e)) return;
            e.preventDefault();
            capture(el, e.pointerId);
            held.set(e.pointerId, id);
            pressed[id] = true;
            el.classList.add('e2-tb-down');
        });
        const up = (e: PointerEvent) => {
            if (held.get(e.pointerId) !== id) return;
            held.delete(e.pointerId);
            el.classList.remove('e2-tb-down');
        };
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    const apply = () => {
        const t = bindings.touch;
        const show = t.show === 'always' || (t.show === 'auto' && touchSeen);
        layer.style.setProperty('--e2-touch-size', String(t.size));
        layer.style.setProperty('--e2-touch-opacity', String(t.opacity));
        layer.classList.toggle('e2-touch-left', t.leftHanded);
        if (show !== visible) {
            visible = show;
            layer.hidden = !show;
            onVisible(show);
        }
    };
    // Un premier doigt sur l'écran (même sans « pointer: coarse », ex. ordinateur tactile) affiche les commandes.
    const firstTouch = (e: PointerEvent) => {
        if (!isTouch(e) || touchSeen) return;
        touchSeen = true;
        apply();
    };
    host.addEventListener('pointerdown', firstTouch, true);
    apply();

    return {
        get visible() {
            return visible;
        },
        refresh: apply,
        take() {
            const values = [...held.values()];
            const frame: TouchFrame = visible
                ? {
                      moveX: stick.x,
                      moveY: stick.y,
                      camDX: cam.dx,
                      camDY: cam.dy,
                      jumpHeld: values.includes('jump'),
                      crouchHeld: values.includes('crouch'),
                      pressed: { ...pressed },
                  }
                : { moveX: 0, moveY: 0, camDX: 0, camDY: 0, jumpHeld: false, crouchHeld: false, pressed: {} };
            cam.dx = cam.dy = 0;
            for (const key of Object.keys(pressed) as Button[]) delete pressed[key];
            return frame;
        },
        dispose() {
            host.removeEventListener('pointerdown', firstTouch, true);
            layer.remove();
        },
    };
}
