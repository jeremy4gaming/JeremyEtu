import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ambientLevels, musicLevels } from './journey-audio-levels.ts';
import { required } from '../../Scripts/shared/required.ts';

const valueAt = (values: readonly number[], index: number) => required(values[index], `values[${index}]`);

void test('R4 level table: music layers within 6 dB of their role, ambience under the score, weather balanced', async () => {
    const music = await musicLevels();
    const level = (name: string) => music.find((row) => row.name === name)?.rms ?? NaN;
    const mix = level('full mix · calm L0 speed 7');
    const combo = level('full mix · combo L2 speed 20');
    // The four themes play at about the same loudness.
    for (const row of music.filter((item) => item.name.startsWith('full mix')))
        assert.ok(Math.abs(row.rms - combo) < 3, row.name);
    const roles = {
        rhythm: ['bass', 'harp offbeats', 'percussion'],
        layers: ['L1 arpeggio', 'L2 descant', 'L2 fills', 'speed counter'],
        bed: ['pads (3 violins)', 'cello root'],
    };
    for (const [role, names] of Object.entries(roles)) {
        const levels = names.map((name) => level(`${name} · combo L2 speed 20`));
        const sorted = [...levels].sort((a, b) => a - b);
        const median =
            sorted.length % 2
                ? valueAt(sorted, sorted.length >> 1)
                : (valueAt(sorted, sorted.length / 2 - 1) + valueAt(sorted, sorted.length / 2)) / 2;
        levels.forEach((value, index) =>
            assert.ok(Math.abs(value - median) <= 6, `${role} ${names[index]} ${(value - median).toFixed(1)} dB`)
        );
    }
    const cues = ['sting comboBank', 'sting wipeout', 'accent (horn)'].map(level);
    for (const cue of cues)
        assert.ok(cue < combo - 4 && cue > combo - 16, 'cues sit over the running score, not on top of it');
    const ambient = ambientLevels();
    const amb = (prefix: string) => ambient.find((row) => row.name.startsWith(prefix))?.rms ?? NaN;
    const bed = amb('wind · clear, speed 28') - mix;
    assert.ok(bed > -30 && bed < -18, `wind bed ${bed.toFixed(1)} dB under the score`);
    assert.ok(amb('wind · clear, speed 7') < amb('wind · clear, speed 28') - 10, 'slow is calm');
    assert.ok(amb('sandstorm + gust') < mix - 6, 'the loudest storm stays under the score');
    const weathers = [
        'breeze (full)',
        'mist (full)',
        'drizzle (full)',
        'sandstorm (full)',
        'heat (full)',
        'storm front',
    ].map(amb);
    const sorted = [...weathers].sort((a, b) => a - b);
    const median = (valueAt(sorted, 2) + valueAt(sorted, 3)) / 2;
    for (const value of weathers)
        assert.ok(Math.abs(value - median) <= 6, `weather ${(value - median).toFixed(1)} dB off`);
});

void test('Flow V4 level table: Flow layers sit with the other layers, the storm chase stays under the score, wind rises to 52', async () => {
    const music = await musicLevels();
    const level = (name: string) => music.find((row) => row.name === name)?.rms ?? NaN;
    const combo = level('full mix · combo L2 speed 20');
    const flowMix = level('full mix · flow III speed 44');
    assert.ok(
        flowMix >= combo - 0.5 && flowMix < combo + 3,
        `Flow is fuller, not louder (${(flowMix - combo).toFixed(1)} dB)`
    );
    const layers = ['L1 arpeggio', 'L2 descant', 'L2 fills', 'speed counter']
        .map((name) => level(`${name} · combo L2 speed 20`))
        .sort((a, b) => a - b);
    const median = (valueAt(layers, 1) + valueAt(layers, 2)) / 2;
    for (const name of ['flow arpeggio', 'flow pad']) {
        const offset = level(`${name} · flow III speed 44`) - median;
        assert.ok(Math.abs(offset) <= 6, `${name} ${offset.toFixed(1)} dB from the layer median`);
    }
    assert.ok(
        level('lead · storm last chance L2 speed 20') < level('lead · combo L2 speed 20') - 3,
        'the lead dips under the storm'
    );
    const ostinato = level('storm ostinato · storm last chance L2 speed 20') - median;
    assert.ok(Math.abs(ostinato) <= 6, `ostinato ${ostinato.toFixed(1)} dB`);
    const ambient = ambientLevels();
    const amb = (prefix: string) => ambient.find((row) => row.name.startsWith(prefix))?.rms ?? NaN;
    const mix = level('full mix · calm L0 speed 7');
    assert.ok(
        amb('wind · Flow, speed 52') > amb('wind · clear, speed 40') &&
            amb('wind · clear, speed 40') > amb('wind · clear, speed 28') + 2
    );
    assert.ok(amb('wind · Flow, speed 52') < mix - 12, 'Flow wind is still a bed');
    const chase = [0.5, 0.8, 1].map((danger) => amb(`storm chase danger ${danger},`));
    assert.ok(
        valueAt(chase, 0) < valueAt(chase, 1) - 4 && valueAt(chase, 1) < valueAt(chase, 2) - 4,
        'the roar grows as the front closes in'
    );
    assert.ok(
        valueAt(chase, 2) < mix - 6 && valueAt(chase, 2) > mix - 18,
        `the wall on the rider: ${(valueAt(chase, 2) - mix).toFixed(1)} dB under the score`
    );
    assert.ok(valueAt(chase, 0) < amb('wind · clear, speed 28') + 2, 'a distant storm does not dominate the ride');
});
