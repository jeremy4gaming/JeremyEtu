"""Sile v2 - the hero of Journey Next "Echos" (original design, built entirely from code, textures included).

DESIGN NOTES
  Sile is a seed-ceramic messenger (~1.78 m including the leaf cap): round ivory glazed face, big glossy eyes with a painted
  iris, real mouth + brows + eyelids (bones), a leaf-shaped green hood whose crest pulls into a long curved leaf tail, a golden
  stitched coat, a teal woven scarf with two ribbon ends, an amber lantern, mitten hands with fingers, long elegant legs and
  dark teal boots with a rolling toe. A big leaf-veil umbrella (leafVeil) and a mint charge orb (chargeOrb) exist only while
  their clips need them (scaled to ~0 otherwise).
  Faces +X, origin at the feet. His RIGHT arm (the striking one) is on the Blender -Y side, the side the camera sees.

PIPELINE (deterministic, fixed seeds, no external images):
  1. parts are built with bmesh (parametric lofts / ellipsoids, 38 k triangles) with proper per-part UV islands;
  2. the islands are shelf-packed into two 2048^2 atlases (A: cloth, boots, hands, lantern, orb; B: face, eyes, hood, leaf);
  3. every atlas channel is PAINTED procedurally with numpy (cloth weave, stitched seams, dyed gradients, glaze with crazing,
     painted iris + catchlights, leaf veins, leather grain...) together with a height field (-> normal map), roughness/metal
     (packed ORM) and an emissive map (lantern glass, charge orb);
  4. Cycles (CPU) bakes ambient occlusion through an AO shader into each atlas; it is multiplied into the base colour with a
     warm, red-ish shadow tint (cheap "subsurface" warmth, no directional light is baked);
  5. parts are weighted by hand (smooth blends along bone chains), joined per material, skinned, 13+ clips are baked from a
     small pose solver (FK + analytic two-bone leg IK with rolling-foot contact, arm stretch for the punches);
  6. exported as glTF 2.0 PBR with WebP textures (EXT_texture_webp) to wwwroot/models/echo/sile.glb.

Run:  tools/blender/run.sh tools/blender/sile.py        (SILE_AO=0 skips the AO bake, SILE_SIZE=1024 halves the atlases)
"""
import sys, os, math, time, json, struct
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *   # noqa: F401,F403  (bpy, bmesh, Vector, Matrix, Euler, ...)

