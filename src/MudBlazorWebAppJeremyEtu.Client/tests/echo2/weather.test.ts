// Echo v2 : cycle météo (Weather.ts). Beau temps au départ, averse puis éclaircie en mode automatique, transitions
// douces, humidité qui monte sous la pluie et sèche lentement, modes imposés et réglage relu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherCycle, FIRST_CLEAR, flashAt, nextLightning, PHASES } from '../../Scripts/echo2/Weather.ts';
import { defaultVideo, readBindings } from '../../Scripts/echo2/Bindings.ts';

const run = (cycle: ReturnType<typeof createWeatherCycle>, seconds: number, dt = 1 / 30) => {
    let maxStep = 0;
    let last = { ...cycle.state };
    for (let t = 0; t < seconds; t += dt) {
        const s = cycle.update(dt);
        maxStep = Math.max(maxStep, Math.abs(s.rain - last.rain), Math.abs(s.overcast - last.overcast));
        last = { ...s };
    }
    return maxStep;
};

void test('automatique : beau temps au départ, puis averse, puis éclaircie qui sèche', () => {
    const cycle = createWeatherCycle('auto');
    run(cycle, FIRST_CLEAR - 5);
    assert.equal(cycle.state.rain, 0);
    assert.ok(cycle.state.overcast < 0.01);
    // Le ciel se couvre, puis il pleut.
    const jump = run(cycle, PHASES.gathering[1] + 40);
    assert.equal(cycle.phase, 'shower');
    assert.ok(cycle.state.overcast > 0.8, `couvert ${cycle.state.overcast}`);
    assert.ok(cycle.state.rain > 0.6, `pluie ${cycle.state.rain}`);
    assert.ok(jump < 0.02, 'transitions douces (aucun saut d’une image à l’autre)');
    const wet = cycle.state.wetness;
    assert.ok(wet > 0.6, `humidité ${wet}`);
    // Fin de l'averse : la pluie cesse, l'humidité baisse lentement (encore mouillé une minute après).
    run(cycle, PHASES.shower[1] + PHASES.clearing[1]);
    assert.ok(cycle.state.rain < 0.05);
    assert.ok(cycle.state.wetness > 0.2 && cycle.state.wetness < 1);
    assert.equal(cycle.phase, 'clear');
    run(cycle, 100);
    assert.ok(cycle.state.wetness < 0.25, `sèche au soleil ${cycle.state.wetness}`);
});

void test('modes imposés : toujours beau, pluie tout de suite, retour doux', () => {
    const clear = createWeatherCycle('clear');
    run(clear, 400);
    assert.equal(clear.state.rain, 0);
    const rain = createWeatherCycle('rain');
    assert.equal(rain.state.rain, 1);
    run(rain, 30);
    assert.ok(rain.state.rain > 0.95 && rain.state.wetness > 0.9);
    rain.setMode('clear');
    rain.update(1 / 30);
    assert.ok(rain.state.rain > 0.9, 'pas de coupure brusque');
    run(rain, 60);
    assert.ok(rain.state.rain < 0.01 && rain.state.overcast < 0.05);
});

void test('réglage « Météo » : automatique par défaut, relu des options sauvegardées', () => {
    assert.equal(defaultVideo().weather, 'auto');
    assert.equal(readBindings({ video: { weather: 'rain' } }).video.weather, 'rain');
    assert.equal(readBindings({ video: { weather: 'neige' } }).video.weather, 'auto');
});

void test('éclairs : espacés, à distance plausible, éclat bref en deux battements', () => {
    let k = 1;
    const random = () => (k = (k * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 50; i += 1) {
        const n = nextLightning(random);
        assert.ok(n.wait >= 14 && n.wait <= 44);
        assert.ok(n.distance >= 500 && n.distance <= 3000);
    }
    assert.equal(flashAt(-0.1), 0);
    assert.ok(flashAt(0) > 0.9);
    assert.ok(flashAt(0.15) > flashAt(0.12), 'second battement');
    assert.equal(flashAt(0.7), 0);
});
