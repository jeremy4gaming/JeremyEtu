import type { ChallengeFrame } from './types.ts';

export function addSpikeRun({ add, baseId, startX, width, difficulty, hazard }: ChallengeFrame) {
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
}

export function addPlatformSpike({ add, baseId, startX, width, difficulty, hazard, platformColor }: ChallengeFrame) {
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
}

export function addPadRing({ add, baseId, startX, width, difficulty, platformColor }: ChallengeFrame) {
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
}

export function addTwinPlatforms({ add, baseId, startX, width, difficulty, hazard, platformColor }: ChallengeFrame) {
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
}

export function addStairs({ add, baseId, startX, width, difficulty, hazard, platformColor }: ChallengeFrame) {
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
}

export function addCoinArc({ add, baseId, startX, width, difficulty, hazard }: ChallengeFrame) {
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
}
