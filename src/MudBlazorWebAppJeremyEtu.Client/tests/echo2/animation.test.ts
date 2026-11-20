// Echo v2, étape 3 : le choix des animations du vrai Brin pour chaque état, et leur présence dans brin.glb.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLIPS, LOCOMOTION, poseFor, strikeClip } from '../../Scripts/echo2/Animation.ts';
import { gaitWeights } from '../../Scripts/echo2/Gait.ts';
import { createState } from '../../Scripts/echo2/Sim.ts';
import type { Mode } from '../../Scripts/echo2/Types.ts';
import { flatRoom, T } from './helpers.ts';

/** Noms des animations du GLB (lecture du bloc JSON, sans charger Three.js). */
function glbAnimations(): string[] {
    const glb = readFileSync(new URL('../../wwwroot/models/echo2/brin.glb', import.meta.url));
    assert.equal(glb.toString('ascii', 0, 4), 'glTF');
    const length = glb.readUInt32LE(12);
    const json = JSON.parse(glb.toString('utf8', 20, 20 + length)) as {
        animations?: { name: string }[];
        nodes: { name?: string }[];
    };
    assert.ok(
        json.nodes.some((n) => n.name === 'chapeau'),
        'la feuille-chapeau est dans le modèle'
    );
    return (json.animations ?? []).map((a) => a.name);
}

void test('brin.glb contient toutes les animations que le jeu demande', () => {
    const names = new Set(glbAnimations());
    for (const clip of Object.values(CLIPS)) assert.ok(names.has(clip), clip);
});

void test('chaque état de Brin a une pose ; au sol, repos, marche et course mélangés selon la vitesse', () => {
    const s = createState(flatRoom());
    const modes: Mode[] = ['brake', 'slide', 'poundLand', 'air', 'glide', 'pound', 'dive', 'wall', 'hang', 'climb'];
    for (const mode of modes) {
        s.mode = mode;
        const p = poseFor(s, T);
        assert.ok((Object.values(CLIPS) as string[]).includes(p.clip), `${mode} → ${p.clip}`);
    }
    s.mode = 'ground';
    assert.equal(poseFor(s, T).clip, LOCOMOTION);
    s.mode = 'crouch'; // accroupi : la même locomotion, bassin baissé par Poses.ts
    assert.equal(poseFor(s, T).clip, LOCOMOTION);
    const at = (v: number) => gaitWeights(v);
    assert.deepEqual(at(0), { idle: 1, walk: 0, run: 0 });
    assert.ok(at(0.7).walk > 0.99, 'marche lente');
    assert.ok(at(T.runSpeed).run > 0.99, 'pleine course');
    const mid = at(1.6);
    assert.ok(mid.walk > 0 && mid.run > 0 && Math.abs(mid.idle + mid.walk + mid.run - 1) < 1e-9, 'fondu continu');
});

void test('en l’air : départ du saut puis attitude en vol ; frappe au poing au sol, au pied en l’air', () => {
    const s = createState(flatRoom());
    s.mode = 'air';
    s.jump = 'single';
    s.vy = 5;
    s.modeTime = 0.05;
    assert.equal(poseFor(s, T).clip, CLIPS.jumpStart);
    s.modeTime = 0.5;
    assert.equal(poseFor(s, T).clip, CLIPS.air);
    s.mode = 'ground';
    assert.equal(strikeClip(s), CLIPS.punch);
    s.mode = 'air';
    assert.equal(strikeClip(s), CLIPS.kick);
});

void test('cape : le ressort rejoint sa cible sans s’emballer, la cape se soulève en course, en chute et en plané', async () => {
    const { capeTarget, spring } = await import('../../Scripts/echo2/Cape.ts');
    let angle = 0;
    let speed = 0;
    let overshoot = 0;
    for (let i = 0; i < 240; i += 1) {
        [angle, speed] = spring(angle, speed, 1, 1 / 60);
        overshoot = Math.max(overshoot, angle - 1);
    }
    assert.ok(Math.abs(angle - 1) < 0.01, `rejoint : ${angle}`);
    assert.ok(overshoot > 0 && overshoot < 0.3, `léger rebond : ${overshoot}`);
    // Même avec une grosse image (0,1 s), pas d'explosion.
    [angle] = spring(0, 0, 1, 0.1);
    assert.ok(angle > 0 && angle < 1.5);
    const s = createState(flatRoom());
    s.yaw = Math.PI / 2;
    const still = capeTarget(s, 0, 0).back;
    s.vx = T.runSpeed;
    const running = capeTarget(s, 0, 0).back;
    s.mode = 'glide';
    s.vy = -T.glideFall;
    const gliding = capeTarget(s, 0, 0).back;
    assert.ok(still < running && running < gliding, `${still} < ${running} < ${gliding}`);
    assert.ok(capeTarget(s, 2, 0).side < 0, 'part à l’opposé du virage');
});
