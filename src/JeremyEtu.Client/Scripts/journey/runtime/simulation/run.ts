// What a run changes, as it is at the start. The state of the page holds these fields, and every run takes new ones
// (resetPlayer): nothing goes from one run to the next.
import { createCombo, type ComboBank } from '../../combo.ts';
import { createFlow } from '../../flow-mode.ts';
import { createStorm } from '../../storm.ts';
import { GRAB_POSE, type Rail } from '../../features.ts';
import type { Challenge } from '../../meta/challenges.ts';
import type { buildStory } from '../../story.ts';
import type { Chasm } from '../../world-sequence.ts';
import type { TrackRoute } from '../../run-mode.ts';

export type Run = ReturnType<typeof freshRun>;

export const freshRun = () => ({
    ...movement(),
    ...mechanics(),
    ...obstacles(),
    ...counters(),
    ...goals(),
    ...presentation(),
});

const movement = () => ({
    x: 2,
    y: 0,
    vy: 0,
    speed: 8,
    rotation: 0,
    airRotation: 0,
    grounded: true,
    route: 'ground' as TrackRoute,
    lastLandingRoute: 'ground' as TrackRoute,
    coyote: 0,
    airTime: 0,
    accumulator: 0,
    skipSkywayRamp: false,
    /** Held on the ground: dives into the descents. */
    pumping: false,
    speedCapBonus: 0,
    lastLandingBoost: 0,
    lastLaunch: { t: -1, x: 0, speed: 0, vy: 0, face: 0, charge: 0, perfect: false, route: 'ground' as TrackRoute },
    wipeout: 0,
    /** Where the last fall was. */
    fallX: 0,
    wipeoutAngle: 0,
    wipeoutSpan: 0,
});

const mechanics = () => ({
    rail: null as Rail | null,
    railJoint: 0,
    railStartX: 0,
    /** In the air from the end of a rail or of a deck, without a hop. */
    rollOff: false,
    holdTime: 0,
    pressAir: false,
    pressAirTime: 0,
    pressAngle: 0,
    pressRotation: 0,
    pressWing: false,
    /** The press in the air is a dive: no spin. */
    diving: false,
    /** Seconds to the touchdown predicted at the press in the air. */
    pressGround: Infinity,
    spinDir: 0,
    grabs: 0,
    grabPose: 0,
    grabPoseTotal: GRAB_POSE,
    grabRewind: 0,
    grabRewindRate: 0,
    grabRewindDir: -1,
    grabHand: 0,
    stretchGrabs: 0,
    wing: false,
    wingAmount: 0,
    wingTime: 0,
    wingStartX: 0,
    wingTarget: 0,
    wingLift: 0,
    glideLoopAt: 0,
    /** Start of the last thermal announced by the wind. */
    thermalCue: -1,
});

// Their ids grow with x. The one hit or crossed in the current pass, and what was announced.
const obstacles = () => ({
    obstacleCursor: -1,
    obstacleHit: -1,
    obstacleOver: -1,
    obstacleMargin: Infinity,
    gapCue: -1,
    gapOver: null as Chasm | null,
    gapMargin: Infinity,
    gapCleared: null as Chasm | null,
    rockCue: -1,
    rockCues: 0,
    chasmFalls: 0,
    obstacleHits: 0,
    obstacleClears: 0,
    forkAct: -1,
    difficulty: 0,
    difficultyTier: 0,
});

const counters = () => ({
    runSeconds: 0,
    score: 0,
    coins: 0,
    collected: new Set<string>(),
    highPickups: 0,
    highPickupAct: -1,
    lastMilestone: 0,
    lastDistanceMark: 0,
    lastAct: 0,
    speedTier: 0,
    combo: createCombo(),
    /** Multiplier of the best chain put in the bank, and the one that the end of the run banked. */
    bestCombo: 0,
    finalCombo: null as ComboBank | null,
    flow: createFlow(false),
    storm: createStorm(false),
    achievement: { flips: 0 },
    actStats: { skyway: false, skywayTricks: 0, highTaken: 0, lowTaken: 0 },
    runStats: {
        bestTrick: null as { name: string; turns: number; points: number } | null,
        closeCalls: 0,
        perfects: 0,
    },
});

const goals = () => ({
    /** Voyage: the bits of its goals that are done. */
    mastery: 0,
    /** Libre: the three of the run. */
    challenges: null as Challenge[] | null,
    challengeNotice: null as string | null,
    story: null as ReturnType<typeof buildStory> | null,
    storyFound: null as Uint8Array | null,
    storyChapter: 0,
    storyBeat: 0,
    voyageArrived: false,
    onboard: 0,
    onboardAct: -1,
    onboardFlow: 0,
});

const presentation = () => ({
    notice: null as string | null,
    noticeUntil: 0,
    noticePriority: 0,
    noticeHoldUntil: 0,
    pendingMilestone: null as string | null,
    pendingReward: null as string | null,
    hudFinished: false,
    trickCallout: { text: null as string | null, t: -10, points: 0 },
    musicIntensity: 0,
    pulseGrowth: 0,
    pulseFade: 0,
    pulseEllipse: false,
    pickupTime: 0,
    trickPose: { tuck: 0, layout: 0, stretch: 0 },
    /** Gust in the back of the rider, eased. */
    windLean: 0,
    /** Dust of a gust: 0 is ready. */
    gustCue: 0,
    /** Seconds during which the sand covers the screen, once the storm caught the rider. */
    stormHold: 0,
});
