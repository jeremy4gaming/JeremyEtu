// Mécaniques de monde ouvert d'Echo v2 : ce qu'un niveau pose (champs optionnels de `Room`) et ce que la partie en
// retient (`State.realm`). Tout est original. Documentation pour les niveaux : docs/echo/mecaniques.md.

/** Un point du monde (pieds, ou centre selon l'objet). */
export interface Point {
    x: number;
    y: number;
    z: number;
}

/** Quartier du monde (carte, nom affiché en y entrant, journal) : rectangle au sol. */
export interface District {
    name: string;
    x: number;
    z: number;
    w: number;
    d: number;
}

/** Courant d'air ascendant : colonne qui porte Brin vers le haut quand il plane (ralentit sa chute sinon). */
export interface Updraft {
    /** Centre de la base de la colonne. */
    x: number;
    y: number;
    z: number;
    radius: number;
    /** Hauteur de la colonne : en haut, la poussée s'éteint (Brin y flotte). */
    height: number;
    /** Vitesse de montée en plané (c/s, 7 par défaut). */
    lift?: number;
}

/**
 * Câble : tyrolienne (`zip` : on s'y accroche en l'air et on glisse du bout le plus haut vers le plus bas) ou liane
 * (`vine` : accrochée en `a`, son bout pend en `b` ; on s'y balance, on saute pour lâcher).
 */
export interface Cable {
    kind: 'zip' | 'vine';
    a: Point;
    b: Point;
}

/** Fleur-rebond : Brin rebondit sur sa corolle ; enchaîner les fleurs (moins de 1,4 s entre deux) monte plus haut. */
export interface Bloom {
    /** Centre du dessus de la corolle. */
    x: number;
    y: number;
    z: number;
    /** Rayon de la corolle (0,9 par défaut) et hauteur du premier rebond (3,5 par défaut). */
    radius?: number;
    height?: number;
}

/** Courant d'eau peu profonde (ou jet vertical) : la boîte entraîne Brin dont les pieds y sont. */
export interface Current {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    /** Vitesse de l'eau (c/s) ; `flowY` > 0 : jet qui soulève (vitesse de montée). */
    flowX: number;
    flowZ: number;
    flowY?: number;
}

/**
 * Plateforme rythmée, posée sur la boîte n° `solid` (créée par `rhythmic()`) :
 * - `turn` : plateau tournant autour de son centre (`speed` tours/s, signe = sens) qui emporte Brin ;
 * - `flip` : dalle qui bascule toutes les `period` s (tremble 0,6 s avant, vide pendant 0,9 s) ;
 * - `blink` : présente pendant la part `on` de chaque période, absente le reste (prévient 0,5 s avant de partir).
 */
export interface Rhythm {
    kind: 'turn' | 'flip' | 'blink';
    solid: number;
    speed?: number;
    period?: number;
    on?: number;
    /** Décalage de son cycle (s) : des plateformes en vague. */
    offset?: number;
    /** Sa place (y de la boîte présente). */
    home: Point;
}

/**
 * Interrupteur d'énigme : plaque (attaque plongeante dessus ; `hold` : elle reste enfoncée tant que Brin s'y tient),
 * ou bouton (frappé). `time` : il se relève après ce temps (s), 0 ou absent : reste enfoncé. Tous ceux d'un même
 * `group` enfoncés ensemble : l'énigme est résolue (drapeau `group:<n>`), ses portes s'ouvrent.
 */
export interface Switch {
    kind: 'plate' | 'button';
    x: number;
    y: number;
    z: number;
    group: number;
    time?: number;
    hold?: boolean;
}

/** Porte : la boîte n° `solid` (créée par `doorway()`) monte de `lift` cases quand son groupe est résolu. */
export interface Door {
    solid: number;
    group: number;
    lift: number;
    home: Point;
    /** Reste ouverte une fois résolue (par défaut) ; `false` : se referme quand le groupe ne l'est plus. */
    stay?: boolean;
}

/** Course contre la montre : toucher la borne `start` la lance ; entrer dans le cercle `finish` avant `time` s. */
export interface Race {
    name: string;
    start: Point;
    finish: Point & { radius: number };
    time: number;
}

