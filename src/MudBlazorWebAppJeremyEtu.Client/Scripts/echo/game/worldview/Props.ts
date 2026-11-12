import * as THREE from 'three/webgpu';
import { portraitPainting } from '../Art.ts';
import { starsFor } from '../Progress.ts';
import type { Level, Checkpoint, Pickup } from '../Simulation.ts';
import type { Progress } from '../Progress.ts';
import type { createPropKit } from '../PropKit.ts';
import { labelTexture, plateTexture } from './Context.ts';
import type { BuildContext } from './Context.ts';
import type { HubPortal } from './Types.ts';

type KitRig = ReturnType<typeof createPropKit>;

export interface PortalFrame {
    portal: HubPortal;
    group: THREE.Group;
    halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

export function buildPortals(
    ctx: BuildContext,
    level: Level,
    kit: KitRig | null,
    progress: Progress | null
): PortalFrame[] {
    const frameMaterial = ctx.basic('#f3dd91', { transparent: true, opacity: 0.04, depthWrite: false });
    if (level.kind !== 'hub') return [];
    return (level.portals as HubPortal[]).map((portal) => buildPortal(ctx, portal, !kit, frameMaterial, progress));
}

function buildPortal(
    ctx: BuildContext,
    portal: HubPortal,
    painted: boolean,
    frameMaterial: THREE.MeshBasicMaterial,
    progress: Progress | null
): PortalFrame {
    const group = new THREE.Group();
    group.position.set(portal.x, portal.y + portal.h / 2, 0.2);
    ctx.root.add(group);
    if (painted) addPortalPicture(ctx, portal, group);
    const halo = ctx.mesh(ctx.plane, frameMaterial.clone(), 0, 0, 1.83, portal.w + 0.2, portal.h + 0.2, 1, group);
    ctx.ownMaterial(halo.material);
    addPortalLabel(ctx, portal, group, progress);
    // Illuminated pods, carved pedestals and dangling tassels frame each work.
    if (painted) addPortalPods(ctx, portal);
    return { portal, group, halo };
}

function addPortalPicture(ctx: BuildContext, portal: HubPortal, group: THREE.Group) {
    const image = ctx.ownMap(portraitPainting(portal.art));
    ctx.mesh(ctx.plane, ctx.basic('#fff7e5', { map: image }), 0, 0, 1.3, portal.w, portal.h, 1, group);
    for (const direction of [-1, 1]) {
        ctx.mesh(ctx.box, ctx.wood, direction * (portal.w / 2 + 0.15), 0, 1.55, 0.37, portal.h + 0.5, 0.42, group);
        ctx.mesh(ctx.box, ctx.gold, direction * (portal.w / 2 + 0.02), 0, 1.8, 0.065, portal.h + 0.14, 0.12, group);
        ctx.mesh(ctx.box, ctx.wood, 0, direction * (portal.h / 2 + 0.15), 1.55, portal.w + 0.64, 0.36, 0.42, group);
        ctx.mesh(ctx.box, ctx.gold, 0, direction * (portal.h / 2 + 0.02), 1.8, portal.w + 0.12, 0.065, 0.12, group);
        ctx.mesh(ctx.sphere, ctx.gold, direction * (portal.w / 2 + 0.14), portal.h / 2 + 0.14, 1.81, 0.16);
        ctx.tube(
            [
                [direction * 1.55, portal.h / 2 + 0.5, 0.5],
                [direction * 1.45, portal.h / 2 + 2, 0],
                [direction * 1.05, portal.h / 2 + 2.8, -0.1],
            ],
            0.033,
            ctx.wood,
            group
        );
    }
}

function addPortalLabel(ctx: BuildContext, portal: HubPortal, group: THREE.Group, progress: Progress | null) {
    const stars = progress ? starsFor(progress, portal.id) : 0;
    const text = ctx.ownMap(plateTexture(portal.short, portal.difficulty, portal.tier, stars));
    // A plank hung under the frame, in the frame's own wood and gold, wide as the frame.
    const width = portal.w + 0.64;
    const y = -portal.h / 2 - 0.82;
    ctx.mesh(ctx.box, ctx.wood, 0, y, 1.55, width, 1.0, 0.42, group);
    ctx.mesh(ctx.box, ctx.gold, 0, y + 0.5, 1.8, width, 0.065, 0.12, group);
    ctx.mesh(ctx.box, ctx.gold, 0, y - 0.5, 1.8, width, 0.065, 0.12, group);
    for (const direction of [-1, 1])
        ctx.mesh(ctx.box, ctx.gold, direction * (width / 2), y, 1.8, 0.065, 1.0, 0.12, group);
    ctx.mesh(
        ctx.plane,
        ctx.basic('#ffffff', { map: text, transparent: true, depthWrite: false }),
        0,
        y,
        1.82,
        width * 0.96,
        width * 0.96 * (200 / 1024),
        1,
        group
    );
}

function addPortalPods(ctx: BuildContext, portal: HubPortal) {
    for (const direction of [-1, 1]) {
        const x = portal.x + direction * 3.7;
        ctx.mesh(ctx.sphere, ctx.wood, x, 0.65, 0.5, 0.44, 0.65, 0.38);
        ctx.mesh(ctx.sphere, ctx.basic('#f9d286'), x, 2.05, 0.9, 0.26, 0.44, 0.19);
        ctx.tube(
            [
                [x, 1.1, 0.4],
                [x, 2.0, 0.4],
                [x + direction * 0.18, 2.9, 0.2],
            ],
            0.045,
            ctx.gold
        );
    }
}

export function buildPickups(ctx: BuildContext, level: Level, kit: KitRig | null) {
    const pickups: { pickup: Pickup; object: THREE.Mesh }[] = [];
    for (const pickup of kit ? [] : level.pickups) {
        const material = ctx.basic(pickup.kind === 'memory' ? '#ceecd2' : '#ffe8a4');
        const geo = ctx.geometry(pickup.kind, () =>
            pickup.kind === 'memory'
                ? new THREE.TorusGeometry(0.28, 0.052, 7, 28)
                : new THREE.OctahedronGeometry(0.19, 0)
        );
        const object = ctx.mesh(geo, material, pickup.x, pickup.y, 3.1, 1, pickup.kind === 'memory' ? 1 : 1.3, 1);
        object.userData['dynamic'] = true;
        pickups.push({ pickup, object });
    }
    return pickups;
}

export function buildCheckpoints(ctx: BuildContext, level: Level, kit: KitRig | null) {
    const flags: { checkpoint: Checkpoint; flag: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[] = [];
    for (const checkpoint of kit ? [] : level.checkpoints) {
        ctx.mesh(ctx.box, ctx.wood, checkpoint.x - 1.1, checkpoint.y + 1.3, 0.3, 0.08, 2.6, 0.08);
        const flag = ctx.mesh(ctx.plane, ctx.basic('#b8c891'), checkpoint.x - 0.55, checkpoint.y + 2, 0.4, 1, 0.55, 1);
        flags.push({ checkpoint, flag });
    }
    return flags;
}

export function buildGoal(ctx: BuildContext, level: Level, kit: KitRig | null) {
    if (kit || level.kind === 'hub') return;
    const x = level.length + 0.2;
    const shape = ctx.geometry('goal', () => new THREE.TorusGeometry(1.55, 0.13, 8, 44, Math.PI));
    ctx.mesh(shape, ctx.gold, x, 2.2, 0.8);
    for (const side of [-1, 1]) ctx.mesh(ctx.box, ctx.gold, x + side * 1.55, 1.1, 0.8, 0.2, 2.2, 0.2);
    const label = ctx.ownMap(labelTexture('Le phare vous attend', 'Passez sous l’arche pour terminer', '#fff1c9'));
    ctx.mesh(ctx.plane, ctx.basic('#ffffff', { map: label, transparent: true, depthWrite: false }), x, 5, 1.0, 8, 2, 1);
}
