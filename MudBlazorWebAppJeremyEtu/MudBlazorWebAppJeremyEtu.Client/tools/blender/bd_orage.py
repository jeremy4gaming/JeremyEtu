"""Backdrop layers of the theme ORAGE (indigo night, faceted glass crystals, aurora, floating islands, cold mist) for Journey Next.

Blender is used as an OFFLINE RENDERER (see bd_common2.py): every layer is a lit 3D scene (numpy high-poly meshes, procedural shader
nodes: glass with refraction + emissive cores, basalt with frost and glowing ice veins, light waterfalls), seen by an orthographic camera,
post-processed with numpy (stars, aurora, mist banks, depth haze, calm zone) and the Blender compositor (anisotropic Kuwahara painterly
filter, bloom) and graded.  Deterministic (fixed seeds), no external image.  Original design: a crystal archipelago under an aurora.

usage: tools/blender/run.sh tools/blender/bd_orage.py -- [--layers sky,far,...] [--q prev|final] [--engine EEVEE|CYCLES] [--scale 0.4]
Output: wwwroot/img/journey-next/orage/ (final) or <scratch>/prev/orage (preview).
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bd_common2 import *  # noqa: E402,F401

THEME = 'orage'
P = 48.0
HEIGHT = 30.0
OPTS = parse_args()
Q = OPTS['q']
SCALE = OPTS['scale'] or (1.0 if Q == 'final' else 0.34)
HZ = float(os.environ.get('BD_HZ', '1.0'))

MOON_DIR = Vector((0.52, 0.45, -0.55)).normalized()      # light travel direction (from upper-left-front)
MOON_COL = (0.72, 0.82, 1.0)
RIM_DIR = Vector((-0.55, -0.62, -0.30)).normalized()
RIM_COL = (0.30, 0.85, 1.0)
VIO_DIR = Vector((0.15, -0.5, 0.85)).normalized()        # violet bounce from below
MOON_POS = (13.0, 8.4)                                  # moon disc (x, world y) in the sky layer


# ======================================================================================================================
# lighting + materials
# ======================================================================================================================
def rig_o(key=2.6, rim=2.2, fill=0.45, world_k=0.6):
    setup_world([(0.0, '#2a2f6a'), (0.42, '#3b3f86'), (0.52, '#4a5aa0'), (0.72, '#1b2a62'), (1.0, '#0d1440')], strength=world_k)
    sun_light(MOON_DIR, key, MOON_COL, 3.0, 'moon')
    sun_light(RIM_DIR, rim, RIM_COL, 6.0, 'rim')
    sun_light(VIO_DIR, fill, (0.55, 0.38, 1.0), 20.0, 'fill')


PAL_GLASS = [(0.0, '#4fe8ff'), (0.3, '#63b4ff'), (0.55, '#8f84ff'), (0.8, '#c783ff'), (1.0, '#ff86d6')]


def mat_glass(name, glow=1.0, edge=1.0, transm=1.0, hue_shift=0.0):
    """Faceted glass: refraction (Principled transmission), tinted by the 'tint' attribute, emissive core visible at facing angles,
    brighter towards the crystal's base ('g' attribute)."""
    m = new_mat(name)
    try:
        m.use_raytrace_refraction = True
    except Exception:
        pass
    nb = NB(m)
    tint = nb.attr('tint')
    g = nb.attr('g')
    rnd = nb.attr('rand')
    col = nb.ramp(nb.clamp01(nb.add(tint, hue_shift)), PAL_GLASS)
    lw = nb.n('ShaderNodeLayerWeight', Blend=0.35)
    facing = lw.outputs['Facing']
    fres = lw.outputs['Fresnel']
    core = nb.mul(nb.pw(facing, 1.6), nb.add(0.35, nb.mul(nb.sub(1.0, g), 0.9)))
    em_col = nb.mixc(col, nb.rgb('#e8fbff'), nb.mul(nb.smooth(facing, 0.7, 1.0), 0.45))
    bs = nb.principled(Roughness=nb.mixf(0.04, 0.2, rnd), IOR=1.46, Transmission_Weight=transm, Specular_IOR_Level=0.8,
                       Coat_Weight=0.6, Coat_Roughness=0.03)
    nb.links.new(nb.mixc(nb.rgb('#ffffff'), col, 0.55), bs.inputs['Base Color'])
    nb.links.new(em_col, bs.inputs['Emission Color'])
    nb.links.new(nb.mul(nb.add(core, nb.mul(fres, edge * 0.8)), 0.55 * glow), bs.inputs['Emission Strength'])
    nb.finish(bs)
    return m


def mat_core(name, strength=1.1):
    """Emissive inner crystal: bright at the base ('g' = 0 at base), colour by 'tint'."""
    m = new_mat(name)
    nb = NB(m)
    tint = nb.attr('tint')
    g = nb.attr('g')
    col = nb.ramp(nb.clamp01(tint), [(0.0, '#7ff4ff'), (0.35, '#8fc8ff'), (0.6, '#b7a0ff'), (0.85, '#e39bff'), (1.0, '#ffb0e6')])
    col = nb.mixc(col, nb.rgb('#ffffff'), nb.mul(nb.sub(1.0, g), 0.25))
    em = nb.n('ShaderNodeEmission')
    nb.links.new(col, em.inputs['Color'])
    nb.links.new(nb.mul(nb.add(nb.mul(nb.sub(1.0, g), 1.5), 0.25), strength), em.inputs['Strength'])
    nb.finish(em)
    return m


