import * as THREE from 'three/webgpu';
import { requiredNode } from '../../shared/meshes.ts';
import { wrap } from './shared.ts';
import {
    GRAB_CROUCH,
    GRAB_EDGE_X,
    GRAB_EDGE_Y,
    GRAB_FREE_ARM,
    GRAB_LEAN_NOSE,
    GRAB_LEAN_TAIL,
    GRAB_TILT,
    GRAB_TUCK,
    GRIP_ANGLE_LEFT,
    GRIP_ANGLE_RIGHT,
    GRIP_LENGTH,
    GRIP_X,
    GRIP_Y,
    LAYOUT_ARM,
    LAYOUT_BOARD,
    LAYOUT_LEAN,
    LAYOUT_RISE,
    SHOULDER_X,
    SHOULDER_Y,
    STRETCH_DROP,
    STRETCH_FREE_ARM,
    STRETCH_LEAN,
    STRETCH_TILT,
    TUCK_ARM,
    TUCK_CROUCH,
    TUCK_LEAN,
    TUCK_PULL,
    WING_FOLD_TILT,
    WING_RAISE,
    WING_SPAN,
} from './rig.ts';
import { lerp, smooth } from '../../shared/math.ts';

type RigParts = ReturnType<typeof findRigParts>;

export const findRigParts = (group: THREE.Object3D) => ({
    torso: requiredNode(group, 'Torso'),
    legs: requiredNode(group, 'Legs'),
    board: requiredNode(group, 'Board'),
    scarf: requiredNode(group, 'Scarf'),
    // They turn at the shoulder.
    leftArm: requiredNode(group, 'LeftArm'),
    rightArm: requiredNode(group, 'RightArm'),
    wing: requiredNode(group, 'HandWing'),
});

const readRestPose = ({ torso, legs, board, scarf }: RigParts) => ({
    torsoY: torso.position.y,
    torsoRot: torso.rotation.z,
    legsY: legs.position.y,
    legsRot: legs.rotation.z,
    boardY: board.position.y,
    boardRot: board.rotation.z,
    leftRot: -0.12,
    rightRot: 0.12,
    scarfRot: scarf.rotation.z,
    elapsed: 0,
});