/** Quête d'un habitant. */
export interface Quest {
    /**
     * `bring` : rapporter `count` objets `item` (objets à ramasser `kind: 'item'`) ; `find` : retrouver `target`
     * (s'en approcher), puis revenir lui parler ; `escort` : l'accompagner le long de `path` (il n'avance que si Brin
     * reste à moins de 7 cases).
     */
    kind: 'bring' | 'find' | 'escort';
    item?: string;
    count?: number;
    target?: Point;
    /** Ce qu'on cherche (« la flûte de Pépin ») : pour le journal. */
    what?: string;
    path?: Point[];
    /** Répliques : en donnant la quête, en attendant, en la terminant. */
    ask: string[];
    wait?: string[];
    thanks: string[];
}

/** Habitant : une créature qui parle (frappe à côté de lui) et peut donner une quête. */
export interface Dweller {
    id: string;
    name: string;
    /** Allure (rendu) : voir docs/echo/mecaniques.md. */
    species: 'moussin' | 'galet' | 'flutiau' | 'lanternier';
    x: number;
    y: number;
    z: number;
    yaw: number;
    /** Ce qu'il dit sans quête (ou une fois sa quête finie, s'il n'a pas de `thanks` à redire). */
    lines: string[];
    quest?: Quest;
}

/** Gardien (boss) : une créature massive dans une arène ronde, à motifs lisibles. */
export interface Guardian {
    id: string;
    name: string;
    /** Centre de l'arène (sol), son rayon, et les coups pour le vaincre (3 par défaut). */
    x: number;
    y: number;
    z: number;
    radius: number;
    hp?: number;
}

/**
 * Objectif du journal : une Goutte de Source (le grand objet de collection). Elle est posée par un objet à ramasser
 * `kind: 'drop'` qui porte `objective` (l'`id`), souvent avec `after` (drapeau qui la fait apparaître : `race:<n>`,
 * `quest:<id>`, `group:<n>`, `guardian:<id>`, `trial:<n>`).
 */
export interface Objective {
    id: string;
    title: string;
    district?: string;
    hint?: string;
}

/** État d'un gardien en partie. */
export interface GuardianState {
    phase: 'sleep' | 'wake' | 'stalk' | 'windup' | 'charge' | 'stunned' | 'hurt' | 'slam' | 'down';
    time: number;
    x: number;
    z: number;
    yaw: number;
    hp: number;
    /** Onde de choc en cours : rayon (0 : aucune). */
    wave: number;
}

/** Un habitant en partie : où il est (il bouge pendant une escorte), étape de sa quête. */
export interface DwellerState {
    x: number;
    y: number;
    z: number;
    yaw: number;
    /** 0 : rien demandé ; 1 : quête donnée ; 2 : prête à rendre ; 3 : finie. */
    stage: number;
    /** Escorte : prochain point du chemin. */
    leg: number;
}

/** Ce que la partie retient du monde ouvert. */
export interface RealmState {
    /** Câble tenu (-1 : aucun), avancement (0 à 1 le long d'une tyrolienne, angle d'une liane), vitesse. */
    ride: number;
    rideAt: number;
    rideSpeed: number;
    /** Liane : direction (cap) du plan de balancement. */
    rideYaw: number;
    /** Repos avant de pouvoir reprendre un câble (s). */
    rideRest: number;
    /** Fleurs-rebonds : rebonds enchaînés, temps depuis le dernier, dernière fleur (-1). */
    chain: number;
    sinceBloom: number;
    bloom: number;
    /** Colonne d'air où se trouve Brin (-1 : aucune). */
    draft: number;
    /** Temps passé à glisser sur une pente trop raide (relief). */
    slip: number;
    /** Jalons (lanternes) allumés : voyage rapide. */
    lit: boolean[];
    /** Drapeaux de progression (`race:0`, `quest:pepin`, `group:2`, `guardian:roc`…). */
    flags: string[];
    /** Interrupteurs : temps avant de se relever (Infinity : enfoncé pour de bon ; 0 : relevé). */
    switches: number[];
    /** Portes : ouverture (0 à 1). */
    doors: number[];
    /** Course en cours (-1 : aucune), son chrono, meilleurs temps (0 : jamais finie). */
    race: number;
    raceTime: number;
    records: number[];
    /** Repos avant de pouvoir relancer une course (s), et borne de départ où se tient Brin (-1). */
    raceRest: number;
    raceInside: number;
    /** Dialogue en cours : habitant (-1 : aucun) et réplique. */
    talk: number;
    line: number;
    dwellers: DwellerState[];
    /** Objets portés (quêtes « rapporter »), par nom. */
    carry: Record<string, number>;
    guardians: GuardianState[];
    /** Gouttes de Source ramassées. */
    drops: number;
    /** Quartier où se trouve Brin (-1 : aucun). */
    district: number;
}
