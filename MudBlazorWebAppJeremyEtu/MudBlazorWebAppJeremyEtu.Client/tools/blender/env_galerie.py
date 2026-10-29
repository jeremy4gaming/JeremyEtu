"""Journey Next / Echos - ENVIRONMENT KIT for the theme `galerie` (warm dark gallery hall, gold frames, moonlit windows).

    ~/Applications/BlenderLTS/Blender.app/Contents/MacOS/Blender --background --python tools/blender/env_galerie.py
    -> wwwroot/models/journey-next/env_galerie.glb + env_galerie.json   (deterministic)

Design notes (all original):
  * TERRAIN KIT - same node names, sizes, pivots and tiling rules as env_jardins.py (built by the same framework
    imported from it): an ashlar floor mass whose lip is a brass-inlaid cornice (polished wood top, brass roll, cream
    dentils), staggered stone courses with recessed joints and brass medallions, scalloped dark underside with
    hanging crimson-and-gold tassels instead of roots. Courses and joints are canonical at the tile seams.
  * BACKDROP PROPS - carved columns, a stepped archivolt arch, a hanging brass lamp and a velvet drape (skinned, `Sway`),
    a tiered chandelier, a pedestal with an urn, a book-filled bookcase, an arched moonlit window and a potted fern.
    Gold is painted (vertex colours + AO), the flames and window panes use emissive materials for bloom.
"""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from env_jardins import *   # noqa: F401,F403  shared framework (the `__main__` guard there keeps the import quiet)
import env_jardins as E
import kit

GOLD = ('#f2cd6a', '#c9962f', '#8a5d1c')      # light, mid, dark


def gmat():
    return mat('Env_Galerie', '#ffffff', rough=0.6, vc=True, double=True)


def gold_color(t):
    """t 0..1 dark -> bright polished gold."""
    return ramp([(0, '#5a3a12'), (0.35, '#a87522'), (0.7, '#e2b94c'), (1.0, '#fff0a8')], clamp01(t))


def stone_color(t):
    return ramp([(0, '#2a2018'), (0.35, '#5c4531'), (0.65, '#9a7a52'), (1.0, '#e0c694')], clamp01(t))


