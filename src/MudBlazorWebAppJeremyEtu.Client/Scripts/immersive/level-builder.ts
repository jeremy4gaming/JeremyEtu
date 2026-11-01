// Construction du niveau Immersive : objets authored, défis générés selon la durée, pièces et décor.
// Fonction pure : renvoie les données des objets et les groupes Three.js ; le jeu les ajoute à la scène.

import * as THREE from 'three';
import { WORLD } from './config.ts';
import { createLineMesh, createSceneryElement } from './meshes.ts';
import { playLength } from './progress.ts';
import { getBigCoinY, hashText, overlapsPit } from './util.ts';

export interface LevelObjectData {
    id: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    color?: string;
    solid?: boolean;
    payload?: string;
    zIndex?: number;
}
export interface LevelData {
    metadata?: { id?: string; name?: string; difficulty?: number; length?: number };
    objects: LevelObjectData[];
}
export interface VisualProfile {
    kind: string;
    sky: string;
    horizon: string;
    accent: string;
    secondary: string;
    fog: number;
}
export interface LayoutEntry {
    object: LevelObjectData;
    hidden: boolean;
}
export interface LayoutContext {
    level: LevelData;
    levelId: string;
    visual: VisualProfile;
    accent: string;
    quality: string;
    collected: Set<string>;
    add: (object: LevelObjectData, hidden?: boolean) => number;
}
export interface Pit {
    x: number;
    width: number;
}

function difficultyOf(level: LevelData | null | undefined) {
    return Math.max(1, Math.min(10, Number(level?.metadata?.difficulty) || 1));
}

function computeLevelLength(level: LevelData) {
    return Math.max(...level.objects.map((object) => object.x + object.width), 30) + WORLD.levelPadding;
}

export function levelPlayLength(level: LevelData) {
    return playLength(level?.metadata?.length, computeLevelLength(level), level?.metadata?.difficulty);
}

export function buildLevelLayout(
    level: LevelData,
    {
        levelId,
        visual,
        accent,
        quality,
        collected,
    }: { levelId: string; visual: VisualProfile; accent: string; quality: string; collected: Set<string> }
) {
    const entries: LayoutEntry[] = [];
    const ctx: LayoutContext = {
        level,
        levelId,
        visual,
        accent,
        quality,
        collected,
        add: (object: LevelObjectData, hidden = false) => entries.push({ object, hidden }),
    };

    const sortedObjects = [...level.objects].sort((left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0));
    for (const object of sortedObjects) {
        ctx.add(object);
    }

    addDurationExtensionGround(ctx);
    addDurationExtensionGameplay(ctx);
    addBigCoins(ctx);
    const scenery = addThemeScenery(ctx);
    const finishGate = addFinishGate(ctx);

    return { objects: entries, scenery, finishGate, fog: new THREE.FogExp2(visual.fog, 0.018) };
}

function levelSeed(ctx: LayoutContext) {
    return hashText(ctx.level.metadata?.id || ctx.levelId || 'level');
}

function authoredGroundEnd(level: LevelData) {
    const groundBlocks = level.objects
        .filter(
            (object) =>
                object.type === 'Block' &&
                object.solid !== false &&
                Math.abs(object.y + object.height - WORLD.groundTop) <= 0.25 &&
                object.x >= -1
        )
        .sort((left, right) => left.x - right.x);

    let groundEnd = 0;
    for (const object of groundBlocks) {
        if (object.x > groundEnd + 1.5) {
            continue;
        }
        groundEnd = Math.max(groundEnd, object.x + object.width);
    }

    return Math.max(groundEnd, computeLevelLength(level) - WORLD.levelPadding);
}

function addDurationExtensionGround(ctx: LayoutContext) {
    const levelLength = levelPlayLength(ctx.level);
    const groundEnd = authoredGroundEnd(ctx.level);
    if (levelLength <= groundEnd + 4) {
        return;
    }

    const pits = generatedPits(ctx, levelLength);
    let cursor = groundEnd;
    let segmentIndex = 0;

    for (const pit of pits) {
        addExtensionGroundSegment(ctx, segmentIndex, cursor, pit.x - cursor);
        ctx.add({
            id: `duration-pit-${segmentIndex}-marker`,
            type: 'Decoration',
            x: pit.x - 1.6,
            y: 2.45,
            width: 1.2,
            height: 1.2,
            rotation: 45,
            color: '#fbbf24',
            solid: false,
            payload: 'warning',
            zIndex: -1,
        });
        cursor = pit.x + pit.width;
        segmentIndex += 1;
    }

    addExtensionGroundSegment(ctx, segmentIndex, cursor, levelLength + WORLD.levelPadding - cursor);
}