def mat_basalt(name, frost=0.7, veins=1.0, moss=0.0, tone=0):
    """Indigo basalt: strata, frost on the up-facing parts, glowing ice veins (voronoi edges), AO."""
    m = new_mat(name)
    nb = NB(m)
    pos = nb.coord('Object')
    gx, gy, gz = nb.sep(nb.geo('Position'))
    nz = nb.sep(nb.geo('Normal'))[2]
    rnd = nb.attr('rand')
    n1 = nb.noise(pos, 0.9, 6, 0.6, distort=0.4)
    n2 = nb.noise(pos, 8.0, 5, 0.6)
    n3 = nb.noise(pos, 40.0, 3, 0.5)
    strata = nb.noise(nb.mapping(pos, scale=(0.35, 0.35, 1.0)), 5.0, 4, 0.55, distort=0.25)
    base = nb.ramp(nb.add(nb.mul(n1, 0.6), nb.mul(rnd, 0.4)), [(0.0, '#262866'), (0.35, '#3a3f96'), (0.65, '#5560b4'), (1.0, '#7886d2')])
    col = nb.mixc(base, nb.rgb('#141a48'), nb.mul(nb.smooth(strata, 0.5, 0.85), 0.5))
    col = nb.mixc(col, nb.rgb('#5f78c8'), nb.mul(nb.smooth(n2, 0.6, 0.85), 0.22))
    fr = nb.mul(nb.smooth(nz, 0.35, 0.85), nb.add(nb.mul(nb.smooth(n2, 0.3, 0.7), 0.7), 0.3))
    fr = nb.mul(fr, frost)
    col = nb.mixc(col, nb.mixc(nb.rgb('#8fb8e8'), nb.rgb('#e8f6ff'), nb.smooth(n3, 0.4, 0.8)), fr)
    if moss:
        mm = nb.mul(nb.smooth(nz, 0.55, 0.9), nb.smooth(n1, 0.35, 0.65))
        col = nb.mixc(col, nb.mixc(nb.rgb('#2f8f94'), nb.rgb('#79e0c4'), nb.smooth(n3, 0.4, 0.8)), nb.mul(mm, moss))
    ao = nb.n('ShaderNodeAmbientOcclusion', Distance=1.1, p_samples=8)
    col = nb.mixc(col, nb.mixc(col, nb.rgb('#0a0e34'), 0.6), nb.sub(1.0, ao.outputs['AO']))
    cell = nb.voronoi(nb.mapping(pos, scale=(1, 1, 1)), 0.38, 'DISTANCE_TO_EDGE', 1.0, 'Distance')
    vein_mask = nb.mul(nb.smooth(cell, 0.03, 0.0), nb.smooth(nb.noise(pos, 1.3, 3, 0.5), 0.5, 0.66))
    nrm = nb.bump(nb.add(nb.mul(n2, 0.55), nb.mul(n3, 0.3)), 0.7, 0.05)
    bs = nb.principled(Roughness=nb.mixf(0.78, 0.45, fr), Specular_IOR_Level=0.35)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(nrm, bs.inputs['Normal'])
    nb.links.new(nb.rgb('#58e6ff'), bs.inputs['Emission Color'])
    nb.links.new(nb.mul(vein_mask, 1.3 * veins), bs.inputs['Emission Strength'])
    nb.finish(bs)
    return m


def mat_lightfall(name, c0='#79f0ff', c1='#ffffff', strength=2.2, speed=1.0):
    """Falling light: vertical streaks, bright head fading to transparent at the bottom, soft side edges."""
    m = new_mat(name)
    nb = NB(m)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    u, v, w = nb.sep(uv)
    edge = nb.mul(nb.smooth(u, 0.0, 0.2), nb.smooth(u, 1.0, 0.8))
    st = nb.noise(nb.comb(nb.mul(u, 12.0), nb.mul(v, 0.9), nb.attr('rand')), 1.0, 3, 0.6)
    st2 = nb.noise(nb.comb(nb.mul(u, 34.0), nb.mul(v, 2.2), nb.attr('rand')), 1.0, 2, 0.5)
    fade = nb.mul(nb.smooth(v, 0.0, 0.06), nb.pw(nb.sub(1.0, v), 1.3))
    inten = nb.mul(nb.mul(edge, fade), nb.add(nb.mul(nb.smooth(st, 0.28, 0.7), 0.8), nb.mul(st2, 0.45)))
    col = nb.mixc(nb.rgb(c0), nb.rgb(c1), nb.smooth(st2, 0.45, 0.9))
    col = nb.mixc(col, nb.rgb('#b9a0ff'), nb.smooth(v, 0.5, 1.0))
    em = nb.n('ShaderNodeEmission', Strength=strength)
    nb.links.new(col, em.inputs['Color'])
    tr = nb.n('ShaderNodeBsdfTransparent')
    mx = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.clamp01(nb.mul(inten, 1.15)), mx.inputs[0])
    nb.links.new(tr.outputs[0], mx.inputs[1])
    nb.links.new(em.outputs[0], mx.inputs[2])
    nb.finish(mx)
    return m


def mat_frostleaf(name):
    m = new_mat(name)
    nb = NB(m)
    tint = nb.attr('tint')
    rnd = nb.attr('rand')
    col = nb.ramp(tint, [(0.0, '#1e5f78'), (0.4, '#3fb6b4'), (0.75, '#9be8e0'), (1.0, '#e8f6ff')])
    col = nb.mixc(col, nb.rgb('#17255a'), nb.mul(nb.smooth(rnd, 0.65, 1.0), 0.5))
    bs = nb.principled(Roughness=0.5, Subsurface_Weight=0.3)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(col, bs.inputs['Emission Color'])
    nb.links.new(nb.mul(nb.smooth(tint, 0.6, 1.0), 0.8), bs.inputs['Emission Strength'])
    nb.finish(bs)
    return m


def make_mats():
    return dict(glass=mat_glass('glass'), glass2=mat_glass('glassB', hue_shift=0.25), core=mat_core('core'), basalt=mat_basalt('basalt', moss=0.0, veins=0.3, frost=0.85),
                island=mat_basalt('island', frost=0.9, moss=0.8, veins=0.45), fall=mat_lightfall('fall'), leaf=mat_frostleaf('frostleaf'),
                dark=mat_dark('darko', '#10143a'))


def mat_dark(name, color='#10143a'):
    m = new_mat(name)
    nb = NB(m)
    bs = nb.principled(Base_Color=color, Roughness=0.9)
    nb.finish(bs)
    return m


# ======================================================================================================================
# crystal geometry
# ======================================================================================================================
def rot_to(d, roll=0.0):
    """Rotation matrix mapping +Z to unit vector d, with extra roll around d."""
    d = np.asarray(d, dtype=np.float64)
    d = d / np.linalg.norm(d)
    z = np.array([0, 0, 1.0])
    v = np.cross(z, d)
    c = float(np.dot(z, d))
    if np.linalg.norm(v) < 1e-9:
        R = np.eye(3) if c > 0 else np.diag([1, -1, -1.0])
    else:
        vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        R = np.eye(3) + vx + vx @ vx * (1 / (1 + c))
    cr, sr = math.cos(roll), math.sin(roll)
    Rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1.0]])
    return R @ Rz


