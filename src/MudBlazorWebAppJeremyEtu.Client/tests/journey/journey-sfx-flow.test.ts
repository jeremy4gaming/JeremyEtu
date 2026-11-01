import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIOME_ROOTS, SFX_EVENTS, SPIN_STEPS } from '../../Scripts/journey/Sfx.ts';
import type { SfxInput } from '../../Scripts/journey/Sfx.ts';
import { THEMES } from '../../Scripts/journey/Music.ts';
import {
    audioRig,
    built,
    defined,
    eventTime,
    eventValue,
    firstValue,
    itemAt,
    lastEvent,
    midiPitch,
    seeded,
    sfxOn,
} from './journey-sfx-helpers.ts';
import type { AudioRig, RigNode, Sfx } from './journey-sfx-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('Flow V4 cues: every new event plays, is distinct and its tonal notes stay in the key of every theme', () => {
    const V4 = [
        'carve',
        'perfect',
        'boost',
        'spin',
        'chain',
        'closeCall',
        'gapClear',
        'rockHit',
        'flowStart',
        'flowEnd',
        'stormWarn',
        'stormCaught',
    ];
    for (const name of V4) assert.ok(SFX_EVENTS.includes(name), name);
    const TONAL: [string, SfxInput?][] = [
        ['perfect'],
        ['perfect'],
        ['perfect'],
        ['chain', { count: 4 }],
        ['chain', { count: 9, special: true }],
        ['closeCall'],
        ['gapClear', { width: 3 }],
        ['gapClear', { width: 14, close: true }],
        ['flowStart', { level: 1 }],
        ['flowStart', { level: 3 }],
        ['flowEnd'],
        ['stormWarn', { level: 3 }],
        ['stormCaught'],
        ...[1, 2, 3, 4, 5, 6].flatMap<[string, SfxInput?]>((turn) => [
            ['spin', { turn }],
            ['spin', { turn, back: true }],
        ]),
    ];
    for (const [id, theme] of Object.entries(THEMES)) {
        const key = new Set(theme.chords.flat().map((note) => note % 12));
        const rig = audioRig();
        const sfx = sfxOn(rig, seeded(21));
        sfx.setBiome(id);
        let time = 10;
        for (const [name, params] of TONAL) {
            time += 3;
            rig.tick(time);
            assert.equal(sfx.play(name, params), true, `${id} ${name}`);
        }
        const pitches = rig.sources
            .filter((item) => item.kind === 'oscillator')
            .map((item) => midiPitch(firstValue(item.frequency)))
            .filter((pitch) => Math.abs(pitch - Math.round(pitch)) < 0.25)
            .map(Math.round);
        assert.ok(pitches.length > 40);
        assert.deepEqual(
            pitches.filter((pitch) => !key.has(pitch % 12)),
            [],
            `${id}: Flow V4 cues outside the key`
        );
        sfx.dispose();
    }
});