# ----------------------------------------------------------------------------- terrain theme
class GalerieTheme(TerrainTheme):
    name = 'galerie'
    ao_rays, ao_dist, ao_strength = 22, 0.5, 0.78
    ROLL = dict(yc=-1.72, zc=-0.2, ry=0.27, rz=0.2)
    LROLL = dict(yc=-1.76, zc=-0.14, ry=0.24, rz=0.14)
    JOINTS = [-0.95 - 0.7 * k for k in range(7)]

    def columns(self, kind):
        return [-0.5, -0.465, -0.3, -0.15, -0.035, 0.0, 0.035, 0.15, 0.3, 0.465, 0.5]

    def rows(self, kind):
        fam = kind.split('_')[0]
        rows = []
        add = lambda y, z, tag, **kw: rows.append(dict(y=y, z=z, tag=tag, **kw))
        add(0.0, 0.0, 'top'); add(-0.9, 0.0, 'top'); add(-1.45, 0.0, 'top')
        if fam == 'ground':
            roll_rows(rows, phis=[0, 28, 56, 84, 112, 140, 168], **self.ROLL)
            add(-1.58, -0.52, 'under')
            add(-1.70, -0.62, 'dent'); add(-1.70, -0.84, 'dent')
            for c, zj in enumerate(self.JOINTS):
                add(-1.84, zj + 0.03, 'face', joint=0, course=c - 1 if c else 0, mid=0)
                add(-1.84, zj, 'face', joint=1, course=c, mid=0)
                add(-1.84, zj - 0.03, 'face', joint=0, course=c, mid=0)
                nxt = self.JOINTS[c + 1] if c + 1 < len(self.JOINTS) else -5.85
                add(-1.84, (zj + nxt) / 2, 'face', joint=0, course=c, mid=1)
            add(-1.80, -5.9, 'bottom', bf=0.1)
            add(-1.66, -6.2, 'bottom', bf=0.45)
            add(-1.35, -6.42, 'bottom', bf=0.85)
            add(-0.8, -6.5, 'bottom', bf=1.0)
            add(0.0, -6.5, 'bottom', bf=1.0)
        else:
            roll_rows(rows, phis=[0, 30, 60, 90, 120, 150, 172], **self.LROLL)
            add(-1.64, -0.36, 'under')
            add(-1.78, -0.48, 'lface')
            add(-1.80, -0.64, 'belly', bf=0.25)
            add(-1.68, -0.80, 'belly', bf=0.6)
            add(-1.45, -0.92, 'belly', bf=0.9)
            add(-1.05, -0.99, 'belly', bf=1.0)
            add(-0.55, -0.9, 'belly', bf=0.9)
            add(0.0, -0.6, 'belly', bf=0.5)
        return rows

    def vgroove(self, kind, x, course):
        if kind.endswith('_end'):
            return 0.0
        joints = (-0.5, 0.5) if course % 2 == 0 else (0.0,)
        return max(clamp01(1 - abs(x - xj) / 0.04) for xj in joints)

    def offset(self, kind, variant, x, r, i):
        w = self.window(kind, x)
        s = variant * 13 + 5
        tag = r['tag']
        ny, nz = r['ny'], r['nz']
        dy = dz = 0.0
        if tag == 'roll':
            amt = 0.025 * (tn(x, r['phi'] * 0.01, s, 2) - 0.5) * 2 * w * math.sin(math.radians(r['phi']))
            dy, dz = ny * amt, nz * amt
        elif tag == 'face':
            c = r.get('course', 0)
            if r['joint'] == 1:
                dy = 0.05
            else:
                gv = self.vgroove(kind, x, c)
                if r['mid']:
                    u = (x + 0.5) % 1.0
                    if c % 2 == 1:
                        u = x % 1.0
                    pillow = math.sin(math.pi * u) ** 0.6
                    dy = 0.05 * gv - 0.035 * pillow * (1 - gv) + 0.012 * (tn(x, c + 0.3, s, 4) - 0.5) * w
                else:
                    dy = 0.05 * gv * 0.9
        elif tag == 'bottom':
            scallop = (0.5 * tn(x, 3.1, s + 21, 3) + 0.2 * tn(x, 7.2, s + 5, 5)) * w
            dz = -scallop * r['bf']
        elif tag == 'belly':
            bump = (0.35 + 0.65 * tn(x, 5.0, s + 41, 2)) * w
            dz = r['z'] * 0.5 * bump * r['bf']
        return dy, dz

    def color(self, kind, variant, x, r, p, n):
        tag = r['tag']
        fam = kind.split('_')[0]
        s = variant * 13 + 5
        if tag == 'top':
            u = tn(x, p.y * 1.0, s + 1, 8)
            return ramp([(0, '#8a5e34'), (1, '#c08c4e')], 0.3 + 0.5 * u)                  # polished parquet, seen edge-on
        if tag == 'roll':
            phi = r['phi']
            if phi < 30:
                return ramp([(0, '#d6a45e'), (30, '#b8832f')], phi)                       # parquet edge
            if phi < 135:
                return ramp([(30, '#c9962f'), (60, '#f2cd6a'), (90, '#fff0a8'), (115, '#e2b94c'), (135, '#9a6a20')], phi)   # brass inlay
            return ramp([(135, '#7a5420'), (172, '#2c1f14')], phi)
        if tag == 'under':
            return hx('#150e0a')
        if tag == 'dent':
            return ramp([(-0.62, '#e4cf9f'), (-0.84, '#a88f62')], p.z)
        if fam == 'ledge':
            if tag == 'lface':
                return mixc(hx('#d4bd8e'), hx('#f0dfae'), 0.4 * tn(x, 1.1, s, 4))
            d = clamp01((-p.z - 0.5) / 0.55)
            c = mixc(hx('#7a5a3a'), hx('#2a2018'), d)
            stripe = 0.5 + 0.5 * math.sin(2 * math.pi * 8 * x)
            return mixc(c, hx('#e2b94c'), 0.55 * stripe ** 6 * (1 - d * 0.5))
        d = -p.z
        if tag == 'bottom':
            return ramp([(5.8, '#2a2018'), (6.5, '#17110e')], d)
        c = r.get('course', 0)
        side = 0 if (c % 2 == 0 or x < 0) else 1
        tone = 0.86 + 0.28 * E._h(c * 7 + side, variant, 3)
        base = ramp([(0.9, '#8a6a46'), (2.0, '#71563a'), (3.5, '#563f2d'), (5.0, '#3a2c22'), (6.4, '#241a17')], d)
        base = mulc(base, tone)
        base = mixc(base, hx('#4a5a52'), 0.14 * E._h(c, side + 11, 4) * sstep(1.5, 5, d))            # cool marble blocks here and there
        vein = clamp01(1 - 7.0 * abs(fbm(x * 2.2 + c, p.z * 1.3, s + 2, 3) - 0.5))
        base = mixc(base, hx('#d8b878'), 0.22 * vein)
        if r['joint'] == 1:
            return mixc(base, hx('#120b08'), 0.88)
        if r.get('mid', 0) == 0:
            base = mulc(base, 0.82)                                                                     # block edges (chamfer shade)
            gv = self.vgroove(kind, x, c)
            return mixc(base, hx('#120b08'), 0.88 * gv)
        gv = self.vgroove(kind, x, c)
        base = mixc(base, hx('#120b08'), 0.88 * gv)
        return mulc(base, 0.9 + 0.15 * lit(n))

    # --- decor: dentils, gold fillet, medallions, studs, tassels
    def decor(self, kind, variant, x_lo, x_hi):
        rng = Rng(variant * 101 + 5 + (50 if kind.startswith('ledge') else 0))
        fam = kind.split('_')[0]
        end = kind.endswith('_end')
        g = Geo()
        R = self.ROLL if fam == 'ground' else self.LROLL
        lo, hi = x_lo + 0.05, x_hi - 0.05
        # cream dentils under the cornice
        zc = -0.72 if fam == 'ground' else -0.42
        yc = -1.77 if fam == 'ground' else -1.8
        n_d = int((hi - lo) / 0.14) + 1
        for k in range(n_d):
            x = lo + 0.035 + k * 0.14 if end else -0.43 + k * 0.143
            if x > hi or x < lo - 0.02:
                continue
            g.add(box_geo((x, yc, zc), (0.07, 0.1, 0.11 if fam == 'ground' else 0.08), color=(0.85, 0.74, 0.55)))
        # gold fillet along the front of the roll (continuous, open ends: identical on every tile)
        xs0, xs1 = (x_lo, x_hi) if not end else (0.0, x_hi)
        y1, z1 = roll_point(R['yc'], R['zc'], R['ry'], R['rz'], 92)
        tube(g, [(xs0, y1 - 0.012, z1), ((xs0 + xs1) / 2, y1 - 0.012, z1), (xs1, y1 - 0.012, z1)], 0.03, 0.03, sides=6, c0=gold_color(0.9), c1=gold_color(0.9), cap=False)
        # brass medallions on the stone face
        if fam == 'ground':
            n_m = [1, 2, 1][variant % 3] if not end else 1
            for k in range(n_m):
                mx = rng.r(lo + 0.2, hi - 0.2) if n_m == 1 else (-0.22 if k == 0 else 0.24)
                mz = -(1.3 + 0.7 * rng.pick([0, 1, 2, 3, 4]) + 0.35)
                self.medallion(g, (mx, -1.93, mz), rng.r(0.16, 0.22))
            # row of gold studs on a frieze course
            for k in range(5 if not end else 2):
                sx = -0.4 + k * 0.2 if not end else lo + 0.1 + k * 0.2
                if sx < lo or sx > hi:
                    continue
                self.stud(g, (sx, -1.9, -2.0), 0.04)
        # hanging crimson tassels
        n_t = 3 if fam == 'ground' else 2
        for k in range(n_t):
            tx = lo + (hi - lo) * ((k + rng.r(0.25, 0.75)) / n_t)
            z0, ln = (-6.2, rng.r(0.55, 1.2)) if fam == 'ground' else (-0.92, rng.r(0.35, 0.7))
            self.tassel(g, (tx, -1.5, z0), ln)
        g.v = [(min(x_hi, max(x_lo, p[0])), p[1], p[2]) for p in g.v]
        return g

    def medallion(self, g, c, r):
        cx, cy, cz = c
        outer, inner, boss = [], [], []
        n = 10
        for q in range(n):
            a = 2 * math.pi * q / n
            outer.append(g.vert((cx + math.cos(a) * r, cy - 0.035, cz + math.sin(a) * r), gold_color(0.55 + 0.4 * math.sin(a + 0.7)), (math.cos(a) * 0.4, -0.8, math.sin(a) * 0.4)))
            inner.append(g.vert((cx + math.cos(a) * r * 0.78, cy + 0.0, cz + math.sin(a) * r * 0.78), hx('#2a1c14'), (0, -1, 0)))
        rim = [g.vert((cx + math.cos(2 * math.pi * q / n) * r * 1.12, cy + 0.015, cz + math.sin(2 * math.pi * q / n) * r * 1.12), hx('#3a2a1c'), (0, -1, 0)) for q in range(n)]
        ctr = g.vert((cx, cy - 0.05, cz), gold_color(0.85), (0, -1, 0))
        for q in range(n):
            q2 = (q + 1) % n
            g.face(rim[q], rim[q2], outer[q2], outer[q])
            g.face(outer[q], outer[q2], inner[q2], inner[q])
            g.face(inner[q], inner[q2], ctr)

    def stud(self, g, c, r):
        cx, cy, cz = c
        n = 8
        ring = [g.vert((cx + math.cos(2 * math.pi * q / n) * r, cy, cz + math.sin(2 * math.pi * q / n) * r), gold_color(0.5), (0, -1, 0)) for q in range(n)]
        ctr = g.vert((cx, cy - r * 0.8, cz), gold_color(0.95), (0, -1, 0))
        for q in range(n):
            g.face(ring[q], ring[(q + 1) % n], ctr)

    def tassel(self, g, top, ln):
        x, y, z = top
        tube(g, [(x, y, z), (x + 0.012, y - 0.01, z - ln * 0.35), (x - 0.01, y - 0.015, z - ln * 0.6)], 0.016, 0.014, sides=4, c0=hx('#b8862a'), c1=hx('#e2b94c'), cap=False)
        zt = z - ln * 0.6
        L = ln * 0.4
        prof = [(0.0, -L), (0.03, -L * 0.85), (0.07, -0.34), (0.075, -0.2), (0.05, -0.07), (0.035, -0.02), (0.0, 0.0)]
        t = lathe(prof, 8, close_top=True, close_bottom=False,
                  colorfn=lambda p, nn, i: ramp([(0, '#7a1626'), (0.55, '#c42f45'), (0.62, '#e2b94c'), (1.0, '#b8862a')], 1 - (-p.z) / (L + 0.001)))
        t.translate((x - 0.01, y - 0.015, zt))
        g.add(t)


