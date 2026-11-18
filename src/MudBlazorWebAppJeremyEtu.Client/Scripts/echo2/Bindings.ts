// Les commandes de Brin, réattribuables : clavier et souris, manette, écran tactile. Logique pure (aucun accès au DOM) :
// attributions par défaut, réattribution sans doublon, sauvegarde, et noms lisibles des touches et des boutons.
//
// Clavier : les touches sont lues par position physique (`KeyboardEvent.code`) : « KeyW » est Z sur un clavier AZERTY,
// W sur un QWERTY. Les boutons de la souris s'écrivent « Mouse0 » (gauche), « Mouse1 » (milieu), « Mouse2 » (droit).
// Manette : disposition standard du navigateur (0 bas, 1 droite, 2 gauche, 3 haut, 4/5 LB/RB, 6/7 LT/RT, 8 Select,
// 9 Start, 10/11 clic des sticks). Les sticks et la croix directionnelle restent dédiés à la course et à la caméra.

export type Action =
    | 'forward'
    | 'back'
    | 'left'
    | 'right'
    | 'camLeft'
    | 'camRight'
    | 'camUp'
    | 'camDown'
    | 'jump'
    | 'attack'
    | 'crouch'
    | 'recenter'
    | 'pause'
    | 'restart';

export interface ActionInfo {
    id: Action;
    label: string;
    group: 'Déplacement' | 'Caméra' | 'Actions' | 'Jeu';
    /** Faisable à la manette par un bouton (la course et la caméra y sont aux sticks). */
    pad: boolean;
}

export const ACTIONS: readonly ActionInfo[] = [
    { id: 'forward', label: 'Avancer', group: 'Déplacement', pad: false },
    { id: 'back', label: 'Reculer', group: 'Déplacement', pad: false },
    { id: 'left', label: 'Aller à gauche', group: 'Déplacement', pad: false },
    { id: 'right', label: 'Aller à droite', group: 'Déplacement', pad: false },
    { id: 'jump', label: 'Sauter (tenir : plus haut, puis planer)', group: 'Actions', pad: true },
    { id: 'attack', label: 'Frapper', group: 'Actions', pad: true },
    { id: 'crouch', label: 'S’accroupir (en l’air : attaque plongeante)', group: 'Actions', pad: true },
    { id: 'camLeft', label: 'Caméra à gauche', group: 'Caméra', pad: false },
    { id: 'camRight', label: 'Caméra à droite', group: 'Caméra', pad: false },
    { id: 'camUp', label: 'Caméra vers le haut', group: 'Caméra', pad: false },
    { id: 'camDown', label: 'Caméra vers le bas', group: 'Caméra', pad: false },
    { id: 'recenter', label: 'Recentrer la caméra derrière Brin', group: 'Caméra', pad: true },
    { id: 'pause', label: 'Pause', group: 'Jeu', pad: true },
    { id: 'restart', label: 'Recommencer le coin', group: 'Jeu', pad: true },
];

/** Deux emplacements par action (principal, secondaire) ; `null` : vide. */
export type Slots = [string | null, string | null];
export type PadSlots = [number | null, number | null];

export interface Bindings {
    keys: Record<Action, Slots>;
    pad: Record<Action, PadSlots>;
    mouse: { sensitivity: number; invertY: boolean };
    gamepad: { sensitivity: number; invertY: boolean; vibration: boolean };
    touch: {
        show: 'auto' | 'always' | 'never';
        size: number;
        opacity: number;
        leftHanded: boolean;
        sensitivity: number;
    };
}

const NO_PAD: PadSlots = [null, null];

export function defaultBindings(): Bindings {
    return {
        keys: {
            forward: ['KeyW', null],
            back: ['KeyS', null],
            left: ['KeyA', null],
            right: ['KeyD', null],
            camLeft: ['ArrowLeft', null],
            camRight: ['ArrowRight', null],
            camUp: ['ArrowUp', null],
            camDown: ['ArrowDown', null],
            jump: ['Space', 'KeyK'],
            attack: ['Mouse0', 'KeyJ'],
            crouch: ['ShiftLeft', 'KeyE'],
            recenter: ['KeyC', null],
            pause: ['Escape', 'KeyP'],
            restart: ['KeyR', null],
        },
        pad: {
            forward: [...NO_PAD],
            back: [...NO_PAD],
            left: [...NO_PAD],
            right: [...NO_PAD],
            camLeft: [...NO_PAD],
            camRight: [...NO_PAD],
            camUp: [...NO_PAD],
            camDown: [...NO_PAD],
            jump: [0, null],
            attack: [2, 3],
            crouch: [6, 7],
            recenter: [4, null],
            pause: [9, null],
            restart: [8, null],
        },
        mouse: { sensitivity: 1, invertY: false },
        gamepad: { sensitivity: 1, invertY: false, vibration: true },
        touch: { show: 'auto', size: 1, opacity: 0.6, leftHanded: false, sensitivity: 1 },
    };
}

