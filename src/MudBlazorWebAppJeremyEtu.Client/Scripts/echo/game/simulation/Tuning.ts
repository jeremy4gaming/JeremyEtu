export const FIXED_STEP = 1 / 120;
export const PLAYER = Object.freeze({
    width: 0.76,
    height: 1.8,
    walk: 6.8,
    run: 10.6,
    jump: 13,
    gravity: 30,
    coyote: 0.12,
    buffer: 0.14,
    rampTime: 0.4,
    airAccel: 40,
    apexHang: 0.85,
    apexBand: 2.2,
    // Part de la vitesse perdue (en montée) ou gagnée (en descente) par unité de pente.
    slopeDrag: 0.45,
});
// Délai avant qu'une porte puisse de nouveau emmener le joueur (évite l'aller-retour sur la porte d'arrivée).
export const DOOR_COOLDOWN = 0.6;

// Move data is separate from the step so it can be tuned (and tested) in one place.
// None of these values are claimed to be a published constant of another game.
export const MOVES = Object.freeze({
    light: Object.freeze({
        total: 0.34,
        from: 0.055,
        to: 0.2,
        reach: 1.45,
        base: 0.22,
        height: 1.25,
        points: 200,
        stop: 0.055,
    }),
    heavy: Object.freeze({
        total: 0.52,
        from: 0.04,
        to: 0.3,
        reach: 2.9,
        base: 0.1,
        height: 1.7,
        points: 320,
        stop: 0.12,
    }),
    chargeMin: 0.38,
    chargeFull: 0.75,
    attackBuffer: 0.12,
    wallRun: Object.freeze({ speed: 9.4, max: 1.25, vault: 4.2 }),
    shock: Object.freeze({ radius: 3.8, height: 0.9, stop: 0.09 }),
    // Stomp: feet within `grace` of the head count; `low` is a tap bounce, `high` a held one.
    stomp: Object.freeze({ grace: 0.45, low: 9.5, high: 14.2, safe: 0.25 }),
    // Glissade : départ à partir de minSpeed, dure `time` (sans friction en descente), boîte basse.
    slide: Object.freeze({ minSpeed: 6, time: 0.7, boost: 1.15, friction: 5, height: 0.9, floor: 4, bump: 5 }),
    // Accroche : un rebord dont le dessus est entre reachMin et reachMax au-dessus des pieds se rattrape.
    ledge: Object.freeze({ reachMin: 1.15, reachMax: 1.95, climb: 12, push: 3, regrab: 0.3 }),
    // Liane : grab = rayon d'accroche, pump = poussée angulaire (rad/s²), launch = gain au lâcher.
    rope: Object.freeze({ grab: 0.9, pump: 2.6, damping: 0.3, launch: 1.12, regrab: 0.45, maxAngle: 1.25, hop: 5 }),
    // Nage : gravité douce, chute plafonnée à `sink`, chaque appui = une brasse, `leap` pour sortir de l'eau.
    swim: Object.freeze({ gravity: 6, sink: 3, stroke: 6.5, speed: 5.5, accel: 30, leap: 12, edge: 0.4, dive: 6 }),
    // Frappes en mouvement : coup aérien tournoyant (1,2 m de chaque côté ; une chute freinée cassait les sauts de Marées, abandonnée), coup en course plus long.
    air: Object.freeze({ reach: 1.2 }),
    runStrike: Object.freeze({ minSpeed: 8, reach: 0.5 }),
    // Parade des projectiles : jusqu'à `above` m au-dessus de la tête, `reach` m plus loin que le poing.
    parry: Object.freeze({ above: 0.6, reach: 0.5 }),
    reflect: Object.freeze({ gain: 1.15, life: 2.5, bossMercy: 1.5 }),
    // Poursuite élastique : tension constante sans injustice.
    chase: Object.freeze({ farGap: 14, farBoost: 1.15, nearGap: 4, nearSlow: 0.9 }),
    // How close to a beat an action must land to count as "on the beat" in a musical level.
    beatWindow: 0.07,
});