T0 = time.time()
V = Vector
rad = math.radians
ATLAS = int(os.environ.get('SILE_SIZE', '2048'))
DO_AO = os.environ.get('SILE_AO', '1') != '0'
PAD = max(4, ATLAS // 340)
np.seterr(all='ignore')


def tick(msg):
    print('[%6.1fs] %s' % (time.time() - T0, msg), flush=True)


# ------------------------------------------------------------------------------------------------ colour helpers
def hs(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def sm(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def mixc(a, b, t):
    t = np.asarray(t, dtype=np.float32)
    return a + (b - a) * t[..., None]


def grad(stops, t):
    """Multi-stop gradient: stops = [(pos, hex), ...] ascending; t array -> (...,3)."""
    t = np.asarray(t, dtype=np.float32)
    out = np.zeros(t.shape + (3,), dtype=np.float32) + hs(stops[0][1])
    for (p0, c0), (p1, c1) in zip(stops[:-1], stops[1:]):
        k = sstep(p0, p1, t) if False else np.clip((t - p0) / (p1 - p0 + 1e-9), 0, 1)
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
    """Dashed stitch line: d = signed distance (m) from the seam, s = coordinate along it (m). -> (mask, height)."""
    along = (s / spacing) % 1.0
    dash = np.minimum(along, 1.0 - along) * spacing                 # distance to dash centre line (m)
    ex = np.maximum(length / 2 - dash, -1.0)
    m = c.aa(np.minimum(ex, width / 2 - np.abs(d)), 1.0)
    return m


def knot_noise(c, scale, seed):
    return c.noise(scale, 3, seed)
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
    z = (V(up) - x * V(up).dot(x)).normalized()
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
    """Ellipsoid, lat-long UVs (u = azimuth with the front at u=.5, v = latitude). Returns UV size (m)."""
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
    """Front cap of an ellipsoid (pole = local +X) with polar UVs: centre of the island = the pole (eyes, painted iris).
    phi0..phi1 selects a sector (half caps for the eyelids)."""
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
    rings = []     # (verts, s)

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
    """Closed elliptical torus-like tube in the XY plane (scarf, collar, belt). UV: u around the loop, v around the tube."""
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


def torus(bm, c, axis, R, r, nseg=16, sides=6, rect=(0, 0, 1, 1)):
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    c, ax = V(c), V(axis).normalized()
    ref = V((1, 0, 0)) if abs(ax.x) < 0.9 else V((0, 1, 0))
    u = (ref - ax * ref.dot(ax)).normalized()
    w = ax.cross(u)
    rings = []
    for i in range(nseg):
        a = 2 * math.pi * i / nseg
        rd = u * math.cos(a) + w * math.sin(a)
        rings.append([bm.verts.new(c + rd * (R + r * math.cos(2 * math.pi * k / sides)) + ax * (r * math.sin(2 * math.pi * k / sides))) for k in range(sides)])
    for i in range(nseg):
        a, b = rings[i], rings[(i + 1) % nseg]
        for k in range(sides):
            k2 = (k + 1) % sides
            mkface(bm, uvl, (a[k], a[k2], b[k2], b[k]), (U(i / nseg, k / sides), U(i / nseg, (k + 1) / sides), U((i + 1) / nseg, (k + 1) / sides), U((i + 1) / nseg, k / sides)))
    return (2 * math.pi * R, 2 * math.pi * r)


def strip(bm, pts, half, thick, thickdir=(0, 1, 0), sub=3, pointed=True, ripple=None, rect=(0, 0, 1, 1)):
    """Leaf/ribbon blade (4 verts per row: L, top, R, bottom). UV: u across (top surface 0..0.5, bottom 0.5..1), v along.
    Returns UV size (m): (2 x max width x 2 surfaces, length)."""
    uvl = bm.loops.layers.uv.verify()
    U = URect(rect)
    path = catmull(pts, sub)
    n = len(path)
    td = V(thickdir).normalized()
    rows = []
    L = 0.0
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
        rows.append(([bm.verts.new(p + wd * w), bm.verts.new(p + td * th), bm.verts.new(p - wd * w), bm.verts.new(p - td * th)], sv[i] / L))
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
# ===================================================================================================== layout (metres)
reset()
HC = V((0.02, 0.0, 1.36))          # head centre
HR = (0.325, 0.315, 0.30)          # head radii (x, y, z)
HOOD_C = V((0.0, 0.0, 1.35))
HOOD_R = (0.365, 0.355, 0.355)
HOOD_THICK = 0.030
SH, SHZ = 0.255, 1.01              # shoulder half width / height
HIPY = 0.115
HIPZ, KNEEZ, ANKLEZ = 0.70, 0.40, 0.11
J = {'hips': (0, 0, HIPZ), 'spine': (0, 0, 0.80), 'chest': (0, 0, 0.92), 'neck': (0, 0, 1.06), 'head': (0, 0, 1.10)}
TORSO = [(0.60, 0.235, 0.215), (0.625, 0.285, 0.262), (0.675, 0.318, 0.292), (0.75, 0.328, 0.30), (0.82, 0.302, 0.277), (0.89, 0.278, 0.255),
         (0.96, 0.245, 0.225), (1.03, 0.205, 0.192), (1.085, 0.165, 0.16), (1.125, 0.13, 0.13)]


def torso_r(z):
    for a, b in zip(TORSO[:-1], TORSO[1:]):
        if a[0] <= z <= b[0]:
            t = (z - a[0]) / (b[0] - a[0])
            return (a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
    return (TORSO[-1][1], TORSO[-1][2])


def head_point(az, el, off=0.0):
    a, e = rad(az), rad(el)
    p = V((HR[0] * math.cos(e) * math.cos(a), HR[1] * math.cos(e) * math.sin(a), HR[2] * math.sin(e)))
    n = V((p.x / HR[0] ** 2, p.y / HR[1] ** 2, p.z / HR[2] ** 2)).normalized()
    return HC + p + n * off, n


# ------------------------------------------------------------------------------------------------------- part registry
PARTS = []
RIGID = {}
WFN = {}


class Part:
    def __init__(self, name, obj, atlas, mat, size, painter, density=1.0, periodic=False, bake=True, args=None):
        self.name, self.obj, self.atlas, self.mat, self.size, self.painter = name, obj, atlas, mat, size, painter
        self.density, self.periodic, self.bake, self.args = density, periodic, bake, args or {}
        self.rect = None


def new_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def part(name, bm, atlas, mat, size, painter, bone=None, wfn=None, density=1.0, periodic=False, bake=True, closed=True, center=None, args=None):
    if closed:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    elif center is not None:
        orient_outward(bm, center)
    ob = new_obj(name, bm)
    pt = Part(name, ob, atlas, mat, size, painter, density, periodic, bake, args)
    PARTS.append(pt)
    if bone:
        RIGID[ob] = bone
    if wfn:
        WFN[ob] = wfn
    return pt


def sbm():
    bm = bmesh.new()
    bm.loops.layers.uv.verify()
    return bm


# ---- chain weighting (smooth blends along bone chains)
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
    u = chain_u(p, joints)
    n = len(bones)
    hws = hw if isinstance(hw, (list, tuple)) else [hw] * (n - 1)
    b = [1.0] + [sm((u - (j - hws[j - 1])) / (2 * hws[j - 1])) for j in range(1, n)] + [0.0]
    return {bones[i]: b[i] * (1 - b[i + 1]) for i in range(n)}


TORSO_J = [J['hips'], J['spine'], J['chest'], J['neck']]


def w_torso(p):
    return chain(p, TORSO_J, ['hips', 'spine', 'chest'], 0.32)


# =============================================================================================================== HEAD
EYE_AZ, EYE_EL = 27.5, 1.5
MOUTH_EL = -29.0
MOUTH_C = head_point(0, MOUTH_EL, 0.0)[0]
CORNER = {s: head_point(s * 12.0, MOUTH_EL + 2.4, 0.0)[0] for s in (1, -1)}
BROW_C = {s: head_point(s * (EYE_AZ + 1.0), 20.0, 0.0)[0] for s in (1, -1)}
EYE = {}


def w_head(p):
    w = {}
    jaw = 0.0
    mouth_k = 0.0
    if p.x > 0.02:
        dz = MOUTH_C.z - p.z
        g = math.exp(-((p.y / 0.085) ** 2 + (dz / 0.085) ** 2))
        jaw = 0.9 * g * sm((dz + 0.008) / 0.022)
        mouth_k = jaw
    for s, name in ((1, 'mouthL'), (-1, 'mouthR')):
        d = (p - CORNER[s]).length
        w[name] = 0.7 * math.exp(-(d / 0.048) ** 2) if p.x > 0.02 else 0.0
    for s, name in ((1, 'browL'), (-1, 'browR')):
        d = (p - BROW_C[s]).length
        w[name] = 0.45 * math.exp(-(d / 0.07) ** 2) if p.x > 0.02 else 0.0
    w['jaw'] = jaw
    tot = sum(w.values())
    if tot > 0.92:
        w = {k: v * 0.92 / tot for k, v in w.items()}
    w['head'] = 1.0 - sum(w.values())
    return w


bm = sbm()
size = ell(bm, HC, HR, nu=72, nv=44)
part('Head', bm, 'B', 'face', size, 'head', wfn=w_head, periodic=True, density=1.0)

# nose, lids, eyes, brows
nose_p, nose_n = head_point(0, -9.5, 0.010)
bm = sbm()
size = ell(bm, nose_p, (0.034, 0.030, 0.028), frame_from_x(nose_n), nu=20, nv=12)
part('Nose', bm, 'B', 'eyes', size, 'nose', bone='head', density=0.6)

for side, sgn in (('L', 1), ('R', -1)):
    p, n = head_point(sgn * EYE_AZ, EYE_EL, -0.050)
    B = frame_from_x(n)
    up = B.col[2]
    EYE[side] = (p, n, B)
    bm = sbm()
    size = polar_cap(bm, p, (0.090, 0.090, 0.090), B, nth=14, nphi=40, theta_max=108.0)
    part('Eye' + side, bm, 'B', 'eyes', size, 'eye', bone='eye' + side, closed=False, center=p, args={'sgn': sgn}, density=2.0)
    for kind, p0_, p1_, ang_ in (('', 0.0, math.pi, -100.0), ('Low', math.pi, 2 * math.pi, 100.0)):
        bm = sbm()
        size = polar_cap(bm, p, (0.098, 0.098, 0.098), B, nth=10, nphi=18, theta_max=100.0, phi0=p0_, phi1=p1_)
        rot = Matrix.Rotation(rad(ang_), 3, B.col[1])      # about the eye's horizontal axis; modelled OPEN (tucked into the head), the bone closes it by rotating back
        for v_ in bm.verts:
            v_.co = p + rot @ (v_.co - p)
        part('Lid' + kind + side, bm, 'B', 'eyes', size, 'lid', bone='lid' + kind + side, closed=False, center=p, bake=False, density=0.5)
    # brow
    bc = BROW_C[sgn]
    pts = [head_point(sgn * (EYE_AZ + 1.0) + da * 1.0, 20.0 + dv, 0.008)[0] for da, dv in ((-10, -0.3), (-4, 1.2), (3, 1.4), (10, 0.0))]
    bm = sbm()
    size = limb(bm, pts, [0.0075, 0.0125, 0.0125, 0.0075], sides=8, sub=4, capn=2)
    part('Brow' + side, bm, 'B', 'eyes', size, 'brow', bone='brow' + side, density=0.5, bake=False)

# mouth: upper lip (head), lower lip (jaw), cavity patch (head/jaw)
up_pts = [head_point(a, MOUTH_EL + 2.4 * (abs(a) / 12.0) ** 1.6 + (0.35 if abs(a) < 4 else 0), 0.006)[0] for a in (-12, -7, -3, 0, 3, 7, 12)]
lo_pts = [head_point(a, MOUTH_EL + 2.4 * (abs(a) / 12.0) ** 1.4 - 1.5 + 0.9 * (abs(a) / 12.0), 0.007)[0] for a in (-12, -7, -3, 0, 3, 7, 12)]


def w_lip_up(p):
    w = {}
    for s, name in ((1, 'mouthL'), (-1, 'mouthR')):
        w[name] = sm((p.y * s - 0.045) / 0.035)
    w['head'] = 1.0 - sum(w.values())
    return w


def w_lip_lo(p):
    w = {}
    for s, name in ((1, 'mouthL'), (-1, 'mouthR')):
        w[name] = sm((p.y * s - 0.04) / 0.035)
    w['jaw'] = 1.0 - sum(w.values())
    return w


bm = sbm()
size = limb(bm, up_pts, [0.0045, 0.0075, 0.0085, 0.0095, 0.0085, 0.0075, 0.0045], sides=10, sub=2, capn=2)
part('LipUpper', bm, 'B', 'eyes', size, 'lip', wfn=w_lip_up, density=0.5, bake=False)
bm = sbm()
size = limb(bm, lo_pts, [0.0045, 0.0085, 0.010, 0.0105, 0.010, 0.0085, 0.0045], sides=10, sub=2, capn=2)
part('LipLower', bm, 'B', 'eyes', size, 'lip', wfn=w_lip_lo, density=0.5, bake=False)

uvl = bm.loops.layers.uv.verify() if False else None
bm = sbm()
uvl = bm.loops.layers.uv.verify()
CAV_COLS, CAV_ROWS = 16, 3
cav = []
for r in range(CAV_ROWS):
    row = []
    for c_ in range(CAV_COLS + 1):
        f = c_ / CAV_COLS
        a = (f - 0.5) * 2 * 10.6
        top_el = MOUTH_EL + 0.35 + 2.1 * (abs(a) / 10.6) ** 1.8
        el = top_el - 0.55 * (r / (CAV_ROWS - 1)) * (1 - 0.6 * abs(a) / 10.6)
        row.append(bm.verts.new(head_point(a, el, 0.0045)[0]))
    cav.append(row)
for r in range(CAV_ROWS - 1):
    for c_ in range(CAV_COLS):
        mkface(bm, uvl, (cav[r][c_], cav[r][c_ + 1], cav[r + 1][c_ + 1], cav[r + 1][c_]),
               ((c_ / CAV_COLS, 1 - r / (CAV_ROWS - 1)), ((c_ + 1) / CAV_COLS, 1 - r / (CAV_ROWS - 1)), ((c_ + 1) / CAV_COLS, 1 - (r + 1) / (CAV_ROWS - 1)), (c_ / CAV_COLS, 1 - (r + 1) / (CAV_ROWS - 1))))


def w_cavity(p):
    k = sm((MOUTH_C.z + 0.002 - p.z) / 0.004)
    return {'head': 1 - k, 'jaw': k}


# faces were created top->bottom with the outward winding of the head surface (az increasing)
part('MouthCavity', bm, 'B', 'eyes', (0.1, 0.03), 'cavity', wfn=w_cavity, closed=False, center=HC, bake=False, density=0.5)

# ================================================================================================ HOOD + LEAF TAIL
NAZ, NR = 56, 13
crest_dir = V((-math.cos(rad(50)), 0, math.sin(rad(50))))


def hood_pt(az, el, shrink):
    e = rad(el)
    d = V((math.cos(e) * math.cos(az), math.cos(e) * math.sin(az), math.sin(e)))
    p = V((d.x * (HOOD_R[0] - shrink), d.y * (HOOD_R[1] - shrink), d.z * (HOOD_R[2] - shrink)))
    ang = math.acos(max(-1.0, min(1.0, d.dot(crest_dir))))
    g = math.exp(-(ang / 0.62) ** 2)
    p += V((-0.24, 0.0, 0.12)) * g * (1 - shrink / 0.1)
    return HOOD_C + p


def rim_el(az):
    return -10 + 49 * (0.5 + 0.5 * math.cos(az)) ** 1.35


def hood_v(el):
    return 0.90 * (el + 20.0) / 110.0


bm = sbm()
uvl = bm.loops.layers.uv.verify()
layers = []
for shrink in (0.0, HOOD_THICK):
    L = []
    for r in range(NR):
        row = []
        for a in range(NAZ):
            az = 2 * math.pi * (a / NAZ - 0.5)
            e0 = rim_el(az)
            el = e0 + (90 - e0) * (r / NR) ** 0.85
            row.append((bm.verts.new(hood_pt(az, el, shrink)), el))
        L.append(row)
    pole = bm.verts.new(hood_pt(0, 90, shrink))
    layers.append((L, pole))
for (L, pole), inner in zip(layers, (False, True)):
    def uvh(a, el):
        u = a / NAZ
        v = hood_v(el)
        return (u, 0.92 + 0.08 * v / 0.9) if inner else (u, v)
    for r in range(NR - 1):
        for a in range(NAZ):
            a2 = (a + 1) % NAZ
            vs = (L[r][a][0], L[r][a2][0], L[r + 1][a2][0], L[r + 1][a][0])
            uvs = (uvh(a, L[r][a][1]), uvh(a + 1, L[r][a2][1]), uvh(a + 1, L[r + 1][a2][1]), uvh(a, L[r + 1][a][1]))
            mkface(bm, uvl, vs[::-1] if inner else vs, uvs[::-1] if inner else uvs)
    for a in range(NAZ):
        a2 = (a + 1) % NAZ
        vs = (L[NR - 1][a][0], L[NR - 1][a2][0], pole)
        uvs = (uvh(a, L[NR - 1][a][1]), uvh(a + 1, L[NR - 1][a2][1]), uvh(a + 0.5, 90.0))
        mkface(bm, uvl, vs[::-1] if inner else vs, uvs[::-1] if inner else uvs)
for a in range(NAZ):  # rim strip joins the two shells (UV collapsed onto the outer rim row)
    a2 = (a + 1) % NAZ
    e_a, e_b = layers[0][0][0][a][1], layers[0][0][0][a2][1]
    mkface(bm, uvl, (layers[0][0][0][a][0], layers[1][0][0][a][0], layers[1][0][0][a2][0], layers[0][0][0][a2][0]),
           ((a / NAZ, hood_v(e_a)), (a / NAZ, hood_v(e_a)), ((a + 1) / NAZ, hood_v(e_b)), ((a + 1) / NAZ, hood_v(e_b))))
part('Hood', bm, 'B', 'face', (2 * math.pi * 0.33, 0.62 / 0.9), 'hood', bone='head', closed=False, periodic=True, density=0.8, args={'rim_el': rim_el})

CAPJ = [V((-0.36, 0, 1.66)), V((-0.60, 0, 1.72)), V((-0.84, 0, 1.62)), V((-0.99, 0, 1.31))]
TAILP = [V((-0.34, 0, 1.655)), V((-0.55, 0, 1.725)), V((-0.80, 0, 1.655)), V((-0.96, 0, 1.46)), V((-1.02, 0, 1.27))]
bm = sbm()
size = strip(bm, TAILP, lambda t: (0.058 * (1 - t) + 0.098 * math.sin(math.pi * min(1, t) ** 0.72)) * (1 - t ** 5), 0.015, sub=8,
             ripple=lambda t: 0.05 * math.sin(t * 38.0) * t, rect=(0, 0, 1, 1))
part('LeafTail', bm, 'B', 'leaf', size, 'tail', wfn=lambda p: w_tail(p), closed=False, density=0.9, bake=False)


def w_tail(p):
    w = chain(p, CAPJ, ['cap1', 'cap2', 'cap3'], 0.42)
    u = chain_u(p, CAPJ)
    wh = 1.0 - sm(u / 0.55)
    out = {k: v * (1 - wh) for k, v in w.items()}
    out['head'] = wh
    return out


# ===================================================================================================== TORSO / COAT
bm = sbm()
size = limb(bm, [(0.0, 0.0, z) for z, _, _ in TORSO], [(rx, ry) for _, rx, ry in TORSO], sides=44, sub=4, capn=3, caps=(False, True), phase=math.pi)
part('Coat', bm, 'A', 'main', size, 'coat', wfn=w_torso, periodic=True)

for bz in (0.875, 0.935, 0.995):
    rx, ry = torso_r(bz)
    bm = sbm()
    size = ell(bm, (rx - 0.004, 0, bz), (0.017, 0.022, 0.022), nu=14, nv=10)
    part('Button', bm, 'A', 'main', size, 'button', wfn=w_torso, density=0.45)

BELT_Z = 0.775
rx, ry = torso_r(BELT_Z)
bm = sbm()
size = loop_tube(bm, (0, 0, BELT_Z), rx + 0.006, ry + 0.006, 0.022, nseg=56, sides=8, rz=0.030)
part('Belt', bm, 'A', 'main', size, 'belt', wfn=w_torso, periodic=True)
bm = sbm()
size = ell(bm, (rx + 0.030, 0, BELT_Z), (0.020, 0.046, 0.040), nu=20, nv=12)
part('Buckle', bm, 'A', 'main', size, 'brass', wfn=w_torso, density=0.5)
bm = sbm()
size = loop_tube(bm, (0, 0, 1.045), 0.205, 0.20, 0.030, nseg=36, sides=8, rz=0.028)
part('Collar', bm, 'A', 'main', size, 'collar', wfn=lambda p: {'chest': 0.5, 'neck': 0.5}, periodic=True, density=0.7)

# ================================================================================================= SCARF (ring + ends)
bm = sbm()
size = loop_tube(bm, (0.0, 0, 1.098), 0.18, 0.175, 0.070, nseg=56, sides=14, dz=lambda a: -0.035 * max(0.0, math.cos(a)) + 0.02 * max(0.0, -math.cos(a)), rz=0.056)
part('ScarfRing', bm, 'A', 'main', size, 'scarf_ring', wfn=lambda p: {'neck': 0.55, 'chest': 0.45}, periodic=True)
SCARFJ = [V((-0.16, 0, 1.10)), V((-0.32, 0, 0.98)), V((-0.43, 0, 0.82)), V((-0.50, 0, 0.64))]


def w_scarf(p):
    w = chain(p, SCARFJ, ['scarf1', 'scarf2', 'scarf3'], 0.42)
    u = chain_u(p, SCARFJ)
    wc = 1.0 - sm(u / 0.5)
    out = {k: v * (1 - wc) for k, v in w.items()}
    out['chest'] = wc * 0.5
    out['neck'] = wc * 0.5
    return out


ribbons = {
    'A': ([V((-0.15, 0.058, 1.095)), V((-0.31, 0.058, 0.975)), V((-0.42, 0.058, 0.80)), V((-0.46, 0.058, 0.61))], 0.048),
    'B': ([V((-0.15, -0.058, 1.095)), V((-0.33, -0.058, 0.995)), V((-0.46, -0.058, 0.88)), V((-0.56, -0.058, 0.74))], 0.044),
}
for key, (pts_, hw_) in ribbons.items():
    bm = sbm()
    size = strip(bm, pts_, lambda t, hw_=hw_: hw_ * (0.55 + 0.45 * math.sin(math.pi * min(1, (t + 0.12) / 1.0) ** 0.6)) * (1 - t ** 6), 0.013, sub=7)
    part('ScarfEnd' + key, bm, 'A', 'main', size, 'scarf_end', wfn=w_scarf, closed=False, density=0.85, bake=False)

# ========================================================================================================= ARMS
ARM = {'L': {'sh': V((0.0, SH, SHZ)), 'el': V((0.01, 0.37, 0.765)), 'wr': V((0.075, 0.44, 0.545))}}
ARM['R'] = {k: V((v.x, -v.y, v.z)) for k, v in ARM['L'].items()}
HAND = {}
for side, sgn in (('L', 1), ('R', -1)):
    a = ARM[side]
    ua, fa = 'upperArm' + side, 'forearm' + side
    bm = sbm()
    size = limb(bm, [a['sh'], a['el'], a['wr']], [0.074, 0.066, 0.056], sides=18, sub=6, capn=2, caps=(True, True))
    part('Arm' + side, bm, 'A', 'main', size, 'sleeve', wfn=lambda p, a=a, ua=ua, fa=fa: chain(p, [a['sh'], a['el'], a['wr']], [ua, fa], 0.2), periodic=True)
    bm = sbm()
    size = ell(bm, a['sh'], (0.092, 0.092, 0.092), nu=28, nv=18)
    part('Shoulder' + side, bm, 'A', 'main', size, 'shoulder', bone=ua, density=0.7)
    d = (a['wr'] - a['el']).normalized()
    bm = sbm()
    size = torus(bm, a['wr'] - d * 0.012, d, 0.060, 0.016, nseg=24, sides=8)
    part('Cuff' + side, bm, 'A', 'main', size, 'cuff', bone=fa, density=0.8)
    # mitten hand: palm + 3 fingers + thumb
    hc = a['wr'] + d * 0.088
    fwd = (V((1, 0, 0)) - d * d.x).normalized()
    side_n = d.cross(fwd)
    Bh = Matrix((d, fwd, side_n)).transposed()
    HAND[side] = (hc, d, fwd, side_n)
    bm = sbm()
    s1 = ell(bm, hc, (0.078, 0.064, 0.044), Bh, nu=22, nv=14, rect=(0, 0.45, 1, 1))
    th_base = hc + fwd * 0.052 - d * 0.004
    th_tip = hc + fwd * 0.078 + d * 0.052 - side_n * (0.010 * sgn)
    s2 = limb(bm, [th_base, (th_base + th_tip) / 2 + fwd * 0.006, th_tip], [0.024, 0.021, 0.018], sides=10, sub=2, capn=2, rect=(0, 0, 0.45, 0.45))
    for k in (-1, 0, 1):
        base = hc + d * 0.052 + fwd * (0.03 * k + 0.004)
        curl = -side_n * (0.016 * sgn)
        limb(bm, [base, base + d * 0.04 + curl * 0.4, base + d * 0.076 + curl * 1.0], [0.0205, 0.0195, 0.017], sides=10, sub=2, capn=2, rect=(0.5 + (k + 1) * 0.165, 0, 0.5 + (k + 1) * 0.165 + 0.15, 0.4))
    palm_o = (hc, d, fwd)

    def w_hand(p, hc=hc, d=d, fwd=fwd, fa=fa, side=side):
        t = (p - (hc + d * 0.035)).dot(d)
        wf = sm((t - 0.0) / 0.03)
        # thumb region: near the thumb base on the +fwd side
        tb = (p - (hc + fwd * 0.052)).length
        wt = 0.0
        if (p - hc).dot(fwd) > 0.045 and t > -0.02:
            wt = sm(((p - hc).dot(fwd) - 0.045) / 0.02)
        wt = min(1.0, wt)
        return {'fingers' + side: wf * (1 - wt), 'thumb' + side: wt, 'hand' + side: 1 - wf * (1 - wt) - wt}
    part('Hand' + side, bm, 'A', 'main', (0.30, 0.30), 'hand', wfn=w_hand, density=0.9)

# ========================================================================================================== LEGS
FOOT_C = V((0.11, 0, -0.055))     # shoe side-profile ellipse (relative to the ankle) used by the IK foot contact
FOOT_R = (0.18, 0.06)
for side, sgn in (('L', 1), ('R', -1)):
    hy = sgn * HIPY
    hip, knee, ank = V((0, hy, HIPZ)), V((0, hy, KNEEZ)), V((0, hy, ANKLEZ))
    th, sh_ = 'thigh' + side, 'shin' + side
    bm = sbm()
    size = limb(bm, [hip + V((0, 0, 0.03)), knee, ank + V((0, 0, 0.12))], [0.080, 0.068, 0.058], sides=18, sub=5, capn=2, caps=(True, False), phase=math.pi)
    part('Leg' + side, bm, 'A', 'main', size, 'legs', wfn=lambda p, hip=hip, knee=knee, ank=ank, th=th, sh_=sh_: chain(p, [hip, knee, ank], [th, sh_], 0.3), periodic=True, density=0.8)
    # boot: one lofted tube cuff -> ankle -> toe (elliptical cross section), weighted shin / foot / toe
    bp = [V((0.0, hy, 0.315)), V((0.0, hy, 0.215)), V((0.005, hy, 0.135)), V((0.07, hy, 0.074)), V((0.16, hy, 0.056)), V((0.225, hy, 0.043))]
    br = [(0.088, 0.092), (0.080, 0.084), (0.075, 0.076), (0.064, 0.072), (0.052, 0.068), (0.040, 0.054)]
    bm = sbm()
    size = limb(bm, bp, br, sides=28, sub=5, capn=3, caps=(False, True), phase=0.0)
    BJ = [V((0, hy, KNEEZ)), V((0, hy, ANKLEZ)), V((0.11, hy, 0.062)), V((0.25, hy, 0.042))]
    part('Boot' + side, bm, 'A', 'main', size, 'boot', wfn=lambda p, BJ=BJ, side=side, sh_=sh_: chain(p, BJ, [sh_, 'foot' + side, 'toe' + side], [0.30, 0.22]), periodic=True, args={'sgn': sgn})
    bm = sbm()
    size = loop_tube(bm, (0, hy, 0.31), 0.093, 0.097, 0.026, nseg=28, sides=8, rz=0.028)
    part('BootCuff' + side, bm, 'A', 'main', size, 'bootcuff', wfn=lambda p, BJ=BJ, side=side, sh_=sh_: chain(p, BJ, [sh_, 'foot' + side, 'toe' + side], [0.30, 0.22]), periodic=True, density=0.7)

# ====================================================================================================== LANTERN
HOOK = V((0.32, -0.07, 0.77))
LC = V((0.385, -0.07, 0.635))
bm = sbm()
size = ell(bm, LC, (0.064, 0.064, 0.088), nu=32, nv=20)
part('LanternGlass', bm, 'A', 'glow', size, 'lant_glass', bone='lantern', bake=False, density=0.9)
bm = sbm()
s_a = limb(bm, [LC + V((0, 0, 0.076)), LC + V((0, 0, 0.104))], [0.049, 0.036], sides=20, sub=2, capn=2, rect=(0, 0.5, 1, 1))
limb(bm, [LC + V((0, 0, -0.084)), LC + V((0, 0, -0.106))], [0.032, 0.022], sides=16, sub=2, capn=2, rect=(0, 0, 0.5, 0.5))
limb(bm, [HOOK, HOOK.lerp(LC + V((0, 0, 0.104)), 0.5) + V((0.012, 0, 0)), LC + V((0, 0, 0.104))], [0.0085, 0.0085, 0.0085], sides=8, sub=3, capn=1, rect=(0.5, 0, 1, 0.5))
part('LanternFrame', bm, 'A', 'main', (0.4, 0.3), 'lant_frame', bone='lantern', density=0.9)

# ========================================================================================== CHARGE ORB + LEAF VEIL
hand_c = HAND['R'][0]
bm = sbm()
size = ell(bm, hand_c, (0.13, 0.13, 0.13), nu=28, nv=18)
part('ChargeOrb', bm, 'A', 'orb', size, 'orb', bone='chargeOrb', bake=False, density=0.5)
bm = sbm()
size = ell(bm, hand_c, (0.21, 0.21, 0.21), nu=24, nv=14)
part('ChargeHalo', bm, None, 'halo', size, None, bone='chargeOrb', bake=False)

VEIL_C = V((0.0, 0.0, 1.80))
bm = sbm()
uvl = bm.loops.layers.uv.verify()
NV, NRAD = 36, 8
vrows = []
for ri in range(NRAD + 1):
    rho = ri / NRAD
    row = []
    for ai in range(NV):
        a = 2 * math.pi * ai / NV
        lobe = 1.0 + 0.10 * math.cos(6 * a) * (rho ** 2)
        R_ = 0.92 * rho * lobe
        z = 0.22 * (1 - rho ** 2) ** 0.8 - 0.20 * rho ** 3
        row.append(bm.verts.new(VEIL_C + V((R_ * math.cos(a) * 0.95, R_ * math.sin(a), z))))
    vrows.append(row)
for ri in range(NRAD):
    for ai in range(NV):
        a2 = (ai + 1) % NV
        u0, u1 = ai / NV, (ai + 1) / NV
        v0, v1 = ri / NRAD, (ri + 1) / NRAD
        if ri == 0:
            mkface(bm, uvl, (vrows[0][ai], vrows[1][ai], vrows[1][a2]), ((u0 + u1) / 2, 0), (u0, v1), (u1, v1)) if False else mkface(bm, uvl, (vrows[0][ai], vrows[1][ai], vrows[1][a2]), (((u0 + u1) / 2, 0.0), (u0, v1), (u1, v1)))
        else:
            mkface(bm, uvl, (vrows[ri][ai], vrows[ri + 1][ai], vrows[ri + 1][a2], vrows[ri][a2]), ((u0, v0), (u0, v1), (u1, v1), (u1, v0)))
part('LeafVeil', bm, 'B', 'leaf', (2 * math.pi * 0.46, 0.92), 'veil', bone='leafVeil', closed=False, density=0.30, bake=False)
bm = sbm()
size = limb(bm, [V((0, 0, 1.62)), V((0, 0, 1.80))], [0.024, 0.015], sides=10, sub=2, capn=1)
part('VeilStalk', bm, 'B', 'leaf', size, 'stalk', bone='leafVeil', density=0.4, bake=False)
tick('parts built: %d parts' % len(PARTS))
# ============================================================================================ TEXTURE PAINTERS (numpy)
def new_out(c, color=None):
    h = np.zeros((c.h, c.w), np.float32)
    return {'c': np.zeros((c.h, c.w, 3), np.float32) if color is None else np.broadcast_to(color, (c.h, c.w, 3)).copy(), 'h': h,
            'r': np.full((c.h, c.w), 0.7, np.float32), 'm': np.zeros((c.h, c.w), np.float32)}


def weave_pattern(c, thread=0.0042, twill=False):
    """Plain (or twill) weave; thread count is made an integer across periodic parts. Returns height 0..1 and thread id."""
    if c.periodic:
        thread = c.Wm / max(4, round(c.Wm / thread))
    x, y = c.X / thread, c.Y / thread
    cx, cy = np.floor(x), np.floor(y)
    fx, fy = x - cx, y - cy
    if twill:
        over = ((cx + cy) % 3) != 0
    else:
        over = ((cx + cy) % 2) == 0
    warp = np.sin(np.pi * fx) ** 0.6
    weft = np.sin(np.pi * fy) ** 0.6
    hh = np.where(over, warp, weft) * (0.75 + 0.25 * np.where(over, np.sin(np.pi * fy), np.sin(np.pi * fx)))
    tid = np.where(over, cx, cy + 977.0)
    return hh.astype(np.float32), tid.astype(np.float32)


def cloth_base(c, o, color, weave_amp=0.0005, tone=0.04, twill=False, thread=0.0042):
    """Apply a woven thread texture to colour `color` (H,W,3): thread-to-thread variation + height."""
    hh, tid = weave_pattern(c, thread, twill)
    var = (_h(tid.astype(np.int64), np.zeros_like(tid, dtype=np.int64), c.seed) - 0.5)
    shade = 1.0 + tone * var * 2 + 0.05 * (hh - 0.5)
    o['c'] = color * shade[..., None]
    o['h'] += hh * weave_amp
    return hh


def dye(c, color, amount=0.06, scale=0.14, seed=3):
    """Patchy hand-dyed variation (value + slight hue drift)."""
    n = c.noise(scale, 4, seed)
    n2 = c.noise(scale * 0.35, 3, seed + 5, aniso=2.0)
    v = 1.0 + (n - 0.5) * amount * 2 + (n2 - 0.5) * amount
    warm = (n - 0.5) * amount * 0.8
    return color * v[..., None] + np.stack([warm * 0.5, warm * 0.1, -warm * 0.6], -1)


def stitch_row(c, o, d, s, color, thick=0.0012, **kw):
    m = stitches(c, d, s, **kw)
    o['c'] = mixc(o['c'], color, m * 0.95)
    o['h'] += m * thick
    return m


def line_mask(c, d, width):
    return c.aa(width / 2 - np.abs(d), 1.0)


def finish_cloth(o, hh, rough=0.84):
    o['r'] = (rough + (hh - 0.5) * 0.12).astype(np.float32)


# ---------------------------------------------------------------------------------------------------------------- coat
def p_coat(c, **kw):
    o = new_out(c)
    Y, X, U = c.Y, c.X, c.U
    z = 0.60 + Y * 0.97
    col = grad([(0.60, '#d88a34'), (0.68, '#eba03c'), (0.78, '#f8b244'), (0.92, '#ffc664'), (1.05, '#ffd57e'), (1.2, '#ffdc92')], z)
    col = dye(c, col, 0.07, 0.16, 2)
    # soft vertical fold streaks (painted shading)
    fold = c.noise(0.16, 3, 11, aniso=5.0)
    col = col * (0.94 + 0.12 * fold)[..., None]
    hh = cloth_base(c, o, col, 0.0005, 0.035)
    o['h'] += (fold - 0.5) * 0.004
    # hem: a folded double band with two stitch rows
    hem = c.aa(0.052 - Y, 1.0)
    o['c'] = mixc(o['c'], hs('#b8702c'), hem * 0.55)
    o['h'] += hem * 0.0012 - c.aa(np.abs(Y - 0.052) * -1 + 0.0015, 1.0) * 0.001
    stitch_row(c, o, Y - 0.028, X, hs('#fff0c8'), spacing=0.010, length=0.006)
    stitch_row(c, o, Y - 0.060, X, hs('#fff0c8'), spacing=0.010, length=0.006)
    # centre-front placket (front at u = .5) with two stitched edges
    xc = 0.5 * c.Wm
    dp = X - xc
    pl = c.aa(0.030 - np.abs(dp), 1.0) * c.aa(Y - 0.05, 1.0) * c.aa(0.53 - Y, 1.0)
    o['c'] = mixc(o['c'], hs('#ffe6a6'), pl * 0.45)
    o['h'] += pl * 0.0016
    for sgn_ in (-1, 1):
        stitch_row(c, o, dp - sgn_ * 0.030, Y, hs('#8f5420'), spacing=0.011, length=0.007) if False else None
        m = stitches(c, dp - sgn_ * 0.030, Y, spacing=0.011, length=0.007, width=0.0018) * c.aa(Y - 0.06, 1.0) * c.aa(0.53 - Y, 1.0)
        o['c'] = mixc(o['c'], hs('#8f5420'), m * 0.9)
        o['h'] += m * 0.001
    # side seams (u = .25 / .75), back seam at u = 0/1
    for uc in (0.25, 0.75, 0.0, 1.0):
        d = X - uc * c.Wm
        sm_ = line_mask(c, d, 0.0035) * c.aa(Y - 0.058, 1.0)
        o['c'] = mixc(o['c'], o['c'] * 0.86, sm_)
        o['h'] += sm_ * 0.0012
        stitch_row(c, o, d - 0.006, Y, hs('#9c6226'), spacing=0.012, length=0.008, width=0.0014)
    # embroidered leaf emblem on the left chest
    ex, ey = xc + 0.105, 0.37
    ang = rad(28)
    lx = (X - ex) * math.cos(ang) + (Y - ey) * math.sin(ang)
    ly = -(X - ex) * math.sin(ang) + (Y - ey) * math.cos(ang)
    ln, wd = 0.085, 0.034
    t = np.clip((ly + ln / 2) / ln, 0, 1)
    halfw = wd * np.maximum(np.sin(np.pi * t), 0.0) ** 0.85
    inside = c.aa(halfw - np.abs(lx), 1.0) * ((ly > -ln / 2) & (ly < ln / 2))
    veinm = np.maximum(c.aa(0.0016 - np.abs(lx), 1.0), c.aa(0.0013 - np.abs(((ly * 90.0) % 1.0 - 0.5) / 90.0 - np.abs(lx) * 0.9), 1.0) * (np.abs(lx) < halfw * 0.85)) * (ly > -ln / 2 + 0.006)
    leafc = mixc(np.broadcast_to(hs('#5f9a4e'), o['c'].shape), np.broadcast_to(hs('#8dc15f'), o['c'].shape), np.clip(t * 1.1, 0, 1))
    leafc = mixc(leafc, hs('#d4ec96'), veinm * 0.8)
    outline = c.aa(halfw + 0.0016 - np.abs(lx), 1.0) * ((ly > -ln / 2 - 0.002) & (ly < ln / 2 + 0.002)) - inside
    o['c'] = mixc(o['c'], hs('#2d5a3e'), np.clip(outline, 0, 1) * 0.9)
    o['c'] = mixc(o['c'], leafc, inside)
    o['h'] += inside * 0.0014 + veinm * inside * 0.0004
    # pocket patch on the right hip (stitched rectangle)
    px_, py_ = xc - 0.19, 0.16
    pd = np.maximum(np.abs(X - px_) - 0.055, np.abs(Y - py_) - 0.048)
    pm = c.aa(-pd, 1.0)
    o['c'] = mixc(o['c'], o['c'] * 0.88, pm * 0.7)
    o['h'] += pm * 0.0009
    ring_d = np.abs(pd + 0.007)
    m2 = stitches(c, ring_d, X + Y * 1.3, spacing=0.010, length=0.0062, width=0.0018) * c.aa(-pd - 0.002, 1.0)
    o['c'] = mixc(o['c'], hs('#8f5420'), m2 * 0.9)
    o['h'] += m2 * 0.0009
    finish_cloth(o, hh, 0.84)
    return o


def p_sleeve(c, back_u=0.75, **kw):
    o = new_out(c)
    Y, X = c.Y, c.X
    t = c.V
    col = grad([(0.0, '#ffd88a'), (0.3, '#f9bd52'), (0.7, '#f3b24a'), (1.0, '#e8a443')], t)
    col = dye(c, col, 0.07, 0.12, 8)
    hh = cloth_base(c, o, col, 0.0005, 0.035)
    # inner seam (u = 0/1) stitched, elbow patch on the back (leather), wrist cuff fold
    for uc in (0.0, 1.0):
        d = X - uc * c.Wm
        m = line_mask(c, d, 0.0035)
        o['c'] = mixc(o['c'], o['c'] * 0.86, m)
        o['h'] += m * 0.0012
        stitch_row(c, o, d - 0.006, Y, hs('#9c6226'), spacing=0.012, length=0.008, width=0.0014)
    elbow_y = 0.074 + 0.27
    pd = np.maximum(np.abs(X - back_u * c.Wm) - 0.058, np.abs(Y - elbow_y) - 0.052)
    pm = c.aa(-pd + 0.010 - 0.0, 1.0)
    pm = c.aa(-pd, 1.0)
    o['c'] = mixc(o['c'], hs('#9a5f2e'), pm * 0.92)
    o['h'] += pm * 0.0012
    ring = c.aa(0.0012 - np.abs(pd + 0.0075), 1.0) * pm
    stitch_row(c, o, np.abs(pd + 0.0075) - 0.0003, (X + Y), hs('#f6e2b0'), spacing=0.010, length=0.006, width=0.0018)
    fine = c.noise(0.004, 2, 5)
    o['c'] = mixc(o['c'], o['c'] * 0.9, pm * fine * 0.5)
    # elbow crease shading
    crease = np.exp(-((Y - elbow_y) / 0.05) ** 2) * (c.noise(0.03, 2, 4, aniso=0.5) * 0.5 + 0.2)
    o['c'] *= (1 - 0.12 * crease)[..., None]
    finish_cloth(o, hh, 0.84)
    return o


def p_shoulder(c, **kw):
    o = new_out(c)
    col = grad([(0.0, '#e9a843'), (0.5, '#f9bd52'), (1.0, '#ffd88a')], c.V)
    col = dye(c, col, 0.06, 0.1, 9)
    hh = cloth_base(c, o, col, 0.0005, 0.035)
    # armhole seam: stitched ring at a latitude
    d = (c.V - 0.36) * c.Hm
    stitch_row(c, o, d, c.X, hs('#9c6226'), spacing=0.011, length=0.007, width=0.0016)
    m = line_mask(c, d + 0.006, 0.003)
    o['c'] = mixc(o['c'], o['c'] * 0.85, m)
    finish_cloth(o, hh, 0.84)
    return o


def p_legs(c, **kw):
    o = new_out(c)
    col = grad([(0.0, '#eaa642'), (0.55, '#e29a3a'), (1.0, '#d98d34')], c.V)
    col = dye(c, col, 0.06, 0.1, 14)
    hh = cloth_base(c, o, col, 0.0005, 0.035, twill=True, thread=0.0038)
    for uc in (0.0, 1.0, 0.5):
        d = c.X - uc * c.Wm
        m = line_mask(c, d, 0.003)
        o['c'] = mixc(o['c'], o['c'] * 0.88, m)
        o['h'] += m * 0.001
        stitch_row(c, o, d - 0.005, c.Y, hs('#9c6226'), spacing=0.012, length=0.008, width=0.0014)
    knee = 0.03 + 0.30
    crease = np.exp(-((c.Y - knee) / 0.045) ** 2) * (0.4 + c.noise(0.02, 2, 6, aniso=0.5))
    o['c'] *= (1 - 0.14 * crease)[..., None]
    finish_cloth(o, hh, 0.86)
    return o


def p_button(c, **kw):
    o = new_out(c, hs('#fff1cf'))
    n = c.noise(0.01, 3, 1)
    o['c'] = o['c'] * (0.93 + 0.1 * n)[..., None]
    du, dv = (c.U - 0.5) * c.Wm, (c.V - 0.5) * c.Hm
    rr = np.hypot(du, dv)
    o['c'] = mixc(o['c'], hs('#d9bf8c'), c.aa(0.0025 - np.abs(rr - 0.012), 1.0) * 0.8)
    for sx, sy in ((-0.0045, -0.0045), (0.0045, 0.0045), (-0.0045, 0.0045), (0.0045, -0.0045)):
        hole = c.aa(0.0017 - np.hypot(du - sx, dv - sy), 1.0)
        o['c'] = mixc(o['c'], hs('#6c4a2a'), hole)
        o['h'] -= hole * 0.0006
    o['r'][:] = 0.35
    return o


def p_belt(c, **kw):
    o = new_out(c)
    col = np.broadcast_to(hs('#7e4d2b'), o['c'].shape).copy()
    col = dye(c, col, 0.1, 0.1, 21)
    # leather grain (pebbles)
    f1, f2, cid = c.cells(0.0042, 3)
    grain = np.clip((f2 - f1) * 2.5, 0, 1)
    col = col * (0.82 + 0.18 * grain + 0.08 * (cid - 0.5))[..., None]
    o['h'] += grain * 0.0004
    o['c'] = col
    for vc in (0.5 - 0.20, 0.5 + 0.20):
        d = (c.V - vc) * c.Hm
        stitch_row(c, o, d, c.X, hs('#f0d7a0'), spacing=0.009, length=0.0055, width=0.0016)
    edge = c.aa(0.0035 - np.abs((c.V - 0.5) * c.Hm) + 0.0, 1.0)
    o['r'][:] = 0.55 - 0.12 * (1 - grain)
    return o


def p_brass(c, **kw):
    o = new_out(c, hs('#e6b44f'))
    n = c.noise(0.006, 3, 4)
    scr = c.noise(0.0025, 2, 6, aniso=6.0)
    o['c'] = o['c'] * (0.8 + 0.3 * n + 0.1 * scr)[..., None]
    du, dv = (c.U - 0.5) * c.Wm, (c.V - 0.5) * c.Hm
    inner = c.aa(0.011 - np.maximum(np.abs(du) - 0.016, np.abs(dv) - 0.02) * 0.0 - np.hypot(du * 1.3, dv), 1.0)
    o['c'] = mixc(o['c'], hs('#b4852f'), c.aa(0.0016 - np.abs(np.hypot(du * 1.4, dv) - 0.021), 1.0) * 0.8)
    o['r'][:] = 0.32 + 0.12 * scr
    o['m'][:] = 0.92
    return o


def p_collar(c, **kw):
    o = new_out(c)
    col = dye(c, np.broadcast_to(hs('#fff1cf'), o['c'].shape).copy(), 0.04, 0.1, 31)
    hh = cloth_base(c, o, col, 0.0004, 0.03)
    for vc in (0.5 - 0.28, 0.5 + 0.28):
        stitch_row(c, o, (c.V - vc) * c.Hm, c.X, hs('#c9a870'), spacing=0.010, length=0.006, width=0.0014)
    finish_cloth(o, hh, 0.86)
    return o


def p_scarf_ring(c, **kw):
    o = new_out(c)
    col = grad([(0.0, '#1f6a66'), (0.35, '#2f8f86'), (0.5, '#4fb5a7'), (0.65, '#2f8f86'), (1.0, '#1f6a66')], c.V)
    col = dye(c, col, 0.07, 0.1, 41)
    hh = cloth_base(c, o, col, 0.0007, 0.05, twill=True, thread=0.0050)
    # knitted ribs along the loop, gold stripes
    rib = 0.5 + 0.5 * np.sin(2 * np.pi * c.Y / 0.0075)
    o['h'] += rib * 0.0006
    o['c'] *= (0.94 + 0.08 * rib)[..., None]
    fuzz = c.noise(0.003, 2, 4)
    o['c'] *= (0.95 + 0.1 * fuzz)[..., None]
    for sx in (0.12, 0.66, 0.78):
        m = c.aa(0.012 - np.abs(((c.U * 4) % 1.0 - sx) * c.Wm / 4), 1.0) * 0.0
    finish_cloth(o, hh, 0.9)
    return o


def p_scarf_end(c, **kw):
    o = new_out(c)
    w = 1 - np.abs(2 * c.U - 1)
    t = c.V
    col = grad([(0.0, '#1f6a66'), (0.3, '#2f8f86'), (0.7, '#3aa598'), (1.0, '#4fb5a7')], t)
    col = dye(c, col, 0.07, 0.09, 51)
    back = (c.U > 0.5)
    col = np.where(back[..., None], col * 0.9, col)
    hh = cloth_base(c, o, col, 0.0007, 0.05, twill=True, thread=0.0050)
    # woven stripes (gold, cream) near the tip, thin edge hems with stitches
    for t0, t1, cc in ((0.60, 0.64, '#ffd27a'), (0.66, 0.675, '#fff1cf'), (0.78, 0.83, '#ffd27a'), (0.85, 0.862, '#fff1cf')):
        m = sstep(t0 - 0.004, t0 + 0.004, t) * (1 - sstep(t1 - 0.004, t1 + 0.004, t))
        o['c'] = mixc(o['c'], hs(cc), m * 0.9)
        o['h'] += m * 0.0005
    edge = np.minimum(w, 1 - w) * 0.12
    stitch_row(c, o, edge - 0.0075, c.Y, hs('#d7f1e8'), spacing=0.009, length=0.0055, width=0.0014)
    hemm = c.aa(0.0055 - edge, 1.0)
    o['c'] = mixc(o['c'], o['c'] * 0.8, hemm * 0.6)
    # fringe at the tip
    fr = c.aa(c.V - 0.90, 1.0)
    thr = 0.5 + 0.5 * np.sin(2 * np.pi * c.X / 0.0045)
    o['c'] = mixc(o['c'], o['c'] * (0.8 + 0.3 * thr[..., None]), fr)
    o['h'] += fr * thr * 0.0007
    finish_cloth(o, hh, 0.9)
    return o


def p_cuff(c, **kw):
    o = new_out(c)
    f1, f2, cid = c.cells(0.004, 5)
    grain = np.clip((f2 - f1) * 2.5, 0, 1)
    o['c'] = np.broadcast_to(hs('#8a5a2b'), o['c'].shape) * (0.82 + 0.18 * grain)[..., None]
    stitch_row(c, o, (c.V - 0.5) * c.Hm, c.X, hs('#f0d7a0'), spacing=0.009, length=0.0055, width=0.0016)
    o['h'] += grain * 0.0004
    o['r'][:] = 0.55
    return o


def p_hand(c, **kw):
    o = new_out(c)
    col = grad([(0.0, '#f2c27a'), (0.6, '#fbd694'), (1.0, '#ffe4a8')], c.V)
    col = dye(c, col, 0.04, 0.05, 61)
    o['c'] = col
    f1, f2, cid = c.cells(0.02, 8)
    line = np.clip(1 - (f2 - f1) * 0.02 / 2 / 0.0007, 0, 1) * (cid > 0.4)
    o['c'] = mixc(o['c'], hs('#8a5a30'), line * 0.14)
    o['h'] += c.noise(0.004, 3, 9) * 0.00015
    o['r'] = (0.34 + 0.1 * c.noise(0.02, 2, 7) + line * 0.2).astype(np.float32)
    return o


def p_boot(c, sgn=1, **kw):
    o = new_out(c)
    v = c.V
    col = grad([(0.0, '#4a8a82'), (0.10, '#3f6a66'), (0.3, '#2f4e4c'), (0.7, '#28403f'), (1.0, '#2e4b49')], v)
    col = dye(c, col, 0.07, 0.07, 71)
    f1, f2, cid = c.cells(0.0045, 2)
    grain = np.clip((f2 - f1) * 3.0, 0, 1)
    col = col * (0.80 + 0.20 * grain + 0.10 * (cid - 0.5))[..., None]
    o['h'] += grain * 0.0005
    # leather creases at the ankle
    ank = np.exp(-((v - 0.36) / 0.05) ** 2)
    crease = c.noise(0.012, 3, 12, aniso=0.35)
    col *= (1 - 0.18 * ank * crease)[..., None]
    o['h'] -= ank * crease * 0.002
    foot = sstep(0.40, 0.44, v)
    # rubber sole + welt along the underside (u = .5)
    du = (c.U - 0.5) * c.Wm
    sole = c.aa(0.044 - np.abs(du), 1.0) * foot
    col = np.where(sole[..., None] > 0.5, hs('#d9c7a0') * 0.0 + hs('#1b2827') * (0.85 + 0.3 * grain)[..., None], col)
    col = mixc(col, hs('#d9c9a0'), c.aa(0.0035 - np.abs(np.abs(du) - 0.047), 1.0) * foot * 0.9)
    stitch_row(c, o, np.abs(du) - 0.058, c.Y, hs('#f0e2b8'), spacing=0.009, length=0.0055, width=0.0016)
    # cuff band (top), toe cap with stitched arc
    cuff = c.aa(0.075 - c.Y, 1.0)
    col = mixc(col, np.broadcast_to(hs('#5faaa0'), col.shape), cuff * 0.85)
    stitch_row(c, o, c.Y - 0.058, c.X, hs('#e8f6ee'), spacing=0.009, length=0.0055, width=0.0016)
    toe = c.aa(c.V - 0.86, 1.0)
    col = mixc(col, col * 1.18, toe * 0.8)
    stitch_row(c, o, (c.V - 0.86) * c.Hm - 0.004, c.X, hs('#e8f6ee'), spacing=0.009, length=0.0055, width=0.0016)
    # instep seam + laces (u = 0)
    du0 = np.minimum(c.U, 1 - c.U) * c.Wm
    seam = line_mask(c, du0, 0.004) * c.aa(c.V - 0.1, 1.0) * c.aa(0.62 - c.V, 1.0)
    col = mixc(col, col * 0.7, seam)
    o['c'] = col
    o['r'] = (0.5 + 0.15 * (1 - grain)).astype(np.float32)
    o['r'] = np.where(sole > 0.5, 0.8, o['r']).astype(np.float32)
    return o


def p_bootcuff(c, **kw):
    o = new_out(c)
    col = dye(c, np.broadcast_to(hs('#6bb3a8'), o['c'].shape).copy(), 0.06, 0.08, 72)
    hh = cloth_base(c, o, col, 0.0006, 0.04, twill=True, thread=0.0045)
    stitch_row(c, o, (c.V - 0.5) * c.Hm, c.X, hs('#f4fbf6'), spacing=0.010, length=0.006, width=0.0016)
    finish_cloth(o, hh, 0.85)
    return o


# ---------------------------------------------------------------------------------------------------------- face + eyes
def glaze(c, o, crazing=0.12, scale=0.026):
    f1, f2, cid = c.cells(scale, 17)
    edge = (f2 - f1) * scale * 0.5                 # metres to the nearest cell border
    line = c.aa(0.00055 - edge, 1.0) * (cid > 0.38)
    o['c'] = mixc(o['c'], hs('#9c6b3c'), line * crazing)
    o['h'] += c.noise(0.0045, 3, 19) * 0.00018 - line * 0.00012
    return line


def p_head(c, **kw):
    o = new_out(c)
    az = (c.U - 0.5) * 360.0
    el = -90 + 180.0 * c.V
    col = grad([(-90, '#e9c98f'), (-45, '#f6dcaa'), (-5, '#fff1cf'), (30, '#fffaf0'), (90, '#fff3d8')], el)
    col = dye(c, col, 0.025, 0.12, 81)
    n_ang = np.hypot(((az + 180) % 360) - 180, 0)           # |az|
    o['c'] = col

    def blob(az0, el0, r_az, r_el):
        daz = ((az - az0 + 180) % 360) - 180
        return np.exp(-((daz / r_az) ** 2 + ((el - el0) / r_el) ** 2))
    for s_ in (-1, 1):
        o['c'] = mixc(o['c'], hs('#f4907a'), 0.62 * blob(s_ * 41, -12, 15, 11))        # cheeks
        o['c'] = mixc(o['c'], hs('#c98a62'), 0.18 * blob(s_ * 27, 12, 14, 7))          # soft lid shadow above the eyes
        o['c'] = mixc(o['c'], hs('#d97a62'), 0.35 * blob(s_ * 24, -2, 5, 6))           # inner-corner warmth
    o['c'] = mixc(o['c'], hs('#f0b09a'), 0.35 * blob(0, -9.5, 7, 6))                    # nose tip
    # freckles on the cheeks
    f1, f2, cid = c.cells(0.011, 23)
    fr = c.aa(0.0016 - f1 * 0.011, 1.0) * (cid > 0.62)
    cheek_mask = np.maximum(blob(41, -6, 16, 10), blob(-41, -6, 16, 10))
    o['c'] = mixc(o['c'], hs('#b87a52'), fr * cheek_mask * 0.55)
    # painted upper lash flicks at the outer eye corners
    for s_ in (-1, 1):
        a0, e0 = s_ * 40.0, 6.0
        daz = (az - a0) * s_
        ed = np.abs((el - e0) - 0.55 * daz)
        lash = c.aa(0.0012 - ed * (math.pi / 180) * 0.3, 1.0) * ((daz > -2) & (daz < 8))
        o['c'] = mixc(o['c'], hs('#4a2a1c'), lash * 0.85)
    glaze(c, o)
    o['r'] = (0.26 + 0.10 * c.noise(0.03, 2, 7)).astype(np.float32)
    o['r'] = np.where(blob(0, 0, 90, 90) > 0, o['r'], o['r'])
    return o


def p_nose(c, **kw):
    o = new_out(c, hs('#f6b49a'))
    o['c'] = dye(c, np.broadcast_to(hs('#f6b49a'), o['c'].shape).copy(), 0.04, 0.02, 85)
    glaze(c, o, 0.05, 0.02)
    o['r'][:] = 0.28
    return o


def p_lid(c, sgn=1, **kw):
    o = new_out(c, hs('#f6dcaa'))
    o['c'] = dye(c, np.broadcast_to(hs('#fcecc4'), o['c'].shape).copy(), 0.03, 0.03, 86)
    dv = np.abs(c.V - 0.5) * c.Hm                    # distance to the cut edge (where the two lids meet when closed)
    lash = c.aa(0.0032 - dv, 1.0)
    o['c'] = mixc(o['c'], hs('#4a2a1c'), lash)
    o['c'] = mixc(o['c'], hs('#e9b98a'), c.aa(0.010 - dv, 1.0) * 0.4)
    o['r'][:] = 0.3
    return o


def p_brow(c, **kw):
    o = new_out(c)
    base = dye(c, np.broadcast_to(hs('#7a4a26'), o['c'].shape).copy(), 0.12, 0.02, 87)
    hairs = c.noise(0.0012, 2, 88, aniso=8.0)
    o['c'] = base * (0.75 + 0.45 * hairs)[..., None]
    o['h'] += hairs * 0.0003
    o['r'][:] = 0.5
    return o


def p_lip(c, **kw):
    o = new_out(c, hs('#c9645a'))
    o['c'] = dye(c, np.broadcast_to(hs('#cf6b60'), o['c'].shape).copy(), 0.06, 0.02, 89)
    fine = 0.5 + 0.5 * np.sin(2 * np.pi * c.X / 0.0016)
    o['c'] *= (0.96 + 0.06 * fine)[..., None]
    o['h'] += fine * 0.0001
    o['r'][:] = 0.22
    return o


def p_cavity(c, **kw):
    o = new_out(c, hs('#4a1218'))
    v, u = c.V, c.U
    teeth = sstep(0.62, 0.7, v) * c.aa(0.46 - np.abs(u - 0.5) * c.Wm / 0.1 * 0 - np.abs(u - 0.5), 1.0)
    tongue = (1 - sstep(0.30, 0.42, v)) * c.aa(0.30 - np.abs(u - 0.5), 1.0)
    col = grad([(0.0, '#2a0a0e'), (0.5, '#4a1218'), (1.0, '#3b0f14')], v)
    col = mixc(col, hs('#d9697a'), tongue * 0.9)
    col = mixc(col, hs('#fff6e6'), teeth)
    o['c'] = col
    o['r'][:] = 0.18
    return o


def p_eye(c, sgn=1, **kw):
    o = new_out(c)
    du, dv = c.U - 0.5, c.V - 0.5
    r = np.hypot(du, dv)
    th = r * 2 * 108.0                                          # degrees from the eye axis
    phi = np.arctan2(dv, du)
    ri, rp = 40.0, 15.5                                         # iris / pupil angular radii
    sclera = np.broadcast_to(hs('#f9f2e8'), o['c'].shape).copy()
    veins = c.noise(0.004, 3, 91)
    sclera = mixc(sclera, np.broadcast_to(hs('#f1d2c4'), sclera.shape), np.clip((th - 46) / 40, 0, 1) * 0.5 * veins)
    # iris: radial fibres, collarette, dark limbal ring, warm lower crescent
    fib = vnoise(np.cos(phi) * 14 + 40, np.sin(phi) * 14 + th * 0.12, 5) * 0.6 + vnoise(np.cos(phi) * 40 + 90, np.sin(phi) * 40 + th * 0.3, 6) * 0.4
    tt = np.clip((th - rp) / (ri - rp), 0, 1)
    iris = grad([(0.0, '#f0b04e'), (0.25, '#d98a2c'), (0.6, '#a85a1b'), (0.85, '#5d2d12'), (1.0, '#2a140a')], tt)
    iris = iris * (0.78 + 0.4 * fib)[..., None]
    iris = mixc(iris, hs('#ffd27a'), 0.45 * np.exp(-((th - 25) / 3.5) ** 2))                         # collarette
    low = sstep(0.0, -0.12, dv) * (1 - tt) ** 0.6
    iris = mixc(iris, hs('#ffcf70'), 0.5 * low)
    pupil = c.aa(rp - th, 0.8) if False else sstep(rp + 0.8, rp - 0.8, th)
    isi = sstep(ri + 0.9, ri - 0.9, th)
    col = mixc(sclera, iris, isi)
    col = mixc(col, np.broadcast_to(hs('#0c0707'), col.shape), pupil)
    # catchlights: big upper one, small lower one, tiny sparkle
    s_ = float(sgn)
    for (ox, oy, rr_, st) in ((0.060 * s_, 0.075, 0.046, 1.0), (-0.072 * s_, -0.060, 0.020, 0.95), (0.020 * s_, -0.095, 0.010, 0.9)):
        d = np.hypot(du - ox, dv - oy)
        col = mixc(col, np.broadcast_to(hs('#ffffff'), col.shape), sstep(rr_ + 0.006, rr_ - 0.006, d) * st)
    o['c'] = col
    o['r'][:] = 0.07
    o['h'] += isi * 0.0001
    return o


# ---------------------------------------------------------------------------------------------------------- leaf parts
def leaf_cells(c, o, strength=0.06, scale=0.012):
    f1, f2, cid = c.cells(scale, 31)
    o['c'] *= (1 - strength + strength * 2 * (cid - 0.5) * 0.5 + strength * np.clip((f2 - f1) * 1.5, 0, 1) * 0.5)[..., None]
    o['h'] += np.clip((f2 - f1) * 1.5, 0, 1) * 0.00015
    return f1, f2, cid


def p_hood(c, rim_el=None, **kw):
    o = new_out(c)
    inner = c.V > 0.92
    az = (c.U - 0.5) * 2 * math.pi
    vo = c.V / 0.90 * 1.0
    el = -20 + 110.0 * np.clip(c.V, 0, 0.9) / 0.90
    # outer shell colour
    top = sstep(10, 80, el)
    col = grad([(0.0, '#2f5f42'), (0.3, '#5f9a4e'), (0.65, '#79b058'), (1.0, '#a3d06c')], top * 0.8 + 0.2 * np.clip((el + 10) / 90, 0, 1))
    col = dye(c, col, 0.07, 0.12, 101)
    rim_el_arr = np.vectorize(rim_el)(az) if rim_el else -10.0
    rimk = np.clip(1.0 - (el - rim_el_arr) / 16.0, 0, 1)
    col = mixc(col, hs('#2d5a3e'), 0.78 * rimk ** 1.4)
    # leaf veins on a fan around the crest
    dirx = np.cos(np.radians(el)) * np.cos(az)
    diry = np.cos(np.radians(el)) * np.sin(az)
    dirz = np.sin(np.radians(el))
    along = np.degrees(np.arctan2(dirz, dirx))              # 0 at the forehead .. 180 at the nape
    lat = np.abs(diry)
    q = along / 10.5 - lat * 4.5
    vein = np.exp(-(((q % 1.0) - 0.5) / 0.055) ** 2) * (1 - rimk)
    mid = np.exp(-(lat / 0.022) ** 2) * (1 - rimk)
    col = mixc(col, hs('#b8e07e'), np.clip(vein * 0.55 + mid * 0.8, 0, 1))
    o['h'] += (vein * 0.0007 + mid * 0.001)
    f1, f2, cid = c.cells(0.014, 33)
    col *= (0.94 + 0.08 * (cid - 0.5) + 0.05 * np.clip((f2 - f1) * 1.5, 0, 1))[..., None]
    # embroidered trim: golden stitched line + dark hem band along the rim
    d_trim = (el - rim_el_arr - 5.5) * (math.pi / 180) * 0.35
    o['c'] = col
    m_band = c.aa(0.012 - np.abs((el - rim_el_arr - 2.0) * (math.pi / 180) * 0.35), 1.0)
    o['c'] = mixc(o['c'], hs('#244c38'), m_band * 0.55)
    along_m = az * 0.35
    stitch_row(c, o, d_trim, along_m, hs('#ffd27a'), spacing=0.011, length=0.0068, width=0.0020)
    # inner lining (v > .92)
    lin_c = dye(c, np.broadcast_to(hs('#cfe08a'), o['c'].shape).copy(), 0.05, 0.1, 103)
    hhh, tid = weave_pattern(c, 0.0042)
    lin_c *= (0.95 + 0.08 * hhh)[..., None]
    o['c'] = np.where(inner[..., None], lin_c, o['c'])
    o['r'] = (0.62 + 0.1 * c.noise(0.01, 2, 5)).astype(np.float32)
    o['r'] = np.where(inner, 0.85, o['r']).astype(np.float32)
    return o


def p_tail(c, **kw):
    o = new_out(c)
    w = 1 - np.abs(2 * c.U - 1)               # 0 .. 1 across the blade, centre .5
    t = c.V
    back = c.U > 0.5
    col = grad([(0.0, '#4f8c4a'), (0.35, '#6fa456'), (0.7, '#9bcb68'), (1.0, '#c9de72')], t)
    col = dye(c, col, 0.07, 0.1, 111)
    col = np.where(back[..., None], mixc(col, hs('#cfe596'), 0.28), col)
    dist = np.abs(w - 0.5) * 2                # 0 centre .. 1 edge
    col = mixc(col, hs('#2f6a3c'), np.clip((dist - 0.80) / 0.2, 0, 1) * 0.6)
    col = mixc(col, hs('#e1ee86'), np.clip((dist - 0.9) / 0.1, 0, 1) * 0.5)          # thin edge: light shines through
    mid = c.aa(0.0035 * 0.0 + 0.0030 - np.abs((w - 0.5) * 0.18), 1.0)
    q = t * c.Hm / 0.040 - dist * 3.2
    vein = np.exp(-(((q % 1.0) - 0.5) / 0.07) ** 2) * (dist < 0.93)
    col = mixc(col, hs('#cde98a'), np.clip(mid * 0.85 + vein * 0.5, 0, 1))
    o['h'] += mid * 0.0012 + vein * 0.0005
    o['c'] = col
    leaf_cells(c, o, 0.08, 0.010)
    o['r'] = (0.5 + 0.12 * c.noise(0.01, 2, 7)).astype(np.float32)
    return o


def p_veil(c, **kw):
    o = new_out(c)
    a = c.U * 2 * math.pi
    rho = c.V
    col = grad([(0.0, '#a6d870'), (0.4, '#7ab957'), (0.8, '#4f8c4a'), (1.0, '#2d5a3e')], rho)
    col = dye(c, col, 0.07, 0.15, 121)
    lobe = (a * 6 / (2 * math.pi)) % 1.0
    vein = np.exp(-((lobe - 0.5) / 0.045) ** 2) * (rho > 0.05)
    sec = np.exp(-((((rho * 14 - np.abs(lobe - 0.5) * 6.0) % 1.0) - 0.5) / 0.08) ** 2) * (np.abs(lobe - 0.5) < 0.42) * (rho > 0.12)
    col = mixc(col, hs('#d4ee9a'), np.clip(vein * 0.8 + sec * 0.35, 0, 1) * (1 - 0.4 * rho))
    col = mixc(col, hs('#d8ec86'), np.clip((rho - 0.9) / 0.1, 0, 1) * 0.5)
    o['c'] = col
    o['h'] += vein * 0.001 + sec * 0.0004
    leaf_cells(c, o, 0.08, 0.014)
    o['r'] = (0.5 + 0.1 * c.noise(0.02, 2, 3)).astype(np.float32)
    return o


def p_stalk(c, **kw):
    o = new_out(c, hs('#4f8c4a'))
    o['c'] = dye(c, np.broadcast_to(hs('#5a9a4c'), o['c'].shape).copy(), 0.08, 0.02, 131)
    o['r'][:] = 0.6
    return o


# -------------------------------------------------------------------------------------------------- lantern / orb (glow)
def p_lant_glass(c, **kw):
    o = new_out(c)
    u, v = c.U, c.V
    base = grad([(0.0, '#ff8f2a'), (0.5, '#ffb347'), (1.0, '#ffc96a')], v)
    # four warm flames seen through the glass (at u = 0, .25, .5, .75, 1)
    flame = np.zeros_like(u)
    for uc in (0.0, 0.25, 0.5, 0.75, 1.0):
        dx = (u - uc) * c.Wm
        dy = (v - 0.46) * c.Hm
        body = np.exp(-((dx / 0.016) ** 2 + (np.maximum(dy, 0) / (0.046 - 0.02 * np.minimum(np.abs(dx) / 0.02, 1))) ** 2 + (np.minimum(dy, 0) / 0.03) ** 2))
        flame = np.maximum(flame, body)
    panes = np.minimum(np.abs(((u * 8) % 1.0) - 0.5), np.abs(((v * 4) % 1.0) - 0.5))
    lead = c.aa(0.0016 - panes * c.Hm / 4 * 0.0 - np.abs(((u * 8) % 1.0 - 0.5)) * c.Wm / 8 * -1 * 0.0, 1.0) * 0
    seam = np.minimum(np.abs(((u * 8 + 0.5) % 1.0) - 0.5) * c.Wm / 8, np.abs(((v * 4) % 1.0 - 0.5) * c.Hm / 4))
    leadline = c.aa(0.0012 - np.abs((u * 8 + 0.5) % 1.0 - 0.5) * c.Wm / 8, 1.0)
    glass = 0.55 + 0.45 * flame
    em = mixc(np.broadcast_to(hs('#ff9a2e'), base.shape), np.broadcast_to(hs('#fff2b8'), base.shape), flame ** 1.5)
    em *= (glass * (1 - 0.7 * leadline))[..., None]
    o['c'] = mixc(base, hs('#fff0b0'), flame * 0.6) * (1 - 0.6 * leadline)[..., None]
    o['e'] = em
    o['r'][:] = 0.1
    return o


def p_lant_frame(c, **kw):
    o = new_out(c, hs('#28403f'))
    n = c.noise(0.008, 3, 141)
    scr = c.noise(0.003, 2, 142, aniso=5.0)
    col = np.broadcast_to(hs('#2a4543'), o['c'].shape) * (0.85 + 0.3 * n)[..., None]
    # brass rim bands
    bands = np.maximum(c.aa(0.0035 - np.abs(c.V - 0.97) * c.Hm, 1.0), c.aa(0.0035 - np.abs(c.V - 0.03) * c.Hm, 1.0))
    col = mixc(col, hs('#d9a845'), np.clip(bands, 0, 1) * 0.0)
    o['c'] = col
    o['r'] = (0.42 + 0.2 * scr).astype(np.float32)
    o['m'][:] = 0.65
    return o


def p_orb(c, **kw):
    o = new_out(c)
    sw = c.noise(0.05, 4, 151)
    sw2 = c.noise(0.02, 3, 152, aniso=2.5)
    k = np.clip(sw * 1.2 - 0.1 + sw2 * 0.3, 0, 1)
    o['c'] = mixc(np.broadcast_to(hs('#46c79a'), o['c'].shape), np.broadcast_to(hs('#8ff0c8'), o['c'].shape), k)
    o['e'] = mixc(np.broadcast_to(hs('#3fd6a0'), o['c'].shape), np.broadcast_to(hs('#b6ffe2'), o['c'].shape), k) * (0.8 + 0.3 * sw)[..., None]
    o['r'][:] = 0.2
    return o


PAINTERS = {k[2:]: v for k, v in list(globals().items()) if k.startswith('p_') and callable(v)}
# shadow tint per painter (red-ish warmth for skin/cloth, cool-yellow for leaf): what the AO multiplies towards
SHADOW = {'coat': '#7a3f2a', 'sleeve': '#7a3f2a', 'shoulder': '#7a3f2a', 'legs': '#7a3f2a', 'head': '#a8503c', 'nose': '#a8503c', 'lid': '#a8503c', 'hand': '#9a4a30',
          'boot': '#1a3a3c', 'belt': '#4a2418', 'scarf_ring': '#0f4a4a', 'scarf_end': '#0f4a4a', 'hood': '#1f4a2c', 'tail': '#2f5a22', 'veil': '#2f5a22',
          'eye': '#6a4a40', 'collar': '#a8683c', 'cuff': '#4a2418', 'bootcuff': '#1a5a58', 'brass': '#5a3a10', 'button': '#a8683c'}
# ================================================================================================= ATLAS PACKING + PAINT
def shelf_pack(items, S, pad, scale):
    its = []
    for p in items:
        w = int(math.ceil(p.size[0] * scale * p.density)) + 2 * pad
        h = int(math.ceil(p.size[1] * scale * p.density)) + 2 * pad
        its.append([p, max(w, 24 + 2 * pad), max(h, 24 + 2 * pad)])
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
    lo, hi = 100.0, 4000.0
    best = None
    for _ in range(22):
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
    me = p.obj.data
    layer = me.uv_layers[0]
    n = len(layer.data)
    uv = np.empty(n * 2, np.float32)
    layer.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    uv[:, 0] = (x + pad + uv[:, 0] * (w - 2 * pad)) / S
    uv[:, 1] = (y + pad + uv[:, 1] * (h - 2 * pad)) / S
    layer.data.foreach_set('uv', uv.ravel())


ATL = {}
for key in ('A', 'B'):
    items = [p for p in PARTS if p.atlas == key]
    sc_ = pack_atlas(items, ATLAS, PAD)
    ATL[key] = items
    tick('atlas %s: %d parts, %.0f px/m' % (key, len(items), sc_))
    for p in items:
        remap_uv(p, ATLAS, PAD)


def seed_of(name):
    return sum(ord(ch) * (i + 3) for i, ch in enumerate(name)) % 9973


def paint_atlas(key):
    S = ATLAS
    col = np.full((S, S, 3), 0.5, np.float32)
    nrm = np.zeros((S, S, 3), np.float32)
    nrm[..., 0] = nrm[..., 1] = 0.5
    nrm[..., 2] = 1.0
    orm = np.zeros((S, S, 3), np.float32)
    orm[..., 0] = 1.0
    orm[..., 1] = 0.8
    emi = np.zeros((S, S, 3), np.float32)
    shd = np.ones((S, S, 3), np.float32)
    for p in ATL[key]:
        x, y, w, h = p.rect
        ctx = Ctx(w, h, p.size[0], p.size[1], PAD, PAD, p.periodic, seed_of(p.name))
        o = PAINTERS[p.painter](ctx, **p.args)
        col[y:y + h, x:x + w] = np.clip(o['c'], 0, 1)
        hh = o['h']
        if p.periodic:
            gx = (np.roll(hh, -1, axis=1) - np.roll(hh, 1, axis=1)) * 0.5 * ctx.pxm
        else:
            gx = np.gradient(hh, axis=1) * ctx.pxm
        gy = np.gradient(hh, axis=0) * ctx.pxm
        k = 1.0
        nx, ny, nz = -gx * k, -gy * k, np.ones_like(gx)
        ln = np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm[y:y + h, x:x + w, 0] = nx / ln * 0.5 + 0.5
        nrm[y:y + h, x:x + w, 1] = ny / ln * 0.5 + 0.5
        nrm[y:y + h, x:x + w, 2] = nz / ln * 0.5 + 0.5
        orm[y:y + h, x:x + w, 1] = np.clip(o['r'], 0.04, 1)
        orm[y:y + h, x:x + w, 2] = np.clip(o['m'], 0, 1)
        if 'e' in o:
            emi[y:y + h, x:x + w] = np.clip(o['e'], 0, 1)
        shd[y:y + h, x:x + w] = hs(SHADOW.get(p.painter, '#7a3f2a'))
    return col, nrm, orm, emi, shd


tex = {}
for key in ('A', 'B'):
    tex[key] = paint_atlas(key)
    tick('painted atlas %s' % key)

# --------------------------------------------------------------------------------------------------------- AO bake
bake_mats = {}
ao_imgs = {}


def ao_bake():
    S = ATLAS
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = int(os.environ.get('SILE_AO_SAMPLES', '6'))
    sc.cycles.use_denoising = False
    sc.render.film_transparent = False
    for key in ('A', 'B'):
        img = bpy.data.images.new('ao' + key, S, S, float_buffer=True, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(np.ones(S * S * 4, np.float32))
        ao_imgs[key] = img
        mat = bpy.data.materials.new('BakeAO' + key)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        aon = nt.nodes.new('ShaderNodeAmbientOcclusion')
        aon.inputs['Distance'].default_value = 0.30
        aon.samples = 24
        em = nt.nodes.new('ShaderNodeEmission')
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        tx = nt.nodes.new('ShaderNodeTexImage')
        tx.image = img
        nt.links.new(aon.outputs['Color'], em.inputs['Color'])
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
        nt.nodes.active = tx
        bake_mats[key] = mat
    bpy.ops.object.select_all(action='DESELECT')
    sel = []
    for p in PARTS:
        if p.atlas and p.bake:
            p.obj.data.materials.clear()
            p.obj.data.materials.append(bake_mats[p.atlas])
            p.obj.select_set(True)
            sel.append(p.obj)
        else:
            p.obj.hide_render = True
            p.obj.hide_viewport = True
    bpy.context.view_layer.objects.active = sel[0]
    bpy.ops.object.bake(type='EMIT', margin=PAD * 2, margin_type='EXTEND', use_clear=False)
    for p in PARTS:
        p.obj.hide_render = False
        p.obj.hide_viewport = False
        p.obj.data.materials.clear()


def blur(a, passes=2):
    for _ in range(passes):
        a = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) * 0.25
        a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) * 0.25
    return a


AO = {}
if DO_AO:
    ao_bake()
    tick('AO baked')
    for key in ('A', 'B'):
        px = np.empty(ATLAS * ATLAS * 4, np.float32)
        ao_imgs[key].pixels.foreach_get(px)
        AO[key] = blur(np.clip(px.reshape(ATLAS, ATLAS, 4)[..., 0], 0, 1), 1)
else:
    for key in ('A', 'B'):
        AO[key] = np.ones((ATLAS, ATLAS), np.float32)

final = {}
for key in ('A', 'B'):
    col, nrm, orm, emi, shd = tex[key]
    occ = np.clip((1.0 - AO[key]) ** 0.9 * 1.25, 0, 1)[..., None]
    col_f = col * (1.0 - occ * (1.0 - shd))
    # final grade: a little more saturation and a slightly deeper mid-tone so the game's toon ramp + hemisphere keep the colour rich
    lum = (col_f * np.array([0.299, 0.587, 0.114], np.float32)).sum(-1, keepdims=True)
    col_f = np.clip(lum + (col_f - lum) * 1.16, 0, 1) ** 1.10
    # subtle warm "transmission" on very bright thin edges is already painted; keep the albedo in sRGB
    half = ATLAS // 2
    orm2 = orm.reshape(half, 2, half, 2, 3).mean((1, 3))
    emi2 = emi.reshape(half, 2, half, 2, 3).mean((1, 3))
    final[key] = (np.clip(col_f, 0, 1), nrm, orm2, emi2)
tick('textures composed')
# ========================================================================================================= ARMATURE
def Lb(v):
    return (v.x, v.y, v.z)


bones = [
    ('root', (0, 0, 0), (0, 0, 0.30), None),
    ('hips', J['hips'], (0, 0, 0.80), 'root'),
    ('spine', J['spine'], (0, 0, 0.92), 'hips'),
    ('chest', J['chest'], (0, 0, 1.06), 'spine'),
    ('neck', J['neck'], (0, 0, 1.10), 'chest'),
    ('head', J['head'], (0, 0, 1.66), 'neck'),
]
for side, sgn in (('L', 1), ('R', -1)):
    ep, en, B = EYE[side]
    bones.append(('lid' + side, Lb(ep), Lb(ep + V((0, 0, 0.05))), 'head'))
    bones.append(('lidLow' + side, Lb(ep), Lb(ep - V((0, 0, 0.05))), 'head'))
    bones.append(('eye' + side, Lb(ep), Lb(ep + en * 0.06), 'head'))
    bones.append(('brow' + side, Lb(BROW_C[sgn]), Lb(BROW_C[sgn] + head_point(sgn * EYE_AZ, 20.0)[1] * 0.03), 'head'))
bones.append(('jaw', Lb(MOUTH_C + V((-0.01, 0, 0.0))), Lb(MOUTH_C + V((-0.01, 0, -0.05))), 'head'))
for s_, nm in ((1, 'mouthL'), (-1, 'mouthR')):
    bones.append((nm, Lb(CORNER[s_]), Lb(CORNER[s_] + V((0.02, 0, 0))), 'head'))
for i, name in enumerate(('cap1', 'cap2', 'cap3')):
    tail_end = CAPJ[i + 1] if i < 2 else V((-1.04, 0, 1.19))
    bones.append((name, Lb(CAPJ[i]), Lb(tail_end), 'head' if i == 0 else 'cap%d' % i))
for i, name in enumerate(('scarf1', 'scarf2', 'scarf3')):
    tail_end = SCARFJ[i + 1] if i < 2 else V((-0.53, 0, 0.50))
    bones.append((name, Lb(SCARFJ[i]), Lb(tail_end), 'chest' if i == 0 else 'scarf%d' % i))
bones.append(('lantern', Lb(HOOK), Lb(HOOK + V((0.05, 0, -0.14))), 'spine'))
bones.append(('leafVeil', (0, 0, 1.64), (0, 0, 1.95), 'head'))
for side in 'LR':
    a = ARM[side]
    bones.append(('upperArm' + side, Lb(a['sh']), Lb(a['el']), 'chest'))
    bones.append(('forearm' + side, Lb(a['el']), Lb(a['wr']), 'upperArm' + side))
    hc, d, fwd, sn = HAND[side]
    bones.append(('hand' + side, Lb(a['wr']), Lb(a['wr'] + d * 0.12), 'forearm' + side))
    bones.append(('fingers' + side, Lb(hc + d * 0.05), Lb(hc + d * 0.13), 'hand' + side))
    bones.append(('thumb' + side, Lb(hc + fwd * 0.05), Lb(hc + fwd * 0.078 + d * 0.052), 'hand' + side))
for side, sgn in (('L', 1), ('R', -1)):
    hy = sgn * HIPY
    bones.append(('thigh' + side, (0, hy, HIPZ), (0, hy, KNEEZ), 'hips'))
    bones.append(('shin' + side, (0, hy, KNEEZ), (0, hy, ANKLEZ), 'thigh' + side))
    bones.append(('foot' + side, (0, hy, ANKLEZ), (0.12, hy, ANKLEZ), 'shin' + side))
    bones.append(('toe' + side, (0.12, hy, 0.062), (0.27, hy, 0.05), 'foot' + side))
bones.append(('chargeOrb', Lb(hand_c), Lb(hand_c + V((0, 0, 0.12))), 'handR'))
arm_obj = rig('SileRig', bones)
tick('armature: %d bones' % len(bones))

# ======================================================================================== MATERIALS (glTF PBR, WebP)
def make_image(name, arr, noncolor):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    im.pixels.foreach_set(rgba.ravel())
    im.pack()
    return im


IMG = {}
for key in ('A', 'B'):
    col_f, nrm, orm2, emi2 = final[key]
    IMG[key] = {'c': make_image('SileColor' + key, col_f, False), 'n': make_image('SileNormal' + key, nrm, True),
                'o': make_image('SileORM' + key, orm2, True), 'e': make_image('SileEmissive' + key, emi2, False) if key == 'A' else None}
tick('images created')
if os.environ.get('SILE_DUMP'):
    dump = os.environ['SILE_DUMP']
    os.makedirs(dump, exist_ok=True)
    for key in ('A', 'B'):
        for kind, im in IMG[key].items():
            if im is None:
                continue
            im.filepath_raw = os.path.join(dump, 'sile_%s_%s.png' % (key, kind))
            im.file_format = 'PNG'
            im.save()



def build_material(name, key, double=False, emissive=False, strength=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']

    def tx(img, y):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        t.location = (-700, y)
        return t
    nt.links.new(tx(IMG[key]['c'], 300).outputs['Color'], bsdf.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tx(IMG[key]['n'], 0).outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    to = tx(IMG[key]['o'], -300)
    sp = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(to.outputs['Color'], sp.inputs['Color'])
    nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
    if emissive:
        nt.links.new(tx(IMG[key]['e'], -600).outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = strength
    else:
        bsdf.inputs['Emission Strength'].default_value = 0.0
    bsdf.inputs['Specular IOR Level'].default_value = 0.35
    mat.use_backface_culling = not double
    return mat


MATS = {
    'main': build_material('SileCloth', 'A'),
    'glow': build_material('SileLantern', 'A', emissive=True, strength=2.0),
    'orb': build_material('SileOrb', 'A', emissive=True, strength=1.25),
    'face': build_material('SileCeramic', 'B'),
    'eyes': build_material('SileEyes', 'B'),
    'leaf': build_material('SileLeaf', 'B', double=True),
}
halo = bpy.data.materials.new('SileHalo')
halo.use_nodes = True
hb = halo.node_tree.nodes['Principled BSDF']
hb.inputs['Base Color'].default_value = (0.7, 1.0, 0.85, 1.0)
hb.inputs['Alpha'].default_value = 0.30
hb.inputs['Emission Color'].default_value = (0.62, 1.0, 0.85, 1.0)
hb.inputs['Emission Strength'].default_value = 2.0
halo.blend_method = 'BLEND'
try:
    halo.surface_render_method = 'BLENDED'
except Exception:
    pass
halo.use_backface_culling = False
MATS['halo'] = halo
for _k in ('eyes', 'glow', 'orb', 'halo'):   # read by the game's Look.js: no inverted-hull outline on these (eyes, lips, glow)
    MATS[_k]['noOutline'] = 1
for p in PARTS:
    p.obj.data.materials.append(MATS[p.mat])

# ============================================================================================ WEIGHTS + JOIN + SKIN
def vg(obj, name):
    if name not in obj.vertex_groups:
        obj.vertex_groups.new(name=name)
    return obj.vertex_groups[name]


bone_names = {b[0] for b in bones}
for p in PARTS:
    o = p.obj
    if o in RIGID:
        assert RIGID[o] in bone_names, RIGID[o]
        vg(o, RIGID[o]).add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    else:
        fn = WFN[o]
        for v in o.data.vertices:
            w = fn(v.co.copy())
            items = sorted(((k, x) for k, x in w.items() if x > 0.004), key=lambda kv: -kv[1])[:4]
            tot = sum(x for _, x in items)
            for k, x in items:
                assert k in bone_names, k
                vg(o, k).add([v.index], x / tot, 'REPLACE')
tick('weights assigned')
_bb = [v.co for p in PARTS for v in p.obj.data.vertices if p.name not in ('LeafVeil', 'VeilStalk', 'ChargeOrb', 'ChargeHalo')]
print('BBOX x', round(min(v.x for v in _bb), 3), round(max(v.x for v in _bb), 3), 'y', round(min(v.y for v in _bb), 3), round(max(v.y for v in _bb), 3), 'z', round(min(v.z for v in _bb), 3), round(max(v.z for v in _bb), 3))

GROUPS = {'main': 'Sile', 'face': 'SileFace', 'eyes': 'SileEyes', 'leaf': 'SileLeaf', 'glow': 'SileGlow', 'orb': 'SileOrb', 'halo': 'SileHalo'}
meshes = []
for mname, oname in GROUPS.items():
    objs = [p.obj for p in PARTS if p.mat == mname]
    joined = join(objs, oname)
    joined.parent = arm_obj
    md = joined.modifiers.new('Armature', 'ARMATURE')
    md.object = arm_obj
    meshes.append(joined)
tri_total = stats(meshes)
tick('joined: %d tris, %d verts' % (tri_total, sum(len(m.data.vertices) for m in meshes)))
# ======================================================================================================================
#  POSE SOLVER + CLIPS
# ======================================================================================================================
DEG = math.pi / 180.0
LID_OPEN, LID_HALF, LID_CLOSED = 0.0, 0.5, 1.0     # eyelid closure 0..1 (lid bones hinge about the head's Y axis)
HIDE = 0.001

REST = {b.name: (b.matrix_local.to_3x3().copy(), b.matrix_local.translation.copy()) for b in arm_obj.data.bones}
PARENT = {b.name: (b.parent.name if b.parent else None) for b in arm_obj.data.bones}
ORDER = [b[0] for b in bones]
LEG_BONES = {'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'}

H_HIPS = REST['hips'][1]
L1 = (REST['shinL'][1] - REST['thighL'][1]).length
L2 = (REST['footL'][1] - REST['shinL'][1]).length
FOOT_PTS = [(FOOT_C.x + FOOT_R[0] * math.cos(a * DEG), FOOT_C.z + FOOT_R[1] * math.sin(a * DEG)) for a in range(0, 360, 5)]


def ankle_h(pitch_deg):
    """Ankle height that makes the (rolling) sole touch the ground for a given foot pitch (toe-down positive)."""
    p = pitch_deg * DEG
    s, c = math.sin(p), math.cos(p)
    return max(-(-x * s + z * c) for x, z in FOOT_PTS)


def Rm(d):
    return Euler((d[0] * DEG, d[1] * DEG, d[2] * DEG), 'XYZ').to_matrix()


def Ry(deg):
    return Matrix.Rotation(deg * DEG, 3, 'Y')


P0 = {b: (0.0, 0.0, 0.0) for b in ORDER if b not in LEG_BONES and b != 'root'}
P0.update({
    'hips_loc': (0.0, 0.0, -0.02), 's_root': (1.0, 1.0, 1.0), 's_hips': (1.0, 1.0, 1.0),
    's_chest': (1.0, 1.0, 1.0),
    's_leafVeil': (HIDE,) * 3, 's_chargeOrb': (HIDE,) * 3,
    's_upperArmL': (1.0, 1.0, 1.0), 's_upperArmR': (1.0, 1.0, 1.0), 's_forearmL': (1.0, 1.0, 1.0), 's_forearmR': (1.0, 1.0, 1.0),
    's_handL': (1.0, 1.0, 1.0), 's_handR': (1.0, 1.0, 1.0),
    'l_jaw': (0.0, 0.0, 0.0), 'l_mouthL': (0.0, 0.0, 0.0), 'l_mouthR': (0.0, 0.0, 0.0), 'l_browL': (0.0, 0.0, 0.0), 'l_browR': (0.0, 0.0, 0.0),
    'footL': (0.0, 0.0), 'footR': (0.0, 0.0), 'pitchL': 0.0, 'pitchR': 0.0,
    'legL': (0.0, -0.57), 'legR': (0.0, -0.57), 'gndL': 1.0, 'gndR': 1.0, 'abL': 0.0, 'abR': 0.0,
})
LOC_KEYS = [k[2:] for k in P0 if k.startswith('l_')]


def hip_joint(P, side):
    Wh = Rm(P['hips'])
    return V(P['hips_loc']) + H_HIPS + Wh @ (REST['thigh' + side][1] - H_HIPS)


def solve_leg(P, side):
    hj = hip_joint(P, side)
    g = P['gnd' + side]
    fx, lift = P['foot' + side]
    pitch = P['pitch' + side]
    wx, wz = fx, ankle_h(pitch) + lift
    rx_, rz_ = P['leg' + side]
    tx, tz = wx * g + (hj.x + rx_) * (1 - g), wz * g + (hj.z + rz_) * (1 - g)
    dx, dz = tx - hj.x, tz - hj.z
    dist = max(0.08, min(math.hypot(dx, dz), (L1 + L2) * 0.9995))
    base = math.atan2(dz, dx)
    cosA = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)
    A = math.acos(max(-1.0, min(1.0, cosA)))
    th1 = base + A
    kx, kz = hj.x + L1 * math.cos(th1), hj.z + L1 * math.sin(th1)
    ax, az = hj.x + dist * math.cos(base), hj.z + dist * math.sin(base)
    th2 = math.atan2(az - kz, ax - kx)
    return (-90.0 - th1 / DEG), (-90.0 - th2 / DEG), pitch


def local_scale(bone, ws):
    R = REST[bone][0]
    out = [1.0, 1.0, 1.0]
    for i in range(3):
        j = max(range(3), key=lambda jj: abs(R[jj][i]))
        out[i] = ws[j]
    return tuple(out)


_prev_eul = {}


def solve(P):
    """Pose dict -> {bone: (loc, euler, scale)} in bone-local pose space."""
    W = {}
    out = {}
    for name in ORDER:
        if name.startswith('thigh'):
            side = name[-1]
            r1, r2, pitch = solve_leg(P, side)
            Wp = W['hips']
            ab = P.get('ab' + side, 0.0)
            Wt = Ry(r1) @ Matrix.Rotation(ab * DEG, 3, 'X')
            Ws = Ry(r2) @ Matrix.Rotation(ab * DEG, 3, 'X')
            Wf = Ry(pitch)
            for bn, Wb, Dp in (('thigh' + side, Wt, Wp), ('shin' + side, Ws, Wt), ('foot' + side, Wf, Ws)):
                D = Dp.inverted() @ Wb
                W[bn] = Wb
                out[bn] = (V((0, 0, 0)), D, (1.0, 1.0, 1.0))
            continue
        if name in LEG_BONES:
            continue
        Wp = W[PARENT[name]] if PARENT[name] else Matrix.Identity(3)
        D = Matrix.Identity(3) if name == 'root' else Rm(P[name])
        W[name] = Wp @ D
        loc = V((0, 0, 0))
        if name == 'hips':
            loc = REST['hips'][0].inverted() @ V(P['hips_loc'])
        elif name in LOC_KEYS:
            loc = REST[name][0].inverted() @ V(P['l_' + name])
        if name in ('root', 'hips'):
            sc = local_scale(name, P['s_' + name])
        else:
            sc = P.get('s_' + name, (1.0, 1.0, 1.0))
        out[name] = (loc, D, sc)
    res = {}
    for name, (loc, D, sc) in out.items():
        R = REST[name][0]
        M = R.inverted() @ D @ R
        e = M.to_euler('XYZ', _prev_eul.get(name, Euler((0, 0, 0), 'XYZ')))
        _prev_eul[name] = e
        res[name] = (tuple(loc), tuple(e), tuple(sc))
    return res


def bake(name, poses, loop):
    """poses: list of pose dicts, one per frame starting at frame 0. loop: append frame 0 again as the closing key."""
    _prev_eul.clear()
    seq = list(poses) + ([poses[0]] if loop else [])
    arm_obj.animation_data_create()
    act = bpy.data.actions.new(name)
    arm_obj.animation_data.action = act
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'
    prev_q, worst = {}, (0.0, '')
    for i, P in enumerate(seq):
        sol = solve(P)
        for bn, (_, eul, _) in sol.items():
            q = Euler(eul, 'XYZ').to_quaternion()
            if bn in prev_q:
                ang = math.degrees(prev_q[bn].rotation_difference(q).angle)
                if ang > worst[0]:
                    worst = (ang, '%s@%d' % (bn, i))
            prev_q[bn] = q
        for pb in arm_obj.pose.bones:
            loc, eul, sc = sol[pb.name]
            pb.location = loc
            pb.rotation_euler = eul
            pb.scale = sc
            pb.keyframe_insert('rotation_euler', frame=i)
            pb.keyframe_insert('location', frame=i)
            pb.keyframe_insert('scale', frame=i)
    bpy.ops.object.mode_set(mode='OBJECT')
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, act)
    arm_obj.animation_data.action = None
    act.use_fake_user = True
    for pb in arm_obj.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    print('   max per-frame bone step %.1f deg (%s)' % worst)
    return act


# ------------------------------------------------------------------------------------------------ pose utilities
def lerp(a, b, t):
    return a + (b - a) * t


def lerpv(a, b, t):
    if isinstance(a, tuple):
        return tuple(x + (y - x) * t for x, y in zip(a, b))
    return a + (b - a) * t


def blend(pa, pb, t):
    return {k: lerpv(pa[k], pb[k], t) for k in pa}


def mk(**kw):
    d = dict(P0)
    d.update(kw)
    return d


EASE = {
    'smooth': lambda t: t * t * (3 - 2 * t),
    'lin': lambda t: t,
    'out': lambda t: 1 - (1 - t) ** 3,
    'in': lambda t: t ** 3,
    'snap': lambda t: 1 - (1 - t) ** 5,
    'fast': lambda t: 0.7 * t + 0.3 * (1 - (1 - t) ** 3),
}


def keyed(keys, n):
    """keys: [(frame, pose, ease_into_this_key)] (frames start at 0) -> list of n dense poses (frames 0..n-1)."""
    keys = sorted(keys, key=lambda k: k[0])
    out = []
    for f in range(n):
        if f <= keys[0][0]:
            out.append(dict(keys[0][1]))
            continue
        if f >= keys[-1][0]:
            out.append(dict(keys[-1][1]))
            continue
        for (fa, pa, _), (fb, pb, eb) in zip(keys[:-1], keys[1:]):
            if fa <= f <= fb:
                t = (f - fa) / float(fb - fa)
                out.append(blend(pa, pb, EASE[eb](t)))
                break
    return out


def lag_bones(poses, bones_, frames_per, cyclic):
    """Delay each successive bone of a chain by frames_per frames (follow-through)."""
    n = len(poses)
    res = [dict(p) for p in poses]
    for k, b in enumerate(bones_):
        d = k * frames_per
        for i in range(n):
            j = (i - d) % n if cyclic else max(0, i - d)
            res[i][b] = poses[j][b]
    return res


def S(t, f=1, ph=0.0):
    return math.sin(2 * math.pi * (f * t + ph))


def Cc(t, f=1, ph=0.0):
    return math.cos(2 * math.pi * (f * t + ph))


def _axis_euler(axis, deg):
    e = Matrix.Rotation(deg * DEG, 3, axis).to_euler('XYZ')
    return (e.x / DEG, e.y / DEG, e.z / DEG)


def lid_keys(v):
    """Eyelid closure 0 (open) .. 1 (closed): the lids are half shells hinged about the eye's horizontal axis."""
    v = max(0.0, min(1.0, v))
    up = 100.0 - 100.0 * (1.0 - v) ** 2.2
    lw = max(0.0, (v - 0.30) / 0.70)
    low = -(100.0 - 100.0 * (1.0 - lw) ** 2.2)
    out = {}
    for side in 'LR':
        ax = EYE[side][2].col[1]
        out['lid' + side] = _axis_euler(ax, up)
        out['lidLow' + side] = _axis_euler(ax, low)
    return out


def lids(P, v):
    P.update(lid_keys(v))


def arms_pose(P, L=None, R=None):
    for side, d in (('L', L), ('R', R)):
        if d:
            for k, bn in (('ua', 'upperArm'), ('fa', 'forearm'), ('ha', 'hand')):
                if k in d:
                    P[bn + side] = d[k]


def tails(P, cap=(0, 0, 0), scarf=(0, 0, 0), capz=(0, 0, 0), scarfz=(0, 0, 0)):
    for i in range(3):
        P['cap%d' % (i + 1)] = (0.0, cap[i], capz[i])
        P['scarf%d' % (i + 1)] = (0.0, scarf[i], scarfz[i])


def face(P, smile=0.0, jaw=0.0, brow_up=0.0, brow_tilt=0.0, out=0.0, gaze=(0.0, 0.0), lid=None):
    """Mouth / brows / eyes. smile: corners up (negative = frown); jaw: mouth open 0..1; brow_tilt>0 angry, <0 worried;
    out: corners pulled sideways (grit); gaze = (yaw, pitch) degrees."""
    for s_, nm in ((1, 'L'), (-1, 'R')):
        P['l_mouth' + nm] = (-0.002 * abs(smile), s_ * (0.004 * smile + 0.006 * out), 0.012 * smile - 0.004 * jaw)
        P['l_brow' + nm] = (0.0, 0.0, 0.012 * brow_up - 0.003 * abs(brow_tilt) / 10.0)
        P['brow' + nm] = (s_ * brow_tilt, 0.0, 0.0)
        P['eye' + nm] = (0.0, gaze[1], gaze[0])
    P['l_jaw'] = (-0.004 * jaw, 0.0, -0.032 * jaw)
    if lid is not None:
        lids(P, lid)


def fist(P, side, amt):
    s_ = 1 if side == 'L' else -1
    P['fingers' + side] = (-s_ * 88.0 * amt, 0.0, 0.0)
    P['thumb' + side] = (-s_ * 40.0 * amt, 12.0 * amt, 0.0)


def foot_cycle(phi, A, beta, lift, p_hs, p_to, hs_skew=0.45):
    if phi < beta:
        s = phi / beta
        x = A * (1 - 2 * s)
        if s < hs_skew:
            pitch = lerp(p_hs, 0.0, sm(s / hs_skew))
        else:
            pitch = lerp(0.0, p_to, sm((s - hs_skew) / (1 - hs_skew)) ** 1.3)
        return (x, 0.0), pitch
    u = (phi - beta) / (1 - beta)
    x = -A + 2 * A * sm(u * 1.04 if u < 0.96 else 1.0)
    lz = lift * math.sin(math.pi * min(1.0, u ** 0.85)) ** 1.1
    pitch = lerp(p_to, p_hs, sm(min(1.0, u * 1.25)))
    return (x, lz), pitch


def set_foot(P, side, x, lz, pitch):
    P['foot' + side] = (x, lz)
    P['pitch' + side] = pitch
    P['toe' + side] = (0.0, -0.7 * max(pitch, 0.0), 0.0)


# ------------------------------------------------------------------------------------------------------ CLIPS
def clip_idle():
    N = 60
    out = []
    for i in range(N):
        t = i / N
        P = mk()
        b = S(t, 1, -0.08)
        P['hips_loc'] = (0.0, 0.0, -0.026 + 0.004 * S(t, 1, -0.1))
        P['hips'] = (1.0 * S(t, 1, 0.1), 0.5 * S(t), 1.6 * S(t, 1, 0.0))
        P['spine'] = (0.5 * S(t, 1, -0.05), 0.8 * S(t, 1, -0.1), -1.0 * S(t))
        P['chest'] = (0.8 * S(t, 1, -0.1), 1.2 + 1.2 * b, -1.0 * S(t, 1, -0.05))
        P['s_chest'] = (1 + 0.014 * b, 1 + 0.022 * b, 1 + 0.014 * b)
        P['neck'] = (0.0, 1.0 * S(t, 1, -0.2), 0.0)
        P['head'] = (1.2 * S(t, 1, -0.22), -1.5 + 2.0 * S(t, 1, -0.25), 5.0 * S(t, 1, -0.05))
        side_ab = (7 + 1.5 * S(t, 1, -0.12))
        arms_pose(P,
                  L={'ua': (-side_ab, -3.0 + 3.0 * S(t, 1, -0.2), 0), 'fa': (0, -14 - 3 * S(t, 1, -0.3), 0), 'ha': (0, -4 - 3 * S(t, 1, -0.38), 0)},
                  R={'ua': (side_ab, -3.0 + 3.0 * S(t, 1, -0.3), 0), 'fa': (0, -16 - 3 * S(t, 1, -0.4), 0), 'ha': (0, -4 - 3 * S(t, 1, -0.48), 0)})
        fist(P, 'L', 0.16 + 0.04 * S(t, 1, -0.4))
        fist(P, 'R', 0.18 + 0.04 * S(t, 1, -0.5))
        P['lantern'] = (3.0 * S(t, 1, -0.30), 7.0 * S(t, 1, -0.28), 0.0)
        tails(P, cap=(3 + 2.5 * S(t, 1, -0.22), 4 + 4 * S(t, 1, -0.34), 5 + 6 * S(t, 1, -0.46)),
              scarf=(3 + 2 * S(t, 1, -0.2), 4 + 4 * S(t, 1, -0.32), 5 + 6 * S(t, 1, -0.44)),
              capz=(1.5 * S(t, 1, -0.1), 3 * S(t, 1, -0.25), 4 * S(t, 1, -0.4)), scarfz=(2 * S(t, 1, -0.15), 3.5 * S(t, 1, -0.3), 5 * S(t, 1, -0.45)))
        set_foot(P, 'L', 0.05, 0.0, 3.0)
        set_foot(P, 'R', -0.045, 0.0, 2.0)
        # friendly face: soft smile, tiny breathing mouth, wandering eyes, an eyebrow lift at the blink
        f = i
        blinkv = LID_OPEN
        if f in (35, 39):
            blinkv = LID_HALF
        elif f in (36, 37, 38):
            blinkv = LID_CLOSED
        face(P, smile=0.55 + 0.1 * S(t, 1, 0.1), jaw=0.06 * max(0.0, S(t, 1, -0.1)), brow_up=0.12 * math.exp(-((f - 38) / 4.0) ** 2) + 0.05 * b,
             gaze=(7 * S(t, 1, 0.0) + 3 * S(t, 2, 0.2), 2 * S(t, 1, 0.25)), lid=blinkv)
        out.append(P)
    return out, True


def clip_walk():
    N = 24
    A, beta = 0.26, 0.62
    out = []
    for i in range(N):
        t = i / N
        P = mk()
        bob = Cc(t, 2)                                  # +1 at foot contact
        P['hips_loc'] = (0.0, 0.0, -0.04 - 0.02 * bob)
        for side, off in (('L', 0.0), ('R', 0.5)):
            (x, lz), pitch = foot_cycle((t + off) % 1.0, A, beta, 0.11, -14.0, 24.0)
            set_foot(P, side, x, lz, pitch)
        P['hips'] = (2.5 * S(t, 1, 0.0), 5.0, -6.0 * Cc(t))
        P['spine'] = (0.0, 0.0, 2.5 * Cc(t))
        P['chest'] = (-1.5 * S(t, 1, 0.0), -0.5, 6.0 * Cc(t))
        P['head'] = (0.0, -4.0 + 1.5 * Cc(t, 2, 0.1), -1.5 * Cc(t))
        ang = 24.0
        arms_pose(P,
                  L={'ua': (-9, ang * Cc(t), 0), 'fa': (0, -(18 + 11 * Cc(t, 1, 0.08)), 0), 'ha': (0, -6, 0)},
                  R={'ua': (9, -ang * Cc(t), 0), 'fa': (0, -(18 - 11 * Cc(t, 1, 0.08)), 0), 'ha': (0, -6, 0)})
        fist(P, 'L', 0.22)
        fist(P, 'R', 0.22)
        P['lantern'] = (2.0 * S(t, 1, 0.1), -4 + 9 * S(t, 2, -0.25), 0.0)
        tails(P, cap=(4 + 2.5 * S(t, 2, -0.15), 5 + 4 * S(t, 2, -0.28), 6 + 6 * S(t, 2, -0.42)),
              scarf=(6 + 3 * S(t, 2, -0.18), 8 + 5 * S(t, 2, -0.3), 10 + 7 * S(t, 2, -0.44)),
              capz=(2 * S(t, 1, 0.0), 3 * S(t, 1, -0.12), 4 * S(t, 1, -0.24)), scarfz=(3 * S(t, 1, -0.1), 5 * S(t, 1, -0.22), 7 * S(t, 1, -0.34)))
        face(P, smile=0.7, jaw=0.05, gaze=(2 * S(t), 0.0), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_run():
    N = 16
    A, beta = 0.32, 0.30
    out = []
    for i in range(N):
        t = i / N
        P = mk()
        s = (t % 0.5) * 2.0                              # step phase 0..1
        P['hips_loc'] = (0.05, 0.0, -0.095 + 0.078 * (0.5 - 0.5 * math.cos(2 * math.pi * (s - 0.30))))   # lowest mid-stance, highest mid-flight
        for side, off in (('L', 0.0), ('R', 0.5)):
            (x, lz), pitch = foot_cycle((t + off) % 1.0, A, beta, 0.30, -18.0, 38.0, 0.3)
            set_foot(P, side, x, lz, pitch)
        P['hips'] = (3.0 * S(t, 1, 0.0), 13.0 + 1.5 * Cc(t, 2, 0.0), -8.0 * Cc(t))
        P['spine'] = (0.0, 4.0, 3.0 * Cc(t))
        P['chest'] = (-2.0 * S(t), 4.0 + 1.5 * Cc(t, 2, 0.1), 11.0 * Cc(t))
        P['head'] = (0.0, -15.0 - 1.5 * Cc(t, 2, 0.05), -2.0 * Cc(t))
        ang = 55.0
        arms_pose(P,
                  L={'ua': (-12, ang * Cc(t), 0), 'fa': (0, -(78 + 14 * Cc(t, 1, 0.1)), 0), 'ha': (0, -8, 0)},
                  R={'ua': (12, -ang * Cc(t), 0), 'fa': (0, -(78 - 14 * Cc(t, 1, 0.1)), 0), 'ha': (0, -8, 0)})
        fist(P, 'L', 0.75)
        fist(P, 'R', 0.75)
        P['lantern'] = (3.0 * S(t, 1, 0.1), 18 + 16 * S(t, 2, -0.3), 0.0)
        tails(P, cap=(14 + 4 * S(t, 2, -0.1), 14 + 6 * S(t, 2, -0.22), 14 + 8 * S(t, 2, -0.34)),
              scarf=(22 + 5 * S(t, 2, -0.12), 20 + 7 * S(t, 2, -0.24), 20 + 9 * S(t, 2, -0.36)),
              capz=(3 * S(t, 1, 0.0), 5 * S(t, 1, -0.1), 8 * S(t, 1, -0.2)), scarfz=(4 * S(t, 1, -0.1), 7 * S(t, 1, -0.2), 10 * S(t, 1, -0.3)))
        face(P, smile=0.6, jaw=0.35, brow_tilt=7.0, brow_up=0.1, gaze=(0.0, 4.0), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_rise():
    N = 12
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.0, 0.0, 0.0)
        P['s_root'] = (0.95, 0.95, 1.08)
        P['legL'] = (0.22 + 0.012 * w, -0.40)
        P['legR'] = (-0.08 - 0.012 * w, -0.51)
        set_foot(P, 'L', 0, 0, 38.0)
        set_foot(P, 'R', 0, 0, 48.0)
        P['hips'] = (0.0, -4.0, 0.0)
        P['chest'] = (0.0, -5.0, 0.0)
        P['head'] = (0.0, -11.0 + 2 * w, 0.0)
        arms_pose(P,
                  L={'ua': (14, -152 + 5 * w, 0), 'fa': (0, -14 - 4 * w, 0), 'ha': (0, -5, 0)},
                  R={'ua': (-14, -148 - 5 * w, 0), 'fa': (0, -14 + 4 * w, 0), 'ha': (0, -5, 0)})
        fist(P, 'L', 0.1)
        fist(P, 'R', 0.1)
        P['lantern'] = (0.0, -10 + 5 * S(t, 1, -0.2), 0.0)
        tails(P, cap=(-6 + 3 * S(t, 1, -0.1), -10 + 4 * S(t, 1, -0.22), -14 + 5 * S(t, 1, -0.34)),
              scarf=(-4 + 3 * S(t, 1, -0.1), -6 + 4 * S(t, 1, -0.22), -6 + 5 * S(t, 1, -0.34)),
              capz=(2 * w, 3 * S(t, 1, -0.1), 4 * S(t, 1, -0.2)), scarfz=(3 * w, 5 * S(t, 1, -0.1), 6 * S(t, 1, -0.2)))
        face(P, smile=0.9, jaw=0.45, brow_up=0.7, gaze=(0.0, -8.0), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_fall():
    N = 12
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.0, 0.0, 0.0)
        P['s_root'] = (0.96, 0.96, 1.06)
        P['legL'] = (0.05 + 0.03 * w, -0.545)
        P['legR'] = (-0.04 - 0.03 * w, -0.555)
        set_foot(P, 'L', 0, 0, 32.0)
        set_foot(P, 'R', 0, 0, 42.0)
        P['hips'] = (0.0, 4.0, 0.0)
        P['chest'] = (0.0, 5.0, 0.0)
        P['head'] = (0.0, 6.0 + 2 * w, 0.0)
        arms_pose(P,
                  L={'ua': (62 + 6 * w, -44 + 8 * w, 0), 'fa': (0, -22 + 6 * w, 0), 'ha': (0, -8, 0)},
                  R={'ua': (-62 - 6 * w, -40 - 8 * w, 0), 'fa': (0, -28 - 6 * w, 0), 'ha': (0, -8, 0)})
        fist(P, 'L', 0.0)
        fist(P, 'R', 0.0)
        P['lantern'] = (0.0, 28 + 8 * S(t, 1, -0.2), 0.0)
        tails(P, cap=(24 + 4 * S(t, 1, -0.1), 22 + 6 * S(t, 1, -0.22), 22 + 8 * S(t, 1, -0.34)),
              scarf=(30 + 5 * S(t, 1, -0.1), 26 + 7 * S(t, 1, -0.22), 24 + 9 * S(t, 1, -0.34)),
              capz=(3 * w, 5 * S(t, 1, -0.1), 8 * S(t, 1, -0.2)), scarfz=(4 * w, 7 * S(t, 1, -0.1), 10 * S(t, 1, -0.2)))
        face(P, smile=-0.25, jaw=0.65, brow_up=1.0, brow_tilt=-6.0, gaze=(0.0, 10.0), lid=0.0)
        out.append(P)
    return out, True


def clip_glide():
    N = 24
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.0, 0.0, 0.0)
        P['s_leafVeil'] = (1.0, 1.0, 1.0)
        P['leafVeil'] = (3.0 * S(t, 1, 0.1), -4.0 + 2.0 * Cc(t), 4.0 * S(t))
        P['hips'] = (4.0 * S(t, 1, 0.1), 3.0 * S(t, 1, 0.3), 0.0)
        P['chest'] = (-1.5 * S(t, 1, 0.1), -3.0, 0.0)
        P['head'] = (0.0, -5.0 + 2 * Cc(t, 1, 0.2), 3.0 * S(t, 1, -0.1))
        P['legL'] = (0.07 + 0.05 * S(t, 1, 0.1), -0.55)
        P['legR'] = (-0.06 - 0.05 * S(t, 1, 0.1), -0.56)
        set_foot(P, 'L', 0, 0, 28.0 + 6 * S(t, 1, 0.1))
        set_foot(P, 'R', 0, 0, 36.0 - 6 * S(t, 1, 0.1))
        arms_pose(P,
                  L={'ua': (12, -156 + 3 * w, 0), 'fa': (0, -18, 0), 'ha': (0, -5, 0)},
                  R={'ua': (-12, -158 - 3 * w, 0), 'fa': (0, -20, 0), 'ha': (0, -5, 0)})
        fist(P, 'L', 0.7)
        fist(P, 'R', 0.7)
        P['lantern'] = (3.0 * S(t, 1, -0.2), 18 + 8 * S(t, 1, -0.25), 0.0)
        tails(P, cap=(14 + 4 * S(t, 1, -0.1), 12 + 6 * S(t, 1, -0.22), 10 + 8 * S(t, 1, -0.34)),
              scarf=(26 + 5 * S(t, 1, -0.1), 22 + 7 * S(t, 1, -0.22), 20 + 9 * S(t, 1, -0.34)),
              capz=(3 * w, 5 * S(t, 1, -0.1), 8 * S(t, 1, -0.2)), scarfz=(4 * w, 7 * S(t, 1, -0.1), 10 * S(t, 1, -0.2)))
        face(P, smile=0.95, jaw=0.1, brow_up=0.3, gaze=(4 * S(t, 1, 0.2), -6.0), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_wallrun():
    N = 12
    out = []
    for i in range(N):
        t = i / N
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (-0.10, 0.0, 0.05 + 0.02 * Cc(t, 2))
        P['hips'] = (2.0 * S(t), -22.0, 5.0 * Cc(t))
        P['spine'] = (0.0, -4.0, 0.0)
        P['chest'] = (-1.0 * S(t), -6.0, -5.0 * Cc(t))
        P['head'] = (0.0, 20.0, 0.0)
        for side, off in (('L', 0.0), ('R', 0.5)):
            ph = (t + off) % 1.0
            if ph < 0.55:           # stance: the straight leg pushes against the wall, the foot slides down relative to the body
                s = ph / 0.55
                xrel, zrel, pitch = 0.42 - 0.02 * s, -0.10 - 0.28 * s, -80.0
            else:                   # swing: peel off the wall, knee drives up, plant higher
                u = (ph - 0.55) / 0.45
                zrel = -0.38 + 0.30 * sm(u)
                xrel = 0.40 - 0.16 * math.sin(math.pi * u)
                pitch = -80.0 + 34.0 * math.sin(math.pi * u)
            P['leg' + side] = (xrel, zrel)
            set_foot(P, side, 0, 0, pitch)
        a = 38.0
        arms_pose(P,
                  L={'ua': (-6, -34 - a * Cc(t, 1, 0.0), 0), 'fa': (0, -(40 + 14 * Cc(t)), 0), 'ha': (0, -6, 0)},
                  R={'ua': (6, -34 + a * Cc(t, 1, 0.0), 0), 'fa': (0, -(40 - 14 * Cc(t)), 0), 'ha': (0, -6, 0)})
        fist(P, 'L', 0.8)
        fist(P, 'R', 0.8)
        P['lantern'] = (0.0, -24 + 6 * S(t, 2, -0.2), 0.0)
        tails(P, cap=(-8 + 3 * S(t, 2, -0.1), -12 + 4 * S(t, 2, -0.2), -14 + 6 * S(t, 2, -0.3)),
              scarf=(-6 + 3 * S(t, 2, -0.1), -8 + 4 * S(t, 2, -0.2), -8 + 6 * S(t, 2, -0.3)),
              capz=(2 * S(t), 3 * S(t, 1, -0.1), 4 * S(t, 1, -0.2)), scarfz=(3 * S(t), 5 * S(t, 1, -0.1), 6 * S(t, 1, -0.2)))
        face(P, smile=0.25, jaw=0.2, brow_tilt=10.0, out=0.6, gaze=(0.0, -10.0), lid=LID_HALF * 0.5)
        out.append(P)
    return out, True


def clip_pound():
    N = 8
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.04, 0.0, 0.06 + 0.015 * w)
        P['s_root'] = (1.06, 1.06, 0.90)
        P['hips'] = (0.0, 14.0, 0.0)
        P['spine'] = (0.0, 8.0, 0.0)
        P['chest'] = (0.0, 6.0, 0.0)
        P['head'] = (0.0, -12.0, -8.0)                  # chin tucked slightly but the face stays toward the camera
        P['legL'] = (0.25, -0.32 + 0.015 * w)
        P['legR'] = (0.20, -0.35 - 0.015 * w)
        set_foot(P, 'L', 0, 0, 14.0)
        set_foot(P, 'R', 0, 0, 22.0)
        P['abL'] = -6.0
        P['abR'] = 6.0
        arms_pose(P,
                  R={'ua': (30 + 2 * w, -28.0, 0), 'fa': (0, -4, 0), 'ha': (0, -12, 0)},
                  L={'ua': (-6, -80 + 4 * w, 0), 'fa': (0, -88, 0), 'ha': (0, -8, 0)})
        fist(P, 'R', 1.0)
        fist(P, 'L', 0.6)
        P['lantern'] = (0.0, 40 + 8 * w, 0.0)
        tails(P, cap=(26 + 4 * S(t, 1, -0.1), 22 + 6 * S(t, 1, -0.2), 20 + 8 * S(t, 1, -0.3)),
              scarf=(32 + 4 * S(t, 1, -0.1), 28 + 6 * S(t, 1, -0.2), 26 + 8 * S(t, 1, -0.3)),
              capz=(4 * w, 6 * S(t, 1, -0.1), 8 * S(t, 1, -0.2)), scarfz=(5 * w, 8 * S(t, 1, -0.1), 11 * S(t, 1, -0.2)))
        face(P, smile=0.0, jaw=0.75, brow_tilt=14.0, out=0.4, gaze=(0.0, 6.0), lid=LID_HALF * 0.6)
        out.append(P)
    return out, True


def stance(**kw):
    """Grounded fighting stance: left foot forward, right foot back."""
    P = mk(footL=(0.20, 0.0), footR=(-0.17, 0.0), pitchL=2.0, pitchR=8.0, toeR=(0, -5.6, 0))
    P.update(kw)
    return P


def clip_punch():
    N = 12
    guard = stance(hips_loc=(0.0, 0.0, -0.06), hips=(0, 3, -6), spine=(0, 1, 0), chest=(0, 3, -6), head=(0, -2, 6),
                   upperArmR=(-10, -34, 0), forearmR=(0, -96, 0), upperArmL=(10, -42, 0), forearmL=(0, -92, 0))
    guard.update(fingersR=(88 * 0.8, 0, 0), thumbR=(32, 10, 0), fingersL=(-88 * 0.8, 0, 0), thumbL=(-32, 10, 0))
    wind = stance(hips_loc=(-0.08, 0.0, -0.10), hips=(0, -3, -14), spine=(0, 0, -7), chest=(0, -3, -20), head=(0, -2, 30),
                  upperArmR=(-16, 38, 6), forearmR=(0, -112, 0), handR=(0, -10, 0), upperArmL=(10, -66, 0), forearmL=(0, -70, 0),
                  **lid_keys(LID_HALF), footL=(0.20, 0.0), footR=(-0.20, 0.0), pitchR=4.0)
    wind.update(cap1=(0, -4, 0), cap2=(0, -6, 0), cap3=(0, -8, 0), scarf1=(0, -4, 0), scarf2=(0, -6, 0), scarf3=(0, -8, 0),
                fingersR=(88, 0, 0), thumbR=(40, 12, 0), fingersL=(-88 * 0.8, 0, 0), thumbL=(-32, 10, 0))
    face(wind, smile=-0.2, jaw=0.1, brow_tilt=12.0, out=0.4, lid=LID_HALF)
    strike = stance(hips_loc=(0.12, 0.0, -0.09), hips=(0, 9, 18), spine=(0, 3, 6), chest=(0, 6, 14), head=(0, -4, -20),
                    upperArmR=(0, -90, -26), forearmR=(0, -2, 0), handR=(0, 0, 0), upperArmL=(14, 36, 10), forearmL=(0, -60, 0),
                    **lid_keys(LID_HALF), footL=(0.24, 0.0), footR=(-0.15, 0.0), pitchL=0.0, pitchR=20.0)
    strike.update(cap1=(0, 10, 0), cap2=(0, 10, 0), cap3=(0, 10, 0), scarf1=(0, 16, 0), scarf2=(0, 14, 0), scarf3=(0, 12, 0), lantern=(0, 18, 0),
                  s_upperArmR=(1.0, 1.32, 1.0), s_forearmR=(1.0, 1.62, 1.0), s_handR=(1.0, 1.0 / (1.32 * 1.62), 1.0),
                  fingersR=(88, 0, 0), thumbR=(40, 12, 0), fingersL=(-88 * 0.8, 0, 0), thumbL=(-32, 10, 0))
    face(strike, smile=0.1, jaw=0.85, brow_tilt=16.0, out=0.5, lid=LID_HALF)
    over = dict(strike)
    over.update(hips_loc=(0.14, 0.0, -0.08), hips=(0, 10, 22), chest=(0, 7, 18), head=(0, -4, -24), upperArmR=(0, -93, -29),
                s_upperArmR=(1.0, 1.28, 1.0), s_forearmR=(1.0, 1.5, 1.0), s_handR=(1.0, 1.0 / (1.28 * 1.5), 1.0),
                cap1=(0, 4, 0), cap2=(0, 5, 0), cap3=(0, 6, 0), scarf1=(0, 6, 0), scarf2=(0, 7, 0), scarf3=(0, 8, 0))
    keys = [(0, guard, 'smooth'), (2, wind, 'smooth'), (4, strike, 'fast'), (6, over, 'out'), (11, guard, 'smooth')]
    return keyed(keys, N), False


def clip_punchheavy():
    N = 20
    guard = stance(hips_loc=(0.0, 0.0, -0.07), hips=(0, 3, -6), chest=(0, 3, -6), head=(0, -2, 6), upperArmR=(-10, -34, 0), forearmR=(0, -96, 0),
                   upperArmL=(10, -42, 0), forearmL=(0, -92, 0), fingersR=(70, 0, 0), thumbR=(30, 10, 0), fingersL=(-70, 0, 0), thumbL=(-30, 10, 0))
    wind1 = stance(hips_loc=(-0.12, 0.0, -0.16), hips=(0, -6, -22), spine=(0, 0, -9), chest=(0, -4, -28), head=(0, -3, 40),
                   upperArmR=(-20, 62, 10), forearmR=(0, -118, 0), handR=(0, -14, 0), upperArmL=(14, -78, 0), forearmL=(0, -66, 0),
                   footL=(0.24, 0.0), footR=(-0.24, 0.0), pitchL=3.0, pitchR=0.0, **lid_keys(LID_HALF),
                   fingersR=(70, 0, 0), thumbR=(30, 10, 0), fingersL=(-70, 0, 0), thumbL=(-30, 10, 0))
    wind1.update(s_chargeOrb=(0.55, 0.55, 0.55), cap1=(0, -5, 0), cap2=(0, -8, 0), cap3=(0, -10, 0), scarf1=(0, -5, 0), scarf2=(0, -8, 0), scarf3=(0, -10, 0))
    face(wind1, smile=-0.3, jaw=0.15, brow_tilt=14.0, out=0.6, lid=LID_HALF)
    wind2 = dict(wind1)
    wind2.update(hips_loc=(-0.15, 0.0, -0.18), hips=(0, -8, -28), chest=(0, -5, -34), upperArmR=(-22, 70, 12), s_chargeOrb=(1.2, 1.2, 1.2))
    strike = stance(hips_loc=(0.22, 0.0, -0.11), hips=(0, 12, 22), spine=(0, 4, 8), chest=(0, 8, 18), head=(0, -5, -26),
                    upperArmR=(0, -91, -34), forearmR=(0, 0, 0), handR=(0, 0, 0), upperArmL=(16, 44, 12), forearmL=(0, -66, 0),
                    footL=(0.30, 0.0), footR=(-0.16, 0.0), pitchL=0.0, pitchR=24.0, **lid_keys(LID_HALF * 0.6),
                    fingersR=(88, 0, 0), thumbR=(40, 12, 0), fingersL=(-80, 0, 0), thumbL=(-30, 10, 0))
    strike.update(s_chargeOrb=(1.7, 1.7, 1.7), cap1=(0, 14, 0), cap2=(0, 14, 0), cap3=(0, 14, 0), scarf1=(0, 20, 0), scarf2=(0, 18, 0), scarf3=(0, 16, 0), lantern=(0, 22, 0),
                  s_upperArmR=(1.0, 1.7, 1.0), s_forearmR=(1.0, 2.1, 1.0), s_handR=(1.0, 1.0 / (1.7 * 2.1), 1.0))
    face(strike, smile=0.2, jaw=1.0, brow_tilt=18.0, out=0.7, lid=LID_HALF * 0.6)
    follow = dict(strike)
    follow.update(hips_loc=(0.26, 0.0, -0.09), hips=(0, 10, 28), chest=(0, 7, 24), head=(0, -4, -30), upperArmR=(0, -94, -38),
                  s_chargeOrb=(0.9, 0.9, 0.9), cap1=(0, 4, 0), cap2=(0, 6, 0), cap3=(0, 8, 0), scarf1=(0, 6, 0), scarf2=(0, 8, 0), scarf3=(0, 10, 0),
                  s_upperArmR=(1.0, 1.55, 1.0), s_forearmR=(1.0, 1.9, 1.0), s_handR=(1.0, 1.0 / (1.55 * 1.9), 1.0))
    rec = dict(guard)
    rec.update(s_chargeOrb=(HIDE,) * 3)
    keys = [(0, guard, 'smooth'), (5, wind1, 'smooth'), (8, wind2, 'smooth'), (10, strike, 'fast'), (13, follow, 'out'), (19, rec, 'smooth')]
    poses = keyed(keys, N)
    for i, P in enumerate(poses):                       # the orb is released at the impact and shrinks away
        if i >= 13:
            k = max(HIDE, 1.0 - (i - 12) / 4.0)
            s = max(HIDE, 0.9 * k)
            P['s_chargeOrb'] = (s, s, s)
    return poses, False


def clip_charge():
    N = 20
    out = []
    for i in range(N):
        t = i / N
        P = mk(footL=(0.22, 0.0), footR=(-0.22, 0.0), pitchL=2.0, pitchR=2.0)
        pulse = 0.5 + 0.5 * S(t, 2, 0.0)
        P['hips_loc'] = (-0.06, 0.0, -0.16 + 0.008 * S(t, 2, 0.1))
        P['hips'] = (0.0, 7.0, -12.0 + 1.0 * S(t, 4))
        P['spine'] = (0.0, 2.0, -6.0)
        P['chest'] = (0.0, 2.0, -16.0 + 1.5 * S(t, 4, 0.1))
        P['head'] = (0.0, -2.0, 24.0 + 1.0 * S(t, 4, 0.2))
        arms_pose(P,
                  R={'ua': (-16, 52 + 2 * S(t, 4), 8), 'fa': (0, -108 + 3 * S(t, 4, 0.2), 0), 'ha': (0, -8, 0)},
                  L={'ua': (10, -66, 0), 'fa': (0, -72, 0), 'ha': (0, -6, 0)})
        fist(P, 'R', 0.5)
        fist(P, 'L', 0.7)
        os_ = 0.62 + 0.28 * pulse + 0.08 * S(t, 4, 0.3)
        P['s_chargeOrb'] = (os_, os_, os_)
        P['lantern'] = (2.0 * S(t, 4), 12 + 7 * S(t, 4, -0.1), 3.0 * S(t, 4, 0.2))
        tails(P, cap=(0 + 4 * S(t, 4, 0.0), -2 + 6 * S(t, 4, -0.08), -3 + 8 * S(t, 4, -0.16)),
              scarf=(0 + 6 * S(t, 3, 0.0), -2 + 9 * S(t, 3, -0.08), -3 + 12 * S(t, 3, -0.16)),
              capz=(3 * S(t, 3, 0.1), 5 * S(t, 3, 0.0), 7 * S(t, 3, -0.1)), scarfz=(5 * S(t, 3, 0.0), 8 * S(t, 3, -0.1), 11 * S(t, 3, -0.2)))
        face(P, smile=-0.15, jaw=0.14 + 0.04 * S(t, 4), brow_tilt=13.0, out=0.9, lid=LID_HALF)
        out.append(P)
    return out, True


def clip_hurt():
    N = 10
    base = stance(footL=(0.07, 0.0), footR=(-0.06, 0.0), pitchL=2.0, pitchR=2.0, hips_loc=(0.0, 0.0, -0.026))
    hit = dict(base)
    hit.update(hips_loc=(-0.10, 0.0, -0.11), hips=(0, -8, 6), spine=(0, -3, 0), chest=(0, -8, 8), neck=(0, -3, 0), head=(0, -8, 12),
               upperArmL=(46, -26, 0), forearmL=(0, -34, 0), upperArmR=(-44, -20, 0), forearmR=(0, -40, 0), footL=(0.10, 0.0), footR=(-0.03, 0.0),
               s_root=(1.04, 1.04, 0.92), lantern=(0, 26, 0),
               cap1=(0, 12, 0), cap2=(0, 12, 0), cap3=(0, 12, 0), scarf1=(0, 14, 0), scarf2=(0, 14, 0), scarf3=(0, 14, 0),
               fingersL=(-80, 0, 0), fingersR=(80, 0, 0))
    face(hit, smile=-0.6, jaw=1.0, brow_up=0.9, brow_tilt=-16.0, lid=LID_CLOSED * 1.1)
    over = dict(base)
    over.update(hips_loc=(-0.04, 0.0, -0.06), hips=(0, -5, -2), chest=(0, -4, -3), head=(0, 4, -4),
                upperArmL=(18, -8, 0), forearmL=(0, -20, 0), upperArmR=(-16, -8, 0), forearmR=(0, -22, 0),
                cap1=(0, -4, 0), cap2=(0, -6, 0), cap3=(0, -8, 0), scarf1=(0, -4, 0), scarf2=(0, -6, 0), scarf3=(0, -8, 0), lantern=(0, -12, 0))
    face(over, smile=-0.4, jaw=0.5, brow_up=0.5, brow_tilt=-10.0, lid=LID_CLOSED)
    rec = dict(base)
    rec.update(hips_loc=(0.0, 0.0, -0.07), hips=(0, 4, 0), chest=(0, 4, 0), head=(0, 4, 0), upperArmL=(8, 0, 0), upperArmR=(-8, 0, 0))
    face(rec, smile=-0.1, jaw=0.1, brow_up=0.2, lid=LID_HALF)
    keys = [(0, base, 'smooth'), (2, hit, 'out'), (5, over, 'out'), (9, rec, 'smooth')]
    return keyed(keys, N), False


def clip_land():
    N = 8
    base = stance(footL=(0.05, 0.0), footR=(-0.045, 0.0), pitchL=3.0, pitchR=2.0, hips_loc=(0.0, 0.0, -0.026))
    sq = dict(base)
    sq.update(hips_loc=(0.0, 0.0, -0.20), hips=(0, 14, 0), spine=(0, 8, 0), chest=(0, 8, 0), head=(0, -12, 0),
              s_root=(1.10, 1.10, 0.90), upperArmL=(34, -8, 0), forearmL=(0, -24, 0), upperArmR=(-34, -8, 0), forearmR=(0, -24, 0),
              footL=(0.13, 0.0), footR=(-0.08, 0.0), pitchL=8.0, pitchR=6.0, lantern=(0, -22, 0),
              cap1=(0, 10, 0), cap2=(0, 10, 0), cap3=(0, 10, 0), scarf1=(0, 10, 0), scarf2=(0, 10, 0), scarf3=(0, 12, 0))
    face(sq, smile=0.1, jaw=0.35, brow_up=0.3, lid=LID_HALF * 1.5)
    air = dict(base)
    air.update(hips_loc=(0.0, 0.0, -0.07), s_root=(1.04, 1.04, 0.96), hips=(0, 6, 0), chest=(0, 3, 0), head=(0, -5, 0), upperArmL=(20, -4, 0), upperArmR=(-20, -4, 0),
               cap1=(0, -3, 0), cap2=(0, -5, 0), cap3=(0, -8, 0), scarf1=(0, -3, 0), scarf2=(0, -6, 0), scarf3=(0, -8, 0), lantern=(0, 10, 0))
    st = dict(base)
    st.update(s_root=(0.98, 0.98, 1.025), hips_loc=(0.0, 0.0, -0.008), chest=(0, -2, 0), head=(0, -2, 0), upperArmL=(6, 0, 0), upperArmR=(-6, 0, 0))
    face(st, smile=0.5, jaw=0.05)
    keys = [(0, air, 'smooth'), (1, sq, 'snap'), (3, sq, 'lin'), (5, st, 'out'), (7, base, 'smooth')]
    return keyed(keys, N), False


# ---- Verbes de la version 6 : glissade, nage, liane, rebord. Mêmes conventions que les clips ci-dessus
# (tangage y > 0 = buste vers l'avant ; jambes « en l'air » : cible du pied relative à la hanche).
def clip_slide():
    """Glissade : assis très bas, buste en arrière, jambes en avant, une main traîne au sol."""
    N = 12
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (-0.06, 0.0, -0.41 + 0.008 * S(t, 2))
        P['hips'] = (0.0, -46.0 + 2.0 * w, 0.0)
        P['spine'] = (0.0, 10.0, 0.0)
        P['chest'] = (0.0, 14.0, -4.0)
        P['head'] = (0.0, 24.0 - 2.0 * w, 0.0)
        P['legL'] = (0.52, -0.10 + 0.012 * w)
        P['legR'] = (0.38, -0.01 - 0.012 * w)
        set_foot(P, 'L', 0, 0, -34.0)
        set_foot(P, 'R', 0, 0, -22.0)
        arms_pose(P,
                  L={'ua': (14, -64 + 4 * w, 0), 'fa': (0, -26, 0), 'ha': (0, -8, 0)},
                  R={'ua': (-22, 52 - 3 * w, 0), 'fa': (0, -8, 0), 'ha': (0, 18, 0)})
        fist(P, 'L', 0.5)
        fist(P, 'R', 0.0)
        P['lantern'] = (0.0, -30 + 6 * S(t, 2, -0.2), 0.0)
        tails(P, cap=(-16 + 4 * S(t, 2, -0.1), -18 + 5 * S(t, 2, -0.2), -20 + 7 * S(t, 2, -0.3)),
              scarf=(-12 + 4 * S(t, 2, -0.1), -14 + 5 * S(t, 2, -0.2), -16 + 7 * S(t, 2, -0.3)),
              capz=(2 * w, 3 * S(t, 1, -0.1), 4 * S(t, 1, -0.2)), scarfz=(3 * w, 5 * S(t, 1, -0.1), 6 * S(t, 1, -0.2)))
        face(P, smile=0.7, jaw=0.35, brow_up=0.4, brow_tilt=6.0, gaze=(0.0, -4.0), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_swim():
    """Nage : corps à l'horizontale, brasse des bras, battement des jambes, tête relevée."""
    N = 24
    out = []
    for i in range(N):
        t = i / N
        a = 0.5 - 0.5 * Cc(t)                    # 0 = bras tendus devant, 1 = bras ramenés le long du corps
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.0, 0.0, -0.05 + 0.03 * S(t, 1, 0.2))
        P['hips'] = (3.0 * S(t, 2), 72.0 + 4.0 * S(t, 1, 0.1), 0.0)
        P['spine'] = (0.0, -6.0, 0.0)
        P['chest'] = (0.0, -10.0 - 4.0 * a, 0.0)
        P['neck'] = (0.0, -14.0, 0.0)
        P['head'] = (0.0, -40.0 + 6.0 * a, 0.0)
        P['legL'] = (-0.52, -0.04 + 0.10 * S(t, 2))
        P['legR'] = (-0.52, -0.04 - 0.10 * S(t, 2))
        set_foot(P, 'L', 0, 0, 62.0 + 10 * S(t, 2))
        set_foot(P, 'R', 0, 0, 62.0 - 10 * S(t, 2))
        arms_pose(P,
                  L={'ua': (10 + 46 * math.sin(math.pi * a), -162 + 104 * a, 0), 'fa': (0, -8 - 44 * math.sin(math.pi * a), 0), 'ha': (0, -6, 0)},
                  R={'ua': (-10 - 46 * math.sin(math.pi * a), -162 + 104 * a, 0), 'fa': (0, -8 - 44 * math.sin(math.pi * a), 0), 'ha': (0, -6, 0)})
        fist(P, 'L', 0.1)
        fist(P, 'R', 0.1)
        P['lantern'] = (0.0, -40 + 8 * S(t, 1, -0.2), 0.0)
        tails(P, cap=(-30 + 6 * S(t, 1, -0.1), -22 + 8 * S(t, 1, -0.22), -16 + 10 * S(t, 1, -0.34)),
              scarf=(-34 + 6 * S(t, 1, -0.1), -24 + 8 * S(t, 1, -0.22), -18 + 10 * S(t, 1, -0.34)),
              capz=(3 * S(t), 5 * S(t, 1, -0.1), 8 * S(t, 1, -0.2)), scarfz=(4 * S(t), 7 * S(t, 1, -0.1), 10 * S(t, 1, -0.2)))
        face(P, smile=0.3, jaw=0.55 * a, brow_up=0.5, gaze=(0.0, -8.0), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_swing():
    """Liane : les deux poings au-dessus de la tête, le corps et les jambes se balancent en retard."""
    N = 24
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.03 * w, 0.0, -0.01)
        P['hips'] = (0.0, 12.0 * S(t, 1, -0.08), 0.0)
        P['chest'] = (0.0, -6.0 * w, 0.0)
        P['head'] = (0.0, -10.0 + 6.0 * w, 0.0)
        P['legL'] = (0.06 + 0.16 * S(t, 1, -0.16), -0.53)
        P['legR'] = (-0.05 + 0.16 * S(t, 1, -0.22), -0.55)
        set_foot(P, 'L', 0, 0, 26.0 + 10 * S(t, 1, -0.2))
        set_foot(P, 'R', 0, 0, 34.0 + 10 * S(t, 1, -0.25))
        arms_pose(P,
                  L={'ua': (8, -160 + 5 * w, 0), 'fa': (0, -14, 0), 'ha': (0, -4, 0)},
                  R={'ua': (-8, -162 + 5 * w, 0), 'fa': (0, -16, 0), 'ha': (0, -4, 0)})
        fist(P, 'L', 1.0)
        fist(P, 'R', 1.0)
        P['lantern'] = (0.0, 22 * S(t, 1, -0.3), 0.0)
        tails(P, cap=(16 * S(t, 1, -0.2), 18 * S(t, 1, -0.3), 20 * S(t, 1, -0.4)),
              scarf=(18 * S(t, 1, -0.2), 20 * S(t, 1, -0.3), 22 * S(t, 1, -0.4)),
              capz=(3 * w, 5 * S(t, 1, -0.1), 8 * S(t, 1, -0.2)), scarfz=(4 * w, 7 * S(t, 1, -0.1), 10 * S(t, 1, -0.2)))
        face(P, smile=0.95, jaw=0.3, brow_up=0.5, gaze=(0.0, 6.0 * w), lid=LID_OPEN)
        out.append(P)
    return out, True


def clip_hang():
    """Rebord : suspendu par les mains, face à la paroi, les jambes pendent et oscillent à peine."""
    N = 24
    out = []
    for i in range(N):
        t = i / N
        w = S(t)
        P = mk(gndL=0.0, gndR=0.0)
        P['hips_loc'] = (0.0, 0.0, -0.02 + 0.006 * w)
        P['hips'] = (0.0, -6.0 + 2.0 * w, 0.0)
        P['chest'] = (0.0, -4.0, 0.0)
        P['head'] = (0.0, -20.0, 0.0)
        P['legL'] = (0.07 + 0.025 * w, -0.55)
        P['legR'] = (-0.02 - 0.025 * w, -0.56)
        set_foot(P, 'L', 0, 0, 22.0)
        set_foot(P, 'R', 0, 0, 34.0)
        arms_pose(P,
                  L={'ua': (8, -150, 0), 'fa': (0, -24, 0), 'ha': (0, -20, 0)},
                  R={'ua': (-8, -152, 0), 'fa': (0, -26, 0), 'ha': (0, -20, 0)})
        fist(P, 'L', 0.9)
        fist(P, 'R', 0.9)
        P['lantern'] = (0.0, 6 * S(t, 1, -0.2), 0.0)
        tails(P, cap=(4 * S(t, 1, -0.1), 5 * S(t, 1, -0.2), 6 * S(t, 1, -0.3)),
              scarf=(4 * S(t, 1, -0.1), 5 * S(t, 1, -0.2), 6 * S(t, 1, -0.3)))
        face(P, smile=0.15, jaw=0.2, brow_up=0.7, brow_tilt=-6.0, gaze=(0.0, -12.0), lid=LID_OPEN)
        out.append(P)
    return out, True


CLIP_FUNCS = (('Idle', clip_idle), ('Walk', clip_walk), ('Run', clip_run), ('Rise', clip_rise), ('Fall', clip_fall), ('Glide', clip_glide),
              ('WallRun', clip_wallrun), ('Pound', clip_pound), ('Punch', clip_punch), ('PunchHeavy', clip_punchheavy), ('Charge', clip_charge),
              ('Hurt', clip_hurt), ('Land', clip_land),
              ('Slide', clip_slide), ('Swim', clip_swim), ('Swing', clip_swing), ('Hang', clip_hang))
for cname, fn in CLIP_FUNCS:
    poses, is_loop = fn()
    if not is_loop:   # secondary follow-through on one-shot clips (loops carry their own phase lag)
        poses = lag_bones(poses, ['cap1', 'cap2', 'cap3'], 1, False)
        poses = lag_bones(poses, ['scarf1', 'scarf2', 'scarf3'], 1, False)
    for _P in poses:   # leafVeil only exists in Glide; chargeOrb only in Charge / PunchHeavy
        assert (_P['s_leafVeil'][0] > 0.5) == (cname == 'Glide'), cname
        assert _P['s_chargeOrb'][0] < 0.01 or cname in ('Charge', 'PunchHeavy'), cname
    bake(cname, poses, is_loop)
    print('clip', cname, len(poses), 'loop' if is_loop else 'once', round(time.time() - T0, 1), 's')
tick('clips baked')

# ----------------------------------------------------------------------------------------------- self-check + export
EXPECTED_V1_BONES = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'lidL', 'lidR', 'cap1', 'cap2', 'cap3', 'scarf1', 'scarf2', 'scarf3', 'lantern',
                     'leafVeil', 'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'chargeOrb']
NEW_BONES = ['lidLowL', 'lidLowR', 'eyeL', 'eyeR', 'browL', 'browR', 'jaw', 'mouthL', 'mouthR', 'thumbL', 'fingersL', 'thumbR', 'fingersR', 'toeL', 'toeR']
EXPECTED_CLIPS = {'Idle': (60, True), 'Walk': (24, True), 'Run': (16, True), 'Rise': (12, True), 'Fall': (12, True), 'Glide': (24, True), 'WallRun': (12, True),
                  'Pound': (8, True), 'Punch': (12, False), 'PunchHeavy': (20, False), 'Charge': (20, True), 'Hurt': (10, False), 'Land': (8, False),
                  'Slide': (12, True), 'Swim': (24, True), 'Swing': (24, True), 'Hang': (24, True)}
have = {b.name for b in arm_obj.data.bones}
assert set(EXPECTED_V1_BONES) <= have, 'a v1 bone is missing: %s' % (set(EXPECTED_V1_BONES) - have)
assert have == set(EXPECTED_V1_BONES) | set(NEW_BONES), 'unexpected bones %s' % (have ^ (set(EXPECTED_V1_BONES) | set(NEW_BONES)))
assert tri_total <= 45000, 'triangle budget exceeded: %d' % tri_total
assert sorted(a.name for a in bpy.data.actions) == sorted(EXPECTED_CLIPS), 'clip list changed'
for _n, (_frames, _loop) in EXPECTED_CLIPS.items():
    _lo, _hi = bpy.data.actions[_n].frame_range
    assert _lo == 0 and _hi == (_frames if _loop else _frames - 1), (_n, _lo, _hi)


def export_sile(filename, objs):
    os.makedirs(kit.OUT, exist_ok=True)
    path = os.path.join(kit.OUT, filename)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_yup=True, export_cameras=False, export_lights=False,
        export_extras=True, export_materials='EXPORT', export_image_format='WEBP', export_image_quality=int(os.environ.get('SILE_WEBP', '86')),
        export_texcoords=True, export_normals=True, export_skins=True, export_force_sampling=True, export_optimize_animation_size=False)
    print('EXPORTED', path, os.path.getsize(path), 'bytes')
    return path


export_sile('sile.glb', meshes + [arm_obj])
print('SILE tris', tri_total, 'bones', len(arm_obj.data.bones), 'actions', [a.name for a in bpy.data.actions], 'time', round(time.time() - T0, 1))