/** Boutons de manette réservés : croix directionnelle (course) et bouton central (système). */
export const PAD_RESERVED = new Set([12, 13, 14, 15, 16]);
/** Touche réservée : Échap ferme le menu et annule une réattribution ; elle reste la pause par défaut. */
export const KEY_RESERVED = new Set(['Escape']);

/**
 * Attribue `code` à l'emplacement `slot` de `action`. Une touche ne sert qu'à une action : si elle était ailleurs, elle
 * y est retirée. Renvoie l'action qui l'a perdue (pour le signaler), ou null.
 */
export function bindKey(b: Bindings, action: Action, slot: 0 | 1, code: string | null): Action | null {
    let taken: Action | null = null;
    if (code !== null) {
        for (const a of ACTIONS) {
            const slots = b.keys[a.id];
            slots.forEach((c, i) => {
                if (c === code && !(a.id === action && i === slot)) {
                    slots[i] = null;
                    if (a.id !== action) taken = a.id;
                }
            });
        }
    }
    b.keys[action][slot] = code;
    return taken;
}

/** Comme `bindKey`, pour un bouton de manette. */
export function bindPad(b: Bindings, action: Action, slot: 0 | 1, button: number | null): Action | null {
    let taken: Action | null = null;
    if (button !== null) {
        for (const a of ACTIONS) {
            const slots = b.pad[a.id];
            slots.forEach((c, i) => {
                if (c === button && !(a.id === action && i === slot)) {
                    slots[i] = null;
                    if (a.id !== action) taken = a.id;
                }
            });
        }
    }
    b.pad[action][slot] = button;
    return taken;
}

/** Les touches (ou boutons de souris) de chaque action, pour la lecture rapide du clavier. */
export function keyMap(b: Bindings): Map<string, Action[]> {
    const map = new Map<string, Action[]>();
    for (const a of ACTIONS) for (const code of b.keys[a.id]) if (code) map.set(code, [...(map.get(code) ?? []), a.id]);
    return map;
}

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/** Relit des réglages sauvegardés : tout ce qui manque ou est invalide reprend sa valeur par défaut. */
const keyOrNull = (k: unknown) => (typeof k === 'string' && k.length < 40 ? k : null);
const buttonOrNull = (p: unknown) =>
    typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < 20 && !PAD_RESERVED.has(p) ? p : null;
const pair = (v: unknown): unknown[] | null => (Array.isArray(v) && v.length === 2 ? v : null);

export function readBindings(raw: unknown): Bindings {
    const b = defaultBindings();
    if (!raw || typeof raw !== 'object') return b;
    const r = raw as Partial<Record<keyof Bindings, Record<string, unknown>>>;
    for (const a of ACTIONS) {
        const keys = pair(r.keys?.[a.id]);
        if (keys) b.keys[a.id] = keys.map(keyOrNull) as Slots;
        const pad = pair(r.pad?.[a.id]);
        if (a.pad && pad) b.pad[a.id] = pad.map(buttonOrNull) as PadSlots;
    }
    readOptions(b, r);
    return b;
}

function readOptions(b: Bindings, r: Partial<Record<keyof Bindings, Record<string, unknown>>>): void {
    const m = r.mouse ?? {};
    b.mouse = { sensitivity: clamp(m['sensitivity'], 0.2, 4, 1), invertY: m['invertY'] === true };
    const g = r.gamepad ?? {};
    b.gamepad = {
        sensitivity: clamp(g['sensitivity'], 0.2, 3, 1),
        invertY: g['invertY'] === true,
        vibration: g['vibration'] !== false,
    };
    const t = r.touch ?? {};
    b.touch = {
        show: t['show'] === 'always' || t['show'] === 'never' ? t['show'] : 'auto',
        size: clamp(t['size'], 0.7, 1.5, 1),
        opacity: clamp(t['opacity'], 0.2, 1, 0.6),
        leftHanded: t['leftHanded'] === true,
        sensitivity: clamp(t['sensitivity'], 0.3, 3, 1),
    };
}

const STORAGE_KEY = 'echo2.commandes';

export function loadBindings(storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): Bindings {
    try {
        const text = storage?.getItem(STORAGE_KEY);
        return readBindings(text ? JSON.parse(text) : null);
    } catch {
        return defaultBindings();
    }
}

export function saveBindings(b: Bindings, storage: Pick<Storage, 'setItem'> | null = globalThis.localStorage ?? null) {
    try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(b));
    } catch {
        // stockage plein ou interdit : les réglages valent pour la séance
    }
}

