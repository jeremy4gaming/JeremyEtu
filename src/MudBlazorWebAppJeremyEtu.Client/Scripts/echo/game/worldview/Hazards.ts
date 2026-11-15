import * as THREE from 'three/webgpu';
import { draftPainting } from '../Art.ts';
import { doorPainting, vinePainting } from '../art/Vines.ts';
import type { Level, Rope, Spring, Updraft } from '../Simulation.ts';
import type { createPropKit } from '../PropKit.ts';
import type { BuildContext } from './Context.ts';
import type { JetView } from './Types.ts';
import { spawnMech } from './MechKit.ts';
import type { MechModel } from './MechKit.ts';

type KitRig = ReturnType<typeof createPropKit>;

// Portes des salles secrètes : l'entrée peinte d'un tronc creux, que l'on franchit en pressant Haut.
export function buildDoors(ctx: BuildContext, level: Level) {
    if (!(level.doors ?? []).length) return;
    const map = ctx.ownMap(doorPainting());
    const material = ctx.basic('#ffffff', { map, transparent: true, depthWrite: false });
    for (const door of level.doors ?? []) {
        // Le dessin est plus large que la zone de collision : l'arche déborde de chaque côté.
        const width = Math.max(2.2, door.w * 1.9);
        const height = width * 1.5;
        ctx.mesh(ctx.plane, material, door.x + door.w / 2, door.y + height / 2 - 0.08, 2.6, width, height, 1);
    }
}

// Lianes : une liane peinte accrochée à sa branche, qui pivote avec le balancier (animateRopes).
export function buildRopes(ctx: BuildContext, level: Level) {
    const ropes: { rope: Rope; group: THREE.Group; angle: number }[] = [];
    const maps = new Map<number, THREE.Texture>();
    for (const rope of level.ropes ?? []) {
        let map = maps.get(rope.length);
        if (!map) {
            map = ctx.ownMap(vinePainting(rope.length));
            maps.set(rope.length, map);
        }
        const group = new THREE.Group();
        group.position.set(rope.x, rope.y, 3.2);
        group.userData['dynamic'] = true;
        ctx.root.add(group);
        const material = ctx.basic('#ffffff', { map, transparent: true, depthWrite: false });
        const vine = ctx.mesh(ctx.plane, material, 0, -rope.length / 2, 0, 1.5, rope.length, 1, group);
        const branch = ctx.mesh(ctx.box, ctx.wood, 0, 0.12, 0, 1.6, 0.26, 0.26, group);
        for (const part of [vine, branch]) part.userData['dynamic'] = true;
        ropes.push({ rope, group, angle: 0 });
    }
    return ropes;
}

export function buildSprings(ctx: BuildContext, level: Level, kit: KitRig | null) {
    const springs: { spring: Spring; group: THREE.Group; cap: THREE.Mesh }[] = [];
    for (const spring of kit ? [] : (level.springs ?? [])) {
        const group = new THREE.Group();
        group.position.set(spring.x, spring.y, 3.3);
        group.userData['dynamic'] = true;
        ctx.root.add(group);
        ctx.mesh(ctx.box, ctx.wood, 0, 0.05, 0, 0.14, 0.5, 0.14, group);
        const cap = ctx.mesh(ctx.sphere, ctx.basic('#e9806c'), 0, 0.42, 0, spring.w * 0.5, 0.36, 0.42, group);
        cap.userData['dynamic'] = true;
        const glints: [number, number][] = [
            [-0.35, 0.5],
            [0.1, 0.62],
            [0.42, 0.44],
        ];
        for (const [x, y] of glints)
            ctx.mesh(ctx.sphere, ctx.basic('#fff0c8'), (x * spring.w) / 1.6, y, 0.34, 0.1, 0.07, 0.05, group).userData[
                'dynamic'
            ] = true;
        springs.push({ spring, group, cap });
    }
    return springs;
}

