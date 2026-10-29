"""Journey Next / Echos - TERRAIN PICTURES, shared toolkit (owned by the terrain-picture agent).

Blender is used as an OFFLINE RENDERER: relief geometry is built with numpy (periodic noise => every `mid` tile is exactly
periodic), rendered with an orthographic front camera in Cycles (global illumination, soft shadows, AO, subsurface /
translucent foliage), run through the compositor (Kuwahara painterly filter, soft glow), cropped from a wider strip that
carries periodic neighbours (so filters / GI never create seams), supersampled, graded and written as WebP.

Coordinates (Blender): +X = along the platform (game +X), +Z = up, the walking line is Z = 0, the platform FRONT FACE is at
Y = 0 and the camera looks along +Y from Y < 0 (relief that sticks out of the face has Y < 0), the platform interior is Y > 0.

Seamless-tiling contract
  * a platform kind has period P (ground 8 m, ledge 4 m, plank 3.2 m); all periodic fields use `pnoise` with that period;
  * decorations are split in a SHARED set (identical in every variant, wrapped copies at +-P) and a VARIANT set that is only
    placed in the interior of the tile (>= EDGE metres from the seams) => A|B|C tile freely;
  * caps are rendered in the same phase space (capL window = [-w, 0], capR = [P, P + w]); on top the 24 px edge band is
    cross-faded with the reference render so the seam is bit-identical.

Run through `tools/blender/run.sh tools/blender/tr_<theme>.py [-- --preview ...]` so renders queue on the shared lock.
"""
import os
import sys
import math
import json
import time
import subprocess

import numpy as np
import bpy
import bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.abspath(os.path.join(HERE, '..', '..'))
IMG_ROOT = os.path.join(CLIENT, 'wwwroot', 'img', 'journey-next')
TMP = '/private/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/trA'
PX = 128            # pixels per metre of the shipped pictures
EDGE = 1.25         # variant decorations stay this far from the periodic seams
BAND = 24           # px of edge band that is forced to the reference render


# ============================================================================= colour
def hx(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float64)


def s2l(c):
    c = np.asarray(c, np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def l2s(c):
    c = np.clip(np.asarray(c, np.float64), 0, None)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def ramp(stops, t):
    """stops [(pos, '#hex'|rgb)] ; t array -> (..., 3) sRGB (linear interpolation in sRGB, art-directable)."""
    t = np.asarray(t, np.float64)
    pos = [p for p, _ in stops]
    cols = np.array([hx(c) if isinstance(c, str) else np.asarray(c, np.float64) for _, c in stops])
    return np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], -1)


def mixc(a, b, t):
    """lerp; t must already broadcast against a/b (add [..., None] for per-pixel masks)."""
    return a + (b - a) * t