const KEY_NAMES: Record<string, string> = {
    Space: 'Espace',
    Escape: 'Échap',
    Enter: 'Entrée',
    NumpadEnter: 'Entrée (pavé)',
    Tab: 'Tab',
    Backspace: 'Retour arrière',
    Delete: 'Suppr',
    Insert: 'Inser',
    Home: 'Début',
    End: 'Fin',
    PageUp: 'Page ↑',
    PageDown: 'Page ↓',
    CapsLock: 'Verr. maj',
    ShiftLeft: 'Maj gauche',
    ShiftRight: 'Maj droite',
    ControlLeft: 'Ctrl gauche',
    ControlRight: 'Ctrl droite',
    AltLeft: 'Alt',
    AltRight: 'Alt Gr',
    MetaLeft: 'Cmd / Win',
    MetaRight: 'Cmd / Win droite',
    ArrowUp: 'Flèche ↑',
    ArrowDown: 'Flèche ↓',
    ArrowLeft: 'Flèche ←',
    ArrowRight: 'Flèche →',
    Mouse0: 'Clic gauche',
    Mouse1: 'Clic milieu',
    Mouse2: 'Clic droit',
    Mouse3: 'Souris : bouton 4',
    Mouse4: 'Souris : bouton 5',
};

/**
 * Nom lisible d'une touche. `layout` (facultatif) donne le caractère réel de la disposition du joueur
 * (`navigator.keyboard.getLayoutMap()`), sinon la lettre du clavier QWERTY.
 */
export function keyLabel(code: string | null, layout?: ReadonlyMap<string, string>): string {
    if (!code) return '—';
    const named = KEY_NAMES[code];
    if (named) return named;
    const local = layout?.get(code);
    if (local && local.trim()) return local.toUpperCase();
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return `${code.slice(6)} (pavé)`;
    return code;
}

const PAD_NAMES: Record<number, string> = {
    0: 'A / Croix',
    1: 'B / Rond',
    2: 'X / Carré',
    3: 'Y / Triangle',
    4: 'LB / L1',
    5: 'RB / R1',
    6: 'LT / L2',
    7: 'RT / R2',
    8: 'Select / Share',
    9: 'Start / Options',
    10: 'Clic stick gauche',
    11: 'Clic stick droit',
};

export function padLabel(button: number | null): string {
    if (button === null) return '—';
    return PAD_NAMES[button] ?? `Bouton ${button}`;
}

/** Les noms des touches d'une action, réunis (« Espace ou K »). */
export function actionKeys(b: Bindings, action: Action, layout?: ReadonlyMap<string, string>): string {
    const names = b.keys[action].filter((c): c is string => !!c).map((c) => keyLabel(c, layout));
    return names.length ? names.join(' ou ') : 'aucune touche';
}

export function actionButtons(b: Bindings, action: Action): string {
    const names = b.pad[action].filter((c): c is number => c !== null).map(padLabel);
    return names.length ? names.join(' ou ') : 'aucun bouton';
}

/** Joystick tactile : décalage du doigt depuis le centre → direction (zone morte, puis toute l'amplitude). */
export function joystick(dx: number, dy: number, radius: number, dead = 0.12): { x: number; y: number } {
    const length = Math.hypot(dx, dy);
    const r = length / Math.max(1, radius);
    if (r < dead) return { x: 0, y: 0 };
    const scaled = Math.min(1, (r - dead) / (1 - dead));
    // L'écran a y vers le bas ; le jeu, y vers l'avant.
    return { x: (dx / length) * scaled, y: (-dy / length) * scaled };
}

/** L'aide en bas de l'écran, d'après les attributions du moment (une ligne par appareil). */
export function helpLines(b: Bindings, layout?: ReadonlyMap<string, string>): { keyboard: string; pad: string } {
    const k = (a: Action) => actionKeys(b, a, layout);
    const p = (a: Action) => actionButtons(b, a);
    const move = (['forward', 'left', 'back', 'right'] as const).map((a) => keyLabel(b.keys[a][0], layout)).join('');
    return {
        keyboard:
            `${move} courir · souris : caméra (cliquer, ou glisser bouton gardé) · ${k('jump')} sauter (tenir : plus haut, ` +
            `puis planer) · ${k('crouch')} s’accroupir · ${k('attack')} frapper · ${k('recenter')} recentrer · ` +
            `${k('pause')} pause · ${k('restart')} recommencer`,
        pad:
            `stick gauche courir · stick droit caméra · ${p('jump')} sauter · ${p('crouch')} s’accroupir · ` +
            `${p('attack')} frapper · ${p('recenter')} recentrer · ${p('pause')} pause · ${p('restart')} recommencer`,
    };
}
