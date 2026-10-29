"""tr_common2.py - shared toolbox of tr_marees.py / tr_orage.py (Journey Next "Echos" TERRAIN PICTURES).

Terrain pictures are RENDERS: every ground / ledge / plank picture is modelled at real scale in Blender (1 BU = 1 m) as
relief geometry seen from the front by an orthographic camera:
  * a dense heightfield mesh (1 cm grid, up to ~1 M vertices) that carries the large forms: masonry courses, moss lips,
    strata, cracks, pitting.  Built with numpy, one vertex per grid point, with per-vertex colour / roughness / metal /
    emission / coverage attributes.  The coverage attribute is a continuous signed field whose zero set is the silhouette
    (the shader thresholds it, so edges are smooth although the grid is 1 cm).
  * hundreds of instanced real details (barnacles, shells, rivets, rope, crystals, blades, planks...) merged into a few
    meshes by the `Parts` builder.
  * Cycles (Metal GPU) with sun + rim + world gradient, then a compositor chain: Kuwahara painterly filter, glare, grade.
Tiling: every field is a function of the x coordinate modulo the tile period, so the margins rendered around the picture are
consistent with the opposite edge, and the `seam` weight (0 near the joints, 1 inside) lets variants A/B/C share exactly the
same content near their left/right edges: any `mid` follows any other `mid`.  Pictures are rendered with a margin (so that
blur kernels, AO, glare see the neighbours) and the margin is cropped afterwards.
Blender axes: +X = game +X, +Z = up, -Y = toward the camera (the camera looks along +Y).
"""
import math
import os
import sys
import json
import time

import numpy as np
import bpy
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
IMG_ROOT = os.path.join(ROOT, 'wwwroot', 'img', 'journey-next')
PXM = 128                      # final pixels per metre
SCRATCH = '/private/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/trB'


