import * as THREE from 'three/webgpu';
import { createLineMesh, createSceneryElement } from '../meshes.ts';
import { getBigCoinY } from '../util.ts';
import { levelPlayLength, difficultyOf, levelSeed } from './measure.ts';
import type { LayoutContext } from './types.ts';

export function addBigCoins(ctx: LayoutContext) {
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

export function addThemeScenery(ctx: LayoutContext) {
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

export function addFinishGate(ctx: LayoutContext) {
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
