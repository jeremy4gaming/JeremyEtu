// Echo v2 : le son. Réglages et leur sauvegarde, banque et fichiers (présents, légers, sourcés), choix des prises
// sans répétition, polyphonie et priorités, échelle des éclats, tic des défis, distance, air et occlusion, surfaces
// sous les pieds, zones du niveau, et les signaux joués pour chaque événement et chaque mouvement du monde.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultAudio, readAudio, sliderGain } from '../../Scripts/echo2/AudioSettings.ts';
import { loadBindings, readBindings, saveBindings } from '../../Scripts/echo2/Bindings.ts';
import { createCueList, createCueMemory, eventCues, motionCues, type CueList } from '../../Scripts/echo2/Cues.ts';
import { buildForest } from '../../Scripts/echo2/Forest.ts';
import { ferryPhase } from '../../Scripts/echo2/Living.ts';
import { createState } from '../../Scripts/echo2/Sim.ts';
import { soundFiles, SOUND_IDS, SOUNDS } from '../../Scripts/echo2/SoundBank.ts';
import {
    airCutoff,
    allocate,
    chainNote,
    CHAIN_WINDOW,
    createMix,
    createSlots,
    distanceGain,
    LADDER,
    occluded,
    pickVariant,
    roll,
    surfaceUnder,
    trialTick,
    underCeiling,
    zoneMix,
} from '../../Scripts/echo2/SoundRules.ts';
import { pickPerch, soundscapeOf } from '../../Scripts/echo2/Soundscape.ts';
import type { SimEvent } from '../../Scripts/echo2/Types.ts';

const AUDIO = fileURLToPath(new URL('../../wwwroot/assets/echo2/audio/', import.meta.url));
const ids = (list: CueList) => list.items.slice(0, list.count).map((c) => c.id);

void test('réglages audio : valeurs par défaut, relecture bornée, sauvegardés avec les commandes', () => {
    assert.deepEqual(readAudio(null), defaultAudio());
    const a = readAudio({ master: 3, effects: -1, ambience: 'fort', music: 0.25, ui: 0.5, mono: true });
    assert.deepEqual(a, { master: 1, effects: 0, ambience: defaultAudio().ambience, music: 0.25, ui: 0.5, mono: true });
    const b = readBindings({ audio: { master: 0.4, mono: true } });
    assert.equal(b.audio.master, 0.4);
    assert.equal(b.audio.mono, true);
    const store = new Map<string, string>();
    const storage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
    };
    saveBindings(b, storage);
    assert.deepEqual(loadBindings(storage).audio, b.audio);
    // Curseur : 0 coupe, 1 vaut 1, et la courbe monte toujours (perceptive : la moitié est bien plus bas que 0,5).
    assert.equal(sliderGain(0), 0);
    assert.equal(sliderGain(1), 1);
    for (let v = 0.05; v <= 1; v += 0.05) assert.ok(sliderGain(v) > sliderGain(v - 0.05));
    assert.ok(sliderGain(0.5) < 0.25);
});

void test('banque : chaque prise existe en Opus et en AAC, sourcée, et le tout pèse moins de 15 Mo', () => {
    const source = readFileSync(`${AUDIO}SOURCE.md`, 'utf8');
    for (const id of SOUND_IDS) {
        assert.ok(source.includes(`\`${id}\``), `${id} absent de SOURCE.md`);
        for (const name of soundFiles(id))
            for (const ext of ['ogg', 'm4a']) assert.ok(existsSync(`${AUDIO}${name}.${ext}`), `${name}.${ext}`);
        const d = SOUNDS[id];
        assert.ok(d.gain > 0 && d.gain <= 1 && d.max >= 1 && d.ref > 0 && d.far >= d.ref, id);
    }
    const total = readdirSync(AUDIO).reduce((s, f) => s + statSync(`${AUDIO}${f}`).size, 0);
    assert.ok(total < 15e6, `${(total / 1e6).toFixed(1)} Mo`);
    // Les sons fréquents sont discrets et variés ; les récompenses rares passent devant.
    assert.ok(SOUNDS.stepGrass.variants >= 4 && SOUNDS.stepGrass.priority < SOUNDS.memory.priority);
});

void test('prises : jamais deux fois la même de suite, toutes finissent par sortir', () => {
    const dice = { seed: 1 };
    let last = -1;
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
        const n = pickVariant(5, last, roll(dice));
        assert.ok(n >= 0 && n < 5);
        assert.notEqual(n, last);
        seen.add(n);
        last = n;
    }
    assert.equal(seen.size, 5);
    assert.equal(pickVariant(1, 0, 0.9), 0);
});