void test('Flow V4 spin whirr: one chord tone higher per turn, a distinct back-flip timbre, capped', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, () => 0.5);
    const spin = (turn: number, back: boolean) => {
        rig.tick(rig.context.currentTime + 1);
        const { played, created } = built(rig, sfx, 'spin', { turn, back });
        assert.equal(played, true);
        const oscillator = defined(created.find((item) => item.kind === 'oscillator'));
        const band = defined(created.find((item) => item.kind === 'filter'));
        const gains = created.filter((item) => item.kind === 'gain');
        return {
            oscillator,
            type: oscillator.type,
            pitch: midiPitch(firstValue(oscillator.frequency)),
            band: firstValue(band.frequency),
            attack: eventTime(itemAt(itemAt(gains, 1).gain.events, 1)),
        };
    };
    const root = required(BIOME_ROOTS['aube-des-dunes'], 'BIOME_ROOTS.aube-des-dunes');
    const front = [1, 2, 3, 4].map((turn) => spin(turn, false));
    front.forEach((item, index) =>
        assert.ok(Math.abs(item.pitch - (root + itemAt(SPIN_STEPS, index))) < 0.1, `turn ${index + 1}`)
    );
    for (let index = 1; index < front.length; index++) {
        assert.ok(
            itemAt(front, index).pitch > itemAt(front, index - 1).pitch &&
                itemAt(front, index).band > itemAt(front, index - 1).band,
            'double < triple < quad'
        );
    }
    const back = [1, 2, 3, 4].map((turn) => spin(turn, true));
    for (let index = 0; index < 4; index++) {
        assert.equal(itemAt(front, index).type, 'sine');
        assert.equal(itemAt(back, index).type, 'triangle', 'back flips are hollower');
        assert.ok(itemAt(back, index).pitch < itemAt(front, index).pitch - 11, 'an octave under the front whirr');
        assert.ok(itemAt(back, index).band < itemAt(front, index).band, 'a darker band');
    }
    assert.ok(
        Math.abs(spin(9, false).pitch - (root + required(SPIN_STEPS.at(-1), 'top spin step'))) < 0.1,
        'beyond quad stays on the top step'
    );
    // Same instant spam: gap + max 2.
    rig.tick(rig.context.currentTime + 2);
    let count = 0;
    for (let index = 0; index < 10; index++) if (sfx.play('spin', { turn: 2 })) count++;
    assert.ok(count <= 2 && sfx.stats().active <= 2);
    sfx.dispose();
});

void test('Flow V4 impacts: rock hits thud and scatter debris, chasm falls drop away, the storm catch is not a wipeout', () => {
    const shape = (name: string, params?: SfxInput, seed = 40) => {
        const rig = audioRig();
        const sfx = sfxOn(rig, seeded(seed));
        const { played, created } = built(rig, sfx, name, params);
        assert.equal(played, true, name);
        sfx.dispose();
        return {
            created,
            kinds: created.map((item) => item.kind).join(','),
            hisses: created.filter((item) => item.kind === 'buffer').length,
            tones: created
                .filter((item) => item.kind === 'oscillator')
                .map((item) => Math.round(firstValue(item.frequency))),
        };
    };
    const generic = shape('wipeout');
    const rock = shape('wipeout', { cause: 'rock' });
    const pillar = shape('wipeout', { cause: 'pillar' });
    const chasm = shape('wipeout', { cause: 'chasm' });
    const caught = shape('stormCaught');
    const stumble = shape('rockHit', { kind: 'rock' });
    assert.equal(shape('wipeout', { cause: 'volcano' }).kinds, generic.kinds, 'unknown causes keep the sand tumble');
    const signatures = new Set(
        [generic, rock, chasm, caught, stumble].map((item) => `${item.kinds}|${item.tones.join('/')}`)
    );
    assert.equal(signatures.size, 5);
    assert.ok(rock.hisses >= 7 && stumble.hisses >= 6, 'debris: several pebble ticks');
    assert.ok(Math.min(...rock.tones) < 90, 'a low body thud');
    assert.ok(Math.min(...pillar.tones) < Math.min(...rock.tones), 'pillars are heavier');
    assert.ok(caught.tones.length >= 3 && caught.hisses >= 3);
    // Debris ticks vary per hit (pitch and timing).
    const debris = (seed: number) =>
        shape('rockHit', { kind: 'rock' }, seed)
            .created.filter((item) => item.kind === 'filter')
            .map((item) => Math.round(firstValue(item.frequency)));
    assert.notDeepEqual(debris(1), debris(2));
});

