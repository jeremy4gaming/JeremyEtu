"""Journey Next / Echos - BACKDROP LAYERS for `jardins` (jade forest, amber light), rendered offline in Blender.

    tools/blender/run.sh tools/blender/bd_jardins.py -- [layer ...] [--scale 0.3] [--engine eevee|cycles]
    -> wwwroot/img/journey-next/jardins/backdrop.json + bd_<layer>.webp + _sheet.png

Design (original): a towering jade forest seen through a luminous golden-teal canopy opening. Giant mossy trunks with
arching buttress roots, layered leaf canopies that let sun shafts through, hanging vines, ferns, glowing mushrooms,
dappled warm light against cool teal shadows, and a hazy blue valley far away. Key light from the upper left front
(warm amber), cool teal bounce, painterly Kuwahara finish, bloom and a warm/teal grade. Every layer wraps seamlessly
(props instanced at x-P, x, x+P, margins cropped after the compositor).
"""
import os
import sys
import math
import json
import time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Matrix
import bd_common as C
from bd_common import hexc, Rng, NT, principled, mesh_obj, leaf_cloud, fib_sphere, sstep, KEY_DIR, RIM_DIR

THEME = 'jardins'
PERIOD = 48.0
HEIGHT = 30.0
REF_CAM_Y = 2.2
OUT = os.path.join(C.IMG_ROOT, THEME)

# name, ppm, height, yBottom, parallax, py, z, order, blend
LAYERS = {
    'sky':    dict(ppm=32, height=30.0, yb=-10.0, par=0.04, py=0.15, z=-40, order=0, blend='normal', opaque=True),
    'far':    dict(ppm=40, height=30.0, yb=-10.0, par=0.12, py=0.25, z=-34, order=1, blend='normal'),
    'midfar': dict(ppm=52, height=28.0, yb=-9.0, par=0.28, py=0.45, z=-26, order=2, blend='normal'),
    'mid':    dict(ppm=64, height=28.0, yb=-9.0, par=0.50, py=0.65, z=-18, order=3, blend='normal'),
    'near':   dict(ppm=72, height=26.0, yb=-8.0, par=0.78, py=0.90, z=-8, order=4, blend='normal'),
    'light':  dict(ppm=32, height=30.0, yb=-10.0, par=0.60, py=0.70, z=-12, order=5, blend='additive'),
    'fg':     dict(ppm=64, height=6.0, yb=4.2, par=1.30, py=0.15, z=8, order=6, blend='normal'),
}


# ----------------------------------------------------------------------------- materials
def leaf_material(name, ramp_stops, sss=0.3, rough=0.42, translucency=0.35, vein=0.22):
    nt = NT(name)
    tone = nt.n('ShaderNodeAttribute', attribute_name='tone')
    rand = nt.n('ShaderNodeAttribute', attribute_name='rand')
    uv = nt.n('ShaderNodeUVMap')
    sep = nt.n('ShaderNodeSeparateXYZ')
    nt.l(uv.outputs['UV'], sep.inputs['Vector'])
    # tone + per-leaf jitter -> colour ramp position
    jit = nt.math('MULTIPLY', nt.math('SUBTRACT', rand.outputs['Fac'], 0.5), 0.22)
    pos = nt.math('ADD', tone.outputs['Fac'], jit, clamp=True)
    # darker toward the leaf base, brighter at the tip
    vshade = nt.math('ADD', 0.78, nt.math('MULTIPLY', sep.outputs['Y'], 0.3))
    ramp = nt.ramp(ramp_stops, pos)
    col = nt.mix(ramp.outputs['Color'], (0.0, 0.0, 0.0, 1.0), nt.math('SUBTRACT', 1.0, vshade, clamp=True))
    # veins: diagonal bands from the midrib
    au = nt.math('ABSOLUTE', nt.math('SUBTRACT', sep.outputs['X'], 0.5))
    comb = nt.n('ShaderNodeCombineXYZ')
    nt.l(nt.math('ADD', nt.math('MULTIPLY', au, 2.6), nt.math('MULTIPLY', sep.outputs['Y'], -2.2)), comb.inputs['X'])
    wave = nt.n('ShaderNodeTexWave', wave_type='BANDS', bands_direction='X', wave_profile='SIN')
    wave.inputs['Scale'].default_value = 1.6
    wave.inputs['Distortion'].default_value = 0.8
    nt.l(comb.outputs['Vector'], wave.inputs['Vector'])
    midrib = nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', au, 22.0), clamp=True)
    vein_f = nt.math('ADD', nt.math('MULTIPLY', wave.outputs['Fac'], 0.6), midrib, clamp=True)
    col = nt.mix(col, (0.62, 0.78, 0.30, 1.0), nt.math('MULTIPLY', vein_f, vein))
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.6
    bump.inputs['Distance'].default_value = 0.02
    nt.l(vein_f, bump.inputs['Height'])
    p = principled(nt, col, rough=rough)
    p.inputs['Subsurface Weight'].default_value = sss
    p.inputs['Subsurface Radius'].default_value = (0.35, 0.6, 0.2)
    p.inputs['Subsurface Scale'].default_value = 0.08
    p.inputs['Specular IOR Level'].default_value = 0.45
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    tr = nt.n('ShaderNodeBsdfTranslucent')
    tcol = nt.mix(col, (0.85, 0.95, 0.35, 1.0), 0.4)
    nt.l(tcol, tr.inputs['Color'])
    mx = nt.n('ShaderNodeMixShader')
    mx.inputs['Fac'].default_value = translucency
    nt.l(p.outputs['BSDF'], mx.inputs[1])
    nt.l(tr.outputs['BSDF'], mx.inputs[2])
    nt.l(mx.outputs['Shader'], nt.out.inputs['Surface'])
    return nt.mat


CANOPY_RAMP = [(0.0, '#0c3438'), (0.25, '#17594a'), (0.5, '#2f8a46'), (0.72, '#7cba45'), (0.9, '#c8e060'), (1.0, '#f4e98a')]
FERN_RAMP = [(0.0, '#0f3f3c'), (0.35, '#237548'), (0.65, '#5fae48'), (1.0, '#b9dc66')]
VINE_RAMP = [(0.0, '#14483a'), (0.4, '#2f8a48'), (0.75, '#7ec44c'), (1.0, '#cfe56a')]