void test('voix : polyphonie par son, voix libre, vol de la moins importante, refus sinon', () => {
    const slots = createSlots(3);
    const take = (id: string, priority: number, max: number, now: number, length = 1) => {
        const i = allocate(slots, id, priority, max, now);
        if (i >= 0) Object.assign(slots[i]!, { id, priority, started: now, ends: now + length });
        return i;
    };
    assert.equal(take('pas', 3, 2, 0), 0);
    assert.equal(take('pas', 3, 2, 0.1), 1);
    assert.equal(take('pas', 3, 2, 0.2), 0, 'au-delà de 2 pas : le plus ancien est repris');
    assert.equal(take('cloche', 9, 1, 0.3), 2);
    assert.equal(take('oiseau', 1, 3, 0.4), -1, 'plus rien de moins important : refusé');
    assert.equal(take('souvenir', 10, 1, 0.5), 1, 'le pas le plus ancien cède');
    assert.equal(take('oiseau', 1, 3, 5), 0, 'voix libérée à la fin du son');
});

void test('éclats enchaînés : la gamme monte, alterne au sommet, repart après une pause', () => {
    const c = { step: 0, last: -10 };
    const notes = Array.from({ length: 14 }, (_, i) => chainNote(c, i * 0.2));
    assert.deepEqual(notes.slice(0, LADDER.length), [...LADDER]);
    assert.deepEqual(notes.slice(LADDER.length), [19, 21, 19, 21]);
    assert.equal(chainNote(c, 2.8 + CHAIN_WINDOW + 0.1), 0);
});

void test('minuteur : un tic par seconde, puis par demi- et quart de seconde, pressant à la fin', () => {
    let count = 0;
    let urgent = 0;
    for (let left = 12; left > 0; left -= 1 / 120) {
        const t = trialTick(left, Math.max(0, left - 1 / 120));
        if (t) count += 1;
        if (t === 2) urgent += 1;
    }
    // 12 → 5 : 7 tics ; 5 → 2,5 : 5 ; 2,5 → 0 : une dizaine (le passage à 0 ne sonne pas : c'est la fin).
    assert.ok(count >= 21 && count <= 23, `${count} tics`);
    assert.ok(urgent >= 10 && urgent <= 12, `${urgent} tics pressants`);
});

void test('distance : volume décroissant jusqu’à zéro à la portée ; l’air retire les aigus au loin', () => {
    let previous = Infinity;
    for (let d = 0; d <= 40; d += 1) {
        const g = distanceGain(d, 3, 40);
        assert.ok(g <= previous);
        previous = g;
    }
    assert.equal(distanceGain(2, 3, 40), 1);
    assert.equal(distanceGain(40, 3, 40), 0);
    assert.ok(airCutoff(80) < airCutoff(20) && airCutoff(2) === 20000);
});

const forest = buildForest();

void test('surfaces : sente, herbe, pierres de gué, nénuphar, tronc, plateau moussu, corniche, eau', () => {
    assert.equal(surfaceUnder(forest, 2, 0, 0), 'dirt');
    assert.equal(surfaceUnder(forest, 4, 0, -8), 'grass');
    assert.equal(surfaceUnder(forest, 33, 0.2, 0), 'stone');
    assert.equal(surfaceUnder(forest, 45.5, -0.6, 0.7), 'pad');
    assert.equal(surfaceUnder(forest, 35, 0.35, -13.9), 'wood');
    assert.equal(surfaceUnder(forest, 100, 9, -8), 'grass');
    assert.equal(surfaceUnder(forest, 76.5, 3.2, 9), 'stone');
    assert.equal(surfaceUnder(forest, 115, 24, -2.5), 'wood');
    assert.equal(surfaceUnder(forest, 36, -0.75, 20), 'water');
});

void test('paysage sonore : rivière du Gué et ruisseau du plateau, cascade, lac, Source, lucioles, perchoirs', () => {
    const s = soundscapeOf(forest);
    assert.equal(s.rivers.length, 2);
    assert.equal(s.rivers[0]!.x, 30);
    assert.equal(s.falls.length, 1);
    assert.equal(s.lake?.x, 140);
    assert.deepEqual(s.source, { x: 200, y: 1.5, z: 0 });
    assert.equal(s.fireflies.length, 15);
    assert.ok(s.perches.length / 3 > 20);
    const out = { x: 0, y: 0, z: 0 };
    const dice = { seed: 3 };
    for (let i = 0; i < 50; i += 1) {
        pickPerch(s.perches, 60, 0, 0, dice, out);
        assert.ok(Math.hypot(out.x - 60, out.z) <= 34 && out.y > 2);
    }
});