# ============================================================================= prop helpers
def gold_lathe(profile, segments, base=0.5, lift=0.5, close_top=True, close_bottom=False, radial=None, spec=0.0):
    """Lathe painted as polished gold (light from the key direction + a little height gradient)."""
    zs = [z for _, z in profile]
    z0, z1 = min(zs), max(zs)
    def col(p, n, i):
        return gold_color(base + lift * lit(n) + 0.12 * (n.z) + spec * (1 - abs(n.y)) * 0.0)
    return lathe(profile, segments, colorfn=col, close_top=close_top, close_bottom=close_bottom, radial=radial)


def stone_lathe(profile, segments, radial=None, tone=0.0, close_top=True, close_bottom=False, hmax=12.0):
    def col(p, n, i):
        t = 0.18 + 0.5 * lit(n) + 0.18 * clamp01(p.z / hmax) + tone
        return stone_color(t)
    return lathe(profile, segments, colorfn=col, close_top=close_top, close_bottom=close_bottom, radial=radial)


def paint_box(g, c0, c1, light=True):
    """Re-colour a box Geo with a vertical gradient + simple directional light."""
    lo, hi = g.bounds()
    span = max(1e-6, hi[2] - lo[2])
    for i, (p, n) in enumerate(zip(g.v, g.n)):
        k = (p[2] - lo[2]) / span
        base = mixc(c0, c1, k)
        g.c[i] = mulc(base, 0.7 + 0.5 * lit(Vector(n))) if light else base
    return g


def stone_box(center, size, tone=0.0, gold=False):
    b = box_geo(center, size)
    lo, hi = b.bounds()
    span = max(1e-6, hi[2] - lo[2])
    for i, (p, n) in enumerate(zip(b.v, b.n)):
        k = (p[2] - lo[2]) / span
        t = 0.14 + 0.4 * lit(Vector(n)) + 0.22 * k + tone
        b.c[i] = gold_color(t + 0.2) if gold else stone_color(t)
    return b


def torus(center, R, r, segs=24, sides=6, color=None, axis='Z'):
    g = Geo()
    rings = []
    for k in range(segs):
        a = 2 * math.pi * k / segs
        ring = []
        for q in range(sides):
            b = 2 * math.pi * q / sides
            rad = R + r * math.cos(b)
            if axis == 'Z':
                p = (center[0] + rad * math.cos(a), center[1] + rad * math.sin(a), center[2] + r * math.sin(b))
            ring.append(g.vert(p, (1, 1, 1), None))
        rings.append(ring)
    rings.append(rings[0])
    loft(g, rings, closed=True, flip=True)
    g.fill_normals()
    for i in range(len(g.v)):
        g.c[i] = color(Vector(g.v[i]), Vector(g.n[i])) if color else (1, 1, 1)
    return g


def sweep(g, samples, profile, joint_dark=None):
    """Sweep a closed polygon profile [(a, b, colour)] along samples [(origin, axisA, axisB)]. Faces are oriented away
    from the section centre. Returns the vertex rings."""
    rings = []
    for org, ax, bx in samples:
        ring = [g.vert(Vector(org) + Vector(ax) * a + Vector(bx) * b, c) for a, b, c in profile]
        rings.append(ring)
    n = len(profile)
    for i in range(len(rings) - 1):
        ca = sum((Vector(g.v[v]) for v in rings[i]), Vector()) / n
        cb = sum((Vector(g.v[v]) for v in rings[i + 1]), Vector()) / n
        for j in range(n):
            j2 = (j + 1) % n
            quad = [rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j]]
            pts = [Vector(g.v[v]) for v in quad]
            nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
            ref = sum(pts, Vector()) / 4 - (ca + cb) / 2
            if nrm.dot(ref) < 0:
                quad.reverse()
            g.face(*quad)
    return rings


def cap_section(g, ring, normal):
    """Close a swept section with a triangle fan (end of a pier etc.)."""
    c = sum((Vector(g.v[v]) for v in ring), Vector()) / len(ring)
    ci = g.vert(c, g.c[ring[0]], normal)
    for j in range(len(ring)):
        g.face(ring[j], ring[(j + 1) % len(ring)], ci)


def volute(g, center, r0, turns=1.6, tube_r=0.07, side=1, n=14):
    """Ionic scroll: a tube spiralling inwards in the picture plane."""
    pts = []
    for i in range(n):
        t = i / (n - 1)
        a = side * (math.pi * 0.2 + turns * 2 * math.pi * t)
        r = r0 * (1 - 0.82 * t)
        pts.append((center[0] + math.cos(a) * r, center[1], center[2] + math.sin(a) * r))
    tube(g, pts, tube_r, tube_r * 0.6, sides=6, c0=gold_color(0.85), c1=gold_color(0.6), cap=True)