void test('Flow V4 chains, near misses, chasms, perfect launches: climbing, rotated and rate-limited', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(50));
    const firstPitch = (name: string, params?: SfxInput) => {
        rig.tick(rig.context.currentTime + 1);
        const { played, created } = built(rig, sfx, name, params);
        assert.equal(played, true);
        return created.filter((item) => item.kind === 'oscillator').map((item) => firstValue(item.frequency));
    };
    // « Enchaînement ×N » climbs with N and gets longer; named chains bloom.
    const chains = [4, 5, 6, 7].map((count) => firstPitch('chain', { count }));
    for (let index = 1; index < chains.length; index++) {
        assert.ok(
            itemAt(itemAt(chains, index), 0) > itemAt(itemAt(chains, index - 1), 0),
            'each callout starts higher'
        );
        assert.ok(itemAt(chains, index).length >= itemAt(chains, index - 1).length);
    }
    assert.ok(firstPitch('chain', { count: 5, special: true }).length > itemAt(chains, 1).length, 'named chain bloom');
    // Perfect launch chime rotates its figure: three plays, three figures.
    const figures = new Set([0, 1, 2].map(() => firstPitch('perfect').map(Math.round).join('/')));
    assert.equal(figures.size, 3);
    // Near miss: a panned sweep across the stereo field.
    rig.tick(rig.context.currentTime + 1);
    const { created } = built(rig, sfx, 'closeCall');
    const sweep = created.find((item) => item.kind === 'panner' && item.pan.events.length);
    assert.ok(sweep && firstValue(sweep.pan) < 0 && eventValue(lastEvent(sweep.pan)) > 0);
    // Chasm resonance deepens (rings longer) with width; « au ras » adds the whoosh.
    const ringOf = (ringNodes: RigNode[]) =>
        Math.max(
            ...ringNodes
                .filter((item) => item.kind === 'gain' && item.gain.events.length)
                .map((item) => eventTime(lastEvent(item.gain)))
        );
    rig.tick(rig.context.currentTime + 1);
    const narrowAt = rig.context.currentTime;
    const narrow = built(rig, sfx, 'gapClear', { width: 3 });
    assert.equal(built(rig, sfx, 'gapClear', { width: 14, close: true }).played, false, 'gap between chasm cues');
    rig.tick(rig.context.currentTime + 1);
    const closeAt = rig.context.currentTime;
    const close = built(rig, sfx, 'gapClear', { width: 14, close: true });
    assert.ok(ringOf(close.created) - closeAt > ringOf(narrow.created) - narrowAt + 0.3, 'a wider chasm rings longer');
    assert.ok(close.created.length > narrow.created.length);
    assert.ok(!narrow.created.some((item) => item.kind === 'panner' && item.pan.events.length));
    assert.ok(
        close.created.some((item) => item.kind === 'panner' && item.pan.events.length),
        'close chasm: whoosh-by'
    );
    // Rate limits: a burst of the same cue in one instant plays once.
    rig.tick(rig.context.currentTime + 2);
    for (const name of [
        'chain',
        'closeCall',
        'gapClear',
        'flowStart',
        'stormWarn',
        'stormCaught',
        'boost',
        'perfect',
    ]) {
        let played = 0;
        for (let index = 0; index < 6; index++) if (sfx.play(name, { count: 5, level: 2 })) played++;
        assert.equal(played, 1, name);
    }
    // A jump flagged perfect also plays the perfect cue (one extra voice), a plain jump does not.
    rig.tick(rig.context.currentTime + 2);
    const before = sfx.stats().played;
    sfx.play('jump', { charge: 0.5 });
    assert.equal(sfx.stats().played, before + 1);
    rig.tick(rig.context.currentTime + 1);
    sfx.play('jump', { charge: 0.5, perfect: true });
    assert.equal(sfx.stats().played, before + 3);
    // Stretch grabs hold the cloth: a longer graph than the snap.
    rig.tick(rig.context.currentTime + 1);
    const snap = built(rig, sfx, 'grab').created.length;
    rig.tick(rig.context.currentTime + 1);
    assert.ok(built(rig, sfx, 'grab', { stretch: true }).created.length > snap);
    sfx.dispose();
});

interface MixState {
    turns: number;
    repeats: number;
    firstNodes: Map<string, string>;
}

function playGroundedCarve(sfx: Sfx, random: () => number, carve: { speed: number; pump: number }) {
    carve.speed = 20 + 30 * random();
    carve.pump = random() < 0.5 ? 1 : 0;
    sfx.play('carve', carve);
}