void test('occlusion : la cascade s’entend en face, assourdie derrière la falaise ; plafond de la grotte', () => {
    const fall = soundscapeOf(forest).falls[0]!;
    const at = { x: fall.x, y: 4, z: fall.z + fall.d / 2 };
    assert.equal(occluded(forest.solids, 70, 2, 0, at.x, at.y, at.z), false, 'depuis la rive');
    assert.equal(occluded(forest.solids, 110, 10, 6, at.x, at.y, at.z), true, 'du plateau, la falaise masque la chute');
    assert.equal(underCeiling(forest.solids, 82.5, 0, -1), true, 'grotte derrière la chute');
    assert.equal(underCeiling(forest.solids, 20, 0, 0), false);
});

void test('zones : sous-bois, hauteurs (plus de vent), lac (ni insectes ni chants proches), grotte (réverbération)', () => {
    const lake = soundscapeOf(forest).lake;
    const m = (x: number, y: number, z: number, cave = false) => ({ ...zoneMix(x, y, z, lake, cave, createMix()) });
    const glade = m(10, 0, 0);
    const high = m(100, 9, 0);
    const water = m(170, 3, -10);
    const cave = m(82.5, 0, -1, true);
    assert.ok(high.wind > glade.wind && high.insects < glade.insects);
    assert.ok(water.insects < 0.1 && water.birds < glade.birds && water.wind > glade.wind);
    assert.ok(cave.reverb > glade.reverb * 2 && cave.wind < glade.wind);
});

/** Une partie du Bois des Sources prête à recevoir des événements, et ses signaux. */
function setup() {
    const room = buildForest();
    const s = createState(room);
    const m = createCueMemory(room, s);
    return { room, s, m, out: createCueList() };
}

void test('événements : saut et pas, réception lourde, plongée sans double pas, éclats qui montent', () => {
    const { room, s, m, out } = setup();
    eventCues(['jump'], s, room, m, 0, out);
    assert.deepEqual(ids(out), ['jump', 'stepDirt']);
    out.count = 0;
    s.landSpeed = -18;
    eventCues(['land'], s, room, m, 1, out);
    assert.deepEqual(ids(out), ['stepDirt', 'landHeavy']);
    out.count = 0;
    eventCues(['land', 'poundLand'], s, room, m, 2, out);
    assert.deepEqual(ids(out), ['poundImpact', 'stepDirt']);
    out.count = 0;
    eventCues(['shard', 'shard'], s, room, m, 3, out);
    eventCues(['shard'], s, room, m, 3.2, out);
    assert.deepEqual(
        out.items.slice(0, 3).map((c) => c.semis),
        [0, 2, 4]
    );
    out.count = 0;
    eventCues(['jump', 'jump'], s, room, m, 4, out);
    assert.equal(
        ids(out).filter((i) => i === 'jump').length,
        1,
        'un événement répété sur plusieurs pas compte une fois'
    );
});

void test('événements : chute à l’eau (gerbe là où il est tombé, sans « aïe »), coup d’un Ronceur, jalon', () => {
    const { room, s, m, out } = setup();
    Object.assign(m, { lastX: 40, lastY: -1, lastZ: 3 });
    eventCues(['splash', 'hurt', 'respawn'], s, room, m, 0, out);
    assert.deepEqual(ids(out), ['splash', 'respawn']);
    assert.deepEqual([out.items[0]!.x, out.items[0]!.flat], [40, true]);
    out.count = 0;
    eventCues(['hurt'], s, room, m, 1, out);
    assert.deepEqual(ids(out), ['hurt']);
    out.count = 0;
    s.checkpoint = 1;
    eventCues(['checkpoint'], s, room, m, 2, out);
    assert.deepEqual([out.items[0]!.id, out.items[0]!.x, out.items[0]!.z], ['checkpoint', 88, -1.6]);
});