def bark_material(name, seed=0, moss_amt=1.0, base_dark='#2e2628', base_light='#94744e'):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    mp = nt.mapping(tc.outputs['Object'], scale=(2.6, 2.6, 0.55), loc=(seed * 3.1, seed * 1.7, 0))
    n1 = nt.noise(mp.outputs['Vector'], scale=2.2, detail=9, rough=0.62, distortion=0.45)
    n2 = nt.noise(nt.mapping(tc.outputs['Object'], scale=(1.1, 1.1, 0.25), loc=(seed, 4, 0)).outputs['Vector'], scale=1.6, detail=4, rough=0.5)
    ridge = nt.math('ADD', nt.math('MULTIPLY', n1.outputs['Fac'], 0.75), nt.math('MULTIPLY', n2.outputs['Fac'], 0.25))
    bark = nt.ramp([(0.0, base_dark), (0.38, '#4a3830'), (0.58, '#6e5440'), (0.8, base_light), (1.0, '#c9a56e')], ridge, )
    # moss: upward faces, base of the trunk, random patches
    geo = nt.n('ShaderNodeNewGeometry')
    sepn = nt.n('ShaderNodeSeparateXYZ')
    nt.l(geo.outputs['Normal'], sepn.inputs['Vector'])
    sepp = nt.n('ShaderNodeSeparateXYZ')
    nt.l(tc.outputs['Object'], sepp.inputs['Vector'])
    patch = nt.noise(nt.mapping(tc.outputs['Object'], scale=(0.6, 0.6, 0.18), loc=(seed * 2.3, 0, 0)).outputs['Vector'], scale=1.3, detail=6, rough=0.55)
    low = nt.math('SUBTRACT', 1.0, nt.math('DIVIDE', sepp.outputs['Z'], 3.2, clamp=True), clamp=True)
    m = nt.math('ADD', nt.math('MULTIPLY', patch.outputs['Fac'], 1.7), nt.math('ADD', nt.math('MULTIPLY', sepn.outputs['Z'], 0.9), nt.math('MULTIPLY', low, 0.5)))
    m = nt.math('MULTIPLY', nt.math('SUBTRACT', m, 1.45 / max(0.3, moss_amt) ** 0.5), 2.6, clamp=True)
    # keep the ridge crests bark-coloured
    m = nt.math('MULTIPLY', m, nt.math('SUBTRACT', 1.25, ridge, clamp=True), clamp=True)
    mossc = nt.ramp([(0.0, '#0f3a30'), (0.5, '#27683d'), (1.0, '#4f8c44')], nt.math('ADD', 0.3, nt.math('MULTIPLY', n1.outputs['Fac'], 0.7)))
    col = nt.mix(bark.outputs['Color'], mossc.outputs['Color'], m)
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 1.1
    bump.inputs['Distance'].default_value = 0.08
    nt.l(ridge, bump.inputs['Height'])
    wet = nt.math('MULTIPLY', nt.math('SUBTRACT', patch.outputs['Fac'], 0.45, clamp=True), 1.0)
    rough = nt.math('SUBTRACT', 0.88, nt.math('MULTIPLY', wet, 0.7))
    p = principled(nt, col, rough=0.8)
    nt.l(rough, p.inputs['Roughness'])
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    p.inputs['Subsurface Weight'].default_value = 0.08
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def rock_material(name, seed=0):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    mp = nt.mapping(tc.outputs['Object'], scale=(1.4, 1.4, 1.4), loc=(seed, seed * 0.7, 0))
    n1 = nt.noise(mp.outputs['Vector'], scale=2.5, detail=8, rough=0.6, distortion=0.3)
    stone = nt.ramp([(0.0, '#1f3238'), (0.4, '#44625f'), (0.7, '#6a8a82'), (1.0, '#9db5a6')], n1.outputs['Fac'])
    geo = nt.n('ShaderNodeNewGeometry')
    sepn = nt.n('ShaderNodeSeparateXYZ')
    nt.l(geo.outputs['Normal'], sepn.inputs['Vector'])
    patch = nt.noise(nt.mapping(tc.outputs['Object'], scale=(0.9, 0.9, 0.9), loc=(seed, 2, 1)).outputs['Vector'], scale=2.0, detail=6)
    m = nt.math('MULTIPLY', nt.math('SUBTRACT', nt.math('ADD', nt.math('MULTIPLY', sepn.outputs['Z'], 1.0), nt.math('MULTIPLY', patch.outputs['Fac'], 1.2)), 0.85), 3.0, clamp=True)
    mossc = nt.ramp([(0.0, '#16422f'), (0.5, '#3a8040'), (1.0, '#78b04c')], n1.outputs['Fac'])
    col = nt.mix(stone.outputs['Color'], mossc.outputs['Color'], m)
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.9
    bump.inputs['Distance'].default_value = 0.05
    nt.l(n1.outputs['Fac'], bump.inputs['Height'])
    p = principled(nt, col, rough=0.72)
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def emit_material(name, color, strength):
    nt = NT(name)
    e = nt.n('ShaderNodeEmission')
    e.inputs['Color'].default_value = hexc(color)
    e.inputs['Strength'].default_value = strength
    nt.l(e.outputs['Emission'], nt.out.inputs['Surface'])
    return nt.mat


def cap_material(name, base, spot, glow, strength=2.5):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    sp = nt.noise(nt.mapping(tc.outputs['Object'], scale=(9, 9, 9)).outputs['Vector'], scale=3.0, detail=1, rough=0.4)
    spots = nt.math('MULTIPLY', nt.math('SUBTRACT', sp.outputs['Fac'], 0.58, clamp=True), 9.0, clamp=True)
    col = nt.mix(base, spot, spots)
    p = principled(nt, col, rough=0.35)
    p.inputs['Emission Color'].default_value = hexc(glow)
    nt.l(spots, p.inputs['Emission Strength'])
    p.inputs['Subsurface Weight'].default_value = 0.2
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    p.inputs['Emission Strength'].default_value = 0.0
    nt.l(nt.math('MULTIPLY', spots, strength), p.inputs['Emission Strength'])
    return nt.mat


def plain_material(name, color, rough=0.6, sss=0.0, **kw):
    nt = NT(name)
    p = principled(nt, color, rough=rough, **kw)
    if sss:
        p.inputs['Subsurface Weight'].default_value = sss
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


# ----------------------------------------------------------------------------- geometry builders
def trunk_geo(seed, r_mid, fins, lean, height=28.0, seg=112, base_z=0.0):
    """High resolution version of env_jardins.build_trunk: lobed loft with arching buttress fins and bark ridges."""
    hs = np.concatenate([[-0.8, 0.0, 0.25, 0.5, 0.8, 1.2, 1.7, 2.3, 3.0, 3.8, 4.7, 5.7, 6.9], np.linspace(8.2, height, 46)])
    phis = -math.pi + 2 * math.pi * np.arange(seg) / seg
    rr = []
    ridges = []
    def noise(x, y, s):
        # cheap smooth value noise (deterministic)
        xi, yi = int(math.floor(x)), int(math.floor(y))
        fx, fy = x - xi, y - yi
        sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        def h(i, j):
            n = (i * 374761393 + j * 668265263 + s * 2147483629) % 4294967296
            n = ((n ^ (n >> 13)) * 1274126177) % 4294967296
            return (n ^ (n >> 16)) / 4294967295.0
        a, b, c, d = h(xi, yi), h(xi + 1, yi), h(xi, yi + 1), h(xi + 1, yi + 1)
        return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy
    verts = np.zeros((len(hs), seg, 3), dtype=np.float32)
    for i, h in enumerate(hs):
        hh = max(h, 0.0)
        base = r_mid * (1.06 - 0.16 * min(1.0, hh / height))
        flare = 0.30 * r_mid * math.exp(-hh / 2.4)
        extra = np.zeros(seg)
        for phk, lk, hk, wk in fins:
            if hh < hk:
                d = (phis - phk + math.pi) % (2 * math.pi) - math.pi
                u = d / wk
                extra += np.where(np.abs(u) < 1, lk * ((1 - hh / hk) ** 2.2) * (1 - u * u) ** 2, 0.0)
        warp = 3.2 * np.array([noise(hh * 0.09 + seed, p * 1.3 + 7, seed) - 0.5 for p in phis])
        s = np.sin(phis * 9 + warp + 0.025 * hh)
        s2 = np.sin(phis * 23 + 2.0 * warp + 1.3)
        ridge = 0.5 + 0.5 * s
        bark = -0.2 * (1 - ridge) ** 3 + 0.07 * ridge + 0.03 * s2 + 0.12 * (np.array([noise(p * 2.0 + 3, hh * 0.18, seed + 2) for p in phis]) - 0.5)
        r = base + flare + extra + bark
        sy = np.sin(phis) * r * (1.0 - 0.45 * sstep(-0.15, 0.55, np.sin(phis)))
        cx = lean * math.sin(max(h, 0.0) / height * math.pi * 0.9)
        verts[i, :, 0] = cx + np.cos(phis) * r
        verts[i, :, 1] = sy
        verts[i, :, 2] = base_z + h
    nr = len(hs)
    idx = np.arange(nr * seg).reshape(nr, seg)
    nxt = np.roll(idx, -1, axis=1)
    faces = np.stack([idx[:-1], idx[1:], nxt[1:], nxt[:-1]], axis=-1).reshape(-1, 4)
    # outward winding: front (-y) faces must point to -y => flip order
    faces = faces[:, ::-1].copy()
    return verts.reshape(-1, 3), faces


def make_trunk(name, x, y, z0, seed, r_mid, fins, lean, mat, height=28.0, seg=112):
    verts, faces = trunk_geo(seed, r_mid, fins, lean, height, seg)
    o = mesh_obj(name, verts, faces, smooth=True, mat=mat)
    o.location = (x, y, z0)
    C.noise_displace(o, scale=0.6, strength=0.22, mid=0.5, depth=4)
    return o


