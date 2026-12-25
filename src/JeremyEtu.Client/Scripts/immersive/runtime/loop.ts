// What an image is made of: the run first, then its song, and what both of them change on screen.
import { Color } from 'three/webgpu';
import { lightBackdrop, scrollBackdrop } from '../backdrop.ts';
import { createStopwatch, timeOf } from '../clock.ts';
import { CALM_LIGHT, lightAt } from '../light.ts';
import type { Light } from '../light.ts';
import { poseFigure } from '../meshes/figure.ts';
import { animateStage } from '../meshes/stage.ts';
import { follow } from '../motion.ts';
import type { Pose } from '../motion.ts';
import { isOver, robotPose } from '../robots.ts';
import type { RobotPath } from '../robots.ts';
import { aimCamera, drawPicture } from '../scene.ts';
import type { Picture } from '../scene.ts';
import type { OpenLevel } from '../state.ts';
import { state } from './context.ts';
import { updateRemotePlayers } from './players.ts';
import { updateRobots } from './robots.ts';
import { playImage, playerPose } from './run.ts';
import { syncRace } from './sync.ts';
import { adaptPicture } from './view.ts';

/** Share of the screen by which the course goes up behind the menu: the list of courses covers what is below. */
const MENU_SHIFT = 0.26;

const lengthOf = createStopwatch();

export function animate(timestamp: number) {
    const { view, race, level } = state;
    const elapsed = view.drawnAt ? (timestamp - view.drawnAt) / 1000 : 0;
    view.drawnAt = timestamp;
    adaptPicture(elapsed);
    const delta = lengthOf(elapsed);
    race.clock.shownAt = timestamp;

    const { picture } = view;
    const { open } = level;
    if (!picture) return;
    let light = CALM_LIGHT;
    if (open) {
        if (race.phase === 'running') playImage(open, delta);
        updateRobots(delta);
        updateRemotePlayers(delta);
        syncRace();
        light = lightOf(open);
        showRun(picture, open, light, delta);
    }
    picture.effects.update(delta);
    drawPicture(picture, light.flash);
}

/** Beats since the start of the song. */
const beatOf = ({ song }: OpenLevel, seconds: number) => (seconds * song.tempo) / 60;

/** The menu has no song, and nothing flashes for those who ask for fewer effects. */
function lightOf(open: OpenLevel) {
    const { race, settings } = state;
    if (race.phase === 'lobby' || settings.reducedEffects) return CALM_LIGHT;
    const light = lightAt(open.song, beatOf(open, timeOf(race.clock)));
    return race.phase === 'running' ? light : { ...light, flash: 0 };
}

function showRun(picture: Picture, open: OpenLevel, light: Light, delta: number) {
    const { view, race, settings, presence } = state;
    const { player, trail, effects, size } = picture;
    const lobby = race.phase === 'lobby';
    const seconds = lobby ? advanceDemo(delta) : timeOf(race.clock);
    const pose = (lobby && demoPose()) || playerPose();
    poseFigure(player, pose);
    player.group.visible = race.phase !== 'crashed';
    if ((lobby || race.phase === 'running') && !settings.reducedEffects) {
        trail.follow(pose, race.thrown);
        effects.run(pose, new Color(presence.color), delta);
    }

    const look = follow(view.look, pose, size, delta);
    view.look = look;
    aimCamera(picture, lobby ? { ...look, y: look.y - size.height * MENU_SHIFT } : look);
    scrollBackdrop(open.backdrop, look.x, look.y);
    lightBackdrop(open.backdrop, light);
    animateStage(open.stage, pose.x, beatOf(open, seconds), light);
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Behind the menu, the last robot shows the chosen course, on the vehicle of the player. */
const demo: { path: RobotPath | undefined; seconds: number } = { path: undefined, seconds: 0 };

const demoStep = () => demo.seconds / state.race.clock.stepLength;
const demoPose = (): Pose | undefined => demo.path && robotPose(demo.path, demoStep());

function advanceDemo(delta: number) {
    const { robots, settings, view } = state;
    const path = settings.reducedEffects || reducedMotion.matches ? undefined : robots.runners.at(-1)?.path;
    if (demo.path !== path || (path && isOver(path, demoStep()))) {
        demo.path = path;
        demo.seconds = 0;
        view.look = null;
        view.picture?.trail.clear();
    }
    demo.seconds += delta;
    return demo.seconds;
}