# ----------------------------------------------------------------------------------------------------------------------
# colour helpers
# ----------------------------------------------------------------------------------------------------------------------
def hx(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def to_lin(c):
    c = np.asarray(c, dtype=np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(c):
    c = np.clip(np.asarray(c, dtype=np.float32), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055).astype(np.float32)


def rgb_lerp(a, b, t):
    """a, b: (3,) or (...,3) colours; t: (...) -> (...,3)."""
    t = np.asarray(t, dtype=np.float32)[..., None]
    return a * (1 - t) + b * t


def ramp(stops, t):
    """stops [(pos, rgb)] sorted; t array -> (...,3)."""
    t = np.asarray(t, dtype=np.float32)
    out = np.zeros(t.shape + (3,), np.float32)
    ps = [s[0] for s in stops]
    cs = [np.asarray(s[1], np.float32) for s in stops]
    tc = np.clip(t, ps[0], ps[-1])
    for i in range(3):
        out[..., i] = np.interp(tc, ps, [c[i] for c in cs])
    return out


def ss(a, b, x):
    """smoothstep"""
    t = np.clip((np.asarray(x, dtype=np.float32) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def clamp01(x):
    return np.clip(x, 0.0, 1.0)


# ----------------------------------------------------------------------------------------------------------------------
# numpy noise.  All of them accept `per` (period in metres along x) so that fields tile seamlessly.
# ----------------------------------------------------------------------------------------------------------------------
def _hash(ix, iz, seed):
    sd = seed if np.isscalar(seed) else np.asarray(seed, np.int64)
    h = (ix.astype(np.int64) * 374761393 + iz.astype(np.int64) * 668265263 + sd * 2246822519) & 0xFFFFFFFF
    h = (h ^ (h >> 13)) & 0xFFFFFFFF
    h = (h * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return ((h & 0xFFFF).astype(np.float32)) * np.float32(1.0 / 65535.0)


def vnoise(X, Z, cx, cz, seed=0, per=None):
    """Value noise in [0,1]; cell size cx x cz metres.  per: period along x in metres (cells rounded to an integer count)."""
    if per:
        n = max(1, int(round(per / cx)))
        u = X * np.float32(n / per)
    else:
        n = 0
        u = X / np.float32(cx)
    v = Z / np.float32(cz)
    iu = np.floor(u)
    iv = np.floor(v)
    fu = (u - iu).astype(np.float32)
    fv = (v - iv).astype(np.float32)
    iu = iu.astype(np.int64)
    iv = iv.astype(np.int64)
    fu = fu * fu * fu * (fu * (fu * 6 - 15) + 10)
    fv = fv * fv * fv * (fv * (fv * 6 - 15) + 10)
    i0 = iu % n if n else iu
    i1 = (iu + 1) % n if n else iu + 1
    a = _hash(i0, iv, seed)
    b = _hash(i1, iv, seed)
    c = _hash(i0, iv + 1, seed)
    d = _hash(i1, iv + 1, seed)
    return (a + (b - a) * fu) + ((c + (d - c) * fu) - (a + (b - a) * fu)) * fv


def fbm(X, Z, cx, cz, seed=0, oct=4, per=None, gain=0.5):
    tot = 0.0
    amp = 1.0
    norm = 0.0
    n0 = int(round(per / cx)) if per else 0
    for o in range(oct):
        if per:
            n = n0 * (2 ** o)
            tot = tot + amp * vnoise(X, Z, per / n, cz / (2 ** o), seed + 31 * o, per)
        else:
            tot = tot + amp * vnoise(X, Z, cx / (2 ** o), cz / (2 ** o), seed + 31 * o)
        norm += amp
        amp *= gain
    return tot / norm


def ridged(X, Z, cx, cz, seed=0, oct=3, per=None):
    f = fbm(X, Z, cx, cz, seed, oct, per)
    return 1.0 - np.abs(f * 2 - 1)


def worley(X, Z, cell, seed=0, per=None, jitter=0.9):
    """Cellular noise: returns F1, F2 (metres), id (0..1 hash of the nearest cell).  per: period along x (cells rounded)."""
    n = max(1, int(round(per / cell))) if per else 0
    cs = per / n if per else cell
    u = X / np.float32(cs)
    v = Z / np.float32(cell)
    iu = np.floor(u).astype(np.int64)
    iv = np.floor(v).astype(np.int64)
    fu = u - iu
    fv = v - iv
    f1 = np.full(X.shape, 9.0, np.float32)
    f2 = np.full(X.shape, 9.0, np.float32)
    ident = np.zeros(X.shape, np.float32)
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            ci = iu + di
            cj = iv + dj
            ch = ci % n if n else ci
            px = di + 0.5 + (_hash(ch, cj, seed) - 0.5) * jitter
            pz = dj + 0.5 + (_hash(ch, cj, seed + 77) - 0.5) * jitter
            d = np.sqrt(((fu - px) * (cs / cell)) ** 2 + (fv - pz) ** 2)
            closer = d < f1
            ident = np.where(closer, _hash(ch, cj, seed + 191), ident)
            f2 = np.where(closer, f1, np.minimum(f2, d))
            f1 = np.where(closer, d, f1)
    return f1 * cell, f2 * cell, ident


def warp(X, Z, amp, cx, cz, seed, per=None, oct=2):
    """Domain-warped coordinates (periodic safe)."""
    dx = (fbm(X, Z, cx, cz, seed, oct, per) - 0.5) * 2 * amp
    dz = (fbm(X, Z, cx, cz, seed + 5, oct, per) - 0.5) * 2 * amp
    return X + dx, Z + dz


def rng_of(*a):
    return np.random.default_rng(abs(hash(a)) % (2 ** 31) if False else int(sum((i + 1) * 7919 * (v if isinstance(v, int) else sum(map(ord, str(v)))) for i, v in enumerate(a))) % (2 ** 31))


# ----------------------------------------------------------------------------------------------------------------------
# canvas = one picture
# ----------------------------------------------------------------------------------------------------------------------
class Canvas:
    """world rect of one picture.  Picture x in [0, width]; z in [top - height, top] (z = 0 is the walking line, `top` is the
    distance from the picture's top edge to the line).  Fields are evaluated on a grid that extends `margin` metres to the left
    and to the right of the picture; `per` is the periodic length (the width for a mid; mids use the same period)."""

    def __init__(self, name, width, height, top, margin=0.5, dx=0.01, per=None, ss=2, xoff=0.0):
        self.name, self.width, self.height, self.top = name, width, height, top
        self.margin, self.dx, self.per, self.ss = margin, dx, per, ss
        self.xoff = xoff                 # mid-frame x of the picture's left edge (caps: -width; mids: 0)
        self.nx = int(round((width + 2 * margin) / dx)) + 1
        self.nz = int(round(height / dx)) + 1
        self.xs = (np.arange(self.nx, dtype=np.float32) * dx - margin).astype(np.float32)      # picture x
        self.zs = (top - np.arange(self.nz, dtype=np.float32) * dx).astype(np.float32)         # descending
        self.X, self.Z = np.meshgrid(self.xs, self.zs)           # (nz, nx)
        self.U = (self.X + xoff).astype(np.float32)               # mid frame x (periodic coordinate)

    def px_size(self):
        return int(round(self.width * PXM)), int(round(self.height * PXM))


# ----------------------------------------------------------------------------------------------------------------------
# mesh builders
# ----------------------------------------------------------------------------------------------------------------------
def _new_obj(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_attrs(mesh, cols=None, attrs=None):
    if cols is not None:
        ca = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        c = np.asarray(cols, np.float32)
        if c.shape[-1] == 3:
            c = np.concatenate([c, np.ones(c.shape[:-1] + (1,), np.float32)], axis=-1)
        ca.data.foreach_set('color', np.ascontiguousarray(c.reshape(-1)))
    for k, v in (attrs or {}).items():
        a = mesh.attributes.new(k, 'FLOAT', 'POINT')
        a.data.foreach_set('value', np.ascontiguousarray(np.asarray(v, np.float32).reshape(-1)))


def field_mesh(name, cv, H, cols, attrs, cov, mat, y_bias=0.0, cull=0.03):
    """Heightfield mesh.  H (nz,nx): metres toward the camera.  cols (nz,nx,3) LINEAR colours.  cov: signed coverage (>0 inside)
    stored as attribute 'cov'.  Cells whose four corners are all < -cull are dropped."""
    nz, nx = H.shape
    xs, zs = cv.xs, cv.zs
    verts = np.empty((nz, nx, 3), np.float32)
    verts[..., 0] = xs[None, :]
    verts[..., 1] = -H + y_bias
    verts[..., 2] = zs[:, None]
    idx = np.arange(nz * nx, dtype=np.int64).reshape(nz, nx)
    a, b, c, d = idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]
    inside = np.maximum.reduce([cov[:-1, :-1], cov[:-1, 1:], cov[1:, 1:], cov[1:, :-1]]) > -cull
    quads = np.stack([a[inside], d[inside], c[inside], b[inside]], axis=1)    # facing -Y (toward the camera)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(nz * nx)
    mesh.vertices.foreach_set('co', verts.reshape(-1))
    nf = len(quads)
    mesh.loops.add(nf * 4)
    mesh.polygons.add(nf)
    mesh.loops.foreach_set('vertex_index', quads.reshape(-1).astype(np.int32))
    mesh.polygons.foreach_set('loop_start', (np.arange(nf, dtype=np.int32) * 4))
    mesh.polygons.foreach_set('loop_total', np.full(nf, 4, np.int32))
    mesh.polygons.foreach_set('use_smooth', np.ones(nf, np.bool_))
    mesh.update(calc_edges=True)
    at = dict(attrs)
    at.setdefault('trn', np.zeros_like(cov))
    at['cov'] = cov
    add_attrs(mesh, cols, at)
    mesh.materials.append(mat)
    return _new_obj(name, mesh)


def grid_to_lin(rgb_srgb):
    return to_lin(rgb_srgb)


# ----------------------------------------------------------------------------------------------------------------------
# instanced detail builder
# ----------------------------------------------------------------------------------------------------------------------
class Parts:
    """Accumulates many small meshes (templates transformed per instance) into ONE Blender mesh.
    Per-vertex attributes: Col (linear rgba) + 'rgh', 'mtl', 'emi' floats; polygons are flat or smooth per instance."""

    def __init__(self, name):
        self.name = name
        self.V, self.F, self.S = [], [], []
        self.C, self.R, self.M, self.E, self.T = [], [], [], [], []
        self.n = 0
        self.mats = {}

    def add(self, V, F, col, pos=(0, 0, 0), rot=None, scale=1.0, rgh=0.6, mtl=0.0, emi=0.0, smooth=True, colfn=None, trn=0.0):
        """V (n,3) template verts, F (m,3|4) faces.  col: sRGB triple or (n,3) per-vertex sRGB; colfn(Vworld)->(n,3) sRGB."""
        V = np.asarray(V, np.float32)
        if np.isscalar(scale):
            scale = (scale, scale, scale)
        W = V * np.asarray(scale, np.float32)
        if rot is not None:
            W = W @ np.asarray(rot, np.float32).T
        W = W + np.asarray(pos, np.float32)
        n = len(W)
        if colfn is not None:
            c = to_lin(colfn(W))
        else:
            c = to_lin(np.broadcast_to(np.asarray(col, np.float32), (n, 3)))
        self.V.append(W)
        off = self.n
        self.F.append(([tuple(int(i) + off for i in f) for f in F], smooth))
        self.C.append(c)
        self.R.append(np.full(n, rgh, np.float32) if np.isscalar(rgh) else np.asarray(rgh, np.float32))
        self.M.append(np.full(n, mtl, np.float32) if np.isscalar(mtl) else np.asarray(mtl, np.float32))
        self.E.append(np.full(n, emi, np.float32) if np.isscalar(emi) else np.asarray(emi, np.float32))
        self.T.append(np.full(n, trn, np.float32))
        self.n += n

    def build(self, mat, extra_attrs=None):
        if self.n == 0:
            return None
        V = np.concatenate(self.V)
        C = np.concatenate(self.C)
        polys = []
        smooth = []
        for F, sm in self.F:
            polys.extend(F)
            smooth.extend([sm] * len(F))
        mesh = bpy.data.meshes.new(self.name)
        mesh.vertices.add(len(V))
        mesh.vertices.foreach_set('co', V.reshape(-1))
        counts = np.array([len(p) for p in polys], np.int32)
        starts = np.concatenate([[0], np.cumsum(counts)[:-1]]).astype(np.int32)
        mesh.loops.add(int(counts.sum()))
        mesh.polygons.add(len(polys))
        mesh.loops.foreach_set('vertex_index', np.concatenate([np.asarray(p, np.int32) for p in polys]))
        mesh.polygons.foreach_set('loop_start', starts)
        mesh.polygons.foreach_set('loop_total', counts)
        mesh.polygons.foreach_set('use_smooth', np.array(smooth, np.bool_))
        mesh.update(calc_edges=True)
        attrs = {'rgh': np.concatenate(self.R), 'mtl': np.concatenate(self.M), 'emi': np.concatenate(self.E),
                 'trn': np.concatenate(self.T), 'cov': np.ones(len(V), np.float32)}
        if extra_attrs:
            attrs.update(extra_attrs)
        add_attrs(mesh, C, attrs)
        mesh.materials.append(mat)
        return _new_obj(self.name, mesh)


# -- templates -----------------------------------------------------------------------------------------------------------
def tpl_sphere(seg=10, rings=6):
    vs = [(0, 0, 1)]
    for r in range(1, rings):
        t = math.pi * r / rings
        for s in range(seg):
            a = 2 * math.pi * s / seg
            vs.append((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)))
    vs.append((0, 0, -1))
    fs = []
    for s in range(seg):
        fs.append((0, 1 + s, 1 + (s + 1) % seg))
    for r in range(rings - 2):
        for s in range(seg):
            a = 1 + r * seg + s
            b = 1 + r * seg + (s + 1) % seg
            fs.append((a, a + seg, b + seg, b))
    last = len(vs) - 1
    for s in range(seg):
        fs.append((last, last - seg + (s + 1) % seg, last - seg + s))
    return np.array(vs, np.float32), fs


def tpl_hemi(seg=12, rings=4, flat_bottom=True):
    """Dome (z >= 0), unit radius, optional closed base."""
    vs = [(0, 0, 1)]
    for r in range(1, rings + 1):
        t = (math.pi / 2) * r / rings
        for s in range(seg):
            a = 2 * math.pi * s / seg
            vs.append((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)))
    fs = []
    for s in range(seg):
        fs.append((0, 1 + s, 1 + (s + 1) % seg))
    for r in range(rings - 1):
        for s in range(seg):
            a = 1 + r * seg + s
            b = 1 + r * seg + (s + 1) % seg
            fs.append((a, a + seg, b + seg, b))
    return np.array(vs, np.float32), fs


def tpl_cone(seg=8, r0=1.0, r1=0.0, h=1.0, cap=True, rings=1):
    vs, fs = [], []
    for i in range(rings + 1):
        t = i / rings
        r = r0 + (r1 - r0) * t
        for s in range(seg):
            a = 2 * math.pi * s / seg
            vs.append((r * math.cos(a), r * math.sin(a), h * t))
    for i in range(rings):
        for s in range(seg):
            a = i * seg + s
            b = i * seg + (s + 1) % seg
            fs.append((a, b, b + seg, a + seg))
    if cap:
        vs.append((0, 0, 0))
        c = len(vs) - 1
        for s in range(seg):
            fs.append((c, (s + 1) % seg, s))
    return np.array(vs, np.float32), fs


def tpl_barnacle(seg=7):
    """Truncated cone with a sunken dark mouth.  Returns V, F, mask (1 = mouth vertices)."""
    vs, ms, fs = [], [], []
    rings = [(1.0, 0.0, 0), (0.78, 0.55, 0), (0.62, 1.0, 0), (0.42, 0.86, 1)]
    for r, h, mk in rings:
        for s in range(seg):
            a = 2 * math.pi * s / seg + (0.3 if mk else 0.0)
            vs.append((r * math.cos(a), r * math.sin(a), h))
            ms.append(mk)
    vs.append((0, 0, 0.62))
    ms.append(1)
    for i in range(len(rings) - 1):
        for s in range(seg):
            a = i * seg + s
            b = i * seg + (s + 1) % seg
            fs.append((a, b, b + seg, a + seg))
    c = len(vs) - 1
    for s in range(seg):
        fs.append((c, 3 * seg + (s + 1) % seg, 3 * seg + s))
    return np.array(vs, np.float32), fs, np.array(ms, np.float32)


def tpl_torus(R=1.0, r=0.2, seg_u=24, seg_v=8):
    vs, fs = [], []
    for i in range(seg_u):
        a = 2 * math.pi * i / seg_u
        for j in range(seg_v):
            b = 2 * math.pi * j / seg_v
            rr = R + r * math.cos(b)
            vs.append((rr * math.cos(a), rr * math.sin(a), r * math.sin(b)))
    for i in range(seg_u):
        for j in range(seg_v):
            a = i * seg_v + j
            b = i * seg_v + (j + 1) % seg_v
            c = ((i + 1) % seg_u) * seg_v + (j + 1) % seg_v
            d = ((i + 1) % seg_u) * seg_v + j
            fs.append((a, b, c, d))
    return np.array(vs, np.float32), fs


def tube(path, radius, sides=8, twist=0.0, strand=None, cap=True):
    """Swept tube along path (n,3).  radius: scalar or (n,).  strand: (count, depth) rope-like helical grooves.
    Returns V (n*sides,3), F (quads)."""
    path = np.asarray(path, np.float32)
    n = len(path)
    rad = np.broadcast_to(np.asarray(radius, np.float32), (n,))
    t = np.gradient(path, axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6)
    up = np.array([0, -1, 0], np.float32)
    u = np.cross(t, up)
    bad = np.linalg.norm(u, axis=1) < 1e-3
    u[bad] = np.array([1, 0, 0], np.float32)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    w = np.cross(t, u)
    vs = []
    for i in range(n):
        for s in range(sides):
            a = 2 * math.pi * s / sides + twist * i
            r = rad[i]
            if strand:
                r = r * (1 + strand[1] * math.cos(strand[0] * a - 0.0))
            vs.append(path[i] + u[i] * (math.cos(a) * r) + w[i] * (math.sin(a) * r))
    fs = []
    for i in range(n - 1):
        for s in range(sides):
            a = i * sides + s
            b = i * sides + (s + 1) % sides
            fs.append((a, b, b + sides, a + sides))
    V = np.array(vs, np.float32)
    if cap:
        for end, flip in ((0, True), (n - 1, False)):
            ring = list(range(end * sides, end * sides + sides))
            fs.append(tuple(ring[::-1]) if flip else tuple(ring))
    return V, fs


def blade(base, direction, length, width, bend=0.0, segs=6, fold=0.5, taper=0.9, y_curve=0.0):
    """Curved ribbon facing the camera.  base (x,y,z); direction (dx,dz) in the XZ plane; bend: total turn (radians) along the
    length; fold: centre line pushed toward the camera by width*fold (so it catches light); y_curve: depth drift along length.
    Returns V (3 verts per ring: left, centre, right), F quads."""
    base = np.asarray(base, np.float32)
    th0 = math.atan2(direction[1], direction[0])
    p = base.copy()
    vs, fs = [], []
    step = length / segs
    for i in range(segs + 1):
        t = i / segs
        th = th0 + bend * t
        d = np.array([math.cos(th), 0, math.sin(th)], np.float32)
        side = np.array([-d[2], 0, d[0]], np.float32)
        w = width * (1 - taper * t ** 1.3)
        pc = p + np.array([0, -y_curve * t, 0], np.float32)
        vs.append(pc - side * w)
        vs.append(pc + np.array([0, -1, 0], np.float32) * (w * fold))
        vs.append(pc + side * w)
        if i < segs:
            th2 = th0 + bend * (i + 0.5) / segs
            p = p + np.array([math.cos(th2), 0, math.sin(th2)], np.float32) * step
    for i in range(segs):
        for j in range(2):
            a = i * 3 + j
            fs.append((a, a + 1, a + 4, a + 3))
    return np.array(vs, np.float32), fs


def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], np.float32)


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], np.float32)


