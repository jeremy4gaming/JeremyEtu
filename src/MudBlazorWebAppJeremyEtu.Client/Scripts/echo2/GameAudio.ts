// Le son d'Echo v2 en jeu : relie la partie au moteur audio (AudioEngine.ts). À chaque image : l'écoute suit la
// caméra ; les événements et l'état du monde deviennent des sons (Cues.ts) ; l'ambiance en couches suit Brin
// (Soundscape.ts) : vent dans les feuilles en rafales, insectes, oiseaux variés perchés dans les arbres, rivière et
// ruisseau là où l'eau coule, cascade forte de près et filtrée de loin ou derrière la falaise, clapot du lac, Source
// cristalline, lucioles ; le mélange change selon la zone (sous-bois, hauteurs, lac, grotte) et la réverbération
// avec. Météo (WeatherSound.ts, état donné par setWeather) : pluie sur les feuilles, le sol, l'eau et la roche, vent
// qui forcit à l'arrivée de l'averse, oiseaux et insectes qui se taisent, gouttes des branches après, tonnerre lointain,
// pas mouillés et flaques. Pause : effets coupés, ambiance assourdie ; l'interface reste audible. Aucune allocation
// par image.

import { createAudioEngine, type AudioEngine, type AudioStats, type LoopVoice } from './AudioEngine.ts';
import type { AudioOptions } from './AudioSettings.ts';
import type { Rig } from './Camera.ts';
import { createCueList, createCueMemory, eventCues, motionCues } from './Cues.ts';
import type { Box, Room } from './Room.ts';
import { SOUND_IDS, SOUNDS, type SoundId } from './SoundBank.ts';
import {
    airCutoff,
    approach,
    closestInBox,
    createMix,
    distanceGain,
    occluded,
    roll,
    underCeiling,
    zoneMix,
} from './SoundRules.ts';
import { gust, nearestBox, nearestFirefly, pickPerch, soundscapeOf } from './Soundscape.ts';
import type { SimEvent, State } from './Types.ts';
import { livePlace } from './Living.ts';
import { weather as sharedWeather } from './Weather.ts';
import {
    canopyAt,
    createThunderClock,
    createWeatherMix,
    thunderGain,
    thunderPlace,
    thunderStep,
    weatherMix,
    type WeatherInput,
    type WeatherMix,
} from './WeatherSound.ts';

export type UiSound = 'move' | 'confirm' | 'back' | 'toggle' | 'open' | 'close';

const UI: Record<UiSound, SoundId> = {
    move: 'uiMove',
    confirm: 'uiConfirm',
    back: 'uiBack',
    toggle: 'uiToggle',
    open: 'uiOpen',
    close: 'uiClose',
};

export interface GameAudio {
    update(state: State, rig: Rig, events: readonly SimEvent[], dt: number, paused: boolean, footfalls: number): void;
    ui(kind: UiSound): void;
    setOptions(o: AudioOptions): void;
    /**
     * L'état du temps (pluie, humidité ; éclairs facultatifs), lu à chaque image : la météo passe son propre objet une
     * fois, et le tient à jour.
     */
    setWeather(w: WeatherInput): void;
    /** Sonde de mise au point : état du moteur, sons joués (par son), crête de sortie, mélange de la météo. */
    stats(): AudioStats & {
        counts: Record<string, number>;
        peak: number;
        limiting: number;
        weather: WeatherMix;
        canopy: number;
    };
    dispose(): void;
}

/** Une source étendue de l'ambiance (rivière, lac, rideau d'eau, Source, navette) et sa boucle. */
interface Bed {
    id: SoundId;
    box: Box;
    voice: LoopVoice | null;
    /** Volume relatif, et masquage par le décor (recalculé quatre fois par seconde) : 0 à 1. */
    level: number;
    hidden: number;
    /** Navette : n° de la plateforme vivante (-1 : source fixe). */
    live: number;
    /** Pluie : sur l'eau ('water'), sur le rocher le plus proche ('rock'), ou rien (lit de toujours). */
    rain: '' | 'water' | 'rock';
}

