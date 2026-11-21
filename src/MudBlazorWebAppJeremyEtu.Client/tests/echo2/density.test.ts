// Echo v2 : densité de jeu des deux niveaux (règles de docs/echo/densite.md, mesures de tools/echo2_density.ts).
// Les seuils déjà tenus sont de vrais tests (garde-fous contre une régression) ; les cibles pas encore atteintes sont
// marquées `todo` : elles s'affichent dans le rapport sans faire échouer la suite. Quand un lot de level design les
// atteint, retirer le `todo` de la règle correspondante.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForest } from '../../Scripts/echo2/Forest.ts';
import { buildKingdomPlan } from '../../Scripts/echo2/Kingdom.ts';
import {
    FOREST_ROUTE,
    GAP,
    KINGDOM_ROUTES,
    measureAreas,
    measureRoute,
    measureViews,
} from '../../tools/echo2_density.ts';

const forest = buildForest();
const kingdom = buildKingdomPlan().room;
const routes = Object.entries(KINGDOM_ROUTES).map(([n, pts]) => measureRoute(kingdom, n, pts));
const areas = measureAreas(kingdom, kingdom.districts ?? []);
const views = measureViews(kingdom);
const forestRoute = measureRoute(forest, 'forêt', FOREST_ROUTE);
const forestArea = measureAreas(forest, [{ name: 'forêt', x: -10, z: -30, w: 225, d: 60 }])[0]!;

/** Sortes « génériques » qui ne comptent pas dans la variété d'un quartier. */
const GENERIC = new Set(['Goutte', 'lanterne', 'objet de quête', 'husk', 'bush']);

// ——— Garde-fous (tenus aujourd'hui) ———

void test('forêt : jamais plus de 10 cases sans interaction sur le chemin, moins de 10 % du chemin nu', () => {
    assert.ok(forestRoute.longestGap <= 10, `plus long vide ${forestRoute.longestGap} cases`);
    assert.ok(forestRoute.bare < 0.1, `${(100 * forestRoute.bare).toFixed(0)} % nu`);
    assert.ok(forestArea.per10k >= 40, `${forestArea.per10k.toFixed(1)} interactions / 10 000 c²`);
});

void test('royaume : au moins une interaction tous les ~25 s sur chaque fil, et le Gué déjà dense', () => {
    for (const r of routes) assert.ok(r.longestGapSeconds < 25, `${r.name} : ${r.longestGapSeconds.toFixed(1)} s`);
    const hub = areas.find((a) => a.name === 'Le Gué des Lanternes')!;
    assert.ok(hub.per10k >= 20 && hub.empty <= 0.35, `Gué : ${hub.per10k.toFixed(1)} / 10 000 c², vide ${hub.empty}`);
});

// ——— Cibles (docs/echo/densite.md § 4) : à atteindre ———

void test(
    `R1 · fils du royaume : jamais plus de ${GAP} cases (≈ 4 s) sans interaction`,
    { todo: 'à atteindre' },
    () => {
        const bad = routes.filter((r) => r.longestGap > GAP).map((r) => `${r.name} ${r.longestGap} c`);
        assert.deepEqual(bad, []);
    }
);

void test(
    'R2 · fils du royaume : ≥ 15 interactions par minute de course et ≤ 35 % du fil nu',
    { todo: 'à atteindre' },
    () => {
        const bad = routes
            .filter((r) => r.perMinute < 15 || r.bare > 0.35)
            .map((r) => `${r.name} ${r.perMinute.toFixed(1)}/min ${(100 * r.bare).toFixed(0)} %`);
        assert.deepEqual(bad, []);
    }
);

void test(
    'R3 · quartiers : ≤ 35 % de sol marchable à plus de 15 cases de toute interaction',
    { todo: 'à atteindre' },
    () => {
        const bad = areas.filter((a) => a.empty > 0.35).map((a) => `${a.name} ${(100 * a.empty).toFixed(0)} %`);
        assert.deepEqual(bad, []);
    }
);

void test('R4 · quartiers : ≥ 20 interactions par 10 000 cases²', { todo: 'à atteindre' }, () => {
    const bad = areas.filter((a) => a.per10k < 20).map((a) => `${a.name} ${a.per10k.toFixed(1)}`);
    assert.deepEqual(bad, []);
});

void test('R5 · quartiers : ≥ 8 sortes d’interactions hors génériques', { todo: 'à atteindre' }, () => {
    const bad = areas
        .map((a) => ({ a, n: a.sorts.filter((s) => !GENERIC.has(s)).length }))
        .filter(({ n }) => n < 8)
        .map(({ a, n }) => `${a.name} ${n}`);
    assert.deepEqual(bad, []);
});

void test('R7 · quartiers : ≥ 2 habitants chacun', { todo: 'à atteindre' }, () => {
    const bad = areas.filter((a) => a.dwellers < 2).map((a) => `${a.name} ${a.dwellers}`);
    assert.deepEqual(bad, []);
});

void test('R6 · lanternes : ≥ 5 points d’intérêt visibles à < 60 cases et ≥ 8 à < 160', { todo: 'à atteindre' }, () => {
    const bad = views.filter((v) => v.close < 5 || v.far < 8).map((v) => `${v.name} ${v.close}/${v.far}`);
    assert.deepEqual(bad, []);
});

void test('R9 · quartiers : ≥ 400 éléments de décor posés par 10 000 cases²', { todo: 'à atteindre' }, () => {
    const bad = areas.filter((a) => a.decor < 400).map((a) => `${a.name} ${a.decor.toFixed(0)}`);
    assert.deepEqual(bad, []);
});
