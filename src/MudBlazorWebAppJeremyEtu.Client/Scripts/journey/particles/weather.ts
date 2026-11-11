import type { BufferGeometry, Mesh } from 'three/webgpu';
import { uniform, attribute, vec2, vec3, fract, mix, step, abs, float, clamp } from 'three/tsl';
import type { ThreeLib, WeatherFrame, WeatherFx } from './types.ts';
import { required } from '../../shared/required.ts';

// ---------------------------------------------------------------------------
// R3 weather visuals (living-world §2): rain / sand streaks and mist / dust banks.
// Two plain Meshes built once per level (merged quads with a per-quad `seed`
// and a `corner` attribute; `drawRange` is the live count), so there is no
// per-frame matrix upload and no instancing: World.createPipelineKeepers keeps
// their pipelines warm like any chunk material, and they add 0 draws in clear
// weather (hidden) and 1 each while active. No texture: soft shapes are ALU.
// Positions wrap in a box around the camera, world-anchored: the CPU writes
// float64-wrapped scroll phases (velocity x time - camera) / box per depth class
// every frame, so shader arguments stay small at any distance. Nothing is
// allocated per frame.
const WEATHER_PARTICLES = Object.freeze({
    streaks: 220,
    banks: 5,
    // Depth classes (seed.z thirds): far / mid / near move x.75 / x1 / x1.3.
    streakClasses: Object.freeze([0.75, 1, 1.3]),
    bankClasses: Object.freeze([0.85, 1]),
});

