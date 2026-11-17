import type { Foe as BaseFoe, FoeSpec } from '../Foes.ts';

export interface Platform {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    kind: string;
    oneWay?: boolean;
    runnable?: boolean;
    slick?: boolean;
    face?: number;
    // Pente : le dessus vaut y + h au bord gauche et y + h + rise au bord droit (rise < 0 = descente vers la droite).
    rise?: number;
    motion?: { amplitude: number; period: number; phase: number } | null;
    crumble?: { delay: number; regrow?: number | undefined };
    broken?: boolean;
    // N'existe que si l'interrupteur de cet identifiant est allumé.
    when?: string;
    // Solide seulement pendant `on`, puis absente pendant `off` (secondes, déphasage facultatif).
    blink?: { on: number; off: number; phase?: number };
    // Tourne autour de (cx, cy) : x et y de la plateforme sont mis à jour à chaque pas (centre du rectangle).
    orbit?: { cx: number; cy: number; r: number; period: number; phase?: number };
    // Posé quand une poursuite a fait céder la plateforme ; la réapparition la restaure.
    chased?: boolean;
    // Posée par la simulation : vrai quand when/blink la rendent intangible.
    off?: boolean;
    armed?: boolean;
    timer?: number | undefined;
    regrow?: number | undefined;
}

export interface Pickup {
    id: string;
    x: number;
    y: number;
    kind: string;
    letter?: string;
    collected?: boolean;
}

export interface Hazard {
    id?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    jet?: { on: number; off: number; phase?: number };
    // Un piège armé par un interrupteur : il ne blesse qu'une fois l'interrupteur allumé.
    when?: string;
}

export interface Spring {
    id: string;
    x: number;
    y: number;
    w: number;
    power: number;
    angle?: number;
    at?: number;
}

export interface Updraft {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    lift: number;
    cap?: number;
    // Vent : décalage de vitesse cible (m/s, signé) dans la zone, en rafales si `gust` est donné ; divisé par 3 au sol.
    push?: number;
    gust?: { on: number; off: number; phase?: number };
}

// Masse d'eau : le rectangle (x, y, w, h) plus la marée globale ; `flow` est un courant (m/s).
export interface Water {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    flow?: { x: number; y: number };
    // Hauteur de repos, notée la première fois qu'un boss change `h` (étape `flood`) : la réapparition la rétablit.
    rest?: number;
}

// Marée globale : la surface de toutes les eaux oscille entre `low` et `high` mètres ajoutés à leur hauteur.
export interface Tide {
    period: number;
    low: number;
    high: number;
}

// Liane : (x, y) est le point d'attache en haut, elle pend sur `length` mètres.
export interface Rope {
    id: string;
    x: number;
    y: number;
    length: number;
}

export interface Gate {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    foes: string[];
    switch?: string;
    open?: boolean;
}
export interface Switch {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    on?: boolean;
}

export interface ChaseZone {
    id: string;
    from: number;
    to: number;
    speed: number;
    lead: number;
    // Vitesse élastique : le danger accélère de 15 % si le joueur a plus de 14 m d'avance et ralentit de 10 % sous 4 m.
    rubber?: boolean;
    // 'y' : le danger monte (le joueur perd s'il passe sous lui) ; `chase.x` porte alors une hauteur. Défaut : 'x'.
    axis?: 'x' | 'y';
    // Derrière le danger, les planches et rebords cèdent (événement `chase-break`), restaurés à la réapparition.
    breaks?: boolean;
}
export interface Portal {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}
interface LevelEvent {
    x: number;
    text: string;
    hint: string;
}
// Zone de caméra : de `from` à `to` (en x), le cadrage change. 1 = cadrage normal ; 1.35 = on voit 35 % plus large.
export interface CameraZone {
    from: number;
    to: number;
    zoom?: number;
    lift?: number;
    lead?: number;
    lockY?: number;
    blend?: number;
}
// Porte : toucher la zone (au sol) emmène à la porte jumelle `to`.
export interface Door {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    to: string;
}
// Salle secrète : un intervalle en x loin à droite de la fin du niveau, où la caméra et le joueur sont bornés.
export interface Room {
    id: string;
    from: number;
    to: number;
}
export interface Checkpoint {
    x: number;
    y: number;
    time?: number;
    // Zone d'activation (largeur, hauteur au-dessus de y). Sans zone, le jalon s'active dès que le joueur le dépasse en x.
    zone?: { w: number; h: number };
}
// Chute mortelle locale : de `from` à `to` (en x), mourir sous `y` (par défaut -9).
export interface Pit {
    from: number;
    to: number;
    y: number;
}
type FoeSeed = FoeSpec;
export interface Level {
    id: string;
    title: string;
    theme: string;
    kind: string;
    length: number;
    spawn: { x: number; y: number };
    platforms: Platform[];
    enemies: FoeSeed[];
    hazards: Hazard[];
    pickups: Pickup[];
    checkpoints: Checkpoint[];
    events: LevelEvent[];
    springs?: Spring[];
    updrafts?: Updraft[];
    gates?: Gate[];
    ropes?: Rope[];
    cameras?: CameraZone[];
    doors?: Door[];
    rooms?: Room[];
    pits?: Pit[];
    // Zone d'arrivée facultative (sinon : atteindre `length`).
    finish?: { x: number; y: number; w: number; h: number };
    waters?: Water[];
    tide?: Tide;
    switches?: Switch[];
    chases?: ChaseZone[];
    portals: Portal[];
    autoRun?: { speed: number; bpm: number };
    bpm?: number;
    gateX?: number;
    revision: number;
    seed?: number;
}