function addExtensionGroundSegment(ctx: LayoutContext, index: number, x: number, width: number) {
    if (width <= 0.5) {
        return;
    }

    ctx.add({
        id: `duration-extension-ground-${index}`,
        type: 'Block',
        x,
        y: -1,
        width,
        height: 2,
        rotation: 0,
        color: ctx.visual.horizon,
        solid: true,
        payload: '',
        zIndex: -2,
    });
}

function addDurationExtensionGameplay(ctx: LayoutContext) {
    const levelLength = levelPlayLength(ctx.level);
    const startX = Math.max(authoredGroundEnd(ctx.level) + 8, computeLevelLength(ctx.level) + 2);
    const endX = levelLength - 14;
    if (endX <= startX + 12) {
        return;
    }

    const difficulty = difficultyOf(ctx.level);
    const seed = levelSeed(ctx);
    const spacing = difficulty <= 3 ? 23 - difficulty * 1.5 : Math.max(11.5, 18 - difficulty * 0.55);
    const pits = generatedPits(ctx, levelLength);
    let sequence = 0;

    let lastPattern = -1;
    for (let x = startX; x < endX; x += spacing) {
        const challengeEnd = Math.min(endX, x + spacing);
        if (!overlapsPit(x, challengeEnd, pits)) {
            const isBreather = sequence > 0 && sequence % (difficulty >= 7 ? 4 : 3) === 0;
            lastPattern = addGeneratedChallenge(
                ctx,
                sequence,
                x,
                challengeEnd,
                difficulty,
                seed,
                lastPattern,
                isBreather
            );
        }
        sequence += 1;
    }

    pits.forEach((pit, index) => addGeneratedPitChallenge(ctx, index, pit, difficulty));
}

function generatedPits(ctx: LayoutContext, levelLength: number): Pit[] {
    const difficulty = difficultyOf(ctx.level);
    const groundEnd = authoredGroundEnd(ctx.level);
    const startX = Math.max(groundEnd + 22, computeLevelLength(ctx.level) + 16);
    const endX = levelLength - 22;
    const available = endX - startX;
    if (available < 55) {
        return [];
    }

    const seed = levelSeed(ctx);
    const pitWidth = difficulty <= 2 ? 1.85 : difficulty <= 3 ? 2.15 : difficulty <= 6 ? 2.65 : 3.05;
    const desiredCount = difficulty <= 3 ? 2 : difficulty <= 6 ? 3 : 4;
    const count = Math.max(1, Math.min(desiredCount, Math.floor(available / 44)));
    const interval = available / (count + 1);

    return Array.from({ length: count }, (_, index) => {
        const wiggle = (((seed >> (index * 3)) & 7) - 3) * 0.45;
        return {
            x: Math.round((startX + interval * (index + 1) + wiggle) * 10) / 10,
            width: pitWidth,
        };
    });
}