def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], np.float32)


def aim(direction, up=(0, 0, 1)):
    """Rotation matrix mapping template +Z onto `direction`."""
    z = np.asarray(direction, np.float32)
    z = z / np.linalg.norm(z)
    up = np.asarray(up, np.float32)
    x = np.cross(up, z)
    if np.linalg.norm(x) < 1e-4:
        x = np.array([1, 0, 0], np.float32)
    x /= np.linalg.norm(x)
    y = np.cross(z, x)
    return np.stack([x, y, z], axis=1).astype(np.float32)


# ----------------------------------------------------------------------------------------------------------------------
# materials
# ----------------------------------------------------------------------------------------------------------------------
def _attr(nt, name, typ='GEOMETRY'):
    a = nt.nodes.new('ShaderNodeAttribute')
    a.attribute_type = typ
    a.attribute_name = name
    return a


def surface_material(name, grain=0.0, grain_scale=260.0, sheen=0.0, spec=0.4, aa=0.0035, clearcoat=0.0):
    """Principled surface driven by per-vertex 'Col', 'rgh', 'mtl', 'emi' and the coverage field 'cov' (alpha cut by threshold).
    grain: strength of a fine procedural bump (keeps the 1 cm grid from looking smooth)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    col = nt.nodes.new('ShaderNodeVertexColor')
    col.layer_name = 'Col'
    rgh = _attr(nt, 'rgh')
    mtl = _attr(nt, 'mtl')
    emi = _attr(nt, 'emi')
    cov = _attr(nt, 'cov')
    L(col.outputs['Color'], bsdf.inputs['Base Color'])
    L(rgh.outputs['Fac'], bsdf.inputs['Roughness'])
    L(mtl.outputs['Fac'], bsdf.inputs['Metallic'])
    bsdf.inputs['Specular IOR Level'].default_value = spec
    if clearcoat:
        bsdf.inputs['Coat Weight'].default_value = clearcoat
        bsdf.inputs['Coat Roughness'].default_value = 0.1
    # emission = colour * 'emi'
    L(col.outputs['Color'], bsdf.inputs['Emission Color'])
    L(emi.outputs['Fac'], bsdf.inputs['Emission Strength'])
    if grain > 0:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        n1 = nt.nodes.new('ShaderNodeTexNoise')
        n1.inputs['Scale'].default_value = grain_scale
        n1.inputs['Detail'].default_value = 3.0
        n1.inputs['Roughness'].default_value = 0.6
        L(tc.outputs['Object'], n1.inputs['Vector'])
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = grain
        bump.inputs['Distance'].default_value = 0.01
        L(n1.outputs['Fac'], bump.inputs['Height'])
        L(bump.outputs['Normal'], bsdf.inputs['Normal'])
    # alpha cut: fac = clamp(cov / aa)
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.use_clamp = False
    mul.inputs[1].default_value = 1.0 / aa
    add = nt.nodes.new('ShaderNodeMath')
    add.operation = 'ADD'
    add.inputs[1].default_value = 0.5
    add.use_clamp = False
    L(cov.outputs['Fac'], mul.inputs[0])
    L(mul.outputs['Value'], add.inputs[0])
    clampn = nt.nodes.new('ShaderNodeMath')
    clampn.operation = 'ADD'
    clampn.use_clamp = True
    clampn.inputs[1].default_value = 0.0
    L(add.outputs['Value'], clampn.inputs[0])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(clampn.outputs['Value'], mix.inputs['Fac'])
    L(tr.outputs[0], mix.inputs[1])
    trn = _attr(nt, 'trn')
    transl = nt.nodes.new('ShaderNodeBsdfTranslucent')
    L(col.outputs['Color'], transl.inputs['Color'])
    mixt = nt.nodes.new('ShaderNodeMixShader')
    L(trn.outputs['Fac'], mixt.inputs['Fac'])
    L(bsdf.outputs[0], mixt.inputs[1])
    L(transl.outputs[0], mixt.inputs[2])
    L(mixt.outputs[0], mix.inputs[2])
    L(mix.outputs[0], out.inputs['Surface'])
    return mat


def glass_material(name, tint=(0.8, 0.95, 1.0), rough=0.05, ior=1.5, emit_attr='emi', transmission=0.62):
    """Faceted crystal: Principled with partial transmission (so facets keep sun shading and read as facets), clear coat, rim-light
    emission by Fresnel and an interior glow driven by the 'emi' vertex attribute."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    col = nt.nodes.new('ShaderNodeVertexColor')
    col.layer_name = 'Col'
    emi = _attr(nt, emit_attr)
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    b.inputs['Roughness'].default_value = rough
    b.inputs['IOR'].default_value = ior
    b.inputs['Transmission Weight'].default_value = transmission * 0.45
    b.inputs['Specular IOR Level'].default_value = 0.9
    b.inputs['Coat Weight'].default_value = 0.5
    b.inputs['Coat Roughness'].default_value = 0.03
    L(col.outputs['Color'], b.inputs['Base Color'])
    L(col.outputs['Color'], b.inputs['Emission Color'])
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.35
    pw = nt.nodes.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = 1.6
    L(lw.outputs['Facing'], pw.inputs[0])
    sc = nt.nodes.new('ShaderNodeMath')
    sc.operation = 'MULTIPLY'
    sc.inputs[1].default_value = 0.22
    L(pw.outputs[0], sc.inputs[0])
    ad = nt.nodes.new('ShaderNodeMath')
    ad.operation = 'ADD'
    L(sc.outputs[0], ad.inputs[0])
    L(emi.outputs['Fac'], ad.inputs[1])
    L(ad.outputs[0], b.inputs['Emission Strength'])
    L(b.outputs[0], out.inputs['Surface'])
    return mat


