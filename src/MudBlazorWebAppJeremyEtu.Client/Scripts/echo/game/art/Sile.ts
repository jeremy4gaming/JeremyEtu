import { context2d, leaf, makeCanvas, path } from './Canvas.ts';

// The pose-dependent values the body parts read; they are computed once per frame in drawSile.
interface SileMotion {
    time: number;
    stride: number;
    airborne: boolean;
    heavy: boolean;
    charge: number;
    punch: number;
}

export function spriteCanvas() {
    return makeCanvas(224, 288);
}

// Wall run swings the legs fastest, a run a little slower; every other pose stands still.
function strideOf(pose: string, time: number) {
    if (pose === 'wallrun') return Math.sin(time * 27);
    return pose === 'run' ? Math.sin(time * 19) : 0;
}

function punchOf(attack: number, heavy: boolean) {
    return attack >= 0 ? Math.sin(Math.min(1, attack / (heavy ? 0.52 : 0.34)) * Math.PI) : 0;
}

function drawGlideWings(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = '#534f2b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-30, -125);
    ctx.lineTo(-52, -217);
    ctx.moveTo(30, -125);
    ctx.lineTo(57, -217);
    ctx.stroke();
    for (const direction of [-1, 0, 1])
        leaf(ctx, direction * 24, -185, 91, direction * -0.95, '#567b45', '#d8db85', 0.46);
}

// Scarf, connected legs and arms: not Rayman's detached-limb silhouette.
function drawScarf(ctx: CanvasRenderingContext2D) {
    path(
        ctx,
        [
            [-14, -154],
            [-83, -163, -90, -141, -74, -135],
            [-42, -147, -25, -133, -12, -133],
        ],
        '#467f76',
        '#183d40',
        3
    );
}

function drawLegs(ctx: CanvasRenderingContext2D, { stride, airborne }: SileMotion) {
    for (const direction of [-1, 1]) {
        ctx.strokeStyle = '#725537';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        const swing = stride * direction * 18;
        ctx.beginPath();
        ctx.moveTo(direction * 17, -43);
        ctx.lineTo(direction * 20 + swing, -14 - (airborne ? 9 : 0));
        ctx.stroke();
        ctx.fillStyle = '#283e42';
        ctx.beginPath();
        ctx.ellipse(
            direction * 22 + swing + 5,
            -5 - (airborne ? 10 : 0),
            18,
            8,
            stride * direction * 0.3,
            0,
            Math.PI * 2
        );
        ctx.fill();
    }
}

function drawCoat(ctx: CanvasRenderingContext2D) {
    const coat = ctx.createLinearGradient(-42, -160, 40, -37);
    coat.addColorStop(0, '#e0bc72');
    coat.addColorStop(0.4, '#ffdc8c');
    coat.addColorStop(1, '#927449');
    path(
        ctx,
        [
            [-33, -156],
            [-48, -101, -43, -49, -27, -37],
            [0, -23, 35, -38, 42, -49],
            [45, -94, 45, -129, 26, -156],
        ],
        coat,
        '#3a5141',
        3
    );
    ctx.strokeStyle = '#f7e4a9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1, -137);
    ctx.quadraticCurveTo(7, -86, -2, -46);
    ctx.stroke();
}