def foliage(name, centers, radii, n_per, leaf_len, mat, rng, lightdir=None, top=0.0, bottom=-8.0, tone_bias=0.0, depth_scale=0.6,
            front_only=True, tone_noise=0.12, leaf_w=0.62, droop=0.55, ragged=0.22, ids=None, base_seed=0, leaf_rows=6, leaf_cols=4):
    """Shingled leaf cloud over ellipsoids (front hemisphere). Each clump draws from its own generator (seeded by its id), so
    wrapped copies of a clump (x-P, x, x+P) carry identical leaves: the layer stays exactly periodic."""
    L = Vector(-KEY_DIR) if lightdir is None else Vector(lightdir)
    Ld = np.array([L.x, L.y, L.z], dtype=np.float32)
    P, T, N, LL, W, CU, RA, TO = ([] for _ in range(8))
    for ci, ((cx, cy, cz), (rx, ry, rz)) in enumerate(zip(centers, radii)):
        gk = np.random.default_rng(base_seed * 7919 + (ids[ci] if ids is not None else ci))
        n = n_per
        sph = fib_sphere(n)
        if front_only:
            sph[:, 1] = np.where(sph[:, 1] > 0.25, -sph[:, 1] * 0.6, sph[:, 1])
        sph += gk.normal(0, 0.09, sph.shape).astype(np.float32)
        sph /= np.linalg.norm(sph, axis=1, keepdims=True)
        sc_ = 0.82 + 0.2 * gk.random(n).astype(np.float32)
        pts = np.stack([cx + sph[:, 0] * rx * sc_, cy + sph[:, 1] * ry * sc_, cz + sph[:, 2] * rz * sc_], axis=1)
        down = np.array([0, 0, -1], dtype=np.float32) - sph * (-sph[:, 2:3])
        ln = np.linalg.norm(down, axis=1, keepdims=True)
        rnd = np.cross(sph, gk.normal(0, 1, sph.shape).astype(np.float32))
        rnd /= np.maximum(np.linalg.norm(rnd, axis=1, keepdims=True), 1e-6)
        dirv = np.where(ln > 0.25, down / np.maximum(ln, 1e-6) * droop + rnd * (1 - droop), rnd)
        dirv = dirv / np.maximum(np.linalg.norm(dirv, axis=1, keepdims=True), 1e-6)
        dirv = dirv * 0.85 + sph * 0.35
        outward = gk.random(n) < ragged
        dirv = np.where(outward[:, None], unit(sph * 1.0 + np.array([0, 0, -0.55], dtype=np.float32)), dirv)
        lam = np.clip((sph * -Ld).sum(1), 0, 1)
        height_f = np.clip((pts[:, 2] - bottom) / max(top - bottom, 1e-3), 0, 1)
        tone = np.clip(0.18 + 0.55 * lam + 0.25 * height_f + tone_bias + gk.normal(0, tone_noise, n), 0, 1)
        P.append(pts - sph * 0.1)
        T.append(dirv)
        N.append(sph)
        LL.append(leaf_len * (0.8 + 0.5 * gk.random(n)) * np.where(outward, 1.35, 1.0))
        W.append(np.full(n, leaf_w))
        CU.append(gk.uniform(0.05, 0.3, n))
        RA.append(gk.random(n))
        TO.append(tone)
    P, T, N, LL, W, CU, RA, TO = (np.concatenate(a) for a in (P, T, N, LL, W, CU, RA, TO))
    return leaf_cloud(name, P, T, N, LL, LL * W, CU, RA, TO, mat, fold=0.25, rows=leaf_rows, cols=leaf_cols)


def core_blobs(name, centers, radii, mat, rng, subdiv=3):
    objs = []
    import bmesh
    for k, ((cx, cy, cz), (rx, ry, rz)) in enumerate(zip(centers, radii)):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
        for v in bm.verts:
            v.co.x *= rx
            v.co.y *= ry
            v.co.z *= rz
            v.co += Vector((cx, cy, cz))
        mesh = bpy.data.meshes.new('%s_%d' % (name, k))
        bm.to_mesh(mesh)
        bm.free()
        for p in mesh.polygons:
            p.use_smooth = True
        o = bpy.data.objects.new('%s_%d' % (name, k), mesh)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(mat)
        objs.append(o)
    return objs


# ----------------------------------------------------------------------------- understory builders
def unit(v):
    v = np.asarray(v, dtype=np.float32)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)


def fern_arrays(base, n_fronds, L, rng, arch=1.0, leaflets=16, spread=1.25, tone=0.5, lean=0.0):
    """Fronds arching in the picture plane (leaflets spread facing the camera)."""
    P, T, N, LL, W, CU, RA, TO = ([] for _ in range(8))
    bx, by, bz = base
    for f in range(n_fronds):
        a = ((f + 0.5) / n_fronds * 2 - 1) * spread + rng.r(-0.15, 0.15) + lean
        sgn = 1.0 if a >= 0 else -1.0
        Lf = L * rng.r(0.75, 1.1)
        dy = rng.r(-0.35, 0.2)
        def mid(t, a=a, Lf=Lf, dy=dy):
            hx = math.sin(a) * Lf * t * 0.9
            hz = Lf * arch * (1.55 * t - 1.1 * t * t) * (0.55 + 0.45 * math.cos(a))
            return np.array([bx + hx, by + dy * Lf * t, bz + hz], dtype=np.float32)
        for k in range(leaflets):
            t = 0.1 + 0.88 * k / (leaflets - 1)
            p = mid(t)
            tm = unit(mid(min(1.0, t + 0.03)) - mid(max(0.0, t - 0.03)))
            S = unit(np.cross(np.array([0, 1, 0], dtype=np.float32), tm))
            if S[2] < 0:
                S = -S
            for sg in (-1, 1):
                d = unit(S * sg + tm * 0.55 + np.array([0, -0.15, -0.2], dtype=np.float32))
                ln = Lf * (0.34 - 0.2 * t) * rng.r(0.9, 1.1)
                P.append(p)
                T.append(d)
                N.append(unit(np.array([0, -0.9, 0.45], dtype=np.float32)))
                LL.append(ln)
                W.append(ln * 0.34)
                CU.append(0.1)
                RA.append(rng.f())
                TO.append(min(1.0, max(0.0, tone + 0.25 * t + 0.1 * rng.f())))
    return [np.array(a, dtype=np.float32) for a in (P, T, N, LL, W, CU, RA, TO)]


def join_arrays(parts):
    return [np.concatenate([p[i] for p in parts]) for i in range(8)]


def cloud_from(name, arr, mat, rows=4, cols=2, fold=0.25, tip=0.8):
    P, T, N, LL, W, CU, RA, TO = arr
    return leaf_cloud(name, P, T, N, LL, W, CU, RA, TO, mat, fold=fold, rows=rows, cols=cols, tip=tip)


def tube_obj(name, pts, r0, r1, mat, sides=8, wobble=0.0, seed=0):
    pts = np.asarray(pts, dtype=np.float32)
    n = len(pts)
    tan = np.gradient(pts, axis=0)
    tan = unit(tan)
    ref = np.array([0, 1, 0], dtype=np.float32)
    verts = []
    prev = None
    rg = np.random.default_rng(seed)
    for i in range(n):
        t = i / max(1, n - 1)
        nn = np.cross(tan[i], ref) if prev is None else prev - tan[i] * (prev @ tan[i])
        if np.linalg.norm(nn) < 1e-4:
            nn = np.cross(tan[i], np.array([1, 0, 0], dtype=np.float32))
        nn = unit(nn)
        prev = nn
        bb = np.cross(tan[i], nn)
        r = r0 + (r1 - r0) * t
        for k in range(sides):
            a = 2 * math.pi * k / sides
            verts.append(pts[i] + (nn * math.cos(a) + bb * math.sin(a)) * r * (1 + wobble * (rg.random() - 0.5)))
    verts = np.array(verts, dtype=np.float32)
    idx = np.arange(n * sides).reshape(n, sides)
    nxt = np.roll(idx, -1, axis=1)
    faces = np.stack([idx[:-1], idx[1:], nxt[1:], nxt[:-1]], axis=-1).reshape(-1, 4)
    return mesh_obj(name, verts, faces, smooth=True, mat=mat)


