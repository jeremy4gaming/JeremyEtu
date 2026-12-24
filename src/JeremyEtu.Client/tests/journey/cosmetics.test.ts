// What the player wears: readable in every landscape, on their own rider and on their own trail.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three/webgpu';
import { COSMETICS, cosmeticById } from '../../Scripts/journey/meta/catalog.ts';
import { createRider } from '../../Scripts/journey/rider.ts';
import { applyCosmetics, cosmeticColor } from '../../Scripts/journey/runtime/cosmetics.ts';
import { createMetaBridge } from '../../Scripts/journey/runtime/meta-bridge.ts';
import { createState } from '../../Scripts/journey/runtime/state.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/state.ts';
import { required } from '../../Scripts/shared/required.ts';
import { readLevel } from './support/level-files.ts';
import { readModel } from './support/models.ts';

const luminance = ({ r, g, b }: THREE.Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const chosen = (id: string) => new THREE.Color(required(cosmeticById(id).color, id));
const worn = (id: string) => required(cosmeticColor(id), id);

void test('a colour keeps its hue, and is lost neither in the night nor in the pale sand', () => {
    for (const { id, color } of COSMETICS) {
        if (color === null) {
            assert.equal(cosmeticColor(id), null, `${id}: the look of the game`);
            continue;
        }
        const [asked, got] = [chosen(id), worn(id)];
        const light = luminance(got) / luminance(asked);
        for (const [index, channel] of got.toArray().entries())
            assert.ok(Math.abs(channel - required(asked.toArray()[index], 'channel') * light) < 1e-9, id);
        assert.ok(luminance(got) > 0.039, `${id}: too dark`);
    }
    assert.ok(luminance(worn('S8')) > luminance(chosen('S8')), 'the ink of the night is lightened');
    assert.ok(luminance(worn('S6')) < luminance(chosen('S6')), 'ivory is darkened');
    assert.ok(worn('B3').equals(chosen('B3')), 'brass is fine as it is');
});

void test('the player wears what is equipped, and the trail takes its colour, or the one of the landscape', async () => {
    const level = await readLevel('aube-des-dunes');
    const state = Object.assign(createState(), {
        level,
        rider: createRider(level.accentColor, await readModel('rider')),
        trailMaterial: new THREE.MeshBasicMaterial() as unknown as JourneyState['trailMaterial'],
    });
    applyCosmetics(state);
    assert.equal(state.trailMaterial?.color.getHex(), 0xffffff, 'nothing before the save is read');

    state.metaBridge = createMetaBridge(state, null);
    const { equipped } = state.metaBridge.save.cosmetics;
    const set = state.rider.userData.setCosmetics;
    const asked: Parameters<typeof set>[0][] = [];
    state.rider.userData.setCosmetics = (colors) => {
        asked.push(colors);
        set(colors);
    };
    applyCosmetics(state);
    assert.deepEqual(asked.pop(), { outfit: null, board: null, scarf: null });
    assert.ok(state.trailColor.equals(new THREE.Color(level.accentColor)));

    Object.assign(equipped, { outfit: 'O3', board: 'B2', scarf: 'S5', trail: 'T2' });
    applyCosmetics(state);
    assert.deepEqual(asked.pop(), { outfit: worn('O3'), board: worn('B2'), scarf: worn('S5') });
    assert.ok(state.trailColor.equals(worn('T2')) && state.trailMaterial?.color.equals(worn('T2')));
});