export type Foe = BaseFoe & { launch?: { dir: number; power: number } };
export interface Shot {
    id: number;
    alive: boolean;
    kind: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    w: number;
    h: number;
    life: number;
    solid?: boolean;
    // Une graine renvoyée d'un coup de poing : elle blesse le premier ennemi touché, jamais le joueur.
    friendly?: boolean;
    gravity?: number;
}

export interface SimEvent {
    type: string;
    x?: number;
    y?: number;
    radius?: number;
    direction?: number;
    count?: number;
    charge?: number;
    hp?: number;
    max?: number;
    error?: number;
    heavy?: boolean;
    perfect?: boolean;
    id?: string;
    kind?: string;
    source?: string;
    reason?: string;
    letter?: string;
    text?: string;
    hint?: string;
}

export interface PlayerState {
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: number;
    grounded: boolean;
    wall: number;
    wallRunnable: boolean;
    wallRun: boolean;
    wallDir: number;
    wallRunTime: number;
    coyote: number;
    jumpBuffer: number;
    jumpArmed: boolean;
    jumpCut: boolean;
    jumpHeld: boolean;
    momentum: number;
    gliding: boolean;
    pounding: boolean;
    attack: number;
    attackKind: 'light' | 'heavy';
    attackId: number;
    attackBuffer: number;
    charging: boolean;
    charge: number;
    invulnerable: number;
    hurt: number;
    health: number;
    landing: number;
    // Glissade : temps restant (0 = debout) et hauteur de la boîte de collision.
    sliding: number;
    height: number;
    // Accroche de rebord : null hors accroche ; ledgeTimer interdit de se raccrocher aussitôt après un lâcher.
    hang: { x: number; y: number; dir: number } | null;
    ledgeTimer: number;
    // Balancier sur une liane : angle (rad, 0 = à la verticale), vitesse angulaire et rayon du pendule.
    swimming: boolean;
    swing: { id: string; angle: number; speed: number; radius: number } | null;
    ropeTimer: number;
}

export interface SimState {
    level: Level;
    time: number;
    tick: number;
    hitstop: number;
    player: PlayerState;
    checkpoint: Checkpoint;
    // Indice du dernier jalon atteint dans level.checkpoints (-1 : aucun). L'ordre du tableau fait foi, pas x.
    checkpointIndex: number;
    // Salle secrète où se trouve le joueur (null : dans le niveau), son point de retour et le délai anti-aller-retour.
    room: string | null;
    roomReturn: { x: number; y: number } | null;
    doorTimer: number;
    score: number;
    shards: number;
    memories: number;
    letters: string[];
    // Cages libérées pendant cette partie, et éclats ramassés depuis le dernier jalon (ils reviennent en cas de mort).
    rescued: string[];
    collectedSince: Pickup[];
    combo: number;
    comboTime: number;
    bestCombo: number;
    deaths: number;
    finished: boolean;
    entering: string | null;
    nearPortal: string | null;
    chapter: number;
    events: SimEvent[];
    previous: { x: number; y: number };
    chase: { id: string; x: number; speed: number; from: number; to: number; axis?: 'x' | 'y' } | null;
    foes: Foe[];
    shots: Shot[];
    shotId: number;
    boss: Foe | null;
    timing: { total: number; perfect: number };
    lastHubX: number;
    endReason: string | null;
}

export interface Intent {
    x?: number;
    run?: boolean;
    jumpPressed?: boolean;
    jumpHeld?: boolean;
    attackPressed?: boolean;
    attackHeld?: boolean;
    downPressed?: boolean;
    downHeld?: boolean;
    // Axe vertical : -1 en haut (flèche haut, joystick vers le haut). Sert à franchir une porte.
    y?: number;
}

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
