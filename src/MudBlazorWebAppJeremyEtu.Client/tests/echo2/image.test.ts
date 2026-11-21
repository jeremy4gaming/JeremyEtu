// Echo v2, image : budgets par appareil, netteté adaptative, effets de la chaîne selon le préréglage, ambiance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdaptiveScale } from '../../Scripts/echo2/AdaptiveScale.ts';
import { lookFor, LOOKS } from '../../Scripts/echo2/Look.ts';
import { profileFor } from '../../Scripts/echo2/PerfProfile.ts';
import { chainFeatures } from '../../Scripts/echo2/Post.ts';

const MAC_CHROME =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36';
const MAC_SAFARI =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const ANDROID =
    'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Mobile Safari/537.36';

void test('profil : ordinateur libre ; Safari sans profondeur de champ ; mobiles bridés ; iPad repéré par le tactile', () => {
    const desktop = profileFor({ userAgent: MAC_CHROME, maxTouchPoints: 0 });
    assert.deepEqual(
        [
            desktop.mobile,
            desktop.safari,
            desktop.adaptive,
            desktop.depthOfField,
            desktop.lensFlare,
            desktop.maxPixelRatio,
        ],
        [false, false, true, true, true, 3]
    );
    const safari = profileFor({ userAgent: MAC_SAFARI, maxTouchPoints: 0 });
    assert.equal(safari.safari, true);
    assert.equal(safari.depthOfField, false, 'flou séparable coupé sur Safari');
    assert.equal(safari.adaptive, false, 'pas de redimensionnement pendant une compilation sur Safari');
    assert.equal(safari.maxPixelRatio, 1.5);
    const iphone = profileFor({ userAgent: IPHONE, maxTouchPoints: 5 });
    assert.deepEqual(
        [iphone.mobile, iphone.lensFlare, iphone.ambientOcclusion, iphone.maxPixelRatio],
        [true, false, false, 1.25]
    );
    const ipad = profileFor({ userAgent: MAC_SAFARI, maxTouchPoints: 5 });
    assert.equal(ipad.appleMobile, true, 'iPad se dit Macintosh mais a un écran tactile');
    const android = profileFor({ userAgent: ANDROID, maxTouchPoints: 5 });
    assert.deepEqual([android.mobile, android.safari, android.depthOfField], [true, false, false]);
});

/** `seconds` secondes à `fps` images par seconde ; renvoie le nombre de baisses. */
function run(scale: ReturnType<typeof createAdaptiveScale>, fps: number, seconds: number): number {
    let drops = 0;
    for (let i = 0; i < fps * seconds; i += 1) if (scale.frame(1000 / fps)) drops += 1;
    return drops;
}

void test('netteté adaptative : ignore le démarrage, baisse après deux secondes lentes, jamais sous 60 %, ne remonte pas', () => {
    const scale = createAdaptiveScale(50);
    assert.equal(run(scale, 30, 2.9), 0, 'les 3 premières secondes ne comptent pas');
    assert.equal(run(scale, 30, 2.2), 1, 'deux secondes lentes : un cran');
    assert.ok(Math.abs(scale.factor - 0.85) < 1e-9);
    run(scale, 30, 60);
    assert.equal(scale.factor, 0.6, 'plancher à 60 %');
    run(scale, 120, 30);
    assert.equal(scale.factor, 0.6, 'aucune remontée seule');
    scale.reset();
    assert.equal(scale.factor, 1);
    assert.equal(run(scale, 100, 10), 0, 'rapide : rien ne bouge');
    scale.setEnabled(false);
    assert.equal(run(scale, 20, 20), 0, 'désactivée : rien ne bouge');
    assert.equal(scale.factor, 1);
    scale.setEnabled(true);
    run(scale, 50, 2);
    assert.equal(run(scale, 70, 3), 0, 'une seconde lente isolée ne suffit pas');
    // Les images de plus d'un quart de seconde (chargement, onglet caché) ne comptent pas.
    for (let i = 0; i < 40; i += 1) assert.equal(scale.frame(400), false);
});

void test('chaîne d’image : effets selon le préréglage, les options et l’appareil', () => {
    const desktop = profileFor({ userAgent: MAC_CHROME, maxTouchPoints: 0 });
    const safari = profileFor({ userAgent: MAC_SAFARI, maxTouchPoints: 0 });
    const options = { look: 'matin' as const, lensFlare: true, dof: true };
    assert.equal(chainFeatures({ ...options, quality: 'low' }, desktop).direct, true);
    const medium = chainFeatures({ ...options, quality: 'medium' }, desktop);
    assert.deepEqual([medium.glow, medium.flare, medium.ao, medium.dof], [false, false, false, false]);
    const high = chainFeatures({ ...options, quality: 'high' }, desktop);
    assert.deepEqual([high.glow, high.flare, high.fringe, high.ao, high.dof], [true, true, true, false, false]);
    const ultra = chainFeatures({ ...options, quality: 'ultra' }, desktop);
    assert.deepEqual([ultra.ao, ultra.dof], [true, true]);
    assert.equal(chainFeatures({ ...options, quality: 'ultra' }, safari).dof, false, 'pas de flou sur Safari');
    assert.equal(chainFeatures({ ...options, quality: 'ultra', dof: false }, desktop).dof, false);
    assert.equal(chainFeatures({ ...options, quality: 'high', lensFlare: false }, desktop).flare, false);
});

void test('ambiance : la forêt est au matin doré ; préréglages bornés (rien qui brûle ni n’éteint l’image)', () => {
    assert.equal(lookFor('auto', 'forest'), 'matin');
    assert.equal(lookFor('auto', undefined), 'neutre');
    assert.equal(lookFor('soir', 'forest'), 'soir');
    for (const [id, p] of Object.entries(LOOKS)) {
        assert.ok(p.label.length > 0, id);
        assert.ok(p.saturation >= 0.85 && p.saturation <= 1.2, `${id} saturation`);
        assert.ok(p.contrast >= 0.95 && p.contrast <= 1.15, `${id} contraste`);
        assert.ok(p.grain <= 0.04, `${id} grain très léger`);
        assert.ok(p.chroma <= 0.5, `${id} aberration quasi invisible`);
        assert.ok(p.vignette <= 0.4, `${id} vignettage`);
    }
    const m = LOOKS.matin;
    assert.ok(m.balance[0] > m.balance[2], 'matin : lumière chaude');
    assert.ok(m.shadows[2] > m.shadows[0], 'matin : ombres bleutées');
    assert.ok(m.highlights[0] > m.highlights[2], 'matin : hautes lumières dorées');
});