// A mint halo with a dark rim reads against the golden coat; it pulses once the strike is ready.
function drawChargeHalo(ctx: CanvasRenderingContext2D, handX: number, handY: number, time: number, charge: number) {
    const ready = charge >= 1;
    const radius = 20 + charge * 18 + (ready ? Math.sin(time * 30) * 3 : 0);
    const halo = ctx.createRadialGradient(handX, handY, 2, handX, handY, radius);
    halo.addColorStop(0, '#ffffff');
    halo.addColorStop(0.45, ready ? '#b8ffd8' : '#9fdcc0');
    halo.addColorStop(1, '#9fdcc000');
    ctx.save();
    ctx.globalAlpha = 0.45 + charge * 0.5;
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(handX, handY, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35 + charge * 0.55;
    ctx.strokeStyle = ready ? '#1f7f66' : '#2f6a5a';
    ctx.lineWidth = ready ? 4 : 2.5;
    ctx.beginPath();
    ctx.arc(handX, handY, radius * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

// While charging, the striking hand is drawn back; a heavy punch throws it farther.
function drawArms(ctx: CanvasRenderingContext2D, { time, stride, airborne, heavy, charge, punch }: SileMotion) {
    for (const direction of [-1, 1]) {
        const handX = direction > 0 ? 45 - charge * 26 + punch * (heavy ? 50 : 38) : -45 - stride * 7;
        const handY = airborne ? -116 : -82 + stride * direction * 9 - punch * 26 + (direction > 0 ? charge * 12 : 0);
        ctx.strokeStyle = '#c8a160';
        ctx.lineWidth = 13;
        ctx.beginPath();
        ctx.moveTo(direction * 35, -129);
        ctx.quadraticCurveTo(direction * 49, -112, handX, handY);
        ctx.stroke();
        const hand = ctx.createRadialGradient(handX - 3, handY - 4, 1, handX, handY, 15);
        hand.addColorStop(0, '#fae7b6');
        hand.addColorStop(1, '#a88852');
        ctx.fillStyle = hand;
        ctx.beginPath();
        ctx.ellipse(handX, handY, 13 + punch * 4, 14, -0.2, 0, Math.PI * 2);
        ctx.fill();
        if (direction > 0 && charge > 0.08) drawChargeHalo(ctx, handX, handY, time, charge);
    }
}

function drawFace(ctx: CanvasRenderingContext2D) {
    const face = ctx.createLinearGradient(-42, -230, 34, -156);
    face.addColorStop(0, '#fff3ce');
    face.addColorStop(1, '#c6ba83');
    ctx.fillStyle = face;
    ctx.strokeStyle = '#456451';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -192, 42, 43, 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
}

function drawCap(ctx: CanvasRenderingContext2D) {
    const cap = ctx.createLinearGradient(-45, -252, 42, -204);
    cap.addColorStop(0, '#b7c478');
    cap.addColorStop(0.55, '#729852');
    cap.addColorStop(1, '#304f3e');
    path(
        ctx,
        [
            [-43, -206],
            [-59, -263, -2, -279, 37, -245],
            [56, -243, 74, -254, 86, -270],
            [83, -229, 54, -217, 34, -218],
            [4, -206, -22, -204, -43, -206],
        ],
        cap,
        '#314e3d',
        2
    );
    ctx.strokeStyle = '#d0d795';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-34, -232);
    ctx.bezierCurveTo(1, -256, 21, -229, 57, -243);
    ctx.stroke();
}

function drawEyes(ctx: CanvasRenderingContext2D, time: number) {
    const blink = time % 6 > 5.83;
    for (const direction of [-1, 1]) {
        const x = direction * 14;
        ctx.fillStyle = '#fffbdb';
        ctx.beginPath();
        ctx.ellipse(x, -191, 13, blink ? 3 : 17, direction * 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#233e42';
        ctx.beginPath();
        ctx.ellipse(x + 3, -188, 6, blink ? 2 : 9, 0, 0, Math.PI * 2);
        ctx.fill();
        if (!blink) {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(x + 5, -194, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawMouth(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = '#54694a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-9, -169);
    ctx.quadraticCurveTo(3, -160, 18, -170);
    ctx.stroke();
}

function drawChest(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#315e55';
    ctx.beginPath();
    ctx.ellipse(0, -146, 38, 9, -0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#80663c';
    ctx.fillRect(5, -112, 19, 29);
    ctx.fillStyle = '#ffeaaa';
    ctx.fillRect(9, -107, 11, 18);
    ctx.strokeStyle = '#d5c784';
    ctx.lineWidth = 2;
    ctx.strokeRect(5, -112, 19, 29);
}

export function drawSile(
    image: HTMLCanvasElement,
    pose: string,
    time: number,
    attack = -1,
    landing = 0,
    charge = 0,
    heavy = false
) {
    const ctx = context2d(image);
    ctx.clearRect(0, 0, 224, 288);
    ctx.save();
    const climbing = pose === 'wallrun';
    const running = pose === 'run' || climbing;
    const crouch = pose === 'crouch' || landing > 0;
    const motion: SileMotion = {
        time,
        stride: strideOf(pose, time),
        airborne: ['jump', 'glide', 'pound', 'wall', 'wallrun'].includes(pose),
        heavy,
        charge,
        punch: punchOf(attack, heavy),
    };
    // Wall run: feet planted on the wall in front, torso leaning back and looking up.
    ctx.translate(climbing ? 142 : 112, 259);
    ctx.scale(crouch ? 1.07 : 1, crouch ? 0.86 : 1);
    ctx.rotate(climbing ? -0.5 : running ? -0.09 : pose === 'pound' ? 0.08 : 0);
    if (pose === 'glide') drawGlideWings(ctx);
    drawScarf(ctx);
    drawLegs(ctx, motion);
    drawCoat(ctx);
    drawArms(ctx, motion);
    drawFace(ctx);
    drawCap(ctx);
    drawEyes(ctx, time);
    drawMouth(ctx);
    drawChest(ctx);
    ctx.restore();
}