# ----------------------------------------------------------------------------- columns
def build_column(variant):
    g = Geo()
    H = 12.0
    g.add(stone_box((0, 0, 0.25), (2.1, 2.1, 0.5), tone=0.0))
    g.add(stone_box((0, 0, 0.64), (1.8, 1.8, 0.28), tone=0.02))
    g.add(gold_lathe([(1.0, 0.78), (1.05, 0.84), (1.0, 0.9), (0.9, 0.95), (0.96, 1.0), (1.0, 1.06), (0.94, 1.12), (0.9, 1.2)], 28, base=0.45, lift=0.5, close_top=False, close_bottom=True)) if variant == 0 else \
        g.add(stone_lathe([(1.0, 0.78), (1.06, 0.86), (0.98, 0.93), (0.92, 1.0), (1.0, 1.06), (0.94, 1.15)], 28, tone=0.05, close_top=False, close_bottom=True))
    top = 10.35
    nfl = 16
    def flute(a, z, r):
        s = abs(math.sin(nfl / 2 * a + (0.5 * math.sin(z * 0.9) * 0.0 if variant == 0 else 0.5 * (z - 1.2) * 0.5)))
        return r * (1.0 - 0.07 * s ** 1.4)
    shaft = [(0.86 - 0.12 * ((z - 1.2) / (top - 1.2)) + 0.03 * math.sin(math.pi * (z - 1.2) / (top - 1.2)), z) for z in [1.2 + (top - 1.2) * k / 9 for k in range(10)]]
    g.add(stone_lathe(shaft, 48, radial=flute, tone=0.06, close_top=False, close_bottom=False))
    # gold collar rings on the shaft
    for zc in ((1.55, top - 0.25) if variant == 0 else (1.55, 5.7, top - 0.25)):
        r = 0.86 - 0.12 * ((zc - 1.2) / (top - 1.2)) + 0.05
        g.add(gold_lathe([(r, zc - 0.07), (r + 0.06, zc - 0.03), (r + 0.07, zc), (r + 0.06, zc + 0.03), (r, zc + 0.07)], 28, base=0.45, lift=0.5, close_top=False))
    if variant == 0:
        # Ionic capital: echinus + abacus + two front volutes
        g.add(gold_lathe([(0.74, top), (0.9, top + 0.05), (1.0, top + 0.16), (0.96, top + 0.26), (0.86, top + 0.3)], 28, base=0.45, lift=0.5, close_top=False))
        g.add(stone_box((0, -0.1, top + 0.46), (2.0, 1.2, 0.22), gold=True))
        for sd in (-1, 1):
            volute(g, (sd * 0.95, -0.72, top + 0.42), 0.4, side=-sd)
        g.add(stone_box((0, -0.62, top + 0.38), (1.5, 0.14, 0.18), gold=True))
        g.add(stone_box((0, 0, top + 0.78), (2.2, 1.6, 0.2), tone=0.04))
        g.add(stone_box((0, 0, top + 1.25), (1.9, 1.4, 0.8), tone=0.02))
    else:
        # Corinthian-style capital: two tiers of acanthus leaves
        g.add(gold_lathe([(0.74, top), (0.86, top + 0.1), (0.92, top + 0.25), (0.8, top + 0.5), (0.9, top + 0.9), (1.05, top + 1.05)], 24, base=0.4, lift=0.5, close_top=False))
        for tier, (n, r, zz, ln) in enumerate(((10, 0.85, top + 0.12, 0.85), (8, 0.95, top + 0.55, 0.8))):
            for k in range(n):
                a = 2 * math.pi * (k + 0.5 * tier) / n
                base_p = Vector((math.cos(a) * r * 0.9, math.sin(a) * r * 0.9, zz))
                d = Vector((math.cos(a) * 0.55, math.sin(a) * 0.55, 1.0)).normalized()
                leaf_card(g, base_p, d, Vector((math.cos(a), math.sin(a), 0.2)), ln, ln * 0.55, gold_color(0.35), gold_color(0.95), gold_color(0.65),
                          lift=0.2, fold=0.14, normal=(math.cos(a) * 0.5, math.sin(a) * 0.5, 0.7), curl=0.1)
        g.add(stone_box((0, 0, top + 1.15), (2.2, 1.7, 0.2), gold=True))
        g.add(stone_box((0, 0, top + 1.55), (1.9, 1.4, 0.6), tone=0.02))
    return g


# ----------------------------------------------------------------------------- arch (stepped archivolt on two piers)
def build_arch():
    g = Geo()
    r_in, spring = 2.7, 4.3
    band = 0.6
    st = lambda t: stone_color(t)
    def prof(t0):
        return [(0.0, 0.7, st(t0)), (0.0, -0.9, st(t0 + 0.12)), (band, -0.9, st(t0 + 0.08)), (band, -0.66, st(t0 + 0.1)), (2 * band, -0.66, st(t0 + 0.06)),
                (2 * band, -0.42, st(t0 + 0.08)), (3 * band, -0.42, st(t0 + 0.03)), (3 * band, 0.7, st(t0))]
    n_v = 13
    samples = []
    step = math.pi / n_v
    for k in range(n_v + 1):
        for off in ((0.0,) if k in (0, n_v) else (-0.012, 0.012)):
            a = step * k + off
            rv = Vector((math.cos(a), 0, math.sin(a)))
            samples.append((Vector((0, 0, spring)) + rv * r_in, rv, Vector((0, 1, 0))))
        if k < n_v:
            for fr in (0.16, 0.5, 0.84):                       # lit block face samples (keeps the joints crisp)
                a = step * (k + fr)
                rv = Vector((math.cos(a), 0, math.sin(a)))
                samples.append((Vector((0, 0, spring)) + rv * r_in, rv, Vector((0, 1, 0))))
    sweep(g, samples, prof(0.46))
    # piers: three stepped bands, courses of 0.7 m with joints
    for sd in (-1, 1):
        smp = []
        zs = [0.0]
        z = 0.0
        while z < spring - 0.01:
            z1 = min(spring, z + 0.7)
            zs += [z + (z1 - z) * f for f in (0.16, 0.5, 0.84)]
            zs += [z1 - 0.012, z1 + 0.012] if z1 < spring - 0.01 else [z1]
            z = z1
        for z in zs:
            smp.append((Vector((sd * r_in, 0, z)), Vector((sd, 0, 0)), Vector((0, 1, 0))))
        rings = sweep(g, smp, prof(0.46))
    for i, (p, c) in enumerate(zip(g.v, g.c)):
        x, y, z = p
        if z >= spring - 0.02 and (abs(x) > 0.001 or z > spring):
            rr = math.hypot(x, z - spring)
            a = math.atan2(z - spring, x)
            if r_in - 0.02 <= rr <= r_in + 3 * band + 0.02 and a >= -0.001:
                u = a / (math.pi / n_v)
                if abs(u - round(u)) * (math.pi / n_v) < 0.02:
                    g.c[i] = mulc(c, 0.28)
        elif z < spring - 0.02:
            m = z / 0.7
            if abs(m - round(m)) * 0.7 < 0.02:
                g.c[i] = mulc(c, 0.28)
    # plinth blocks + gold impost mouldings
    for sd in (-1, 1):
        cx = sd * (r_in + 1.5 * band)
        g.add(stone_box((cx, -0.1, 0.35), (3 * band + 0.5, 2.0, 0.7), tone=0.0))
        g.add(stone_box((cx, -0.1, spring - 0.1), (3 * band + 0.3, 1.9, 0.22), gold=True))
    # gold bead on the inner front edge + keystone with a rosette
    pts = []
    for k in range(25):
        a = math.pi * k / 24
        pts.append((math.cos(a) * (r_in + 0.02), -0.93, spring + math.sin(a) * (r_in + 0.02)))
    tube(g, pts, 0.07, 0.07, sides=6, c0=gold_color(0.85), c1=gold_color(0.85), cap=False)
    ks_z = spring + r_in + 1.5 * band
    g.add(stone_box((0, -0.55, ks_z - 0.1), (1.0, 0.5, 1.9), tone=0.1))
    rose = gold_lathe([(0.0, -0.05), (0.38, -0.05), (0.42, 0.0), (0.34, 0.1), (0.2, 0.2), (0.0, 0.26)], 14, base=0.5, lift=0.5, close_top=True)
    rose.xf(Matrix.Rotation(math.pi / 2, 4, 'X'))
    rose.translate((0, -0.86, ks_z - 0.2))
    g.add(rose)
    # gold studs along the outer band
    for k in range(1, n_v):
        a = math.pi * k / n_v
        c = Vector((math.cos(a) * (r_in + 2.5 * band), -0.46, spring + math.sin(a) * (r_in + 2.5 * band)))
        s = Geo()
        ring = [s.vert(c + Vector((math.cos(2 * math.pi * q / 8) * 0.07, -0.0, math.sin(2 * math.pi * q / 8) * 0.07)), gold_color(0.5), (0, -1, 0)) for q in range(8)]
        ctr = s.vert(c + Vector((0, -0.06, 0)), gold_color(0.95), (0, -1, 0))
        for q in range(8):
            s.face(ring[q], ring[(q + 1) % 8], ctr)
        g.add(s)
    # colour pass: darken the joints (narrow strips), vary block tones by index
    return g