function addGeneratedPitChallenge(ctx: LayoutContext, index: number, pit: Pit, difficulty: number) {
    const baseId = `duration-pit-${index}`;
    const platformColor = difficulty >= 7 ? ctx.visual.accent : ctx.visual.horizon;
    const gapCenter = pit.x + pit.width / 2;

    ctx.add({
        id: `${baseId}-coin`,
        type: 'Coin',
        x: gapCenter - 0.4,
        y: difficulty <= 3 ? 3.6 : 4.15,
        width: 0.78,
        height: 0.78,
        rotation: 0,
        color: '#facc15',
        solid: false,
        payload: '',
        zIndex: 4,
    });

    if (difficulty <= 3) {
        ctx.add({
            id: `${baseId}-step-after`,
            type: 'Block',
            x: pit.x + pit.width + 2.4,
            y: 0.45,
            width: 5.6,
            height: 0.65,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        return;
    }

    ctx.add({
        id: `${baseId}-step-before`,
        type: 'Block',
        x: pit.x - 5.3,
        y: 2.15,
        width: 3.8,
        height: 0.65,
        rotation: 0,
        color: platformColor,
        solid: true,
        payload: '',
        zIndex: 1,
    });
    ctx.add({
        id: `${baseId}-step-after`,
        type: 'Block',
        x: pit.x + pit.width + 1.8,
        y: difficulty <= 6 ? 2.85 : 3.25,
        width: 4.2,
        height: 0.65,
        rotation: 0,
        color: platformColor,
        solid: true,
        payload: '',
        zIndex: 1,
    });

    if (difficulty >= 7) {
        ctx.add({
            id: `${baseId}-upper-coin`,
            type: 'Coin',
            x: pit.x + pit.width + 3.2,
            y: 4.65,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
    }
}

function addGeneratedChallenge(
    ctx: LayoutContext,
    sequence: number,
    startX: number,
    endX: number,
    difficulty: number,
    seed: number,
    lastPattern = -1,
    isBreather = false
) {
    const profile = ctx.visual;
    const add = ctx.add;
    const width = Math.max(7, endX - startX);
    let pattern = Math.abs((seed * 31 + sequence * 17 + difficulty * 13) % 6);
    if (difficulty <= 2) {
        pattern = [0, 1, 4, 5][(sequence + seed) % 4];
    } else if (difficulty <= 3) {
        pattern = [0, 1, 2, 4, 5][(sequence + seed) % 5];
    }
    if (pattern === lastPattern) {
        pattern = (pattern + 1 + (seed % 3)) % 6;
    }
    if (isBreather) {
        pattern = 5;
    }
    const accent = sequence % 2 === 0 ? profile.accent : profile.secondary;
    const hazard = difficulty >= 7 ? '#fb7185' : '#ef4444';
    const platformColor = difficulty >= 7 ? profile.accent : profile.horizon;
    const baseId = `duration-${sequence}`;

    add({
        id: `${baseId}-marker`,
        type: 'Decoration',
        x: startX + 1,
        y: 2.35,
        width: 1,
        height: 1,
        rotation: 45,
        color: accent,
        solid: false,
        payload: 'warning',
        zIndex: -1,
    });

    if (pattern === 0) {
        const spikeSize = difficulty <= 3 ? 1.08 : 1.25;
        const spikeX = difficulty <= 3 ? startX + 4.2 : startX + 2.4;
        add({
            id: `${baseId}-spike-a`,
            type: 'Spike',
            x: spikeX,
            y: 1,
            width: spikeSize,
            height: spikeSize,
            rotation: 0,
            color: hazard,
            solid: true,
            payload: '',
            zIndex: 2,
        });
        if (difficulty >= 4) {
            add({
                id: `${baseId}-spike-b`,
                type: 'Spike',
                x: startX + 4.2,
                y: 1,
                width: 1.2,
                height: 1.2,
                rotation: 0,
                color: hazard,
                solid: true,
                payload: '',
                zIndex: 2,
            });
        }
        add({
            id: `${baseId}-coin-a`,
            type: 'Coin',
            x: startX + width * 0.55,
            y: 3.4,
            width: 0.8,
            height: 0.8,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
        return pattern;
    }

    if (pattern === 1) {
        const platformWidth = difficulty <= 3 ? Math.min(5.6, width - 7) : Math.min(4.4, width - 4);
        const spikeOffset = difficulty <= 3 ? 7.2 : difficulty <= 6 ? 5.6 : 4.4;
        add({
            id: `${baseId}-platform`,
            type: 'Block',
            x: startX + 3,
            y: difficulty <= 3 ? 2.7 : 3,
            width: platformWidth,
            height: 0.75,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        add({
            id: `${baseId}-spike`,
            type: 'Spike',
            x: startX + width - spikeOffset,
            y: 1,
            width: difficulty <= 3 ? 1.08 : 1.3,
            height: difficulty <= 3 ? 1.08 : 1.3,
            rotation: 0,
            color: hazard,
            solid: true,
            payload: '',
            zIndex: 2,
        });
        add({
            id: `${baseId}-coin-a`,
            type: 'Coin',
            x: startX + 3.4,
            y: 4.7,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
        add({
            id: `${baseId}-coin-b`,
            type: 'Coin',
            x: startX + 5.1,
            y: 4.7,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
        return pattern;
    }

    if (pattern === 2) {
        add({
            id: `${baseId}-pad`,
            type: 'Pad',
            x: startX + 2.3,
            y: 1,
            width: 1.65,
            height: 0.35,
            rotation: 0,
            color: '#22c55e',
            solid: false,
            payload: '{"boost":19}',
            zIndex: 3,
        });
        add({
            id: `${baseId}-ring`,
            type: 'Ring',
            x: startX + Math.min(6, width * 0.48),
            y: 3.7,
            width: 1.25,
            height: 1.25,
            rotation: 0,
            color: '#fde047',
            solid: false,
            payload: '{"boost":18}',
            zIndex: 3,
        });
        add({
            id: `${baseId}-landing`,
            type: 'Block',
            x: startX + width - 6.2,
            y: 2.55,
            width: difficulty <= 3 ? 5.6 : 4.4,
            height: 0.75,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        add({
            id: `${baseId}-coin`,
            type: 'Coin',
            x: startX + width - 3.2,
            y: 4.1,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
        return pattern;
    }

    if (pattern === 3) {
        add({
            id: `${baseId}-platform-a`,
            type: 'Block',
            x: startX + 1.6,
            y: 2.75,
            width: 3,
            height: 0.65,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        add({
            id: `${baseId}-platform-b`,
            type: 'Block',
            x: startX + width - 5,
            y: 3.45,
            width: 3.6,
            height: 0.65,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        add({
            id: `${baseId}-spike-a`,
            type: 'Spike',
            x: startX + 7.1,
            y: 1,
            width: 1.15,
            height: 1.15,
            rotation: 0,
            color: hazard,
            solid: true,
            payload: '',
            zIndex: 2,
        });
        if (difficulty >= 6) {
            add({
                id: `${baseId}-saw`,
                type: 'Saw',
                x: startX + width - 2.5,
                y: 4.35,
                width: 1.2,
                height: 1.2,
                rotation: 0,
                color: '#e5e7eb',
                solid: true,
                payload: '',
                zIndex: 3,
            });
        }
        return pattern;
    }

    if (pattern === 5) {
        add({
            id: `${baseId}-stair-low`,
            type: 'Block',
            x: startX + 2.4,
            y: 2.05,
            width: difficulty <= 3 ? 5.2 : 4.2,
            height: 0.65,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        add({
            id: `${baseId}-stair-high`,
            type: 'Block',
            x: startX + Math.min(width - 6, 8.4),
            y: difficulty <= 3 ? 2.85 : 3.35,
            width: difficulty <= 3 ? 5 : 4,
            height: 0.65,
            rotation: 0,
            color: platformColor,
            solid: true,
            payload: '',
            zIndex: 1,
        });
        add({
            id: `${baseId}-coin-low`,
            type: 'Coin',
            x: startX + 3.9,
            y: 3.2,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
        add({
            id: `${baseId}-coin-high`,
            type: 'Coin',
            x: startX + Math.min(width - 4.2, 10.2),
            y: difficulty <= 3 ? 4.1 : 4.65,
            width: 0.78,
            height: 0.78,
            rotation: 0,
            color: '#facc15',
            solid: false,
            payload: '',
            zIndex: 4,
        });
        if (difficulty >= 6) {
            add({
                id: `${baseId}-spike`,
                type: 'Spike',
                x: startX + width - 3.5,
                y: 1,
                width: 1.15,
                height: 1.15,
                rotation: 0,
                color: hazard,
                solid: true,
                payload: '',
                zIndex: 2,
            });
        }
        return pattern;
    }

    add({
        id: `${baseId}-coin-a`,
        type: 'Coin',
        x: startX + 2.5,
        y: 3.2,
        width: 0.78,
        height: 0.78,
        rotation: 0,
        color: '#facc15',
        solid: false,
        payload: '',
        zIndex: 4,
    });
    add({
        id: `${baseId}-coin-b`,
        type: 'Coin',
        x: startX + 4.2,
        y: 3.9,
        width: 0.78,
        height: 0.78,
        rotation: 0,
        color: '#facc15',
        solid: false,
        payload: '',
        zIndex: 4,
    });
    add({
        id: `${baseId}-spike`,
        type: 'Spike',
        x: startX + width - (difficulty <= 6 ? 6.2 : 4.8),
        y: 1,
        width: 1.35,
        height: 1.35,
        rotation: 0,
        color: hazard,
        solid: true,
        payload: '',
        zIndex: 2,
    });
    if (difficulty >= 8) {
        add({
            id: `${baseId}-spike-b`,
            type: 'Spike',
            x: startX + width - 3.25,
            y: 1,
            width: 1.2,
            height: 1.2,
            rotation: 0,
            color: hazard,
            solid: true,
            payload: '',
            zIndex: 2,
        });
    }
    return pattern;
}

function addBigCoins(ctx: LayoutContext) {
    const levelLength = levelPlayLength(ctx.level);
    const difficulty = difficultyOf(ctx.level);
    const seed = levelSeed(ctx);

    [0.28, 0.58, 0.84].forEach((ratio, index) => {
        const offset = (((seed >>> (index * 4)) % 9) - 4) * 0.75;
        ctx.add(
            {
                id: `big-coin-${index + 1}`,
                type: 'Coin',
                x: Math.max(12, Math.min(levelLength - 18, levelLength * ratio + offset)),
                y: getBigCoinY(index, difficulty, seed),
                width: 1.45,
                height: 1.45,
                rotation: 0,
                color: '#fbbf24',
                solid: false,
                payload: JSON.stringify({ bigCoin: true, index: index + 1 }),
                zIndex: 5,
            },
            ctx.collected.has(String(index + 1))
        );
    });
}

function addThemeScenery(ctx: LayoutContext) {
    const profile = ctx.visual;
    const levelLength = levelPlayLength(ctx.level);
    const group = new THREE.Group();
    group.userData = { type: 'ThemeScenery', kind: profile.kind };

    const skyMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(profile.sky),
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(levelLength + 60, 22), skyMaterial);
    sky.position.set(levelLength / 2, 5.6, -9.5);
    group.add(sky);

    const horizonMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(profile.horizon),
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
    });
    const horizon = new THREE.Mesh(new THREE.PlaneGeometry(levelLength + 60, 4.5), horizonMaterial);
    horizon.position.set(levelLength / 2, -0.35, -8.8);
    group.add(horizon);

    const accentLine = createLineMesh(-8, levelLength + 12, 0.08, new THREE.Color(profile.accent), 0.42, -3.2);
    group.add(accentLine);

    const sceneryCount = ctx.quality === 'high' ? 16 : ctx.quality === 'performance' ? 7 : 12;
    for (let index = 0; index < sceneryCount; index += 1) {
        const x = 4 + index * (levelLength / Math.max(1, sceneryCount - 1));
        group.add(createSceneryElement(profile, x, index));
    }

    return group;
}

function addFinishGate(ctx: LayoutContext) {
    const levelLength = levelPlayLength(ctx.level);
    const themeColor = new THREE.Color(ctx.accent);
    const group = new THREE.Group();

    const postGeometry = new THREE.BoxGeometry(0.35, 5.2, 0.8);
    const postMaterial = new THREE.MeshStandardMaterial({
        color: themeColor,
        emissive: themeColor,
        emissiveIntensity: 0.75,
        metalness: 0.25,
        roughness: 0.25,
    });
    const leftPost = new THREE.Mesh(postGeometry, postMaterial.clone());
    const rightPost = new THREE.Mesh(postGeometry, postMaterial.clone());
    leftPost.position.set(levelLength, 2.4, 0);
    rightPost.position.set(levelLength + 2.2, 2.4, 0);

    const bannerGeometry = new THREE.BoxGeometry(2.8, 0.35, 0.7);
    const bannerMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: themeColor,
        emissiveIntensity: 0.45,
    });
    const banner = new THREE.Mesh(bannerGeometry, bannerMaterial);
    banner.position.set(levelLength + 1.1, 4.8, 0);

    const ringGeometry = new THREE.TorusGeometry(1.05, 0.08, 12, 48);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: themeColor, transparent: true, opacity: 0.65 });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.position.set(levelLength + 1.1, 2.55, 0.05);

    group.add(leftPost, rightPost, banner, ring);
    group.userData = { type: 'FinishGate' };
    return group;
}