def lathe_obj(name, profile, segs, mat, center=(0, 0, 0), flat=False, subsurf=1):
    prof = np.asarray(profile, dtype=np.float32)
    rings = []
    for (r, z) in prof:
        a = 2 * math.pi * np.arange(segs) / segs
        rings.append(np.stack([r * np.cos(a), r * np.sin(a), np.full(segs, z)], axis=1))
    verts = np.concatenate(rings)
    n = len(prof)
    idx = np.arange(n * segs).reshape(n, segs)
    nxt = np.roll(idx, -1, axis=1)
    faces = np.stack([idx[:-1], nxt[:-1], nxt[1:], idx[1:]], axis=-1).reshape(-1, 4)
    o = mesh_obj(name, verts, faces, smooth=True, mat=mat)
    o.location = tuple(center)
    if subsurf:
        C.add_modifier(o, 'SUBSURF', levels=subsurf, render_levels=subsurf)
    return o


def rock_obj(name, center, radii, mat, seed, subdiv=5, rough=0.35, flat_bottom=0.5):
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    rg = np.random.default_rng(seed)
    ph = rg.random(6) * 6.28
    for v in bm.verts:
        d = v.co.normalized()
        k = 1 + rough * (0.5 * math.sin(d.x * 2.1 + ph[0]) * math.cos(d.y * 1.7 + ph[1]) + 0.35 * math.sin(d.z * 3.1 + ph[2] + d.x * 2.0) + 0.2 * math.sin((d.x + d.y) * 5.3 + ph[3]))
        co = Vector((d.x * radii[0] * k, d.y * radii[1] * k, d.z * radii[2] * k))
        if co.z < 0:
            co.z *= (1 - flat_bottom)
        v.co = co
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    o.location = tuple(center)
    C.noise_displace(o, scale=0.35, strength=0.06 * radii[0], mid=0.5, depth=3)
    return o


def blob_mesh(name, centers, radii, mat, subdiv=2):
    """Many noisy ellipsoids merged into one mesh."""
    import bmesh
    bm = bmesh.new()
    for (cx, cy, cz), (rx, ry, rz) in zip(centers, radii):
        res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0, matrix=Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((rx, ry, rz, 1.0)))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    return o


def mushroom(name, base, R, H, stalk_h, cap_mat, stalk_mat, cone=0.0):
    bx, by, bz = base
    prof = [(R * 0.30, 0.0), (R * 0.2, stalk_h * 0.25), (R * 0.17, stalk_h * 0.6), (R * 0.2, stalk_h * 0.9), (R * 0.26, stalk_h)]
    st = lathe_obj(name + '_stalk', prof, 20, stalk_mat, center=(bx, by, bz), subsurf=1)
    cp = [(0.001, stalk_h - 0.03), (R * 0.4, stalk_h - R * 0.06), (R * 0.85, stalk_h - R * 0.03), (R, stalk_h + 0.0)]
    for k in range(1, 8):
        t = k / 7 * math.pi / 2
        cp.append((max(0.001, R * math.cos(t) * (1 - 0.2 * cone * math.sin(t))), stalk_h + H * math.sin(t) ** 0.85))
    cap = lathe_obj(name + '_cap', cp, 28, cap_mat, center=(bx, by, bz), subsurf=1)
    return st, cap


def vine(name, x, z_top, length, amp, seed, mat_stem, mat_leaf, rng, y=0.0, leaf_size=0.55, n_leaves=22, shadow=False):
    n = 30
    t = np.linspace(0, 1, n)
    pts = np.stack([x + amp * np.sin(t * 5.0 + seed) * (0.2 + 0.8 * t) + 0.1 * np.sin(t * 17), y + 0.05 * np.sin(t * 7), z_top - length * t], axis=1)
    so = tube_obj(name + '_stem', pts, 0.06, 0.025, mat_stem, sides=6)
    if shadow:
        so.visible_camera = False
    P, T, N, LL, W, CU, RA, TO = ([] for _ in range(8))
    for k in range(n_leaves):
        tt = (k + 0.7) / (n_leaves + 0.5)
        j = min(n - 1, int(tt * (n - 1)))
        sg = 1 if k % 2 else -1
        ls = leaf_size * (0.6 + 0.6 * math.sin(math.pi * min(1.0, tt * 1.15))) * rng.r(0.85, 1.2)
        P.append(pts[j])
        T.append(unit(np.array([sg * 0.9, -0.35, -0.3 - 0.4 * rng.f()], dtype=np.float32)))
        N.append(unit(np.array([0, -0.9, 0.6], dtype=np.float32)))
        LL.append(ls)
        W.append(ls * 0.7)
        CU.append(0.15)
        RA.append(rng.f())
        TO.append(0.35 + 0.4 * (1 - tt) + 0.15 * rng.f())
    return [np.array(a, dtype=np.float32) for a in (P, T, N, LL, W, CU, RA, TO)]


def ground_h(x, y, P, z0, y0, amp, slope=0.12):
    return z0 + slope * (y - y0) + amp * (0.55 * np.sin(2 * math.pi * 3 * x / P + 0.4) + 0.3 * np.sin(2 * math.pi * 7 * x / P + 1.3 + y * 0.07) + 0.15 * np.sin(2 * math.pi * 13 * x / P + 2.1))


def floor_mound(L, z0, y0, y1, amp, mat, nx=260, ny=40):
    """Periodic undulating ground (sum of sines whose periods divide the layer period)."""
    P, M = L.period, L.margin_m
    xs = np.linspace(-M - 6, P + M + 6, nx)
    ys = np.linspace(y0, y1, ny)
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    Z = ground_h(X, Y, P, z0, y0, amp)
    verts = np.stack([X, Y, Z], axis=-1).reshape(-1, 3)
    idx = np.arange(nx * ny).reshape(nx, ny)
    faces = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], axis=-1).reshape(-1, 4)
    floor = mesh_obj('floor', verts, faces, smooth=True, mat=mat)
    # dark skirt: a vertical sheet under the nearest edge down to the bottom of the picture (no transparent gap under the floor)
    zb = L.y_bottom - 4.0
    sv = np.concatenate([np.stack([xs, np.full(nx, y0), Z[:, 0]], axis=1), np.stack([xs, np.full(nx, y0), np.full(nx, zb)], axis=1)]).astype(np.float32)
    si = np.arange(nx - 1)
    sf = np.stack([si, si + 1, si + 1 + nx, si + nx], axis=1)
    skirt = mesh_obj('skirt', sv, sf, smooth=False, mat=plain_material('skirt', '#0a2326', 1.0))
    return floor


# ----------------------------------------------------------------------------- scene helpers
def wrap_list(items, P, M, half=lambda it: 3.0, K=1):
    """Expand (x, ...) items with their wrapped copies: returns (visible, shadow_only). See LayerScene.copies."""
    vis, sh = [], []
    for it in items:
        for k in range(-K, 2):
            x = it[0] + k * P
            h = half(it)
            v = x + h >= -M and x - h <= P + M
            if v:
                vis.append((x,) + tuple(it[1:]))
            elif k < 0 and x + h < -M:
                sh.append((x,) + tuple(it[1:]))
    return vis, sh


BACK_DIR = Vector((0.25, -0.75, -0.62)).normalized()


def lighting(L, key=5.0, rim=1.6, back=4.0, fog=0.006, fog_color='#ffe2a8', fill_top='#d6efd0', fill_bottom='#2c5a62', world=0.9, depth=(-10.0, 60.0)):
    C.sun_light('key', KEY_DIR, hexc('#ffd9a0')[:3], key, 3.0, volume=6.0)
    C.sun_light('rim', RIM_DIR, hexc('#8fd4ff')[:3], rim, 8.0, volume=2.0)
    C.sun_light('back', BACK_DIR, hexc('#ffe4a0')[:3], back, 6.0, volume=2.0)      # from behind the canopy: leaves glow (translucency)
    C.set_world(fill_top, fill_bottom, strength=world)