// A soft column: the streak picture repeats with the column's size (so streaks keep one width) and the column
// fades out at both ends through vertex alpha, so it never shows a hard rectangle edge.
function draftGeometry() {
    const rows = 8;
    const geometry = new THREE.PlaneGeometry(1, 1, 1, rows);
    const count = geometry.attributes['position']!.count;
    const colors = new Float32Array(count * 4);
    for (let index = 0; index < count; index++) {
        const v = geometry.attributes['uv']!.getY(index);
        const fade = Math.min(1, v / 0.22) * Math.min(1, (1 - v) / 0.3);
        colors.set([1, 1, 1, fade * fade * (3 - 2 * fade)], index * 4);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    return geometry;
}

export function buildUpdrafts(ctx: BuildContext, level: Level) {
    const updrafts: {
        draft: Updraft;
        column: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        map: THREE.Texture;
    }[] = [];
    const geometry = ctx.geometry('draft-column', draftGeometry);
    for (const draft of level.updrafts ?? []) {
        const map = ctx.ownMap(draftPainting());
        const wind = !!draft.push && !draft.lift;
        // Un vent couche les traînées : la peinture tourne d'un quart de tour, ses répétitions s'échangent.
        if (wind) {
            map.center.set(0.5, 0.5);
            map.rotation = Math.PI / 2;
            map.repeat.set(Math.max(1, draft.h / 5), Math.max(1, Math.round(draft.w / 2.2)));
        } else map.repeat.set(Math.max(1, Math.round(draft.w / 2.2)), Math.max(1, draft.h / 5));
        const column = ctx.mesh(
            geometry,
            ctx.basic('#ffffff', {
                map,
                vertexColors: true,
                transparent: true,
                opacity: 0.85,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
            }),
            draft.x + draft.w / 2,
            draft.y + draft.h / 2,
            3.0,
            draft.w,
            draft.h,
            1
        );
        column.userData['dynamic'] = true;
        updrafts.push({ draft, column, map });
    }
    return updrafts;
}

// Timed forge jet: a copper nozzle with a flame that breathes with its cycle,
// flickering small just before it fires so the rhythm reads before it hurts.
export function buildJets(ctx: BuildContext, level: Level, mechs: MechModel | null = null): JetView[] {
    const storm = level.theme === 'orage';
    const outerColor = storm ? '#6fd0ff' : '#ff7a3c';
    const innerColor = storm ? '#f4fdff' : '#ffe9a8';
    const jets: JetView[] = [];
    for (const hazard of level.hazards) {
        if (!hazard.jet) continue;
        const group = new THREE.Group();
        group.position.set(hazard.x + hazard.w / 2, hazard.y, 2.65);
        group.userData['dynamic'] = true;
        ctx.root.add(group);
        const model = mechs ? spawnMech(mechs, storm ? 'StormRod' : 'ForgeNozzle') : null;
        if (model) {
            model.scale.setScalar(hazard.w / 1.2);
            group.add(model);
        } else {
            const copper = ctx.ownMaterial(
                new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.5, metalness: 0.6 })
            );
            ctx.mesh(ctx.box, copper, 0, 0.15, 0, hazard.w, 0.3, 0.5, group);
        }
        const outer = ctx.mesh(
            ctx.geometry('jet-outer', () => new THREE.ConeGeometry(0.34, 1, 7)),
            ctx.basic(outerColor, {
                transparent: true,
                opacity: 0.9,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
            }),
            0,
            0.8,
            0,
            1,
            1,
            1,
            group
        );
        const inner = ctx.mesh(
            ctx.geometry('jet-inner', () => new THREE.ConeGeometry(0.18, 0.7, 7)),
            ctx.basic(innerColor, {
                transparent: true,
                opacity: 0.95,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
            }),
            0,
            0.65,
            0,
            1,
            1,
            1,
            group
        );
        outer.userData['dynamic'] = true;
        inner.userData['dynamic'] = true;
        jets.push({ hazard, jet: hazard.jet, group, outer, inner });
    }
    return jets;
}

export function buildThorns(ctx: BuildContext, level: Level, kit: KitRig | null) {
    for (const hazard of kit ? [] : level.hazards) {
        if (hazard.jet) continue;
        const geo = ctx.geometry('thorn', () => new THREE.ConeGeometry(0.26, 0.6, 5));
        const danger = ctx.basic('#eb836f');
        for (let index = 0; index < 3; index++)
            ctx.mesh(
                geo,
                danger,
                hazard.x + ((index + 0.5) * hazard.w) / 3,
                hazard.y + 0.28,
                2.65,
                1,
                0.85 + (index % 2) * 0.3,
                1
            );
    }
}
