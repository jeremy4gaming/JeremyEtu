// Echo v2, moteur : tremblement de caméra (amorti, coupé par l'option), ressources compressées et transcodeur Basis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createShake, kickShake, updateShake } from '../../Scripts/echo2/Camera.ts';

const www = new URL('../../wwwroot/', import.meta.url);

void test('tremblement : un choc secoue la caméra puis s’éteint en moins d’une demi-seconde ; coupé, rien ne bouge', () => {
    const shake = createShake();
    kickShake(shake, 0.6);
    let peak = 0;
    for (let i = 0; i < 6; i += 1) {
        updateShake(shake, 1 / 60, 1);
        peak = Math.max(peak, Math.hypot(shake.x, shake.y));
    }
    assert.ok(peak > 0.005 && peak < 0.2, `amplitude ${peak}`);
    for (let i = 0; i < 30; i += 1) updateShake(shake, 1 / 60, 1);
    assert.equal(shake.trauma, 0);
    assert.equal(Math.hypot(shake.x, shake.y, shake.roll), 0);
    const off = createShake();
    kickShake(off, 1);
    updateShake(off, 1 / 60, 0);
    assert.equal(Math.hypot(off.x, off.y, off.roll), 0);
    kickShake(off, 5);
    assert.equal(off.trauma, 1, 'le choc est borné');
});

void test('ressources : chaque version compressée listée existe ; le transcodeur Basis est celui de Three.js', () => {
    const manifest = JSON.parse(readFileSync(new URL('assets/echo2/compressed.json', www), 'utf8')) as Record<
        string,
        string
    >;
    assert.ok(Object.keys(manifest).length > 0);
    for (const [source, packed] of Object.entries(manifest)) {
        assert.ok(existsSync(new URL(source, www)), source);
        assert.ok(existsSync(new URL(packed, www)), packed);
        assert.match(packed, /\.(opt\.glb|ktx2)$/);
    }
    for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
        const served = readFileSync(new URL(`assets/echo2/basis/${file}`, www));
        const shipped = readFileSync(
            new URL(`../../node_modules/three/examples/jsm/libs/basis/${file}`, import.meta.url)
        );
        assert.ok(
            served.equals(shipped),
            `${file} : relancer node tools/compress_assets.mjs après une mise à jour de Three.js`
        );
    }
});