def canopy_clumps(rng, P, n, z_lo, z_hi, r_lo, r_hi, y_lo, y_hi, gap_x=None):
    """Canopy ceiling: columns of overlapping clumps hanging from z_hi with a ragged, periodic lower edge. Returns (x, y, z, r)."""
    out = []
    ph1, ph2, ph3 = rng.r(0, 6.28), rng.r(0, 6.28), rng.r(0, 6.28)
    uid = 0
    for i in range(n):
        x = (i + rng.r(0.15, 0.85)) / n * P
        edge = 0.5 + 0.5 * math.sin(2 * math.pi * 3 * x / P + ph1)
        edge = 0.55 * edge + 0.45 * (0.5 + 0.5 * math.sin(2 * math.pi * 7 * x / P + ph2))
        low = z_lo + 3.4 * edge                                      # lower boundary of the mass at this x (z_lo .. z_lo+3.4)
        z = z_hi
        while z > low - 0.5:
            r = rng.r(r_lo, r_hi)
            out.append((x + rng.r(-0.8, 0.8), rng.r(y_lo, y_hi), z, r, uid))
            uid += 1
            z -= r * rng.r(0.7, 1.1)
    return out


def ground_material(name, seed=0):
    nt = NT(name)
    tc = nt.n('ShaderNodeTexCoord')
    pc = nt.periodic(tc.outputs['Object'], PERIOD)
    n1 = nt.noise(nt.mapping(pc, scale=(0.8, 0.8, 0.8), loc=(seed, 0, 0)).outputs['Vector'], scale=1.8, detail=8, rough=0.6)
    col = nt.ramp([(0.0, '#0a2426'), (0.4, '#133d33'), (0.7, '#245a38'), (1.0, '#4f8a3f')], n1.outputs['Fac'])
    bump = nt.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.8
    bump.inputs['Distance'].default_value = 0.1
    nt.l(n1.outputs['Fac'], bump.inputs['Height'])
    p = principled(nt, col.outputs['Color'], rough=0.9)
    nt.l(bump.outputs['Normal'], p.inputs['Normal'])
    nt.l(p.outputs['BSDF'], nt.out.inputs['Surface'])
    return nt.mat


def shadow_only(*objs):
    for o in objs:
        if o is not None:
            o.visible_camera = False


def forest_layer(L, cfg, quality=1.0):
    """Generic lit forest layer: trunks (+buttress roots), a canopy ceiling, vines, a mossy hillside with dense understory.
    Everything is created at x-P, x, x+P (visible) plus shadow-only copies to the left, so lighting is exactly periodic."""
    rng = Rng(cfg['seed'])
    P, M = L.period, L.margin_m
    depth = cfg.get('depth', (-10.0, 60.0))
    L.K = cfg.get('K', 1)
    lighting(L, key=cfg.get('key', 6.0), rim=cfg.get('rim', 2.0), back=cfg.get('back', 4.0), fog=cfg.get('fog', 0.01), fog_color=cfg.get('fog_color', '#ffdca0'),
             world=cfg.get('world', 0.35), fill_top=cfg.get('fill_top', '#a6d4cc'), fill_bottom=cfg.get('fill_bottom', '#2a5a58'), depth=depth)
    barks = [bark_material('bark%d' % i, seed=3 + i * 5, moss_amt=cfg.get('moss', 1.0)) for i in range(3)]
    leaf = leaf_material('leaf_canopy', cfg.get('canopy_ramp', CANOPY_RAMP), sss=0.35, translucency=cfg.get('translucency', 0.45))
    fernm = leaf_material('leaf_fern', FERN_RAMP, sss=0.25, translucency=0.35, vein=0.12)
    vinem = leaf_material('leaf_vine', VINE_RAMP, sss=0.3, translucency=0.4)
    core = plain_material('core', cfg.get('core', '#0d3a3a'), 0.8)
    stem = plain_material('stem', '#3f6a38', 0.6)
    z0 = cfg.get('ground', -4.0)
    y0, y1 = cfg.get('floor_y', (2.0, 60.0))
    amp = cfg.get('amp', 0.8)
    slope = cfg.get('slope', 0.12)
    gm = ground_material('ground', cfg['seed'])
    floor_mound(L, z0 - 0.3, y0, y1, amp, gm)
    gh = lambda x, y: float(ground_h(x, y, P, z0, y0, amp, slope))
    uy = cfg.get('under_y', (3.0, 28.0))
    # trunks
    for (x, y, r, lean, seed) in cfg['trunks']:
        rg = Rng(seed)
        fins = [(rg.r(-3.1, 3.1), rg.r(1.8, 3.3) * cfg.get('buttress', 1.0), rg.r(3.5, 7.0), rg.r(0.3, 0.45)) for _ in range(6)]
        L.periodic(x, r + 6.0, lambda xx: make_trunk('trunk_%d_%d' % (seed, int(xx)), xx, y, gh(xx, y) - 0.5, seed, r, fins, lean, barks[seed % 3],
                                                       height=cfg.get('trunk_h', 32.0), seg=max(48, int(cfg.get('seg', 112) * quality))))
    # canopy: ceiling band with a ragged lower edge
    allc = []
    for (n, zlo, zhi, rlo, rhi, ylo, yhi) in cfg['canopy']:
        allc += canopy_clumps(rng, P, n, zlo, zhi, rlo, rhi, ylo, yhi)
    vis, shd = wrap_list(allc, P, M, half=lambda it: it[3] * 1.3, K=L.K)
    for group, is_vis in ((vis, True), (shd, False)):
        if not group:
            continue
        group.sort(key=lambda c: -c[1])
        centers = [(c[0], c[1], c[2]) for c in group]
        radii = [(c[3], c[3] * 0.62, c[3] * 0.8) for c in group]
        ids = [c[4] for c in group]
        o1 = blob_mesh('core', centers, [(r[0] * 0.78, r[1] * 0.78, r[2] * 0.78) for r in radii], core, subdiv=2)
        top = max(c[2] + c[3] for c in group)
        o2 = foliage('canopy_leaves', centers, radii, int(cfg.get('leaves', 380) * quality) if is_vis else int(cfg.get('leaves', 380) * quality * 0.5), cfg.get('leaf_len', 1.0), leaf, rng,
                     top=top, bottom=cfg.get('canopy_bottom', 8.0), leaf_w=0.72, tone_bias=cfg.get('tone_bias', 0.1), droop=0.35, ids=ids, base_seed=cfg['seed'])
        if not is_vis:
            shadow_only(o1, o2)
    # vines hanging from the canopy edge
    parts = {True: [], False: []}
    for k in range(cfg.get('vines', 0)):
        x = rng.r(0, P)
        zt = rng.r(cfg.get('vine_top', (13, 19))[0], cfg.get('vine_top', (13, 19))[1])
        ln = rng.r(*cfg.get('vine_len', (4, 10)))
        y = rng.r(2, 14)
        va, vl = rng.r(0.3, 0.7), rng.r(0.5, 0.8)
        for xx, vv in L.copies(x, 1.5):
            parts[vv].append(vine('vine%d_%d' % (k, int(xx)), xx, zt, ln, va, k * 3.1, stem, vinem, Rng(k * 17 + 5), y=y, leaf_size=vl, shadow=not vv))
    for vv, pl in parts.items():
        if pl:
            o = cloud_from('vine_leaves', join_arrays(pl), vinem, rows=3, cols=2, fold=0.2)
            if not vv:
                shadow_only(o)
    # ferns spread over the hillside at several depths
    fparts = {True: [], False: []}
    for k in range(cfg.get('ferns', 0)):
        x = rng.r(0, P)
        y = rng.r(*uy)
        nf, fl_, fa, ft = rng.pick([9, 11, 13]), rng.r(1.8, 3.4), rng.r(0.8, 1.2), rng.r(0.4, 0.7)
        for xx, vv in L.copies(x, 3.0):
            fparts[vv].append(fern_arrays((xx, y, gh(xx, y) - 0.1), nf, fl_, Rng(k * 5 + 1), arch=fa, tone=ft))
    for vv, pl in fparts.items():
        if pl:
            o = cloud_from('ferns', join_arrays(pl), fernm, rows=3, cols=2)
            if not vv:
                shadow_only(o)
    # bushes: leaf blobs on the hillside
    bgroups = {True: ([], [], []), False: ([], [], [])}
    for k in range(cfg.get('bushes', 0)):
        x = rng.r(0, P)
        r = rng.r(1.0, 2.0)
        y = rng.r(*uy)
        for xx, vv in L.copies(x, r * 1.5):
            bgroups[vv][0].append((xx, y, gh(xx, y) + r * 0.45))
            bgroups[vv][1].append((r * 1.25, r * 0.8, r * 0.75))
            bgroups[vv][2].append(k)
    for vv, (bc, br, bid) in bgroups.items():
        if bc:
            o1 = blob_mesh('bush_core', bc, [(a * 0.8, b * 0.8, c * 0.8) for a, b, c in br], core, subdiv=2)
            o2 = foliage('bush_leaves', bc, br, int(120 * quality), 0.7, leaf, rng, top=z0 + 6, bottom=z0, leaf_w=0.7, tone_bias=0.1, droop=0.5, ids=bid, base_seed=cfg['seed'] + 5)
            if not vv:
                shadow_only(o1, o2)
    if cfg.get('flowers', 0):
        flower_patches(L, cfg['flowers'], rng, gh, uy)
    rm = [rock_material('rock%d' % i, seed=i * 4 + 1) for i in range(2)]
    for k in range(cfg.get('rocks', 0)):
        x = rng.r(0, P)
        r = rng.r(0.9, 2.2)
        y = rng.r(*uy)
        for xx, vv in L.copies(x, r * 2):
            L.mark(rock_obj('rock%d_%d' % (k, int(xx)), (xx, y, gh(xx, y) + r * 0.25), (r * 1.3, r * 0.9, r * 0.8), rm[k % 2], seed=k * 3 + 1, subdiv=4), vv)
    capw = cap_material('cap_warm', '#e0693d', '#fff0c8', '#ffcf8a', 3.0)
    capc = cap_material('cap_cyan', '#2b8aa0', '#d8fff4', '#7ff2e6', 3.0)
    stalkm = plain_material('stalk', '#e8d9b0', 0.5, sss=0.4)
    for k in range(cfg.get('mush', 0)):
        x = rng.r(0, P)
        y = rng.r(uy[0], uy[0] + (uy[1] - uy[0]) * 0.5)
        R = rng.r(0.25, 0.6)
        sh_ = rng.r(1.2, 2.2)
        warm = k % 2 == 0
        for xx, vv in L.copies(x, 1.5):
            if not vv:
                continue
            gz = gh(xx, y)
            for ob in mushroom('mush%d_%d' % (k, int(xx)), (xx, y, gz), R, R * 0.6, R * sh_, capw if warm else capc, stalkm, cone=0.0 if warm else 1.0):
                L.mark(ob, vv)
            C.point_light('mglow%d_%d' % (k, int(xx)), (xx, y - 1.0, gz + R * 1.5), hexc('#ffb866' if warm else '#7ff2e6')[:3], 300 * R, 0.3)


