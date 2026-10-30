// @ts-check
import * as THREE from 'three/webgpu';
import { clampLuminance } from './runtime/Cosmetics.js';

// Rig constants mirrored from tools/build_journey_assets.py (rider()).
const SHOULDER_X = 0.35;
const SHOULDER_Y = 0.76;
const GRIP_X = 0.1225;          // glove centre relative to the RightArm pivot (mirror for LeftArm)
const GRIP_Y = -0.6;
const GRIP_LENGTH = Math.hypot(GRIP_X, GRIP_Y);
const GRIP_ANGLE_RIGHT = Math.atan2(GRIP_Y, GRIP_X);
const GRIP_ANGLE_LEFT = Math.atan2(GRIP_Y, -GRIP_X);
const WING_SPAN = 1.43;          // authored grip-to-grip distance of HandWing
const WING_RAISE = 2.3;          // arm angle (rad) holding the wing overhead
const WING_FOLD_TILT = 0.5;      // furled bundle leans back while unfolding
// Grab: tuck the board up, crouch, the grabbing glove reaches the board edge and
// the board tilts ~20 deg toward it; the free arm balances. Hands alternate.
const GRAB_TILT = 0.35;
const GRAB_TUCK = 0.08;
const GRAB_CROUCH = 0.1;
// Lean per hand: forward for the nose grab, back for the tail grab (the airborne
// board already pitches nose-up), which keeps both reaches near arm length.
const GRAB_LEAN_NOSE = -0.12;
const GRAB_LEAN_TAIL = 0.3;
const GRAB_EDGE_X = 0.72;        // board-local grab point (edge, glove centre above the rail)
const GRAB_EDGE_Y = -0.3;
const GRAB_FREE_ARM = 1.35;
// Horizons 3.0 V4 trick poses (setTrick). The rider stands sideways on the board
// facing the camera, so every pose reads in the chest plane:
//  - tuck « Salto »: a compact ball. Deep crouch, legs and board pulled up, the
//    torso leaning into the front spin, hands in to the knees.
//  - layout « Salto arrière »: open. The torso leans back, the arms spread level,
//    the legs extend and the board noses up a little.
//  - stretch « Saisie tendue »: the grab without its crouch. Legs and board are
//    pushed out and tweaked further, the body counter-leans and the free arm reaches high.
const TUCK_CROUCH = 0.15, TUCK_PULL = 0.17, TUCK_LEAN = -0.2, TUCK_ARM = 0.55;
const LAYOUT_LEAN = 0.22, LAYOUT_ARM = 1.55, LAYOUT_BOARD = -0.12, LAYOUT_RISE = 0.05;
const STRETCH_TILT = 1.1, STRETCH_DROP = 0.07, STRETCH_LEAN = 0.2, STRETCH_FREE_ARM = 2.45;

const BOARD_SHADE = 0.78;        // darker deck separates the rider from the sand
const OUTFIT_MATERIAL = 'woven coat'; // coat + hood, sleeves, trousers (not the wing canopy)
// The scarf is the rider's signature line: a faint self-glow in its own colour
// keeps it legible at night, in mist and against dusk haze (captures: oasis
// night, ruins), while the daylight look barely moves. Follows cosmetics.
const SCARF_GLOW = 0.16;
const cosmeticScratch = new THREE.Color();

/**
 * @typedef {{ r: number, g: number, b: number }} Rgb
 * @typedef {THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>} OwnedMesh
 * @typedef {{ scarf?: unknown, board?: unknown, outfit?: unknown }} CosmeticsInput
 */

/**
 * @param {THREE.Object3D} object
 * @returns {object is OwnedMesh}
 */
function isMesh(object) {
    return /** @type {{ isMesh?: boolean }} */ (object).isMesh === true;
}

// GLTFLoader sanitises node names (spaces -> '_', duplicates get '_1', …) and keeps
// the authored name in userData.name; accept either form.
/**
 * @param {THREE.Object3D} root
 * @param {string} name
 * @returns {THREE.Object3D | null}
 */
function findNamed(root, name) {
    const sanitized = name.replace(/\s/g, '_');
    /** @type {THREE.Object3D | null} */
    let found = null;
    root.traverse(object => {
        if (!found && (object.userData.name === name || object.name === name || object.name === sanitized)) found = object;
    });
    return found;
}

