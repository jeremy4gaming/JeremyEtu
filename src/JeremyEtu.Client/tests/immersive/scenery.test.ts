import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mesh, Object3D } from 'three/webgpu';
import { createBackdrop, scrollBackdrop } from '../../Scripts/immersive/backdrop.ts';
import { CALM_LIGHT, lightAt } from '../../Scripts/immersive/light.ts';
import { animateStage, buildStage } from '../../Scripts/immersive/meshes/stage.ts';
import { BEATS_PER_BAR, barsOf, placeOf } from '../../Scripts/immersive/music/song.ts';
import { SONGS } from '../../Scripts/immersive/music/songs.ts';
import { improveRecord, parseRecords } from '../../Scripts/immersive/records.ts';
import { themeOf } from '../../Scripts/immersive/themes.ts';
import { isMesh } from '../../Scripts/shared/meshes.ts';
import { readLevels } from '../../tools/courses/files.ts';

const levels = await readLevels();
const themes = [...new Set(levels.map(({ theme }) => theme))];

function meshesOf(root: Object3D) {
    const meshes: Mesh[] = [];
    root.traverse((node) => {
        if (isMesh(node)) meshes.push(node);
    });
    return meshes;
}

function assertDrawable({ geometry }: Mesh, name: string) {
    const [position, color] = [geometry.getAttribute('position'), geometry.getAttribute('color')];
    assert.ok(position.count > 0, `${name}: nothing to draw`);
    assert.equal(color.count, position.count, name);
    for (const attribute of [position, color]) {
        assert.ok(Array.from(attribute.array).every(Number.isFinite), `${name}: invalid vertex`);
    }
}

void test('every course names a theme of the game', () => {
    for (const name of themes) assert.equal(themeOf(name).kind, name);
    assert.equal(themeOf('unknown').kind, 'neon');
});

void test('each theme has a landscape that always covers the widest screen', () => {
    for (const kind of themes) {
        const backdrop = createBackdrop(themeOf(kind), 42);
        const meshes = meshesOf(backdrop.group);
        assert.equal(meshes.length, 5, kind);
        let triangles = 0;
        for (const mesh of meshes) {
            assertDrawable(mesh, kind);
            triangles += mesh.geometry.getAttribute('position').count / 3;
        }
        assert.ok(triangles < 40_000, `${kind}: ${triangles} triangles`);
        for (const x of [-20, 0, 137, 510]) {
            scrollBackdrop(backdrop, x, -3);
            for (const layer of backdrop.layers) {
                const { geometry } = layer as Mesh;
                geometry.computeBoundingBox();
                const box = geometry.boundingBox;
                assert.ok(box && box.min.x + layer.position.x <= -22 && box.max.x + layer.position.x >= 22, kind);
            }
        }
    }
});

void test('a course is drawn with a few meshes for each screen, and what is taken has its own', () => {
    for (const level of levels) {
        const { group, objects } = buildStage(level, themeOf(level.theme));
        const moving = new Set(objects.flatMap(({ mesh }) => mesh ?? []));
        const still = meshesOf(group).filter((mesh) => !moving.has(mesh) && !moving.has(mesh.parent as Object3D));
        // Three materials for each stretch of 32 units, from 40 units before the start to 40 after the finish, and the
        // arch.
        const stretches = Math.ceil((level.length + 80) / 32) + 1;
        assert.ok(still.length <= 3 * stretches + 3, `${level.id}: ${still.length} meshes`);
        for (const mesh of still) assertDrawable(mesh, level.id);
        for (const { data, mesh } of objects) {
            if (data.type === 'Coin' || data.type === 'BigCoin') assert.ok(mesh, `${level.id}: a coin cannot go away`);
            if (mesh)
                assert.deepEqual(
                    [mesh.position.x, mesh.position.y],
                    [data.x + data.width / 2, data.y + data.height / 2]
                );
        }
    }
});

void test('the objects move with the song, and only those that are on screen', () => {
    const [level] = levels.filter(({ objects }) => objects.filter(({ type }) => type === 'Coin').length > 8);
    assert.ok(level);
    const stage = buildStage(level, themeOf(level.theme));
    const coins = stage.objects.flatMap(({ data, mesh }) => (data.type === 'Coin' && mesh ? [{ data, mesh }] : []));
    const [{ data, mesh }, last] = [coins[0]!, coins.at(-1)!];
    const { x } = mesh.position;
    const place = data.y + data.height / 2;
    const showAt = (middle: number, still = false) => {
        animateStage(stage, { x: middle, width: 26, still }, 3.2, CALM_LIGHT);
        return mesh.position.y;
    };
    assert.equal(showAt(x), place);
    assert.notEqual(mesh.rotation.y, 0);
    assert.equal(last.mesh.rotation.y, 0);
    // It rises when it comes on screen, and goes back down before it leaves.
    for (const middle of [x - 12.5, x + 12.5]) {
        assert.ok(showAt(middle) < place - 1);
        assert.equal(showAt(middle, true), place);
    }
});

void test('the light beats with the song, never more than three times a second', () => {
    for (const [id, song] of Object.entries(SONGS)) {
        const theme = themeOf(levels.find((level) => level.id === id)!.theme);
        assert.ok(song.tempo <= 180, `${id}: some people cannot stand faster flashes`);
        const beats = barsOf(song) * BEATS_PER_BAR;
        for (let beat = 0; beat < beats; beat += 1) {
            const [on, off] = [lightAt(song, theme, beat), lightAt(song, theme, beat + 0.95)];
            assert.ok(on.flash > off.flash && on.flash <= 1.8, `${id}, beat ${beat}`);
            assert.ok(on.landscape >= 0.5 && on.landscape <= 1.4, `${id}, beat ${beat}`);
        }
        assert.equal(lightAt(song, theme, -1), CALM_LIGHT);
        assert.equal(lightAt(song, theme, beats), CALM_LIGHT);
        // A drop does not look like what comes before it.
        const drop = Array.from({ length: beats }, (_, beat) => beat).find(
            (beat) => placeOf(song, Math.floor(beat / BEATS_PER_BAR)).kind === 'drop'
        )!;
        assert.notEqual(lightAt(song, theme, drop).turn, lightAt(song, theme, drop - 1).turn, id);
    }
});

void test('a record only goes up, and stored values are checked', () => {
    const records = parseRecords('{"a":40,"b":"60","c":140,"d":-3,"e":12.5}');
    assert.deepEqual(records, { a: 40 });
    assert.equal(improveRecord(records, 'a', 39), false);
    assert.equal(improveRecord(records, 'a', 71), true);
    assert.equal(improveRecord(records, null, 90), false);
    assert.deepEqual(records, { a: 71 });
    assert.deepEqual(parseRecords(null), {});
    assert.throws(() => parseRecords('{'));
});