def flower_patches(L, n, rng, gh, uy, z_min=0.0, mat_stem=None):
    """Bright flower heads (5-6 petals each) on slim stems standing on the hillside."""
    P, M = L.period, L.margin_m
    petal = leaf_material('petal', [(0.0, '#d94a62'), (0.4, '#ff7f7a'), (0.75, '#ffc8a0'), (1.0, '#fff2c8')], sss=0.4, translucency=0.5, vein=0.05)
    stem_m = mat_stem or plain_material('fstem', '#3f7a3a', 0.6)
    P_, T_, N_, L_, W_, C_, R_, O_ = ([] for _ in range(8))
    for k in range(n):
        x = rng.r(0, P)
        y = rng.r(*uy)
        h = rng.r(0.9, 1.8)
        fr = rng.f()
        for xx, vv in L.copies(x, 1.0):
            if vv:
                gz = gh(xx, y)
                pts = np.array([[xx, y, gz], [xx + 0.05, y, gz + h * 0.5], [xx - 0.04, y, gz + h * 0.85], [xx + 0.06, y, gz + h]], dtype=np.float32)
                tube_obj('fl_stem_%d_%d' % (k, int(xx)), pts, 0.025, 0.018, stem_m, sides=5)
                top = pts[-1]
                nper = 6
                for q in range(nper):
                    a = 2 * math.pi * q / nper + k
                    P_.append(top)
                    T_.append(unit(np.array([math.cos(a), -0.35, math.sin(a)], dtype=np.float32)))
                    N_.append(unit(np.array([0, -1, 0.15], dtype=np.float32)))
                    L_.append(0.3)
                    W_.append(0.22)
                    C_.append(0.1)
                    R_.append((fr * 7.3 + q * 0.37) % 1.0)
                    O_.append(0.3 + 0.7 * ((fr * 3.1 + q * 0.19) % 1.0))
    if P_:
        leaf_cloud('flowers', *[np.array(a, dtype=np.float32) for a in (P_, T_, N_, L_, W_, C_, R_, O_)], petal, fold=0.12, rows=3, cols=2, tip=1.3)


CFG_MID = dict(seed=1101, key=7.5, rim=2.4, back=5.0, fog=0.004, world=1.4,
               trunks=[(3.5, 14, 1.9, 0.5, 11), (14.0, 22, 1.5, -0.6, 23), (24.5, 12, 2.2, 0.4, 37), (35.0, 24, 1.6, -0.5, 49), (43.5, 16, 1.8, 0.7, 61)],
               canopy=[(26, 10.0, 22.0, 2.2, 3.4, 3.0, 20.0)], vine_top=(10.5, 13.0), vine_len=(3.5, 6.5), canopy_bottom=9.0,
               vines=10, ferns=44, bushes=20, rocks=6, mush=6, flowers=8, leaves=300, ground=-1.2, slope=0.08, amp=0.5, under_y=(3.0, 26.0), depth=(-10.0, 34.0), K=1)

CFG_NEAR = dict(seed=4401, key=7.5, rim=2.4, back=5.0, fog=0.003, world=1.0, buttress=1.35, moss=1.1,
                trunks=[(6.0, 7, 2.6, 0.5, 71), (22.0, 9, 3.1, -0.6, 83), (38.5, 6, 2.4, 0.5, 97)],
                canopy=[(20, 9.0, 21.0, 2.6, 3.9, 1.0, 12.0)], vines=14, ferns=34, bushes=14, rocks=5, mush=5, flowers=10, leaves=380, leaf_len=1.15, canopy_bottom=8.0,
                ground=-1.6, slope=0.05, amp=0.4, under_y=(1.0, 9.0), floor_y=(0.0, 30.0), vine_top=(9.5, 12.5), vine_len=(3.0, 6.5), depth=(-10.0, 20.0), K=1)

CFG_MIDFAR = dict(seed=3301, key=7.0, rim=2.4, back=5.0, fog=0.004, world=1.0, fog_color='#ffe6b0', moss=0.8,
                  trunks=[(4, 46, 1.2, 0.4, 111), (12, 40, 1.0, -0.5, 123), (21, 52, 1.3, 0.3, 137), (30, 44, 1.1, -0.3, 149), (38, 50, 1.25, 0.5, 161), (45, 42, 1.0, -0.4, 173)],
                  canopy=[(30, 11.0, 22.0, 2.2, 3.6, 30.0, 60.0)], vine_top=(11.5, 14), vine_len=(3.0, 6.0), vines=6, ferns=10, bushes=22, rocks=0, mush=0, flowers=0, leaves=200, leaf_len=1.0,
                  canopy_bottom=10.0, ground=0.4, slope=0.05, amp=1.0, under_y=(30.0, 56.0), floor_y=(20.0, 90.0), seg=80, depth=(-10.0, 70.0), K=2)

CFG_FAR = dict(seed=2201, key=6.5, rim=2.4, back=5.0, fog=0.0025, world=1.0, fog_color='#cfe9e0', moss=0.7, seg=64, trunk_h=44.0,
               trunks=[(2, 100, 0.8, 0.3, 211), (8, 118, 0.6, -0.3, 223), (14, 96, 0.9, 0.4, 227), (20, 124, 0.7, -0.4, 239), (27, 104, 0.85, 0.3, 241),
                       (33, 120, 0.65, -0.2, 251), (39, 98, 0.9, 0.4, 257), (45, 112, 0.7, -0.3, 263)],
               canopy=[(26, 12.0, 24.0, 2.8, 4.4, 70.0, 130.0)], vines=0, ferns=0, bushes=26, rocks=0, mush=0, flowers=0, leaves=130, leaf_len=1.2, canopy_bottom=11.0,
               ground=1.5, slope=0.04, amp=1.6, under_y=(70.0, 125.0), floor_y=(50.0, 160.0), depth=(-10.0, 150.0), K=3)