# ----------------------------------------------------------------------------------------------------------------------
# scene, lights, render
# ----------------------------------------------------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    return sc


def sun(name, direction, color, energy, angle_deg=4.0):
    d = bpy.data.lights.new(name, 'SUN')
    d.energy = energy
    d.color = tuple(float(v) for v in to_lin(color))
    d.angle = math.radians(angle_deg)
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    q = Vector(direction).to_track_quat('-Z', 'Y')
    o.rotation_euler = q.to_euler()
    return o


def area_light(name, loc, target, color, energy, size=3.0):
    d = bpy.data.lights.new(name, 'AREA')
    d.energy = energy
    d.size = size
    d.color = tuple(float(v) for v in to_lin(color))
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    q = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y')
    o.rotation_euler = q.to_euler()
    return o


def world_gradient(top, mid, bottom, strength=1.0, front=None):
    """Environment: vertical gradient (z up).  front: optional extra colour for the hemisphere facing the camera (-Y)."""
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = strength
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    L(tc.outputs['Generated'], sep.inputs[0])
    m = nt.nodes.new('ShaderNodeMapRange')
    m.inputs['From Min'].default_value = 0.0
    m.inputs['From Max'].default_value = 1.0
    L(sep.outputs['Z'], m.inputs['Value'])
    # generated coords are 0..1 box; centre them
    sub = nt.nodes.new('ShaderNodeMath')
    sub.operation = 'SUBTRACT'
    sub.inputs[1].default_value = 0.5
    L(sep.outputs['Z'], sub.inputs[0])
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = 2.0
    L(sub.outputs[0], mul.inputs[0])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.0
    cr.color_ramp.elements[0].color = tuple(float(v) for v in to_lin(bottom)) + (1,)
    e1 = cr.color_ramp.elements.new(0.5)
    e1.color = tuple(float(v) for v in to_lin(mid)) + (1,)
    cr.color_ramp.elements[-1].position = 1.0
    cr.color_ramp.elements[-1].color = tuple(float(v) for v in to_lin(top)) + (1,)
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -1.0
    mr.inputs['From Max'].default_value = 1.0
    L(mul.outputs[0], mr.inputs['Value'])
    L(mr.outputs['Result'], cr.inputs['Fac'])
    L(cr.outputs['Color'], bg.inputs['Color'])
    L(bg.outputs[0], out.inputs['Surface'])
    bpy.context.scene.world = w
    return w


def camera_for(cv, dist=40.0):
    cam = bpy.data.cameras.new('Cam')
    cam.type = 'ORTHO'
    wpx = (cv.width + 2 * cv.margin)
    hpx = cv.height
    cam.ortho_scale = max(wpx, hpx)
    cam.clip_start = 1.0
    cam.clip_end = 200.0
    o = bpy.data.objects.new('Cam', cam)
    bpy.context.scene.collection.objects.link(o)
    cx = cv.width / 2
    cz = cv.top - cv.height / 2
    o.location = (cx, -dist, cz)
    o.rotation_euler = (math.pi / 2, 0, 0)
    bpy.context.scene.camera = o
    return o


def setup_render(cv, samples=48, engine='CYCLES', denoise=True):
    sc = bpy.context.scene
    r = sc.render
    r.resolution_x = int(round((cv.width + 2 * cv.margin) * PXM * cv.ss))
    r.resolution_y = int(round(cv.height * PXM * cv.ss))
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    r.image_settings.color_depth = '16'
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.display_settings.display_device = 'sRGB'
    if engine == 'CYCLES':
        r.engine = 'CYCLES'
        cy = sc.cycles
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = (d.type == 'METAL')
        cy.device = 'GPU'
        cy.samples = samples
        cy.use_adaptive_sampling = True
        cy.adaptive_threshold = 0.02
        cy.use_denoising = denoise
        cy.denoiser = 'OPENIMAGEDENOISE'
        cy.max_bounces = 6
        cy.diffuse_bounces = 3
        cy.glossy_bounces = 4
        cy.transmission_bounces = 8
        cy.transparent_max_bounces = 12
        cy.sample_clamp_indirect = 8.0
        cy.film_filter_type = 'BLACKMAN_HARRIS'
        cy.filter_width = 1.2
        cy.tile_size = 2048
    else:
        r.engine = 'BLENDER_EEVEE_NEXT'
        sc.eevee.taa_render_samples = samples
        sc.eevee.use_raytracing = True
    return sc


