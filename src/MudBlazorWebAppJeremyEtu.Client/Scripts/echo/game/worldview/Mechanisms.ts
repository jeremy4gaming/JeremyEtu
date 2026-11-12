import * as THREE from 'three/webgpu';
import type { Gate, Level, Switch } from '../Simulation.ts';
import type { BuildContext } from './Context.ts';
import { context2d } from './Context.ts';
import type { ChaseWallView } from './Types.ts';
import { buildWallSlices, chaseTheme, spawnMech } from './MechKit.ts';
import type { MechModel } from './MechKit.ts';

export interface GateWall {
    gate: Gate;
    group: THREE.Group;
    rune: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

export interface Lantern {
    sw: Switch;
    group: THREE.Group;
    lit: THREE.Mesh;
    unlit: THREE.Mesh;
}

// Arena gates: a tall bramble wall per gate, in front of the actor plane. Vanishes when opened.
export function buildGates(ctx: BuildContext, level: Level, mechs: MechModel | null = null): GateWall[] {
    const gateBars = ctx.ownMaterial(new THREE.MeshStandardMaterial({ color: '#3a2c20', roughness: 0.9 }));
    const gateGlow = ctx.ownMaterial(
        new THREE.MeshBasicMaterial({
            color: '#ffd678',
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        })
    );
    const gateWalls: GateWall[] = [];
    for (const gate of level.gates ?? []) {
        const group = new THREE.Group();
        group.position.set(gate.x, gate.y, 4.5);
        group.userData['dynamic'] = true;
        const model = mechs ? spawnMech(mechs, 'BrambleGate') : null;
        if (model) {
            model.scale.set(1.5, gate.h / 6, 1.3);
            group.add(model);
        } else {
            for (let bar = 0; bar <= 6; bar++)
                ctx.mesh(
                    ctx.box,
                    gateBars,
                    -0.3 + bar * 0.1 + (bar % 2) * 0.03,
                    gate.h / 2,
                    (bar % 2) * 0.06 - 0.03,
                    0.09,
                    gate.h,
                    0.09,
                    group
                ).rotation.z = (bar % 2 ? -1 : 1) * 0.04;
            for (const y of [0.4, gate.h - 0.4]) ctx.mesh(ctx.box, gateBars, 0, y, 0, 0.9, 0.16, 0.2, group);
        }
        const rune = ctx.mesh(ctx.sphere, gateGlow, 0, gate.h / 2, 0.15, 0.22, 0.3, 0.12, group);
        rune.userData['dynamic'] = true;
        ctx.root.add(group);
        gateWalls.push({ gate, group, rune });
    }
    return gateWalls;
}

// Lanternes : un interrupteur se voit et s'allume quand il est frappé.
export function buildLanterns(ctx: BuildContext, level: Level): Lantern[] {
    const lanternGlow = ctx.ownMaterial(
        new THREE.MeshBasicMaterial({
            color: '#ffd678',
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        })
    );
    const lanternUnlit = ctx.ownMaterial(new THREE.MeshStandardMaterial({ color: '#5a4a3a', roughness: 0.8 }));
    const lanterns: Lantern[] = [];
    for (const sw of level.switches ?? []) {
        const group = new THREE.Group();
        group.position.set(sw.x + sw.w / 2, sw.y, 4.5);
        group.userData['dynamic'] = true;
        ctx.mesh(ctx.box, lanternUnlit, 0, 0.5, 0, 0.12, 1.0, 0.12, group);
        ctx.mesh(ctx.box, lanternUnlit, 0, 1.08, 0, 0.5, 0.15, 0.5, group);
        const unlit = ctx.mesh(ctx.sphere, lanternUnlit, 0, 0.7, 0.1, 0.22, 0.3, 0.14, group);
        const lit = ctx.mesh(ctx.sphere, lanternGlow, 0, 0.7, 0.1, 0.3, 0.4, 0.2, group);
        lit.visible = false;
        ctx.root.add(group);
        lanterns.push({ sw, group, lit, unlit });
    }
    return lanterns;
}

// Poursuite : un mur de ronces sombres aux pointes rougeoyantes, déplacé chaque image selon l'état.
export function buildChaseWall(ctx: BuildContext, level: Level, mechs: MechModel | null = null): ChaseWallView | null {
    if (!(level.chases ?? []).length) return null;
    const theme = chaseTheme(level);
    const thorn = ctx.ownMaterial(new THREE.MeshStandardMaterial({ color: '#1d1626', roughness: 0.95 }));
    const ember = ctx.ownMaterial(
        new THREE.MeshBasicMaterial({
            color: theme.glow,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        })
    );
    const tipMaterial = ctx.ownMaterial(new THREE.MeshBasicMaterial({ color: '#ff8a3c', toneMapped: false }));
    const group = new THREE.Group();
    group.position.set(-100, 0, 4.2);
    group.userData['dynamic'] = true;
    group.visible = false;
    // Horizontal gradient pictures: a red warning haze ahead of the wall and a black shadow behind it.
    const haze = ctx.mesh(
        ctx.plane,
        ctx.ownMaterial(
            new THREE.MeshBasicMaterial({
                map: gradientTexture(ctx, [
                    [0, `rgba(${theme.haze},0.8)`],
                    [0.35, `rgba(${theme.haze},0.28)`],
                    [1, `rgba(${theme.haze},0)`],
                ]),
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
            })
        ),
        4.2,
        5,
        -0.3,
        8.4,
        40,
        1,
        group
    );
    ctx.mesh(
        ctx.plane,
        ctx.ownMaterial(
            new THREE.MeshBasicMaterial({
                map: gradientTexture(ctx, [
                    [0, `rgba(${theme.shade},0)`],
                    [0.5, `rgba(${theme.shade},0.9)`],
                    [1, `rgba(${theme.shade},1)`],
                ]),
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            })
        ),
        -4.2,
        5,
        -0.2,
        8,
        40,
        1,
        group
    );
    const slices = mechs ? buildWallSlices(mechs, theme.node, group) : [];
    const spikes: ChaseWallView['spikes'] = slices.length
        ? slices.map((slice, row) => ({ spike: slice, base: slice.position.y, row }))
        : buildSpikes(ctx, group, thorn, tipMaterial);
    if (!slices.length) ctx.mesh(ctx.box, thorn, -1.6, 5, 0, 1.8, 40, 0.9, group);
    const glow = ctx.mesh(ctx.box, ember, 0.4, 5, 0.3, 0.5, 40, 0.2, group);
    glow.userData['dynamic'] = true;
    ctx.root.add(group);
    return { group, glow, haze, spikes };
}

function gradientTexture(ctx: BuildContext, stops: [number, string][]) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 4;
    const g = context2d(canvas);
    const fill = g.createLinearGradient(0, 0, 256, 0);
    for (const [at, css] of stops) fill.addColorStop(at, css);
    g.fillStyle = fill;
    g.fillRect(0, 0, 256, 4);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return ctx.ownMap(texture);
}