function playAirborneSpin(sfx: Sfx, random: () => number, cycle: number, mix: MixState) {
    const turn = Math.floor((cycle - 0.35) / 0.3);
    if (turn > mix.turns) {
        mix.turns = turn;
        sfx.play('spin', { turn, back: random() < 0.4 });
    }
}

function playLandingCluster(rig: AudioRig, sfx: Sfx, random: () => number, mix: MixState) {
    const cluster: [string, SfxInput?][] = [
        ['landClean', { turns: 2 }],
        ['boost', { amount: 4 * random() }],
        ['chain', { count: 4 + Math.floor(random() * 6) }],
        ['pickup'],
    ];
    for (const [name, params] of cluster) {
        const before = rig.nodes.length;
        if (sfx.play(name, params)) {
            const pitch = defined(
                rig.nodes.slice(before).find((item) => item.kind === 'oscillator' || item.kind === 'filter')
            );
            const signature = `${firstValue(pitch.frequency)}|${required(rig.nodes[before], `rig.nodes[${before}]`).gain.value}`;
            if (mix.firstNodes.get(name) === signature) mix.repeats++;
            mix.firstNodes.set(name, signature);
        }
    }
}

function playPeriodicCues(sfx: Sfx, frame: number, random: () => number) {
    if (frame % 211 === 0) sfx.play(random() < 0.5 ? 'closeCall' : 'gapClear', { width: 8, close: random() < 0.3 });
    if (frame % 397 === 0) sfx.play('stormWarn', { level: 1 + Math.floor(random() * 3) });
    if (frame % 1200 === 0) sfx.play('flowStart', { level: 1 + Math.floor(random() * 3) });
    if (frame % 1200 === 600) sfx.play('flowEnd');
    if (frame % 2900 === 0) sfx.play('wipeout', { cause: random() < 0.5 ? 'rock' : 'chasm' });
}

void test('Flow V4 mix: a ten-minute trick-heavy Flow run keeps the voice cap, leaks nothing and never repeats a cue exactly', () => {
    const rig = audioRig();
    const random = seeded(77);
    const sfx = sfxOn(rig, seeded(78));
    const carve = { speed: 20, pump: 0 };
    let peak = 0;
    const mix: MixState = { turns: 0, repeats: 0, firstNodes: new Map() };
    // 60 Hz frames: carve on the ground, spins in the air, a landing cluster
    // (land, boost, chain, perfect jump) every ~1.4 s, hazards and storm
    // warnings every few seconds, Flow every ~20 s.
    for (let frame = 0; frame < 600 * 60; frame++) {
        const time = 10 + frame / 60;
        rig.tick(time);
        const cycle = (time - 10) % 1.4;
        if (cycle < 0.35) {
            playGroundedCarve(sfx, random, carve);
            mix.turns = 0;
        } else {
            sfx.hush('carve');
            playAirborneSpin(sfx, random, cycle, mix);
        }
        if (Math.abs(cycle - 0.35) < 1 / 120) sfx.play('jump', { charge: random(), perfect: random() < 0.5 });
        if (cycle < 1 / 60) playLandingCluster(rig, sfx, random, mix);
        playPeriodicCues(sfx, frame, random);
        const active = sfx.stats().active;
        assert.ok(active <= 10, `voice cap at ${time.toFixed(2)} s: ${active}`);
        peak = Math.max(peak, active);
    }
    assert.ok(peak >= 4, `the run is busy (${peak} voices)`);
    assert.equal(mix.repeats, 0, 'no two consecutive identical landing-cluster cues');
    rig.tick(rig.context.currentTime + 5);
    assert.equal(sfx.stats().pending, 0, 'every voice ended');
    assert.ok(
        rig.nodes
            .filter((item) => item.kind !== 'destination')
            .slice(1)
            .every((item) => item.disconnected),
        'every per-play node disconnected'
    );
    assert.equal(rig.buffers, 1, 'one shared noise buffer');
    sfx.dispose();
});