def crystal_geo(n, r, ln, tip=0.22, taper=0.1, base_cut=0.0, apex_off=(0.0, 0.0), squash=1.0, jitter=0.0, rng=None):
    """Hexagonal(ish) prism with a pointed tip: returns verts (m,3) local (z along the axis), faces list, g (0 base .. 1 tip)."""
    ang = np.arange(n) / n * TAU
    rings = [(0.78, 0.0), (1.0, 0.06 * ln), (1.0 - taper, ln * (1 - tip))]
    verts = [(0.0, 0.0, 0.0 - base_cut)]
    gs = [0.0]
    for (rr, zz) in rings:
        for a in ang:
            j = 1.0 + (jitter * (rng.f() - 0.5) if rng else 0.0)
            verts.append((r * rr * j * math.cos(a), r * rr * j * math.sin(a) * squash, zz))
            gs.append(zz / ln)
    apex = len(verts)
    verts.append((apex_off[0] * r, apex_off[1] * r, ln))
    gs.append(1.0)
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append([0, 1 + j, 1 + i])
    for k in range(len(rings) - 1):
        a0, a1 = 1 + k * n, 1 + (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            faces.append([a0 + i, a0 + j, a1 + j, a1 + i])
    last = 1 + (len(rings) - 1) * n
    for i in range(n):
        j = (i + 1) % n
        faces.append([last + i, last + j, apex])
    return np.array(verts, dtype=np.float64), faces, np.array(gs)


def add_crystal(mb, pos, d, r, ln, rng, n=6, tint=0.0, tip=0.22, taper=0.1, roll=None, squash=None, core=None, core_scale=0.55, jitter=0.04):
    roll = rng.r(0, TAU) if roll is None else roll
    v, f, g = crystal_geo(n, r, ln, tip=tip, taper=taper, apex_off=(rng.r(-0.35, 0.35), rng.r(-0.35, 0.35)), squash=squash or rng.r(0.8, 1.0), jitter=jitter, rng=rng)
    R = rot_to(d, roll)
    pv = (v @ R.T) + np.asarray(pos, dtype=np.float64)
    tri = [fc for fc in f if len(fc) == 3]
    quad = [fc for fc in f if len(fc) == 4]
    mb.add(pv, [np.array(tri), np.array(quad)], tint=tint, g=g.astype(np.float32), rand=rng.f())
    if core is not None:
        vc = v.copy()
        vc[:, :2] *= core_scale
        vc[:, 2] = np.where(vc[:, 2] > 0, vc[:, 2] * 0.92, vc[:, 2]) + ln * 0.04
        pc = (vc @ R.T) + np.asarray(pos, dtype=np.float64)
        core.add(pc, [np.array(tri), np.array(quad)], tint=tint, g=g.astype(np.float32), rand=rng.f())


def spire_cluster(glass, core, x, base_z, y, rng, H, R, sats=7, tint0=0.5, spread=0.55, lean=0.12, sat_h=(0.22, 0.6)):
    """A tall central crystal with leaning satellites of varied height, tint and facet count."""
    add_crystal(glass, (x, y, base_z), (rng.r(-lean, lean), 0, 1), R, H, rng, tint=tint0, tip=0.28, taper=0.16, core=core)
    for i in range(sats):
        side = 1 if i % 2 == 0 else -1
        a = side * rng.r(0.14, 0.52)
        d = (math.sin(a), rng.r(-0.1, 0.1), math.cos(a))
        r_ = R * rng.r(0.3, 0.65)
        h_ = H * rng.r(*sat_h)
        px = x + side * R * rng.r(0.5, 1.3) * spread * 1.4
        add_crystal(glass, (px, y + rng.r(-0.4, 0.4), base_z - h_ * 0.05), d, r_, h_, rng, n=rng.pick([5, 6, 6, 7]),
                    tint=np.clip(tint0 + rng.r(-0.4, 0.4), 0, 1), tip=rng.r(0.2, 0.34), taper=rng.r(0.05, 0.18), core=core)


def finish_glass(glass_mb, core_mb, mats, cs, bevel_w=0.04, glass_mat='glass'):
    og = glass_mb.obj(mat=mats[glass_mat], collection=cs, smooth=False)
    bevel(og, bevel_w, 1, 35)
    oc = core_mb.obj(mat=mats['core'], collection=cs, smooth=False) if core_mb is not None else None
    return og, oc


# ======================================================================================================================
# rock: islands and columns
# ======================================================================================================================
def island_geo(R, depth, seed, nu=192, nv=84, flat=0.5, spikes=1.0):
    """Floating island: flat-ish top, bowl-shaped underside ending in hanging spikes.  numpy surface (angle, profile)."""
    rng = Rng(seed)
    u = (np.arange(nu) / nu)[:, None]
    t = (np.arange(nv) / (nv - 1))[None, :]
    ang = u * TAU
    ph = [rng.r(0, TAU) for _ in range(6)]
    wob = 1.0 + 0.16 * np.sin(ang * 2 + ph[0]) + 0.1 * np.sin(ang * 3 + ph[1]) + 0.05 * np.sin(ang * 5 + ph[2])
    top_t = 0.32
    rho = np.where(t < top_t, (t / top_t), 1.0 - ((t - top_t) / (1 - top_t)) ** 0.85)
    rho = rho * wob * R
    dome = 0.22 * (1.0 - np.clip(rho / (R * wob), 0, 1) ** 2) * flat * R * 0.3
    s = np.clip((t - top_t) / (1 - top_t), 0, 1)
    spike = (np.abs(np.sin(ang * 7 + ph[3]) * 0.55 + np.sin(ang * 11 + ph[4]) * 0.45)) ** 1.6
    z = np.where(t < top_t, dome, -depth * (s ** 1.12) * (1.0 + 0.55 * spikes * spike * s))
    z = z - 0.05 * R * np.where(t < top_t, 0, 1) * np.sin(s * 9 + ang * 3)
    X = rho * np.cos(ang)
    Y = rho * np.sin(ang) * 0.82
    v = np.stack([X * np.ones_like(t), Y * np.ones_like(t), z * np.ones_like(u)], axis=-1)
    # rock displacement (3D fbm), stronger on the underside
    q = v.reshape(-1, 3)
    d1 = fbm(q[:, 0] * 0.55 + seed, q[:, 1] * 0.55, q[:, 2] * 0.55, seed=seed, octaves=5) - 0.5
    d2 = fbm(q[:, 0] * 2.4, q[:, 1] * 2.4, q[:, 2] * 2.4 + seed, seed=seed + 3, octaves=3) - 0.5
    wgt = np.where(q[:, 2] < 0.02, 1.0, 0.25)
    nrm = np.stack([q[:, 0], q[:, 1], q[:, 2] * 0.5], axis=1)
    nrm = nrm / (np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-6)
    q = q + nrm * ((d1 * 1.5 + d2 * 0.5) * R * 0.22 * wgt)[:, None]
    verts = q
    faces = grid_faces(nu, nv, wrap_u=True)
    top_mask = (np.tile(t[0], nu) < top_t).astype(np.float32)
    return verts, faces, top_mask


def hexcolumn(mb, x, y, z0, z1, r, rng, chamfer=0.1, tilt=0.0):
    """Basalt hexagonal column (flat top with chamfer)."""
    n = 6
    ang = np.arange(n) / n * TAU + rng.r(0, 0.3)
    ring = lambda rr, zz: [(x + rr * math.cos(a) + tilt * (zz - z0), y + rr * math.sin(a), zz) for a in ang]
    verts = [(x, y, z0)] + ring(r, z0) + ring(r, z1 - chamfer * r) + ring(r * (1 - chamfer * 1.2), z1) + [(x, y, z1)]
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append([0, 1 + j, 1 + i])
    for k in range(2):
        a0, a1 = 1 + k * n, 1 + (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            faces.append([a0 + i, a0 + j, a1 + j, a1 + i])
    top = 1 + 3 * n
    for i in range(n):
        j = (i + 1) % n
        faces.append([1 + 2 * n + i, 1 + 2 * n + j, top])
    tri = np.array([f for f in faces if len(f) == 3])
    quad = np.array([f for f in faces if len(f) == 4])
    mb.add(np.array(verts), [tri, quad], rand=rng.f())


def waterfall_light(cs, mats, x, z_top, z_bot, w, y, seed):
    rng = Rng(seed)
    mb = MB('fall%d' % seed)
    ns = 8
    pts = []
    for i in range(ns + 1):
        t = i / ns
        zz = z_top + (z_bot - z_top) * t
        ww = w * (0.75 + 0.5 * t)
        sw = math.sin(t * 4 + seed) * 0.12
        pts.append((x - ww / 2 + sw, y, zz))
        pts.append((x + ww / 2 + sw, y, zz))
    faces = [[i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2] for i in range(ns)]
    mb.add(np.array(pts), np.array(faces), rand=rng.f() * 20)
    ob = mb.obj(mat=mats['fall'], collection=cs, recalc=False, smooth=False)
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap')
    uvs = []
    for f in me.polygons:
        for li in f.loop_indices:
            vi = me.loops[li].vertex_index
            uvs.append((vi % 2, (vi // 2) / ns))
    uvl.data.foreach_set('uv', np.array(uvs, dtype=np.float32).ravel())
    return ob


def build_island(cs, mats, x, z, y, R, depth, seed, rng, crystals=5, fall=True, S=1.0, tilt=21.0):
    """Island + crystals on top + hanging crystals under it, tilted towards the camera so that its top (frost, moss, crystals) shows.
    Everything is built around the island origin and placed at (x, y, z)."""
    v, f, top = island_geo(R, depth, seed)
    mb = MB('isle%d' % seed)
    mb.add(v, f, rand=np.repeat(rng.arr(1), len(v)))
    ob = mb.obj(mat=mats['island'], collection=cs, recalc=True)
    subsurf(ob, 1 if Q != 'final' else 2)
    rough(ob, 0.05 * R * 0.2, 0.9, 3)
    glass, core = MB('ig%d' % seed), MB('ic%d' % seed)
    for i in range(crystals):
        a = rng.r(0, TAU)
        rr = R * rng.r(0.05, 0.7)
        cx, cy = rr * math.cos(a), rr * math.sin(a) * 0.8
        h = rng.r(0.8, 2.4) * (R / 5.0) ** 0.6 * (1.7 if i == 0 else 1.0)
        add_crystal(glass, (cx, cy, 0.2 * R * 0.15), (rng.r(-0.35, 0.35), rng.r(-0.1, 0.1), 1), h * rng.r(0.14, 0.22), h, rng, tint=rng.f(), core=core, tip=0.25)
    for i in range(3):
        a = rng.r(0, TAU)
        rr = R * rng.r(0.1, 0.5)
        h = rng.r(0.8, 1.8) * (R / 5.0) ** 0.6
        add_crystal(glass, (rr * math.cos(a), rr * math.sin(a) * 0.8, -depth * 0.35 * rng.r(0.4, 1.0)), (rng.r(-0.3, 0.3), 0, -1), h * 0.18, h, rng, tint=rng.r(0.4, 1.0), core=core)
    og, oc = finish_glass(glass, core, mats, cs, 0.03)
    objs = [ob, og, oc]
    for o in objs:
        o.location = (x, y, z)
        o.rotation_euler = (math.radians(tilt), 0, 0)
    if fall:
        a = rng.pick([-1, 1])
        fx = x + a * R * 0.84 * rng.r(0.8, 1.0)
        objs.append(waterfall_light(cs, mats, fx, z + 0.1 + R * 0.05, z - depth * rng.r(1.0, 1.3) - 2.0, rng.r(0.7, 1.2) * R / 5.0, y - R * 0.8, seed))
    return objs


# ======================================================================================================================
# SKY
# ======================================================================================================================
def build_sky(L, sc):
    setup_world([(0.0, '#2a2f6a'), (0.5, '#3b3f86'), (1.0, '#0d1440')], strength=1.0)
    cs = coll('objs')
    m = new_mat('SkyPlane')
    nb = NB(m)
    x, y, z = nb.sep(nb.geo('Position'))
    u = nb.mapfloat(z, 0.5, 11.5, 0.0, 1.0)
    base = nb.ramp(u, [(0.0, '#6a64b2'), (0.1, '#4d5cae'), (0.28, '#34408a'), (0.5, '#232d6e'), (0.75, '#161f58'), (1.0, '#0b1140')])
    xs, zs = MOON_POS
    dx = nb.sub(nb.math('FLOORED_MODULO', nb.add(nb.sub(x, xs), P / 2), P), P / 2)
    dz = nb.sub(z, zs)
    d2 = nb.add(nb.mul(dx, dx), nb.mul(dz, dz))
    halo_wide = nb.math('EXPONENT', nb.mul(d2, -1.0 / (2 * 8.0 ** 2)))
    halo_mid = nb.math('EXPONENT', nb.mul(d2, -1.0 / (2 * 2.4 ** 2)))
    col = nb.mixc(base, nb.rgb('#5a78d0'), nb.mul(halo_wide, 0.5))
    col = nb.mixc(col, nb.rgb('#a8c4ff'), nb.mul(halo_mid, 0.55))
    em = nb.n('ShaderNodeEmission', Strength=1.0)
    nb.links.new(col, em.inputs['Color'])
    disc = nb.smooth(nb.math('SQRT', d2), 1.25, 1.0)
    # moon with soft maria
    pos = nb.coord('Object')
    mar = nb.noise(nb.vmath('SCALE', nb.geo('Position'), scale=0.9), 1.0, 5, 0.6)
    mooncol = nb.mixc(nb.rgb('#f4f8ff'), nb.rgb('#a9bde8'), nb.mul(nb.smooth(mar, 0.45, 0.7), 0.7))
    em2 = nb.n('ShaderNodeEmission', Strength=2.6)
    nb.links.new(mooncol, em2.inputs['Color'])
    mixs = nb.n('ShaderNodeMixShader')
    nb.links.new(disc, mixs.inputs[0])
    nb.links.new(em.outputs[0], mixs.inputs[1])
    nb.links.new(em2.outputs[0], mixs.inputs[2])
    nb.finish(mixs)
    plane = MB('skyplane')
    x0, x1, z0, z1 = -L.margin - 8, P + L.margin + 8, L.yb - 4, L.yb + L.H + 4
    plane.add([(x0, 300, z0), (x1, 300, z0), (x1, 300, z1), (x0, 300, z1)], np.array([[0, 1, 2, 3]]))
    plane.obj(mat=m, collection=cs, recalc=False)
    return ['objs']


AURORAS = [
    dict(z=5.6, amp=1.5, k=2, phase=0.4, height=3.8, width_k=0.6, gain=0.95, cols=('#4dffb8', '#3fb8ff', '#a070ff')),
    dict(z=7.4, amp=1.3, k=3, phase=2.1, height=3.0, width_k=0.8, gain=0.7, cols=('#7affd6', '#58a6ff', '#ff7ad8')),
    dict(z=4.4, amp=0.9, k=1, phase=4.0, height=2.6, width_k=0.45, gain=0.5, cols=('#58ffc0', '#4cc8ff', '#7e8bff')),
]
COLD_CLOUD = dict(lit='#7f94dc', mid='#3d4a96', shade='#1a2160', rim='#cfe0ff', under='#4a3fa0')
COLD_CLOUDS = [
    dict(x=8.0, z=5.4, w=17, h=0.8, n=7, seed=21), dict(x=31.0, z=4.6, w=15, h=0.7, n=6, seed=22), dict(x=44.0, z=6.4, w=11, h=0.6, n=5, seed=23),
    dict(x=20.0, z=7.0, w=12, h=0.5, n=5, seed=24),
]


def post_sky(L, grp):
    base = grp['objs']
    h, w = base.shape[:2]
    z = row_z(L, h)
    # lower horizon glow band (cold teal -> violet)
    glow = np.exp(-((z - 1.0) / 3.2) ** 2).astype(np.float32)
    gcol = np.array(hexc('#6a64c4')[:3], dtype=np.float32)
    rgb = base[..., :3] + glow * gcol * 0.4
    arr = np.concatenate([rgb, np.ones_like(base[..., 3:4])], axis=-1)
    # milky way: dust lanes + faint glow along a gently waving band
    x = col_x(L, w)[0, :, 0]
    X, Z = np.meshgrid(x, z[:, 0, 0])
    zc = 7.6 + 1.6 * np.sin(TAU * X / P + 1.0)
    band = np.exp(-((Z - zc) / 2.6) ** 2)
    cx, cy = cyl_xy(L, X, 0.55)
    dust = fbm(cx, cy, Z * 0.35, seed=4, octaves=5)
    mw = band * (0.25 + 0.9 * sstep(0.35, 0.8, dust))
    mwc = np.array(hexc('#8a8fe8')[:3], dtype=np.float32)
    mwc2 = np.array(hexc('#c9a6ff')[:3], dtype=np.float32)
    arr[..., :3] += (mw[..., None] * (mwc * 0.11 + mwc2 * 0.05)).astype(np.float32)
    arr[..., :3] *= (1.0 - 0.35 * (band * sstep(0.55, 0.8, dust))[..., None]).astype(np.float32)
    stars = starfield(L, seed=7, milky=(7.6, 1.6, 2.6, 0.0), gain=1.0)
    arr[..., :3] += stars * (1.0 - 0.8 * sstep(0.0, 0.6, arr[..., :3].max(-1, keepdims=True)))
    au = aurora_rgba(L, AURORAS, seed=3, gain=1.0)
    arr[..., :3] += au[..., :3] * 1.0
    for (zb_, zt_, col_lo, col_hi, sd_, dn) in ((1.0, 4.2, '#4a4aa8', '#98a8ec', 31, 0.55), (2.6, 6.2, '#3c4496', '#7f94dc', 32, 0.3)):
        st = mist_bank(L, zb_, zt_, col_lo, col_hi, density=dn, seed=sd_, scale=0.45, wisps=1.6, top_rim='#c8d8ff', rim_k=0.25)
        arr = over(st, arr)
    return arr


# ======================================================================================================================
# FAR : serrated ranges, tiny glowing crystals, distant islets, mist sea
# ======================================================================================================================
def ridge_height(x, y, seed, amp, ncell=4):
    u = x / P * ncell
    n1 = fbm(u, y * 0.03, np.zeros_like(x), seed=seed, octaves=4, px=ncell)
    n2 = fbm(u * 4.0, y * 0.12, np.zeros_like(x), seed=seed + 11, octaves=3, px=ncell * 4)
    ridge = 1.0 - np.abs(n1 * 2 - 1)
    ridge = ridge ** 2.2
    back = np.clip(y / 60.0, 0, 1)
    return amp * (0.25 + 0.95 * ridge) * (0.5 + 0.9 * n2) * (0.45 + 0.55 * back)


def build_far(L, sc):
    rig_o(key=2.2, rim=1.8)
    cs = coll('objs')
    mats = make_mats()
    rng = Rng(31)
    fn = lambda X, Y: ridge_height(X, Y, 5, 6.0) - 1.0
    ml = mat_basalt('farrock', frost=0.3, veins=0.0, moss=0.0)
    ob, (X, Y, Z) = heightfield('farridge', fn, -L.margin - 2, P + L.margin + 2, 14.0, 80.0, 420, 70, ml, cs)
    # tiny crystals on the ridges + 5 distant islets
    glass, core = MB('fglass'), MB('fcore')
    placed = 0
    while placed < 40:
        x = rng.r(0, P)
        y = rng.r(18, 70)
        zz = float(fn(np.array([x]), np.array([y]))[0])
        if zz < 1.5:
            continue
        h = rng.r(0.35, 1.3)
        dxl, tnt = rng.r(-0.3, 0.3), rng.f()
        for k in (-1, 0, 1):
            add_crystal(glass, (x + k * P, y, zz - 0.05), (dxl, 0, 1), h * 0.2, h, Rng(placed * 7 + 1), tint=tnt, core=core)
        placed += 1
    og, oc = finish_glass(glass, core, mats, cs, 0.01)
    for i, (x, zc, R) in enumerate(((7.0, 9.0, 1.3), (19.5, 7.8, 1.0), (30.0, 10.4, 1.6), (40.5, 8.4, 1.1), (46.0, 11.0, 0.8))):
        for k in (-1, 0, 1):
            objs = build_island(cs, mats, x + k * P, zc, 40.0, R, R * 1.5, 70 + i, Rng(70 + i), crystals=3, fall=False, tilt=10.0)
    return ['objs']


def post_far(L, g):
    arr = g['objs']
    z = row_z(L, arr.shape[0])
    arr = rim_light(arr, L, strength=0.6, width_m=0.1, col='#9ec4ff')
    arr = haze(arr, L, '#40449a', '#7480cc', 0.5 * HZ, 0.0, 14.0, mist=(0.0, 4.0, 0.12 * HZ), desat=0.05)
    mist = mist_bank(L, 0.6, 4.2, '#4a4c9c', '#9aa6ea', density=0.8, seed=3, scale=0.5, top_rim='#d6e4ff', rim_k=0.4)
    arr = over(mist, arr)
    return arr


# ======================================================================================================================
# MIDFAR : glass spires
# ======================================================================================================================
def build_midfar(L, sc):
    rig_o(key=2.6, rim=2.0)
    cs = coll('objs')
    mats = make_mats()
    glass, core = MB('mfg'), MB('mfc')
    bases = MB('mfrock')
    spec = [(4.5, 17.0, 0.62, 0.35, 5), (15.0, 9.5, 0.5, 0.7, 4), (24.0, 21.0, 0.72, 0.15, 6), (34.5, 12.0, 0.55, 0.8, 5), (43.5, 15.0, 0.6, 0.5, 5)]
    for i, (x, H, R, tint0, sats) in enumerate(spec):
        for k in (-1, 0, 1):
            r2 = Rng(100 + i)
            spire_cluster(glass, core, x + k * P, 0.5, 2.0 + 0.4 * (i % 2), r2, H, R, sats=sats, tint0=tint0, spread=0.9)
            for j in range(4):
                hexcolumn(bases, x + k * P + r2.r(-2.4, 2.4), 2.6 + r2.r(-0.8, 0.8), -6.0, r2.r(0.4, 2.2), r2.r(0.45, 0.9), r2)
    og, oc = finish_glass(glass, core, mats, cs, 0.025)
    ob = bases.obj(mat=mats['basalt'], collection=cs, smooth=False)
    bevel(ob, 0.05, 2, 40)
    return ['objs']


def post_midfar(L, g):
    arr = g['objs']
    arr = haze(arr, L, '#4a52a8', '#7e90d8', 0.40 * HZ, 0.0, 22.0, mist=(0.0, 4.0, 0.15 * HZ), desat=0.05)
    arr = calm2(arr, L, -2.0, 7.0, k=0.5, sigma_m=0.3, detail_sigma_m=0.02, fog_col='#3c4a98', fog_k=0.3, dim=0.82, knee=0.7)
    mist = mist_bank(L, 0.0, 3.8, '#44449c', '#9ea8ec', density=0.8, seed=8, scale=0.6, top_rim='#dce8ff', rim_k=0.5)
    return over(mist, arr)


# ======================================================================================================================
# MID : floating islands, light falls
# ======================================================================================================================
def build_mid(L, sc):
    rig_o(key=2.8, rim=2.4, fill=0.6)
    cs = coll('objs')
    mats = make_mats()
    rng = Rng(51)
    spec = [(5.0, 11.0, 4.6, 5.0), (19.0, 14.2, 3.6, 4.0), (33.0, 10.2, 5.0, 5.6), (44.5, 15.0, 2.6, 3.0), (12.5, 16.8, 2.0, 2.4), (26.5, 17.6, 1.7, 2.0)]
    for i, (x, z, R, d) in enumerate(spec):
        for k in (-1, 0, 1):
            xk = x + k * P
            if xk + R + 3 < -L.margin or xk - R - 3 > P + L.margin:
                continue
            build_island(cs, mats, xk, z, 0.0, R, d, 10 + i, Rng(10 + i), crystals=5 if R > 3 else 3, fall=R > 3)
    # floating debris
    drng = Rng(5)
    mbd = MB('debris')
    for i in range(30):
        x = drng.r(0, P)
        z = drng.r(5.0, 19.0)
        r = drng.r(0.12, 0.45)
        yy_, tl_, sd_ = drng.r(-1.5, 2.0), drng.r(-0.3, 0.3), int(drng.r(0, 1e6))
        for k in (-1, 0, 1):
            hexcolumn(mbd, x + k * P, yy_, z, z + r * 1.6, r, Rng(sd_), chamfer=0.25, tilt=tl_)
    ob = mbd.obj(mat=mats['basalt'], collection=cs, smooth=False)
    bevel(ob, 0.02, 1, 40)
    return ['objs']


def post_mid(L, g):
    arr = g['objs']
    arr = rim_light(arr, L, strength=0.8, width_m=0.09, col='#7fe0ff')
    arr = haze(arr, L, '#4a4aa0', '#7a84cc', 0.14 * HZ, 0.0, 22.0, mist=(0.0, 3.0, 0.1 * HZ))
    arr = calm2(arr, L, -2.0, 7.0, k=0.3, sigma_m=0.22, detail_sigma_m=0.012, fog_col='#3c4a98', fog_k=0.12, dim=0.92, knee=0.9)
    mist = mist_bank(L, -0.8, 3.0, '#3c3c92', '#8b98e0', density=0.75, seed=12, scale=0.7, top_rim='#cfdcff', rim_k=0.45)
    return over(mist, arr)


# ======================================================================================================================
# NEAR : basalt columns, natural arch, crystal clusters
# ======================================================================================================================
def build_near(L, sc):
    rig_o(key=1.9, rim=3.0, fill=0.7, world_k=0.5)
    cs = coll('objs')
    mats = make_mats()
    cols = MB('cols')
    glass, core = MB('ng'), MB('nc')
    leaf = MB('nleaf')

    def cluster(x0, n, hmax, rr, seed, crystal=None):
        r2 = Rng(seed)
        for i in range(n):
            f = 1.0 - abs(i - (n - 1) / 2) / max(1.0, n / 2.0)
            ox = (i - (n - 1) / 2) * rr * 1.72 + r2.r(-0.3, 0.3)
            h = hmax * (0.28 + 0.72 * f) * r2.r(0.75, 1.0)
            yy_, rs_, ch_, tl_, sd_ = r2.r(-0.8, 0.9) + (0.8 if i % 2 else -0.2), r2.r(0.85, 1.1), r2.r(0.1, 0.35), r2.r(-0.05, 0.05), int(r2.r(0, 1e6))
            for k in (-1, 0, 1):
                hexcolumn(cols, x0 + ox + k * P, yy_, -8.0, h, rr * rs_, Rng(sd_), chamfer=ch_, tilt=tl_)
        return

    cluster(6.0, 5, 12.0, 1.15, 3)
    cluster(25.5, 3, 4.2, 0.95, 5)
    cluster(41.0, 4, 9.0, 1.05, 4)
    # crystal clusters on the rocks and big fallen shards at their feet
    for k in (-1, 0, 1):
        spire_cluster(glass, core, 6.0 + k * P, 11.4, -0.6, Rng(77), 4.2, 0.5, sats=6, tint0=0.3, spread=0.8)
        spire_cluster(glass, core, 41.0 + k * P, 8.4, -0.6, Rng(78), 3.2, 0.45, sats=5, tint0=0.78, spread=0.8)
        spire_cluster(glass, core, 25.5 + k * P, 3.6, -0.6, Rng(79), 1.8, 0.32, sats=4, tint0=0.5, spread=0.8)
        for (xx, hh, tt, sd) in ((14.0, 2.6, 0.15, 81), (33.0, 2.2, 0.55, 83), (48.0, 2.8, 0.4, 85)):
            spire_cluster(glass, core, xx + k * P, -2.0, -0.6, Rng(sd), hh, 0.3, sats=4, tint0=tt, spread=0.8)
    # frost grass tufts hugging the rock feet
    r3 = Rng(9)
    n = 90
    xs = r3.arr(n) * P
    v, fcs, at = blades(r3, xs, np.full(n, -1.0), -0.5 + (r3.arr(n) - 0.5), 0.8, 2.2, 0.12, 0.26, lean=0.4, seg=6)
    nv = len(v)
    v3 = np.concatenate([v + np.array([k * P, 0, 0]) for k in (-1, 0, 1)])
    f3 = np.concatenate([fcs + i * nv for i in range(3)])
    at3 = {kk: np.concatenate([vv] * 3) for kk, vv in at.items()}
    leaf.add(v3, f3, **at3)
    lo = leaf.obj(mat=mats['leaf'], collection=cs)
    og, oc = finish_glass(glass, core, mats, cs, 0.03)
    ob = cols.obj(mat=mats['basalt'], collection=cs, smooth=False)
    bevel(ob, 0.06, 2, 40)
    return ['objs']


def post_near(L, g):
    arr = g['objs']
    arr = rim_light(arr, L, strength=0.9, width_m=0.09, col='#7fe0ff')
    arr = haze(arr, L, '#3a3c8c', '#6a78c0', 0.06 * HZ, 0.0, 22.0, mist=(0.0, 5.0, 0.22 * HZ))
    arr = calm2(arr, L, -2.0, 7.5, k=0.45, sigma_m=0.25, detail_sigma_m=0.012, fog_col='#3c4a98', fog_k=0.2, dim=0.86, knee=0.75)
    mist = mist_bank(L, -1.2, 2.6, '#32328a', '#7c8ad8', density=0.8, seed=14, scale=0.9, top_rim='#c8d8ff', rim_k=0.35)
    return over(mist, arr)


# ======================================================================================================================
# LIGHT : moon shafts, fireflies, stardust
# ======================================================================================================================
def build_light(L, sc):
    cs = coll('objs')
    rng = Rng(81)
    bm = new_mat('beam')
    nb = NB(bm)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    u, v, w = nb.sep(uv)
    across = nb.pw(nb.math('SUBTRACT', 1.0, nb.math('ABSOLUTE', nb.sub(nb.mul(u, 2.0), 1.0)), clamp=True), 1.8)
    along = nb.mul(nb.smooth(v, 0.0, 0.12), nb.pw(nb.math('SUBTRACT', 1.0, v, clamp=True), 0.8))
    stripe = nb.noise(nb.comb(nb.mul(u, 6.0), nb.mul(v, 1.5), nb.attr('rand')), 1.0, 3, 0.5)
    inten = nb.mul(nb.mul(across, along), nb.add(0.45, nb.mul(nb.smooth(stripe, 0.35, 0.75), 0.9)))
    em = nb.n('ShaderNodeEmission', Strength=1.0)
    nb.links.new(nb.mixc(nb.rgb('#9ab8ff'), nb.rgb('#dce8ff'), nb.smooth(v, 0.0, 0.5)), em.inputs['Color'])
    tr = nb.n('ShaderNodeBsdfTransparent')
    mxs = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.mul(nb.clamp01(inten), nb.attr('tint')), mxs.inputs[0])
    nb.links.new(tr.outputs[0], mxs.inputs[1])
    nb.links.new(em.outputs[0], mxs.inputs[2])
    nb.finish(mxs)
    mb = MB('beams')
    sx, sz = MOON_POS
    n = 11
    for k in range(n):
        ang = math.radians(-18 - k * (140.0 / n) + rng.r(-4, 4))
        ln = rng.r(24, 38)
        w0, w1 = rng.r(0.2, 0.6), rng.r(2.4, 5.5)
        dx, dz = math.cos(ang), math.sin(ang)
        nx, nz = -dz, dx
        p = [(sx - nx * w0 / 2, 40, sz - nz * w0 / 2), (sx + nx * w0 / 2, 40, sz + nz * w0 / 2),
             (sx + dx * ln + nx * w1 / 2, 40, sz + dz * ln + nz * w1 / 2), (sx + dx * ln - nx * w1 / 2, 40, sz + dz * ln - nz * w1 / 2)]
        mb.add(p, np.array([[0, 1, 2, 3]]), tint=rng.r(0.04, 0.16), rand=rng.f() * 10)
    ob = mb.obj(mat=bm, collection=cs, recalc=False, smooth=False)
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap')
    uvs = np.tile(np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=np.float32), (len(me.polygons), 1))
    uvl.data.foreach_set('uv', uvs.ravel())
    L.periodic(ob, sx - 40, sx + 40)
    # fireflies (warm), stardust (cold)
    cat = lambda a_: np.concatenate([a_, a_, a_])
    ff = soft_sprite_mat('firefly', strength=2.6, falloff=2.2, base=('#ffd27a', '#ffb450'))
    n = 55
    xs = rng.arr(n) * P
    zs = L.yb + 2.0 + rng.arr(n) ** 1.3 * (L.H - 8.0)
    sz_ = 0.18 + 0.5 * rng.arr(n) ** 2.0
    rr_, tt_ = rng.arr(n), rng.arr(n)
    sprite_quads('fireflies', np.stack([np.concatenate([xs - P, xs, xs + P]), np.full(3 * n, 30.0), cat(zs)], axis=1), cat(sz_), rand=cat(rr_), tint=cat(tt_), mat=ff, collection=cs)
    sd = soft_sprite_mat('dust', strength=3.2, falloff=2.0, base=('#8fe8ff', '#d4c4ff'))
    n = 360
    xs = rng.arr(n) * P
    zs = L.yb + 2.0 + rng.arr(n) * (L.H - 5.0)
    sz_ = 0.04 + 0.16 * rng.arr(n) ** 2.4
    rr_, tt_ = rng.arr(n), rng.arr(n)
    sprite_quads('dust', np.stack([np.concatenate([xs - P, xs, xs + P]), np.full(3 * n, 30.0), cat(zs)], axis=1), cat(sz_), rand=cat(rr_), tint=cat(tt_), mat=sd, collection=cs)
    return ['objs']


def post_light(L, g):
    return g['objs']


# ======================================================================================================================
# FG : hanging frost vines and crystal icicles at the top edge
# ======================================================================================================================
def build_fg(L, sc):
    rig_o(key=1.8, rim=2.6, fill=0.5, world_k=0.5)
    cs = coll('objs')
    mats = make_mats()
    rng = Rng(91)
    top = L.yb + L.H + 0.3
    mb = MB('vines')
    CX, CZ, CY, LN, WD, AN, TI, RA = ([] for _ in range(8))
    n = 30
    xs = np.sort(rng.arr(n) * P)
    for x in xs:
        ln = rng.r(1.2, 3.2)
        m_ = int(ln / 0.14)
        t = np.sort(rng.arr(m_))
        sway = np.sin(t * rng.r(2, 5) + rng.r(0, 6)) * 0.18 * ln + rng.r(-0.25, 0.25) * t * ln
        CX.append(x + sway + (rng.arr(m_) - 0.5) * 0.2)
        CZ.append(top - t * ln)
        CY.append(-0.3 + rng.arr(m_) * 0.3)
        sz = 0.34 * (0.8 + 0.9 * rng.arr(m_)) * (1.0 - 0.45 * t)
        LN.append(sz * 1.6)
        WD.append(sz * 0.75)
        AN.append(-math.pi / 2 + (rng.arr(m_) - 0.5) * 2.2)
        TI.append(np.clip(0.15 + t * 0.7 + rng.arr(m_) * 0.25, 0, 1))
        RA.append(rng.arr(m_))
    cat = lambda l: np.concatenate(l)
    leaf_cards(mb, cat(CX), cat(CZ), cat(CY), cat(LN), cat(WD), cat(AN), cat(TI), cat(RA))
    vo = mb.obj(mat=mats['leaf'], collection=cs)
    L.periodic(vo, 0.0, P)
    glass, core = MB('fgg'), MB('fgc')
    for i in range(11):
        x = rng.r(0, P)
        h = rng.r(1.2, 3.2)
        yy_, dxl, tnt = -0.3 + rng.r(-0.2, 0.2), rng.r(-0.18, 0.18), rng.f()
        for k in (-1, 0, 1):
            add_crystal(glass, (x + k * P, yy_, top - 0.1), (dxl, 0, -1), h * 0.1, h, Rng(i + 1), tint=tnt, core=core, n=5)
    og, oc = finish_glass(glass, core, mats, cs, 0.02)
    return ['objs']


def post_fg(L, g):
    arr = g['objs']
    arr = rim_light(arr, L, strength=1.0, width_m=0.07, col='#7fe8ff')
    arr = gauss_blur(arr, 0, (L.ppm_r * 0.04, L.ppm_r * 0.04))
    return arr


# ======================================================================================================================
# registry + runner
# ======================================================================================================================
G_DEF = dict(saturation=1.12, contrast=1.04, shoulder=0.9)
LAYERS = [
    dict(name='sky', build=build_sky, post=post_sky, ppm=40, H=26.0, yb=-8.0, parallax=0.05, py=0.15, z=-40, order=0, opaque=True,
         blend='normal', kuw=2.0, keep=0.5, bloom=0.5, bloom_thr=0.9, bloom_size=0.5, grade=dict(saturation=1.1, contrast=1.06, shoulder=0.92)),
    dict(name='far', build=build_far, post=post_far, ppm=48, H=22.0, yb=-8.0, parallax=0.15, py=0.3, z=-30, order=1, opaque=False, blur_m=0.04,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.3, bloom_thr=0.9, bloom_size=0.4, grade=dict(G_DEF, alpha_glow=1.0)),
    dict(name='midfar', build=build_midfar, post=post_midfar, ppm=52, H=30.0, yb=-6.0, parallax=0.3, py=0.45, z=-18, order=2, opaque=False, blur_m=0.022,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.4, bloom_thr=0.9, bloom_size=0.4, grade=dict(G_DEF, alpha_glow=1.0)),
    dict(name='mid', build=build_mid, post=post_mid, ppm=72, H=26.0, yb=-8.0, parallax=0.5, py=0.6, z=-10, order=3, opaque=False,
         blend='normal', kuw=3.5, keep=0.3, bloom=0.4, bloom_thr=0.9, bloom_size=0.35, grade=dict(G_DEF, alpha_glow=1.0)),
    dict(name='near', build=build_near, post=post_near, ppm=80, H=24.0, yb=-6.0, parallax=0.78, py=0.9, z=-4, order=4, opaque=False,
         blend='normal', kuw=3.5, keep=0.3, bloom=0.4, bloom_thr=1.0, bloom_size=0.35, grade=dict(G_DEF, alpha_glow=1.0, exposure=-0.12)),
    dict(name='light', build=build_light, post=post_light, ppm=40, H=24.0, yb=-8.0, parallax=0.4, py=0.55, z=-8, order=5, opaque=False,
         blend='additive', kuw=0.0, keep=0.0, bloom=0.5, bloom_thr=0.8, grade=dict(saturation=1.0, contrast=1.0, shoulder=0.98, alpha_glow=1.0)),
    dict(name='fg', build=build_fg, post=post_fg, ppm=80, H=7.2, yb=3.2, parallax=1.3, py=0.1, z=8, order=6, opaque=False,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.3, bloom_thr=1.0, grade=dict(G_DEF, alpha_glow=1.0)),
]


def main():
    run_layers(THEME, P, HEIGHT, LAYERS, OPTS, SCALE)


if __name__ == '__main__':
    main()
