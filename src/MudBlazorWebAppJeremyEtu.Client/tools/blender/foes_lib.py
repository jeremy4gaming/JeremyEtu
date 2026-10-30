"""Pipeline library for the Journey Next "Echos" foes (used by foes.py). Adapted from the Sile v2 pipeline (sile.py).

What it provides
  * numpy procedural-texture toolkit (value noise, fbm, voronoi, gradients, stitches) over a per-part texel grid (`Ctx`);
  * bmesh part builders with real UV islands: lat-long ellipsoid, polar cap (eyes, domed plates), tube/limb along a path,
    leaf/ribbon strip, loop tube, torus, plus helpers (displace by a function of the UV, orient, cone);
  * `Builder`: collects parts (mesh + painter + material + bone), shelf-packs their UV islands into one square atlas per
    creature (plus an optional RGBA atlas for translucent wings), paints baseColor / height(->normal) / roughness+metal
    (packed ORM) / emissive, bakes ambient occlusion with Cycles (CPU) and multiplies it into the base colour with a warm
    shadow tint, creates glTF PBR materials (extras.noOutline for eyes/glow/wings), weights the parts (rigid or by a
    function), joins them per material, skins them, bakes clips from per-bone world-axis keys and exports a GLB with WebP
    textures.
Everything is deterministic (fixed seeds) and uses no external image.
"""
import sys
import os
import math
import time
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *   # noqa: F401,F403  (bpy, bmesh, Vector, Matrix, Euler, ...)

T0 = time.time()
V = Vector
rad = math.radians
np.seterr(all='ignore')
POP = 60.0


def tick(msg):
    print('[%6.1fs] %s' % (time.time() - T0, msg), flush=True)


