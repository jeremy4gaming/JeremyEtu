// Ce qui vit et luit dans le Bois des Sources (guide de style, règles 4 et 5) : lucioles des sous-bois, rayons de
// soleil obliques, pollen qui flotte autour de la caméra, papillons, libellules, oiseaux et feuilles qui tombent
// (Wildlife.ts), lanternes des jalons (éteintes, puis allumées quand Brin les atteint), colonne de lumière au-dessus
// de la Source, et les Ronceurs (modèle animé d'Echo v1) qui patrouillent.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGltf } from './Assets.ts';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Room } from './Room.ts';
import { spriteCloud } from './Sprites.ts';
import type { State } from './Types.ts';
import { createWildlife } from './Wildlife.ts';
import { foeMaterial, lanternPaper, roundedDisc, turnedWood } from './PropLook.ts';
import { uniform } from 'three/tsl';
import { FOE_FADE } from './World.ts';

function glowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

/**
 * Une lanterne de jalon (mêmes mesures que sa collision, Woodland.ts) : poteau tourné, potence courbe, lanterne de
 * papier côtelée (profil tourné, normales lisses) entre deux chapeaux de bois.
 */
function lanternMeshes(wood: THREE.Material, paper: THREE.Material) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.1, 2.2, 16, 4), wood);
    post.position.y = 1.1;
    const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 1.95, 0),
        new THREE.Vector3(0.1, 2.2, 0),
        new THREE.Vector3(0.55, 2.12, 0)
    );
    const arm = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.035, 10), wood);
    // Lanterne : un profil bombé, des côtes (rayon modulé par l'angle), un trou en haut et en bas.
    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i += 1) {
        const t = i / 16;
        profile.push(new THREE.Vector2(0.08 + Math.sin(t * Math.PI) * 0.2, -0.3 + t * 0.6));
    }
    const shell = new THREE.LatheGeometry(profile, 48);
    const p = shell.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const k = 1 + Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 12) * 0.035;
        p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
    }
    shell.computeVertexNormals();
    const lamp = new THREE.Mesh(shell, paper);
    lamp.position.set(0.55, 1.75, 0);
    const capGeometry = roundedDisc(0.115, 0.06);
    const top = capGeometry.clone().translate(0, 0.32, 0);
    const bottom = capGeometry.translate(0, -0.32, 0);
    const caps = new THREE.Mesh(mergeGeometries([top, bottom])!, wood);
    top.dispose();
    bottom.dispose();
    caps.position.copy(lamp.position);
    return { post, arm, lamp, caps };
}

export interface Ambience {
    update(state: State, time: number, dt: number, eye: THREE.Vector3): void;
    dispose(): void;
}

interface FoeView {
    root: THREE.Group;
    mixer: THREE.AnimationMixer;
    walk: THREE.AnimationAction | null;
    hurt: THREE.AnimationAction | null;
    struck: boolean;
}

/** Ramène dans [-12, 12[ (boîte de pollen de 24 cases autour de la caméra). */
const wrap24 = (v: number) => (((v % 24) + 24) % 24) - 12;

