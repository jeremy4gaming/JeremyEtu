// Echo v2, bibliothèque de ressources : catalogue, paliers de qualité, niveaux de détail, partage versionné / local,
// éclaircissement du feuillage en cartes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Document, type Node } from '@gltf-transform/core';
import {
    MODELS,
    SKIES,
    TEXTURES,
    defaultLods,
    forDistrict,
    lodFor,
    modelLodPath,
    skyPath,
    texturePath,
    tierChain,
    tierFor,
} from '../../Scripts/echo2/AssetCatalog.ts';
import { isVersioned, tierOf } from '../../tools/echo2-assets/manifest.ts';
import { assetOf } from '../../tools/echo2-assets/split.ts';
import { baseName, gltfIO, hash01, thinCards } from '../../tools/echo2-assets/models.ts';

void test('catalogue : identifiants uniques, chaque quartier fourni, ce que le niveau utilise est marqué', () => {
    const ids = [...TEXTURES, ...SKIES, ...MODELS].map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const d of ['foret', 'gorge', 'canopee', 'lac', 'ruines', 'prairie', 'montagne', 'grottes'] as const) {
        const offer = forDistrict(d);
        assert.ok(offer.textures.length >= 4, `${d} : textures`);
        assert.ok(offer.skies.length >= 1, `${d} : ciel`);
        assert.ok(offer.models.length >= 2, `${d} : modèles`);
    }
    // Les six textures et dix modèles du Bois des Sources.
    assert.equal(TEXTURES.filter((t) => t.core).length, 6);
    assert.equal(MODELS.filter((m) => m.core).length, 10);
});

void test('paliers : ultra 4K, haute 4K sauf petite mémoire, moyenne 2K, basse 1K ; repli vers le bas', () => {
    assert.equal(tierFor('ultra'), '4k');
    assert.equal(tierFor('high'), '4k');
    assert.equal(tierFor('high', 4), '2k');
    assert.equal(tierFor('medium', 8), '2k');
    assert.equal(tierFor('low'), '1k');
    assert.deepEqual(tierChain('4k'), ['4k', '2k', '1k']);
    assert.deepEqual(tierChain('1k'), ['1k']);
    assert.equal(texturePath('mossy_rock', 'nor', '4k'), 'assets/echo2/lib/tex/mossy_rock/4k/nor.ktx2');
    assert.equal(skyPath('x', '2k'), 'assets/echo2/lib/sky/x_2k.hdr');
    assert.equal(modelLodPath('fern_02', 1), 'assets/echo2/lib/models/fern_02/lod1.glb');
});

void test('niveaux de détail : plafonds décroissants ; ultra garde le détail plus loin que basse', () => {
    assert.deepEqual(defaultLods(20_000), [20_000, 5_000, 1_250]);
    assert.deepEqual(defaultLods(1_762_064), [150_000, 30_000, 4_000]);
    assert.equal(lodFor(40, 'ultra'), 0);
    assert.equal(lodFor(40, 'low'), 2);
    assert.equal(lodFor(10, 'low'), 1);
    assert.equal(lodFor(500, 'ultra', 2), 1);
});

void test('dépôt : tout ce que le site contient est versionné, 4K compris', () => {
    assert.equal(tierOf('assets/echo2/lib/tex/a/4k/diff.ktx2'), '4k');
    assert.equal(tierOf('assets/echo2/lib/sky/kloofendal_48d_partly_cloudy_puresky_2k.hdr'), '2k');
    assert.equal(tierOf('assets/echo2/lib/models/fern_02/lod0.glb'), null);
    assert.ok(isVersioned('assets/echo2/lib/models/fern_02/lod0.glb'));
    assert.ok(isVersioned('assets/echo2/lib/tex/mossy_rock/1k/diff.jpg'));
    assert.ok(isVersioned('assets/echo2/lib/tex/mossy_rock/2k/nor.ktx2'));
    assert.ok(isVersioned('assets/echo2/lib/tex/mossy_rock/4k/nor.ktx2'));
    assert.ok(isVersioned('assets/echo2/lib/sky/kloofendal_48d_partly_cloudy_puresky_4k.hdr'));
});