# ----------------------------------------------------------------------------- lamp (skinned, Sway)
def chain_links(g, z0, z1, n, r=0.04, ln=0.2):
    for k in range(n):
        zc = z0 + (z1 - z0) * (k + 0.5) / n
        half = ln / 2
        rot = 0.0 if k % 2 == 0 else math.pi / 2
        top, bot = g.vert((0, 0, zc + half), gold_color(0.8), (0, 0, 1)), g.vert((0, 0, zc - half), gold_color(0.5), (0, 0, -1))
        mids = []
        for q in range(4):
            a = rot + q * math.pi / 2
            mids.append(g.vert((math.cos(a) * r * (2.2 if q % 2 == 0 else 0.7), math.sin(a) * r * (0.7 if q % 2 == 0 else 2.2), zc), gold_color(0.6 + 0.3 * math.cos(a)), (math.cos(a), math.sin(a), 0)))
        for q in range(4):
            g.face(top, mids[q], mids[(q + 1) % 4])
            g.face(bot, mids[(q + 1) % 4], mids[q])


def build_lamp():
    solid, glass, flame = Geo(), Geo(), Geo()
    solid.add(gold_lathe([(0.0, 0.0), (0.22, 0.0), (0.26, -0.05), (0.18, -0.12), (0.06, -0.2)], 14, base=0.4, lift=0.5, close_top=False))
    chain_links(solid, -0.15, -3.0, 14)
    solid.add(gold_lathe([(0.04, -3.0), (0.12, -3.06), (0.2, -3.2), (0.36, -3.38), (0.4, -3.46), (0.3, -3.5)], 16, base=0.4, lift=0.5, close_top=False))
    for q in range(6):
        a = 2 * math.pi * q / 6
        tube(solid, [(math.cos(a) * 0.32, math.sin(a) * 0.32, -3.5), (math.cos(a) * 0.36, math.sin(a) * 0.36, -3.9), (math.cos(a) * 0.3, math.sin(a) * 0.3, -4.2)],
             0.028, 0.02, sides=4, c0=gold_color(0.8), c1=gold_color(0.55), cap=False)
    solid.add(gold_lathe([(0.3, -4.2), (0.24, -4.3), (0.14, -4.38), (0.1, -4.5), (0.05, -4.6), (0.0, -4.78)], 14, base=0.4, lift=0.5, close_top=True))
    gl = lathe([(0.3, -3.52), (0.37, -3.75), (0.37, -4.0), (0.3, -4.2)], 6, close_top=False, close_bottom=False, colorfn=lambda p, n, i: (1, 1, 1))
    glass.add(gl)
    fl = lathe([(0.0, -3.98), (0.07, -3.92), (0.09, -3.82), (0.06, -3.7), (0.025, -3.6), (0.0, -3.52)], 8, close_top=True, close_bottom=True, colorfn=lambda p, n, i: (1, 1, 1))
    flame.add(fl)
    return solid, glass, flame


# ----------------------------------------------------------------------------- drape (skinned, Sway)
def build_drape(W=3.4, L=9.0, folds=5, seed=2):
    g = Geo()
    cols, rows = 26, 28
    grid = []
    def pt(u, v):
        z = -L * v
        wf = 0.58 + 0.42 * sstep(0.0, 0.22, v)
        x = (u - 0.5) * W * wf
        amp = 0.05 + 0.34 * sstep(0.0, 0.45, v)
        ph = 0.5 * math.sin(v * 5 + seed)
        y = amp * math.sin(2 * math.pi * folds * u + ph) + 0.02 * math.sin(2 * math.pi * 11 * u + v * 9)
        hem = 0.2 * math.sin(2 * math.pi * folds * u + ph) ** 2 * sstep(0.9, 1.0, v)
        return (x, y, z + hem * 0)
    for j in range(cols):
        u = j / (cols - 1)
        col = []
        for i in range(rows):
            v = i / (rows - 1)
            col.append(g.vert(pt(u, v), (1, 1, 1)))
        grid.append(col)
    for j in range(cols - 1):
        for i in range(rows - 1):
            g.face(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])
    g.fill_normals()
    n_i = len(g.v)
    for j in range(cols):
        for i in range(rows):
            idx = grid[j][i]
            nrm = Vector(g.n[idx])
            if nrm.y > 0:
                g.n[idx] = tuple(-nrm)
                nrm = -nrm
            v = i / (rows - 1)
            u = j / (cols - 1)
            fold = 0.5 + 0.5 * math.sin(2 * math.pi * folds * u + 0.5 * math.sin(v * 5 + seed))
            L_ = lit(nrm)
            t = 0.12 + 0.46 * L_ + 0.3 * fold * sstep(0.05, 0.4, v) + 0.2 * (1 - abs(nrm.y)) ** 2
            c = ramp([(0, '#2e0a14'), (0.35, '#6e1a2c'), (0.65, '#a22a40'), (1.0, '#e0586c')], t)
            if v > 0.955:
                c = mixc(c, gold_color(0.35 + 0.5 * fold), 0.9)               # gold hem band
            elif v > 0.935:
                c = mulc(c, 0.55)
            g.c[idx] = c
    # gold fringe along the hem
    for j in range(0, cols, 1):
        u = j / (cols - 1)
        x, y, z = pt(u, 1.0)
        blade(g, (x, y - 0.02, z), (0, -0.05, -1), 0.28, 0.07, droop=0.0, side=(1, 0, 0), c0=gold_color(0.55), c1=gold_color(0.9), segs=1, normal=(0, -0.9, 0.2))
    # rod, finials and rings
    rod = Geo()
    tube(rod, [(-W / 2 * 0.95, -0.02, 0.45), (0, -0.02, 0.45), (W / 2 * 0.95, -0.02, 0.45)], 0.06, 0.06, sides=8, c0=gold_color(0.75), c1=gold_color(0.75), cap=False)
    for sd in (-1, 1):
        rod.add(icosphere((sd * (W / 2 * 0.95 + 0.1), -0.02, 0.45), (0.14, 0.14, 0.14), seed=1, rough=0.0, subdiv=2, colorfn=lambda p, n, c: gold_color(0.45 + 0.5 * lit(n))))
    for k in range(7):
        x = (-0.46 + 0.92 * k / 6) * W * 0.58 * 1.1
        rod.add(torus((x, -0.02, 0.45), 0.0, 0.0, 2, 3)) if False else None
        tube(rod, [(x, -0.07, 0.45), (x, -0.1, 0.3), (x, -0.06, 0.1)], 0.02, 0.02, sides=4, c0=gold_color(0.6), c1=gold_color(0.6), cap=False)
    g.add(rod)
    return g


