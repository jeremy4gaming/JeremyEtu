// Banque des sons d'Echo v2 : chaque son, son bus, son volume, ses variations (hauteur, volume), sa polyphonie, sa
// priorité, et comment il se spatialise. Données pures, lues par le moteur (AudioEngine.ts), le choix des sons
// (SoundRules.ts, Cues.ts), les tests, et le script qui fabrique les fichiers (tools/echo2_audio.ts).
// Fichiers : wwwroot/assets/echo2/audio/<id>-<n>.ogg (Opus) et .m4a (AAC, repli pour Safari) ; n de 0 à variants-1.
// Origine et licence de chaque son : wwwroot/assets/echo2/audio/SOURCE.md.

export type Bus = 'sfx' | 'ambience' | 'ui' | 'music';

export interface SoundDef {
    /** Nombre de prises (fichiers) : une différente à chaque fois, jamais deux fois la même de suite. */
    variants: number;
    bus: Bus;
    /** Volume de base (linéaire). */
    gain: number;
    /** Écart aléatoire de hauteur (± demi-tons) et de volume (± dB) à chaque lecture. */
    pitch: number;
    spread: number;
    /** Lectures simultanées au plus de ce son ; au-delà, la plus ancienne s'efface. */
    max: number;
    /** Priorité (0 à 10) : quand toutes les voix sont prises, un son ne vole que la voix d'un son moins important. */
    priority: number;
    /** Placé dans l'espace (HRTF, atténuation par la distance) ; sinon joué « dans la tête » (stéréo fixe). */
    spatial: boolean;
    /** Distance (cases) jusqu'à laquelle le son garde tout son volume, et au-delà de laquelle on ne le joue pas. */
    ref: number;
    far: number;
    /** Écart minimal (s) entre deux lectures (anti-mitraillage). */
    gap: number;
    /** Baisse passagère de l'ambiance (0 à 1) pendant ce son important. */
    duck?: number;
    /** Boucle (ambiance, souffle du plané) : jouée en continu, son volume suit le jeu. */
    loop?: boolean;
    /** Stéréo (lits d'ambiance) ; sinon mono. */
    stereo?: boolean;
}

const sfx = (variants: number, gain: number, more: Partial<SoundDef> = {}): SoundDef => ({
    variants,
    bus: 'sfx',
    gain,
    pitch: 1,
    spread: 1.5,
    max: 3,
    priority: 5,
    spatial: true,
    ref: 3,
    far: 40,
    gap: 0.03,
    ...more,
});
const ui = (variants: number, gain: number): SoundDef => ({
    variants,
    bus: 'ui',
    gain,
    pitch: 0.4,
    spread: 1,
    max: 2,
    priority: 6,
    spatial: false,
    ref: 1,
    far: 1,
    gap: 0.04,
});
const bed = (gain: number, more: Partial<SoundDef> = {}): SoundDef => ({
    variants: 1,
    bus: 'ambience',
    gain,
    pitch: 0,
    spread: 0,
    max: 1,
    priority: 10,
    spatial: true,
    ref: 4,
    far: 120,
    gap: 0,
    loop: true,
    ...more,
});

/** Brin est petit : ses pas sont plus légers et un peu plus aigus que ceux d'un adulte. */
const step = (variants: number, gain: number) =>
    sfx(variants, gain, { pitch: 1.2, spread: 2, max: 2, priority: 3, ref: 2, far: 24, gap: 0.07 });

