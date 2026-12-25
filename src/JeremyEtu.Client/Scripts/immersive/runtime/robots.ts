// Robots take the start when no other player is running at that moment.
import { Color } from 'three/webgpu';
import { timeOf } from '../clock.ts';
import { STEPS_PER_BEAT } from '../gameplay.ts';
import { disposeMesh } from '../meshes/dispose.ts';
import { createFigure, poseFigure } from '../meshes/figure.ts';
import { createNameLabel } from '../meshes/label.ts';
import { hasActiveRival } from '../presence.ts';
import { progressPercent } from '../progress.ts';
import { isOver, planRobot, robotPose } from '../robots.ts';
import type { RobotRunner } from '../robots.ts';
import { state } from './context.ts';

/**
 * Two robots start ahead and fall on the way; the last one starts behind and finishes: a player who finishes the course
 * wins the race. `ahead` is in beats, and whole, so that all of them jump with the song.
 */
const LINE_UP = [
    { name: 'Pixo', color: '#f472b6', ahead: 2, reach: 0.9, giveUpAt: 0.38 },
    { name: 'Nox', color: '#a3e635', ahead: 1, reach: 0.75, giveUpAt: 0.7 },
    { name: 'Vega', color: '#c084fc', ahead: -1, reach: 0.6, giveUpAt: 1 },
];
/** Behind the player. */
const RACE_Z = -0.3;

export function clearRobots() {
    for (const { figure } of state.robots.runners) {
        figure.group.removeFromParent();
        disposeMesh(figure.group);
    }
    state.robots.runners = [];
}

export function prepareRobots() {
    clearRobots();
    const { level, view, robots } = state;
    const { open } = level;
    const { picture } = view;
    if (!open || !picture) return;
    robots.runners = LINE_UP.map(({ name, color, ahead, reach, giveUpAt }) => {
        const path = planRobot({ course: open.course, reach, giveUpAt });
        const figure = createFigure(color, { robot: true, opacity: 0.72 });
        figure.group.add(createNameLabel(name, color));
        figure.group.position.z = RACE_Z;
        figure.group.visible = false;
        picture.scene.add(figure.group);
        return { name, color, ahead: ahead * STEPS_PER_BEAT, path, figure, step: 0 };
    });
}

/** Decided once per try: the robots neither appear nor vanish in the middle of a run. */
export function resetRobots() {
    state.robots.time = timeOf(state.race.clock);
    state.robots.entered = !hasActiveRival(state.presence.remotePlayers);
    for (const robot of state.robots.runners) robot.step = stepOf(robot);
}

const robotsRace = () => state.robots.entered && state.race.phase !== 'lobby';

const stepOf = ({ ahead }: RobotRunner) => state.robots.time / state.race.clock.stepLength + ahead;

export function updateRobots(delta: number) {
    const { robots, race, view, settings } = state;
    const racing = robotsRace();
    // The others go on after a crash or a finish; only a pause stops them.
    if (racing && race.phase !== 'paused') robots.time += delta;

    for (const robot of robots.runners) {
        const { path, figure, color } = robot;
        const before = robot.step;
        robot.step = stepOf(robot);
        const out = isOver(path, robot.step);
        figure.group.visible = racing && (!out || path.finished);
        if (!racing) continue;
        const pose = robotPose(path, robot.step);
        poseFigure(figure, pose);
        const falls = out && !isOver(path, before) && !path.finished;
        if (falls && race.phase === 'running' && !settings.reducedEffects) {
            view.picture?.effects.burst(pose, new Color(color), 20, 8);
        }
    }
}

/** The robots as the race board shows them. */
export function robotStandings() {
    const { open } = state.level;
    if (!open || !robotsRace()) return [];
    return state.robots.runners.map(({ name, color, path, step }) => ({
        playerName: name,
        color,
        progress: progressPercent(Math.max(0, robotPose(path, step).x), open.course.length),
        isAlive: !isOver(path, step) || path.finished,
        isLevelComplete: isOver(path, step) && path.finished,
        isRobot: true,
    }));
}