export function createGameAudio(room: Room, options: AudioOptions, base = '../assets/echo2/audio/'): GameAudio {
    const engine: AudioEngine = createAudioEngine(new URL(base, globalThis.location.href).href, options);
    const scape = soundscapeOf(room);
    const cues = createCueList();
    let memory: ReturnType<typeof createCueMemory> | null = null;
    const counts: Record<string, number> = {};
    for (const id of SOUND_IDS) counts[id] = 0;
    const mix = createMix();
    const smoothMix = createMix();
    const dice = { seed: 99 };
    const point = { x: 0, y: 0, z: 0 };
    const perch = { x: 0, y: 0, z: 0 };
    const place = { x: 0, y: 0, z: 0 };

    // Sources étendues : rivières (et ruisseau du plateau), rideaux des cascades, lac, Source, navettes.
    const beds: Bed[] = [];
    const bed = (id: SoundId, box: Box, level: number, live = -1, rain: Bed['rain'] = '') =>
        beds.push({ id, box, voice: null, level, hidden: 0, live, rain });
    scape.rivers.forEach((b, i) => bed('river', b, i < scape.rivers.length - scape.falls.length ? 1 : 0.6));
    for (const f of scape.falls) bed('waterfall', f, 1);
    if (scape.lake) bed('lake', scape.lake, 1);
    if (scape.source) bed('source', { ...scape.source, w: 0, h: 0, d: 0 }, 1);
    (room.lives ?? []).forEach((l, i) => {
        if (l.kind === 'ferry') bed('floatLoop', { ...room.solids[l.solid]!, h: 0 }, 1, i);
    });
    // Pluie sur l'eau (chaque rivière et le lac) et sur le rocher le plus proche (boîte déplacée à chaque relevé).
    for (const r of scape.rivers) bed('rainWater', r, 0.8, -1, 'water');
    if (scape.lake) bed('rainWater', scape.lake, 1, -1, 'water');
    const rockBox: Box = { x: 0, y: -1000, z: 0, w: 0, h: 0, d: 0 };
    bed('rainRock', rockBox, 1, -1, 'rock');
    // L'état partagé de la météo (Weather.ts, tenu à jour par le rendu) ; setWeather peut en donner un autre.
    let weather: WeatherInput = sharedWeather;
    const wmix = createWeatherMix();
    const thunder = createThunderClock();
    let canopy = 0;
    let rockNear = 0;
    let dripClock = 1;
    let rainLeaves: LoopVoice | null = null;
    let rainGround: LoopVoice | null = null;
    let wind: LoopVoice | null = null;
    let insects: LoopVoice | null = null;
    let glide: LoopVoice | null = null;
    let loopsMade = false;

    let time = 0;
    let zoneClock = 0;
    let birdClock = 3;
    let flyClock = 1;
    let cave = false;

    const unlock = () => engine.unlock();
    const gestures = ['pointerdown', 'keydown', 'touchend'] as const;
    for (const g of gestures) globalThis.addEventListener(g, unlock, { capture: true, passive: true });

    const makeLoops = () => {
        if (loopsMade || !engine.ready) return;
        loopsMade = true;
        wind = engine.loop('windLeaves', false);
        insects = engine.loop('insects', false);
        glide = engine.loop('glideWind', true);
        rainLeaves = engine.loop('rainLeaves', false);
        rainGround = engine.loop('rainGround', false);
        for (const b of beds) b.voice = engine.loop(b.id, true);
    };

    /** Masquage de chaque source par le décor, et zone de Brin (grotte, hauteurs, lac) : quatre fois par seconde. */
    const survey = (ex: number, ey: number, ez: number, s: State) => {
        for (const b of beds) {
            closestInBox(b.box, ex, ey, ez, point);
            b.hidden = occluded(room.solids, ex, ey, ez, point.x, point.y + 0.3, point.z) ? 1 : 0;
        }
        cave = underCeiling(room.solids, s.x, s.y, s.z);
        zoneMix(s.x, s.y, s.z, scape.lake, cave, mix);
        canopy = canopyAt(scape.crowns, s.x, s.z);
        // La pluie sur la pierre : le rocher le plus proche de Brin (à moins de 18 cases).
        const rock = nearestBox(scape.rocks, s.x, s.y, s.z, 18);
        rockNear = rock >= 0 ? 1 : 0;
        if (rock >= 0) Object.assign(rockBox, scape.rocks[rock]);
    };

    /** Volume, place et filtre de chaque lit : distance, masquage (assourdi derrière la falaise), air. */
    const updateBeds = (ex: number, ey: number, ez: number, s: State) => {
        for (const b of beds) {
            if (!b.voice) continue;
            if (b.live >= 0) {
                const l = room.lives![b.live]!;
                livePlace(l, s.time, 0, place);
                const solid = room.solids[l.solid]!;
                b.box.x = place.x;
                b.box.y = place.y + solid.h;
                b.box.z = place.z;
            }
            closestInBox(b.box, ex, ey, ez, point);
            const def = SOUNDS[b.id];
            const d = Math.hypot(point.x - ex, point.y - ey, point.z - ez);
            const moving = b.live >= 0 ? 0.5 + 0.5 * (memory?.moving[b.live] ?? 0) : 1;
            const rain = b.rain === 'water' ? wmix.water : b.rain === 'rock' ? wmix.rock * rockNear : 1;
            if (b.rain && rain < 0.001) {
                b.voice.set(0, point.x, point.y, point.z, 20000);
                continue;
            }
            const lowpass = b.hidden ? 0.35 : 1;
            const level = b.level * moving * rain * distanceGain(d, def.ref, def.far) * (b.hidden ? 0.45 : 1);
            b.voice.set(level, point.x, point.y, point.z, Math.max(500, airCutoff(d) * lowpass));
        }
    };

    const updateAmbience = (s: State, ex: number, ey: number, ez: number, dt: number) => {
        for (const k of ['wind', 'insects', 'birds', 'reverb'] as const)
            smoothMix[k] = approach(smoothMix[k], mix[k], 0.8, dt);
        const g = gust(time);
        const bright = wmix.windBright;
        wind?.set(smoothMix.wind * g * wmix.wind, 0, 0, 0, (2500 + 4000 * (g - 0.55)) * bright, 0.9 + 0.2 * (g - 0.55));
        insects?.set(smoothMix.insects * wmix.insects, 0, 0, 0, 16000);
        rainLeaves?.set(wmix.leaves, 0, 0, 0, wmix.leavesCutoff);
        rainGround?.set(wmix.ground, 0, 0, 0, wmix.groundCutoff);
        engine.setReverb(smoothMix.reverb);
        updateBeds(ex, ey, ez, s);
        // Oiseaux : un appel de temps en temps, perché dans un arbre autour de Brin.
        birdClock -= dt;
        if (birdClock <= 0) {
            const rate = smoothMix.birds * wmix.birds;
            // Sous la pluie, ils se taisent ; on revient voir toutes les 2 s si l'éclaircie les a rendus au chant.
            birdClock = rate < 0.5 ? 2 : (60 / Math.max(1, rate)) * (0.4 + roll(dice) * 1.2);
            if (!cave && rate >= 0.5) {
                pickPerch(scape.perches, s.x, s.y, s.z, dice, perch);
                engine.play('bird', 0.6 + roll(dice) * 0.4, 0, perch.x, perch.y, perch.z, false);
                counts['bird']! += 1;
            }
        }
        // Lucioles : un tintement léger près de leurs essaims.
        flyClock -= dt;
        const fly = nearestFirefly(scape.fireflies, s.x, s.y, s.z);
        if (fly >= 0 && flyClock <= 0) {
            flyClock = 0.6 + roll(dice) * 1.6;
            const i = fly * 3;
            const f = scape.fireflies;
            const r = () => (roll(dice) - 0.5) * 4;
            engine.play('firefly', 1, 0, f[i]! + r(), f[i + 1]! + r() * 0.5, f[i + 2]! + r(), false);
            counts['firefly']! += 1;
        }
    };

    /** Gouttes des branches (et du plafond d'une grotte), tonnerre lointain. */
    const updateWeather = (s: State, ex: number, ey: number, ez: number, dt: number) => {
        // Horloge en gouttes (pas en secondes) : la cadence suit le débit du moment, même s'il vient de changer.
        dripClock -= dt * wmix.drips;
        if (dripClock <= 0) {
            dripClock = 0.3 + roll(dice) * 1.4;
            const a = roll(dice) * Math.PI * 2;
            const d = 1.5 + roll(dice) * 6;
            const y = s.y + (cave ? 2.5 : 0.2 + roll(dice) * 2.8);
            engine.play('drip', 0.5 + roll(dice) * 0.5, 0, s.x + Math.cos(a) * d, y, s.z + Math.sin(a) * d, false);
            counts['drip']! += 1;
        }
        const far = thunderStep(thunder, weather, wmix.rain, dt, dice);
        if (far >= 0) {
            const a = roll(dice) * Math.PI * 2;
            const at = thunderPlace(far);
            const semis = -2 * Math.min(1, far / 4000);
            engine.play(
                'thunder',
                thunderGain(far),
                semis,
                ex + Math.cos(a) * at,
                ey + 25,
                ez + Math.sin(a) * at,
                false
            );
            counts['thunder']! += 1;
        }
    };

    const updateGlide = (s: State, paused: boolean) => {
        if (!glide) return;
        const speed = Math.hypot(s.vx, s.vy, s.vz);
        const on = s.mode === 'glide' && !paused ? 0.45 + 0.55 * Math.min(1, speed / 9) : 0;
        glide.set(on, s.x, s.y + 1, s.z, 900 + speed * 450, 0.85 + Math.min(0.35, speed * 0.03));
    };

    const playCues = () => {
        for (let i = 0; i < cues.count; i += 1) {
            const c = cues.items[i]!;
            engine.play(c.id, c.gain, c.semis, c.x, c.y, c.z, c.flat);
            counts[c.id]! += 1;
        }
        cues.count = 0;
    };

    return {
        update(state, rig, events, dt, paused, footfalls) {
            memory ??= createCueMemory(room, state);
            time += dt;
            // L'écoute suit la caméra, avancée d'un tiers vers Brin : ses sons gardent leur présence, la scène sa
            // profondeur ; orientée comme la caméra (gauche et droite de l'écran).
            const e = rig.eye;
            const ex = e.x + (rig.look.x - e.x) * 0.35;
            const ey = e.y + (rig.look.y - e.y) * 0.35;
            const ez = e.z + (rig.look.z - e.z) * 0.35;
            const fx = rig.look.x - e.x;
            const fy = rig.look.y - e.y;
            const fz = rig.look.z - e.z;
            const fl = Math.hypot(fx, fy, fz) || 1;
            engine.listen(ex, ey, ez, fx / fl, fy / fl, fz / fl);
            engine.setPaused(paused);
            weatherMix(weather, canopy, cave, dt, wmix);
            engine.setDuckScale(wmix.duck);
            memory.wetness = wmix.wetness;
            memory.puddles = wmix.puddles;
            if (!paused) eventCues(events, state, room, memory, time, cues);
            motionCues(state, room, memory, footfalls, dt, cues, paused);
            playCues();
            makeLoops();
            zoneClock -= dt;
            if (zoneClock <= 0) {
                zoneClock = 0.25;
                survey(ex, ey, ez, state);
            }
            updateAmbience(state, ex, ey, ez, dt);
            if (!paused) updateWeather(state, ex, ey, ez, dt);
            updateGlide(state, paused);
        },
        ui(kind) {
            engine.unlock();
            engine.play(UI[kind], 1, 0, 0, 0, 0, true);
            counts[UI[kind]]! += 1;
        },
        setOptions(o) {
            engine.setOptions(o);
        },
        setWeather(w) {
            weather = w;
        },
        stats() {
            return {
                ...engine.stats(),
                counts: { ...counts },
                peak: engine.peak(),
                limiting: engine.limiting(),
                weather: { ...wmix },
                canopy,
            };
        },
        dispose() {
            for (const g of gestures) globalThis.removeEventListener(g, unlock, { capture: true });
            engine.dispose();
        },
    };
}
