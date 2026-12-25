// What an image is made of: the run first, then its song, and what both of them change on screen.
import { Color } from 'three/webgpu';
import { scrollBackdrop } from '../backdrop.ts';
import { createStopwatch, timeOf } from '../clock.ts';
import { CALM_LIGHT, lightAt } from '../light.ts';
import type { Light } from '../light.ts';
import { poseFigure } from '../meshes/figure.ts';
import { animateStage } from '../meshes/stage.ts';
import { follow } from '../motion.ts';
import type { Pose, ViewSize } from '../motion.ts';
import { isOver, robotPose } from '../robots.ts';
import type { RobotPath } from '../robots.ts';
import { aimCamera, drawPicture } from '../scene.ts';
import type { Picture } from '../scene.ts';
import type { OpenLevel } from '../state.ts';
import { followSong } from './audio.ts';
import { state } from './context.ts';
import { retryAfterCrash } from './controls.ts';
import { drawHud } from './hud.ts';
import { updateRemotePlayers } from './players.ts';
import { updateRobots } from './robots.ts';
import { playImage, playerPose } from './run.ts';
import { adaptPicture } from './view.ts';

/** Share of the screen by which the course goes up behind the menu, whose buttons are below: three rows on a phone. */
const menuShift = ({ width, height }: ViewSize) => (width < height ? 0.17 : 0.1);
/** The song of the course is heard from the menu, a little further away. */
const MENU_VOLUME = 0.6;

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
        retryAfterCrash();
        if (race.phase === 'running') playImage(open, delta);
        updateRobots(delta);
        updateRemotePlayers(delta);
        const seconds = race.phase === 'lobby' ? advanceDemo(delta) : timeOf(race.clock);
        light = lightOf(open, seconds);
        showRun(picture, open, { seconds, light, delta });
    }
    picture.effects.update(delta);
    drawPicture(picture, light.flash);
}

/** Beats since the start of the song. */
const beatOf = ({ song }: OpenLevel, seconds: number) => (seconds * song.tempo) / 60;

/** Nothing flashes without the song, nor for those who ask for fewer effects. */
function lightOf(open: OpenLevel, seconds: number) {
    const { race, settings } = state;
    if (settings.reducedEffects) return CALM_LIGHT;
    const light = lightAt(open.song, open.theme, beatOf(open, seconds));
    return race.phase === 'running' ? light : { ...light, flash: 0 };
}

interface Moment {
    /** Since the first beat of the song. */
    seconds: number;
    light: Light;
    delta: number;
}

function showRun(picture: Picture, open: OpenLevel, { seconds, light, delta }: Moment) {
    const { view, race, settings, presence } = state;
    const { player, trail, effects, size } = picture;
    const lobby = race.phase === 'lobby';
    const pose = (lobby && demoPose()) || playerPose();
    drawHud(open, pose.x);
    poseFigure(player, pose);
    player.group.visible = race.phase !== 'crashed' && race.phase !== 'stopped';
    if ((lobby || race.phase === 'running') && !settings.reducedEffects) {
        trail.follow(pose, race.thrown);
        effects.run(pose, new Color(presence.color), delta);
    }

    const look = follow(view.look, pose, size, delta);
    view.look = look;
    aimCamera(picture, lobby ? { ...look, y: look.y - size.height * menuShift(size) } : look);
    scrollBackdrop(open.backdrop, look.x, look.y);
    open.backdrop.paint.show(light);
    animateStage(open.stage, { x: look.x, width: size.width, still: isStill() }, beatOf(open, seconds), light);
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const isStill = () => state.settings.reducedEffects || reducedMotion.matches;
/** Behind the menu, the last robot shows the chosen course, on the vehicle of the player, and its song plays. */
const demo: { path: RobotPath | undefined; seconds: number } = { path: undefined, seconds: 0 };

const demoStep = () => demo.seconds / state.race.clock.stepLength;
const demoPose = (): Pose | undefined => (demo.path && !isStill() ? robotPose(demo.path, demoStep()) : undefined);

function advanceDemo(delta: number) {
    const { robots, view } = state;
    const path = robots.runners.at(-1)?.path;
    if (demo.path !== path || (path && isOver(path, demoStep()))) {
        demo.path = path;
        demo.seconds = 0;
        view.look = null;
        view.picture?.trail.clear();
    }
    demo.seconds += delta;
    followSong(demo.seconds, MENU_VOLUME);
    return demo.seconds;
}
