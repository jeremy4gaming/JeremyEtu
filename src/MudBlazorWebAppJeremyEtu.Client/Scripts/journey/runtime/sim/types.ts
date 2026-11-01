import type { Rail, Thermal } from '../../Features.ts';
import type { Chasm, travelProfile } from '../../WorldSequence.ts';
import type { ChallengeRun } from '../../meta/Challenges.ts';
import type { AudioState } from '../Audio.ts';
import type { JourneyState, TrackRoute } from '../State.ts';

export interface SimRunStats {
    tricks: number;
    bestTrick: { name: string; kind: string; turns: number; points: number } | null;
    flows: number;
    maxMultiplier: number;
    closeCalls: number;
    hazardClears: number;
    perfects: number;
    endReason: string | null;
}
export interface SimCallout {
    text: string | null;
    t: number;
    points: number;
}
export interface SimLaunch {
    t: number;
    x: number;
    speed: number;
    vy: number;
    face: number;
    charge: number;
    perfect: boolean;
    route: TrackRoute;
}
export interface ActStats {
    skyway: boolean;
    skywayTricks: number;
    highTaken: number;
    lowTaken: number;
}
export interface SimExtra {
    onboard: number;
    onboardAct: number;
    onboardFlow: number;
    rail: Rail | null;
    railJoint: number;
    railStartX: number;
    pressAir: boolean;
    pressAirTime: number;
    pressAngle: number;
    pressRotation: number;
    pressWing: boolean;
    diving: boolean;
    pressGround: number;
    grabRewind: number;
    grabRewindRate: number;
    grabHand: number;
    grabRewindDir: number;
    stretchGrabs: number;
    grabPoseTotal: number;
    wingTime: number;
    wingStartX: number;
    wingTarget: number;
    wingLift: number;
    glideLoopAt: number;
    thermalCue: number;
    forkAct: number;
    lastDistanceMark: number;
    speedTier: number;
    windLean: number;
    rollOff: boolean;
    achievement: { flips: number };
    audio: AudioState['audio'];
    obstacleHit: number;
    obstacleOver: number;
    obstacleMargin: number;
    gapCue: number;
    rockCue: number;
    rockCues: number;
    gapOver: Chasm | null;
    gapMargin: number;
    gapCleared: Chasm | null;
    flowEndPending: string | null;
    trickCallout: SimCallout;
    lastLaunch: SimLaunch;
    challengeRun: ChallengeRun | null;
    actStats: ActStats;
    pendingMastery: number[];
    challengeSetPaid: boolean;
    challengeNotice: string | null;
}
export type SimState = Omit<JourneyState, keyof SimExtra> & SimExtra;

// Per-step values read once at the top of step() and reused by its phases.
export interface StepFrame {
    delta: number;
    zen: boolean;
    profile: ReturnType<typeof travelProfile>;
    capBonus: number;
    slope: number;
    previousX: number;
    thermal: Thermal | null;
}