// Procedural pose, grab / wing / trick overlays and the animate hook of one rider.
// Base (procedural) pose written by animate(); overlays are blended on top
// so lerped state never accumulates the grab/wing offsets.
export function createRigPose(parts: RigParts) {
    const { torso, legs, board, scarf, leftArm, rightArm, wing } = parts;
    const folded = wing.scale.clone();
    const base = readRestPose(parts);
    const restLegsY = base.legsY;
    const restBoardY = base.boardY;
    const pose = { grab: 0, grabSide: -1, wing: 0, tuck: 0, layout: 0, stretch: 0 };

    const applyPose = () => {
        const w = smooth(pose.wing);
        const wa = smooth(pose.wing / 0.6); // arms rise first
        const g = smooth(pose.grab) * (1 - w);
        const side = pose.grabSide; // +1 right hand / nose, -1 left hand / tail
        // Trick overlays (0 on remote riders and on the ground): tuck, layout (not
        // while grabbing) and stretch (only while grabbing).
        const tk = smooth(pose.tuck) * (1 - w);
        const lo = smooth(pose.layout) * (1 - w) * (1 - g);
        const st = smooth(pose.stretch) * g;
        const pull = GRAB_TUCK * g * (1 - st) + TUCK_PULL * tk - STRETCH_DROP * st;

        let torsoRot = lerp(lerp(base.torsoRot, side > 0 ? GRAB_LEAN_NOSE : GRAB_LEAN_TAIL, g), 0.04, w);
        torsoRot = lerp(torsoRot + TUCK_LEAN * tk + LAYOUT_LEAN * lo, -side * STRETCH_LEAN, st);
        const torsoY =
            base.torsoY - GRAB_CROUCH * g * (1 - st) + 0.03 * w - TUCK_CROUCH * tk + LAYOUT_RISE * lo + 0.03 * st;
        torso.rotation.z = torsoRot;
        torso.position.y = torsoY;
        legs.rotation.z = lerp(lerp(base.legsRot, side * 0.16 * (1 + st), g), -0.22, w) * (1 - 0.6 * lo);
        legs.position.y = base.legsY + pull;
        const boardRot =
            lerp(base.boardRot + side * GRAB_TILT * g * (1 + STRETCH_TILT * st), -0.14, w) + LAYOUT_BOARD * lo;
        const boardY = base.boardY + pull;
        board.rotation.z = boardRot;
        board.position.y = boardY;
        scarf.rotation.z = base.scarfRot - 0.1 * w;

        // Shoulders ride on the torso (it pivots at the rider origin).
        const cos = Math.cos(torsoRot),
            sin = Math.sin(torsoRot);
        const lx = -SHOULDER_X * cos - SHOULDER_Y * sin,
            ly = -SHOULDER_X * sin + SHOULDER_Y * cos + torsoY;
        const rx = SHOULDER_X * cos - SHOULDER_Y * sin,
            ry = SHOULDER_X * sin + SHOULDER_Y * cos + torsoY;
        leftArm.position.set(lx, ly, 0);
        rightArm.position.set(rx, ry, 0);

        let leftRot = base.leftRot,
            rightRot = base.rightRot,
            leftScale = 1,
            rightScale = 1;
        // Tuck: hands in toward the knees; layout: arms spread level.
        leftRot = lerp(lerp(leftRot, TUCK_ARM, tk), -LAYOUT_ARM, lo);
        rightRot = lerp(lerp(rightRot, -TUCK_ARM, tk), LAYOUT_ARM, lo);
        const freeArm = lerp(GRAB_FREE_ARM, STRETCH_FREE_ARM, st);
        if (g > 0) {
            // Grabbing glove reaches the board edge on its side (analytic, per frame).
            const ex = side * GRAB_EDGE_X,
                bc = Math.cos(boardRot),
                bs = Math.sin(boardRot);
            const tx = ex * bc - GRAB_EDGE_Y * bs,
                ty = ex * bs + GRAB_EDGE_Y * bc + boardY;
            if (side > 0) {
                const reach = Math.hypot(tx - rx, ty - ry);
                rightRot += wrap(Math.atan2(ty - ry, tx - rx) - GRIP_ANGLE_RIGHT - rightRot) * g;
                rightScale = lerp(1, THREE.MathUtils.clamp(reach / GRIP_LENGTH, 0.8, 1.2), g);
                leftRot = lerp(leftRot, -freeArm, g);
            } else {
                const reach = Math.hypot(tx - lx, ty - ly);
                leftRot += wrap(Math.atan2(ty - ly, tx - lx) - GRIP_ANGLE_LEFT - leftRot) * g;
                leftScale = lerp(1, THREE.MathUtils.clamp(reach / GRIP_LENGTH, 0.8, 1.2), g);
                rightRot = lerp(rightRot, freeArm, g);
            }
        }
        leftRot = lerp(leftRot, -WING_RAISE, wa);
        rightRot = lerp(rightRot, WING_RAISE, wa);
        leftArm.rotation.z = leftRot;
        rightArm.rotation.z = rightRot;
        leftArm.scale.y = leftScale;
        rightArm.scale.y = rightScale;

        wing.visible = pose.wing > 0.001;
        if (!wing.visible) return;
        // Pivot = right glove. Aim the span at the left glove so both hands hold it.
        const lc = Math.cos(leftRot),
            ls = Math.sin(leftRot),
            rc = Math.cos(rightRot),
            rs = Math.sin(rightRot);
        const hlx = lx + (-GRIP_X * lc - GRIP_Y * ls) * leftScale,
            hly = ly + (-GRIP_X * ls + GRIP_Y * lc) * leftScale;
        const hrx = rx + (GRIP_X * rc - GRIP_Y * rs) * rightScale,
            hry = ry + (GRIP_X * rs + GRIP_Y * rc) * rightScale;
        const u = smooth((pose.wing - 0.15) / 0.85);
        const span = Math.hypot(hlx - hrx, hly - hry) / WING_SPAN;
        const openAngle = wrap(Math.atan2(hly - hry, hlx - hrx) - Math.PI);
        const flutter = Math.sin(base.elapsed * 3.1) * 0.03 * u;
        wing.rotation.z = lerp(WING_FOLD_TILT, openAngle, u) + flutter - rightRot;
        wing.scale.set(lerp(folded.x, span, u), lerp(folded.y, 1, u), lerp(folded.z, 1, u));
    };

    const animate = (
        elapsed: number,
        speed: number,
        grounded: boolean,
        charge: number,
        verticalVelocity: number,
        delta: number
    ) => {
        const response = Math.min(1, delta * 10);
        const bounce = grounded ? Math.sin(elapsed * (5 + speed * 0.3)) * 0.022 : 0;
        base.elapsed = elapsed;
        base.torsoY = THREE.MathUtils.lerp(base.torsoY, bounce - charge * 0.13, response);
        base.torsoRot = THREE.MathUtils.lerp(
            base.torsoRot,
            grounded ? -0.12 - charge * 0.23 : THREE.MathUtils.clamp(-verticalVelocity * 0.024, -0.36, 0.36),
            response
        );
        base.legsRot = THREE.MathUtils.lerp(base.legsRot, grounded ? charge * 0.18 : -0.13, response);
        base.leftRot = -0.12 + Math.sin(elapsed * 5.2) * (grounded ? 0.04 : 0.2);
        base.rightRot = 0.12 + Math.cos(elapsed * 4.7) * (grounded ? 0.04 : 0.2);
        base.boardRot = THREE.MathUtils.lerp(base.boardRot, grounded ? 0 : Math.PI / 18, response);
        base.scarfRot = Math.sin(elapsed * 7.4) * 0.11 + (grounded ? -0.06 : -0.19);
        base.legsY = restLegsY;
        base.boardY = restBoardY;
        applyPose();
    };

    // From 0 to 1, eased by the caller. They are drawn by `animate`, which always comes after them.
    const setWing = (amount: number) => {
        pose.wing = amount;
    };
    const setGrab = (amount: number) => {
        // One hand, then the other.
        if (pose.grab === 0 && amount > 0) pose.grabSide = -pose.grabSide;
        pose.grab = amount;
    };
    const setTrick = (tuck: number, layout: number, stretch: number) => {
        pose.tuck = tuck;
        pose.layout = layout;
        pose.stretch = stretch;
    };

    return { animate, setWing, setGrab, setTrick, applyPose };
}
