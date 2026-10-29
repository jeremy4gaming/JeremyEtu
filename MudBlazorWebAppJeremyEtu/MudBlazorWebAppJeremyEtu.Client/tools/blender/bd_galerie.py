"""Journey Next / Echos - BACKDROP LAYERS for `galerie` (warm dark gallery hall, gold, moonlight), rendered offline in Blender.

    tools/blender/run.sh tools/blender/bd_galerie.py -- [layer ...] [sheet] [--scale 0.4] [--final]
    -> wwwroot/img/journey-next/galerie/backdrop.json + bd_<layer>.webp + _sheet.png + _mock1/2.png

Design (original): a long, dim, warm hall of the Echoes museum. Polished umber-marble columns with gold capitals carry stepped
archivolts; a gilded colonnade recedes into haze; crimson velvet drapes with gold tassels hang between the piers; chandeliers and
hanging lamps are real light sources (warm pools, bloom); tall arched windows pour cool moonlight and dusty beams; gilded frames
hold dark paintings; the lower area is a polished parquet that reflects the colonnade. The scene is viewed with a slight
downward tilt (6 deg, orthographic) so the floor reads as a floor and distant bays rise like in a painted perspective.
Every layer wraps in X (bay spacing divides the period, lights are duplicated with a cut-off, shadow-only copies for the margins).
"""
import os
import sys
import math
import time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector, Matrix
import bd_common as C
import bd_jardins as J
from bd_common import hexc, Rng, NT, principled, mesh_obj, leaf_cloud, sstep, rot_axis
from bd_jardins import tube_obj, lathe_obj, plain_material, emit_material, unit

THEME = 'galerie'
PERIOD = 48.0
HEIGHT = 30.0
REF_CAM_Y = 2.2
OUT = os.path.join(C.IMG_ROOT, THEME)
TILT = 6.0
KEY = Vector((0.62, 0.55, -0.56)).normalized()          # warm key from the upper left front
MOON = Vector((-0.45, -0.55, -0.70)).normalized()       # cool light entering through the windows (travels left/towards the camera)

LAYERS = {
    'sky':    dict(ppm=32, height=30.0, yb=-10.0, par=0.04, py=0.15, z=-40, order=0, blend='normal', opaque=True),
    'far':    dict(ppm=40, height=30.0, yb=-10.0, par=0.12, py=0.25, z=-34, order=1, blend='normal', depth=70.0),
    'midfar': dict(ppm=52, height=28.0, yb=-9.0, par=0.28, py=0.45, z=-26, order=2, blend='normal', depth=36.0),
    'mid':    dict(ppm=64, height=28.0, yb=-9.0, par=0.50, py=0.65, z=-18, order=3, blend='normal', depth=20.0),
    'near':   dict(ppm=72, height=26.0, yb=-8.0, par=0.78, py=0.90, z=-8, order=4, blend='normal', depth=8.0),
    'light':  dict(ppm=32, height=30.0, yb=-10.0, par=0.60, py=0.70, z=-12, order=5, blend='additive', depth=20.0),
    'fg':     dict(ppm=64, height=6.0, yb=4.2, par=1.30, py=0.15, z=8, order=6, blend='normal', depth=0.0),
}


# ----------------------------------------------------------------------------- materials
def gold_material(name='gold', warm='#e2a63a', rough=0.32):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    n1 = nt.noise(nt.mapping(tc.outputs['Object'], scale=(3, 3, 3)).outputs['Vector'], scale=6.0, detail=5, rough=0.6)
    col = nt.ramp([(0.0, '#8c5a14'), (0.5, warm), (1.0, '#ffe08a')], n1.outputs['Fac'])
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.25
    bump.inputs['Distance'].default_value = 0.02
    nt.l(n1.outputs['Fac'], bump.inputs['Height'])
    p = principled(nt, col.outputs['Color'], rough=rough, metal=1.0)
    nt.l(nt.math('ADD', rough - 0.08, nt.math('MULTIPLY', n1.outputs['Fac'], 0.2)), p.inputs['Roughness'])
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def marble_material(name, base_dark='#2c1d17', base_light='#7e5c42', vein='#e8cfa0', seed=0, rough=0.3, vein_amt=1.0):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    pc = tc.outputs['Object']
    mp = nt.mapping(pc, scale=(1.0, 1.0, 0.35), loc=(seed * 3.3, seed, 0))
    n1 = nt.noise(mp.outputs['Vector'], scale=1.4, detail=7, rough=0.55, distortion=0.6)
    base = nt.ramp([(0.0, base_dark), (0.55, '#4b3326'), (1.0, base_light)], n1.outputs['Fac'])
    wave = nt.n('ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL', wave_profile='SAW')
    wave.inputs['Scale'].default_value = 1.1
    wave.inputs['Distortion'].default_value = 14.0
    wave.inputs['Detail'].default_value = 3.0
    wave.inputs['Detail Scale'].default_value = 1.5
    nt.l(nt.mapping(pc, scale=(1, 1, 0.5), loc=(seed, 1.1 * seed, 0)).outputs['Vector'], wave.inputs['Vector'])
    thin = nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', nt.math('ABSOLUTE', nt.math('SUBTRACT', wave.outputs['Fac'], 0.5)), 16.0), clamp=True)
    veins = nt.math('MULTIPLY', thin, vein_amt * 0.32)
    col = nt.mix(base.outputs['Color'], vein, veins)
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.15
    bump.inputs['Distance'].default_value = 0.02
    nt.l(n1.outputs['Fac'], bump.inputs['Height'])
    p = principled(nt, col, rough=rough)
    p.inputs['Coat Weight'].default_value = 0.35
    p.inputs['Coat Roughness'].default_value = 0.12
    p.inputs['Specular IOR Level'].default_value = 0.6
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def wall_material(name, seed=0):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    br = nt.n('ShaderNodeTexBrick')
    br.inputs['Scale'].default_value = 1.0
    br.offset = 0.5
    br.inputs['Brick Width'].default_value = 5.2
    br.inputs['Row Height'].default_value = 2.6
    br.inputs['Mortar Size'].default_value = 0.05
    br.inputs['Mortar Smooth'].default_value = 0.4
    br.inputs['Bias'].default_value = 0.0
    br.inputs['Color1'].default_value = hexc('#4a3024')
    br.inputs['Color2'].default_value = hexc('#5a3b2a')
    br.inputs['Mortar'].default_value = hexc('#1a100b')
    sepw = nt.n('ShaderNodeSeparateXYZ')
    nt.l(tc.outputs['Object'], sepw.inputs['Vector'])
    combw = nt.n('ShaderNodeCombineXYZ')
    nt.l(sepw.outputs['X'], combw.inputs['X'])
    nt.l(sepw.outputs['Z'], combw.inputs['Y'])
    nt.l(nt.mapping(combw.outputs['Vector'], scale=(1, 1, 1), loc=(seed, 0, 0)).outputs['Vector'], br.inputs['Vector'])
    n1 = nt.noise(nt.mapping(tc.outputs['Object'], scale=(0.8, 0.8, 0.8)).outputs['Vector'], scale=2.0, detail=6)
    col = nt.mix(br.outputs['Color'], '#8a6446', nt.math('MULTIPLY', nt.math('SUBTRACT', n1.outputs['Fac'], 0.35, clamp=True), 0.8))
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.5
    bump.inputs['Distance'].default_value = 0.04
    nt.l(br.outputs['Fac'], bump.inputs['Height'])
    p = principled(nt, col, rough=0.62)
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def velvet_material(name, color='#8c1d32', seed=0):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    n1 = nt.noise(nt.mapping(tc.outputs['Object'], scale=(6, 1.5, 0.35), loc=(seed, 0, 0)).outputs['Vector'], scale=3.0, detail=6)
    col = nt.mix(color, '#3a0a16', nt.math('MULTIPLY', n1.outputs['Fac'], 0.55))
    p = principled(nt, col, rough=0.75)
    p.inputs['Sheen Weight'].default_value = 1.0
    p.inputs['Sheen Roughness'].default_value = 0.35
    p.inputs['Sheen Tint'].default_value = hexc('#ff7a8a')
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def parquet_material(name='parquet'):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    br = nt.n('ShaderNodeTexBrick')
    br.offset = 0.5
    br.inputs['Brick Width'].default_value = 1.6
    br.inputs['Row Height'].default_value = 0.34
    br.inputs['Mortar Size'].default_value = 0.012
    br.inputs['Mortar Smooth'].default_value = 0.3
    br.inputs['Color1'].default_value = hexc('#5a3820')
    br.inputs['Color2'].default_value = hexc('#8a5a32')
    br.inputs['Mortar'].default_value = hexc('#120a06')
    # floor coordinates: x and y of the world (the floor lies in the XY plane)
    sep = nt.n('ShaderNodeSeparateXYZ')
    nt.l(tc.outputs['Object'], sep.inputs['Vector'])
    comb = nt.n('ShaderNodeCombineXYZ')
    nt.l(sep.outputs['X'], comb.inputs['X'])
    nt.l(sep.outputs['Y'], comb.inputs['Y'])
    nt.l(comb.outputs['Vector'], br.inputs['Vector'])
    grain = nt.noise(nt.mapping(comb.outputs['Vector'], scale=(0.5, 6.0, 1.0)).outputs['Vector'], scale=4.0, detail=5)
    col = nt.mix(br.outputs['Color'], '#c08a50', nt.math('MULTIPLY', nt.math('SUBTRACT', grain.outputs['Fac'], 0.4, clamp=True), 0.7))
    p = principled(nt, col, rough=0.34)
    p.inputs['Coat Weight'].default_value = 0.5
    p.inputs['Coat Roughness'].default_value = 0.14
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.3
    bump.inputs['Distance'].default_value = 0.01
    nt.l(br.outputs['Fac'], bump.inputs['Height'])
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def glossy_floor_material(name='floor_gloss', reflect=0.55, rough=0.12, fade_start=0.0, fade_end=40.0):
    """Transparent floor that only shows a polished reflection of the hall (alpha = reflectivity): lower layers show through."""
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    sep = nt.n('ShaderNodeSeparateXYZ')
    nt.l(tc.outputs['Object'], sep.inputs['Vector'])
    comb = nt.n('ShaderNodeCombineXYZ')
    nt.l(sep.outputs['X'], comb.inputs['X'])
    nt.l(sep.outputs['Y'], comb.inputs['Y'])
    gl = nt.n('ShaderNodeBsdfGlossy')
    gl.inputs['Roughness'].default_value = rough
    gl.inputs['Color'].default_value = hexc('#ffe2b8')
    tr = nt.n('ShaderNodeBsdfTransparent')
    # fade the reflection with distance from the camera line (stronger near the viewer)
    mx = nt.n('ShaderNodeMixShader')
    sepy = sep
    # reflectivity 0 at the far end of the floor (y >= fade_end) rising to `reflect` towards the viewer: no hard horizon band
    fade = nt.math('SUBTRACT', 1.0, nt.math('DIVIDE', nt.math('SUBTRACT', sep.outputs['Y'], fade_start), max(1.0, fade_end - fade_start), clamp=True), clamp=True)
    nt.l(nt.math('MULTIPLY', fade, reflect), mx.inputs['Fac'])
    nt.l(tr.outputs[0], mx.inputs[1])
    nt.l(gl.outputs[0], mx.inputs[2])
    nt.l(mx.outputs[0], nt.out.inputs['Surface'])
    return nt.mat