def build_compositor(kuwa=3, kuwa_mix=0.8, glow=0.0, glow_thresh=1.0, glow_size=6, grade=None, aniso=False):
    """Compositor chain: Render Layers -> (straight alpha) Kuwahara -> mix with the sharp original -> glare -> grade -> Composite.
    kuwa: kernel size in render pixels (ss-scaled by the caller).  grade: dict(lift, gamma, gain, sat, contrast)."""
    sc = bpy.context.scene
    sc.use_nodes = True
    nt = sc.node_tree
    nt.nodes.clear()
    N = nt.nodes
    L = nt.links.new
    rl = N.new('CompositorNodeRLayers')
    conv = N.new('CompositorNodeConvertColorSpace') if False else None
    unp = N.new('CompositorNodePremulKey')
    unp.mapping = 'PREMUL_TO_STRAIGHT'
    L(rl.outputs['Image'], unp.inputs[0])
    last = unp.outputs[0]
    if kuwa > 0:
        k = N.new('CompositorNodeKuwahara')
        k.variation = 'ANISOTROPIC' if aniso else 'CLASSIC'
        if hasattr(k, 'use_high_precision'):
            k.use_high_precision = True
        if aniso:
            k.uniformity = 4
            k.sharpness = 0.7
            k.eccentricity = 0.8
        else:
            pass
        k.inputs['Size'].default_value = int(kuwa)
        L(last, k.inputs[0])
        mixk = N.new('CompositorNodeMixRGB')
        mixk.blend_type = 'MIX'
        mixk.inputs[0].default_value = kuwa_mix
        L(last, mixk.inputs[1])
        L(k.outputs[0], mixk.inputs[2])
        last = mixk.outputs[0]
    # alpha is kept from the render
    sep = N.new('CompositorNodeSeparateColor')
    L(rl.outputs['Image'], sep.inputs[0])
    alpha = sep.outputs['Alpha']
    # premultiply again for glow + grade
    sa = N.new('CompositorNodeSetAlpha')
    sa.mode = 'REPLACE_ALPHA'
    L(last, sa.inputs[0])
    L(alpha, sa.inputs[1])
    last = sa.outputs[0]
    if grade:
        cb = N.new('CompositorNodeColorBalance')
        cb.correction_method = 'LIFT_GAMMA_GAIN'
        cb.lift = grade.get('lift', (1, 1, 1))
        cb.gamma = grade.get('gamma', (1, 1, 1))
        cb.gain = grade.get('gain', (1, 1, 1))
        L(last, cb.inputs['Image'])
        last = cb.outputs[0]
        if grade.get('sat', 1.0) != 1.0 or grade.get('val', 1.0) != 1.0:
            hs = N.new('CompositorNodeHueSat')
            hs.inputs['Saturation'].default_value = grade.get('sat', 1.0)
            hs.inputs['Value'].default_value = grade.get('val', 1.0)
            L(last, hs.inputs['Image'])
            last = hs.outputs[0]
        if grade.get('contrast', 0.0):
            bc = N.new('CompositorNodeBrightContrast')
            bc.inputs['Contrast'].default_value = grade['contrast']
            L(last, bc.inputs['Image'])
            last = bc.outputs[0]
    comp = N.new('CompositorNodeComposite')
    L(last, comp.inputs['Image'])
    return nt


def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def load_png(path):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = 'Non-Color'
    img.alpha_mode = 'STRAIGHT'
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1].copy()      # top row first


def save_image(arr, path, fmt='WEBP', quality=90):
    """arr: (h,w,4) sRGB-coded straight alpha, top row first."""
    h, w = arr.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = 'sRGB'
    img.alpha_mode = 'STRAIGHT'
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1].astype(np.float32)).reshape(-1))
    sc = bpy.context.scene
    sc.render.image_settings.file_format = fmt
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '8'
    sc.render.image_settings.quality = quality
    sc.view_settings.view_transform = 'Standard'
    img.save_render(path, scene=sc)
    bpy.data.images.remove(img)


def box_down(a, f):
    """Average f x f blocks of (h,w,c)."""
    h, w, c = a.shape
    h2, w2 = h // f, w // f
    return a[:h2 * f, :w2 * f].reshape(h2, f, w2, f, c).mean(axis=(1, 3))