def build_mid(L, quality=1.0):
    forest_layer(L, CFG_MID, quality)


def build_near(L, quality=1.0):
    forest_layer(L, CFG_NEAR, quality)


def build_midfar(L, quality=1.0):
    forest_layer(L, CFG_MIDFAR, quality)


def build_far(L, quality=1.0):
    forest_layer(L, CFG_FAR, quality)


# ----------------------------------------------------------------------------- sky (numpy, periodic)
def sky_array(L):
    h, w = L.final_h, L.final_w
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    u = np.linspace(0, 1, w, endpoint=False, dtype=np.float32)[None, :]
    y = L.y_bottom + v * L.height                       # world metres
    def ramp_y(stops):
        ys = [s[0] for s in stops]
        cols = np.array([C.hexc(s[1])[:3] for s in stops], dtype=np.float32)
        out = np.zeros((h, 1, 3), dtype=np.float32)
        for ch in range(3):
            out[:, 0, ch] = np.interp(y[:, 0], ys, cols[:, ch])
        return out
    # work in linear-ish display values directly (painted sky): gradient from teal mist to luminous gold to jade
    base = ramp_y([(-10, '#17504f'), (-3, '#2f847c'), (2, '#5fb3a0'), (6, '#bcd9a4'), (9.5, '#f1d894'), (13, '#b8c46e'), (17, '#2c7e72'), (20, '#0f4b52')])
    n1 = C.pnoise((h, w), 6, 4, 11, 5)
    n2 = C.pnoise((h, w), 14, 8, 23, 4)
    glow = np.zeros((h, w), dtype=np.float32)
    for cu in (0.25, 0.75):
        du = np.minimum(np.abs(u - cu), 1 - np.abs(u - cu)) * L.period
        glow += np.exp(-((du / 11.0) ** 2 + ((y - 7.5) / 6.5) ** 2))
    glow = np.clip(glow, 0, 1.2)[..., None]
    col = base + glow * np.array([1.0, 0.82, 0.42], dtype=np.float32) * 0.22
    col = col * (0.86 + 0.28 * n1[..., None]) + (n2[..., None] - 0.5) * 0.06 * np.array([1.0, 0.9, 0.6], dtype=np.float32)
    # slanted light bands from the openings (periodic)
    rays = np.zeros((h, w), dtype=np.float32)
    for k in range(7):
        cu = (k + 0.37) / 7
        slant = (y - 7.5) * 0.45 / L.period
        d = (u - cu - slant + 0.5) % 1.0 - 0.5
        rays += np.exp(-((d * L.period / (0.9 + 0.5 * ((k * 5) % 3))) ** 2)) * (0.5 + 0.5 * n2) * 0.5
    col += (rays * sstep_np(-4, 4, y) * (1 - sstep_np(13, 19, y)))[..., None] * np.array([0.5, 0.42, 0.2], dtype=np.float32) * 0.45
    # leafy canopy rim at the very top (dark teal-green silhouettes with a warm lit edge)
    lm = C.pnoise((h, w), 9, 6, 31, 5)
    cover = np.clip((lm - 0.38) * 6 + (y - 15.0) * 0.5, 0, 1)[..., None] * (sstep_np(13.0, 17.5, y))[..., None]
    leafc = np.array(C.hexc('#0c4a46')[:3], dtype=np.float32) * (0.8 + 0.5 * C.pnoise((h, w), 20, 10, 37, 3)[..., None])
    rim = np.clip(1 - np.abs(cover - 0.5) * 2.0, 0, 1) * 0.35 * np.array([1.0, 0.85, 0.4], dtype=np.float32)
    col = col * (1 - cover) + (leafc + rim) * cover
    col = np.clip(col, 0, 1)
    out = np.concatenate([col, np.ones((h, w, 1), dtype=np.float32)], axis=-1)
    return out


def sstep_np(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def build_sky(L, quality=1.0):
    L.sky_arr = sky_array(L)


# ----------------------------------------------------------------------------- light shafts + motes (offline ray-marched, periodic)
SHAFT_DIR2 = np.array([0.52, -0.854], dtype=np.float32)       # light travel direction in (x, z)


def shaft_array(L, seed=5501):
    """Sun shafts as ray-marched slabs: each shaft is a slanted slab of fog (soft edges, widening and fading with distance from its
    gap in the canopy, streaked by noise) summed additively, all wrapped in X so the layer is exactly periodic; plus pollen motes."""
    h, w = L.final_h, L.final_w
    ppm = w / L.period
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None]        # Blender image order: row 0 is the BOTTOM
    u = np.linspace(0, 1, w, endpoint=False, dtype=np.float32)[None, :]
    Z = L.y_bottom + v * L.height
    X = u * L.period
    rng = Rng(seed)
    d = np.array([0.52, -0.854], dtype=np.float32)
    nrm = np.array([0.854, 0.52], dtype=np.float32)
    inten = np.zeros((h, w), dtype=np.float32)
    n1 = C.pnoise((h, w), 30, 18, 77, 4)
    n2 = C.pnoise((h, w), 70, 40, 91, 3)
    nb = 10
    for i in range(nb):
        x0 = (i + rng.r(0.1, 0.9)) / nb * L.period
        z0 = rng.r(13.0, 22.0)
        w0 = rng.r(0.5, 1.5)
        ln = rng.r(14.0, 28.0)
        bright = rng.r(0.5, 1.0)
        for k in (-1, 0, 1):
            rx, rz = X - (x0 + k * L.period), Z - z0
            sdist = rx * d[0] + rz * d[1]
            perp = rx * nrm[0] + rz * nrm[1]
            width = w0 + 0.11 * np.maximum(sdist, 0)
            edge = np.exp(-np.abs(perp / width) ** 3.0)
            along = C.sstep(0.0, 3.0, sdist) * (1 - C.sstep(0.35 * ln, ln, sdist))
            streak = 0.55 + 0.9 * C.sstep(0.25, 0.75, np.abs(np.sin(perp * 1.9 / width * 2.0 + i)) * 0.5 + 0.5 * n1)
            inten += bright * edge * along * streak
    # slow dappled breathing through the whole fog bank
    vol = (0.6 + 0.8 * n2)
    ground_fade = C.sstep(-9.0, 1.0, Z)
    inten = np.clip(inten * vol * ground_fade * 0.30, 0, 1)
    inten = C.blur_x_wrap(inten, max(1, int(0.05 * ppm)))
    rgb = np.zeros((h, w, 3), dtype=np.float32)
    rgb[..., 0] = 1.0
    rgb[..., 1] = 0.86 + 0.1 * (1 - inten)
    rgb[..., 2] = 0.50 + 0.3 * (1 - inten)
    # pollen / dust motes: soft discs of many sizes, wrapped in X; bigger ones are bokeh-like
    ys, xs = np.mgrid[0:h, 0:w]
    motes = np.zeros((h, w), dtype=np.float32)
    mr = Rng(seed + 9)
    for i in range(int(260 * (w / 1920.0) ** 0 )):
        cx, cy = mr.r(0, w), mr.r(0, h)
        rad = mr.r(1.2, 4.2) * (ppm / 40.0) * (1.0 + 2.2 * (mr.f() ** 6))
        br = mr.r(0.35, 1.0)
        x0, x1 = int(cx - rad * 3), int(cx + rad * 3) + 1
        y0, y1 = max(0, int(cy - rad * 3)), min(h, int(cy + rad * 3) + 1)
        if y1 <= y0:
            continue
        xx = (np.arange(x0, x1) % w)
        gx = np.arange(x0, x1) - cx
        gy = np.arange(y0, y1) - cy
        d2 = (gx[None, :] ** 2 + gy[:, None] ** 2) / (rad * rad)
        disc = np.exp(-d2 * 1.8) * br if rad < 3.0 else np.clip(1.4 - d2, 0, 1) * br * 0.35
        motes[y0:y1][:, xx] = np.maximum(motes[y0:y1][:, xx], disc)
    motes *= (0.35 + 0.65 * C.sstep(-8.0, 4.0, Z))
    motes = np.where(motes > 0, motes, 0)
    a = np.clip(inten + motes * 0.85, 0, 1)
    rgb[..., :] = np.where((motes > inten)[..., None], np.array([1.0, 0.95, 0.72], dtype=np.float32), rgb)
    return np.concatenate([rgb, a[..., None]], axis=-1).astype(np.float32)