void test('événements : cosse, coque, cosse dorée et buisson sonnent à leur place ; Ronceur vaincu à la sienne', () => {
    const { room, s, m, out } = setup();
    const caches = room.caches!;
    const husk = caches.findIndex((c) => c.kind === 'husk' && !c.golden);
    const shell = caches.findIndex((c) => c.kind === 'shell');
    const golden = caches.findIndex((c) => c.golden);
    const bush = caches.findIndex((c) => c.kind === 'bush');
    s.caches[husk]!.open = 1e-3;
    s.caches[shell]!.open = 1e-3;
    eventCues(['break'], s, room, m, 0, out);
    assert.deepEqual(ids(out).toSorted(), ['huskBreak', 'shellBreak']);
    assert.equal(out.items[ids(out).indexOf('huskBreak')]!.x, caches[husk]!.x);
    out.count = 0;
    s.caches[golden]!.open = 1e-3;
    eventCues(['break'], s, room, m, 1, out);
    assert.ok(ids(out).includes('goldenBreak'));
    out.count = 0;
    s.caches[bush]!.shake = 0.6;
    eventCues(['rustle'], s, room, m, 2, out);
    assert.deepEqual([out.items[0]!.id, out.items[0]!.x], ['bushRustle', caches[bush]!.x]);
    out.count = 0;
    s.foes[2]!.defeated = 1e-3;
    eventCues(['defeat'], s, room, m, 3, out);
    assert.deepEqual([out.items[0]!.id, out.items[0]!.x], ['foeDefeat', s.foes[2]!.x]);
    const every: SimEvent[] = [
        'glide',
        'grab',
        'climb',
        'attack',
        'skid',
        'pivot',
        'crouch',
        'pound',
        'dive',
        'memory',
    ];
    out.count = 0;
    eventCues(every, s, room, m, 4, out);
    assert.equal(out.count, every.length, 'chaque mouvement a son son');
});

void test('pas : un son par pied posé (vraie foulée), selon la surface ; à défaut, cadence de la vitesse', () => {
    const { room, s, m, out } = setup();
    s.vx = 7;
    motionCues(s, room, m, 10, 1 / 60, out, false);
    assert.equal(out.count, 0, 'premier relevé du compteur : rien');
    motionCues(s, room, m, 10, 1 / 60, out, false);
    motionCues(s, room, m, 11, 1 / 60, out, false);
    assert.deepEqual(ids(out), ['stepDirt']);
    out.count = 0;
    s.mode = 'air';
    motionCues(s, room, m, 12, 1 / 60, out, false);
    assert.equal(out.count, 0, 'pas de pas en l’air');
    const { room: r2, s: s2, m: m2, out: o2 } = setup();
    s2.vx = 7;
    for (let i = 0; i < 120; i += 1) motionCues(s2, r2, m2, -1, 1 / 120, o2, false);
    assert.ok(o2.count >= 3 && o2.count <= 5, `${o2.count} pas en 1 s de course`);
    o2.count = 0;
    for (let i = 0; i < 120; i += 1) motionCues(s2, r2, m2, -1, 1 / 120, o2, true);
    assert.equal(o2.count, 0, 'rien en pause');
});

void test('monde : pas des Ronceurs proches, nénuphar qui s’enfonce, tronc qui accoste, tic du défi', () => {
    const { room, s, m, out } = setup();
    Object.assign(s, { x: 66, y: 0, z: 4 });
    for (let i = 0; i < 120; i += 1) motionCues(s, room, m, -1, 1 / 120, out, false);
    assert.ok(ids(out).filter((i) => i === 'foeStep').length >= 3);
    out.count = 0;
    const pad = room.lives!.findIndex((l) => l.kind === 'sink');
    s.lives[pad] = 0.05;
    motionCues(s, room, m, -1, 1 / 120, out, false);
    assert.ok(ids(out).includes('padSink'));
    out.count = 0;
    const ferry = room.lives!.findIndex((l) => l.kind === 'ferry');
    let bumps = 0;
    for (let t = 0; t < 21; t += 1 / 60) {
        s.time = t;
        motionCues(s, room, m, -1, 1 / 60, out, false);
        bumps += ids(out).filter((i) => i === 'logBump').length;
        out.count = 0;
    }
    const l = room.lives![ferry]!;
    assert.ok(ferryPhase(l, 0) === 0 && bumps >= 3, `${bumps} accostages en 21 s (navettes de 21 et 15 s)`);
    s.trials[0]!.left = 12;
    m.trialLeft[0] = 12;
    s.trials[0]!.left = 10.99;
    motionCues(s, room, m, -1, 1 / 120, out, false);
    assert.ok(ids(out).includes('tick'));
});