# ----------------------------------------------------------------------------- chandelier
def build_chandelier():
    solid, glass, flame = Geo(), Geo(), Geo()
    solid.add(gold_lathe([(0.0, 0.0), (0.3, 0.0), (0.34, -0.08), (0.2, -0.18)], 16, base=0.4, lift=0.5, close_top=False))
    chain_links(solid, -0.15, -1.9, 9, r=0.05, ln=0.26)
    stem = [(0.05, -1.9), (0.22, -2.0), (0.3, -2.2), (0.18, -2.4), (0.24, -2.65), (0.42, -2.95), (0.36, -3.25), (0.2, -3.5), (0.28, -3.8), (0.46, -4.1), (0.3, -4.4), (0.12, -4.7), (0.0, -5.0)]
    solid.add(gold_lathe(stem, 16, base=0.4, lift=0.5, close_top=True))
    tiers = [(0.95, -3.1, 8, -2.7), (1.8, -4.05, 12, -3.5)]
    for R, zr, n, zs in tiers:
        solid.add(torus((0, 0, zr), R, 0.07, 28, 5, color=lambda p, nn: gold_color(0.35 + 0.55 * lit(nn))))
        for k in range(n):
            a = 2 * math.pi * (k + 0.5) / n
            ca, sa = math.cos(a), math.sin(a)
            tube(solid, [(ca * 0.3, sa * 0.3, zs), (ca * R * 0.55, sa * R * 0.55, zs - 0.35), (ca * R * 0.95, sa * R * 0.95, zr + 0.02)], 0.035, 0.028, sides=4, c0=gold_color(0.7), c1=gold_color(0.55), cap=False)
            cup = gold_lathe([(0.0, 0.0), (0.07, 0.0), (0.1, 0.07), (0.06, 0.12)], 6, base=0.4, lift=0.5, close_top=False)
            cup.translate((ca * R, sa * R, zr + 0.05))
            solid.add(cup)
            cand = lathe([(0.045, 0.0), (0.045, 0.32)], 6, close_top=True, close_bottom=False, colorfn=lambda p, nn, i: ramp([(0, '#d8c8a0'), (1, '#fff1d0')], 0.3 + 0.7 * lit(nn)))
            cand.translate((ca * R, sa * R, zr + 0.17))
            solid.add(cand)
            fl = lathe([(0.0, 0.0), (0.045, 0.06), (0.05, 0.14), (0.025, 0.24), (0.0, 0.3)], 5, close_top=True, close_bottom=True, colorfn=lambda p, nn, i: (1, 1, 1))
            fl.translate((ca * R, sa * R, zr + 0.5))
            flame.add(fl)
            if k % 2 == 0:
                g = Geo()
                c = Vector((ca * R, sa * R, zr - 0.05))
                top_v = g.vert(c, (0.9, 0.95, 1.0), (0, 0, 1))
                mid = [g.vert(c + Vector((math.cos(b) * 0.05, math.sin(b) * 0.05, -0.18)), (0.82, 0.92, 1.0), (math.cos(b), math.sin(b), 0)) for b in (0, math.pi / 2, math.pi, 1.5 * math.pi)]
                bot = g.vert(c + Vector((0, 0, -0.42)), (0.95, 0.98, 1.0), (0, 0, -1))
                for q in range(4):
                    g.face(top_v, mid[q], mid[(q + 1) % 4])
                    g.face(bot, mid[(q + 1) % 4], mid[q])
                solid.add(g)
    return solid, glass, flame


# ----------------------------------------------------------------------------- pedestal with an urn
def build_pedestal():
    g = Geo()
    g.add(stone_box((0, 0, 0.12), (1.6, 1.6, 0.24), tone=0.0))
    prof = [(0.72, 0.24), (0.74, 0.32), (0.64, 0.4), (0.52, 0.52), (0.48, 0.7), (0.46, 1.0), (0.5, 1.15), (0.58, 1.22), (0.68, 1.3), (0.7, 1.38)]
    g.add(stone_lathe(prof, 28, tone=0.06, close_top=True, close_bottom=False, hmax=2.5))
    # carved gold band
    g.add(gold_lathe([(0.5, 0.72), (0.54, 0.76), (0.55, 0.82), (0.54, 0.88), (0.5, 0.92)], 28, base=0.45, lift=0.5, close_top=False))
    g.add(stone_box((0, 0, 1.46), (1.6, 1.6, 0.16), tone=0.04))
    urn = [(0.0, 1.54), (0.26, 1.54), (0.3, 1.62), (0.42, 1.82), (0.45, 2.02), (0.36, 2.2), (0.22, 2.34), (0.16, 2.5), (0.2, 2.58), (0.32, 2.64), (0.28, 2.7), (0.1, 2.74), (0.05, 2.9), (0.0, 2.96)]
    g.add(gold_lathe(urn, 24, base=0.4, lift=0.55, close_top=False, close_bottom=False))
    for sd in (-1, 1):
        tube(g, [(sd * 0.3, 0, 2.5), (sd * 0.56, 0, 2.45), (sd * 0.58, 0, 2.15), (sd * 0.44, 0, 1.95)], 0.045, 0.045, sides=5, c0=gold_color(0.8), c1=gold_color(0.6), cap=True)
    return g


# ----------------------------------------------------------------------------- bookcase
BOOKS = ['#7a1f2e', '#a3342f', '#2f5a52', '#c58a3a', '#3a3f6b', '#5a3a22', '#6d7a3a', '#8a4a2a', '#264a5c', '#b0603a']