// setCosmetics input -> linear colour in `out` (clamped to the slot band), or null
// for the default look. Accepts {r,g,b} (linear, e.g. from Cosmetics.js), a
// THREE.Color, a CSS/hex string or a hex number.
/**
 * @param {unknown} value
 * @param {string} slot
 * @param {Rgb} out
 * @returns {Rgb | null}
 */
function cosmeticInput(value, slot, out) {
    if (value === null || value === undefined || value === false) return null;
    if (typeof value === 'string' || typeof value === 'number') {
        cosmeticScratch.set(value);
        out.r = cosmeticScratch.r; out.g = cosmeticScratch.g; out.b = cosmeticScratch.b;
    } else if (Number.isFinite(/** @type {Rgb} */ (value).r) && Number.isFinite(/** @type {Rgb} */ (value).g) && Number.isFinite(/** @type {Rgb} */ (value).b)) {
        const rgb = /** @type {Rgb} */ (value);
        out.r = rgb.r; out.g = rgb.g; out.b = rgb.b;
    } else {
        return null;
    }
    return clampLuminance(out, slot);
}

/** @param {number} value */
const clamp01 = value => (value > 0 ? (value < 1 ? value : 1) : 0);
/** @param {number} value */
const smooth = value => value * value * (3 - 2 * value);
/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 */
const mix = (a, b, t) => a + (b - a) * t;
/** @param {number} angle */
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// Clone the authored GLB hierarchy so each traveler keeps independent animation
// pivots; GPU buffers and PBR textures remain shared across all instances.
/**
 * @param {THREE.ColorRepresentation} accentColor
 * @param {THREE.Object3D} template
 * @returns {THREE.Object3D}
 */