# ------------------------------------------------------------------------------------------------ colour helpers
def hs(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def sstep(e0, e1, x):
    t = np.clip((np.asarray(x, dtype=np.float32) - e0) / (e1 - e0 + 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def sm(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def mixc(a, b, t):
    t = np.asarray(t, dtype=np.float32)
    return a + (b - a) * t[..., None]


def bc(color, shape):
    """Broadcast a (3,) colour over a (h, w) grid -> (h, w, 3) copy."""
    return np.broadcast_to(color, tuple(shape[:2]) + (3,)).copy()


def grad(stops, t):
    """Multi-stop gradient: stops = [(pos, hex), ...] ascending; t array -> (...,3)."""
    t = np.asarray(t, dtype=np.float32)
    out = np.zeros(t.shape + (3,), dtype=np.float32) + hs(stops[0][1])
    for (p0, c0), (p1, c1) in zip(stops[:-1], stops[1:]):
        k = np.clip((t - p0) / (p1 - p0 + 1e-9), 0, 1)
        out = np.where((t >= p0)[..., None], hs(c0) + (hs(c1) - hs(c0)) * k[..., None], out)
    return out


# ------------------------------------------------------------------------------------------------ noise (numpy)
def _h(ix, iy, seed):
    ix = (ix & 0xFFFFFFFF).astype(np.uint32)
    iy = (iy & 0xFFFFFFFF).astype(np.uint32)
    h = ix * np.uint32(374761393) + iy * np.uint32(668265263) + np.uint32((seed * 2246822519 + 12345) & 0xFFFFFFFF)
    h ^= h >> np.uint32(13)
    h *= np.uint32(1274126177)
    h ^= h >> np.uint32(16)
    return (h & np.uint32(0xFFFFFF)).astype(np.float32) / np.float32(16777216.0)


def vnoise(x, y, seed=0, px=0):
    xf, yf = np.floor(x), np.floor(y)
    fx, fy = (x - xf).astype(np.float32), (y - yf).astype(np.float32)
    ix, iy = xf.astype(np.int64), yf.astype(np.int64)
    ix1 = ix + 1
    if px:
        ix, ix1 = ix % px, ix1 % px
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b, c, d = _h(ix, iy, seed), _h(ix1, iy, seed), _h(ix, iy + 1, seed), _h(ix1, iy + 1, seed)
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy


def fbm(x, y, octaves=4, seed=0, px=0, gain=0.5):
    tot, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        tot = tot + amp * vnoise(x * (2 ** o), y * (2 ** o), seed + o * 17, px * (2 ** o) if px else 0)
        norm += amp
        amp *= gain
    return tot / norm


def voronoi(x, y, seed=0, px=0):
    xi, yi = np.floor(x), np.floor(y)
    fx, fy = (x - xi).astype(np.float32), (y - yi).astype(np.float32)
    xi, yi = xi.astype(np.int64), yi.astype(np.int64)
    f1 = np.full(x.shape, 9.0, np.float32)
    f2 = f1.copy()
    cid = np.zeros(x.shape, np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx = xi + dx
            if px:
                cx = cx % px
            cy = yi + dy
            jx, jy = _h(cx, cy, seed), _h(cx, cy, seed + 101)
            d = np.hypot(dx + jx - fx, dy + jy - fy)
            m = d < f1
            f2 = np.where(m, f1, np.minimum(f2, d))
            cid = np.where(m, _h(cx, cy, seed + 7), cid)
            f1 = np.where(m, d, f1)
    return f1, f2, cid


def scalar_fbm(u, v, scale, octaves=3, seed=0, periodic_u=0):
    """fbm of arrays (u, v in 0..1 UV space) with `scale` cells per unit; used to displace geometry coherently with the paint."""
    px = periodic_u if periodic_u else 0
    return fbm(np.asarray(u) * scale, np.asarray(v) * scale, octaves, seed, px)


class Ctx:
    """Texel grid of one part: local (u, v) in 0..1, physical size in metres, pixels per metre."""

    def __init__(self, w, h, Wm, Hm, pad_u, pad_v, periodic, seed):
        self.w, self.h, self.Wm, self.Hm, self.periodic, self.seed = w, h, Wm, Hm, periodic, seed
        xs = (np.arange(w, dtype=np.float32) + 0.5 - pad_u) / max(1.0, (w - 2 * pad_u))
        ys = (np.arange(h, dtype=np.float32) + 0.5 - pad_v) / max(1.0, (h - 2 * pad_v))
        self.U, self.V = np.meshgrid(xs, ys)
        self.X, self.Y = self.U * Wm, self.V * Hm
        self.pxm = (w - 2 * pad_u) / Wm
        self.px1 = 1.0 / self.pxm            # one pixel in metres

    def noise(self, scale_m, octaves=4, seed=0, aniso=1.0):
        """fbm with feature size scale_m (metres); periodic in u when the part wraps. aniso>1 stretches along v."""
        if self.periodic:
            px = max(2, int(round(self.Wm / scale_m)))
            return fbm(self.U * px, self.V * (self.Hm / self.Wm) * px / aniso, octaves, self.seed + seed, px)
        return fbm(self.X / scale_m, self.Y / (scale_m * aniso), octaves, self.seed + seed)

    def cells(self, scale_m, seed=0):
        if self.periodic:
            px = max(2, int(round(self.Wm / scale_m)))
            return voronoi(self.U * px, self.V * (self.Hm / self.Wm) * px, self.seed + seed, px)
        return voronoi(self.X / scale_m, self.Y / scale_m, self.seed + seed)

    def aa(self, d, soft=1.2):
        """Anti-aliased mask from a signed distance in metres (inside > 0)."""
        s = soft * self.px1
        return sstep(-s, s, d)


def stitches(c, d, s, spacing=0.011, length=0.0065, width=0.0018):
    """Dashed stitch line: d = signed distance (m) from the seam, s = coordinate along it (m). -> mask."""
    along = (s / spacing) % 1.0
    dash = np.minimum(along, 1.0 - along) * spacing
    ex = np.maximum(length / 2 - dash, -1.0)
    return c.aa(np.minimum(ex, width / 2 - np.abs(d)), 1.0)


def new_out(c, color=None):
    h = np.zeros((c.h, c.w), np.float32)
    return {'c': np.zeros((c.h, c.w, 3), np.float32) if color is None else np.broadcast_to(color, (c.h, c.w, 3)).copy(), 'h': h,
            'r': np.full((c.h, c.w), 0.7, np.float32), 'm': np.zeros((c.h, c.w), np.float32)}


def dye(c, color, amount=0.06, scale=0.14, seed=3):
    """Patchy hand-painted variation (value + slight warm hue drift)."""
    n = c.noise(scale, 4, seed)
    n2 = c.noise(scale * 0.35, 3, seed + 5, aniso=2.0)
    v = 1.0 + (n - 0.5) * amount * 2 + (n2 - 0.5) * amount
    warm = (n - 0.5) * amount * 0.8
    return color * v[..., None] + np.stack([warm * 0.5, warm * 0.1, -warm * 0.6], -1)


def line_mask(c, d, width):
    return c.aa(width / 2 - np.abs(d), 1.0)


# ------------------------------------------------------------------------------------------------- geometry helpers
def mkface(bm, uvl, verts, uvs):
    try:
        f = bm.faces.new(verts)
    except ValueError:
        return None
    for lp, uv in zip(f.loops, uvs):
        lp[uvl].uv = uv
    return f


def URect(rect):
    return lambda u, v: (rect[0] + u * (rect[2] - rect[0]), rect[1] + v * (rect[3] - rect[1]))


def frame_from_x(n, up=(0, 0, 1)):
    x = V(n).normalized()
    z = (V(up) - x * V(up).dot(x))
    if z.length < 1e-4:
        z = V((0, 1, 0)) - x * V((0, 1, 0)).dot(x)
    z = z.normalized()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed()


# local +X -> world +X (identity) / helpers for ellipsoids with their pole along another axis
BASIS_X = Matrix(((0, 0, 1), (0, 1, 0), (-1, 0, 0))).transposed() if False else None


def pole_basis(axis):
    """Basis whose local +Z (the ellipsoid pole used by `ell`) maps to `axis` (world)."""
    z = V(axis).normalized()
    ref = V((0, 0, 1)) if abs(z.z) < 0.9 else V((1, 0, 0))
    x = (ref - z * ref.dot(z)).normalized()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed()


def catmull(pts, sub):
    P = [V(p) for p in pts]
    if len(P) == 2:
        return [P[0] + (P[1] - P[0]) * (s / sub) for s in range(sub)] + [P[1]]
    ext = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        for s in range(sub):
            t = s / sub
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[-1])
    return out


def ell(bm, c, radii, basis=None, nu=24, nv=16, rect=(0, 0, 1, 1)):
    """Ellipsoid, lat-long UVs (u = azimuth around the local Z pole, front at u=.5; v = latitude). Returns UV size (m)."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    M = (basis if basis is not None else Matrix.Identity(3)) @ Matrix.Diagonal(radii)
    c = V(c)
    rows = []
    for j in range(nv + 1):
        ph = -math.pi / 2 + math.pi * j / nv
        if j in (0, nv):
            rows.append([bm.verts.new(c + M @ V((0, 0, math.sin(ph))))])
            continue
        rows.append([bm.verts.new(c + M @ V((math.cos(ph) * math.cos(2 * math.pi * (i / nu - 0.5)), math.cos(ph) * math.sin(2 * math.pi * (i / nu - 0.5)), math.sin(ph)))) for i in range(nu)])
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % nu
            if j == 0:
                mkface(bm, uvl, (rows[0][0], rows[1][i2], rows[1][i]), (U((i + 0.5) / nu, 0), U((i + 1) / nu, 1 / nv), U(i / nu, 1 / nv)))
            elif j == nv - 1:
                mkface(bm, uvl, (rows[j][i], rows[j][i2], rows[nv][0]), (U(i / nu, j / nv), U((i + 1) / nu, j / nv), U((i + 0.5) / nu, 1)))
            else:
                mkface(bm, uvl, (rows[j][i], rows[j][i2], rows[j + 1][i2], rows[j + 1][i]),
                       (U(i / nu, j / nv), U((i + 1) / nu, j / nv), U((i + 1) / nu, (j + 1) / nv), U(i / nu, (j + 1) / nv)))
    rmean = (radii[0] + radii[1] + radii[2]) / 3
    return (2 * math.pi * rmean, math.pi * rmean)


def polar_cap(bm, c, radii, basis, nth=12, nphi=32, theta_max=108.0, rect=(0, 0, 1, 1), phi0=0.0, phi1=2 * math.pi):
    """Front cap of an ellipsoid (pole = local +X) with polar UVs: the island centre is the pole (eyes, domed plates)."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    M = basis @ Matrix.Diagonal(radii)
    c = V(c)
    tm = rad(theta_max)
    full = abs((phi1 - phi0) - 2 * math.pi) < 1e-6
    nv = nphi if full else nphi + 1

    def pt(th, ph):
        return c + M @ V((math.cos(th), math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph)))

    def uv(th, ph):
        r = 0.5 * th / tm
        return U(0.5 + r * math.cos(ph), 0.5 + r * math.sin(ph))
    pole = bm.verts.new(pt(0, 0))
    rings = [[bm.verts.new(pt(tm * j / nth, phi0 + (phi1 - phi0) * i / nphi)) for i in range(nv)] for j in range(1, nth + 1)]
    for i in range(nphi):
        i2 = (i + 1) % nv
        ph0, ph1 = phi0 + (phi1 - phi0) * i / nphi, phi0 + (phi1 - phi0) * (i + 1) / nphi
        mkface(bm, uvl, (pole, rings[0][i], rings[0][i2]), (uv(0, 0), uv(tm / nth, ph0), uv(tm / nth, ph1)))
        for j in range(nth - 1):
            th0, th1 = tm * (j + 1) / nth, tm * (j + 2) / nth
            mkface(bm, uvl, (rings[j][i], rings[j + 1][i], rings[j + 1][i2], rings[j][i2]), (uv(th0, ph0), uv(th1, ph0), uv(th1, ph1), uv(th0, ph1)))
    rr = (radii[1] + radii[2]) / 2
    return (2 * rr * 1.1, 2 * rr * 1.1)


def orient_outward(bm, center):
    center = V(center)
    for f in bm.faces:
        if f.normal.dot(f.calc_center_median() - center) < 0:
            f.normal_flip()


def limb(bm, pts, radii, sides=12, sub=4, caps=(True, True), capn=3, ref=(1, 0, 0), phase=0.0, rect=(0, 0, 1, 1)):
    """Smooth tube along a Catmull-Rom path with per-point (round or elliptical) radii, rounded caps and UVs
    (u around, v along). Returns UV size (m): (mean circumference, length)."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    path = catmull(pts, sub)
    rr = catmull([(r, r, 0) if not isinstance(r, tuple) else (r[0], r[1], 0) for r in radii], sub)
    n = len(path)
    st = []
    Nn = None
    s_acc = 0.0
    for i in range(n):
        T = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        if Nn is None:
            r0 = V(ref)
            if abs(r0.dot(T)) > 0.9:
                r0 = V((0, 1, 0))
            Nn = (r0 - T * r0.dot(T)).normalized()
        else:
            Nn = (Nn - T * Nn.dot(T)).normalized()
        B = T.cross(Nn)
        if i:
            s_acc += (path[i] - path[i - 1]).length
        st.append((path[i], T, Nn, B, max(0.002, rr[i].x), max(0.002, rr[i].y), s_acc))
    L = s_acc
    rings = []

    def ring(p, Nn, B, ra, rb):
        return [bm.verts.new(p + Nn * (ra * math.cos(phase + 2 * math.pi * k / sides)) + B * (rb * math.sin(phase + 2 * math.pi * k / sides))) for k in range(sides)]

    p, T, Nn, B, ra, rb, s = st[0]
    r0m = (ra + rb) / 2
    pole0 = None
    s_start = 0.0
    if caps[0]:
        for j in range(capn, 0, -1):
            phi = (math.pi / 2) * (j / (capn + 1))
            rings.append((ring(p - T * r0m * math.sin(phi), Nn, B, ra * math.cos(phi), rb * math.cos(phi)), -r0m * math.sin(phi)))
        pole0 = bm.verts.new(p - T * r0m)
        s_start = -r0m
    for (p, T, Nn, B, ra, rb, s) in st:
        rings.append((ring(p, Nn, B, ra, rb), s))
    p, T, Nn, B, ra, rb, s = st[-1]
    r1m = (ra + rb) / 2
    pole1 = None
    s_end = L
    if caps[1]:
        for j in range(1, capn + 1):
            phi = (math.pi / 2) * (j / (capn + 1))
            rings.append((ring(p + T * r1m * math.sin(phi), Nn, B, ra * math.cos(phi), rb * math.cos(phi)), L + r1m * math.sin(phi)))
        pole1 = bm.verts.new(p + T * r1m)
        s_end = L + r1m
    span = max(1e-6, s_end - s_start)
    vv = lambda s_: (s_ - s_start) / span
    for (a, sa), (b, sb) in zip(rings[:-1], rings[1:]):
        for k in range(sides):
            k2 = (k + 1) % sides
            mkface(bm, uvl, (a[k], a[k2], b[k2], b[k]), (U(k / sides, vv(sa)), U((k + 1) / sides, vv(sa)), U((k + 1) / sides, vv(sb)), U(k / sides, vv(sb))))
    if pole0:
        a, sa = rings[0]
        for k in range(sides):
            mkface(bm, uvl, (pole0, a[(k + 1) % sides], a[k]), (U((k + 0.5) / sides, 0), U((k + 1) / sides, vv(sa)), U(k / sides, vv(sa))))
    if pole1:
        a, sa = rings[-1]
        for k in range(sides):
            mkface(bm, uvl, (pole1, a[k], a[(k + 1) % sides]), (U((k + 0.5) / sides, 1), U(k / sides, vv(sa)), U((k + 1) / sides, vv(sa))))
    if not caps[0]:
        a, sa = rings[0]
        mkface(bm, uvl, a[::-1], [U(0.5 + 0.5 * math.cos(2 * math.pi * k / sides), 0.02) for k in range(sides)][::-1])
    if not caps[1]:
        a, sa = rings[-1]
        mkface(bm, uvl, a, [U(0.5 + 0.5 * math.cos(2 * math.pi * k / sides), 0.98) for k in range(sides)])
    ravg = sum((max(r.x, 0.002) + max(r.y, 0.002)) / 2 for r in rr) / len(rr)
    return (2 * math.pi * ravg, span)


def loop_tube(bm, c, rx, ry, r, nseg=24, sides=8, dz=None, rz=None, rect=(0, 0, 1, 1)):
    """Closed elliptical torus-like tube in the XY plane. UV: u around the loop, v around the tube."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    c = V(c)
    rz = r if rz is None else rz
    rings = []
    for i in range(nseg):
        a = 2 * math.pi * (i / nseg + 0.5)
        p = c + V((rx * math.cos(a), ry * math.sin(a), (dz(a) if dz else 0.0)))
        rd = V((math.cos(a), math.sin(a), 0))
        rings.append([bm.verts.new(p + rd * (r * math.cos(2 * math.pi * k / sides)) + V((0, 0, 1)) * (rz * math.sin(2 * math.pi * k / sides))) for k in range(sides)])
    for i in range(nseg):
        a, b = rings[i], rings[(i + 1) % nseg]
        for k in range(sides):
            k2 = (k + 1) % sides
            mkface(bm, uvl, (a[k], a[k2], b[k2], b[k]), (U(i / nseg, k / sides), U(i / nseg, (k + 1) / sides), U((i + 1) / nseg, (k + 1) / sides), U((i + 1) / nseg, k / sides)))
    circ = 2 * math.pi * math.sqrt((rx * rx + ry * ry) / 2)
    return (circ, 2 * math.pi * (r + rz) / 2)


def torus(bm, c, axis, R, r, nseg=16, sides=6, rect=(0, 0, 1, 1), ru=None, rv=None):
    """Torus about `axis`; ru/rv optional ellipse semi-axes (instead of R) along two in-plane directions."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    c, ax = V(c), V(axis).normalized()
    ref = V((1, 0, 0)) if abs(ax.x) < 0.9 else V((0, 1, 0))
    u = (ref - ax * ref.dot(ax)).normalized()
    w = ax.cross(u)
    ru = R if ru is None else ru
    rv = R if rv is None else rv
    rings = []
    for i in range(nseg):
        a = 2 * math.pi * i / nseg
        rd = u * math.cos(a) + w * math.sin(a)
        centre = c + u * (ru * math.cos(a)) + w * (rv * math.sin(a))
        nrm = (u * (math.cos(a) / ru) + w * (math.sin(a) / rv)).normalized()
        rings.append([bm.verts.new(centre + nrm * (r * math.cos(2 * math.pi * k / sides)) + ax * (r * math.sin(2 * math.pi * k / sides))) for k in range(sides)])
    for i in range(nseg):
        a, b = rings[i], rings[(i + 1) % nseg]
        for k in range(sides):
            k2 = (k + 1) % sides
            mkface(bm, uvl, (a[k], a[k2], b[k2], b[k]), (U(i / nseg, k / sides), U(i / nseg, (k + 1) / sides), U((i + 1) / nseg, (k + 1) / sides), U((i + 1) / nseg, k / sides)))
    return (2 * math.pi * (ru + rv) / 2, 2 * math.pi * r)


def strip(bm, pts, half, thick, thickdir=(0, 1, 0), sub=3, pointed=True, ripple=None, rect=(0, 0, 1, 1), cup=0.0):
    """Leaf/ribbon blade (4 verts per row: L, top, R, bottom). UV: u across (top surface 0..0.5, bottom 0.5..1), v along.
    `cup` raises the side edges relative to the midrib (a V/boat section). Returns UV size (m)."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    path = catmull(pts, sub)
    n = len(path)
    td = V(thickdir).normalized()
    rows = []
    wmax = 0.0
    sv = [0.0]
    for i in range(1, n):
        sv.append(sv[-1] + (path[i] - path[i - 1]).length)
    L = sv[-1]
    for i, p in enumerate(path):
        t = i / (n - 1)
        T = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        wd = T.cross(td).normalized()
        w = max(0.0, half(t))
        if ripple:
            w *= 1.0 + ripple(t)
        wmax = max(wmax, w)
        th = thick * (1 - 0.6 * t)
        if pointed and i == n - 1:
            rows.append(([bm.verts.new(p)], sv[i] / L))
            continue
        lift = td * (cup * w)
        rows.append(([bm.verts.new(p + wd * w + lift), bm.verts.new(p + td * th), bm.verts.new(p - wd * w + lift), bm.verts.new(p - td * th)], sv[i] / L))
    ustart = (0.0, 0.25, 0.5, 0.75)
    uend = (0.25, 0.5, 0.75, 1.0)
    for (a, va), (b, vb) in zip(rows[:-1], rows[1:]):
        for k in range(4):
            if len(b) == 1:
                mkface(bm, uvl, (a[k], a[(k + 1) % 4], b[0]), (U(ustart[k], va), U(uend[k], va), U((ustart[k] + uend[k]) / 2, vb)))
            else:
                mkface(bm, uvl, (a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]), (U(ustart[k], va), U(uend[k], va), U(uend[k], vb), U(ustart[k], vb)))
    a0, _ = rows[0]
    mkface(bm, uvl, a0[::-1], [U(0.5, 0.0)] * 4)
    return (4 * wmax, L)


def thorn(bm, base, tip, r, sides=7, bulge=0.0, curve=None):
    """Tapered spike from `base` to `tip` (smooth cone with a rounded base cap). curve = lateral offset at mid-length."""
    base, tip = V(base), V(tip)
    mid = (base + tip) / 2
    if curve is not None:
        mid = mid + V(curve)
    pts = [base, mid, tip]
    return limb(bm, pts, [r, r * (0.62 + bulge), max(0.0012, r * 0.06)], sides=sides, sub=3, capn=2, caps=(True, False))



def star_mesh(bm, centre, u, v, r_out, r_in, points=4, thick=0.03):
    """Flat extruded star in the plane spanned by u, v; planar UVs (0..1 over the bounding square)."""
    uvl = bm.loops.layers.uv.verify()
    c, u, v = V(centre), V(u).normalized(), V(v).normalized()
    w = u.cross(v).normalized()
    top, bot, uvs = [], [], []
    for i in range(points * 2):
        a = PI_ * i / points
        r = r_out if i % 2 == 0 else r_in
        p = c + u * (r * math.cos(a)) + v * (r * math.sin(a))
        top.append(bm.verts.new(p + w * thick))
        bot.append(bm.verts.new(p - w * thick))
        uvs.append((0.5 + 0.5 * r * math.cos(a) / r_out, 0.5 + 0.5 * r * math.sin(a) / r_out))
    n = len(top)
    ct, cb = bm.verts.new(c + w * thick * 1.6), bm.verts.new(c - w * thick * 1.6)
    cuv = (0.5, 0.5)
    for i in range(n):
        j = (i + 1) % n
        mkface(bm, uvl, (top[i], top[j], ct), (uvs[i], uvs[j], cuv))
        mkface(bm, uvl, (bot[j], bot[i], cb), (uvs[j], uvs[i], cuv))
        mkface(bm, uvl, (top[i], bot[i], bot[j], top[j]), (uvs[i], uvs[i], uvs[j], uvs[j]))
    return (2 * r_out, 2 * r_out)


PI_ = math.pi


def displace(obj_bm, fn):
    """fn(co: Vector, normal: Vector, uv: (u, v)) -> offset along the normal in metres. Applied per vertex (uses the first loop's UV)."""
    uvl = obj_bm.loops.layers.uv.verify()
    obj_bm.normal_update()
    new = {}
    for v in obj_bm.verts:
        if not v.link_loops:
            continue
        uv = v.link_loops[0][uvl].uv
        new[v.index] = fn(v.co.copy(), v.normal.copy(), (uv.x, uv.y))
    for v in obj_bm.verts:
        if v.index in new:
            v.co += v.normal * new[v.index]
    obj_bm.normal_update()


def smooth_normals_keep(bm):
    for f in bm.faces:
        f.smooth = True


# ------------------------------------------------------------------------------------------------------- part registry
class Part:
    def __init__(self, name, obj, atlas, mat, size, painter, density, periodic, bake, args, bone, wfn, shadow, pop, group=None):
        self.name, self.obj, self.atlas, self.mat, self.size, self.painter = name, obj, atlas, mat, size, painter
        self.density, self.periodic, self.bake, self.args = density, periodic, bake, args or {}
        self.bone, self.wfn, self.shadow, self.pop = bone, wfn, shadow, pop
        self.group = group  # static-build join group (shots: 'Seed' / 'Wave'); None = join per material
        self.rect = None


def sbm():
    bm = bmesh.new()
    bm.loops.layers.uv.verify()
    return bm


def new_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def chain_u(p, joints):
    best = None
    for i in range(len(joints) - 1):
        a, b = V(joints[i]), V(joints[i + 1])
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        d = (a + ab * t - p).length_squared
        if best is None or d < best[0]:
            best = (d, i + t)
    return best[1]


def chain(p, joints, bones, hw):
    """Smooth linear-blend weights along a bone chain. joints: n+1 points for n bones."""
    u = chain_u(p, joints)
    n = len(bones)
    hws = hw if isinstance(hw, (list, tuple)) else [hw] * max(1, n - 1)
    b = [1.0] + [sm((u - (j - hws[j - 1])) / (2 * hws[j - 1])) for j in range(1, n)] + [0.0]
    return {bones[i]: b[i] * (1 - b[i + 1]) for i in range(n)}


# ================================================================================================== ATLAS PACKING
def shelf_pack(items, S, pad, scale):
    its = []
    for p in items:
        w = int(math.ceil(p.size[0] * scale * p.density)) + 2 * pad
        h = int(math.ceil(p.size[1] * scale * p.density)) + 2 * pad
        its.append([p, max(w, 16 + 2 * pad), max(h, 16 + 2 * pad)])
    its.sort(key=lambda it: (-it[2], -it[1]))
    x = y = rowh = 0
    out = []
    for p, w, h in its:
        if w > S:
            return None
        if x + w > S:
            x, y, rowh = 0, y + rowh, 0
        if y + h > S:
            return None
        out.append((p, x, y, w, h))
        x += w
        rowh = max(rowh, h)
    return out


def pack_atlas(items, S, pad):
    lo, hi = 20.0, 6000.0
    best = None
    for _ in range(24):
        mid = (lo + hi) / 2
        r = shelf_pack(items, S, pad, mid)
        if r:
            best, lo = (mid, r), mid
        else:
            hi = mid
    scale, rects = best
    for p, x, y, w, h in rects:
        p.rect = (x, y, w, h)
    return scale


def remap_uv(p, S, pad):
    x, y, w, h = p.rect
    layer = p.obj.data.uv_layers[0]
    n = len(layer.data)
    uv = np.empty(n * 2, np.float32)
    layer.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    uv[:, 0] = (x + pad + uv[:, 0] * (w - 2 * pad)) / S
    uv[:, 1] = (y + pad + uv[:, 1] * (h - 2 * pad)) / S
    layer.data.foreach_set('uv', uv.ravel())


def seed_of(name):
    return sum(ord(ch) * (i + 3) for i, ch in enumerate(name)) % 9973


def blur(a, passes=2):
    for _ in range(passes):
        a = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) * 0.25
        a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) * 0.25
    return a