def build_bookshelf():
    g = Geo()
    rng = Rng(311)
    W, H, D = 4.2, 5.2, 0.9
    wood = lambda t: ramp([(0, '#1e140e'), (0.4, '#4a3020'), (0.8, '#7a5230'), (1.0, '#a8763e')], t)
    def wbox(c, size, t=0.0, gold=False):
        b = box_geo(c, size)
        lo, hi = b.bounds()
        for i, (p, n) in enumerate(zip(b.v, b.n)):
            k = (p[2] - lo[2]) / max(1e-6, hi[2] - lo[2])
            b.c[i] = gold_color(0.3 + 0.5 * lit(Vector(n)) + 0.2 * k) if gold else wood(0.15 + 0.4 * lit(Vector(n)) + 0.2 * k + t)
        return b
    g.add(wbox((0, 0.4, H / 2), (W, 0.1, H), -0.05))
    for sd in (-1, 1):
        g.add(wbox((sd * (W / 2 - 0.1), 0, H / 2), (0.2, D, H), 0.0))
    g.add(wbox((0, 0, 0.18), (W + 0.2, D + 0.1, 0.36), 0.04))
    n_s = 5
    pitch = 0.88
    z0 = 0.36
    for k in range(n_s + 1):
        g.add(wbox((0, 0, z0 + k * pitch), (W - 0.2, D - 0.1, 0.1), 0.02))
    g.add(wbox((0, -0.05, z0 + n_s * pitch + 0.45), (W + 0.3, D + 0.15, 0.22), 0.05))
    g.add(wbox((0, -0.08, z0 + n_s * pitch + 0.65), (W + 0.5, D + 0.25, 0.14), 0.1, gold=True))
    g.add(wbox((0, -0.05, z0 + n_s * pitch + 0.9), (W - 0.2, D - 0.3, 0.3), 0.0))
    # books
    for k in range(n_s):
        zb = z0 + k * pitch + 0.05
        x = -W / 2 + 0.2 + rng.r(0.0, 0.1)
        while x < W / 2 - 0.45:
            w = rng.r(0.07, 0.2)
            h = rng.r(0.52, 0.76)
            col = hx(rng.pick(BOOKS))
            col = mixc(col, (1, 1, 1), rng.r(-0.05, 0.12))
            b = box_geo((x + w / 2, -0.12, zb + h / 2), (w, 0.5, h), color=col)
            for i, (p, n) in enumerate(zip(b.v, b.n)):
                kk = (p[2] - (zb)) / h
                b.c[i] = mulc(mixc(col, hx('#ffffff'), 0.14 * lit(Vector(n))), 0.75 + 0.3 * kk)
            if rng.f() < 0.06 and x < W / 2 - 1.0:
                ang = rng.r(0.15, 0.3)
                b.translate((-(x + w), 0, -zb)).xf(Matrix.Rotation(-ang, 4, 'Y')).translate((x + w, 0, zb))
                x += 0.12
            g.add(b)
            if rng.f() < 0.7 and w > 0.09:
                for zz in (0.18, 0.82):
                    s = Geo()
                    zc_ = zb + h * zz
                    v0 = s.vert((x + 0.005, -0.371, zc_ - 0.015), gold_color(0.55), (0, -1, 0))
                    v1 = s.vert((x + w - 0.005, -0.371, zc_ - 0.015), gold_color(0.55), (0, -1, 0))
                    v2 = s.vert((x + w - 0.005, -0.371, zc_ + 0.015), gold_color(0.85), (0, -1, 0))
                    v3 = s.vert((x + 0.005, -0.371, zc_ + 0.015), gold_color(0.85), (0, -1, 0))
                    s.face(v0, v1, v2, v3)
                    g.add(s)
            x += w + rng.r(0.0, 0.015)
    return g


# ----------------------------------------------------------------------------- moonlit window
def build_window():
    stone, panes = Geo(), [Geo(), Geo(), Geo()]
    r_in, spring, band = 1.6, 5.4, 0.32
    st = stone_color
    def prof(t0):
        return [(0.0, 0.5, st(t0)), (0.0, -0.4, st(t0 + 0.1)), (band, -0.4, st(t0 + 0.08)), (band, -0.28, st(t0 + 0.1)), (2 * band, -0.28, st(t0 + 0.05)),
                (2 * band, -0.14, st(t0 + 0.07)), (3 * band, -0.14, st(t0 + 0.02)), (3 * band, 0.5, st(t0))]
    smp = []
    for k in range(17):
        a = math.pi * k / 16
        rv = Vector((math.cos(a), 0, math.sin(a)))
        smp.append((Vector((0, 0, spring)) + rv * r_in, rv, Vector((0, 1, 0))))
    sweep(stone, smp, prof(0.44))
    for sd in (-1, 1):
        sweep(stone, [(Vector((sd * r_in, 0, z)), Vector((sd, 0, 0)), Vector((0, 1, 0))) for z in (0.0, spring / 2, spring)], prof(0.44))
    stone.add(stone_box((0, -0.25, 0.1), (2 * r_in + 6 * band + 0.5, 1.2, 0.3), tone=0.04))           # sill
    stone.add(stone_box((0, -0.18, spring + r_in + 3 * band + 0.18), (0.8, 0.5, 0.6), tone=0.08, gold=True))      # gold keystone
    # mullions + transoms (dark stone)
    xs = [-r_in, -r_in / 2, 0.0, r_in / 2, r_in]
    zs = [0.3, 1.3, 2.3, 3.3, 4.3, spring]
    for x in xs[1:-1]:
        stone.add(stone_box((x, 0.02, (0.3 + spring + r_in) / 2), (0.1, 0.18, spring + r_in - 0.3), tone=-0.04))
    for z in zs[1:]:
        stone.add(stone_box((0, 0.02, z), (2 * r_in, 0.18, 0.1), tone=-0.04))
    rng = Rng(8)
    for ci in range(4):
        for ri in range(5):
            m = rng.pick([0, 1, 2])
            g = panes[m]
            x0, x1 = xs[ci] + 0.06, xs[ci + 1] - 0.06
            z0, z1 = zs[ri] + 0.06, zs[ri + 1] - 0.06
            for (a, b_) in ((x0, z0), (x1, z0), (x1, z1), (x0, z1)):
                pass
            v = [g.vert((a, 0.12, b_), (0.2, 0.28, 0.42), (0, -1, 0)) for a, b_ in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]
            g.face(v[0], v[1], v[2], v[3])
        # arched top pane
        m = rng.pick([0, 1, 2])
        g = panes[m]
        x0, x1 = xs[ci] + 0.06, xs[ci + 1] - 0.06
        zt = lambda x: spring + math.sqrt(max(0.0, (r_in - 0.08) ** 2 - x * x)) - 0.04
        v = [g.vert((x0, 0.12, spring + 0.06), (0.2, 0.28, 0.42), (0, -1, 0)), g.vert((x1, 0.12, spring + 0.06), (0.2, 0.28, 0.42), (0, -1, 0)),
             g.vert((x1, 0.12, zt(x1)), (0.2, 0.28, 0.42), (0, -1, 0)), g.vert((x0, 0.12, zt(x0)), (0.2, 0.28, 0.42), (0, -1, 0))]
        g.face(v[0], v[1], v[2], v[3])
    return stone, panes


def build_halo(radius=1.6):
    g = Geo()
    rings = 5
    n = 20
    ctr = g.vert((0, 0, 0), hx('#ffe2a6'), (0, -1, 0), 0.85)
    prev = None
    allr = []
    for r_i in range(1, rings + 1):
        t = r_i / rings
        ring = [g.vert((math.cos(2 * math.pi * q / n) * radius * t, 0, math.sin(2 * math.pi * q / n) * radius * t), mixc(hx('#ffe2a6'), hx('#ffb35a'), t), (0, -1, 0), 0.85 * (1 - t) ** 2.2) for q in range(n)]
        allr.append(ring)
    for q in range(n):
        g.face(ctr, allr[0][q], allr[0][(q + 1) % n])
    for r_i in range(rings - 1):
        for q in range(n):
            q2 = (q + 1) % n
            g.face(allr[r_i][q], allr[r_i + 1][q], allr[r_i + 1][q2], allr[r_i][q2])
    return g