# ----------------------------------------------------------------------------- foreground accent (leaves hugging the top edge)
def build_fg(L, quality=1.0):
    rng = Rng(6601)
    P, M = L.period, L.margin_m
    C.sun_light('key', KEY_DIR, hexc('#ffd8a0')[:3], 7.0, 3.0)
    C.sun_light('rim', RIM_DIR, hexc('#8fd4ff')[:3], 4.0, 8.0)
    C.set_world('#cfe6d0', '#2a5560', strength=0.5)
    leaf = leaf_material('leaf_fg', [(0.0, '#06282c'), (0.35, '#0f4f3c'), (0.7, '#2f8044'), (1.0, '#8cc65a')], sss=0.3, translucency=0.5)
    top_z = L.y_bottom + L.height
    # dark leaf masses just above the top edge with long drooping leaves
    cl = []
    for i in range(14):
        x = (i + rng.r(0.1, 0.9)) / 14 * P
        cl.append((x, 0.0, top_z + rng.r(0.0, 0.8) - rng.r(0, 1.2), rng.r(1.6, 2.6), i))
    v_, s_ = wrap_list(cl, P, M, half=lambda it: it[3] * 1.4, K=1)
    wl = v_ + s_
    centers = [(c[0], c[1], c[2]) for c in wl]
    radii = [(c[3], c[3] * 0.5, c[3] * 0.7) for c in wl]
    blob_mesh('fg_core', centers, [(r[0] * 0.8, r[1] * 0.8, r[2] * 0.8) for r in radii], plain_material('fgcore', '#07302f', 0.8), subdiv=2)
    foliage('fg_leaves', centers, radii, 150, 1.4, leaf, rng, top=top_z + 2, bottom=top_z - 3, leaf_w=0.7, tone_bias=-0.1, droop=0.7, ragged=0.45, ids=[c[4] for c in wl], base_seed=6601)
    # a few long hanging fern-like strands
    parts = []
    for k in range(9):
        x = rng.r(0, P)
        vl_, vy_, vs_ = rng.r(1.6, 3.4), rng.r(-1, 1), rng.r(0.7, 1.1)
        for xx, vv in L.copies(x, 2.0):
            if vv:
                parts.append(vine('fgv%d_%d' % (k, int(xx)), xx, top_z - 0.5, vl_, 0.25, k * 2.3, plain_material('fgstem', '#1c4a30', 0.6),
                                  leaf, Rng(k + 3), y=vy_, leaf_size=vs_, n_leaves=10))
    if parts:
        cloud_from('fg_vine_leaves', join_arrays(parts), leaf, rows=3, cols=2)


# ----------------------------------------------------------------------------- main
POST = {
    'far':    dict(blur=3.5, kuwahara=5, bloom=0.15, sat=0.85, haze=((0.50, 0.76, 0.74), 0.42), calm=(0.0, 8.0, 0.45)),
    'midfar': dict(blur=2.0, kuwahara=5, bloom=0.2, sat=0.95, haze=((0.50, 0.76, 0.70), 0.26), calm=(-1.0, 8.0, 0.55, 2.5, 0.6, 0.04)),
    'mid':    dict(blur=0.7, kuwahara=4, bloom=0.35, sat=1.1, haze=((0.46, 0.72, 0.66), 0.07), calm=(-2.0, 7.5, 0.55, 2.5, 0.6, 0.06)),
    'near':   dict(blur=0.0, kuwahara=4, bloom=0.35, sat=1.1, haze=((0.40, 0.66, 0.60), 0.06), calm=(-2.0, 7.0, 0.55, 2.2, 0.5, 0.05)),
    'light':  dict(blur=2.0, kuwahara=0, bloom=0.9, sat=1.0, haze=None, calm=None),
    'fg':     dict(blur=3.5, kuwahara=4, bloom=0.25, sat=1.05, haze=None, calm=None),
}


def make_scene(name, opts):
    d = LAYERS[name]
    return C.LayerScene(THEME, name, PERIOD, d['ppm'], d['height'], d['yb'], margin_m=4.0, scale=opts['scale'], samples=opts['samples'],
                        engine='CYCLES' if (opts['engine'] == 'cycles' or d.get('engine') == 'cycles') else 'EEVEE', transparent=not d.get('opaque'))


def out_path(name, opts):
    if opts['preview']:
        os.makedirs(C.TMP, exist_ok=True)
        return os.path.join(C.TMP, 'prev_%s_%s.png' % (THEME, name))
    os.makedirs(OUT, exist_ok=True)
    return os.path.join(OUT, 'bd_%s.webp' % name)


def render_layer(name, opts):
    L = make_scene(name, opts)
    if name not in ('light',):
        globals()['build_' + name](L, opts['quality'])
    if name == 'sky':
        arr = L.sky_arr
        C.write_image(arr, os.path.join(C.TMP, 'crop_%s_sky.png' % THEME), alpha=True)
        C.write_image(arr, out_path(name, opts), alpha=False)
        print('RENDERED sky %dx%d' % (L.final_w, L.final_h))
        return arr
    if name == 'light':
        arr = shaft_array(L)
        C.write_image(arr, os.path.join(C.TMP, 'crop_%s_light.png' % THEME), alpha=True)
        pv = arr.copy()
        pv[..., :3] = pv[..., :3] * pv[..., 3:4]
        pv[..., 3] = 1.0
        C.write_image(pv if opts['preview'] else arr, out_path(name, opts), alpha=not opts['preview'])
        print('RENDERED light %dx%d' % (L.final_w, L.final_h))
        return arr
    p = POST[name]
    L.post(kuwahara=p['kuwahara'], bloom=p['bloom'], bloom_thr=0.85, sat=p['sat'], blur=p['blur'],
           gain=(1.12, 1.02, 0.86) if name not in ('light',) else None, lift=(0.97, 1.0, 1.04) if name not in ('light',) else None,
           contrast=0.14 if name in ('mid', 'near') else 0.05)
    if name == 'light':
        L.transparent_preview = False
    return L.render(out_path(name, opts), quality=88, haze=p['haze'], calm=p.get('calm'))


if __name__ == '__main__':
    opts = C.apply_cli(dict(scale=0.4, engine='eevee', samples=32, preview=True, quality=1.0, sheet=False))
    t0 = time.time()
    names = opts['layers'] or list(LAYERS)
    for name in names:
        if name == 'sheet':
            continue
        arr = render_layer(name, opts)
        print('SEAM', name, C.seam_error(arr))
    if opts['sheet'] or 'sheet' in opts['layers']:
        final = not opts['preview']
        imgs = C.load_layer_images(THEME, LAYERS, opts['scale'], final)
        C.write_backdrop_json(THEME, PERIOD, HEIGHT, 80, REF_CAM_Y, LAYERS, OUT)
        os.makedirs(OUT, exist_ok=True)
        C.make_sheet(THEME, LAYERS, imgs, os.path.join(OUT if final else C.TMP, '_sheet.png'))
        eff = {k: (a, p_) for k, (a, p_) in imgs.items()}
        for i, (cx, cy) in enumerate(((14.0, 3.4), (71.0, 6.5))):
            C.mock_scene(THEME, LAYERS, eff, PERIOD, cx, cy, REF_CAM_Y, os.path.join(OUT if final else C.TMP, '_mock%d.png' % (i + 1)),
                         ground=((0.16, 0.12, 0.09), (0.35, 0.6, 0.2)))
    print('TOTAL', round(time.time() - t0, 1))
