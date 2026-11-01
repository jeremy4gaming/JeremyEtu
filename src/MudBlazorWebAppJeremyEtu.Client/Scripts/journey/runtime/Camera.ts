// Orthographic side-view framing: spawn snap, level preview pose and the
// velocity-led damped follow (per rendered frame).
//
// Play-frame contract (H2-007, research/presentation.md §3.6): the camera keeps
// the rider inside a band per layout class and the HUD (CSS in Journey.css,
// same breakpoints) only uses the zones outside that band. `layoutClass` and
// the media queries in Journey.css must stay in sync.
//
// Horizons 3.0 Flow V4 (CameraAgent) — dynamic orthographic framing:
//  - view height (world units shown top to bottom) = max(look-ahead need,
//    big-air need) × Flow / storm feel, inside [base, max] per layout
//    (VIEW_HEIGHTS). The speed feeding it is slow-filtered with a backlash
//    (hysteresis) so bumps never make the frame breathe; airborne the frame
//    only ever zooms out (fast), it zooms back in slowly once grounded.
//  - look-ahead: the rider eases left in its band with speed and the view
//    widens until LOOK_AHEAD_SECONDS of route are on screen (as far as the
//    zoom bounds allow; `frame.hazard` telegraphs the rest for the HUD).
//  - big airs: a ballistic prediction (the runtime's own airGravity, Track
//    heights, chasms, decks) keeps the rider and the ground toward the landing
//    in frame; the descent leads the follow so the landing zone never lags.
//  - Libre storm: danger backs the framing off to reveal the wall at the left
//    edge; last chance adds a zoom punch + a subtle shake; the catch holds the
//    camera for the engulf. Landing kicks on big airs; chasm respawns ease.
//    Reduced motion: no shake / punch / kick, respawns and menus cut.
// The zoom is camera.zoom = frustum height (Render.resize) / view height, so
// every consumer that divides the frustum by camera.zoom (culling, weather,
// wildlife, storm wall, photo mode) keeps working; Environment refits the sky
// plane to the zoomed frustum every frame (no edge at any zoom).
//
// Point d'entrée public : l'implémentation se trouve dans les modules de ./camera/.
export type {
    LayoutClass,
    Vec2,
    FrameProfile,
    ViewBounds,
    MenuProfile,
    StormFrame,
    Landing,
    HazardAhead,
    HazardCue,
    AirSim,
    CourseSource,
    PhotoView,
    PhotoState,
    CameraState,
    PhotoLimits,
    Frustum,
    CameraFrame,
} from './camera/Types.ts';
export {
    SPEED_LEAN_MAX,
    AIR_FRAME_CLEARANCE,
    FRAME_PROFILES,
    MIN_PX_PER_UNIT,
    VIEW_HEIGHTS,
    VIEW_OVERSHOOT,
    AIR_OVERSHOOT,
    AIR_MIN_PX_PER_UNIT,
    LOOK_AHEAD_SECONDS,
    AIR_TOP,
    AIR_TOP_HARD,
    DIVE_GRAVITY,
    FLOW_ZOOM,
    STORM_HOLD,
    RESPAWN_SECONDS,
    MENU_PROFILES,
    TITLE_DRIFT,
    PHOTO_PAN,
    PHOTO_ZOOM_MAX,
} from './camera/Tuning.ts';
export { createCamera, screenFractionY } from './camera/Pose.ts';
export { layoutClass, frustumViewHeight, skyViewHeight, viewBounds, playZoom } from './camera/Layout.ts';
export {
    forkLook,
    titleDrift,
    speedFraction,
    airViewHeight,
    airViewCap,
    lookAheadViewHeight,
    shakeOffset,
    kickSeverity,
    airFraming,
} from './camera/Framing.ts';
export { predictLanding } from './camera/Landing.ts';
export { nextHazard } from './camera/Hazards.ts';
export { photoLimits, clampPhotoView, zoomPhotoView, loadedRange, restoreCameraPose } from './camera/Photo.ts';
export { cameraMode } from './camera/Menu.ts';
export { frameLevelPreview, snapCameraToSpawn } from './camera/Spawn.ts';
export { followRider } from './camera/Follow.ts';
