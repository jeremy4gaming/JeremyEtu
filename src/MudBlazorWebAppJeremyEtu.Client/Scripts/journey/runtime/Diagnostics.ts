// `/journey?debug` snapshot (window.__JOURNEY_DIAGNOSTICS__). The key set is a
// contract for QA/performance scripts: add fields, never rename or remove them.
import { worldAct } from '../WorldSequence.ts';
import { comboActive, comboMultiplier, comboValue } from '../Combo.ts';
import type { JourneyState } from './State.ts';

export function installDiagnostics(state: JourneyState) {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    window.__JOURNEY_DIAGNOSTICS__ = {
        snapshot: () => snapshot(state),
    };
}

export function removeDiagnostics() {
    delete window.__JOURNEY_DIAGNOSTICS__;
}

function snapshot(state: JourneyState) {
    return {
        levelId: state.level?.id ?? null,
        playing: state.playing,
        distance: Math.floor(state.x),
        act: state.level ? worldAct(state.level.id, state.x).name : null,
        route: state.route,
        lastLandingRoute: state.lastLandingRoute,
        speed: state.speed,
        grounded: state.grounded,
        y: state.y,
        vy: state.vy,
        pressed: state.pressed,
        charge: state.charge,
        paused: state.paused,
        cameraX: state.camera?.position.x ?? null,
        score: state.score,
        combo: comboSnapshot(state.combo),
        finalCombo: state.finalCombo,
        wipeout: state.wipeout,
        rotation: state.rotation,
        airRotation: state.airRotation,
        inputOwner: state.inputOwner,
        riderMargin: state.camera ? state.x - state.camera.position.x - state.camera.left : null,
        chunks: state.chunks.size,
        pickups: state.collectibles.length,
        ...seedAndHazards(state),
        // Flow V3: Flow gauge / mode, Libre storm, spin direction, run stats.
        flow: flowSnapshot(state.flow),
        storm: stormSnapshot(state.storm),
        speedCapBonus: state.speedCapBonus ?? 0,
        spinDir: state.spinDir ?? 0,
        runStats: state.runStats ? { ...state.runStats } : null,
        fps: state.performance.fps,
        refreshRate: state.performance.refreshRate,
        pixelRatio: state.renderer?.getPixelRatio() ?? 0,
        drawingBuffer: drawingBufferSnapshot(state.renderer),
        render: renderSnapshot(state),
    };
}

// Flow V2 (seeded terrain): seed, act difficulty tier, hazard counters.
function seedAndHazards(state: JourneyState) {
    return {
        terrainSeed: state.terrainSeed ?? 0,
        difficultyTier: state.difficultyTier ?? 0,
        hazards: { falls: state.chasmFalls ?? 0, hits: state.obstacleHits ?? 0, clears: state.obstacleClears ?? 0 },
    };
}

function comboSnapshot(combo: JourneyState['combo']) {
    return {
        active: comboActive(combo),
        links: combo.links,
        pending: combo.pending,
        multiplier: comboActive(combo) ? comboMultiplier(combo) : 0,
        value: comboValue(combo),
        grace: combo.grace,
        tricks: combo.tricks,
        support: combo.support,
        relics: combo.relics,
    };
}

function flowSnapshot(flow: JourneyState['flow']) {
    return flow
        ? {
              gauge: flow.gauge,
              active: flow.active,
              timeLeft: flow.timeLeft,
              level: flow.level,
              count: flow.count,
          }
        : null;
}

function stormSnapshot(storm: JourneyState['storm']) {
    return storm?.enabled
        ? {
              x: storm.x,
              speed: storm.speed,
              gap: storm.gap,
              danger: storm.danger,
              warn: storm.warn,
              lastChance: storm.lastChance,
              caught: storm.caught,
          }
        : null;
}

function drawingBufferSnapshot(renderer: JourneyState['renderer']) {
    return renderer
        ? {
              width: renderer.domElement.width,
              height: renderer.domElement.height,
          }
        : null;
}

function renderSnapshot(state: JourneyState) {
    const renderer = state.renderer;
    return renderer
        ? {
              calls: state.lastRenderCalls,
              drawCalls: state.lastDrawCalls,
              triangles: state.lastRenderTriangles,
              geometries: renderer.info.memory.geometries,
              textures: renderer.info.memory.textures,
          }
        : null;
}