def sstep(a, b, x):
    t = np.clip((np.asarray(x, np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def clamp(x, a=0.0, b=1.0):
    return np.clip(x, a, b)


# ============================================================================= deterministic noise (numpy, periodic in x)
def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(0x9E3779B1)) ^ (iy.astype(np.uint64) * np.uint64(0x85EBCA77)) \
        ^ (iz.astype(np.uint64) * np.uint64(0xC2B2AE3D)) ^ np.uint64((seed * 0x27D4EB2F + 0x165667B1) & 0xFFFFFFFF)
    h &= np.uint64(0xFFFFFFFF)
    h ^= h >> np.uint64(15)
    h = (h * np.uint64(0x2C1B3C6D)) & np.uint64(0xFFFFFFFF)
    h ^= h >> np.uint64(12)
    h = (h * np.uint64(0x297A2D39)) & np.uint64(0xFFFFFFFF)
    h ^= h >> np.uint64(15)
    return h.astype(np.float64) / 4294967295.0


def _q(f):
    return f * f * f * (f * (f * 6 - 15) + 10)


def noise2(x, y, seed=0, px=0):
    """Value noise 0..1; px>0 -> periodic along x every px lattice cells."""
    x = np.asarray(x, np.float64)
    y = np.asarray(y, np.float64)
    x, y = np.broadcast_arrays(x, y)
    xi, yi = np.floor(x), np.floor(y)
    u, v = _q(x - xi), _q(y - yi)
    ix, iy = xi.astype(np.int64), yi.astype(np.int64)
    ix1 = ix + 1
    if px:
        ix, ix1 = ix % px, ix1 % px
    z = np.zeros_like(ix)
    a, b = _hash(ix, iy, z, seed), _hash(ix1, iy, z, seed)
    c, d = _hash(ix, iy + 1, z, seed), _hash(ix1, iy + 1, z, seed)
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v


def noise3(x, y, z, seed=0):
    x, y, z = np.broadcast_arrays(*[np.asarray(t, np.float64) for t in (x, y, z)])
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    u, v, w = _q(x - xi), _q(y - yi), _q(z - zi)
    ix, iy, iz = xi.astype(np.int64), yi.astype(np.int64), zi.astype(np.int64)
    out = 0.0
    for dz, wz in ((0, 1 - w), (1, w)):
        for dy, wy in ((0, 1 - v), (1, v)):
            for dx, wx in ((0, 1 - u), (1, u)):
                out = out + _hash(ix + dx, iy + dy, iz + dz, seed) * wx * wy * wz
    return out


def pn(x, z, freq, period, seed=0, octaves=3, gain=0.5):
    """fbm 0..1 in metres, periodic in x with `period` metres (frequency is snapped so period*freq is an integer)."""
    f = max(1, round(period * freq)) / period
    tot, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        k = 2 ** o
        tot = tot + amp * noise2(x * f * k, z * f * k, seed + 31 * o, int(round(period * f * k)))
        norm += amp
        amp *= gain
    return tot / norm


def fbm3(x, y, z, seed=0, octaves=3):
    tot, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        k = 2 ** o
        tot = tot + amp * noise3(x * k, y * k, z * k, seed + 17 * o)
        norm += amp
        amp *= 0.5
    return tot / norm


def rng(seed):
    return np.random.default_rng(seed)


def hr(i, salt=0):
    """Hash-based uniform [0,1) per integer id: element randomness that does not depend on the render window."""
    i = np.asarray(i, np.int64)
    return _hash(i, np.full(i.shape, salt, np.int64), np.zeros(i.shape, np.int64), 7919)


def hn(i, salt=0):
    u1 = np.clip(hr(i, salt * 2 + 1), 1e-6, 1.0)
    u2 = hr(i, salt * 2 + 2)
    return np.sqrt(-2 * np.log(u1)) * np.cos(2 * np.pi * u2)


def hrange(i, salt, a, b):
    return a + (b - a) * hr(i, salt)


# ============================================================================= mesh helpers
def grid_faces(nu, nv, flip=False):
    i = np.arange(nu - 1)[:, None]
    j = np.arange(nv - 1)[None, :]
    a = i * nv + j
    q = np.stack([a, a + nv, a + nv + 1, a + 1], -1).reshape(-1, 4)
    return q[:, ::-1].copy() if flip else q


def vertex_normals(V, F):
    V = np.asarray(V, np.float64)
    if F.shape[1] == 4:
        fn = np.cross(V[F[:, 2]] - V[F[:, 0]], V[F[:, 3]] - V[F[:, 1]])
    else:
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for k in range(F.shape[1]):
        np.add.at(N, F[:, k], fn)
    ln = np.linalg.norm(N, axis=1, keepdims=True)
    return N / np.maximum(ln, 1e-12)


class Geo:
    """Accumulates numpy mesh pieces (all quads or all tris) and per-vertex attributes."""
    def __init__(self, quads=True):
        self.k = 4 if quads else 3
        self.V, self.F, self.A, self.n = [], [], {}, 0

    def add(self, V, F, **attrs):
        V = np.asarray(V, np.float32).reshape(-1, 3)
        F = np.asarray(F, np.int64).reshape(-1, self.k)
        self.F.append(F + self.n)
        self.V.append(V)
        norm = {}
        for k, a in attrs.items():
            a = np.asarray(a, np.float32)
            if a.ndim == 1:
                a = a[:, None]
            assert len(a) == len(V), (k, a.shape, V.shape)
            norm[k] = a
        # attributes that only some pieces provide are zero-filled for the others
        nprev = len(self.V) - 1
        for k, a in norm.items():
            if k not in self.A:
                self.A[k] = [np.zeros((len(v), a.shape[1]), np.float32) for v in self.V[:nprev]]
            self.A[k].append(a)
        for k in list(self.A):
            if k not in norm:
                w = self.A[k][0].shape[1]
                self.A[k].append(np.zeros((len(V), w), np.float32))
        self.n += len(V)

    def arrays(self):
        if not self.V:
            return None
        V = np.concatenate(self.V)
        F = np.concatenate(self.F).astype(np.int32)
        A = {k: np.concatenate(v) for k, v in self.A.items()}
        return V, F, A

    def empty(self):
        return not self.V


def to_object(name, V, F, attrs=None, material=None, smooth=True, collection=None):
    me = bpy.data.meshes.new(name)
    V = np.asarray(V, np.float32)
    F = np.asarray(F, np.int32)
    k = F.shape[1]
    me.vertices.add(len(V))
    me.vertices.foreach_set('co', V.ravel())
    me.loops.add(F.size)
    me.loops.foreach_set('vertex_index', F.ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.arange(0, F.size, k, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(len(F), k, np.int32))
    me.update(calc_edges=True)
    if smooth:
        me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    for an, arr in (attrs or {}).items():
        arr = np.asarray(arr, np.float32)
        if arr.ndim == 1:
            arr = arr[:, None]
        if arr.shape[1] == 1:
            at = me.attributes.new(an, 'FLOAT', 'POINT')
            at.data.foreach_set('value', arr.ravel())
        else:
            if arr.shape[1] == 3:
                arr = np.concatenate([arr, np.ones((len(arr), 1), np.float32)], 1)
            at = me.attributes.new(an, 'FLOAT_COLOR', 'POINT')
            at.data.foreach_set('color', arr.ravel())
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    if material is not None:
        me.materials.append(material)
    return ob


def col_attr(c_srgb):
    """sRGB array (n,3) -> linear (n,3) for FLOAT_COLOR attributes."""
    return s2l(np.asarray(c_srgb))


# ============================================================================= geometry generators (vectorised)
def unit(v):
    v = np.asarray(v, np.float64)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def blades(base, direction, length, width, bend, facing, col_root, col_tip, segs=4, taper=0.85, rnd=None, tipcurl=0.0,
           col_var=None):
    """Curved grass cards.  base/direction/bend/facing (n,3), length/width (n,).  P(t) = base + L*(d*t + bend*t^2)
    (+ tip curl).  Colour ramps root->tip per blade (n,3 sRGB).  Returns V,F(quads),attrs(Col,T,R)."""
    n = len(base)
    t = np.linspace(0, 1, segs + 1)
    d = unit(direction)
    P = base[:, None, :] + length[:, None, None] * (d[:, None, :] * t[None, :, None] + bend[:, None, :] * (t ** 2)[None, :, None])
    if tipcurl:
        P = P + length[:, None, None] * (bend[:, None, :] * tipcurl) * (t ** 4)[None, :, None]
    T = np.gradient(P, axis=1)
    T = unit(T)
    side = unit(np.cross(T, facing[:, None, :]))
    w = width[:, None] * (1 - t[None, :] ** taper) * (0.35 + 0.65 * np.sin(np.minimum(1, t * 6 + 0.4) * math.pi / 2)[None, :])
    w = np.maximum(w, 0.0)
    L = P - side * w[:, :, None]
    R = P + side * w[:, :, None]
    V = np.stack([L, R], 2).reshape(n, (segs + 1) * 2, 3).reshape(-1, 3)
    a = (np.arange(n) * (segs + 1) * 2)[:, None] + (np.arange(segs) * 2)[None, :]
    F = np.stack([a, a + 1, a + 3, a + 2], -1).reshape(-1, 4)
    tt = np.repeat(np.tile(t, (n, 1)), 2, axis=1)                         # (n, rows*2)
    c0, c1 = np.asarray(col_root, np.float64), np.asarray(col_tip, np.float64)
    if c0.ndim == 1:
        c0 = np.tile(c0, (n, 1))
    if c1.ndim == 1:
        c1 = np.tile(c1, (n, 1))
    cols = c0[:, None, :] + (c1 - c0)[:, None, :] * tt[:, :, None] ** 0.8
    attrs = dict(Col=col_attr(cols.reshape(-1, 3)), T=tt.reshape(-1))
    attrs['R'] = np.repeat((rnd if rnd is not None else np.zeros(n)), (segs + 1) * 2)
    return V, F, attrs


def tubes(paths, radii, sides=6, col0=None, col1=None, cols=None, rough_noise=None, seed=0, cap_end=True):
    """Swept tubes.  paths (n,m,3), radii (n,m).  Colour per ring via cols (n,m,3 sRGB) or col0->col1."""
    n, m, _ = paths.shape
    T = unit(np.gradient(paths, axis=1))
    ref = np.zeros_like(T)
    ref[..., 1] = -1.0
    # fall back reference when the tangent is nearly parallel with the view axis
    par = np.abs((T * ref).sum(-1)) > 0.95
    ref[par] = np.array([1.0, 0, 0])
    B1 = unit(np.cross(T, ref))
    B2 = unit(np.cross(T, B1))
    ang = np.linspace(0, 2 * math.pi, sides, endpoint=False)
    ring = (np.cos(ang)[None, None, :, None] * B1[:, :, None, :] + np.sin(ang)[None, None, :, None] * B2[:, :, None, :])
    V = paths[:, :, None, :] + ring * radii[:, :, None, None]
    V = V.reshape(-1, 3)
    i = np.arange(n)[:, None, None] * m * sides + np.arange(m - 1)[None, :, None] * sides
    j = np.arange(sides)[None, None, :]
    a = i + j
    b = i + (j + 1) % sides
    F = np.stack([a, b, b + sides, a + sides], -1).reshape(-1, 4)
    tt = np.broadcast_to(np.linspace(0, 1, m)[None, :, None], (n, m, sides))
    if cols is None:
        c0 = np.asarray(col0)
        c1 = np.asarray(col1)
        if c0.ndim == 1:
            c0 = np.tile(c0, (n, 1))
        if c1.ndim == 1:
            c1 = np.tile(c1, (n, 1))
        cols = c0[:, None, :] + (c1 - c0)[:, None, :] * np.linspace(0, 1, m)[None, :, None]
    C = np.broadcast_to(cols[:, :, None, :], (n, m, sides, 3)).reshape(-1, 3)
    attrs = dict(Col=col_attr(C), T=tt.reshape(-1))
    return V, F, attrs


def _icosphere(subdiv):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    V = np.array([v.co[:] for v in bm.verts], np.float64)
    F = np.array([[v.index for v in f.verts] for f in bm.faces], np.int64)
    bm.free()
    return V, F


_ICO = {}


def ico(subdiv):
    if subdiv not in _ICO:
        _ICO[subdiv] = _icosphere(subdiv)
    return _ICO[subdiv]


def blobs(centers, radii, rot, color_fn, seed=0, subdiv=3, rough=0.3, freq=1.6, flat=None, squash_top=0.0, lump=None, rough2=0.0, ids=None):
    """Displaced ellipsoids (stones, moss lumps).  centers (n,3), radii (n,3) (x,y,z semi-axes), rot (n,) tilt about Y.
    ids: per-blob stable ids so that the same stone looks identical in every render window.
    color_fn(dirs(nv,3), position, id) -> (nv,3) sRGB."""
    U, F0 = ico(subdiv)
    n, nv = len(centers), len(U)
    ids = np.arange(n) if ids is None else np.asarray(ids, np.int64)
    Vs, cols, rn = [], [], []
    for i in range(n):
        sid = int(ids[i])
        d = U.copy()
        off = np.array([hr(sid, 301), hr(sid, 302), hr(sid, 303)]) * 50.0
        nz = fbm3(d[:, 0] * freq + off[0], d[:, 1] * freq + off[1], d[:, 2] * freq + off[2], seed + sid, 3) - 0.5
        rad = 1.0 + 2.0 * rough * nz
        if lump is not None:
            nz2 = fbm3(d[:, 0] * 3.1 + off[2], d[:, 1] * 3.1 + off[0], d[:, 2] * 3.1 + off[1], seed + 77 + sid, 2) - 0.5
            rad = rad + lump * nz2
        if rough2:
            nz3 = fbm3(d[:, 0] * 6.3 + off[1], d[:, 1] * 6.3 + off[2], d[:, 2] * 6.3 + off[0], seed + 133 + sid, 3) - 0.5
            rad = rad + rough2 * 2.0 * nz3
        p = d * rad[:, None] * radii[i][None, :]
        if squash_top:
            p[:, 2] = np.where(p[:, 2] > 0, p[:, 2] * (1 - squash_top), p[:, 2])
        c, s_ = math.cos(rot[i]), math.sin(rot[i])
        x, z = p[:, 0] * c + p[:, 2] * s_, -p[:, 0] * s_ + p[:, 2] * c
        p = np.stack([x, p[:, 1], z], 1) + centers[i][None, :]
        Vs.append(p)
        cols.append(color_fn(d, i, sid))
        rn.append(np.full(nv, (sid * 0.6180339) % 1.0))
    V = np.concatenate(Vs)
    F = np.concatenate([F0 + i * nv for i in range(n)])
    return V, F, dict(Col=col_attr(np.concatenate(cols)), R=np.concatenate(rn))


def cards(base, direction, up, length, width, bend, col_base, col_tip, rows=5, fold=0.25, shape='ovate', rnd=None):
    """Leaf/petal cards: midrib along `direction`, flat plane spanned by `up`.  P(u) = base + L*(d*u + bend*u^2)."""
    n = len(base)
    u = np.linspace(0, 1, rows + 1)
    d = unit(direction)
    P = base[:, None, :] + length[:, None, None] * (d[:, None, :] * u[None, :, None] + bend[:, None, :] * (u ** 2)[None, :, None])
    T = unit(np.gradient(P, axis=1))
    side = unit(np.cross(T, up[:, None, :]))
    if shape == 'ovate':
        w = np.sin(np.pi * np.clip(u, 0, 1) ** 0.75) ** 0.9
    elif shape == 'round':
        w = np.sin(np.pi * np.clip(u * 0.92 + 0.04, 0, 1)) ** 0.6
    else:
        w = (1 - u) ** 0.8
    w = width[:, None] * w[None, :]
    nrm = unit(np.cross(side, T))
    mid = P + nrm * (fold * w)[:, :, None]
    Lv = P - side * w[:, :, None]
    Rv = P + side * w[:, :, None]
    V = np.stack([Lv, mid, Rv], 2).reshape(-1, 3)
    a = (np.arange(n) * (rows + 1) * 3)[:, None] + (np.arange(rows) * 3)[None, :]
    F = np.concatenate([np.stack([a, a + 1, a + 4, a + 3], -1).reshape(-1, 4),
                        np.stack([a + 1, a + 2, a + 5, a + 4], -1).reshape(-1, 4)])
    c0, c1 = np.asarray(col_base, np.float64), np.asarray(col_tip, np.float64)
    if c0.ndim == 1:
        c0 = np.tile(c0, (n, 1))
    if c1.ndim == 1:
        c1 = np.tile(c1, (n, 1))
    cc = c0[:, None, :] + (c1 - c0)[:, None, :] * u[None, :, None]
    cols = np.broadcast_to(cc[:, :, None, :], (n, rows + 1, 3, 3)).reshape(-1, 3)
    tt = np.broadcast_to(u[None, :, None], (n, rows + 1, 3)).reshape(-1)
    attrs = dict(Col=col_attr(cols), T=tt, R=np.repeat(rnd if rnd is not None else np.zeros(n), (rows + 1) * 3))
    return V, F, attrs


def disc_fan(centers, radii, normal, color, segs=10, dome=0.0):
    """Small domed discs (flower centres, nail heads)."""
    n = len(centers)
    ang = np.linspace(0, 2 * math.pi, segs, endpoint=False)
    nm = unit(normal)
    ref = np.where(np.abs(nm[:, 1:2]) > 0.9, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
    b1 = unit(np.cross(nm, ref))
    b2 = unit(np.cross(nm, b1))
    ring = (np.cos(ang)[None, :, None] * b1[:, None, :] + np.sin(ang)[None, :, None] * b2[:, None, :]) * radii[:, None, None]
    V = np.concatenate([(centers + nm * dome)[:, None, :], centers[:, None, :] + ring], 1).reshape(-1, 3)
    j = np.arange(segs)[None, :]
    a = (np.arange(n) * (segs + 1))[:, None] + np.zeros((1, segs), np.int64)
    F = np.stack([a, a + 1 + j, a + 1 + (j + 1) % segs], -1).reshape(-1, 3)
    C = np.broadcast_to(np.asarray(color)[:, None, :] if np.ndim(color) == 2 else np.asarray(color), (n, segs + 1, 3)).reshape(-1, 3)
    return V, F, dict(Col=col_attr(C))


# ============================================================================= tileable texture images
def make_tile_image(name, size, kind='fbm', freq=4, octaves=5, seed=0, store=True):
    """Seamlessly tiling grey images (Non-Color).  Cached on disk as .npy."""
    path = os.path.join(TMP, 'tile_%s_%d_%s_%d_%d_%d.npy' % (name, size, kind, freq, octaves, seed))
    if os.path.exists(path):
        a = np.load(path)
    else:
        u = (np.arange(size) + 0.5) / size
        X, Y = np.meshgrid(u, u)
        if kind == 'fbm':
            a = np.zeros_like(X)
            amp, norm = 1.0, 0.0
            for o in range(octaves):
                f = freq * 2 ** o
                a += amp * _tile_noise(X, Y, f, seed + o * 13)
                norm += amp
                amp *= 0.55
            a /= norm
        elif kind == 'cells':
            a = _tile_worley(X, Y, freq, seed)
        elif kind == 'grain':
            a = _tile_noise(X, Y, freq, seed)
        else:
            raise ValueError(kind)
        lo, hi = np.percentile(a, 1), np.percentile(a, 99)
        a = np.clip((a - lo) / max(hi - lo, 1e-9), 0, 1)
        np.save(path, a.astype(np.float32))
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    px = np.repeat(np.flipud(a)[:, :, None], 4, axis=2).astype(np.float32)
    px[:, :, 3] = 1
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def _tile_noise(X, Y, f, seed):
    """Periodic value noise in both axes (period 1 in X,Y with f cells)."""
    xi, yi = np.floor(X * f), np.floor(Y * f)
    u, v = _q(X * f - xi), _q(Y * f - yi)
    ix, iy = xi.astype(np.int64), yi.astype(np.int64)
    ix1, iy1 = (ix + 1) % f, (iy + 1) % f
    ix, iy = ix % f, iy % f
    z = np.zeros_like(ix)
    a, b = _hash(ix, iy, z, seed), _hash(ix1, iy, z, seed)
    c, d = _hash(ix, iy1, z, seed), _hash(ix1, iy1, z, seed)
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v


def _tile_worley(X, Y, f, seed):
    xi, yi = np.floor(X * f).astype(np.int64), np.floor(Y * f).astype(np.int64)
    fx, fy = X * f - xi, Y * f - yi
    d1 = np.full(X.shape, 9.0)
    d2 = np.full(X.shape, 9.0)
    z = np.zeros_like(xi)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cy = (xi + dx) % f, (yi + dy) % f
            px = dx + _hash(cx, cy, z, seed)
            py = dy + _hash(cx, cy, z, seed + 5)
            d = np.hypot(fx - px, fy - py)
            d2 = np.minimum(d2, np.maximum(d, d1))
            d1 = np.minimum(d1, d)
    return d2 - d1          # cell border map: 0 at borders


# ============================================================================= node helpers
def new_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    return m, nt


def NN(nt, typ, inputs=None, loc=None, **props):
    node = nt.nodes.new(typ)
    for k, v in props.items():
        setattr(node, k, v)
    for k, v in (inputs or {}).items():
        sock = node.inputs[k]
        if isinstance(v, bpy.types.NodeSocket):
            nt.links.new(v, sock)
        elif isinstance(v, bpy.types.Node):
            nt.links.new(v.outputs[0], sock)
        else:
            sock.default_value = v
    return node


def O(node, name=0):
    return node.outputs[name]


def mathn(nt, op, a, b=None, clampv=False, c=None):
    node = NN(nt, 'ShaderNodeMath', operation=op, use_clamp=clampv)
    for i, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, bpy.types.NodeSocket):
            nt.links.new(v, node.inputs[i])
        elif isinstance(v, bpy.types.Node):
            nt.links.new(v.outputs[0], node.inputs[i])
        else:
            node.inputs[i].default_value = v
    return O(node)


def _setv(nt, sock, v):
    if isinstance(v, bpy.types.NodeSocket):
        nt.links.new(v, sock)
    elif isinstance(v, bpy.types.Node):
        nt.links.new(v.outputs[0], sock)
    elif sock.type == 'RGBA' and isinstance(v, (int, float)):
        sock.default_value = (v, v, v, 1)
    elif sock.type == 'RGBA' and len(v) == 3:
        sock.default_value = (v[0], v[1], v[2], 1)
    else:
        sock.default_value = v


def mixn(nt, fac, a, b, blend='MIX'):
    """Colour mix node (A,B RGBA).  Returns the RGBA output socket."""
    node = NN(nt, 'ShaderNodeMix', data_type='RGBA', blend_type=blend)
    rgba = [s for s in node.inputs if s.type == 'RGBA']
    _setv(nt, node.inputs[0], fac)
    _setv(nt, rgba[0], a)
    _setv(nt, rgba[1], b)
    return [o for o in node.outputs if o.type == 'RGBA'][0]


def tex_xz(nt, img, sx, sz=None, ox=0.0, oz=0.0, interp='Linear', period=None):
    """Image texture sampled with world (x, z) so periodic tiles stay periodic: scale sx*period must be integral."""
    sz = sx if sz is None else sz
    if period:
        sx = max(1, round(sx * period)) / period
    tc = NN(nt, 'ShaderNodeTexCoord')
    sep = NN(nt, 'ShaderNodeSeparateXYZ', {'Vector': O(tc, 'Object')})
    mx = mathn(nt, 'MULTIPLY', O(sep, 'X'), sx)
    mz = mathn(nt, 'MULTIPLY', O(sep, 'Z'), sz)
    mx = mathn(nt, 'ADD', mx, ox)
    mz = mathn(nt, 'ADD', mz, oz)
    comb = NN(nt, 'ShaderNodeCombineXYZ', {'X': mx, 'Y': mz})
    t = NN(nt, 'ShaderNodeTexImage', {'Vector': O(comb)}, image=img, interpolation=interp, extension='REPEAT')
    return O(t, 'Color')


def tex_box(nt, img, scale, interp='Linear', period=None, blend=0.25):
    if period:
        scale = max(1, round(scale * period)) / period
    tc = NN(nt, 'ShaderNodeTexCoord')
    mp = NN(nt, 'ShaderNodeMapping', {'Vector': O(tc, 'Object'), 'Scale': (scale, scale, scale)})
    t = NN(nt, 'ShaderNodeTexImage', {'Vector': O(mp)}, image=img, interpolation=interp, extension='REPEAT',
           projection='BOX', projection_blend=blend)
    return O(t, 'Color')


def attribute(nt, name, kind='Color'):
    a = NN(nt, 'ShaderNodeAttribute', attribute_name=name)
    return O(a, kind if kind in ('Color', 'Fac') else 'Color')


def surface_material(name, rough=0.8, spec=0.35, bump=None, bump_strength=0.5, bump_dist=0.02, grain=None, grain_amt=0.0,
                     sss=0.0, sss_radius=(0.3, 0.5, 0.1), translucent=0.0, emission=0.0, cut_attr=None, metal_attr=None,
                     rough_attr=None, col_attr_name='Col', glow_attr=None, coat=0.0, sheen=0.0, fog=None, extra=None,
                     basecol_override=None, spec_tint=0.0, aniso=0.0, metal=0.0):
    """Generic attribute-driven material.  `bump`/`grain` are socket outputs (tileable tex colour)."""
    m, nt = new_material(name)
    out = NN(nt, 'ShaderNodeOutputMaterial')
    bsdf = NN(nt, 'ShaderNodeBsdfPrincipled')
    col = basecol_override if basecol_override is not None else attribute(nt, col_attr_name, 'Color')
    if grain is not None and grain_amt > 0:
        g = mathn(nt, 'MULTIPLY', mathn(nt, 'SUBTRACT', grain, 0.5), grain_amt * 2.0)
        gv = mathn(nt, 'ADD', g, 1.0)
        col = _mul_col(nt, col, gv)
    if fog is not None:
        col = fog(nt, col)
    nt.links.new(col, bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if rough_attr:
        nt.links.new(attribute(nt, rough_attr, 'Fac'), bsdf.inputs['Roughness'])
    if metal_attr:
        nt.links.new(attribute(nt, metal_attr, 'Fac'), bsdf.inputs['Metallic'])
    bsdf.inputs['Specular IOR Level'].default_value = spec
    if coat:
        bsdf.inputs['Coat Weight'].default_value = coat
        bsdf.inputs['Coat Roughness'].default_value = 0.12
    if sheen:
        bsdf.inputs['Sheen Weight'].default_value = sheen
        bsdf.inputs['Sheen Roughness'].default_value = 0.4
    if aniso:
        bsdf.inputs['Anisotropic'].default_value = aniso
    if sss > 0:
        bsdf.inputs['Subsurface Weight'].default_value = sss
        bsdf.inputs['Subsurface Radius'].default_value = sss_radius
        bsdf.inputs['Subsurface Scale'].default_value = 0.05
    if bump is not None:
        bn = NN(nt, 'ShaderNodeBump', {'Height': bump, 'Strength': bump_strength, 'Distance': bump_dist})
        nt.links.new(O(bn, 'Normal'), bsdf.inputs['Normal'])
    shader = O(bsdf)
    if translucent > 0:
        tr = NN(nt, 'ShaderNodeBsdfTranslucent', {'Color': col})
        mx = NN(nt, 'ShaderNodeMixShader', {'Fac': translucent, 1: shader, 2: O(tr)})
        shader = O(mx)
    if emission > 0 or glow_attr:
        em = NN(nt, 'ShaderNodeEmission', {'Color': col, 'Strength': emission})
        if glow_attr:
            nt.links.new(attribute(nt, glow_attr, 'Fac'), em.inputs['Strength'])
        ad = NN(nt, 'ShaderNodeAddShader', {0: shader, 1: O(em)})
        shader = O(ad)
    if cut_attr:
        c = attribute(nt, cut_attr, 'Fac')
        tr = NN(nt, 'ShaderNodeBsdfTransparent')
        mx = NN(nt, 'ShaderNodeMixShader', {'Fac': c, 1: O(tr), 2: shader})
        shader = O(mx)
    if extra is not None:
        shader = extra(nt, shader, col)
    nt.links.new(shader, out.inputs['Surface'])
    return m


def _mul_col(nt, col, scalar):
    n = NN(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    rgba = [s for s in n.inputs if s.type == 'RGBA']
    n.inputs[0].default_value = 1.0
    nt.links.new(col, rgba[0])
    comb = NN(nt, 'ShaderNodeCombineColor', {'Red': scalar, 'Green': scalar, 'Blue': scalar})
    nt.links.new(O(comb), rgba[1])
    return [o for o in n.outputs if o.type == 'RGBA'][0]


# ============================================================================= scene
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    return sc


def setup_camera(cx, cz, width_m, height_m, ss, px=PX):
    sc = bpy.context.scene
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = width_m
    cam.sensor_fit = 'HORIZONTAL'
    cam.clip_start, cam.clip_end = 1.0, 80.0
    ob = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(ob)
    ob.location = (cx, -20.0, cz)
    ob.rotation_euler = (math.pi / 2, 0, 0)
    sc.camera = ob
    sc.render.resolution_x = int(round(width_m * px * ss))
    sc.render.resolution_y = int(round(height_m * px * ss))
    sc.render.resolution_percentage = 100
    return ob


def sun(name, direction, color, strength, angle_deg, loc=(0, -10, 10)):
    """direction = the way the light TRAVELS (world vector)."""
    ld = bpy.data.lights.new(name, 'SUN')
    ld.color = color
    ld.energy = strength
    ld.angle = math.radians(angle_deg)
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    from mathutils import Vector
    d = Vector(direction).normalized()
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    ob.location = loc
    return ob


def setup_world(top, horizon, bottom, strength=1.0, front=None):
    """Gradient sky dome (sRGB hex or tuple).  `front` tints the hemisphere that faces the camera (-Y)."""
    sc = bpy.context.scene
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    tc = NN(nt, 'ShaderNodeTexCoord')
    sep = NN(nt, 'ShaderNodeSeparateXYZ', {'Vector': O(tc, 'Generated')})
    zz = mathn(nt, 'MULTIPLY_ADD', O(sep, 'Z'), 0.5, c=0.5)
    ramp_n = NN(nt, 'ShaderNodeValToRGB', {'Fac': zz})
    cr = ramp_n.color_ramp
    cr.elements[0].position = 0.15
    cr.elements[0].color = (*s2l(hx(bottom) if isinstance(bottom, str) else bottom), 1)
    e1 = cr.elements.new(0.5)
    e1.color = (*s2l(hx(horizon) if isinstance(horizon, str) else horizon), 1)
    cr.elements[2].position = 0.88
    cr.elements[2].color = (*s2l(hx(top) if isinstance(top, str) else top), 1)
    bg = NN(nt, 'ShaderNodeBackground', {'Color': O(ramp_n), 'Strength': strength})
    out = NN(nt, 'ShaderNodeOutputWorld', {'Surface': O(bg)})
    return w


def setup_cycles(samples, denoise=True, ss_threshold=0.01):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = (d.type == 'METAL')
        sc.cycles.device = 'GPU'
    except Exception as e:
        print('GPU setup failed, CPU:', e)
    cy = sc.cycles
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = ss_threshold
    cy.use_denoising = denoise
    try:
        cy.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    cy.max_bounces = 6
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 3
    cy.transparent_max_bounces = 10
    cy.volume_bounces = 0
    cy.sample_clamp_indirect = 8.0
    cy.film_exposure = 1.0
    sc.render.film_transparent = True
    sc.render.filter_size = 1.2
    sc.render.use_motion_blur = False
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '16'
    sc.render.image_settings.compression = 15
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.display_settings.display_device = 'sRGB'


def setup_compositor(kuw_size=3.0, kuw_mix=0.7, glow=0.0, glow_thr=0.9, glow_size=7, aniso=False, sharp=8.0,
                     fol_size=2.0, fol_mix=0.6, fol_index=1):
    """Painterly finish.  Surfaces get a stronger Kuwahara (brushed earth/stone), objects with pass_index == fol_index
    (grass, leaves, petals) a light one so edges stay crisp."""
    sc = bpy.context.scene
    sc.use_nodes = True
    sc.view_layers[0].use_pass_object_index = True
    nt = sc.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new('CompositorNodeRLayers')
    comp = nt.nodes.new('CompositorNodeComposite')
    img = rl.outputs['Image']

    def kuw(size, mixv, an):
        k = nt.nodes.new('CompositorNodeKuwahara')
        k.variation = 'ANISOTROPIC' if an else 'CLASSIC'
        k.inputs['Size'].default_value = size
        if an:
            k.inputs['Sharpness'].default_value = 0.85
            k.inputs['Eccentricity'].default_value = 1.0
            k.inputs['Uniformity'].default_value = 4
        nt.links.new(img, k.inputs['Image'])
        mx = nt.nodes.new('CompositorNodeMixRGB')
        mx.blend_type = 'MIX'
        mx.inputs[0].default_value = mixv
        nt.links.new(img, mx.inputs[1])
        nt.links.new(k.outputs['Image'], mx.inputs[2])
        return mx.outputs['Image']

    last = img
    if kuw_size > 0:
        strong = kuw(kuw_size, kuw_mix, aniso)
        if fol_size > 0:
            light = kuw(fol_size, fol_mix, False)
            idm = nt.nodes.new('CompositorNodeIDMask')
            idm.index = fol_index
            idm.use_antialiasing = True
            nt.links.new(rl.outputs['IndexOB'], idm.inputs[0])
            bl = nt.nodes.new('CompositorNodeBlur')
            bl.size_x = bl.size_y = 2
            nt.links.new(idm.outputs[0], bl.inputs['Image'])
            mx = nt.nodes.new('CompositorNodeMixRGB')
            mx.blend_type = 'MIX'
            nt.links.new(bl.outputs['Image'], mx.inputs[0])
            nt.links.new(strong, mx.inputs[1])
            nt.links.new(light, mx.inputs[2])
            last = mx.outputs['Image']
        else:
            last = strong
    if glow > 0:
        g = nt.nodes.new('CompositorNodeGlare')
        g.glare_type = 'BLOOM'
        g.quality = 'MEDIUM'
        g.inputs['Threshold'].default_value = glow_thr
        g.inputs['Size'].default_value = min(1.0, glow_size / 9.0)
        g.inputs['Strength'].default_value = glow
        g.inputs['Saturation'].default_value = 1.0
        nt.links.new(last, g.inputs['Image'])
        last = g.outputs['Image']
    nt.links.new(last, comp.inputs['Image'])


def render_png(path, border=None):
    sc = bpy.context.scene
    sc.render.filepath = path
    if border:
        sc.render.use_border = True
        sc.render.use_crop_to_border = True
        sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = border
    else:
        sc.render.use_border = False
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    return time.time() - t0


# ============================================================================= pixel post-processing
def load_png(path):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = 'Non-Color'
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1]
    bpy.data.images.remove(img)
    return a.copy()


def save_png(path, a):
    a = np.clip(a, 0, 1).astype(np.float32)
    h, w = a.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    img.alpha_mode = 'STRAIGHT'
    img.pixels.foreach_set(a[::-1].ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def downsample(a, k):
    """Premultiplied box downsample of straight-alpha RGBA by integer k."""
    if k == 1:
        return a
    h, w = a.shape[:2]
    a = a[:h // k * k, :w // k * k]
    pm = a.copy()
    pm[..., :3] *= pm[..., 3:4]
    pm = pm.reshape(h // k, k, w // k, k, 4).mean((1, 3))
    al = pm[..., 3:4]
    out = np.concatenate([np.where(al > 1e-4, pm[..., :3] / np.maximum(al, 1e-4), 0.0), al], -1)
    return out


def bleed(a, iters=10):
    """Extend RGB into transparent pixels so bilinear sampling never shows dark/black fringes."""
    rgb, al = a[..., :3].copy(), a[..., 3]
    known = (al > 0.02)
    for _ in range(iters):
        if known.all():
            break
        k = known[..., None].astype(np.float32)
        acc = np.zeros_like(rgb)
        cnt = np.zeros(al.shape, np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                sh = np.roll(np.roll(rgb * k, dy, 0), dx, 1)
                sk = np.roll(np.roll(known, dy, 0), dx, 1)
                acc += sh
                cnt += sk
        new = (~known) & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][:, None]
        known = known | new
    return np.concatenate([rgb, al[..., None]], -1)


def encode_webp(png, out, q=88):
    r = subprocess.run(['/usr/local/bin/cwebp', '-quiet', '-q', str(q), '-alpha_q', '100', '-m', '6', '-sharp_yuv',
                        '-sns', '40', png, '-o', out], capture_output=True, text=True)
    if r.returncode != 0:
        print('cwebp failed', r.stderr)
    return os.path.getsize(out) if os.path.exists(out) else 0


def crossfade_band(a, ref, side, band=BAND):
    """Force the `band` px at `side` ('L'|'R') of a to the reference band (weight 1 at the very edge)."""
    w = np.linspace(1.0, 0.0, band)[None, :, None]
    if side == 'L':
        a[:, :band] = a[:, :band] * (1 - w) + ref[:, :band] * w
    else:
        a[:, -band:] = a[:, -band:] * (1 - w[:, ::-1]) + ref[:, -band:] * w[:, ::-1]
    return a


def seam_error(left, right, cols=2):
    """Mean abs diff between the last column of `left` and the first of `right` (premultiplied)."""
    def pm(x):
        return x[..., :3] * x[..., 3:4]
    return float(np.abs(pm(left[:, -1]) - pm(right[:, 0])).mean())


# ============================================================================= plan outline (front edge of the platform, seen from above)
class Plan:
    """Front outline of the platform as a function of the arclength-ish coordinate s.
    mode 'mid' : straight (x = s, y = 0, outward normal (0,-1)).
    mode 'L'   : straight for s >= xs, quarter-ish arc (radius R) turning backwards for s < xs  (left cliff end)
    mode 'R'   : straight for s <= xs, arc for s > xs (right cliff end)."""
    PHI_MAX = 1.95

    def __init__(self, mode='mid', xs=0.0, R=0.6):
        self.mode, self.xs, self.R = mode, xs, R

    def eval(self, s):
        s = np.asarray(s, np.float64)
        if self.mode == 'mid':
            return s, np.zeros_like(s), np.zeros_like(s), -np.ones_like(s)
        R, xs = self.R, self.xs
        if self.mode == 'L':
            phi = np.clip((xs - s) / R, 0, self.PHI_MAX)
            return xs - R * np.sin(phi) + np.where(s > xs, s - xs, 0.0), R - R * np.cos(phi), -np.sin(phi), -np.cos(phi)
        phi = np.clip((s - xs) / R, 0, self.PHI_MAX)
        return xs + R * np.sin(phi) + np.where(s < xs, s - xs, 0.0), R - R * np.cos(phi), np.sin(phi), -np.cos(phi)

    def s_range(self, x0, x1):
        """s interval covering the window [x0, x1]."""
        if self.mode == 'L':
            return x0 if x0 > self.xs else self.xs - self.R * self.PHI_MAX, x1
        if self.mode == 'R':
            return x0, (x1 if x1 < self.xs else self.xs + self.R * self.PHI_MAX)
        return x0, x1

    def inside(self, x, y):
        """True where (x, y) lies on the platform (y >= front outline, between the ends)."""
        x = np.asarray(x, np.float64)
        y = np.asarray(y, np.float64)
        if self.mode == 'mid':
            return y >= 0
        R, xs = self.R, self.xs
        if self.mode == 'L':
            xe = xs - R
            inb = (x >= xe) & (y >= 0)
            corner = (x < xs) & (y < R)
            ok = np.hypot(x - xs, y - R) <= R
            return inb & np.where(corner, ok, True)
        xe = xs + R
        inb = (x <= xe) & (y >= 0)
        corner = (x > xs) & (y < R)
        ok = np.hypot(x - xs, y - R) <= R
        return inb & np.where(corner, ok, True)


def wrap_x(x0, x1, P, pad=0.0):
    """integer tile offsets k such that the base interval [0,P) shifted by kP touches [x0-pad, x1+pad]."""
    k0 = int(math.floor((x0 - pad) / P)) - 1
    k1 = int(math.ceil((x1 + pad) / P)) + 1
    return [k for k in range(k0, k1 + 1) if (k + 1) * P > x0 - pad and k * P < x1 + pad]


def rows_z(zt, zb, fine_to=-3.0, d1=0.01, d2=0.02, top_d=0.006, top_to=-0.62):
    parts = []
    if zt > top_to:
        parts.append(np.arange(zt, max(top_to, zb), -top_d))
    a = min(zt, top_to)
    if a > zb:
        parts.append(np.arange(a, max(fine_to, zb), -d1))
    a = min(a, fine_to)
    if a > zb:
        parts.append(np.arange(a, zb - d2 / 2, -d2))
    z = np.concatenate(parts)
    return np.unique(np.round(z, 6))[::-1]


def grade(rgb, sat=1.0, contrast=1.0, pivot=0.45, gain=(1, 1, 1), lift=(0, 0, 0)):
    rgb = np.asarray(rgb, np.float64)
    lum = (rgb * np.array([0.299, 0.587, 0.114])).sum(-1, keepdims=True)
    rgb = lum + (rgb - lum) * sat
    rgb = pivot + (rgb - pivot) * contrast
    rgb = rgb * np.array(gain) + np.array(lift)
    return np.clip(rgb, 0, 1)


# ============================================================================= generic scene machinery (shared by the themes)
def periodic(base_s, P, lo, hi):
    """Replicate base positions (in [0,P)) with shifts k*P that fall into [lo, hi]. Returns (s, index into base)."""
    S, I = [], []
    for k in range(int(math.floor(lo / P)) - 1, int(math.ceil(hi / P)) + 2):
        s = base_s + k * P
        m = (s >= lo) & (s <= hi)
        S.append(s[m])
        I.append(np.nonzero(m)[0])
    return np.concatenate(S), np.concatenate(I)


class SceneGeo:
    """Collects numpy geometry per material key, creates one Blender object per (material, face-size)."""
    def __init__(self):
        self.g = {}

    def add(self, mat, V, F, attrs):
        if len(V) == 0:
            return
        key = (mat, F.shape[1])
        if key not in self.g:
            self.g[key] = Geo(quads=(F.shape[1] == 4))
        self.g[key].add(V, F, **attrs)

    def commit(self, materials, depth_fn=None, pass_idx=None):
        objs = []
        for (mat, k), geo in self.g.items():
            if geo.empty():
                continue
            V, F, A = geo.arrays()
            if depth_fn is not None and 'Col' in A:
                A['Col'] = depth_fn(A['Col'], V[:, 2])
            ob = to_object('%s_%d' % (mat, k), V, F, A, materials[mat])
            ob.pass_index = (pass_idx or {}).get(mat, 0)
            objs.append(ob)
        return objs

    def tri_count(self):
        n = 0
        for (mat, k), geo in self.g.items():
            for F in geo.F:
                n += len(F) * (2 if k == 4 else 1)
        return n


def depth_fn_factory(fog, k_max=0.85, z0=-1.0, z1=-8.0, dark_amt=0.5, d0=-0.8, d1=-6.5, k_pow=0.9):
    fogl = s2l(hx(fog))

    def fn(col, z):
        k = k_max * sstep(z0, z1, z) ** k_pow
        dark = 1.0 - dark_amt * sstep(d0, d1, z)
        c = col[:, :3].astype(np.float64)
        c = (c * dark[:, None]) * (1 - k[:, None]) + fogl[None, :] * k[:, None]
        out = col.copy()
        out[:, :3] = c
        return out
    return fn


def surface_point(plan, face, s, z, lift=0.0, o=None):
    s, z = np.broadcast_arrays(np.asarray(s, np.float64), np.asarray(z, np.float64))
    if o is None:
        o = face.eval(s, z)['o']
    px, py, nx, ny = plan.eval(s)
    oo = o + lift
    return np.stack([px + nx * oo, py + ny * oo, z], -1), np.stack([nx, ny], -1)


def build_face(sg, plan, face, s0, s1, zt, zb, ds=0.01, mat='face'):
    """Front surface sweep o(s,z): face.eval(S,Z) -> dict(o=...), face.paint(S,Z,R,zr) -> (sRGB col, cut)."""
    s = np.arange(s0, s1 + ds / 2, ds)
    zr = face.zrows(zt, zb)
    S, Z = np.meshgrid(s, zr)
    R = face.eval(S, Z)
    O = R['o']
    px, py, nx, ny = plan.eval(S)
    V = np.stack([px + nx * O, py + ny * O, Z], -1).reshape(-1, 3)
    F = grid_faces(Z.shape[0], Z.shape[1])
    col, cut = face.paint(S, Z, R, zr)
    sg.add(mat, V, F, dict(Col=col_attr(np.clip(col, 0, 1).reshape(-1, 3)), Cut=cut.reshape(-1)))
    return dict(S=S, Z=Z, R=R, zr=zr, s=s)


def build_top(sg, plan, s0, s1, col_fn, depth=2.4, mat='face', z=0.0, extra=None):
    s = np.arange(s0, s1 + 0.025, 0.05)
    w = np.concatenate([np.arange(-0.03, 0.4, 0.05), np.arange(0.4, depth, 0.2)])
    S, W = np.meshgrid(s, w)
    px, py, nx, ny = plan.eval(S)
    V = np.stack([px - nx * W, py - ny * W, np.full_like(S, z)], -1).reshape(-1, 3)
    F = grid_faces(S.shape[0], S.shape[1])
    col = col_fn(S, W)
    attrs = dict(Col=col_attr(col.reshape(-1, 3)), Cut=np.ones(V.shape[0]))
    for k, v in (extra or {}).items():
        attrs[k] = np.full(V.shape[0], v, np.float32)
    sg.add(mat, V, F, attrs)


class Theme:
    """Interface of a theme module (see tr_jardins.py / tr_galerie.py)."""
    name = 'theme'
    presets = {}
    margin = 0.75
    pass_idx = {}
    fog = '#102830'
    depth_kw = {}
    grade_kw = dict(sat=1.1, contrast=1.06, pivot=0.42)
    comp_kw = dict(kuw=4.0, kuw_mix=0.8, aniso=True, fol_size=1.5, fol_mix=0.55, glow=0.0)
    key_kinds = ('ground', 'ledge', 'plank')

    def face(self, kind, variant='ref'):
        raise NotImplementedError

    def build(self, kind, sg, spec, variant, rx0, rx1, zt, zb, face):
        raise NotImplementedError

    def materials(self, kind):
        raise NotImplementedError

    def commit(self, sg, mats, kind):
        return sg.commit(mats, depth_fn_factory(self.fog, **self.depth_kw.get(kind, {})), self.pass_idx)

    def lights(self, kind):
        raise NotImplementedError


def piece_spec(theme, kind, part):
    pr = theme.presets[kind]
    P = pr['P']
    R = pr.get('R', 0.5)
    if part.startswith('mid'):
        return dict(x0=0.0, x1=pr['w_mid'], plan=Plan('mid'), mL=True, mR=True, end=None, cap=False)
    w, an = pr['cap_w'], pr['anchor']
    if part == 'capL':
        xe = -w + an
        return dict(x0=-w, x1=0.0, plan=Plan('L', xs=xe + R, R=R), mL=False, mR=True, end=xe, cap=True)
    xe = P + w - an
    return dict(x0=P, x1=P + w, plan=Plan('R', xs=xe - R, R=R), mL=True, mR=False, end=xe, cap=True)


def render_piece(theme, kind, part, variant, ss=2, samples=64, preview=None, tag=None, kuw=None):
    pr = theme.presets[kind]
    spec = piece_spec(theme, kind, part)
    x0, x1 = spec['x0'], spec['x1']
    zt = pr['top']
    zb = pr['top'] - pr['h']
    if preview:
        x1 = min(x1, x0 + preview[0])
        zb = max(zb, zt - preview[1])
    M = theme.margin
    rx0 = x0 - (M if spec['mL'] else 0.0)
    rx1 = x1 + (M if spec['mR'] else 0.0)
    t0 = time.time()
    reset_scene()
    mats = theme.materials(kind)
    theme.lights(kind)
    sg = SceneGeo()
    face = theme.face(kind, variant)
    theme.build(kind, sg, spec, variant, rx0, rx1, zt, zb, face)
    theme.commit(sg, mats, kind)
    print('geometry %.1fs  tris=%d' % (time.time() - t0, sg.tri_count()))
    setup_camera((rx0 + rx1) / 2, (zt + zb) / 2, rx1 - rx0, zt - zb, ss)
    setup_cycles(samples)
    ck = dict(theme.comp_kw)
    k = ck.pop('kuw', 4.0) if kuw is None else kuw
    setup_compositor(kuw_size=k * ss / 2.0, kuw_mix=ck.pop('kuw_mix', 0.8), aniso=ck.pop('aniso', True),
                     fol_size=ck.pop('fol_size', 1.5) * ss / 2.0, fol_mix=ck.pop('fol_mix', 0.55), **ck)
    name = tag or '%s_%s_%s_%s' % (theme.name, kind, part, variant)
    raw = os.path.join(TMP, 'raw_%s.png' % name)
    dt = render_png(raw)
    print('render %.1fs' % dt)
    a = load_png(raw)
    a = downsample(a, ss)
    c0 = int(round((x0 - rx0) * PX))
    w = int(round((x1 - x0) * PX))
    return a[:, c0:c0 + w], dict(geo=sg.tri_count(), render=dt)


def finish_array(theme, a):
    a = a.copy()
    a[..., :3] = grade(a[..., :3], **theme.grade_kw)
    return bleed(a)


def theme_out(theme):
    return os.path.join(IMG_ROOT, theme.name)


def build_sheet(theme, kinds=None, scale=0.5):
    """Contact sheet: every piece at real relative scale over the theme backdrop colours (numpy composite)."""
    out = theme_out(theme)
    meta = json.load(open(os.path.join(out, 'terrain.json')))

    def ld(f):
        return load_png(os.path.join(TMP, '%s_%s.png' % (theme.name, os.path.splitext(f)[0])))
    rows = []
    for kind in (kinds or theme.key_kinds):
        if kind not in meta:
            continue
        m = meta[kind]
        seq = [m['capL']] + m['mid'] + [m['capR']]
        ims = [ld(e['file']) for e in seq]
        tops = [int(round(e['top'] * PX)) for e in seq]
        above = max(tops)
        below = max(i.shape[0] - t for i, t in zip(ims, tops))
        H = above + below
        W = sum(i.shape[1] for i in ims) + 40 * (len(ims) - 1)
        row = np.zeros((H, W, 4), np.float32)
        x = 0
        for im, t in zip(ims, tops):
            y = above - t
            row[y:y + im.shape[0], x:x + im.shape[1]] = im
            x += im.shape[1] + 40
        rows.append(row)
    Wm = max(r.shape[1] for r in rows)
    Ht = sum(r.shape[0] for r in rows) + 60 * (len(rows) + 1)
    sheet = np.zeros((Ht, Wm + 120, 3), np.float32)
    yy = np.linspace(0, 1, Ht)[:, None, None]
    sheet[:] = (np.array(theme.sheet_bg[0]) * (1 - yy) + np.array(theme.sheet_bg[1]) * yy)
    y = 60
    for r in rows:
        al = r[..., 3:4]
        sheet[y:y + r.shape[0], 60:60 + r.shape[1]] = r[..., :3] * al + sheet[y:y + r.shape[0], 60:60 + r.shape[1]] * (1 - al)
        y += r.shape[0] + 60
    if scale != 1.0:
        k = int(round(1 / scale))
        h, w = sheet.shape[:2]
        sheet = sheet[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3))
    rgba = np.concatenate([sheet, np.ones(sheet.shape[:2] + (1,), np.float32)], -1)
    path = os.path.join(out, '_terrain_sheet.png')
    save_png(path, rgba)
    return path


def run_theme(theme, argv=None):
    import argparse
    argv = argv if argv is not None else (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    ap = argparse.ArgumentParser()
    ap.add_argument('--kind', default='ground', help='ground|ledge|plank|all')
    ap.add_argument('--parts', default='mid:A', help='comma list like mid:A,capL,capR | all')
    ap.add_argument('--preview', default='', help='WxH metres of the top-left window')
    ap.add_argument('--ss', type=int, default=2)
    ap.add_argument('--samples', type=int, default=64)
    ap.add_argument('--tag', default='')
    ap.add_argument('--kuw', type=float, default=None)
    ap.add_argument('--final', action='store_true', help='render all parts of the kinds, write webp + terrain.json')
    ap.add_argument('--sheet', action='store_true')
    ns = ap.parse_args(argv)
    prev = None
    if ns.preview:
        w, h = [float(v) for v in ns.preview.split('x')]
        prev = (w, h)
    kinds = list(theme.key_kinds) if ns.kind == 'all' else ns.kind.split(',')
    if ns.sheet:
        print('sheet', build_sheet(theme))
        return
    if not ns.final:
        for kind in kinds:
            for p in ns.parts.split(','):
                part, _, var = p.partition(':')
                var = var or ('cap' if part.startswith('cap') else 'A')
                part = 'mid' if part.startswith('mid') else part
                a, info = render_piece(theme, kind, part, var, ns.ss, ns.samples, prev, ns.tag or None, ns.kuw)
                nm = ns.tag or 'prev_%s_%s_%s_%s' % (theme.name, kind, part, var)
                png = os.path.join(TMP, nm + '_final.png')
                save_png(png, finish_array(theme, a))
                print('saved', png)
        return
    out = theme_out(theme)
    os.makedirs(out, exist_ok=True)
    jpath = os.path.join(out, 'terrain.json')
    meta = json.load(open(jpath)) if os.path.exists(jpath) else {}
    meta.update(theme=theme.name, pxPerMetre=PX)
    report = []
    for kind in kinds:
        pr = theme.presets[kind]
        variants = theme.variants[kind]
        t0 = time.time()
        ref, _ = render_piece(theme, kind, 'mid', 'ref', ns.ss, ns.samples, None, 'ref_%s' % kind)
        res = {}
        for var in variants:
            res[('mid', var)] = render_piece(theme, kind, 'mid', var, ns.ss, ns.samples)[0]
        res[('capL', 'cap')] = render_piece(theme, kind, 'capL', 'cap', ns.ss, ns.samples)[0]
        res[('capR', 'cap')] = render_piece(theme, kind, 'capR', 'cap', ns.ss, ns.samples)[0]
        # force the seam bands to the reference so that every mid/cap joins bit-exactly
        diffs = {}
        for (part, var), a in res.items():
            if part == 'mid':
                crossfade_band(a, ref, 'L')
                crossfade_band(a, ref, 'R')
            elif part == 'capL':
                before = np.abs(a[:, -BAND:, :3] * a[:, -BAND:, 3:] - ref[:, -BAND:, :3] * ref[:, -BAND:, 3:]).mean()
                crossfade_band(a, ref, 'R')
                diffs[part] = float(before)
            else:
                before = np.abs(a[:, :BAND, :3] * a[:, :BAND, 3:] - ref[:, :BAND, :3] * ref[:, :BAND, 3:]).mean()
                crossfade_band(a, ref, 'L')
                diffs[part] = float(before)
        entry = dict(mid=[], capL=None, capR=None)
        sizes = {}
        for (part, var), a in res.items():
            name = {'mid': 'mid_%s' % var, 'capL': 'capL', 'capR': 'capR'}[part]
            fname = '%s_%s' % (kind, name)
            fin = finish_array(theme, a)
            png = os.path.join(TMP, '%s_%s.png' % (theme.name, fname))
            save_png(png, fin)
            size = encode_webp(png, os.path.join(out, fname + '.webp'), theme.webp_q)
            sizes[fname] = size
            h_m = pr['h']
            ent = dict(file=fname + '.webp', width=round(a.shape[1] / PX, 4), height=round(a.shape[0] / PX, 4), top=pr['top'])
            if part == 'mid':
                entry['mid'].append(ent)
            else:
                ent['anchor'] = pr['anchor']
                entry[part] = ent
        # seam metrics between every ordered pair of mids and caps (premultiplied mean abs diff of adjacent columns)
        seams = {}
        names = {v: res[('mid', v)] for v in variants}
        for va in variants:
            for vb in variants:
                seams['%s|%s' % (va, vb)] = seam_error(names[va], names[vb])
        seams['capL|A'] = seam_error(res[('capL', 'cap')], names[variants[0]])
        seams['A|capR'] = seam_error(names[variants[0]], res[('capR', 'cap')])
        entry['mid'].sort(key=lambda e: e['file'])
        meta[kind] = entry
        total = sum(sizes.values())
        report.append((kind, sizes, total, seams, diffs, time.time() - t0))
        print('KIND', kind, 'files', sizes, 'total KB', total // 1024, 'seams', {k: round(v, 5) for k, v in seams.items()},
              'cap-band diffs before fade', diffs, 'time %.0fs' % (time.time() - t0))
        json.dump(meta, open(jpath, 'w'), indent=1)
    json.dump(meta, open(jpath, 'w'), indent=1)
    try:
        print('sheet', build_sheet(theme))
    except Exception as e:
        print('sheet failed', e)