// Deterministic per-quad seed in [0, 1).
function quadSeed(index: number, salt: number) {
    let value = (Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function quadGeometry(three: ThreeLib, count: number, salt: number) {
    const geometry = new three.BufferGeometry();
    const positions = new Float32Array(count * 12);
    const corners = new Float32Array(count * 8);
    const seeds = new Float32Array(count * 12);
    const indices = new Uint16Array(count * 6);
    const cx = [-0.5, 0.5, 0.5, -0.5],
        cy = [-0.5, -0.5, 0.5, 0.5];
    for (let q = 0; q < count; q++) {
        const a = quadSeed(q, salt),
            b = quadSeed(q, salt + 1),
            c = quadSeed(q, salt + 2);
        for (let v = 0; v < 4; v++) {
            const i = q * 4 + v;
            corners[i * 2] = required(cx[v], 'cx[v]');
            corners[i * 2 + 1] = required(cy[v], 'cy[v]');
            seeds[i * 3] = a;
            seeds[i * 3 + 1] = b;
            seeds[i * 3 + 2] = c;
        }
        indices.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    }
    // `position` stays zero (the positionNode builds every vertex); kept for three's draw setup.
    geometry.setAttribute('position', new three.BufferAttribute(positions, 3));
    geometry.setAttribute('corner', new three.BufferAttribute(corners, 2));
    geometry.setAttribute('seed', new three.BufferAttribute(seeds, 3));
    geometry.setIndex(new three.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    return geometry;
}

/**
 * Wrapped scroll phase in [0, 1) of a world-anchored layer (float64 on the CPU).
 */
export function scrollPhase(velocity: number, time: number, camera: number, factor: number, box: number) {
    const phase = ((velocity * time - camera) * factor) / box;
    const wrapped = phase - Math.floor(phase);
    return wrapped >= 1 ? 0 : wrapped;
}

/**
 * Live quads for an amount 0..1 (rounded, clamped to the capacity).
 */
export function weatherCount(capacity: number, amount: number) {
    if (!(amount > 0)) return 0;
    return Math.min(capacity, Math.round(capacity * Math.min(1, amount)));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * createWeatherParticles(THREE, { streaks, banks }) -> { streaks, banks, meshes, update(frame), setLimits(streaks, banks), dispose }
 * `streaks` / `banks` are the capacities; setLimits (effects tier, RenderQuality.EFFECT_TIERS)
 * lowers the live counts without rebuilding (a limit of 0 or NaN keeps the capacity).
 * Hidden meshes always have visible = false: their draw range is empty (ISS-032).
 * frame (reused by the caller): { camX, camY, viewW, viewH, delta, ground, weather, fx, colors: { rain, dust, haze } }
 * `fx` is Weather.createWeatherFx (null hides everything); colours are THREE.Colors
 * from the environment (fog-aware, darkened at night).
 */
export function createWeatherParticles(three: ThreeLib, options: { streaks?: number; banks?: number } = {}) {
    const streakCapacity = Math.max(1, Math.floor(options.streaks ?? WEATHER_PARTICLES.streaks));
    const bankCapacity = Math.max(1, Math.floor(options.banks ?? WEATHER_PARTICLES.banks));

    // Streaks: thin quads along the fall direction (rain steep, sand near-horizontal).
    const streakGeometry = quadGeometry(three, streakCapacity, 11);
    const streakMaterial = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
    });
    const seed = attribute('seed', 'vec3');
    const corner = attribute('corner', 'vec2');
    const streakBox = uniform(new three.Vector3(40, 24, 15));
    const streakScroll = WEATHER_PARTICLES.streakClasses.map(() => uniform(new three.Vector2()));
    const streakDir = uniform(new three.Vector2(0, -1));
    const streakSize = uniform(new three.Vector2(0.85, 0.04));
    const streakColor = uniform(new three.Color(0xdfe8f2));
    const streakOpacity = uniform(0);
    const streakPhase = mix(
        mix(
            required(streakScroll[0], 'streakScroll[0]'),
            required(streakScroll[1], 'streakScroll[1]'),
            step(0.34, seed.z)
        ),
        required(streakScroll[2], 'streakScroll[2]'),
        step(0.67, seed.z)
    );
    const streakCell = fract(seed.xy.add(streakPhase)).sub(0.5).mul(streakBox.xy);
    const streakLength = corner.y.mul(streakSize.x).mul(seed.z.mul(0.6).add(0.7));
    const streakOffset = streakDir
        .mul(streakLength)
        .add(vec2(streakDir.y.negate(), streakDir.x).mul(corner.x.mul(streakSize.y)));
    // Depth: far streaks behind the playfield, the nearest pass in front of the rider (z -9 .. +6).
    streakMaterial.positionNode = vec3(streakCell.add(streakOffset), seed.z.mul(streakBox.z).sub(9));
    streakMaterial.colorNode = streakColor;
    streakMaterial.opacityNode = float(1)
        .sub(abs(corner.y.mul(2)))
        .mul(streakOpacity)
        .mul(seed.x.mul(0.5).add(0.5))
        .mul(seed.z.mul(0.5).add(0.5));
    const streaks = new three.Mesh(streakGeometry, streakMaterial);
    streaks.name = 'Journey_weather_streaks';
    streaks.frustumCulled = false;
    streaks.visible = false;

    // Banks: large soft ellipses drifting low over the dunes, behind the playfield.
    const bankGeometry = quadGeometry(three, bankCapacity, 31);
    const bankMaterial = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
    });
    const bankBox = uniform(new three.Vector2(66, 3.5));
    const bankScroll = WEATHER_PARTICLES.bankClasses.map(() => uniform(0));
    const bankY = uniform(-4);
    const bankSize = uniform(new three.Vector2(16, 3));
    const bankColor = uniform(new three.Color(0xe8e6ea));
    const bankOpacity = uniform(0);
    const bankPhase = mix(
        required(bankScroll[0], 'bankScroll[0]'),
        required(bankScroll[1], 'bankScroll[1]'),
        step(0.5, seed.z)
    );
    const bankX = fract(seed.x.add(bankPhase)).sub(0.5).mul(bankBox.x);
    const bankScale = bankSize.mul(seed.z.mul(0.6).add(0.7));
    bankMaterial.positionNode = vec3(
        bankX.add(corner.x.mul(bankScale.x)),
        bankY.add(seed.y.mul(bankBox.y)).add(corner.y.mul(bankScale.y)),
        seed.z.mul(11).sub(6)
    );
    const radius = clamp(float(1).sub(corner.dot(corner).mul(4)), 0, 1);
    bankMaterial.colorNode = bankColor;
    bankMaterial.opacityNode = radius.mul(radius).mul(bankOpacity).mul(seed.y.mul(0.4).add(0.6));
    const banks = new three.Mesh(bankGeometry, bankMaterial);
    banks.name = 'Journey_weather_banks';
    banks.frustumCulled = false;
    banks.visible = false;

    let time = 0,
        bankGround = NaN,
        disposed = false;
    let streakLimit = streakCapacity,
        bankLimit = bankCapacity;

    function setLimits(streakCount: number, bankCount: number) {
        streakLimit = streakCount >= 1 ? Math.min(streakCapacity, Math.floor(streakCount)) : streakCapacity;
        bankLimit = bankCount >= 1 ? Math.min(bankCapacity, Math.floor(bankCount)) : bankCapacity;
    }

    function hide(mesh: Mesh, geometry: BufferGeometry) {
        if (!mesh.visible) return;
        mesh.visible = false;
        geometry.setDrawRange(0, 0);
    }

    function updateStreaks(frame: WeatherFrame, fx: WeatherFx) {
        const thin = fx.thin,
            weather = frame.weather;
        const gust = weather?.gust ?? 0;
        const rain = fx.drizzle * thin;
        const sand = fx.sandstorm * thin;
        // Breeze: a few sand wisps on the gusts, desert and canyon only.
        const wisp = fx.breeze * fx.dusty * gust * 0.25;
        const amount = Math.max(rain, sand, wisp);
        const count = weatherCount(streakLimit, amount);
        if (count === 0) {
            hide(streaks, streakGeometry);
            return;
        }
        const sandShare = (sand + wisp) / Math.max(1e-6, rain + sand + wisp);
        const headwind = weather?.headwind ?? 0;
        const vx = lerp(-1.5 - 3 * headwind, -15 - 6 * gust, sandShare);
        const vy = lerp(-13, -1.4, sandShare);
        const speed = Math.hypot(vx, vy) || 1;
        streakDir.value.set(vx / speed, vy / speed);
        streakSize.value.set(lerp(0.85, 1.5, sandShare), lerp(0.04, 0.05, sandShare));
        streakColor.value.copy(frame.colors.rain).lerp(frame.colors.dust, sandShare);
        streakOpacity.value = lerp(0.34, 0.42, sandShare) * (0.55 + 0.45 * Math.min(1, amount));
        const boxX = frame.viewW + 6,
            boxY = frame.viewH + 6;
        streakBox.value.set(boxX, boxY, 15);
        const classes = WEATHER_PARTICLES.streakClasses;
        for (let k = 0; k < classes.length; k++) {
            const factor = required(classes[k], 'classes[k]');
            required(streakScroll[k], 'streakScroll[k]').value.set(
                scrollPhase(vx, time, frame.camX, factor, boxX),
                scrollPhase(vy, time, frame.camY, factor, boxY)
            );
        }
        streaks.position.set(frame.camX, frame.camY, 0);
        streakGeometry.setDrawRange(0, count * 6);
        streaks.visible = true;
    }

    function updateBanks(frame: WeatherFrame, fx: WeatherFx) {
        const thin = fx.thin;
        const mist = fx.mist * thin,
            sand = fx.sandstorm * thin,
            rain = fx.drizzle * thin * 0.5;
        const amount = Math.min(1, mist + sand + rain);
        if (amount < 0.01) {
            hide(banks, bankGeometry);
            return;
        }
        const total = mist + sand + rain;
        const sandShare = sand / total,
            rainShare = rain / total,
            mistShare = mist / total;
        bankSize.value.set(
            16 * mistShare + 20 * sandShare + 18 * rainShare,
            3 * mistShare + 3.6 * sandShare + 3.2 * rainShare
        );
        bankOpacity.value = Math.min(0.3, mist * 0.26 + sand * 0.3 + rain * 0.28);
        bankColor.value.copy(frame.colors.haze);
        const vx = -(0.5 * mistShare + 4 * sandShare + 1.2 * rainShare);
        const boxX = frame.viewW + 34;
        bankBox.value.set(boxX, 3.5);
        const classes = WEATHER_PARTICLES.bankClasses;
        for (let k = 0; k < classes.length; k++) {
            required(bankScroll[k], 'bankScroll[k]').value = scrollPhase(
                vx,
                time,
                frame.camX,
                required(classes[k], 'classes[k]'),
                boxX
            );
        }
        const ground = Number.isFinite(frame.ground) ? frame.ground : frame.camY - 4;
        // Low over the dunes, eased so skyway jumps do not drag the banks along.
        bankGround = Number.isFinite(bankGround)
            ? bankGround + (ground - bankGround) * Math.min(1, frame.delta * 1.5)
            : ground;
        bankY.value = bankGround - frame.camY - 0.6;
        // Object z -10 (vertices -16 .. -5): sorted behind the playfield's transparents.
        banks.position.set(frame.camX, frame.camY, -10);
        bankGeometry.setDrawRange(0, bankLimit * 6);
        banks.visible = true;
    }

    function update(frame: WeatherFrame | null | undefined) {
        if (disposed) return;
        const fx = frame?.fx;
        if (!fx) {
            hide(streaks, streakGeometry);
            hide(banks, bankGeometry);
            return;
        }
        time += Math.max(0, frame.delta || 0);
        updateStreaks(frame, fx);
        updateBanks(frame, fx);
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const mesh of [streaks, banks]) {
            mesh.parent?.remove(mesh);
            mesh.dispatchEvent?.({ type: 'dispose' });
        }
        streakGeometry.dispose();
        bankGeometry.dispose();
        streakMaterial.dispose();
        bankMaterial.dispose();
    }

    return {
        streaks,
        banks,
        meshes: [banks, streaks],
        update,
        setLimits,
        dispose,
        get time() {
            return time;
        },
        get limits() {
            return { streaks: streakLimit, banks: bankLimit };
        },
    };
}