void test('partage site / cache : ressource d’un chemin de la bibliothèque', () => {
    assert.equal(assetOf('tex/mossy_rock'), 'mossy_rock');
    assert.equal(assetOf('models/fern_02'), 'fern_02');
    assert.equal(assetOf('sky/qwantani_night_puresky_4k.hdr'), 'qwantani_night_puresky');
});

void test('modèles : nom de base des textures sans palier ; hachage stable dans [0, 1)', () => {
    assert.deepEqual(baseName('textures/fern_02_nor_gl_1k.jpg'), { name: 'fern_02_nor_gl', ext: 'jpg' });
    assert.deepEqual(baseName('textures/twig_diff_4k.png'), { name: 'twig_diff', ext: 'png' });
    for (let i = 0; i < 1000; i += 1) {
        const h = hash01(i);
        assert.ok(h >= 0 && h < 1);
    }
    assert.equal(hash01(42), hash01(42));
});

void test('feuillage : on garde à peu près la part voulue de cartes entières, agrandies autour de leur centre', () => {
    const doc = new Document();
    const cards = 400;
    const pos = new Float32Array(cards * 4 * 3);
    const idx = new Uint32Array(cards * 6);
    for (let c = 0; c < cards; c += 1) {
        const x = c * 3;
        const corners = [
            [x, 0, 0],
            [x + 1, 0, 0],
            [x + 1, 1, 0],
            [x, 1, 0],
        ];
        corners.forEach((p, k) => pos.set(p, (c * 4 + k) * 3));
        idx.set([c * 4, c * 4 + 1, c * 4 + 2, c * 4, c * 4 + 2, c * 4 + 3], c * 6);
    }
    const prim = doc
        .createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx));
    assert.ok(thinCards(prim, 0.25));
    const kept = prim.getIndices()!.getCount() / 6;
    assert.ok(kept > cards * 0.18 && kept < cards * 0.32, `${kept} cartes gardées`);
    // Chaque carte gardée est agrandie de 1/√0,25 = 2, bornée à 1,6 : largeur 1,6.
    const p = prim.getAttribute('POSITION')!.getArray()!;
    const first = prim.getIndices()!.getArray()![0]!;
    const card = first - (first % 4);
    assert.ok(Math.abs(p[(card + 1) * 3]! - p[card * 3]! - 1.6) < 1e-5);
    // Trop peu d'îlots (une seule pièce) : refus, la simplification classique prend le relais.
    const one = doc
        .createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(9)))
        .setIndices(
            doc
                .createAccessor()
                .setType('SCALAR')
                .setArray(new Uint32Array([0, 1, 2]))
        );
    assert.equal(thinCards(one, 0.5), false);
});

void test('LOD0 des modèles du niveau : mêmes pièces, dans le même ordre et aux mêmes boîtes que la collision', async () => {
    const { PROP_SHAPES } = await import('../../Scripts/echo2/PropShapeTable.ts');
    const io = await gltfIO();
    for (const m of MODELS.filter((x) => x.core)) {
        const doc = await io.read(fileURLToPath(new URL(`../../wwwroot/${modelLodPath(m.id, 0)}`, import.meta.url)));
        const boxes: number[][] = [];
        const visit = (node: Node) => {
            for (const p of node.getMesh()?.listPrimitives() ?? []) {
                const pos = p.getAttribute('POSITION')!;
                boxes.push([...pos.getMin([0, 0, 0]), ...pos.getMax([0, 0, 0])]);
            }
            node.listChildren().forEach(visit);
        };
        doc.getRoot().getDefaultScene()!.listChildren().forEach(visit);
        const table = PROP_SHAPES[m.id]!;
        assert.equal(boxes.length, table.length, m.id);
        boxes.forEach((b, i) => b.forEach((v, k) => assert.ok(Math.abs(v - table[i]![k]!) < 0.01, `${m.id} ${i}`)));
    }
});