export const SOUNDS = {
    // ——— Pas, selon la surface ———
    stepGrass: step(5, 0.5),
    stepDirt: step(5, 0.36),
    stepStone: step(5, 0.26),
    stepWood: step(5, 0.3),
    stepWater: step(4, 0.42),
    stepPad: step(4, 0.42),
    // ——— Mouvements de Brin ———
    jump: sfx(4, 0.36, { priority: 6, max: 2 }),
    landHeavy: sfx(3, 0.75, { priority: 7, max: 2 }),
    skid: sfx(3, 0.5, { max: 1, gap: 0.12 }),
    pivot: sfx(3, 0.45, { max: 1, gap: 0.1 }),
    crouch: sfx(3, 0.3, { max: 1, gap: 0.15 }),
    grab: sfx(3, 0.55, { priority: 6, max: 1 }),
    climb: sfx(3, 0.5, { max: 1 }),
    glideOpen: sfx(3, 0.5, { priority: 6, max: 1, gap: 0.2 }),
    glideWind: sfx(1, 0.5, { loop: true, max: 1, priority: 9, ref: 2 }),
    swing: sfx(4, 0.5, { priority: 6, max: 2, gap: 0.08 }),
    hit: sfx(3, 0.75, { priority: 8, max: 2 }),
    poundStart: sfx(2, 0.5, { priority: 7, max: 1 }),
    poundImpact: sfx(3, 1, { priority: 9, max: 1, duck: 0.35, ref: 5, far: 60 }),
    dive: sfx(3, 0.5, { priority: 6, max: 1 }),
    hurt: sfx(3, 0.9, { priority: 9, max: 1, duck: 0.4, gap: 0.3 }),
    splash: sfx(3, 1, { priority: 9, max: 1, duck: 0.3, ref: 5, far: 60 }),
    respawn: sfx(1, 0.55, { priority: 8, max: 1, spatial: false, pitch: 0 }),
    // ——— Le monde ———
    spring: sfx(3, 0.85, { priority: 8, max: 2, ref: 4, far: 50 }),
    stomp: sfx(2, 0.8, { priority: 8, max: 1 }),
    foeDefeat: sfx(2, 0.7, { priority: 8, max: 2 }),
    foeStep: sfx(4, 0.22, { pitch: 2, spread: 3, max: 4, priority: 2, ref: 2, far: 18, gap: 0.05 }),
    huskBreak: sfx(3, 0.8, { priority: 7, max: 2 }),
    shellBreak: sfx(3, 0.95, { priority: 8, max: 2, ref: 4, far: 50 }),
    goldenBreak: sfx(1, 0.9, { priority: 9, max: 1, duck: 0.3, pitch: 0 }),
    bushRustle: sfx(4, 0.6, { max: 2, gap: 0.08 }),
    padSink: sfx(3, 0.45, { max: 2, priority: 4, gap: 0.2 }),
    logBump: sfx(2, 0.6, { max: 2, priority: 4, ref: 5, far: 45, gap: 0.5 }),
    floatLoop: sfx(1, 0.45, { loop: true, max: 2, priority: 9, ref: 3, far: 30 }),
    checkpoint: sfx(1, 0.8, { priority: 9, max: 1, duck: 0.35, pitch: 0, ref: 6, far: 60 }),
    // ——— Récompenses (« dans la tête », dans le ton) ———
    shard: sfx(3, 0.42, { spatial: false, pitch: 0, spread: 1, max: 4, priority: 6, gap: 0.02 }),
    dew: sfx(2, 0.45, { spatial: false, pitch: 0, spread: 1, max: 3, priority: 6, gap: 0.02 }),
    memory: sfx(1, 0.8, { spatial: false, pitch: 0, spread: 0, max: 1, priority: 10, duck: 0.6 }),
    leafGain: sfx(1, 0.6, { spatial: false, pitch: 0, spread: 0, max: 1, priority: 9, duck: 0.3 }),
    trialStart: sfx(1, 0.6, { spatial: false, pitch: 0, spread: 0, max: 1, priority: 9, duck: 0.3 }),
    tick: sfx(1, 0.32, { spatial: false, pitch: 0, spread: 0.5, max: 1, priority: 7, gap: 0.1 }),
    tickUrgent: sfx(1, 0.4, { spatial: false, pitch: 0, spread: 0.5, max: 1, priority: 7, gap: 0.08 }),
    trialWon: sfx(1, 0.75, { spatial: false, pitch: 0, spread: 0, max: 1, priority: 10, duck: 0.5 }),
    trialFail: sfx(1, 0.55, { spatial: false, pitch: 0, spread: 0, max: 1, priority: 9, duck: 0.3 }),
    goal: sfx(1, 0.85, { spatial: false, pitch: 0, spread: 0, max: 1, priority: 10, duck: 0.7 }),
    // ——— Interface ———
    uiMove: ui(3, 0.35),
    uiConfirm: ui(2, 0.45),
    uiBack: ui(2, 0.45),
    uiToggle: ui(2, 0.4),
    uiOpen: ui(1, 0.45),
    uiClose: ui(1, 0.45),
    // ——— Ambiance ———
    windLeaves: bed(0.5, { spatial: false, stereo: true }),
    insects: bed(0.22, { spatial: false, stereo: true }),
    river: bed(0.85, { ref: 5, far: 70 }),
    waterfall: bed(1, { ref: 7, far: 140 }),
    lake: bed(0.55, { ref: 5, far: 60 }),
    source: bed(0.5, { ref: 4, far: 45, stereo: true }),
    bird: sfx(8, 0.32, {
        bus: 'ambience',
        pitch: 1.5,
        spread: 3,
        max: 3,
        priority: 1,
        ref: 6,
        far: 60,
        gap: 0.4,
    }),
    firefly: sfx(3, 0.18, { bus: 'ambience', pitch: 3, spread: 3, max: 2, priority: 1, ref: 2, far: 14, gap: 0.3 }),
    // ——— Météo (WeatherSound.ts) : lits de pluie, gouttes, tonnerre ; pas mouillés et flaques ———
    rainLeaves: bed(0.42, { spatial: false, stereo: true }),
    rainGround: bed(0.34, { spatial: false, stereo: true }),
    rainWater: bed(0.55, { ref: 5, far: 60 }),
    rainRock: bed(0.4, { ref: 3, far: 24 }),
    drip: sfx(6, 0.3, { bus: 'ambience', pitch: 2, spread: 4, max: 3, priority: 1, ref: 2, far: 16, gap: 0.05 }),
    // Lointain : pas atténué par la distance (portée immense), seulement placé (direction) ; il passe sous les sons
    // de jeu (priorité basse, pas d'esquive), et deux grondements ne se superposent pas.
    thunder: sfx(4, 0.8, { bus: 'ambience', pitch: 1.5, spread: 2, max: 1, priority: 2, ref: 400, far: 2000, gap: 6 }),
    stepWet: step(4, 0.32),
    puddle: sfx(4, 0.5, { pitch: 1.5, spread: 2, max: 2, priority: 4, ref: 2, far: 24, gap: 0.07 }),
} satisfies Record<string, SoundDef>;

export type SoundId = keyof typeof SOUNDS;

export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];

/** Nom des fichiers d'un son (sans extension). */
export function soundFiles(id: SoundId): string[] {
    return Array.from({ length: SOUNDS[id].variants }, (_, n) => `${id}-${n}`);
}
