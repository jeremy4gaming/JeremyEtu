import * as THREE from 'three';
import { draftPainting } from '../Art.ts';
import type { Level, Spring, Updraft } from '../Simulation.ts';
import type { createPropKit } from '../PropKit.ts';
import type { BuildContext } from './Context.ts';
import type { JetView } from './Types.ts';

type KitRig = ReturnType<typeof createPropKit>;

export function buildSprings(ctx: BuildContext, level: Level, kit: KitRig | null) {
    const springs: { spring: Spring; group: THREE.Group; cap: THREE.Mesh }[] = [];
    for (const spring of kit ? [] : (level.springs ?? [])) {
        const group = new THREE.Group();
        group.position.set(spring.x, spring.y, 3.3);
        group.userData.dynamic = true;
        ctx.root.add(group);
        ctx.mesh(ctx.box, ctx.wood, 0, 0.05, 0, 0.14, 0.5, 0.14, group);
        const cap = ctx.mesh(ctx.sphere, ctx.basic('#e9806c'), 0, 0.42, 0, spring.w * 0.5, 0.36, 0.42, group);
        cap.userData.dynamic = true;
        const glints: [number, number][] = [
            [-0.35, 0.5],
            [0.1, 0.62],
            [0.42, 0.44],
        ];
        for (const [x, y] of glints)
            ctx.mesh(
                ctx.sphere,
                ctx.basic('#fff0c8'),
                (x * spring.w) / 1.6,
                y,
                0.34,
                0.1,
                0.07,
                0.05,
                group
            ).userData.dynamic = true;
        springs.push({ spring, group, cap });
    }
    return springs;
}

export function buildUpdrafts(ctx: BuildContext, level: Level) {
    const updrafts: {
        draft: Updraft;
        column: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        map: THREE.Texture;
    }[] = [];
    for (const draft of level.updrafts ?? []) {
        const map = ctx.ownMap(draftPainting());
        map.repeat.set(1, Math.max(1, draft.h / 4));
        const column = ctx.mesh(
            ctx.plane,
            ctx.basic('#ffffff', {
                map,
                transparent: true,
                opacity: 0.8,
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
        column.userData.dynamic = true;
        updrafts.push({ draft, column, map });
    }
    return updrafts;
}

// Timed forge jet: a copper nozzle with a flame that breathes with its cycle,
// flickering small just before it fires so the rhythm reads before it hurts.
export function buildJets(ctx: BuildContext, level: Level): JetView[] {
    const jets: JetView[] = [];
    for (const hazard of level.hazards) {
        if (!hazard.jet) continue;
        const group = new THREE.Group();
        group.position.set(hazard.x + hazard.w / 2, hazard.y, 2.65);
        group.userData.dynamic = true;
        ctx.root.add(group);
        const copper = ctx.ownMaterial(
            new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.5, metalness: 0.6 })
        );
        ctx.mesh(ctx.box, copper, 0, 0.15, 0, hazard.w, 0.3, 0.5, group);
        const outer = ctx.mesh(
            ctx.geometry('jet-outer', () => new THREE.ConeGeometry(0.34, 1, 7)),
            ctx.basic('#ff7a3c', {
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
            ctx.basic('#ffe9a8', {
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
        outer.userData.dynamic = true;
        inner.userData.dynamic = true;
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