export function createRider(accentColor, template) {
    const group = template.clone(true);
    const torso = group.getObjectByName('Torso');
    const legs = group.getObjectByName('Legs');
    const board = group.getObjectByName('Board');
    const scarf = group.getObjectByName('Scarf');
    const leftArm = group.getObjectByName('LeftArm');
    const rightArm = group.getObjectByName('RightArm');
    const wing = group.getObjectByName('HandWing');
    // Shoulder-pivoted arms (rider.glb v5+). Older rigs keep the legacy pose only.
    const rig = !!(torso && legs && board && leftArm && rightArm && rightArm.position.y > 0.5);
    const tint = new THREE.Color(accentColor);
    // Clone only the surfaces whose colors change: the coat reads against pale
    // terrain, while the darker deck separates the rider from the sand below.
    // Other authored meshes (including the board's brass inlays) stay shared.
    /**
     * @param {OwnedMesh} mesh
     * @param {THREE.Color} color
     */
    const tintSurface = (mesh, color) => {
        mesh.material = mesh.material.clone();
        mesh.material.userData.sharedJourneyAsset = false;
        mesh.material.color.multiply(color);
        mesh.userData.ownedMaterial = true;
    };
    /**
     * @param {string} name
     * @param {number} shade
     */
    const shadeSurface = (name, shade) => {
        const mesh = findNamed(group, name);
        if (!mesh || !isMesh(mesh)) return null;
        mesh.material = mesh.material.clone();
        mesh.material.userData.sharedJourneyAsset = false;
        mesh.material.color.multiplyScalar(shade);
        mesh.userData.ownedMaterial = true;
        return mesh;
    };
    // Only the deck is darkened. The generator merges meshes by (parent, material),
    // so 'Sandboard upper deck' is part of the 'Sandboard' mesh. The old
    // 'Fitted travel coat' shade never applied (GLTFLoader names it
    // 'Fitted_travel_coat'); it stays at 1.0 so the default look does not change.
    const deck = shadeSurface('Sandboard', BOARD_SHADE);
    // Preserve the authored scarf atlas and accent, independently per player.
    /** @type {OwnedMesh[]} */
    const scarfMeshes = [];
    scarf?.traverse(mesh => {
        if (!isMesh(mesh)) return;
        tintSurface(mesh, tint);
        mesh.material.emissive?.copy(mesh.material.color).multiplyScalar(SCARF_GLOW);
        scarfMeshes.push(mesh);
    });

    // Hand wing: shares the woven-cloth texture but reads as a pale cream sail
    // (interactive, never amber). One owned material per rider, made once here.
    const foldX = wing?.scale.x ?? 1;
    const foldY = wing?.scale.y ?? 1;
    const foldZ = wing?.scale.z ?? 1;
    if (wing) {
        wing.visible = false;
        const canopy = wing.getObjectByName('HandWingCanopy');
        if (canopy && isMesh(canopy)) {
            canopy.material = canopy.material.clone();
            canopy.material.userData.sharedJourneyAsset = false;
            canopy.material.color.setRGB(0.97, 0.92, 0.82);
            canopy.userData.ownedMaterial = true;
        }
    }

    // Base (procedural) pose written by animate(); overlays are blended on top
    // so lerped state never accumulates the grab/wing offsets.
    const base = {
        torsoY: torso?.position.y ?? 0, torsoRot: torso?.rotation.z ?? 0,
        legsY: legs?.position.y ?? 0, legsRot: legs?.rotation.z ?? 0,
        boardY: board?.position.y ?? 0, boardRot: board?.rotation.z ?? 0,
        leftRot: -0.12, rightRot: 0.12, scarfRot: scarf?.rotation.z ?? 0, elapsed: 0
    };
    const restLegsY = base.legsY;
    const restBoardY = base.boardY;
    const pose = { grab: 0, grabSide: -1, wingOpen: false, wing: 0, tuck: 0, layout: 0, stretch: 0 };

    const applyPose = () => {
        if (!rig) {
            if (torso) { torso.position.y = base.torsoY; torso.rotation.z = base.torsoRot; }
            if (legs) legs.rotation.z = base.legsRot;
            if (board) board.rotation.z = base.boardRot;
            if (leftArm) leftArm.rotation.z = base.leftRot;
            if (rightArm) rightArm.rotation.z = base.rightRot;
            if (scarf) scarf.rotation.z = base.scarfRot;
            return;
        }
        const w = smooth(pose.wing);
        const wa = smooth(clamp01(pose.wing / 0.6));            // arms rise first
        const g = smooth(pose.grab) * (1 - w);
        const side = pose.grabSide;                             // +1 right hand / nose, -1 left hand / tail
        // Trick overlays (0 on remote riders and on the ground): tuck, layout (not
        // while grabbing) and stretch (only while grabbing).
        const tk = smooth(pose.tuck) * (1 - w);
        const lo = smooth(pose.layout) * (1 - w) * (1 - g);
        const st = smooth(pose.stretch) * g;
        const pull = GRAB_TUCK * g * (1 - st) + TUCK_PULL * tk - STRETCH_DROP * st;

        let torsoRot = mix(mix(base.torsoRot, side > 0 ? GRAB_LEAN_NOSE : GRAB_LEAN_TAIL, g), 0.04, w);
        torsoRot = mix(torsoRot + TUCK_LEAN * tk + LAYOUT_LEAN * lo, -side * STRETCH_LEAN, st);
        const torsoY = base.torsoY - GRAB_CROUCH * g * (1 - st) + 0.03 * w - TUCK_CROUCH * tk + LAYOUT_RISE * lo + 0.03 * st;
        torso.rotation.z = torsoRot;
        torso.position.y = torsoY;
        legs.rotation.z = mix(mix(base.legsRot, side * 0.16 * (1 + st), g), -0.22, w) * (1 - 0.6 * lo);
        legs.position.y = base.legsY + pull;
        const boardRot = mix(base.boardRot + side * GRAB_TILT * g * (1 + STRETCH_TILT * st), -0.14, w) + LAYOUT_BOARD * lo;
        const boardY = base.boardY + pull;
        board.rotation.z = boardRot;
        board.position.y = boardY;
        if (scarf) scarf.rotation.z = base.scarfRot - 0.1 * w;

        // Shoulders ride on the torso (it pivots at the rider origin).
        const cos = Math.cos(torsoRot), sin = Math.sin(torsoRot);
        const lx = -SHOULDER_X * cos - SHOULDER_Y * sin, ly = -SHOULDER_X * sin + SHOULDER_Y * cos + torsoY;
        const rx = SHOULDER_X * cos - SHOULDER_Y * sin, ry = SHOULDER_X * sin + SHOULDER_Y * cos + torsoY;
        leftArm.position.set(lx, ly, 0);
        rightArm.position.set(rx, ry, 0);

        let leftRot = base.leftRot, rightRot = base.rightRot, leftScale = 1, rightScale = 1;
        // Tuck: hands in toward the knees; layout: arms spread level.
        leftRot = mix(mix(leftRot, TUCK_ARM, tk), -LAYOUT_ARM, lo);
        rightRot = mix(mix(rightRot, -TUCK_ARM, tk), LAYOUT_ARM, lo);
        const freeArm = mix(GRAB_FREE_ARM, STRETCH_FREE_ARM, st);
        if (g > 0) {
            // Grabbing glove reaches the board edge on its side (analytic, per frame).
            const ex = side * GRAB_EDGE_X, bc = Math.cos(boardRot), bs = Math.sin(boardRot);
            const tx = ex * bc - GRAB_EDGE_Y * bs, ty = ex * bs + GRAB_EDGE_Y * bc + boardY;
            if (side > 0) {
                const reach = Math.hypot(tx - rx, ty - ry);
                rightRot += wrap(Math.atan2(ty - ry, tx - rx) - GRIP_ANGLE_RIGHT - rightRot) * g;
                rightScale = mix(1, THREE.MathUtils.clamp(reach / GRIP_LENGTH, 0.8, 1.2), g);
                leftRot = mix(leftRot, -freeArm, g);
            } else {
                const reach = Math.hypot(tx - lx, ty - ly);
                leftRot += wrap(Math.atan2(ty - ly, tx - lx) - GRIP_ANGLE_LEFT - leftRot) * g;
                leftScale = mix(1, THREE.MathUtils.clamp(reach / GRIP_LENGTH, 0.8, 1.2), g);
                rightRot = mix(rightRot, freeArm, g);
            }
        }
        leftRot = mix(leftRot, -WING_RAISE, wa);
        rightRot = mix(rightRot, WING_RAISE, wa);
        leftArm.rotation.z = leftRot;
        rightArm.rotation.z = rightRot;
        leftArm.scale.y = leftScale;
        rightArm.scale.y = rightScale;

        if (!wing) return;
        wing.visible = pose.wing > 0.001;
        if (!wing.visible) return;
        // Pivot = right glove. Aim the span at the left glove so both hands hold it.
        const lc = Math.cos(leftRot), ls = Math.sin(leftRot), rc = Math.cos(rightRot), rs = Math.sin(rightRot);
        const hlx = lx + (-GRIP_X * lc - GRIP_Y * ls) * leftScale, hly = ly + (-GRIP_X * ls + GRIP_Y * lc) * leftScale;
        const hrx = rx + (GRIP_X * rc - GRIP_Y * rs) * rightScale, hry = ry + (GRIP_X * rs + GRIP_Y * rc) * rightScale;
        const u = smooth(clamp01((pose.wing - 0.15) / 0.85));
        const span = Math.hypot(hlx - hrx, hly - hry) / WING_SPAN;
        const openAngle = wrap(Math.atan2(hly - hry, hlx - hrx) - Math.PI);
        const flutter = Math.sin(base.elapsed * 3.1) * 0.03 * u;
        wing.rotation.z = mix(WING_FOLD_TILT, openAngle, u) + flutter - rightRot;
        wing.scale.set(mix(foldX, span, u), mix(foldY, 1, u), mix(foldZ, 1, u));
    };

    /**
     * @param {number} elapsed
     * @param {number} speed
     * @param {boolean} grounded
     * @param {number} charge
     * @param {number} verticalVelocity
     * @param {number} delta
     */
    group.userData.animate = (elapsed, speed, grounded, charge, verticalVelocity, delta) => {
        const response = Math.min(1, delta * 10);
        const bounce = grounded ? Math.sin(elapsed * (5 + speed * 0.3)) * 0.022 : 0;
        base.elapsed = elapsed;
        base.torsoY = THREE.MathUtils.lerp(base.torsoY, bounce - charge * 0.13, response);
        base.torsoRot = THREE.MathUtils.lerp(base.torsoRot,
            grounded ? -0.12 - charge * 0.23 : THREE.MathUtils.clamp(-verticalVelocity * 0.024, -0.36, 0.36), response);
        base.legsRot = THREE.MathUtils.lerp(base.legsRot, grounded ? charge * 0.18 : -0.13, response);
        base.leftRot = -0.12 + Math.sin(elapsed * 5.2) * (grounded ? 0.04 : 0.2);
        base.rightRot = 0.12 + Math.cos(elapsed * 4.7) * (grounded ? 0.04 : 0.2);
        base.boardRot = THREE.MathUtils.lerp(base.boardRot, grounded ? 0 : Math.PI / 18, response);
        base.scarfRot = Math.sin(elapsed * 7.4) * 0.11 + (grounded ? -0.06 : -0.19);
        base.legsY = restLegsY;
        base.boardY = restBoardY;
        applyPose();
    };

    // R2 contract hooks. Allocation-free; safe on rigs without HandWing/pivots.
    // setWing(open, amount): amount 0 = folded/hidden .. 1 = fully open (caller eases it).
    /**
     * @param {unknown} open
     * @param {number} [amount]
     */
    group.userData.setWing = (open, amount = open ? 1 : 0) => {
        pose.wingOpen = !!open;
        pose.wing = clamp01(Number(amount) || 0);
        if (rig) applyPose();
    };
    // setGrab(amount): 0 .. 1 pose weight; each new grab (rising from 0) switches hand.
    /** @param {number} amount */
    group.userData.setGrab = amount => {
        const next = clamp01(Number(amount) || 0);
        if (pose.grab <= 0 && next > 0) pose.grabSide = -pose.grabSide;
        pose.grab = next;
        if (rig) applyPose();
    };

    // V4 setTrick(tuck, layout, stretch): 0 .. 1 overlay weights (the caller eases
    // them, runtime/RiderPose.js). Allocation-free; a no-op on legacy rigs.
    /**
     * @param {number} tuck
     * @param {number} layout
     * @param {number} stretch
     */
    group.userData.setTrick = (tuck, layout, stretch) => {
        pose.tuck = clamp01(Number(tuck) || 0);
        pose.layout = clamp01(Number(layout) || 0);
        pose.stretch = clamp01(Number(stretch) || 0);
        if (rig) applyPose();
    };

    // R3 cosmetics: setCosmetics({ scarf, board, outfit }), each a colour (see
    // cosmeticInput) or null/undefined = default look (level-accent scarf,
    // shaded authored deck, authored coat). Called for the local rider only
    // (runtime/Cosmetics.js); remote riders keep the default look and never pay
    // for the outfit clone. Scarf and deck reuse the clones made above; the outfit
    // gets one owned material on the first non-default outfit, shared by
    // coat + hood, sleeves and trousers, then reused. Colour writes only.
    /** @type {OwnedMesh[]} */
    const outfitMeshes = [];
    /** @param {THREE.Object3D} object */
    const collectOutfit = object => {
        if (object === wing) return;                     // the canopy keeps its cream clone
        if (isMesh(object) && object.material?.name === OUTFIT_MATERIAL) outfitMeshes.push(object);
        for (const child of object.children) collectOutfit(child);
    };
    collectOutfit(group);
    const scarfDefaults = scarfMeshes.map(mesh => mesh.material.color.clone());
    const deckDefault = deck ? deck.material.color.clone() : null;
    const outfitDefault = outfitMeshes.length ? outfitMeshes[0].material.color.clone() : null;
    /** @type {THREE.MeshStandardMaterial | null} */
    let outfitMaterial = null;
    const picked = { r: 0, g: 0, b: 0 };
    /** @param {CosmeticsInput | null | undefined} cosmetics */
    group.userData.setCosmetics = cosmetics => {
        const scarfColor = cosmeticInput(cosmetics?.scarf, 'scarf', picked);
        for (let i = 0; i < scarfMeshes.length; i++) {
            const color = scarfMeshes[i].material.color;
            if (scarfColor) color.setRGB(scarfColor.r, scarfColor.g, scarfColor.b);
            else color.copy(scarfDefaults[i]);
            scarfMeshes[i].material.emissive?.copy(color).multiplyScalar(SCARF_GLOW);
        }
        const boardColor = cosmeticInput(cosmetics?.board, 'board', picked);
        if (deck) {
            if (boardColor) deck.material.color.setRGB(boardColor.r, boardColor.g, boardColor.b);
            else if (deckDefault) deck.material.color.copy(deckDefault);
        }
        const outfitColor = cosmeticInput(cosmetics?.outfit, 'outfit', picked);
        if (outfitColor && !outfitMaterial && outfitMeshes.length) {
            outfitMaterial = outfitMeshes[0].material.clone();
            outfitMaterial.userData.sharedJourneyAsset = false;
            for (const mesh of outfitMeshes) {
                mesh.material = outfitMaterial;
                mesh.userData.ownedMaterial = true;
            }
        }
        if (outfitMaterial) {
            if (outfitColor) outfitMaterial.color.setRGB(outfitColor.r, outfitColor.g, outfitColor.b);
            else if (outfitDefault) outfitMaterial.color.copy(outfitDefault);
        }
    };
    applyPose();
    return group;
}
