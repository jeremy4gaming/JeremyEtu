// `/journey?debug` snapshot (window.__JOURNEY_DIAGNOSTICS__). The key set is a
// contract for QA/performance scripts: add fields, never rename or remove them.
import { worldAct } from '../WorldSequence.ts';
import { comboActive, comboMultiplier, comboValue } from '../Combo.ts';
import type { JourneyState } from './State.ts';

export function installDiagnostics(state: JourneyState) {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    window.__JOURNEY_DIAGNOSTICS__ = {
        snapshot: () => ({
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
            combo: {
                active: comboActive(state.combo),
                links: state.combo.links,
                pending: state.combo.pending,
                multiplier: comboActive(state.combo) ? comboMultiplier(state.combo) : 0,
                value: comboValue(state.combo),
                grace: state.combo.grace,
                tricks: state.combo.tricks,
                support: state.combo.support,
                relics: state.combo.relics,
            },
            finalCombo: state.finalCombo,
            wipeout: state.wipeout,
            rotation: state.rotation,
            airRotation: state.airRotation,
            inputOwner: state.inputOwner,
            riderMargin: state.camera ? state.x - state.camera.position.x - state.camera.left : null,
            chunks: state.chunks.size,
            pickups: state.collectibles.length,
            // Flow V2 (seeded terrain): seed, act difficulty tier, hazard counters.
            terrainSeed: state.terrainSeed ?? 0,
            difficultyTier: state.difficultyTier ?? 0,
            hazards: { falls: state.chasmFalls ?? 0, hits: state.obstacleHits ?? 0, clears: state.obstacleClears ?? 0 },
            // Flow V3: Flow gauge / mode, Libre storm, spin direction, run stats.
            flow: state.flow
                ? {
                      gauge: state.flow.gauge,
                      active: state.flow.active,
                      timeLeft: state.flow.timeLeft,
                      level: state.flow.level,
                      count: state.flow.count,
                  }
                : null,
            storm: state.storm?.enabled
                ? {
                      x: state.storm.x,
                      speed: state.storm.speed,
                      gap: state.storm.gap,
                      danger: state.storm.danger,
                      warn: state.storm.warn,
                      lastChance: state.storm.lastChance,
                      caught: state.storm.caught,
                  }
                : null,
            speedCapBonus: state.speedCapBonus ?? 0,
            spinDir: state.spinDir ?? 0,
            runStats: state.runStats ? { ...state.runStats } : null,
            fps: state.performance.fps,
            refreshRate: state.performance.refreshRate,
            pixelRatio: state.renderer?.getPixelRatio() ?? 0,
            drawingBuffer: state.renderer
                ? {
                      width: state.renderer.domElement.width,
                      height: state.renderer.domElement.height,
                  }
                : null,
            render: state.renderer
                ? {
                      calls: state.lastRenderCalls,
                      drawCalls: state.lastDrawCalls,
                      triangles: state.lastRenderTriangles,
                      geometries: state.renderer.info.memory.geometries,
                      textures: state.renderer.info.memory.textures,
                  }
                : null,
        }),
    };
}

export function removeDiagnostics() {
    delete window.__JOURNEY_DIAGNOSTICS__;
}