export function createAmbience(scene: THREE.Scene, room: Room, foeUrl: string): Ambience {
    const group = new THREE.Group();
    const glow = glowTexture();
    const disposables: { dispose(): void }[] = [glow];
    const additive = (count: number, color: string, size: number, opacity = 1) => {
        const cloud = spriteCloud(count, { color, size, map: glow, opacity, additive: true });
        disposables.push(cloud);
        group.add(cloud.object);
        return cloud;
    };

    // Lucioles : des essaims qui tournoient lentement.
    const swarms = (room.decor ?? [])
        .filter((d) => d.type === 'fireflies')
        .map((d) => {
            const count = 24;
            return {
                points: additive(count, '#e8ff8a', 0.35),
                d,
                seeds: Array.from({ length: count }, () => [Math.random(), Math.random(), Math.random()]),
            };
        });

    // Rayons de soleil : des cônes très pâles, additifs, inclinés comme la lumière, qui respirent.
    const beams = (room.decor ?? [])
        .filter((d) => d.type === 'sunbeam')
        .map((d, i) => {
            const geometry = new THREE.CylinderGeometry(0.6, 3.2, 26, 16, 1, true);
            geometry.translate(0, 13, 0);
            const material = new THREE.MeshBasicMaterial({
                color: '#fff4d0',
                transparent: true,
                opacity: 0.03,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                fog: false,
            });
            disposables.push(geometry, material);
            const mesh = new THREE.Mesh(geometry, material);
            mesh.userData['noAO'] = true;
            mesh.position.set(d.x, d.y - 1, d.z);
            mesh.rotation.set(0.32, i * 0.7, -0.28);
            group.add(mesh);
            return { mesh, material, phase: i * 1.7 };
        });

    // Pollen et petites graines autour de la caméra (sens de la profondeur).
    const pollenCount = 260;
    const pollen = additive(pollenCount, '#fff8d8', 0.09, 0.8);
    const pollenPos = pollen.positions;
    const pollenSeeds = Array.from({ length: pollenCount }, () => [Math.random(), Math.random(), Math.random()]);

    // Lanternes des jalons : un poteau, une lanterne de papier ; elle s'allume quand Brin l'atteint.
    const lanternLight = new THREE.Color('#ffb347');
    const lanterns = (room.decor ?? [])
        .filter((d) => d.type === 'lantern')
        .map((d) => {
            const root = new THREE.Group();
            const wood = turnedWood('#6a4528');
            const flame = uniform(0);
            const paper = lanternPaper(flame);
            disposables.push(wood, paper);
            const { post, arm, lamp, caps } = lanternMeshes(wood, paper);
            const halo = new THREE.Sprite(
                new THREE.SpriteMaterial({
                    map: glow,
                    color: lanternLight,
                    transparent: true,
                    opacity: 0,
                    depthWrite: false,
                })
            );
            disposables.push(halo.material);
            halo.scale.setScalar(2.2);
            halo.position.copy(lamp.position);
            for (const m of [post, arm, lamp, caps]) m.castShadow = true;
            root.add(post, arm, lamp, caps, halo);
            root.position.set(d.x, d.y, d.z);
            group.add(root);
            return { flame, halo, lit: 0 };
        });

    // La Source : une colonne de lumière douce au-dessus de la vasque, des étincelles qui montent.
    const goal = room.goal;
    const sourceBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 1.2, 30, 20, 1, true),
        new THREE.MeshBasicMaterial({
            color: '#9ff0ff',
            transparent: true,
            opacity: 0.16,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            fog: false,
        })
    );
    disposables.push(sourceBeam.geometry, sourceBeam.material as THREE.Material);
    sourceBeam.userData['noAO'] = true;
    if (goal) {
        sourceBeam.position.set(goal.x + 3, goal.y + 15, goal.z);
        group.add(sourceBeam);
    }
    const sparks = additive(60, '#c8f6ff', 0.22);
    const sparkPos = sparks.positions;
    sparks.object.visible = !!goal;

    // Ronceurs : le modèle animé d'Echo v1, cloné pour chacun ; matières reprises en PBR (PropLook.ts), partagées.
    const foes: FoeView[] = [];
    const skins = new Map<THREE.Material, THREE.Material>();
    const skinOf = (source: THREE.MeshStandardMaterial) => {
        let m = skins.get(source);
        if (!m) {
            m = foeMaterial(source);
            skins.set(source, m);
            disposables.push(m);
        }
        return m;
    };
    let disposed = false;
    if (room.foes?.length)
        loadGltf(foeUrl).then(
            (gltf) => {
                if (disposed) return;
                for (let i = 0; i < room.foes!.length; i += 1) {
                    const model = cloneSkinned(gltf.scene) as THREE.Group;
                    model.rotation.y = -Math.PI / 2; // le modèle regarde vers +x ; le jeu, vers +z
                    model.scale.setScalar(0.78);
                    model.traverse((o) => {
                        if (!(o instanceof THREE.Mesh)) return;
                        o.castShadow = o.receiveShadow = true;
                        o.material = skinOf(o.material as THREE.MeshStandardMaterial);
                    });
                    const root = new THREE.Group();
                    root.add(model);
                    group.add(root);
                    const mixer = new THREE.AnimationMixer(model);
                    const clip = (name: string) => gltf.animations.find((a) => a.name === name);
                    const walkClip = clip('Walk');
                    const hurtClip = clip('Hurt');
                    const walk = walkClip ? mixer.clipAction(walkClip) : null;
                    walk?.play();
                    const hurt = hurtClip ? mixer.clipAction(hurtClip) : null;
                    if (hurt) {
                        hurt.setLoop(THREE.LoopOnce, 1);
                        hurt.clampWhenFinished = true;
                    }
                    foes.push({ root, mixer, walk, hurt, struck: false });
                }
            },
            (e: unknown) => console.warn('Ronceur : modèle introuvable.', e)
        );
    scene.add(group);
    // Papillons, libellules, oiseaux au loin, feuilles qui tombent (animés sur le GPU).
    const wildlife = createWildlife(scene, room.decor ?? []);

    const updateFoes = (state: State, dt: number) => {
        for (let i = 0; i < foes.length; i += 1) {
            const v = foes[i]!;
            const f = state.foes[i];
            if (!f) continue;
            v.root.position.set(f.x, f.y, f.z);
            v.root.rotation.y = f.yaw;
            if (f.defeated > 0 && !v.struck) {
                v.struck = true;
                v.walk?.fadeOut(0.1);
                v.hurt?.reset().fadeIn(0.05).play();
            }
            if (f.defeated === 0 && v.struck) {
                v.struck = false;
                v.hurt?.stop();
                v.walk?.reset().play();
            }
            // Vaincu : il s'aplatit et disparaît.
            const k = f.defeated > 0 ? Math.max(0, 1 - f.defeated / FOE_FADE) : 1;
            v.root.visible = k > 0;
            v.root.scale.set(1 + (1 - k) * 0.4, k, 1 + (1 - k) * 0.4);
            v.mixer.update(dt);
        }
    };

    return {
        update(state, time, dt, eye) {
            wildlife.update(time);
            for (const s of swarms) {
                const pos = s.points.positions;
                for (let i = 0; i < s.seeds.length; i += 1) {
                    const seed = s.seeds[i]!;
                    const a = seed[0]!;
                    const b = seed[1]!;
                    const t = time * (0.3 + a * 0.4) + seed[2]! * 20;
                    pos[i * 3] = s.d.x + Math.cos(t) * (1.5 + b * 2.5);
                    pos[i * 3 + 1] = s.d.y + Math.sin(t * 1.7) * 0.8 + b * 1.5;
                    pos[i * 3 + 2] = s.d.z + Math.sin(t * 0.8) * (1.5 + a * 2.5);
                }
                s.points.touch();
                s.points.opacity.value = 0.6 + Math.sin(time * 3) * 0.3;
            }
            for (const b of beams) b.material.opacity = 0.025 + Math.sin(time * 0.5 + b.phase) * 0.012;
            // Une boîte de 24 cases qui suit la caméra ; chaque grain y dérive et y boucle.
            for (let i = 0; i < pollenSeeds.length; i += 1) {
                const seed = pollenSeeds[i]!;
                const a = seed[0]!;
                pollenPos[i * 3] = eye.x + wrap24(a * 24 + time * 0.4 - eye.x);
                pollenPos[i * 3 + 1] = eye.y - 3 + ((seed[1]! * 10 + time * 0.15) % 10);
                pollenPos[i * 3 + 2] = eye.z + wrap24(seed[2]! * 24 + Math.sin(time * 0.3 + a * 9) * 2 - eye.z);
            }
            pollen.touch();
            for (let i = 0; i < lanterns.length; i += 1) {
                const l = lanterns[i]!;
                const target = state.checkpoint >= i ? 1 : 0;
                l.lit += (target - l.lit) * Math.min(1, dt * 3);
                const flicker = 1 + Math.sin(time * 9 + i) * 0.06;
                l.flame.value = l.lit * flicker;
                (l.halo.material as THREE.SpriteMaterial).opacity = l.lit * 0.75 * flicker;
                l.halo.visible = l.lit > 0.01;
            }
            if (goal) {
                (sourceBeam.material as THREE.MeshBasicMaterial).opacity = 0.13 + Math.sin(time * 1.4) * 0.04;
                for (let i = 0; i < 60; i += 1) {
                    const life = (time * 0.25 + i / 60) % 1;
                    const a = i * 2.4;
                    sparkPos[i * 3] = goal.x + 3 + Math.cos(a + time) * (0.4 + life * 0.6);
                    sparkPos[i * 3 + 1] = goal.y + 0.5 + life * 7;
                    sparkPos[i * 3 + 2] = goal.z + Math.sin(a + time) * (0.4 + life * 0.6);
                }
                sparks.touch();
            }
            updateFoes(state, dt);
        },
        dispose() {
            disposed = true;
            wildlife.dispose();
            scene.remove(group);
            disposables.forEach((d) => d.dispose());
            group.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry.dispose();
            });
        },
    };
}