def moon_glass_material(name='moonglass', strength=3.0):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    sep = nt.n('ShaderNodeSeparateXYZ')
    nt.l(tc.outputs['Object'], sep.inputs['Vector'])
    n1 = nt.noise(nt.mapping(tc.outputs['Object'], scale=(0.25, 0.25, 0.12)).outputs['Vector'], scale=1.2, detail=5, rough=0.6, distortion=0.3)
    col = nt.ramp([(0.0, '#2a4a8a'), (0.5, '#7fa8e8'), (1.0, '#eaf4ff')], nt.math('ADD', nt.math('MULTIPLY', n1.outputs['Fac'], 0.8), nt.math('MULTIPLY', sep.outputs['Z'], 0.0)))
    em = nt.n('ShaderNodeEmission')
    nt.l(col.outputs['Color'], em.inputs['Color'])
    em.inputs['Strength'].default_value = strength
    nt.l(em.outputs['Emission'], nt.out.inputs['Surface'])
    return nt.mat


def painting_material(name, seed=0):
    """A dark romantic landscape: sky gradient, rolling hills, bright sun glow, painterly noise, all procedural."""
    nt = NT(name)
    uv = nt.n('ShaderNodeUVMap')
    sep = nt.n('ShaderNodeSeparateXYZ')
    nt.l(uv.outputs['UV'], sep.inputs['Vector'])
    n1 = nt.noise(nt.mapping(uv.outputs['UV'], scale=(3, 3, 3), loc=(seed * 1.7, seed, 0)).outputs['Vector'], scale=3.0, detail=6, distortion=0.4)
    ridge = nt.math('ADD', nt.math('MULTIPLY', n1.outputs['Fac'], 0.35), 0.28)
    below = nt.math('SUBTRACT', ridge, sep.outputs['Y'])                      # >0 : ground
    sky = nt.ramp([(0.0, '#e8b46a'), (0.45, '#9a5a3a'), (1.0, '#2a2438')], sep.outputs['Y'])
    ground = nt.ramp([(0.0, '#14100c'), (0.5, '#3a2a1a'), (1.0, '#7a5a2a')], n1.outputs['Fac'])
    mask = nt.math('MULTIPLY', below, 40.0, clamp=True)
    col = nt.mix(sky.outputs['Color'], ground.outputs['Color'], mask)
    p = principled(nt, col, rough=0.5)
    em = nt.n('ShaderNodeEmission')
    nt.l(col, em.inputs['Color'])
    em.inputs['Strength'].default_value = 0.25
    mx = nt.n('ShaderNodeMixShader')
    mx.inputs['Fac'].default_value = 0.35
    nt.l(p.outputs['BSDF'], mx.inputs[1])
    nt.l(em.outputs['Emission'], mx.inputs[2])
    nt.l(mx.outputs['Shader'], nt.out.inputs['Surface'])
    return nt.mat


class Mats:
    def __init__(self, fade=(0.0, 40.0)):
        self.gold = gold_material()
        self.marble = [marble_material('marble%d' % i, seed=i * 5 + 1) for i in range(3)]
        self.marble_pale = marble_material('marble_pale', '#4a3a30', '#b89870', '#fff0d0', seed=7, rough=0.35)
        self.wall = wall_material('wall')
        self.velvet = [velvet_material('velvet0', '#8c1d32', 1), velvet_material('velvet1', '#6e1530', 2)]
        self.parquet = parquet_material()
        self.floor_gloss = glossy_floor_material(fade_start=fade[0], fade_end=fade[1])
        self.moon = moon_glass_material(strength=1.3)
        self.flame = emit_material('flame', '#ff9a3a', 3.5)
        self.candle = plain_material('candle', '#f2e2c0', 0.5, sss=0.4)
        self.crystal = plain_material('crystal', '#dff0ff', 0.08, transmission=0.0)
        self.wood = marble_material('wood', '#1c110b', '#5a3a22', '#7a5030', seed=11, rough=0.4, vein_amt=0.3)
        self.dark = plain_material('dark', '#120c0a', 0.9)
        self.paints = [painting_material('paint%d' % i, i) for i in range(3)]
        self.glass = plain_material('glass', '#ffe9b8', 0.1)
        self.leaf = J.leaf_material('plant_leaf', J.FERN_RAMP, sss=0.25, translucency=0.3, vein=0.12)
        self.pot = plain_material('pot', '#1f5a58', 0.25)