function buildSpikes(
    ctx: BuildContext,
    group: THREE.Group,
    thorn: THREE.Material,
    tipMaterial: THREE.Material
): ChaseWallView['spikes'] {
    const spikes: ChaseWallView['spikes'] = [];
    for (let row = 0; row < 40; row++) {
        const length = 2.2 + ((row * 53) % 7) * 0.35;
        const spike = ctx.mesh(
            ctx.geometry('chase-spike', () => new THREE.ConeGeometry(0.42, 1, 6)),
            thorn,
            -0.6 + (row % 3) * 0.5,
            -8 + row * 0.5,
            (row % 2) * 0.2,
            1,
            length,
            1,
            group
        );
        spike.rotation.z = -Math.PI / 2 + (((row * 37) % 11) - 5) * 0.06;
        spike.position.x += length * 0.5;
        spike.userData['dynamic'] = true;
        const tip = ctx.mesh(
            ctx.geometry('chase-tip', () => new THREE.ConeGeometry(0.16, 0.5, 5)),
            tipMaterial,
            spike.position.x + length * 0.5 + 0.1,
            spike.position.y,
            spike.position.z + 0.05,
            1,
            1,
            1,
            group
        );
        tip.rotation.z = spike.rotation.z;
        spikes.push({ spike, base: spike.position.y, row });
    }
    return spikes;
}