def make_image(name, arr, noncolor, alpha=None):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=alpha is not None)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    if alpha is not None:
        rgba[..., 3] = np.clip(alpha, 0, 1)
        im.alpha_mode = 'STRAIGHT'
    im.pixels.foreach_set(rgba.ravel())
    im.pack()
    return im


# ============================================================================================================ BUILDER
class Builder:
    """One creature: parts -> atlas -> paint -> AO -> materials -> weights -> join -> rig -> clips -> GLB."""

    def __init__(self, name, box=None, atlas=1024, wing_atlas=0, ao_dist=0.12, ao_samples=8, webp=84):
        kit.reset()
        self.name, self.box = name, box
        self.S = atlas
        self.WS = wing_atlas
        self.pad = max(3, atlas // 340)
        self.ao_dist, self.ao_samples, self.webp = ao_dist, ao_samples, webp
        self.parts = []
        self.bone_defs = []
        self.mat_specs = {}
        self.clips = []
        self.painters = {}

    # -- materials
    def material(self, key, emissive=0.0, double=False, no_outline=False, atlas='A', alpha=False, rough_bias=0.0):
        self.mat_specs[key] = dict(emissive=emissive, double=double, no_outline=no_outline, atlas=atlas, alpha=alpha, rough_bias=rough_bias)

    # -- bones
    def bone(self, name, head, tail, parent=None, roll=0.0):
        self.bone_defs.append((name, tuple(head), tuple(tail), parent, roll))

    # -- parts
    def part(self, name, bm, size, painter, mat='main', bone=None, wfn=None, density=1.0, periodic=False, bake=True, closed=True,
             center=None, args=None, shadow='#7a3f2a', pop=None, atlas=None, group=None):
        if closed:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        elif center is not None:
            orient_outward(bm, center)
        ob = new_obj(name, bm)
        spec = self.mat_specs[mat]
        pt = Part(name, ob, atlas or spec['atlas'], mat, size, painter, density, periodic, bake and pop is None, args, bone, wfn, shadow, pop, group)
        self.parts.append(pt)
        return pt

    # -------------------------------------------------------------------------------------------------- build
    def _paint_atlas(self, key, S):
        col = np.full((S, S, 3), 0.5, np.float32)
        nrm = np.zeros((S, S, 3), np.float32)
        nrm[..., 0] = nrm[..., 1] = 0.5
        nrm[..., 2] = 1.0
        orm = np.zeros((S, S, 3), np.float32)
        orm[..., 0] = 1.0
        orm[..., 1] = 0.8
        emi = np.zeros((S, S, 3), np.float32)
        shd = np.ones((S, S, 3), np.float32)
        alpha = np.ones((S, S), np.float32)
        for p in [q for q in self.parts if q.atlas == key]:
            x, y, w, h = p.rect
            ctx = Ctx(w, h, p.size[0], p.size[1], self.pad, self.pad, p.periodic, seed_of(p.name))
            o = p.painter(ctx, **p.args)
            col[y:y + h, x:x + w] = np.clip(o['c'], 0, 1)
            hh = o['h']
            if p.periodic:
                gx = (np.roll(hh, -1, axis=1) - np.roll(hh, 1, axis=1)) * 0.5 * ctx.pxm
            else:
                gx = np.gradient(hh, axis=1) * ctx.pxm
            gy = np.gradient(hh, axis=0) * ctx.pxm
            nx, ny, nz = -gx, -gy, np.ones_like(gx)
            ln = np.sqrt(nx * nx + ny * ny + nz * nz)
            nrm[y:y + h, x:x + w, 0] = nx / ln * 0.5 + 0.5
            nrm[y:y + h, x:x + w, 1] = ny / ln * 0.5 + 0.5
            nrm[y:y + h, x:x + w, 2] = nz / ln * 0.5 + 0.5
            orm[y:y + h, x:x + w, 1] = np.clip(o['r'], 0.04, 1)
            orm[y:y + h, x:x + w, 2] = np.clip(o['m'], 0, 1)
            if 'e' in o:
                emi[y:y + h, x:x + w] = np.clip(o['e'], 0, 1)
            if 'a' in o:
                alpha[y:y + h, x:x + w] = np.clip(o['a'], 0, 1)
            shd[y:y + h, x:x + w] = hs(p.shadow)
        return col, nrm, orm, emi, shd, alpha

    def _ao_bake(self, key_sizes):
        sc = bpy.context.scene
        sc.render.engine = 'CYCLES'
        sc.cycles.device = 'CPU'
        sc.cycles.samples = self.ao_samples
        sc.cycles.use_denoising = False
        sc.render.film_transparent = False
        mats, imgs = {}, {}
        for key, S in key_sizes.items():
            img = bpy.data.images.new('ao' + key, S, S, float_buffer=True, alpha=False)
            img.colorspace_settings.name = 'Non-Color'
            img.pixels.foreach_set(np.ones(S * S * 4, np.float32))
            imgs[key] = img
            mat = bpy.data.materials.new('BakeAO' + key)
            mat.use_nodes = True
            nt = mat.node_tree
            nt.nodes.clear()
            aon = nt.nodes.new('ShaderNodeAmbientOcclusion')
            aon.inputs['Distance'].default_value = self.ao_dist
            aon.samples = 24
            em = nt.nodes.new('ShaderNodeEmission')
            out = nt.nodes.new('ShaderNodeOutputMaterial')
            tx = nt.nodes.new('ShaderNodeTexImage')
            tx.image = img
            nt.links.new(aon.outputs['Color'], em.inputs['Color'])
            nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
            nt.nodes.active = tx
            mats[key] = mat
        for o in list(bpy.context.selected_objects):
            o.select_set(False)
        sel = []
        for p in self.parts:
            if p.bake and p.atlas in mats:
                p.obj.data.materials.clear()
                p.obj.data.materials.append(mats[p.atlas])
                p.obj.select_set(True)
                sel.append(p.obj)
            else:
                p.obj.hide_render = True
                p.obj.hide_viewport = True
        bpy.context.view_layer.objects.active = sel[0]
        bpy.ops.object.bake(type='EMIT', margin=self.pad * 2, margin_type='EXTEND', use_clear=False)
        for p in self.parts:
            p.obj.hide_render = False
            p.obj.hide_viewport = False
            p.obj.data.materials.clear()
        out = {}
        for key, S in key_sizes.items():
            px = np.empty(S * S * 4, np.float32)
            imgs[key].pixels.foreach_get(px)
            out[key] = blur(np.clip(px.reshape(S, S, 4)[..., 0], 0, 1), 1)
        return out

    def build(self, do_ao=True):
        # 1. popper shrink (authored at final size around their bone head; scaled x60 by the bone inside their clips)
        for p in self.parts:
            if p.pop is not None:
                c = V(p.pop)
                for v in p.obj.data.vertices:
                    v.co = c + (v.co - c) / POP
                p.obj.data.update()
        self.bounds = self._bounds()
        # 2. pack
        sizes = {'A': self.S}
        if self.WS:
            sizes['W'] = self.WS
        for key, S in sizes.items():
            items = [p for p in self.parts if p.atlas == key]
            if not items:
                continue
            sc_ = pack_atlas(items, S, self.pad)
            tick('%s atlas %s: %d parts, %.0f px/m' % (self.name, key, len(items), sc_))
            for p in items:
                remap_uv(p, S, self.pad)
        # 3. paint
        tex = {}
        for key, S in sizes.items():
            if any(p.atlas == key for p in self.parts):
                tex[key] = self._paint_atlas(key, S)
        tick('painted')
        # 4. AO
        ao = {}
        if do_ao and os.environ.get('FOES_AO', '1') != '0':
            ao = self._ao_bake({k: v for k, v in sizes.items() if k == 'A'})
            tick('AO baked')
        final = {}
        for key, S in sizes.items():
            if key not in tex:
                continue
            col, nrm, orm, emi, shd, alpha = tex[key]
            if key in ao:
                occ = np.clip((1.0 - ao[key]) ** 0.9 * 1.25, 0, 1)[..., None]
                col = col * (1.0 - occ * (1.0 - shd))
            lum = (col * np.array([0.299, 0.587, 0.114], np.float32)).sum(-1, keepdims=True)
            col = np.clip(lum + (col - lum) * 1.16, 0, 1) ** 1.10
            if key == 'A':
                half = S // 2
                orm = orm.reshape(half, 2, half, 2, 3).mean((1, 3))
                emi = emi.reshape(half, 2, half, 2, 3).mean((1, 3))
            final[key] = (np.clip(col, 0, 1), nrm, orm, emi, alpha)
        # 5. images + materials
        IMG = {}
        for key, (col, nrm, orm, emi, alpha) in final.items():
            if key == 'A':
                IMG[key] = {'c': make_image(self.name + 'Color', col, False), 'n': make_image(self.name + 'Normal', nrm, True),
                            'o': make_image(self.name + 'ORM', orm, True), 'e': make_image(self.name + 'Emissive', emi, False) if emi.max() > 0.01 else None}
            else:
                IMG[key] = {'c': make_image(self.name + 'Wing', col, False, alpha=alpha), 'e': make_image(self.name + 'WingGlow', emi, False) if emi.max() > 0.01 else None}
        self.IMG = IMG
        self.MATS = {k: self._make_material(k, spec) for k, spec in self.mat_specs.items()}
        for p in self.parts:
            p.obj.data.materials.append(self.MATS[p.mat])
        if os.environ.get('FOES_DUMP'):
            dump = os.environ['FOES_DUMP']
            os.makedirs(dump, exist_ok=True)
            for key, d in IMG.items():
                for kind, im in d.items():
                    if im is None:
                        continue
                    im.filepath_raw = os.path.join(dump, '%s_%s_%s.png' % (self.name.lower(), key, kind))
                    im.file_format = 'PNG'
                    im.save()
        # 6. rig + weights + join
        per = []
        for p in self.parts:
            p.obj.data.calc_loop_triangles()
            per.append((len(p.obj.data.loop_triangles), p.name))
        per.sort(reverse=True)
        print('   biggest parts:', ', '.join('%s %d' % (n, t) for t, n in per[:10]))
        for o in list(bpy.context.selected_objects):
            o.select_set(False)
        self.arm = kit.rig(self.name + 'Rig', self.bone_defs)
        self.arm.name = self.name + 'Rig'
        names = {b[0] for b in self.bone_defs}
        for p in self.parts:
            o = p.obj
            if p.wfn is None:
                assert p.bone in names, 'unknown bone %s (%s)' % (p.bone, p.name)
                vg = o.vertex_groups.new(name=p.bone)
                vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
            else:
                for v in o.data.vertices:
                    w = p.wfn(v.co.copy())
                    items = sorted(((k, x) for k, x in w.items() if x > 0.004), key=lambda kv: -kv[1])[:4]
                    tot = sum(x for _, x in items)
                    for k, x in items:
                        assert k in names, k
                        g = o.vertex_groups.get(k) or o.vertex_groups.new(name=k)
                        g.add([v.index], x / tot, 'REPLACE')
        self.meshes = []
        order = list(self.mat_specs)
        for key in order:
            objs = [p.obj for p in self.parts if p.mat == key]
            if not objs:
                continue
            for o in list(bpy.context.selected_objects):
                o.select_set(False)
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.join()
            j = bpy.context.active_object
            j.name = '%s_%s' % (self.name, key)
            j.data.name = j.name
            md = j.modifiers.new('Armature', 'ARMATURE')
            md.object = self.arm
            j.parent = self.arm
            self.meshes.append(j)
        bpy.context.view_layer.update()
        self.rest = {b.name: b.matrix_local.to_3x3() for b in self.arm.data.bones}
        self.tris = stats(self.meshes)
        tick('%s: %d tris, %d verts, %d bones' % (self.name, self.tris, sum(len(m.data.vertices) for m in self.meshes), len(self.bone_defs)))

    def _bounds(self):
        lo = V((1e9, 1e9, 1e9))
        hi = V((-1e9, -1e9, -1e9))
        for p in self.parts:
            if p.pop is not None:
                continue
            for v in p.obj.data.vertices:
                for k in range(3):
                    lo[k] = min(lo[k], v.co[k])
                    hi[k] = max(hi[k], v.co[k])
        return lo, hi

    def _make_material(self, key, spec):
        mat = bpy.data.materials.new('%s_%s' % (self.name, key))
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes['Principled BSDF']
        img = self.IMG[spec['atlas']]

        def tx(im, y):
            t = nt.nodes.new('ShaderNodeTexImage')
            t.image = im
            t.location = (-700, y)
            return t
        tc = tx(img['c'], 300)
        nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
        if spec['alpha']:
            nt.links.new(tc.outputs['Alpha'], bsdf.inputs['Alpha'])
            mat.blend_method = 'BLEND'
            try:
                mat.surface_render_method = 'BLENDED'
            except Exception:
                pass
            try:
                mat.show_transparent_back = False
            except Exception:
                pass
        if 'n' in img:
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nt.links.new(tx(img['n'], 0).outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
            sp = nt.nodes.new('ShaderNodeSeparateColor')
            nt.links.new(tx(img['o'], -300).outputs['Color'], sp.inputs['Color'])
            nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness'])
            nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
        else:
            bsdf.inputs['Roughness'].default_value = 0.5
        if spec['emissive'] > 0 and img.get('e') is not None:
            nt.links.new(tx(img['e'], -600).outputs['Color'], bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = spec['emissive']
        else:
            bsdf.inputs['Emission Strength'].default_value = 0.0
        bsdf.inputs['Specular IOR Level'].default_value = 0.35
        mat.use_backface_culling = not (spec['double'] or spec['alpha'])
        if spec['no_outline']:
            mat['noOutline'] = 1
        return mat

    # -------------------------------------------------------------------------------------------------- animation
    def localize(self, spec, prev):
        """World-axis spec {bone: {'rot': deg xyz, 'loc': m xyz, 'sc': s|(sx,sy,sz)}} -> kit.action's bone-local form."""
        out = {}
        for bone, t in spec.items():
            B = self.rest[bone]
            Bi = B.inverted()
            d = {}
            if 'rot' in t:
                rx, ry, rz = (math.radians(a) for a in t['rot'])
                R = Euler((rx, ry, rz), 'XYZ').to_matrix()
                Ml = Bi @ R @ B
                eu = Ml.to_euler('XYZ', prev.get(bone, Euler((0, 0, 0), 'XYZ')))
                prev[bone] = eu
                d['rot'] = (eu.x, eu.y, eu.z)
            if 'loc' in t:
                lv = Bi @ Vector(t['loc'])
                d['loc'] = (lv.x, lv.y, lv.z)
            if 'sc' in t:
                s = t['sc']
                if isinstance(s, (int, float)):
                    s = (s, s, s)
                loc = []
                for i in range(3):
                    col = B.col[i]
                    loc.append(math.sqrt(sum((col[j] ** 2) * (s[j] ** 2) for j in range(3))))
                d['scale'] = tuple(loc)
            out[bone] = d
        return out

    def once(self, name, keys):
        """keys: {1-based frame: spec}; exported 0-based so the clip starts at t=0."""
        prev = {}
        frames = {f - 1: self.localize(spec, prev) for f, spec in sorted(keys.items())}
        kit.action(self.arm, name, frames, loop=False)
        self.clips.append((name, min(keys), max(keys), False))

    def loop(self, name, n, fn):
        """n-frame loop: keys 0..n, key n == key 0. fn(frame, phase) -> spec."""
        prev = {}
        frames = {}
        for f in range(0, n):
            frames[f] = self.localize(fn(f + 1, f / n), prev)
        frames[n] = frames[0]
        kit.action(self.arm, name, frames, loop=False)
        self.clips.append((name, 0, n, True))

    def build_static(self, do_ao=True):
        """Same atlas/paint/AO/material path as build(), but no rig: parts are joined per group
        (object named = group, keeps all material slots) for node-animated props like the shots."""
        self.bounds = self._bounds()
        sizes = {'A': self.S}
        if self.WS:
            sizes['W'] = self.WS
        for key, S in sizes.items():
            items = [p for p in self.parts if p.atlas == key]
            if not items:
                continue
            sc_ = pack_atlas(items, S, self.pad)
            tick('%s atlas %s: %d parts, %.0f px/m' % (self.name, key, len(items), sc_))
            for p in items:
                remap_uv(p, S, self.pad)
        tex = {}
        for key, S in sizes.items():
            if any(p.atlas == key for p in self.parts):
                tex[key] = self._paint_atlas(key, S)
        tick('painted')
        ao = {}
        if do_ao and os.environ.get('FOES_AO', '1') != '0':
            ao = self._ao_bake({k: v for k, v in sizes.items() if k == 'A'})
            tick('AO baked')
        final = {}
        for key, S in sizes.items():
            if key not in tex:
                continue
            col, nrm, orm, emi, shd, alpha = tex[key]
            if key in ao:
                occ = np.clip((1.0 - ao[key]) ** 0.9 * 1.25, 0, 1)[..., None]
                col = col * (1.0 - occ * (1.0 - shd))
            lum = (col * np.array([0.299, 0.587, 0.114], np.float32)).sum(-1, keepdims=True)
            col = np.clip(lum + (col - lum) * 1.16, 0, 1) ** 1.10
            if key == 'A':
                half = S // 2
                orm = orm.reshape(half, 2, half, 2, 3).mean((1, 3))
                emi = emi.reshape(half, 2, half, 2, 3).mean((1, 3))
            final[key] = (np.clip(col, 0, 1), nrm, orm, emi, alpha)
        IMG = {}
        for key, (col, nrm, orm, emi, alpha) in final.items():
            if key == 'A':
                IMG[key] = {'c': make_image(self.name + 'Color', col, False), 'n': make_image(self.name + 'Normal', nrm, True),
                            'o': make_image(self.name + 'ORM', orm, True), 'e': make_image(self.name + 'Emissive', emi, False) if emi.max() > 0.01 else None}
            else:
                IMG[key] = {'c': make_image(self.name + 'Wing', col, False, alpha=alpha), 'e': make_image(self.name + 'WingGlow', emi, False) if emi.max() > 0.01 else None}
        self.IMG = IMG
        self.MATS = {k: self._make_material(k, spec) for k, spec in self.mat_specs.items()}
        for p in self.parts:
            p.obj.data.materials.append(self.MATS[p.mat])
        per = []
        for p in self.parts:
            p.obj.data.calc_loop_triangles()
            per.append((len(p.obj.data.loop_triangles), p.name))
        per.sort(reverse=True)
        print('   biggest parts:', ', '.join('%s %d' % (n, t) for t, n in per[:10]))
        self.meshes = []
        groups = []
        for p in self.parts:
            g = p.group or p.mat
            if g not in groups:
                groups.append(g)
        for g in groups:
            objs = [p.obj for p in self.parts if (p.group or p.mat) == g]
            for o in list(bpy.context.selected_objects):
                o.select_set(False)
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.join()
            j = bpy.context.active_object
            j.name = g
            j.data.name = g
            self.meshes.append(j)
        bpy.context.view_layer.update()
        self.tris = stats(self.meshes)
        tick('%s: %d tris, %d verts, %d nodes' % (self.name, self.tris, sum(len(m.data.vertices) for m in self.meshes), len(self.meshes)))

    def obj_loop(self, obj, name, n, fn, linear=False):
        """Node-level loop clip: fn(frame, phase) -> {'rot': deg xyz, 'loc': m xyz, 'sc': s|(sx,sy,sz)};
        keys 0..n with n == 0 so the loop closes exactly."""
        obj.animation_data_create()
        act = bpy.data.actions.new(name)
        obj.animation_data.action = act
        obj.rotation_mode = 'XYZ'
        for f in range(0, n + 1):
            sp = fn(f, (f % n) / n if f < n else 1.0)
            obj.rotation_euler = tuple(math.radians(a) for a in sp.get('rot', (0, 0, 0)))
            obj.location = sp.get('loc', (0, 0, 0))
            sc = sp.get('sc', (1, 1, 1))
            obj.scale = (sc, sc, sc) if isinstance(sc, (int, float)) else sc
            obj.keyframe_insert('rotation_euler', frame=f)
            obj.keyframe_insert('location', frame=f)
            obj.keyframe_insert('scale', frame=f)
        if linear:
            for fc in act.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = 'LINEAR'
        track = obj.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        obj.animation_data.action = None
        act.use_fake_user = True
        obj.rotation_euler = (0, 0, 0)
        obj.location = (0, 0, 0)
        obj.scale = (1, 1, 1)
        self.clips.append((name, 0, n, True))

    def export_static(self, filename, tri_limit=None):
        lo, hi = self.bounds
        print('BOUNDS', self.name, 'x %.2f..%.2f (w %.2f)' % (lo.x, hi.x, hi.x - lo.x), 'y %.2f..%.2f' % (lo.y, hi.y), 'z %.2f..%.2f (h %.2f)' % (lo.z, hi.z, hi.z - lo.z), 'box', self.box)
        print('MODEL', self.name, 'tris', self.tris, 'limit', tri_limit, 'nodes', [m.name for m in self.meshes], 'clips', [c[0] for c in self.clips])
        if tri_limit and self.tris > tri_limit:
            raise SystemExit('triangle budget exceeded: %d > %d' % (self.tris, tri_limit))
        return export_gltf(filename, self.meshes, self.webp)

    def export(self, filename, tri_limit=None):
        lo, hi = self.bounds
        print('BOUNDS', self.name, 'x %.2f..%.2f (w %.2f)' % (lo.x, hi.x, hi.x - lo.x), 'y %.2f..%.2f' % (lo.y, hi.y), 'z %.2f..%.2f (h %.2f)' % (lo.z, hi.z, hi.z - lo.z), 'box', self.box)
        print('MODEL', self.name, 'tris', self.tris, 'limit', tri_limit, 'bones', len(self.bone_defs), 'clips', [c[0] for c in self.clips])
        if tri_limit and self.tris > tri_limit:
            raise SystemExit('triangle budget exceeded: %d > %d' % (self.tris, tri_limit))
        return export_gltf(filename, self.meshes + [self.arm], self.webp)


def export_gltf(filename, objs, webp=84):
    os.makedirs(kit.OUT, exist_ok=True)
    path = os.path.join(kit.OUT, filename)
    for o in list(bpy.context.selected_objects):
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_yup=True, export_cameras=False, export_lights=False,
        export_extras=True, export_materials='EXPORT', export_image_format='WEBP', export_image_quality=int(os.environ.get('FOES_WEBP', webp)),
        export_texcoords=True, export_normals=True, export_skins=True, export_force_sampling=True, export_optimize_animation_size=False)
    print('EXPORTED', path, os.path.getsize(path), 'bytes')
    return path