# ----------------------------------------------------------------------------- geometry helpers
def grid_obj(name, G, mat, closed_u=False, smooth=True, flip=False, loc=(0, 0, 0)):
    """G: (nu, nv, 3) vertex grid -> quad mesh (closed in u optionally)."""
    nu, nv, _ = G.shape
    idx = np.arange(nu * nv).reshape(nu, nv)
    nxt = np.roll(idx, -1, axis=0) if closed_u else idx[1:]
    cur = idx if closed_u else idx[:-1]
    faces = np.stack([cur[:, :-1], nxt[:, :-1], nxt[:, 1:], cur[:, 1:]], axis=-1).reshape(-1, 4)
    if flip:
        faces = faces[:, ::-1].copy()
    uu, vv = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv), indexing='ij')
    o = mesh_obj(name, G.reshape(-1, 3), faces, uv=np.stack([uu, vv], axis=-1).reshape(-1, 2), smooth=smooth, mat=mat)
    o.location = loc
    return o


def box_obj(name, center, size, mat, bevel=0.0, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    if rot is not None:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = False
    if bevel > 0:
        m = o.modifiers.new('Bevel', 'BEVEL')
        m.width = bevel
        m.segments = 3
        m.limit_method = 'ANGLE'
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def sweep_obj(name, centres, ax, bx, profile, mat, closed=False, smooth=True):
    """Sweep a closed polygon profile [(a, b)] along sample frames. centres/ax/bx: (n,3). Returns the object."""
    n = len(centres)
    pr = np.asarray(profile, dtype=np.float32)
    G = centres[:, None, :] + ax[:, None, :] * pr[None, :, 0:1] + bx[:, None, :] * pr[None, :, 1:2]
    pts = G.reshape(-1, 3)
    m = len(pr)
    idx = np.arange(n * m).reshape(n, m)
    nx = np.roll(idx, -1, axis=1)
    faces = np.stack([idx[:-1], nx[:-1], nx[1:], idx[1:]], axis=-1).reshape(-1, 4)
    # orient: outward from the profile centroid
    c = G.mean(axis=1)
    fc = pts[faces].mean(axis=1)
    nrm = np.cross(pts[faces[:, 1]] - pts[faces[:, 0]], pts[faces[:, 3]] - pts[faces[:, 0]])
    ref = fc - c[np.minimum(faces[:, 0] // m, n - 1)]
    flip = (nrm * ref).sum(1) < 0
    faces[flip] = faces[flip][:, ::-1]
    o = mesh_obj(name, pts, faces, smooth=smooth, mat=mat)
    return o


def mark_copy(L, obj, vis):
    if not vis:
        obj.visible_camera = False
    return obj


def gold_lathe(name, loc, profile, mat, segs=32, sub=1):
    return lathe_obj(name, profile, segs, mat, center=loc, subsurf=sub)


# ----------------------------------------------------------------------------- columns
def build_column(name, x, y, z0, H, R, mats, style, vis=True, seed=0):
    objs = []
    flip = 1
    # plinth + base mouldings
    objs.append(box_obj(name + '_plinth', (x, y, z0 + R * 0.28), (R * 2.7, R * 2.7, R * 0.56), mats.marble_pale, bevel=R * 0.05))
    base = [(R * 1.28, 0.0), (R * 1.28, R * 0.08), (R * 1.18, R * 0.16), (R * 1.18, R * 0.26), (R * 1.04, R * 0.34), (R * 1.0, R * 0.44), (R * 1.05, R * 0.52), (R * 0.98, R * 0.6), (R * 0.94, R * 0.66)]
    objs.append(gold_lathe(name + '_base', (x, y, z0 + R * 0.56), base, mats.marble_pale, segs=40, sub=1))
    objs[-1].data.materials.clear()
    objs[-1].data.materials.append(mats.marble_pale)
    zs = z0 + R * 0.56 + R * 0.66
    top = z0 + H - R * (2.4 if style == 0 else 2.9)
    nz, nphi = 80, 128
    zz = np.linspace(zs, top, nz)
    t = (zz - zs) / (top - zs)
    phi = 2 * math.pi * np.arange(nphi) / nphi
    nfl = 20
    amp = 0.085 * R * (sstep(0.0, 0.05, t) * (1 - sstep(0.95, 1.0, t)))[:, None]
    fl = amp * np.abs(np.sin(nfl / 2 * phi))[None, :] ** 1.3
    if style == 1:
        fl = fl * 1.0
        spiral = 0.5 * (t[:, None] * 3.0)
        fl = amp * np.abs(np.sin(nfl / 2 * phi[None, :] + spiral * 2)) ** 1.3
    rr = (R * (0.96 - 0.14 * t + 0.04 * np.sin(math.pi * t)))[:, None] - fl
    G = np.stack([x + rr * np.cos(phi)[None, :], y + rr * np.sin(phi)[None, :], np.broadcast_to(zz[:, None], rr.shape)], axis=-1)
    o = grid_obj(name + '_shaft', G.transpose(1, 0, 2), mats.marble[int(abs(seed)) % 3], closed_u=True, flip=False)
    objs.append(o)
    # gold collars
    for zc in ((zs + 0.0 * R, top) if style == 0 else (zs, top)):
        rc = R * (0.96 - 0.14 * ((zc - zs) / (top - zs)) + 0.0) + R * 0.03
        prof = [(rc, -R * 0.1), (rc + R * 0.1, -R * 0.05), (rc + R * 0.12, 0.0), (rc + R * 0.1, R * 0.05), (rc, R * 0.1)]
        objs.append(gold_lathe(name + '_collar', (x, y, zc), prof, mats.gold, segs=36))
    # capital
    rt = R * 0.82
    if style == 0:
        ech = [(rt, 0.0), (R * 0.95, R * 0.06), (R * 1.1, R * 0.2), (R * 1.08, R * 0.34), (R * 0.98, R * 0.4)]
        objs.append(gold_lathe(name + '_ech', (x, y, top), ech, mats.gold, segs=40))
        objs.append(box_obj(name + '_abacus', (x, y, top + R * 0.62), (R * 2.5, R * 1.5, R * 0.26), mats.gold, bevel=R * 0.04))
        for sd in (-1, 1):
            pts = []
            for i in range(26):
                tt = i / 25
                a = -sd * (math.pi * 0.1 + 1.9 * 2 * math.pi * tt)
                r = R * 0.42 * (1 - 0.8 * tt)
                pts.append((x + sd * R * 1.05 + math.cos(a) * r, y - R * 0.75, top + R * 0.44 + math.sin(a) * r))
            objs.append(tube_obj(name + '_volute', pts, R * 0.08, R * 0.045, mats.gold, sides=8))
        objs.append(box_obj(name + '_vbar', (x, y - R * 0.7, top + R * 0.42), (R * 1.7, R * 0.16, R * 0.2), mats.gold, bevel=R * 0.04))
        objs.append(box_obj(name + '_entab', (x, y, top + R * 1.1), (R * 2.7, R * 1.8, R * 0.5), mats.marble_pale, bevel=R * 0.05))
    else:
        bell = [(rt, 0.0), (R * 0.88, R * 0.2), (R * 0.84, R * 0.7), (R * 0.98, R * 1.3), (R * 1.18, R * 1.75), (R * 1.22, R * 1.95)]
        objs.append(gold_lathe(name + '_bell', (x, y, top), bell, mats.gold, segs=40))
        rng = np.random.default_rng(abs(int(seed * 17)) + 5)
        P_, T_, N_, L_, W_, C_, R_, O_ = ([] for _ in range(8))
        for tier, (n, rad, zt, ln) in enumerate(((12, 0.95, 0.1, 1.5), (10, 1.0, 0.7, 1.35))):
            for k in range(n):
                a = 2 * math.pi * (k + 0.5 * tier) / n + rng.normal(0, 0.03)
                P_.append([x + math.cos(a) * R * rad * 0.95, y + math.sin(a) * R * rad * 0.95, top + R * zt])
                T_.append(unit(np.array([math.cos(a) * 0.55, math.sin(a) * 0.55, 1.0])))
                N_.append(unit(np.array([math.cos(a), math.sin(a), 0.25])))
                L_.append(R * ln)
                W_.append(R * ln * 0.55)
                C_.append(0.2)
                R_.append(rng.random())
                O_.append(0.5 + 0.4 * rng.random())
        objs.append(leaf_cloud(name + '_acanthus', *[np.array(a, dtype=np.float32) for a in (P_, T_, N_, L_, W_, C_, R_, O_)], mats.gold, fold=0.3, rows=5, cols=3, tip=0.7))
        objs.append(box_obj(name + '_abacus', (x, y, top + R * 2.05), (R * 2.5, R * 2.5, R * 0.22), mats.gold, bevel=R * 0.04))
        objs.append(box_obj(name + '_entab', (x, y, top + R * 2.55), (R * 2.7, R * 1.8, R * 0.7), mats.marble_pale, bevel=R * 0.05))
    for o in objs:
        mark_copy(None, o, vis)
    return objs


# ----------------------------------------------------------------------------- arches and walls
def arch_sweep(name, xc, y, z_spring, r_in, mats, vis=True, bands=3, band=0.45, n_vous=15, seed=0):
    """Stepped archivolt: marble ring + gold bead on the inner front edge, voussoir joints as grooves."""
    th = []
    step = math.pi / n_vous
    for k in range(n_vous + 1):
        for off in ((0.0,) if k in (0, n_vous) else (-0.006, 0.0, 0.006)):
            th.append(step * k + off)
    th = np.array(th)
    groove = np.array([0.0 if abs(((a / step) + 0.5) % 1.0 - 0.5) > 0.0 and False else 0.0 for a in th])
    # joint groove depth: samples exactly on a joint are pinched
    on_joint = np.array([abs(a / step - round(a / step)) < 1e-6 and 0 < round(a / step) < n_vous for a in th])
    rv = np.stack([np.cos(th), np.zeros_like(th), np.sin(th)], axis=1)
    ctr = np.array([xc, y, z_spring]) + rv * r_in
    ax = rv
    bx = np.broadcast_to(np.array([0, 1.0, 0]), rv.shape)
    prof = [(0.0, 0.7), (0.0, -0.8), (band, -0.8), (band, -0.58), (2 * band, -0.58), (2 * band, -0.36), (3 * band, -0.36), (3 * band, 0.7)]
    objs = []
    # pinching: scale the 'a' extent slightly on joints (a groove) by shifting outward the first edge
    centres = ctr.copy()
    centres[on_joint] += rv[on_joint] * 0.035
    o = sweep_obj(name, centres, ax, bx, prof, mats.marble_pale, smooth=False)
    objs.append(o)
    bead = tube_obj(name + '_bead', [tuple(np.array([xc, y - 0.84, z_spring]) + np.array([math.cos(a), 0, math.sin(a)]) * (r_in + 0.03)) for a in np.linspace(0, math.pi, 49)], 0.07, 0.07, mats.gold, sides=8)
    objs.append(bead)
    ks = box_obj(name + '_key', (xc, y - 0.55, z_spring + r_in + 1.5 * band + 0.1), (0.9, 0.5, 1.7), mats.marble_pale, bevel=0.05)
    objs.append(ks)
    for o in objs:
        mark_copy(None, o, vis)
    return objs


def wall_with_openings(L, name, y, thick, z0, z1, x0, x1, bays, bay_w, spring, mats, arch_rise_r, vis=True):
    """A thick wall slab with round-headed openings (boolean difference with one joined cutter mesh)."""
    wall = box_obj(name, ((x0 + x1) / 2, y, (z0 + z1) / 2), (x1 - x0, thick, z1 - z0), mats.wall, bevel=0.0)
    verts, faces = [], []
    n_arc = 24
    for cx in bays:
        pts = [(cx - bay_w / 2, z0 - 1.0)]
        for i in range(n_arc + 1):
            a = math.pi - math.pi * i / n_arc
            pts.append((cx + math.cos(a) * bay_w / 2, spring + math.sin(a) * arch_rise_r))
        pts.append((cx + bay_w / 2, z0 - 1.0))
        base = len(verts)
        for (px, pz) in pts:
            verts.append((px, y - thick, pz))
        for (px, pz) in pts:
            verts.append((px, y + thick, pz))
        m = len(pts)
        for i in range(m):
            j = (i + 1) % m
            faces.append((base + i, base + j, base + m + j, base + m + i))
        faces.append(tuple(base + i for i in range(m)))
        faces.append(tuple(base + m + i for i in reversed(range(m))))
    cutter = mesh_obj(name + '_cut', np.array(verts, dtype=np.float32), faces, smooth=False)
    cutter.hide_render = True
    m = wall.modifiers.new('Cut', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cutter
    m.solver = 'EXACT'
    if not vis:
        wall.visible_camera = False
    return wall


# ----------------------------------------------------------------------------- drape, chandelier, lamp, frame
def build_drape(name, x, y, z_top, drop, W, mat, seed=0, tie_z=None, folds=7, vis=True, mats=None, side=1, pinch_amt=0.3, flare=0.22, rod=True):
    nu, nv = 88, 90
    u = np.linspace(0, 1, nu)[:, None]
    v = np.linspace(0, 1, nv)[None, :]
    z = z_top - v * drop
    tie = tie_z if tie_z is not None else z_top - drop * 0.62
    pinch = 1.0 - pinch_amt * np.exp(-((z - tie) / (0.12 * drop)) ** 2)
    spread = 1.0 + flare * sstep(tie - 0.05 * drop, tie - 0.4 * drop, z)           # the cloth flares a little below the tie-back
    X = x + (u - 0.5) * W * pinch * spread + side * W * 0.1 * np.exp(-((z - tie) / (0.2 * drop)) ** 2)
    fa = (0.1 + 0.42 * sstep(0.0, 0.5, v)) * (0.6 + 0.4 * pinch)
    Y = y + fa * np.sin(2 * math.pi * folds * u + 0.7 * np.sin(v * 6 + seed)) + 0.07 * np.sin(2 * math.pi * folds * 2.3 * u + v * 11)
    G = np.stack([np.broadcast_to(X, (nu, nv)), np.broadcast_to(Y, (nu, nv)), np.broadcast_to(z, (nu, nv))], axis=-1)
    o = grid_obj(name, G, mat, flip=True)
    objs = [o]
    if mats is not None and rod:
        rod = tube_obj(name + '_rod', [(x - W * 0.62, y - 0.1, z_top + 0.35), (x, y - 0.1, z_top + 0.35), (x + W * 0.62, y - 0.1, z_top + 0.35)], 0.09, 0.09, mats.gold, sides=10)
        objs.append(rod)
        for sd in ((-1, 1) if rod else ()):
            objs.append(J.lathe_obj(name + '_fin', [(0.0001, -0.2), (0.14, -0.1), (0.2, 0.0), (0.12, 0.14), (0.0001, 0.26)], 16, mats.gold, center=(x + sd * (W * 0.62 + 0.15), y - 0.1, z_top + 0.35), subsurf=1))
        # pelmet band with gold fringe
        if rod:
          objs.append(box_obj(name + '_pelmet', (x, y - 0.12, z_top - 0.1), (W * 1.12, 0.3, 0.7), mat, bevel=0.1))
        if rod:
          objs.append(box_obj(name + '_trim', (x, y - 0.3, z_top - 0.52), (W * 1.14, 0.1, 0.1), mats.gold, bevel=0.03))
        # tie-back cord and tassel
        tx = x + side * W * 0.06
        objs.append(tube_obj(name + '_cord', [(x - W * 0.2, y - 0.5, tie), (tx, y - 0.62, tie - 0.05), (x + W * 0.2, y - 0.5, tie)], 0.06, 0.06, mats.gold, sides=6))
        objs.append(J.lathe_obj(name + '_tassel', [(0.0001, -0.9), (0.08, -0.8), (0.17, -0.5), (0.2, -0.2), (0.12, -0.05), (0.06, 0.0), (0.0001, 0.05)], 14, mat, center=(tx, y - 0.62, tie - 0.1), subsurf=1))
    for ob in objs:
        mark_copy(None, ob, vis)
    return objs


def candle_lights(L, name, x, y, z, power, color, radius=0.25, cutoff=20.0):
    for xx, vv in L.copies(x, 3.0):
        lt = C.point_light('%s_%d' % (name, int(xx)), (xx, y, z), color, power, radius)
        lt.data.use_custom_distance = True
        lt.data.cutoff_distance = cutoff
        lt.data.volume_factor = 0.0


def build_chandelier(L, name, x, y, z_top, mats, R=2.2, drop=5.5, vis=True, power=4500.0):
    objs = []
    zc = z_top - drop
    chain = [(x, y, z_top - i * 0.18) for i in range(int((drop - 2.2) / 0.18))]
    objs.append(tube_obj(name + '_chain', chain, 0.05, 0.05, mats.gold, sides=6))
    objs.append(J.lathe_obj(name + '_cap', [(0.0001, 0.0), (0.4, 0.0), (0.45, -0.1), (0.25, -0.3), (0.1, -0.4)], 20, mats.gold, center=(x, y, z_top), subsurf=1))
    stem = [(0.05, 0.0), (0.2, -0.1), (0.3, -0.35), (0.16, -0.6), (0.24, -0.9), (0.44, -1.3), (0.36, -1.75), (0.2, -2.1), (0.3, -2.5), (0.44, -2.95), (0.3, -3.3), (0.12, -3.7), (0.0001, -4.1)]
    objs.append(J.lathe_obj(name + '_stem', [(r, dz - 2.2 + (drop - 5.5)) for r, dz in stem], 24, mats.gold, center=(x, y, z_top - drop + 4.1 - 0.0), subsurf=1)) if False else None
    stem_z0 = z_top - 2.2
    objs.append(J.lathe_obj(name + '_stem', [(r, dz) for r, dz in stem], 24, mats.gold, center=(x, y, stem_z0), subsurf=1))
    tiers = [(R * 0.5, stem_z0 - 1.8, 6), (R, stem_z0 - 3.0, 10)]
    for ti, (rad, zr, n) in enumerate(tiers):
        ang = np.linspace(0, 2 * math.pi, 49)
        ring = [(x + math.cos(a) * rad, y + math.sin(a) * rad * 0.9, zr) for a in ang]
        objs.append(tube_obj(name + '_ring%d' % ti, ring, 0.09, 0.09, mats.gold, sides=8))
        for k in range(n):
            a = 2 * math.pi * (k + 0.5) / n
            ca, sa = math.cos(a), math.sin(a)
            arm = [(x + ca * 0.3, y + sa * 0.3, zr + 0.9 + ti * 0.2), (x + ca * rad * 0.5, y + sa * rad * 0.5, zr + 0.7), (x + ca * rad * 0.95, y + sa * rad * 0.9, zr + 0.1), (x + ca * rad, y + sa * rad * 0.9, zr)]
            objs.append(tube_obj('%s_arm%d_%d' % (name, ti, k), arm, 0.045, 0.04, mats.gold, sides=6))
            cx, cy = x + ca * rad, y + sa * rad * 0.9
            objs.append(J.lathe_obj('%s_cup%d_%d' % (name, ti, k), [(0.0001, 0.0), (0.11, 0.0), (0.16, 0.1), (0.1, 0.16)], 12, mats.gold, center=(cx, cy, zr + 0.06), subsurf=1))
            objs.append(J.lathe_obj('%s_cnd%d_%d' % (name, ti, k), [(0.06, 0.0), (0.06, 0.42), (0.05, 0.46)], 10, mats.candle, center=(cx, cy, zr + 0.22), subsurf=0))
            fl = J.lathe_obj('%s_fl%d_%d' % (name, ti, k), [(0.0001, 0.0), (0.06, 0.07), (0.075, 0.17), (0.04, 0.3), (0.0001, 0.4)], 10, mats.flame, center=(cx, cy, zr + 0.7), subsurf=1)
            objs.append(fl)
            if k % 2 == 0:
                # crystal drop
                cz = zr - 0.05
                objs.append(J.lathe_obj('%s_cr%d_%d' % (name, ti, k), [(0.0001, 0.0), (0.07, -0.1), (0.05, -0.3), (0.0001, -0.55)], 6, mats.crystal, center=(cx, cy, cz), subsurf=0))
    objs.append(J.lathe_obj(name + '_finial', [(0.0001, 0.0), (0.2, -0.1), (0.14, -0.35), (0.0001, -0.7)], 14, mats.gold, center=(x, y, stem_z0 - 3.9), subsurf=1))
    for o in objs:
        if o is not None:
            mark_copy(None, o, vis)
    return objs, (stem_z0 - 2.4)


def build_lamp(L, name, x, y, z_top, mats, drop=3.6, vis=True):
    objs = []
    chain = [(x, y, z_top - i * 0.16) for i in range(int(drop / 0.16))]
    objs.append(tube_obj(name + '_chain', chain, 0.04, 0.04, mats.gold, sides=6))
    zb = z_top - drop
    objs.append(J.lathe_obj(name + '_top', [(0.0001, 0.0), (0.35, 0.0), (0.4, -0.08), (0.3, -0.2), (0.16, -0.32)], 16, mats.gold, center=(x, y, zb + 0.0), subsurf=1))
    for q in range(6):
        a = 2 * math.pi * q / 6
        objs.append(tube_obj('%s_post%d' % (name, q), [(x + math.cos(a) * 0.3, y + math.sin(a) * 0.3, zb - 0.32), (x + math.cos(a) * 0.34, y + math.sin(a) * 0.34, zb - 0.7), (x + math.cos(a) * 0.28, y + math.sin(a) * 0.28, zb - 1.05)], 0.028, 0.024, mats.gold, sides=6))
    objs.append(J.lathe_obj(name + '_glass', [(0.3, 0.0), (0.37, -0.25), (0.37, -0.55), (0.28, -0.73)], 12, mats.glass, center=(x, y, zb - 0.32), subsurf=1))
    objs.append(J.lathe_obj(name + '_bot', [(0.28, 0.0), (0.2, -0.08), (0.1, -0.16), (0.07, -0.3), (0.0001, -0.5)], 14, mats.gold, center=(x, y, zb - 1.05), subsurf=1))
    fl = J.lathe_obj(name + '_flame', [(0.0001, 0.0), (0.07, 0.1), (0.09, 0.26), (0.05, 0.46), (0.0001, 0.62)], 10, mats.flame, center=(x, y, zb - 0.95), subsurf=1)
    objs.append(fl)
    for o in objs:
        mark_copy(None, o, vis)
    return objs, zb - 0.7


def build_frame(name, x, y, z, w, h, mats, seed=0, vis=True):
    objs = []
    t = 0.32
    objs.append(box_obj(name + '_back', (x, y + 0.12, z), (w + t, 0.1, h + t), mats.dark))
    cv = grid_obj(name + '_canvas', np.stack([np.stack([np.full(2, x - w / 2 + w * i), np.full(2, y), z - h / 2 + h * np.array([0, 1])], axis=-1) for i in range(2)]), mats.paints[seed % 3], flip=False)
    # UVs for the canvas
    objs.append(cv)
    for (cx, cz, sx, sz) in ((x, z + h / 2 + t / 2, w + 2 * t, t), (x, z - h / 2 - t / 2, w + 2 * t, t), (x - w / 2 - t / 2, z, t, h), (x + w / 2 + t / 2, z, t, h)):
        objs.append(box_obj(name + '_bar', (cx, y - 0.05, cz), (sx, 0.22, sz), mats.gold, bevel=0.07))
    for o in objs:
        mark_copy(None, o, vis)
    return objs


# ----------------------------------------------------------------------------- floor, wall, and the hall layer
def floor_obj(L, mats, y0, y1, z0=0.0, glossy=False):
    P, M = L.period, L.margin_m
    xs = np.linspace(-M - 4, P + M + 4, 24)
    ys = np.linspace(y0, y1, 32)
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    G = np.stack([X, Y, np.full_like(X, z0)], axis=-1)
    return grid_obj('floor', G, mats.floor_gloss if glossy else mats.parquet, flip=True, smooth=False)


def lights_setup(L, key=2.2, moon=2.0, world=0.35, world_top='#7a4a2a', world_bottom='#2a1a10'):
    C.sun_light('key', KEY, hexc('#ffc888')[:3], key, 4.0, volume=0.0)
    C.set_world(world_top, world_bottom, strength=world)


def arch_window(L, name, cx, wall_y, z0, z_sp, wr, mats, vis, band=0.22):
    """Tall round-headed window: emissive moon glass, gold mullion + transoms, stone jambs and a small archivolt."""
    objs = []
    pane = box_obj(name + '_pane', (cx, wall_y - 0.76, (z0 + z_sp) / 2), (2 * wr - 0.3, 0.08, z_sp - z0), mats.moon)
    objs.append(pane)
    vs = [(cx, wall_y - 0.81, z_sp)] + [(cx + math.cos(math.pi * i / 24) * (wr - 0.15), wall_y - 0.81, z_sp + math.sin(math.pi * i / 24) * (wr - 0.15)) for i in range(25)]
    objs.append(mesh_obj(name + '_arcpane', np.array(vs, dtype=np.float32), [(0, i + 1, i + 2) for i in range(24)], smooth=False, mat=mats.moon))
    objs.append(box_obj(name + '_mull', (cx, wall_y - 0.88, (z0 + z_sp) / 2), (0.14, 0.18, z_sp - z0), mats.gold, bevel=0.04))
    for fz in np.linspace(z0 + 0.6, z_sp - 0.4, 5):
        objs.append(box_obj(name + '_tr', (cx, wall_y - 0.88, fz), (2 * wr - 0.2, 0.18, 0.12), mats.gold, bevel=0.04))
    for sd in (-1, 1):
        objs.append(box_obj(name + '_jamb', (cx + sd * wr, wall_y - 0.92, (z0 + z_sp) / 2), (band * 1.5, 0.3, z_sp - z0), mats.marble_pale, bevel=0.05))
    objs.append(box_obj(name + '_sill', (cx, wall_y - 1.0, z0 - 0.1), (2 * wr + 1.0, 0.5, 0.3), mats.marble_pale, bevel=0.06))
    objs += arch_sweep(name + '_arch', cx, wall_y - 0.0, z_sp, wr, mats, vis=True, band=band, n_vous=9)
    for o in objs:
        mark_copy(None, o, vis)
    return objs


def back_hall(L, mats, y_back, spb, R, H, hall_h, cfg):
    """A second, darker arcade far behind the openings so open bays reveal more hall instead of an empty sky."""
    P, M = L.period, L.margin_m
    xl, xr = -M - 5 * spb, P + M + 5 * spb
    wy = y_back + 3.0
    r_in = spb / 2 - R * 1.6
    spring = H - R * 0.4
    nb = int(round(P / spb))
    bays = [(k + 0.5) * spb for k in range(-4, nb + 4) if k % 2 == 0]
    wall_with_openings(L, 'bwall', wy, 1.4, -0.5, hall_h, xl, xr, bays, 2 * r_in, spring, mats, r_in)
    box_obj('bentab', ((xl + xr) / 2, y_back - 0.2, H + 0.4), (xr - xl, 1.3, 0.7), mats.marble_pale, bevel=0.05)
    for i in range(-4, nb + 4):
        for xx, vv in ([(i * spb, True)] if -M - spb <= i * spb <= P + M + spb else []):
            build_column('bcol%d' % i, xx, y_back, 0.0, H, R, mats, style=(i % 2), vis=True, seed=i)
    # far glow: a big warm/moon window wall at the very back
    far_y = wy + 14.0
    box_obj('farwall', ((xl + xr) / 2, far_y, hall_h / 2), (xr - xl, 1.0, hall_h + 4), mats.wall)
    for k in range(-4, nb + 4):
        if k % 2 == 1:
            cx = (k + 0.5) * spb
            if -M - spb <= cx <= P + M + spb:
                arch_window(L, 'bwin%d' % k, cx, far_y + 1.6, 1.5, H - 0.8, min(r_in * 0.6, 1.6), mats, True)


def hall_layer(L, cfg, quality=1.0):
    P, M = L.period, L.margin_m
    L.K = cfg.get('K', 1)
    L.KR = cfg.get('KR', 1)
    mats = Mats(fade=(cfg['y'] - 14.0, cfg['y'] + cfg.get('floor_far', 40.0) * 0.8))
    lights_setup(L, cfg.get('key', 1.2), 0.0, cfg.get('world', 0.5), cfg.get('world_top', '#4a2a18'), cfg.get('world_bottom', '#1a0f08'))
    y, sp, R, Hc = cfg['y'], cfg['sp'], cfg['R'], cfg['Hcol']
    nb = int(round(P / sp))
    floor_obj(L, mats, -105.0, y + cfg.get('floor_far', 40.0), 0.0, glossy=cfg.get('floor') == 'glossy')
    spring = Hc - R * 0.4
    r_in = sp / 2 - R * 1.6
    wall_y = y + cfg.get('wall_off', 2.2)
    hall_h = cfg.get('hall_h', 30.0)
    phase = cfg.get('open_phase', 0)
    kinds = {k: ('open' if (k % 2 == phase) else 'window') for k in range(-4, nb + 4)}
    if not cfg.get('wall', True):
        kinds = {k: 'open' for k in kinds}
    xl, xr = -M - 5 * sp, P + M + 5 * sp
    if cfg.get('wall', True):
        open_bays = [(k + 0.5) * sp for k in kinds if kinds[k] == 'open']
        wall_with_openings(L, 'wall', wall_y, 1.4, -0.5, hall_h, xl, xr, open_bays, 2 * r_in, spring, mats, r_in)
        box_obj('cornice', ((xl + xr) / 2, wall_y - 1.0, hall_h - 1.0), (xr - xl, 1.6, 0.9), mats.marble_pale, bevel=0.07)
        box_obj('cornice_g', ((xl + xr) / 2, wall_y - 1.9, hall_h - 1.4), (xr - xl, 0.12, 0.3), mats.gold, bevel=0.04)
        box_obj('dado', ((xl + xr) / 2, wall_y - 0.72, 0.9), (xr - xl, 0.2, 1.8), mats.wood, bevel=0.05)
        box_obj('dado_rail', ((xl + xr) / 2, wall_y - 0.8, 1.85), (xr - xl, 0.28, 0.14), mats.gold, bevel=0.04)
    if cfg.get('back', False):
        back_hall(L, mats, wall_y + 9.0, sp * cfg.get('back_sp', 0.75), R * 0.7, Hc * 0.82, hall_h, cfg)
    box_obj('entab', ((xl + xr) / 2, y - 0.2, Hc + 0.4), (xr - xl, 1.5 * R, 0.8 * R), mats.marble_pale, bevel=0.06)
    box_obj('entab_gold', ((xl + xr) / 2, y - 1.02 * R, Hc + 0.05), (xr - xl, 0.12, 0.2), mats.gold, bevel=0.04)
    for i in range(nb):
        bx = i * sp
        for xx, vv in L.copies(bx, R * 1.8 + 0.5):
            build_column('col%d_%d' % (i, int(xx)), xx, y, 0.0, Hc, R, mats, style=(i + cfg.get('style_phase', 0)) % 2, vis=vv, seed=i)
        cxb = bx + sp / 2
        kind = kinds[i]
        for xx, vv in L.copies(cxb, r_in + 2.0):
            if cfg.get('arches', True):
                arch_sweep('arch%d_%d' % (i, int(xx)), xx, y - 0.1, spring, r_in, mats, vis=vv, band=R * 0.5, n_vous=13) if kind == 'open' else None
            if kind == 'open':
                if cfg.get('chandelier', True):
                    objs, zl = build_chandelier(L, 'chand%d_%d' % (i, int(xx)), xx, y - 1.8, cfg.get('chand_top', Hc + 3.5), mats, R=cfg.get('chand_r', 2.0), vis=vv)
                    for dz, pw in ((0.0, 2400.0), (-1.6, 1300.0)):
                        lt = C.point_light('chl%d_%d_%d' % (i, int(xx), int(dz * 10)), (xx, y - 2.6, zl + 2.2 + dz), hexc('#ffb868')[:3], pw * cfg.get('light_gain', 1.0), 0.5)
                        lt.data.use_custom_distance = True
                        lt.data.cutoff_distance = 24.0
                for sd in (-1, 1):
                    if cfg.get('drapes', False):
                        build_drape('drape%d_%d_%d' % (i, int(xx), sd), xx + sd * (r_in - 0.2), y - 0.3, spring + 0.2, spring - 0.4, 2.8, mats.velvet[i % 2], seed=i * 2 + sd,
                                    tie_z=spring * 0.4, folds=6, vis=vv, mats=mats, side=-sd)
            else:
                wr = min(r_in * 0.62, 2.0)
                arch_window(L, 'win%d_%d' % (i, int(xx)), xx, wall_y, 2.0, spring - 0.8, wr, mats, vv)
                al = bpy.data.lights.new('winlight%d_%d' % (i, int(xx)), 'AREA')
                al.energy = cfg.get('moon_power', 700.0)
                al.color = hexc('#9fbcff')[:3]
                al.shape = 'RECTANGLE'
                al.size, al.size_y = wr * 1.8, (spring - 2.0) * 0.8
                al.use_custom_distance = True
                al.cutoff_distance = 24.0
                ao = bpy.data.objects.new('winlight%d_%d' % (i, int(xx)), al)
                bpy.context.scene.collection.objects.link(ao)
                ao.location = (xx, wall_y - 1.4, (2.0 + spring) / 2)
                ao.rotation_euler = (-math.pi / 2, 0, 0)
                for sd in (-1, 1):
                    build_drape('drape%d_%d_%d' % (i, int(xx), sd), xx + sd * (wr + 1.6), wall_y - 1.3, spring + 0.2, spring + 0.0, 3.1, mats.velvet[i % 2], seed=i * 2 + sd,
                                tie_z=spring * 0.4, folds=6, vis=vv, mats=mats, side=-sd)
                objs, zl = build_lamp(L, 'lamp%d_%d' % (i, int(xx)), xx, y - 1.0, Hc + 0.4, mats, drop=cfg.get('lamp_drop', 3.2), vis=vv)
                lt = C.point_light('lampl%d_%d' % (i, int(xx)), (xx, y - 1.6, zl), hexc('#ffb060')[:3], 900.0 * cfg.get('light_gain', 1.0), 0.3)
                lt.data.use_custom_distance = True
                lt.data.cutoff_distance = 16.0
    return mats


CFG = {
    'near':   dict(y=7.0, sp=24.0, R=1.5, Hcol=15.0, hall_h=40.0, wall=False, floor='glossy', world=0.55, key=1.3, chand_top=22.0, chand_r=2.8, drapes=True, light_gain=2.4, floor_far=40.0),
    'mid':    dict(y=18.0, sp=16.0, R=1.05, Hcol=10.5, hall_h=30.0, wall=False, floor='glossy', world=0.5, key=1.0, chand_top=16.0, chand_r=2.2, open_phase=1, style_phase=1, drapes=False, light_gain=1.8, floor_far=50.0),
    'midfar': dict(y=34.0, sp=12.0, R=0.8, Hcol=8.4, hall_h=26.0, wall=True, wall_off=2.2, floor='glossy', world=0.55, key=0.9, chand_top=12.0, chand_r=1.7, lamp_drop=2.8, floor_far=70.0, light_gain=1.3),
    'far':    dict(y=60.0, sp=8.0, R=0.55, Hcol=5.6, hall_h=20.0, wall=True, wall_off=1.6, floor='opaque', world=0.6, key=0.8, chand_top=8.0, chand_r=1.2, lamp_drop=2.0, floor_far=100.0, back=False, light_gain=1.0, moon_power=500.0),
}


def build_near(L, quality=1.0):
    hall_layer(L, CFG['near'], quality)


def build_mid(L, quality=1.0):
    hall_layer(L, CFG['mid'], quality)


def build_midfar(L, quality=1.0):
    hall_layer(L, CFG['midfar'], quality)


def build_far(L, quality=1.0):
    hall_layer(L, CFG['far'], quality)


# ----------------------------------------------------------------------------- sky (ceiling), light (moonbeams + dust), fg
def sky_array(L):
    h, w = L.final_h, L.final_w
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    u = np.linspace(0, 1, w, endpoint=False, dtype=np.float32)[None, :]
    y = L.y_bottom + v * L.height
    def ramp_y(stops):
        ys = [st[0] for st in stops]
        cols = np.array([C.hexc(st[1])[:3] for st in stops], dtype=np.float32)
        out = np.zeros((h, 1, 3), dtype=np.float32)
        for ch in range(3):
            out[:, 0, ch] = np.interp(y[:, 0], ys, cols[:, ch])
        return out
    # painted display colours: deep umber ceiling, a warm amber band of reflected chandelier light low, very dark vault high
    base = ramp_y([(-10, '#2c170d'), (0, '#4a2815'), (6, '#74421f'), (10, '#9a5e2c'), (14, '#6e3f20'), (19, '#3a2012'), (20, '#241209')])
    n1 = C.pnoise((h, w), 8, 5, 5, 5)
    n2 = C.pnoise((h, w), 20, 10, 9, 4)
    glow = np.zeros((h, w), dtype=np.float32)
    for k in range(6):
        cu = (k + 0.5) / 6
        du = np.minimum(np.abs(u - cu), 1 - np.abs(u - cu)) * L.period
        glow += np.exp(-((du / 5.5) ** 2 + ((y - 10.0) / 4.0) ** 2))
    col = base * (0.88 + 0.24 * n1[..., None]) + np.clip(glow, 0, 1)[..., None] * np.array([1.0, 0.62, 0.22], dtype=np.float32) * 0.2
    # vault ribs: faint gilded arches (periodic, bay width 16 m)
    rib = np.zeros((h, w), dtype=np.float32)
    bay = L.period / 3.0
    for k in range(3):
        cx = (k + 0.5) * bay
        for kk in (-1, 0, 1):
            dx = (u * L.period - (cx + kk * L.period))
            r = np.sqrt((dx / (bay / 2)) ** 2 * 1.0 + ((y - 4.0) / 11.0) ** 2)
            rib = np.maximum(rib, np.exp(-((r - 1.0) / 0.035) ** 2))
    col += rib[..., None] * np.array([0.55, 0.32, 0.10], dtype=np.float32) * 0.35 * C.sstep(2.0, 8.0, y)[..., None]
    col += (n2[..., None] - 0.5) * 0.04
    out = np.concatenate([np.clip(col, 0, 1), np.ones((h, w, 1), dtype=np.float32)], axis=-1)
    return out


def light_array(L, seed=7701):
    """Moonbeams from the tall windows (cool, slanted, striated, wrapped in X) plus a few warm lamp beams and drifting dust."""
    h, w = L.final_h, L.final_w
    ppm = w / L.period
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    u = np.linspace(0, 1, w, endpoint=False, dtype=np.float32)[None, :]
    Z = L.y_bottom + v * L.height
    X = u * L.period
    rng = Rng(seed)
    d = np.array([0.50, -0.866], dtype=np.float32)
    nrm = np.array([0.866, 0.50], dtype=np.float32)
    inten = np.zeros((h, w), dtype=np.float32)
    n1 = C.pnoise((h, w), 30, 18, 77, 4)
    n2 = C.pnoise((h, w), 70, 40, 91, 3)
    nb = 6
    for i in range(nb):
        x0 = (i + 0.5) / nb * L.period + rng.r(-0.8, 0.8)
        z0 = rng.r(11.0, 14.0)
        w0 = rng.r(1.4, 2.2)
        ln = rng.r(14.0, 20.0)
        bright = rng.r(0.6, 1.0)
        for k in (-1, 0, 1):
            rx, rz = X - (x0 + k * L.period), Z - z0
            sdist = rx * d[0] + rz * d[1]
            perp = rx * nrm[0] + rz * nrm[1]
            width = w0 + 0.06 * np.maximum(sdist, 0)
            edge = np.exp(-np.abs(perp / width) ** 3.0)
            along = C.sstep(0.0, 1.5, sdist) * (1 - C.sstep(0.4 * ln, ln, sdist))
            streak = 0.55 + 0.9 * C.sstep(0.25, 0.75, np.abs(np.sin(perp * 2.2 / width + i)) * 0.5 + 0.5 * n1)
            inten += bright * edge * along * streak
    ground = C.sstep(-9.0, 1.0, Z)
    inten = np.clip(inten * (0.6 + 0.8 * n2) * ground * 0.20, 0, 1)
    inten = C.blur_x_wrap(inten, max(1, int(0.05 * ppm)))
    rgb = np.zeros((h, w, 3), dtype=np.float32)
    rgb[..., 0] = 0.55 + 0.25 * (1 - inten)
    rgb[..., 1] = 0.66 + 0.2 * (1 - inten)
    rgb[..., 2] = 1.0
    motes = np.zeros((h, w), dtype=np.float32)
    mr = Rng(seed + 9)
    for i in range(240):
        cx, cy = mr.r(0, w), mr.r(0, h)
        rad = mr.r(1.0, 3.6) * (ppm / 32.0) * (1.0 + 2.0 * (mr.f() ** 6))
        br = mr.r(0.35, 1.0)
        x0, x1 = int(cx - rad * 3), int(cx + rad * 3) + 1
        y0, y1 = max(0, int(cy - rad * 3)), min(h, int(cy + rad * 3) + 1)
        if y1 <= y0:
            continue
        xx = (np.arange(x0, x1) % w)
        gx = np.arange(x0, x1) - cx
        gy = np.arange(y0, y1) - cy
        d2 = (gx[None, :] ** 2 + gy[:, None] ** 2) / (rad * rad)
        disc = np.exp(-d2 * 1.8) * br if rad < 3.0 else np.clip(1.4 - d2, 0, 1) * br * 0.3
        motes[y0:y1][:, xx] = np.maximum(motes[y0:y1][:, xx], disc)
    motes *= (0.3 + 0.7 * C.sstep(-8.0, 4.0, Z))
    a = np.clip(inten + motes * 0.8, 0, 1)
    rgb = np.where((motes > inten)[..., None], np.array([1.0, 0.86, 0.58], dtype=np.float32), rgb)
    return np.concatenate([rgb, a[..., None]], axis=-1).astype(np.float32)


def build_fg(L, quality=1.0):
    """Velvet drapes with gold fringe and tassels, and a lamp, hanging just inside the TOP edge of the screen."""
    P, M = L.period, L.margin_m
    L.K = 1
    L.KR = 1
    mats = Mats()
    C.sun_light('key', KEY, hexc('#ffc888')[:3], 1.6, 4.0, volume=0.0)
    C.set_world('#6a3a22', '#2a170c', strength=0.8)
    top = L.y_bottom + L.height + 0.6
    rng = Rng(9901)
    for i in range(4):
        x = (i + 0.5) * P / 4 + rng.r(-1.5, 1.5)
        W = rng.r(2.2, 3.4)
        drop = rng.r(2.6, 4.6)
        for xx, vv in L.copies(x, W):
            build_drape('fgd%d_%d' % (i, int(xx)), xx, -1.0, top + 1.0, drop + 1.0, W, mats.velvet[i % 2], seed=i, tie_z=top - drop * 0.6, folds=6, vis=vv, mats=mats, side=1 if i % 2 else -1, pinch_amt=0.0, flare=0.0, rod=False)
    for i in range(3):
        x = (i + 0.2 + 0.33 * i) * P / 3.4 + 4.0
        for xx, vv in L.copies(x % P, 1.5):
            build_lamp(L, 'fgl%d_%d' % (i, int(xx)), xx, -3.0, top + 1.5, mats, drop=rng.r(3.2, 4.4), vis=vv)
            lt = C.point_light('fgll%d_%d' % (i, int(xx)), (xx, -4.2, top - 2.8), hexc('#ffb060')[:3], 700.0, 0.3)
            lt.data.use_custom_distance = True
            lt.data.cutoff_distance = 12.0


# ----------------------------------------------------------------------------- main
POST = {
    'far':    dict(blur=3.0, kuwahara=5, bloom=0.3, sat=0.95, haze=((0.42, 0.28, 0.2), 0.40), calm=(0.0, 9.0, 0.4)),
    'midfar': dict(blur=1.6, kuwahara=5, bloom=0.4, sat=0.95, haze=((0.36, 0.24, 0.17), 0.34), calm=(-1.0, 9.0, 0.6, 2.5, 0.7, 0.12)),
    'mid':    dict(blur=0.6, kuwahara=4, bloom=0.5, sat=1.0, haze=((0.30, 0.20, 0.14), 0.22), calm=(-2.0, 8.5, 0.6, 2.5, 0.7, 0.18)),
    'near':   dict(blur=0.0, kuwahara=4, bloom=0.5, sat=1.0, haze=((0.18, 0.11, 0.08), 0.10), calm=(-2.0, 7.5, 0.6, 2.2, 0.6, 0.22)),
    'fg':     dict(blur=3.0, kuwahara=4, bloom=0.3, sat=1.0, haze=None, calm=None),
}


def make_scene(name, opts):
    d = LAYERS[name]
    return C.LayerScene(THEME, name, PERIOD, d['ppm'], d['height'], d['yb'], margin_m=4.0, scale=opts['scale'], samples=opts['samples'],
                        engine='EEVEE', transparent=not d.get('opaque'), tilt_deg=TILT, y_ref=d.get('depth', 8.0))


def out_path(name, opts):
    if opts['preview']:
        os.makedirs(C.TMP, exist_ok=True)
        return os.path.join(C.TMP, 'prev_%s_%s.png' % (THEME, name))
    os.makedirs(OUT, exist_ok=True)
    return os.path.join(OUT, 'bd_%s.webp' % name)


def render_layer(name, opts):
    L = make_scene(name, opts)
    if name in ('sky', 'light'):
        arr = globals()[name + '_array'](L)
        C.write_image(arr, os.path.join(C.TMP, 'crop_%s_%s.png' % (THEME, name)), alpha=True)
        pv = arr.copy()
        if name == 'light':
            pv[..., :3] = pv[..., :3] * pv[..., 3:4]
            pv[..., 3] = 1.0
        C.write_image(pv if (opts['preview'] or name == 'sky') else arr, out_path(name, opts), alpha=(name == 'light' and not opts['preview']))
        print('RENDERED %s %dx%d' % (name, L.final_w, L.final_h))
        return arr
    globals()['build_' + name](L, opts['quality'])
    p = POST[name]
    L.post(kuwahara=p['kuwahara'], bloom=p['bloom'], bloom_thr=0.8, sat=p['sat'], blur=p['blur'],
           gain=(1.1, 1.0, 0.9), lift=(1.0, 1.0, 1.03), contrast=0.1)
    return L.render(out_path(name, opts), quality=88, haze=p['haze'], calm=p.get('calm'))


if __name__ == '__main__':
    opts = C.apply_cli(dict(scale=0.4, engine='eevee', samples=32, preview=True, quality=1.0, sheet=False))
    t0 = time.time()
    names = [n for n in (opts['layers'] or list(LAYERS)) if n != 'sheet']
    for name in names:
        arr = render_layer(name, opts)
        print('SEAM', name, C.seam_error(arr))
    if opts['sheet'] or 'sheet' in opts['layers']:
        final = not opts['preview']
        imgs = C.load_layer_images(THEME, LAYERS, opts['scale'], final)
        C.write_backdrop_json(THEME, PERIOD, HEIGHT, 80, REF_CAM_Y, LAYERS, OUT)
        C.make_sheet(THEME, LAYERS, imgs, os.path.join(OUT if final else C.TMP, '_sheet.png'))
        for i, (cx, cy) in enumerate(((14.0, 3.4), (71.0, 6.5))):
            C.mock_scene(THEME, LAYERS, imgs, PERIOD, cx, cy, REF_CAM_Y, os.path.join(OUT if final else C.TMP, '_mock%d.png' % (i + 1)),
                         ground=((0.12, 0.08, 0.06), (0.75, 0.55, 0.25)))
    print('TOTAL', round(time.time() - t0, 1))