def box_blur(a, r):
    """separable box blur (edge-clamped) of (h,w,c) with radius r pixels, via cumulative sums."""
    if r < 1:
        return a
    out = a
    for axis in (0, 1):
        n = out.shape[axis]
        pad = [(0, 0)] * out.ndim
        pad[axis] = (r + 1, r)
        p = np.pad(out, pad, mode='edge')
        cs = np.cumsum(p, axis=axis, dtype=np.float64)
        hi = np.take(cs, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
        lo = np.take(cs, np.arange(0, n), axis=axis)
        out = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return out


def gauss_blur(a, r):
    return box_blur(box_blur(box_blur(a, max(1, int(r * 0.6))), max(1, int(r * 0.6))), max(1, int(r * 0.6)))


def apply_glow(rgb, al, strength=0.5, thresh=0.62, radii=(3, 9, 26), weights=(0.45, 0.35, 0.20), alpha_gain=1.6, sat_min=0.0):
    """Bloom from bright saturated pixels (emissive crystals, glowing cracks).  rgb straight (h,w,3), al (h,w,1).  Returns rgb, al
    where the glow also extends the alpha (halo around the silhouette)."""
    mx = rgb.max(axis=-1)
    mn = rgb.min(axis=-1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    e = np.clip((mx - thresh) / (1 - thresh), 0, 1) ** 1.1 * np.clip((sat - sat_min) * 2.2, 0, 1)
    src = rgb * (e * al[..., 0])[..., None]
    G = sum(w * gauss_blur(src, r) for r, w in zip(radii, weights)) * strength
    G = G * (1.0 - 0.7 * al)          # the halo mostly lives outside the opaque surface (keeps facets readable)
    pm = rgb * al + G
    lum = G.max(axis=-1, keepdims=True)
    a_out = np.clip(al + (1 - al) * np.clip(lum * alpha_gain, 0, 1), 0, 1)
    rgb_out = np.where(a_out > 1e-4, pm / np.maximum(a_out, 1e-4), 0.0)
    return np.clip(rgb_out, 0, 1), a_out


def finish_picture(raw, cv, bleed=10, alpha_floor=0.5, glow=0.0, glow_kw=None):
    """raw: render (straight sRGB RGBA, top first) at ss x.  -> glow, cropped, bled, downsampled to the final pixel grid."""
    ssf = cv.ss
    a = raw[..., 3:4]
    pm = np.concatenate([raw[..., :3] * a, a], axis=-1)
    pm = box_down(pm, ssf) if ssf > 1 else pm
    al = pm[..., 3:4]
    rgb = np.where(al > 1e-4, pm[..., :3] / np.maximum(al, 1e-4), 0.0)
    if glow > 0:
        rgb, al = apply_glow(rgb, al, glow, **(glow_kw or {}))
    m = int(round(cv.margin * PXM))
    pw, ph = cv.px_size()
    rgb = rgb[:ph, m:m + pw]
    al = al[:ph, m:m + pw]
    rgb = bleed_colour(rgb, al[..., 0], bleed, alpha_floor)
    return np.concatenate([np.clip(rgb, 0, 1), np.clip(al, 0, 1)], axis=-1)


def bleed_colour(rgb, alpha, iters=10, thr=0.5):
    good = alpha >= thr
    out = rgb.copy()
    known = good.copy()
    for _ in range(iters):
        if known.all():
            break
        acc = np.zeros_like(out)
        cnt = np.zeros(known.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            k = np.roll(known, (dy, dx), (0, 1))
            o = np.roll(out, (dy, dx), (0, 1))
            acc += np.where(k[..., None], o, 0.0)
            cnt += k
        new = (~known) & (cnt > 0)
        out = np.where(new[..., None], acc / np.maximum(cnt, 1)[..., None], out)
        known = known | new
    # semi-transparent but unreliable pixels take bled colour when alpha is low
    use = alpha < thr
    return np.where(use[..., None], out, rgb)


# ----------------------------------------------------------------------------------------------------------------------
# JSON / bookkeeping
# ----------------------------------------------------------------------------------------------------------------------
def theme_dir(theme):
    d = os.path.join(IMG_ROOT, theme)
    os.makedirs(d, exist_ok=True)
    return d


def write_terrain_json(theme, entries):
    """entries: dict kind -> dict(mid=[...], capL=..., capR=...) already shaped like the spec."""
    doc = {'theme': theme, 'pxPerMetre': PXM}
    doc.update(entries)
    p = os.path.join(theme_dir(theme), 'terrain.json')
    with open(p, 'w') as f:
        json.dump(doc, f, indent=1)
    return p


def edge_report(a_path, b_path):
    """seam metric between the right edge of picture A and the left edge of picture B (premult RGB + alpha)."""
    a = load_png(a_path) if a_path.endswith('.png') else None
    return a


# ----------------------------------------------------------------------------------------------------------------------
# seam-aware field helper + scatter + masonry
# ----------------------------------------------------------------------------------------------------------------------
class Fld:
    """Noise that is shared (identical for every variant) within `seam` metres of the tile joints and variant specific farther
    away.  U is the mid-frame x; joints sit at U = 0 mod per."""

    def __init__(self, cv, vi, per=8.0, seam=0.8, blend=0.7):
        self.cv, self.vi, self.per = cv, vi, per
        um = np.mod(cv.U + per / 2, per) - per / 2
        self.w = ss(seam, seam + blend, np.abs(um)).astype(np.float32)
        self.um = um

    def n(self, cx, cz, seed, oct=3):
        cv = self.cv
        a = fbm(cv.U, cv.Z, cx, cz, seed, oct, per=self.per)
        b = fbm(cv.U, cv.Z, cx, cz, seed + 1000 * (self.vi + 1), oct, per=self.per)
        return a + (b - a) * self.w

    def vn(self, cx, cz, seed):
        cv = self.cv
        a = vnoise(cv.U, cv.Z, cx, cz, seed, self.per)
        b = vnoise(cv.U, cv.Z, cx, cz, seed + 1000 * (self.vi + 1), self.per)
        return a + (b - a) * self.w

    def mix(self, shared, variant):
        return shared + (variant - shared) * self.w


def scatter(cv, vi, n_per_tile, seed, zfn=None, seam=0.8, per=8.0, xrange=None, jitter_u=True):
    """Seam-safe random positions.  Returns array (k,2) of (picture x, z) for the canvas.  The periodic domain [-seam, per-seam)
    is split: |u|<seam uses the shared rng (same for all variants), the rest the variant rng.  zfn(rng,k)->z array in metres,
    or a tuple (z0,z1) uniform; it may return (z, weight) so that sampling can be thinned by an acceptance probability."""
    rs = np.random.default_rng(seed * 7 + 1)
    rv = np.random.default_rng(seed * 7 + 100 + vi)
    k_sh = max(0, int(round(n_per_tile * 2 * seam / per)))
    k_va = max(0, int(round(n_per_tile * (per - 2 * seam) / per)))
    out = []
    for rng, k, lo, hi in ((rs, k_sh, -seam, seam), (rv, k_va, seam, per - seam)):
        u = rng.uniform(lo, hi, k)
        if zfn is None:
            z = rng.uniform(-9, 0.5, k)
            w = np.ones(k)
        elif isinstance(zfn, tuple):
            z = rng.uniform(zfn[0], zfn[1], k)
            w = np.ones(k)
        else:
            z, w = zfn(rng, k, u)
        keep = rng.random(k) < w
        out.append(np.stack([u[keep], z[keep]], axis=1))
    pts = np.concatenate(out)
    sid = (np.round(np.mod(pts[:, 0], per) * 1000).astype(np.int64) * 7919 + np.round(pts[:, 1] * 1000).astype(np.int64) * 104729 + seed * 13) % 2147483647
    xs = []
    lo = cv.xoff - cv.margin
    hi = cv.xoff + cv.width + cv.margin
    for sh in (-per, 0.0, per):
        u = pts[:, 0] + sh
        m = (u >= lo) & (u <= hi)
        xs.append(np.stack([u[m] - cv.xoff, pts[m, 1], sid[m]], axis=1))
    return np.concatenate(xs)


def prng(sid):
    return np.random.default_rng(int(sid))


def block_layout(rows, vi, per=8.0, kind='mid', end_u=None, seed=1000, widths=(1.1, 1.7), seam_half=(0.3, 0.7)):
    """Staggered courses with seam-crossing blocks that are identical for every variant.
    rows: list of (ztop, zbot).  Returns per row: dict(bounds=array, seeds=array, jl=origin of the periodic frame or None).
    mid: bounds = [JL, JR, j2, ..., JL + per]; blocks[0] is the shared seam block.
    capL: end_u[r] = left end of row r (U); bounds = [end, JL, JR].  capR: bounds = [JL, JR, end]."""
    out = []
    for r, _ in enumerate(rows):
        rs = np.random.default_rng(seed + r * 13)
        jl = -rs.uniform(*seam_half)
        jr = rs.uniform(*seam_half)
        seam_seed = seed + r * 977 + 5
        if kind == 'mid':
            rv = np.random.default_rng(seed + 5000 + r * 131 + vi * 7)
            span = per - (jr - jl)
            n = max(3, int(round(span / rv.uniform(*widths))))
            w = rv.uniform(0.75, 1.25, n)
            w = w / w.sum() * span
            b = np.concatenate([[jl, jr], jr + np.cumsum(w)])
            seeds = np.array([seam_seed] + [seed + 7000 + r * 211 + vi * 31 + i * 3 for i in range(n)])
            out.append(dict(bounds=b, seeds=seeds, jl=jl))
        elif kind == 'capL':
            e = end_u[r]
            b = np.array([e, jl, jr])
            seeds = np.array([seed + 9000 + r * 17, seam_seed])
            out.append(dict(bounds=b, seeds=seeds, jl=None))
        else:
            e = end_u[r]
            b = np.array([jl, jr, e])
            seeds = np.array([seam_seed, seed + 9100 + r * 19])
            out.append(dict(bounds=b, seeds=seeds, jl=None))
    return out


def hash01(seeds, salt):
    s = np.asarray(seeds, np.int64)
    return _hash(s, np.full(s.shape, salt, np.int64), 9173)


def masonry(cv, rows, layout, Uw, Zw, per=8.0, corner=(0.03, 0.09)):
    """Per-pixel block data for staggered courses.  rows [(ztop, zbot)], Uw/Zw: (warped) coordinates.
    Returns dict of (nz,nx) float32 arrays: dd (m inside the block, <0 in the joints), rnd, rnd2, rnd3, bu, bv, bw, bh, row, valid."""
    shape = Uw.shape
    nr = len(rows)
    ztops = np.array([r[0] for r in rows], np.float32)
    zbots = np.array([r[1] for r in rows], np.float32)
    edges = -np.array([r[0] for r in rows] + [rows[-1][1]], np.float32)         # ascending
    ridx = np.clip(np.searchsorted(edges, -Zw.ravel(), side='right') - 1, 0, nr - 1)
    out = {k: np.zeros(Uw.size, np.float32) for k in ('dd', 'rnd', 'rnd2', 'rnd3', 'bu', 'bv', 'bw', 'bh', 'valid')}
    out['row'] = ridx.astype(np.float32)
    Uf, Zf = Uw.ravel(), Zw.ravel()
    for r in range(nr):
        ii = np.nonzero(ridx == r)[0]
        if len(ii) == 0:
            continue
        L = layout[r]
        b = L['bounds']
        if L['jl'] is not None:
            vv = np.mod(Uf[ii] - L['jl'], per) + L['jl']
        else:
            vv = Uf[ii]
        bi = np.clip(np.searchsorted(b, vv, side='right') - 1, 0, len(b) - 2)
        x0 = b[bi]
        x1 = b[bi + 1]
        valid = ((vv >= b[0]) & (vv <= b[-1])).astype(np.float32)
        sd_ = L['seeds'][bi]
        r1, r2, r3 = hash01(sd_, 1), hash01(sd_, 2), hash01(sd_, 3)
        zc = (ztops[r] + zbots[r]) * 0.5
        hh = (ztops[r] - zbots[r]) * 0.5
        hw = (x1 - x0) * 0.5
        cr = corner[r] if isinstance(corner, list) else corner
        rad = np.minimum(cr[0] + (cr[1] - cr[0]) * r2, np.minimum(hw, hh) * 0.9)
        qx = np.abs(vv - (x0 + x1) * 0.5) - hw + rad
        qz = np.abs(Zf[ii] - zc) - hh + rad
        sd = np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0) - rad
        out['dd'][ii] = -sd
        out['rnd'][ii], out['rnd2'][ii], out['rnd3'][ii] = r1, r2, r3
        out['bu'][ii] = (vv - x0) / np.maximum(x1 - x0, 1e-3)
        out['bv'][ii] = (ztops[r] - Zf[ii]) / (ztops[r] - zbots[r])
        out['bw'][ii] = x1 - x0
        out['bh'][ii] = 2 * hh
        out['valid'][ii] = valid
    return {k: v.reshape(shape) for k, v in out.items()}


def pack_attrs(H, rgh, mtl, emi):
    return {'rgh': rgh.astype(np.float32), 'mtl': mtl.astype(np.float32), 'emi': emi.astype(np.float32)}


# ----------------------------------------------------------------------------------------------------------------------
# one-call render of a prepared scene
# ----------------------------------------------------------------------------------------------------------------------
def render_canvas(cv, name, light, grade=None, samples=48, kuwa=3, kuwa_mix=0.8, glow=0.0, quick=False, aniso=False, engine='CYCLES', glow_kw=None):
    """Camera + lights + world + compositor, render, crop/bleed/downsample.  Returns the final (h,w,4) picture (sRGB straight)."""
    camera_for(cv)
    sun('key', light['key_dir'], light['key_col'], light['key_energy'], light.get('key_angle', 4.0))
    if light.get('rim_energy', 0) > 0:
        sun('rim', light['rim_dir'], light['rim_col'], light['rim_energy'], 8.0)
    if light.get('fill_energy', 0) > 0:
        sun('fill', light['fill_dir'], light['fill_col'], light['fill_energy'], 25.0)
    world_gradient(light['w_top'], light['w_mid'], light['w_bot'], light.get('w_strength', 1.0))
    setup_render(cv, samples=(max(12, samples // 3) if quick else samples), engine=engine)
    build_compositor(kuwa=kuwa * (1 if cv.ss <= 1 else cv.ss // 2 + 1) if kuwa else 0, kuwa_mix=kuwa_mix, grade=grade, aniso=aniso)
    path = os.path.join(SCRATCH, name + '_raw.png')
    t = time.time()
    render_to(path)
    print('  render %.1fs' % (time.time() - t), flush=True)
    raw = load_png(path)
    return finish_picture(raw, cv, glow=glow, glow_kw=glow_kw)


def save_picture(pic, theme, fname, quality=88, fmt='WEBP'):
    p = os.path.join(theme_dir(theme), fname)
    save_image(pic, p, fmt, quality)
    return p


def save_scratch_png(pic, name):
    p = os.path.join(SCRATCH, name + '.png')
    save_image(pic, p, 'PNG', 100)
    return p


def over(pic, bg=(0.12, 0.28, 0.34)):
    a = pic[..., 3:4]
    return np.concatenate([pic[..., :3] * a + np.asarray(bg, np.float32) * (1 - a), np.ones_like(a)], axis=-1)


def save_view(pic, name, bg=(0.12, 0.28, 0.34), min_w=900):
    v = over(pic, bg)
    k = max(1, int(min_w // v.shape[1]))
    if k > 1:
        v = np.repeat(np.repeat(v, k, axis=0), k, axis=1)
    save_image(v, os.path.join(SCRATCH, name + '_view.png'), 'PNG', 100)


def seam_metric(left, right):
    """left, right: (h,w,4) pictures.  Returns (seam_diff, natural_diff): mean abs RGB*alpha difference across the joint vs the mean
    difference between neighbouring columns inside the pictures (the seam should not be worse than ~1.5x natural)."""
    def pm(p):
        return p[..., :3] * p[..., 3:4]
    l, r = pm(left), pm(right)
    seam = np.abs(l[:, -1] - r[:, 0]).mean()
    nat = 0.5 * (np.abs(l[:, -1] - l[:, -2]).mean() + np.abs(r[:, 1] - r[:, 0]).mean())
    alpha = np.abs(left[:, -1, 3] - right[:, 0, 3]).mean()
    return float(seam), float(nat), float(alpha)


def tpl_lathe(profile, seg=14):
    """Surface of revolution around Z.  profile: [(radius, z)] bottom -> top.  Closed with caps.  Returns V,F."""
    vs, fs = [], []
    n = len(profile)
    for r, z in profile:
        for s in range(seg):
            a = 2 * math.pi * s / seg
            vs.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(n - 1):
        for s in range(seg):
            a = i * seg + s
            b = i * seg + (s + 1) % seg
            fs.append((a, b, b + seg, a + seg))
    fs.append(tuple(range(seg - 1, -1, -1)))
    fs.append(tuple(range((n - 1) * seg, n * seg)))
    return np.array(vs, np.float32), fs


class Layers:
    """Painter's-algorithm compositing of relief elements.  comp(d, h, col, rgh, mtl, emi): d = signed distance inside the element
    (metres, > 0 inside) -> mask; the element overwrites height/colour/etc. and extends the coverage field."""

    def __init__(self, shape, base_col):
        self.H = np.zeros(shape, np.float32)
        self.col = np.zeros(shape + (3,), np.float32) + np.asarray(base_col, np.float32)
        self.rgh = np.full(shape, 0.8, np.float32)
        self.mtl = np.zeros(shape, np.float32)
        self.emi = np.zeros(shape, np.float32)
        self.cov = np.full(shape, -1.0, np.float32)

    def comp(self, d, h, c, r=0.8, mt=0.0, em=0.0, cov=True, aa=0.004):
        mk = ss(0.0, aa, d)
        self.H = np.where(mk > 0.001, self.H + (h - self.H) * mk, self.H)
        self.col = self.col + (np.asarray(c, np.float32) - self.col) * mk[..., None]
        self.rgh = self.rgh + (r - self.rgh) * mk
        self.mtl = self.mtl + (mt - self.mtl) * mk
        self.emi = self.emi + (em - self.emi) * mk
        if cov:
            self.cov = np.maximum(self.cov, d)
        return mk


def worley_vec(X, Z, cell, seed=0, per=None, jitter=0.9, zscale=1.0, shared=None, vseed=None):
    """Cellular noise with the vector to the nearest feature point.  Returns F1, F2 (metres, stretched space), id (0..1), ox, oz.
    zscale > 1 stretches cells vertically.  shared: bool array over the n cell columns (True -> `seed`, False -> `vseed`) so that variants
    keep identical cells near the tile joints and differ inside."""
    n = max(1, int(round(per / cell))) if per else 0
    cs = per / n if per else cell
    cz = cell * zscale
    u = X / np.float32(cs)
    v = Z / np.float32(cz)
    iu = np.floor(u).astype(np.int64)
    iv = np.floor(v).astype(np.int64)
    fu = u - iu
    fv = v - iv
    f1 = np.full(X.shape, 9.0, np.float32)
    f2 = np.full(X.shape, 9.0, np.float32)
    ident = np.zeros(X.shape, np.float32)
    ox = np.zeros(X.shape, np.float32)
    oz = np.zeros(X.shape, np.float32)
    shared = None if shared is None else np.asarray(shared, bool)
    for dj in (-2, -1, 0, 1, 2):
        for di in (-1, 0, 1):
            ci = iu + di
            cj = iv + dj
            ch = ci % n if n else ci
            sd = seed if shared is None else np.where(shared[ch], seed, vseed)
            px = di + 0.5 + (_hash(ch, cj, sd) - 0.5) * jitter
            pz = dj + 0.5 + (_hash(ch, cj, sd + 77) - 0.5) * jitter
            ddx = (fu - px) * cs
            ddz = (fv - pz) * cz
            d = np.sqrt(ddx * ddx + (ddz / zscale) ** 2)
            closer = d < f1
            ident = np.where(closer, _hash(ch, cj, sd + 191), ident)
            ox = np.where(closer, ddx, ox)
            oz = np.where(closer, ddz, oz)
            f2 = np.where(closer, f1, np.minimum(f2, d))
            f1 = np.where(closer, d, f1)
    return f1, f2, ident, ox, oz


def seam_cols(cell, per=8.0, seam=0.8):
    """bool per cell column: True when the column centre is within `seam` metres of a tile joint."""
    n = max(1, int(round(per / cell)))
    cs = per / n
    cen = (np.arange(n) + 0.5) * cs
    d = np.minimum(cen, per - cen)
    return d < seam + cs * 0.6


# ----------------------------------------------------------------------------------------------------------------------
# final export: webp + terrain.json + contact sheet + seam QA
# ----------------------------------------------------------------------------------------------------------------------
PIECES = [('ground', 'mid', 'A'), ('ground', 'mid', 'B'), ('ground', 'mid', 'C'), ('ground', 'capL', None), ('ground', 'capR', None),
          ('ledge', 'mid', 'A'), ('ledge', 'mid', 'B'), ('ledge', 'capL', None), ('ledge', 'capR', None),
          ('plank', 'mid', 'A'), ('plank', 'mid', 'B'), ('plank', 'capL', None), ('plank', 'capR', None)]


def piece_name(kind, sub, v):
    return '%s_%s%s' % (kind, sub, ('_' + v) if v else '')


def piece_file(kind, sub, v):
    return piece_name(kind, sub, v) + '.webp'


def pix_edges_ok(a, b):
    s, n, al = seam_metric(a, b)
    return s, n, al


def terrain_entries(sizes):
    """sizes: {kind: dict(mid=(w,h,top), cap=(w,h,top,anchor))} in metres."""
    out = {}
    for kind in ('ground', 'ledge', 'plank'):
        s = sizes[kind]
        mids = [dict(file=piece_file(kind, 'mid', v), width=s['mid'][0], height=s['mid'][1], top=s['mid'][2]) for v in (('A', 'B', 'C') if kind == 'ground' else ('A', 'B'))]
        cap = lambda sub: dict(file=piece_file(kind, sub, None), width=s['cap'][0], height=s['cap'][1], top=s['cap'][2], anchor=s['cap'][3])
        out[kind] = dict(mid=mids, capL=cap('capL'), capR=cap('capR'))
    return out


def contact_sheet(pics, path, bg=(0.10, 0.22, 0.30), div=2):
    rows = []
    for kind in ('ground', 'ledge', 'plank'):
        names = ['capL'] + (['mid_A', 'mid_B', 'mid_C'] if kind == 'ground' else ['mid_A', 'mid_B', 'mid_A']) + ['capR']
        row = []
        for n in names:
            p = pics['%s_%s' % (kind, n)]
            h, w = p.shape[:2]
            a = p[..., 3:4]
            pm = np.concatenate([p[..., :3] * a, a], -1)
            pm = box_down(pm[:h // div * div, :w // div * div], div)
            al = pm[..., 3:4]
            row.append(np.concatenate([np.where(al > 1e-4, pm[..., :3] / np.maximum(al, 1e-4), 0), al], -1))
        hmax = max(r.shape[0] for r in row)
        row = [np.pad(r, ((0, hmax - r.shape[0]), (0, 0), (0, 0))) for r in row]
        rows.append(np.concatenate(row, axis=1))
    wmax = max(r.shape[1] for r in rows)
    rows = [np.pad(r, ((0, 8), (0, wmax - r.shape[1]), (0, 0))) for r in rows]
    sheet = np.concatenate(rows, axis=0)
    save_image(over(sheet, bg), path, 'PNG', 100)


def qa_seams(pics, report):
    names = list(pics)
    for kind in ('ground', 'ledge', 'plank'):
        mids = [n for n in names if n.startswith(kind + '_mid_')]
        worst = 0.0
        for a in mids:
            for b in mids:
                s, n, al = seam_metric(pics[a], pics[b])
                worst = max(worst, s / max(n, 1e-6))
        for c in (kind + '_capL',):
            for b in mids:
                s, n, al = seam_metric(pics[c], pics[b])
                worst = max(worst, s / max(n, 1e-6))
        for a in mids:
            s, n, al = seam_metric(pics[a], pics[kind + '_capR'])
            worst = max(worst, s / max(n, 1e-6))
        report.append('%s worst seam/natural ratio %.2f' % (kind, worst))
    return report


def run_pieces(theme, make_fn, sizes, selection, final, tag='', quality=88):
    """selection: list of piece names ('ground_mid_A' ...) or ['all'].  make_fn(kind, sub, v) -> (cv, pic).  final: write webp + json + sheet."""
    todo = [p for p in PIECES if selection == ['all'] or piece_name(*p) in selection]
    pics = {}
    t0 = time.time()
    for kind, sub, v in todo:
        name = piece_name(kind, sub, v)
        t1 = time.time()
        cv, pic = make_fn(kind, sub, v)
        pics[name] = pic
        save_scratch_png(pic, name + tag)
        save_view(pic, name + tag)
        if final:
            p = save_picture(pic, theme, piece_file(kind, sub, v), quality)
            print('FINAL %-18s %4dx%-4d %7.0f KB  %.0fs' % (name, pic.shape[1], pic.shape[0], os.path.getsize(p) / 1024, time.time() - t1), flush=True)
        else:
            print('WROTE', name, pic.shape, '%.0fs' % (time.time() - t1), flush=True)
    if final and len(todo) == len(PIECES):
        p = write_terrain_json(theme, terrain_entries(sizes))
        contact_sheet(pics, os.path.join(theme_dir(theme), '_terrain_sheet.png'))
        rep = qa_seams(pics, [])
        print('QA', ' | '.join(rep))
        print('TOTAL %.0fs' % (time.time() - t0), p)
    return pics


def lip_field(cv, xs, per, depth_base, drips, dz_top, ell=1.0):
    """Signed distance (m, > 0 inside) of a drippy lip: a band from z = dz_top down to z = -depth_base(x) with elliptical lobes
    (x0, rx, depth) hanging below it, smooth-unioned.  Returns (sdf, zb_profile) where zb_profile(x) is the lower boundary used for
    placing hanging strands.  xs: (nx,) mid-frame x of the columns."""
    U, Z = cv.U, cv.Z
    base_b = np.broadcast_to((-depth_base)[None, :], Z.shape)
    d_band = Z - base_b                                        # >0 inside (above the lower boundary)
    d = d_band.copy()
    zb = -depth_base.copy()
    for sh in (-per, 0.0, per):
        for (x0, rx, dp) in drips:
            xc = x0 + sh
            if xc + rx < xs[0] - 0.3 or xc - rx > xs[-1] + 0.3:
                continue
            ix0 = int(np.clip(np.searchsorted(xs, xc - rx - 0.3), 0, len(xs) - 1))
            ix1 = int(np.clip(np.searchsorted(xs, xc + rx + 0.3), 1, len(xs)))
            ub = base_b[0, ix0:ix1].mean()
            zc = ub                                              # lobe centre sits on the lower boundary
            ry = dp
            ux = (U[:, ix0:ix1] - xc) / rx
            uz = (np.minimum(Z[:, ix0:ix1], zc) - zc) / ry
            r_ = np.sqrt(ux * ux + uz * uz)
            de = (1 - r_) * min(rx, ry) * 0.9
            de = np.where(Z[:, ix0:ix1] > zc, np.maximum(de, d_band[:, ix0:ix1]), de)
            sub = d[:, ix0:ix1]
            k = 0.05
            h_ = np.clip(0.5 + 0.5 * (de - sub) / k, 0, 1)
            d[:, ix0:ix1] = sub + (de - sub) * h_ + k * h_ * (1 - h_)
            xx = xs[ix0:ix1]
            zb[ix0:ix1] = np.minimum(zb[ix0:ix1], zc - dp * np.sqrt(np.clip(1 - ((xx - xc) / rx) ** 2, 0, 1)))
    return d, zb
