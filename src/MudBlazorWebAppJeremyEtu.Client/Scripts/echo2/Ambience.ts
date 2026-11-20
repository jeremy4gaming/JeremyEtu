// Ce qui vit et luit dans le Bois des Sources (guide de style, règles 4 et 5) : lucioles des sous-bois, rayons de
// soleil obliques, pollen qui flotte autour de la caméra, lanternes des jalons (éteintes, puis allumées quand Brin
// les atteint), colonne de lumière au-dessus de la Source, et les Ronceurs (modèle animé d'Echo v1) qui patrouillent.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Room } from './Room.ts';
import type { State } from './Types.ts';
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

export function createAmbience(scene: THREE.Scene, room: Room, foeUrl: string): Ambience {
    const group = new THREE.Group();
    const glow = glowTexture();
    const disposables: { dispose(): void }[] = [glow];
    const additive = (color: string, size: number, opacity = 1) => {
        const m = new THREE.PointsMaterial({
            color,
            size,
            map: glow,
            transparent: true,
            opacity,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        disposables.push(m);
        return m;
    };

    // Lucioles : des essaims qui tournoient lentement.
    const swarms = (room.decor ?? [])
        .filter((d) => d.type === 'fireflies')
        .map((d) => {
            const count = 24;
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
            disposables.push(geometry);
            const points = new THREE.Points(geometry, additive('#e8ff8a', 0.35));
            points.frustumCulled = false;
            group.add(points);
            return {
                points,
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
    const pollenGeometry = new THREE.BufferGeometry();
    const pollenPos = new Float32Array(pollenCount * 3);
    pollenGeometry.setAttribute('position', new THREE.BufferAttribute(pollenPos, 3));
    disposables.push(pollenGeometry);
    const pollen = new THREE.Points(pollenGeometry, additive('#fff8d8', 0.09, 0.8));
    pollen.frustumCulled = false;
    group.add(pollen);
    const pollenSeeds = Array.from({ length: pollenCount }, () => [Math.random(), Math.random(), Math.random()]);

    // Lanternes des jalons : un poteau, une lanterne de papier ; elle s'allume quand Brin l'atteint.
    const lanternLight = new THREE.Color('#ffb347');
    const lanterns = (room.decor ?? [])
        .filter((d) => d.type === 'lantern')
        .map((d) => {
            const root = new THREE.Group();
            const wood = new THREE.MeshStandardMaterial({ color: '#6a4528', roughness: 0.9 });
            const paper = new THREE.MeshStandardMaterial({
                color: '#f6e2b8',
                roughness: 0.6,
                emissive: lanternLight,
                emissiveIntensity: 0.05,
            });
            disposables.push(wood, paper);
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.2, 6), wood);
            post.position.y = 1.1;
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.07, 0.07), wood);
            arm.position.set(0.28, 2.1, 0);
            const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10), paper);
            lamp.scale.set(1, 1.25, 1);
            lamp.position.set(0.55, 1.75, 0);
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
            for (const m of [post, arm, lamp]) m.castShadow = true;
            root.add(post, arm, lamp, halo);
            root.position.set(d.x, d.y, d.z);
            group.add(root);
            return { paper, halo, lit: 0 };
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
    const sparks = new THREE.Points(new THREE.BufferGeometry(), additive('#c8f6ff', 0.22));
    const sparkPos = new Float32Array(60 * 3);
    sparks.geometry.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    disposables.push(sparks.geometry);
    sparks.frustumCulled = false;
    if (goal) group.add(sparks);

    // Ronceurs : le modèle animé d'Echo v1, cloné pour chacun.
    const foes: FoeView[] = [];
    let disposed = false;
    if (room.foes?.length)
        new GLTFLoader().load(
            foeUrl,
            (gltf) => {
                if (disposed) return;
                for (let i = 0; i < room.foes!.length; i += 1) {
                    const model = cloneSkinned(gltf.scene) as THREE.Group;
                    model.rotation.y = -Math.PI / 2; // le modèle regarde vers +x ; le jeu, vers +z
                    model.scale.setScalar(0.78);
                    model.traverse((o) => {
                        if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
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
            undefined,
            (e) => console.warn('Ronceur : modèle introuvable.', e)
        );
    scene.add(group);

    const updateFoes = (state: State, dt: number) => {
        foes.forEach((v, i) => {
            const f = state.foes[i];
            if (!f) return;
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
        });
    };

    return {
        update(state, time, dt, eye) {
            for (const s of swarms) {
                const pos = s.points.geometry.getAttribute('position') as THREE.BufferAttribute;
                s.seeds.forEach(([a, b, c], i) => {
                    const t = time * (0.3 + a! * 0.4) + c! * 20;
                    pos.setXYZ(
                        i,
                        s.d.x + Math.cos(t) * (1.5 + b! * 2.5),
                        s.d.y + Math.sin(t * 1.7) * 0.8 + b! * 1.5,
                        s.d.z + Math.sin(t * 0.8) * (1.5 + a! * 2.5)
                    );
                });
                pos.needsUpdate = true;
                (s.points.material as THREE.PointsMaterial).opacity = 0.6 + Math.sin(time * 3) * 0.3;
            }
            for (const b of beams) b.material.opacity = 0.025 + Math.sin(time * 0.5 + b.phase) * 0.012;
            pollenSeeds.forEach(([a, b, c], i) => {
                // Une boîte de 24 cases qui suit la caméra ; chaque grain y dérive et y boucle.
                const wrap = (v: number) => (((v % 24) + 24) % 24) - 12;
                pollenPos[i * 3] = eye.x + wrap(a! * 24 + time * 0.4 - eye.x);
                pollenPos[i * 3 + 1] = eye.y - 3 + ((b! * 10 + time * 0.15) % 10);
                pollenPos[i * 3 + 2] = eye.z + wrap(c! * 24 + Math.sin(time * 0.3 + a! * 9) * 2 - eye.z);
            });
            pollenGeometry.getAttribute('position').needsUpdate = true;
            lanterns.forEach((l, i) => {
                const target = state.checkpoint >= i ? 1 : 0;
                l.lit += (target - l.lit) * Math.min(1, dt * 3);
                const flicker = 1 + Math.sin(time * 9 + i) * 0.06;
                l.paper.emissiveIntensity = 0.05 + l.lit * 1.6 * flicker;
                (l.halo.material as THREE.SpriteMaterial).opacity = l.lit * 0.75 * flicker;
                l.halo.visible = l.lit > 0.01;
            });
            if (goal) {
                (sourceBeam.material as THREE.MeshBasicMaterial).opacity = 0.13 + Math.sin(time * 1.4) * 0.04;
                for (let i = 0; i < 60; i += 1) {
                    const life = (time * 0.25 + i / 60) % 1;
                    const a = i * 2.4;
                    sparkPos[i * 3] = goal.x + 3 + Math.cos(a + time) * (0.4 + life * 0.6);
                    sparkPos[i * 3 + 1] = goal.y + 0.5 + life * 7;
                    sparkPos[i * 3 + 2] = goal.z + Math.sin(a + time) * (0.4 + life * 0.6);
                }
                sparks.geometry.getAttribute('position').needsUpdate = true;
            }
            updateFoes(state, dt);
        },
        dispose() {
            disposed = true;
            scene.remove(group);
            disposables.forEach((d) => d.dispose());
            group.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry.dispose();
            });
        },
    };
}