def build_plant():
    g = Geo()
    prof = [(0.0, 0.0), (0.34, 0.0), (0.46, 0.2), (0.52, 0.42), (0.5, 0.62), (0.56, 0.7), (0.58, 0.78), (0.5, 0.82), (0.0, 0.8)]
    def col(p, n, i):
        t = 0.2 + 0.55 * lit(n)
        c = ramp([(0, '#17403d'), (0.5, '#2f7a73'), (1, '#78c4b0')], t)
        return mixc(c, gold_color(0.4 + 0.5 * lit(n)), 0.9 if (0.56 < p.z < 0.84 or 0.24 < p.z < 0.3) else 0.0)
    g.add(lathe(prof, 20, colorfn=col, close_top=True, close_bottom=False))
    f = E.build_fern(9, 12, 1.5, 1.0)
    f.translate((0, 0, 0.78))
    g.add(f)
    return g


# ============================================================================= GALERIE BUILD
def skinned_prop(name, prefix, geos, mats, z_top, z_bottom, n_bones, pivot, note, ao):
    g = Geo()
    for x in geos:
        g.add(x)
    bake_ao([g], rays=ao[0], dist=ao[1], strength=ao[2])
    obj = to_object(name + '_Mesh', g, mats)
    arm, names = make_chain(name, prefix, z_top, z_bottom, n_bones)
    skin_by_height(obj, arm, names, z_top, z_bottom)
    describe(name, obj, pivot, note + '; skinned bone chain, clip "Sway" (90 f loop); bones ' + ','.join(names), {'clip': 'Sway', 'bones': names})
    return arm, obj, names


def build_gal_props():
    G = gmat()
    glow = mat('Env_GlowWarm', '#ffffff', rough=0.5, emissive='#ffcf8a', strength=2.6, vc=True)
    glass = mat('Env_GlassWarm', '#ffffff', rough=0.4, emissive='#ffb860', strength=1.0, vc=True)
    moons = [mat('Env_Moon_A', '#ffffff', rough=0.4, emissive='#9cc0ff', strength=0.75, vc=True),
             mat('Env_Moon_B', '#ffffff', rough=0.4, emissive='#7fa6e0', strength=0.55, vc=True),
             mat('Env_Moon_C', '#ffffff', rough=0.4, emissive='#b8d4ff', strength=1.0, vc=True)]
    ray = mat('Env_Ray', '#ffffff', rough=1.0, vc=True, blend=True)
    objs = []
    BASE = 'base centre (z=0 floor contact, x/y centred)'
    for i, nm in enumerate(('Column_A', 'Column_B')):
        objs.append(prop(nm, [build_column(i)], [G], BASE, '12 m carved column with a gold capital (%s); fluted shaft, gold collars' % ('Ionic scrolls' if i == 0 else 'acanthus leaves, spiral flutes'), ao=(12, 0.8, 0.6)))
    objs.append(prop('Arch_A', [build_arch()], [G], BASE + '; spans x -4.5..4.5', 'stepped archivolt on two piers, gold bead + rosette keystone; ~9 m wide, ~9.6 m tall, 1.6 m deep; opening 5.4 m wide', ao=(12, 0.7, 0.45)))
    objs.append(prop('Chandelier_A', list(map(lambda gg, m: set_mat(gg, m), build_chandelier(), (0, 1, 2))), [G, glass, glow],
                     'top-centre (ceiling hook); hangs ~5 m, tiers radius 1.0 / 1.8', 'two-tier brass chandelier, 20 emissive candle flames (material Env_GlowWarm)', ao=(10, 0.5, 0.5)))
    objs.append(prop('Pedestal_B', [build_pedestal()], [G], BASE, 'stone pedestal 1.6 m wide with a gold urn on top (~3 m total)', ao=(12, 0.6, 0.55)))
    objs.append(prop('Bookshelf_A', [build_bookshelf()], [G], BASE, '4.4 m wide, 6.4 m tall bookcase filled with ~110 books, gold cornice', ao=(8, 0.4, 0.55)))
    stone, panes = build_window()
    objs.append(prop('Window_A', [set_mat(stone, 0)] + [set_mat(p_, 1 + i) for i, p_ in enumerate(panes)], [G] + moons,
                     BASE + ' (sill)', 'arched window 3.2 m opening, ~7.4 m tall; moonlit panes use emissive materials Env_Moon_A/B/C (bloom)', ao=(10, 0.6, 0.55)))
    objs.append(prop('Plant_A', [build_plant()], [G], BASE, 'teal glazed pot with a gold rim and a fern', ao=(10, 0.5, 0.5)))
    objs.append(prop('Halo', [set_mat(build_halo(), 0)], [ray], 'centre of the glow disc (faces the camera, lies in the XZ plane)',
                     'soft warm glow disc, 3.2 m diameter, alpha-blended (vertex alpha); use AdditiveBlending in game for lamps/chandelier/windows', ao=None))
    return objs, G, glass, glow


if __name__ == '__main__':
    import time
    t0 = time.time()
    kit.reset()
    theme = GalerieTheme()
    G = gmat()
    objs = E.build_terrain(theme, {}, material=G)
    props, G, glass, glow = build_gal_props()
    objs += props
    arms = []
    solid, gl, fl = build_lamp()
    a, o, names = skinned_prop('Lamp_A', 'LampA', [set_mat(solid, 0), set_mat(gl, 1), set_mat(fl, 2)], [G, glass, glow], 0.0, -4.8, 6,
                               'top-centre (ceiling attachment); hangs ~4.8 m', 'ornate brass lamp, emissive glass + flame (Env_GlassWarm / Env_GlowWarm)', (10, 0.4, 0.5))
    E.sway_clip(a, names, amp=0.06, base_phase=0.5)
    arms += [a, o]
    d = build_drape()
    a, o, names = skinned_prop('Drape_A', 'DrapeA', [set_mat(d, 0)], [G], 0.0, -9.0, 6, 'top-centre of the cloth (gold rod 0.45 m above, 3.4 m wide); hangs 9 m',
                               'velvet drape with gold hem and fringe', (8, 0.5, 0.5))
    E.sway_clip(a, names, amp=0.045, phase=0.7, base_phase=1.3, top_amp=0.0)
    arms += [a, o]
    total = 0
    for ob in objs + arms:
        if ob.type == 'MESH':
            total += kit.stats([ob])
            print('%-14s %5d tris' % (ob.name, kit.stats([ob])))
    print('TOTAL TRIS', total)
    E.check_kit(E.TERRAIN_NODES + ['Column_A', 'Column_B', 'Arch_A', 'Lamp_A', 'Drape_A', 'Chandelier_A', 'Pedestal_B', 'Bookshelf_A', 'Window_A', 'Plant_A'])
    kit.export_glb('env_galerie.glb', objs + arms, animations=True)
    write_manifest('env_galerie.json')
    print('SECONDS', round(time.time() - t0, 1))
