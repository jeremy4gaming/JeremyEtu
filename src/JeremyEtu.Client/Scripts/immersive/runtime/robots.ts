// Robots take the start when no other player is running at that moment.
import * as THREE from 'three/webgpu';
import { createCharacter, createNameLabel, disposeMesh } from '../meshes.ts';
import { hasActiveRival } from '../presence.ts';
import { progressPercent } from '../progress.ts';
import { isRaceRunning } from '../race-phase.ts';
import { planRobot, robotPose } from '../robots.ts';
import type { RobotPose, RobotRunner } from '../robots.ts';
import { courseLength, state } from './context.ts';

// Two robots start ahead and fall on the way; the last one starts behind and finishes: a player who
// finishes the level wins the race.
const LINE_UP = [
    { name: 'Pixo', color: '#f472b6', headStart: 0.9, reach: 3, giveUpAt: 0.38 },
    { name: 'Nox', color: '#a3e635', headStart: 0.45, reach: 1.8, giveUpAt: 0.7 },
    { name: 'Vega', color: '#c084fc', headStart: -0.4, reach: 0.6, giveUpAt: 1 },
];
const RACE_Z = -0.6;

export function clearRobots() {
    for (const { group } of state.robots.runners) {
        state.view.scene?.remove(group);
        disposeMesh(group);
    }
    state.robots.runners = [];
}

export function prepareRobots() {
    clearRobots();
    const { level, view } = state;
    if (!level.current || !view.scene) {
        return;
    }

    for (const { name, color, headStart, reach, giveUpAt } of LINE_UP) {
        const path = planRobot({ objects: level.objects, length: courseLength(), reach, giveUpAt });
        const { group: character } = createCharacter(color, { robot: true, opacity: 0.72 });
        const group = new THREE.Group();
        group.add(character, createNameLabel(name, new THREE.Color(color)));
        group.visible = false;
        view.scene.add(group);
        state.robots.runners.push({
            name,
            color,
            headStart,
            path,
            group,
            character,
            pose: { x: 0, y: 0, rotation: 0, gravityDirection: 1 },
            running: true,
        });
    }
    resetRobots();
}

export function resetRobots() {
    state.robots.clock = 0;
    // Decided once per attempt: the robots neither appear nor vanish in the middle of a run.
    state.robots.entered = !hasActiveRival(state.presence.remotePlayers);
    for (const robot of state.robots.runners) {
        robot.running = robotPose(robot.path, robot.headStart, robot.pose);
    }
}

function robotsRace() {
    return state.robots.entered && state.race.phase !== 'lobby';
}

export function updateRobots(delta: number) {
    const { robots, race } = state;
    const racing = robotsRace();
    // The others go on after a crash or a finish; only a pause stops them.
    if (racing && race.phase !== 'paused') {
        robots.clock += delta;
    }

    for (const robot of robots.runners) {
        const wasRunning = robot.running;
        robot.running = robotPose(robot.path, robots.clock + robot.headStart, robot.pose);
        robot.group.visible = racing && (robot.running || robot.path.finished);
        placeCharacter(robot.group, robot.character, robot.pose);
        if (racing && wasRunning && !robot.running && !robot.path.finished && isRaceRunning(race)) {
            state.view.particles?.burst(robot.group.position.clone(), robot.color);
        }
    }
}

function placeCharacter(group: THREE.Object3D, character: THREE.Object3D, pose: RobotPose) {
    group.position.set(pose.x, pose.y, RACE_Z);
    character.rotation.z = pose.rotation;
    character.scale.y = pose.gravityDirection;
}

/** The robots as the race board shows them. */
export function robotStandings() {
    if (!robotsRace() || !state.level.current) {
        return [];
    }

    return state.robots.runners.map((robot: RobotRunner) => ({
        playerName: robot.name,
        color: robot.color,
        progress: progressPercent(Math.max(0, robot.pose.x), courseLength()),
        isAlive: robot.running || robot.path.finished,
        isLevelComplete: !robot.running && robot.path.finished,
        isRobot: true,
    }));
}
