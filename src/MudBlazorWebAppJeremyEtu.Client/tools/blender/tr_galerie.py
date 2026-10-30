"""Journey Next / Echos - TERRAIN PICTURES for the theme `galerie` (warm dark gallery hall: walnut, brass, carved stone, velvet).

    tools/blender/run.sh tools/blender/tr_galerie.py -- [--kind ground|ledge|plank|all] [--parts mid:A,capL,...] [--preview WxH] [--final]

Design (all original): the ground is the edge of a gallery floor seen from the front.  From the walking line down:
a brass inlay bead, a polished walnut floor edge, an egg-and-dart cornice with gilded darts, a dentil course,
a crimson velvet valance (swags with gold bullion fringe, tassels at the brass hooks) hanging from the cornice, a carved
frieze of rosettes, framed marble panels between fluted pilasters with medallions (laurel / shell / rosette per variant),
a bead-and-reel stringcourse, rusticated ashlar courses and a dark heavy plinth that dissolves into the dark of the hall.
Ledges are carved shelves (brass line, walnut edge, small egg-and-dart cornice, gadrooned belly with a scalloped lower
edge, tassels); planks are polished walnut boards bound with brass straps and rivets.
Light: warm candle key upper-left-front, cool moonlight rim from behind, warm bounce; painterly finish like `jardins`.
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tr_common import *            # noqa
import tr_common as C
import tr_jardins as J

STONE = [(0.0, '#2a1d14'), (0.35, '#62482f'), (0.7, '#97775a'), (1.0, '#c7a87c')]
STONE_DEEP = [(0.0, '#1c130e'), (0.5, '#3a2a1e'), (1.0, '#5a4330')]
WALNUT = [(0.0, '#2e180d'), (0.5, '#5e3820'), (1.0, '#8f5c32')]
GOLD = '#e0a944'
GOLD_LIGHT = '#f5cf72'
VELVET = [(0.0, '#4a0c18'), (0.5, '#8a1f2c'), (1.0, '#c44350')]
FERN_TIPS = [(0.0, '#4c7a35'), (0.4, '#7fa646'), (0.8, '#b9c869'), (1.0, '#5f9048')]
FOG = '#1b100b'

PROF = np.array([
    (0.000, 0.100), (0.008, 0.130), (0.025, 0.146), (0.045, 0.138), (0.056, 0.110), (0.062, 0.113), (0.140, 0.115),
    (0.160, 0.100), (0.175, 0.118), (0.200, 0.138), (0.240, 0.140), (0.300, 0.112), (0.360, 0.060), (0.420, 0.010),
    (0.445, -0.010), (0.460, 0.040), (0.585, 0.040), (0.600, 0.000), (0.640, 0.035), (0.690, 0.040), (0.730, 0.000),
    (0.760, -0.030), (1.400, -0.030), (1.430, 0.000), (3.350, 0.000), (3.400, 0.070), (3.460, 0.095), (3.520, 0.105),
    (3.580, 0.070), (3.640, 0.080), (3.720, 0.035), (3.790, 0.000), (6.750, 0.000), (6.800, 0.050), (7.000, 0.060),
    (7.060, -0.020), (9.500, -0.020)])


def prof(d):
    return np.interp(d, PROF[:, 0], PROF[:, 1])


def box(x, a, b, soft=0.01):
    return sstep(a - soft, a + soft, x) * (1 - sstep(b - soft, b + soft, x))


def frac(x, p):
    return x / p - np.floor(x / p)


# ----------------------------------------------------------------------------- ornaments (relief + gilding masks)
def egg_dart(s, d):
    w = box(d, 0.205, 0.335, 0.012)
    u = frac(s, 0.2) - 0.5
    v = (d - 0.27) / 0.07
    egg = np.clip(1 - (u / 0.33) ** 2 - v ** 2, 0, 1) ** 0.6
    w2 = 0.5 - np.abs(u)
    dw = 0.08 * (1.0 - 0.5 * (v + 1) / 2)
    dart = np.clip(1 - w2 / np.maximum(dw, 1e-3), 0, 1) ** 1.3 * (1 - sstep(0.6, 1.0, v)) * sstep(-1.0, -0.6, v)
    return (0.034 * egg + 0.024 * dart) * w, dart * w


def dentils(s, d):
    w = box(d, 0.462, 0.584, 0.006)
    u = frac(s, 0.1)
    block = sstep(0.10, 0.2, u) * sstep(0.10, 0.2, 1 - u)
    return (block - 1.0) * 0.065 * w, block * w


def rosette(x, y, R=0.27):
    r = np.hypot(x, y)
    ang = np.arctan2(y, x)
    petal = 0.5 + 0.5 * np.cos(12 * ang)
    o = 0.045 * np.clip(1 - r / R, 0, 1) ** 0.45 * (0.45 + 0.55 * petal ** 1.2) + 0.03 * np.clip(1 - r / 0.075, 0, 1) ** 0.6
    gold = np.clip(1 - r / 0.06, 0, 1) ** 0.5 + 0.35 * (petal ** 4) * np.clip(1 - r / R, 0, 1) * (r > 0.1)
    return o, np.clip(gold, 0, 1)


def motif(kind, x, y):
    """Medallion at a panel centre.  x, y relative to the centre (metres)."""
    r = np.hypot(x, y * 0.92)
    ang = np.arctan2(y, x)
    if kind == 0:                       # rosette medallion
        ring = 0.022 * np.exp(-((r - 0.43) / 0.025) ** 2)
        disc = 0.012 * (1 - sstep(0.38, 0.4, r))
        o2, g2 = rosette(x, y, 0.3)
        return ring + disc + o2, np.clip(np.exp(-((r - 0.43) / 0.02) ** 2) + g2, 0, 1)
    if kind == 1:                       # laurel wreath
        leaf = np.clip(np.cos(16 * ang + 3.0 * np.sign(y) * 0.0), 0, 1) ** 1.5
        wreath = 0.035 * leaf * np.exp(-((r - 0.40) / 0.075) ** 2)
        ribbon = 0.02 * np.exp(-((np.hypot(x, y + 0.5)) / 0.07) ** 2)
        boss = 0.03 * np.clip(1 - r / 0.1, 0, 1) ** 0.5
        return wreath + ribbon + boss, np.clip(leaf * np.exp(-((r - 0.40) / 0.075) ** 2) * 0.7 + boss / 0.03 * 0.8, 0, 1)
    # shell (scallop fan)
    yy = 0.30 - y
    rr = np.hypot(x, yy)
    a2 = np.arctan2(x, yy)
    rib = 0.5 + 0.5 * np.cos(11 * a2)
    inside = (1 - sstep(0.52, 0.58, rr)) * sstep(-0.02, 0.04, yy) * (np.abs(a2) < 1.15)
    o = 0.035 * rib * inside * np.clip(rr / 0.5, 0, 1) ** 0.5 + 0.02 * np.exp(-((rr - 0.55) / 0.02) ** 2) * (np.abs(a2) < 1.2)
    return o, np.clip(inside * rib ** 3 * 0.8 + np.exp(-((rr - 0.55) / 0.02) ** 2) * (np.abs(a2) < 1.2), 0, 1)


# ----------------------------------------------------------------------------- ground face
class GGround:
    kind = 'ground'

    def __init__(self, P=8.0, seed=41):
        self.P, self.seed = P, seed
        self.zbot = -9.5
        self.vseed = None
        self.vedge = (0.7, 1.9)
        self.bay_types = {1: 0, 3: 0, 5: 0, 7: 0}
        self.bay_cols = ['green', 'green', 'green', 'green']

    def vwin(self, s):
        s = np.asarray(s, np.float64)
        sm = s - np.floor(s / self.P) * self.P
        a, b = self.vedge
        return sstep(a, b, sm) * sstep(a, b, self.P - sm)

    def vkeep(self, s, ids, p=0.6, salt=900):
        if self.vseed is None:
            return np.ones(np.shape(s), bool)
        return (self.vwin(s) < 0.02) | (hr(np.asarray(ids, np.int64) + 1000 * self.vseed, salt) < p)

    def set_variant(self, v):
        self.vseed = v
        # centre bays (s = 3, 5) show a different motif per variant; the outer bays (1, 7) are shared
        table = {1: (1, 2), 2: (2, 0), 3: (0, 1)}
        t3, t5 = table[v]
        self.bay_types = {1: 0, 3: t3, 5: t5, 7: 0}
        cols = {1: ('burgundy', 'green'), 2: ('green', 'burgundy'), 3: ('green', 'green')}[v]
        self.bay_cols = ['green', cols[0], cols[1], 'green']

    def zrows(self, zt, zb):
        return rows_z(zt, zb, fine_to=-9.5, d1=0.008, top_d=0.004, top_to=-0.9)

    def joints(self, c):
        """joint positions (4 per course, periodic) of ashlar course c."""
        P = self.P
        off = 0.0 if c % 2 == 0 else 1.0
        js = []
        for k in range(4):
            j = k * 2.0 + off
            jit = 0.0
            if self.vseed is not None and not (abs(((j + 0.0) % P) - 0.0) < 0.01):
                jit = 0.3 * (hr(c * 10 + k + 100 * self.vseed, 5) - 0.5) * float(self.vwin(j % P))
            js.append(j + jit)
        return js

    def eval(self, s, z):
        s, z = np.broadcast_arrays(np.asarray(s, np.float64), np.asarray(z, np.float64))
        P, sd = self.P, self.seed
        d = -z
        o = prof(d).copy()
        gold = np.zeros(s.shape)
        # brass bead
        gold += (d < 0.057).astype(float)
        wood = box(d, 0.059, 0.158, 0.004)
        ed, gd_ = egg_dart(s, d)
        o += ed
        gold += gd_ * 0.9
        dn, _ = dentils(s, d)
        o += dn
        # frieze rosettes (period 1.0)
        fr_m = box(d, 0.79, 1.395, 0.01)
        sl = (frac(s, 1.0) - 0.5)
        ro, rg_ = rosette(sl, d - 1.12, 0.2)
        o += ro * fr_m
        gold += rg_ * fr_m
        # gilded bead d in [0.60, 0.73]
        gold += box(d, 0.605, 0.735, 0.01) * 0.8
        # panel zone
        pz = box(d, 1.43, 3.35, 0.01)
        bl = (s % 2.0) - 1.0
        qx = np.abs(bl) - 0.80
        qy = np.maximum(1.56 - d, d - 3.22)
        q = np.maximum(qx, qy)
        frame = np.clip((q + 0.14) / 0.14, 0, 1) * (q < 0)
        fr = np.sin(np.pi * np.clip(frame, 0, 1)) ** 0.8 * (q < 0) * (q > -0.14)
        inner = (q < -0.14).astype(float)
        o += pz * (0.05 * fr - 0.012 * inner)
        gold += pz * 0.85 * np.exp(-((q + 0.01) / 0.012) ** 2)               # gilded outer fillet
        sp = ((s + 1.0) % 2.0) - 1.0
        pil = (np.abs(bl) > 0.82).astype(float) * pz
        flute = -0.016 * (0.5 - 0.5 * np.cos(2 * np.pi * sp / 0.0567)) * sstep(0.17, 0.15, np.abs(sp))
        o += pil * (0.07 * sstep(0.18, 0.15, np.abs(sp)) + flute) * box(d, 1.56, 3.22, 0.02)
        cap = box(d, 1.43, 1.55, 0.01) + box(d, 3.22, 3.34, 0.01)
        o += cap * 0.035 * sstep(0.2, 0.17, np.abs(sp))
        gold += cap * 0.6 * sstep(0.19, 0.17, np.abs(sp))
        # medallions in the bay centres
        for bi, kind in self.bay_types.items():
            xm = s - (bi + 0.0)
            xm = xm - np.round(xm / P) * P
            mo, mg = motif(kind, xm, d - 2.38)
            win = (np.abs(xm) < 0.7) & (np.abs(d - 2.38) < 0.75)
            o += np.where(win, mo, 0.0)
            gold += np.where(win, mg * 0.9, 0.0)
        # stringcourse beads
        gold += box(d, 3.43, 3.47, 0.01) * 0.7 + box(d, 3.60, 3.64, 0.01) * 0.5
        # rusticated ashlar
        edges = [3.79, 4.62, 5.45, 6.2, 6.75]
        az = box(d, 3.8, 6.74, 0.01)
        bossage = np.zeros(s.shape)
        groove = np.zeros(s.shape)
        bid = np.zeros(s.shape)
        for c in range(4):
            e0, e1 = edges[c], edges[c + 1]
            inc = box(d, e0, e1, 0.004)
            js = self.joints(c)
            dj = np.full(s.shape, 9.0)
            nearest = np.zeros(s.shape)
            for k, j in enumerate(js):
                dd_ = np.abs(((s - j + P / 2) % P) - P / 2)
                better = dd_ < dj
                nearest = np.where(better, k, nearest)
                dj = np.minimum(dj, dd_)
            dc = np.minimum(d - e0, e1 - d)
            groove_c = np.exp(-(dj / 0.024) ** 2) + np.exp(-(dc / 0.02) ** 2)
            bos = 0.055 * sstep(0, 1, np.clip(dj / 0.3, 0, 1)) * sstep(0, 1, np.clip(dc / 0.2, 0, 1))
            bos = bos + 0.02 * (hr(c * 10 + nearest.astype(np.int64) + 31 * (self.vseed or 0), 7) - 0.5)
            bossage += inc * bos
            groove += inc * np.minimum(groove_c, 1.0)
            bid += inc * (hr(c * 10 + nearest.astype(np.int64) + 31 * (self.vseed or 0), 8) - 0.5)
        o += az * (bossage - 0.06 * groove)
        # plinth step and rough bottom
        pl = sstep(6.8, 7.2, d)
        o += pl * (pn(s, z, 6.0, P, sd + 5, 3) - 0.5) * 0.06
        fine = (pn(s, z, 26.0, P, sd + 6, 3) - 0.5) * 0.012 * (1 - wood)
        lump = (pn(s, z, 2.2, P, sd + 7, 2) - 0.5) * 0.03 * az
        o_big = o + lump
        o = o_big + fine
        return dict(o=o, o_big=o_big, gold=np.clip(gold, 0, 1), wood=wood, groove=groove, bid=bid, d=d, pz=pz, inner=inner,
                    fr=fr, az=az, L=np.zeros(s.shape, int), u=np.zeros(s.shape), fade=np.ones(s.shape))

    def paint(self, S, Z, R, zr):
        P, sd = self.P, self.seed
        d = R['d']
        n1 = pn(S, Z, 3.0, P, sd + 11, 3)
        n2 = pn(S, Z, 14.0, P, sd + 12, 3)
        t = np.clip(0.3 + 0.55 * n1 + 0.3 * (n2 - 0.5), 0, 1)
        col = ramp(STONE, t)
        # lit upward facing / convex ridges are a touch lighter
        dodz = np.gradient(R['o_big'], zr, axis=0)
        up = np.clip(-dodz * 2.5, 0, 1)
        col = col * (0.9 + 0.35 * up[..., None])
        # marble panels: lighter with gold-brown veins
        pz = R['pz'] * R['inner']
        vein = np.exp(-((pn(S * 1.0, Z, 2.2, P, sd + 13, 3) - 0.5) / 0.025) ** 2) * 0.7 + np.exp(-((pn(S, Z * 1.3, 4.5, P, sd + 14, 3) - 0.5) / 0.02) ** 2) * 0.5
        mt = np.clip(0.35 + 0.5 * pn(S, Z, 1.6, P, sd + 15, 3), 0, 1)
        green = ramp([(0, '#102a22'), (0.5, '#285a45'), (1, '#5f9477')], mt)
        burg = ramp([(0, '#2a0a12'), (0.5, '#64202e'), (1, '#9b4a52')], mt)
        bi = np.floor((S % P) / 2.0).astype(int) % 4
        isb = np.zeros(S.shape)
        for k_, c_ in enumerate(self.bay_cols):
            if c_ == 'burgundy':
                isb = np.where(bi == k_, 1.0, isb)
        marble = mixc(green, burg, isb[..., None])
        marble = marble * (1 - 0.15 * vein[..., None]) + vein[..., None] * 0.28 * np.array([0.9, 0.7, 0.35])
        col = mixc(col, marble, pz[..., None] * 0.95)
        # ashlar: per block tone, dark joints, darkening with depth
        az = R['az']
        blk = (0.78 + 0.62 * (R['bid'] + 0.5))
        col = col * (1 - az[..., None] * (1 - np.clip(blk, 0.55, 1.25)[..., None]))
        cool = np.clip(R['bid'] * 2.0, 0, 1)[..., None] * az[..., None]
        col = mixc(col, col * np.array([0.85, 0.95, 1.1]), cool * 0.7)
        col = col * (1 - 0.7 * np.clip(R['groove'], 0, 1)[..., None] * az[..., None])
        col = mixc(col, ramp(STONE_DEEP, t) * 1.1, sstep(5.8, 7.6, d)[..., None])
        # walnut floor edge
        streak = pn(S * 1.0, Z * 12.0, 3.0, P, sd + 16, 3)
        wal = ramp(WALNUT, np.clip(0.25 + 0.6 * streak + 0.2 * up, 0, 1))
        col = mixc(col, wal, R['wood'][..., None])
        # frame / joints shadow lines are done by real AO; gilding
        gold = R['gold']
        gcol = ramp([(0, '#a8742a'), (0.5, GOLD), (1, GOLD_LIGHT)], np.clip(0.35 + 0.5 * n2 + 0.3 * up, 0, 1))
        col = mixc(col, gcol, gold[..., None])
        self._metal = gold
        # soft dark dust in the lower hall
        dust = sstep(0.55, 0.8, pn(S, Z * 0.4, 2.0, P, sd + 17, 3)) * sstep(1.5, 5.0, d)
        col = col * (1 - 0.25 * dust[..., None])
        # warm sconce light pools at the top, gentle vignette per bay
        pool = np.exp(-((frac(S, 2.0) - 0.5) / 0.35) ** 2) * (1 - sstep(0.5, 3.0, d))
        col = col * (1 + 0.16 * pool[..., None] * np.array([1.0, 0.8, 0.45]))
        # dissolving dark bottom
        zb_r = -7.95 - 0.5 * pn(S, 1.0, 1.1, P, sd + 60, 2) - 0.3 * pn(S, 4.0, 4.0, P, sd + 61, 2)
        dn = pn(S, Z, 7.0, P, sd + 62, 3)
        cut = sstep(0.0, 0.18, (Z - zb_r) / 0.5 + (dn - 0.5) * 0.7 + 0.1)
        self._rough = None
        return col, cut


def scatter_rubble(sg, plan, face, rg, P, lo, hi, n=16):
    s0 = rg.uniform(0, P, n)
    z0 = rg.uniform(-8.5, -6.95, n)
    rx0 = rg.uniform(0.18, 0.48, n)
    zr0 = rg.uniform(0.6, 0.95, n)
    rot0 = rg.normal(0, 0.3, n)
    s, idx = periodic(s0, P, lo - 0.6, hi + 0.6)
    if len(s) == 0:
        return
    z, rx = z0[idx], rx0[idx]
    o = face.eval(s, z)['o']
    pos, _ = surface_point(plan, face, s, z, lift=0.0, o=o)
    radii = np.stack([rx, rx * 0.55, rx * zr0[idx]], -1)

    def cf(d, i, sid):
        t = fbm3(d[:, 0] * 2.2 + sid, d[:, 1] * 2.2, d[:, 2] * 2.2, 55 + sid % 211, 3)
        c = ramp(STONE_DEEP, np.clip(0.2 + 0.7 * t + 0.2 * d[:, 2], 0, 1)) * 1.25
        fleck = sstep(0.8, 0.85, fbm3(d[:, 0] * 7 + sid, d[:, 1] * 7, d[:, 2] * 7, 91 + sid % 97, 2))
        return mixc(c, np.array(hx(GOLD)) * 0.7, fleck[:, None] * 0.6)
    V, F, A = blobs(pos, radii, rot0[idx], cf, seed=88, subdiv=3, rough=0.3, freq=1.4, lump=0.3, rough2=0.05, ids=idx + 880000)
    sg.add('stone', V, F, A)


# ----------------------------------------------------------------------------- velvet valance, tassels
def tassel_set(sg, plan, face, ss, zs, o_front, seed, size=1.0):
    """Tassels: cord, gold head, skirt of strands.  ss, zs = positions of the hooks; hang below them."""
    n = len(ss)
    if n == 0:
        return
    ids = (np.round(ss * 100).astype(np.int64) % 100003) + seed * 997
    # cord
    m = 5
    t = np.linspace(0, 1, m)
    drop = 0.2 * size
    paths = []
    for i in range(n):
        s_ = np.full(m, ss[i])
        z_ = zs[i] - drop * t
        pos, _ = surface_point(plan, face, s_, z_, o=np.full(m, o_front))
        paths.append(pos)
    paths = np.array(paths)
    V, F, A = tubes(paths, np.full((n, m), 0.006), sides=4, col0=np.tile(hx('#b8802a'), (n, 1)), col1=np.tile(hx('#e0a944'), (n, 1)))
    sg.add('gold', V, F, A)
    head_pos = paths[:, -1, :] + np.array([0, 0, -0.03 * size])
    radii = np.stack([np.full(n, 0.034 * size), np.full(n, 0.034 * size), np.full(n, 0.046 * size)], -1)
    V, F, A = blobs(head_pos, radii, np.zeros(n), lambda d_, i, sid: np.tile(hx('#d9a23a'), (len(d_), 1)) * (0.8 + 0.3 * np.clip(d_[:, 2] * 0.5 + 0.5, 0, 1))[:, None],
                    seed=seed, subdiv=2, rough=0.05, ids=ids)
    sg.add('gold', V, F, A)
    # skirt strands
    base = head_pos + np.array([0, 0, -0.03 * size])
    d = np.tile(np.array([0, -0.12, -1.0]), (n, 1))
    d = unit(d)
    tips = [(0.0, '#8a1f2c'), (0.5, '#c44350'), (1.0, '#e8b64c')]
    J.add_tufts(sg, base, d, np.full(n, 0.17 * size), np.full(n, 0.009 * size), ids + 11, 700, (12, 16), fan=0.45,
                bend_g=(0.0, 0.2), lat_bend=0.15, spread_x=0.03, tips=tips, root_k=(0.8, 0.8, 0.8), teal_p=0.0, mat='gold2')


def build_swags(sg, plan, P, lo, hi, d0=0.5, hook_every=1.0, hang=0.46):
    """Crimson velvet valance hanging from the cornice, with gold trim, bullion fringe and tassels at the brass hooks."""
    s = np.arange(lo, hi + 0.005, 0.01)
    zr = -np.arange(d0 - 0.012, d0 + hang + 0.1, 0.008)
    S, Zr = np.meshgrid(s, zr)
    D = -Zr
    u = frac(S, hook_every)
    sag = 0.11 + (hang - 0.11) * np.sin(np.pi * u) ** 1.25
    db = d0 + sag
    v = np.clip((D - d0) / np.maximum(db - d0, 1e-3), 0, 1.2)
    phase = 2 * np.pi * (S / 0.13 + 0.9 * v * (u - 0.5) * 2.0)
    fold = 0.024 * (0.3 + 0.7 * np.clip(v, 0, 1)) * np.sin(phase) + 0.01 * np.sin(2.7 * phase + 1.3)
    O = 0.10 + 0.05 * np.sin(np.pi * u) * np.clip(v, 0, 1) ** 0.7 + fold
    px, py, nx, ny = plan.eval(S)
    V = np.stack([px + nx * O, py + ny * O, Zr], -1).reshape(-1, 3)
    F = grid_faces(Zr.shape[0], Zr.shape[1])
    shade = 0.5 + 0.5 * np.sin(phase + 0.7)
    col = ramp(VELVET, np.clip(0.25 + 0.6 * shade * (0.55 + 0.45 * (1 - np.clip(v, 0, 1) * 0.6)), 0, 1))
    edge = sstep(db - 0.03, db - 0.02, D) * (D <= db + 0.001)
    col = mixc(col, np.array(hx(GOLD)), edge[..., None])
    cut = (D <= db).astype(np.float64)
    sg.add('velvet', V, F, dict(Col=col_attr(np.clip(col, 0, 1).reshape(-1, 3)), Cut=cut.reshape(-1), Metal=edge.reshape(-1)))
    # bullion fringe along the lower edge
    sf = np.arange(math.floor(lo * 50) / 50, hi, 0.02)
    uf = frac(sf, hook_every)
    dbf = d0 + 0.11 + (hang - 0.11) * np.sin(np.pi * uf) ** 1.25
    nf = len(sf)
    px, py, nx, ny = plan.eval(sf)
    Of = 0.10 + 0.05 * np.sin(np.pi * uf) + 0.01
    base = np.stack([px + nx * Of, py + ny * Of, -dbf], -1)
    ids = (np.round(sf * 50).astype(np.int64) % 400009)
    d = unit(np.stack([0.05 * hn(ids, 1), -0.1 * np.ones(nf), -np.ones(nf)], -1))
    Lf = 0.045 + 0.02 * hr(ids, 2)
    root, tip = np.tile(hx('#b8802a'), (nf, 1)), np.tile(hx('#f0c458'), (nf, 1))
    facing = unit(np.stack([hn(ids, 3) * 0.5, -np.ones(nf), np.zeros(nf)], -1))
    bend = np.stack([np.zeros(nf), np.zeros(nf), -np.zeros(nf)], -1)
    V2, F2, A2 = blades(base, d, Lf, np.full(nf, 0.0045), bend, facing, root, tip, segs=2, rnd=hr(ids, 4))
    sg.add('gold', V2, F2, A2)
    # hooks
    hs = np.arange(math.floor(lo / hook_every) * hook_every, hi + 0.001, hook_every)
    hs = hs[(hs >= lo - 0.1) & (hs <= hi + 0.1)]
    return hs, d0 + 0.11


# ----------------------------------------------------------------------------- ledge (carved shelf)
class GLedge:
    kind = 'ledge'

    def __init__(self, P=4.0, seed=43):
        self.P, self.seed = P, seed
        self.zbot = -2.0
        self.vseed = None
        self.vedge = (0.5, 1.2)

    def vwin(self, s):
        s = np.asarray(s, np.float64)
        sm = s - np.floor(s / self.P) * self.P
        a, b = self.vedge
        return sstep(a, b, sm) * sstep(a, b, self.P - sm)

    def vkeep(self, s, ids, p=0.6, salt=900):
        if self.vseed is None:
            return np.ones(np.shape(s), bool)
        return (self.vwin(s) < 0.02) | (hr(np.asarray(ids, np.int64) + 1000 * self.vseed, salt) < p)

    def set_variant(self, v):
        self.vseed = v

    def zrows(self, zt, zb):
        return rows_z(zt, zb, fine_to=-4.0, d1=0.008, top_d=0.004, top_to=-0.9)

    def dbelly(self, s):
        lob = 0.5 + 0.5 * np.cos(2 * np.pi * s / 0.25)
        return 0.92 - 0.14 * lob - 0.07 * pn(s, 1.0, 1.0, self.P, self.seed + 5, 2)

    def eval(self, s, z):
        s, z = np.broadcast_arrays(np.asarray(s, np.float64), np.asarray(z, np.float64))
        P, sd = self.P, self.seed
        d = -z
        prof_l = np.interp(d, [0, 0.008, 0.025, 0.045, 0.056, 0.062, 0.14, 0.16, 0.175, 0.2, 0.25, 0.3, 0.34],
                           [0.10, 0.13, 0.146, 0.138, 0.11, 0.113, 0.115, 0.10, 0.118, 0.135, 0.11, 0.05, 0.0])
        o = prof_l.copy()
        gold = (d < 0.057).astype(float)
        w_e = box(d, 0.17, 0.30, 0.01)
        u = frac(s, 0.2) - 0.5
        v = (d - 0.235) / 0.055
        egg = np.clip(1 - (u / 0.33) ** 2 - v ** 2, 0, 1) ** 0.6
        o += 0.025 * egg * w_e
        gold += 0.8 * np.clip(0.5 - np.abs(u), 0, 1) ** 0 * box(d, 0.30, 0.33, 0.006)
        wood = box(d, 0.059, 0.158, 0.004)
        dbm = self.dbelly(s)
        t = np.clip((d - 0.34) / np.maximum(dbm - 0.34, 1e-3), 0, 1)
        lobe = 0.5 + 0.5 * np.cos(2 * np.pi * s / 0.25)
        belly = -0.5 * (1 - np.sqrt(1 - t * t)) + 0.045 * (1 - lobe) * np.sin(np.pi * np.clip(t, 0, 1)) ** 0.8 - 0.01 * lobe
        sel = d > 0.34
        o = np.where(sel, np.interp(0.34, [0.34], [0.0]) + belly, o)
        gold += sel * 0.7 * np.exp(-((frac(s, 0.25) - 0.5) / 0.012) ** 2) * (1 - t) ** 0.5
        fine = (pn(s, z, 24.0, P, sd + 6, 3) - 0.5) * 0.01 * (1 - wood)
        o_big = o
        return dict(o=o + fine, o_big=o_big, gold=np.clip(gold, 0, 1), wood=wood, t=t, d=d, lobe=lobe,
                    L=np.zeros(s.shape, int), u=np.zeros(s.shape), fade=np.ones(s.shape))

    def paint(self, S, Z, R, zr):
        P, sd = self.P, self.seed
        d, t = R['d'], R['t']
        n1 = pn(S, Z, 3.0, P, sd + 11, 3)
        n2 = pn(S, Z, 14.0, P, sd + 12, 3)
        tt = np.clip(0.3 + 0.55 * n1 + 0.3 * (n2 - 0.5), 0, 1)
        col = ramp(STONE, tt)
        dodz = np.gradient(R['o_big'], zr, axis=0)
        up = np.clip(-dodz * 2.5, 0, 1)
        col = col * (0.88 + 0.3 * up[..., None]) * (1 - 0.35 * t[..., None] ** 1.2) * (0.85 + 0.25 * R['lobe'][..., None])
        streak = pn(S * 1.0, Z * 12.0, 3.0, P, sd + 16, 3)
        wal = ramp(WALNUT, np.clip(0.25 + 0.6 * streak + 0.2 * up, 0, 1))
        col = mixc(col, wal, R['wood'][..., None])
        gcol = ramp([(0, '#a8742a'), (0.5, GOLD), (1, GOLD_LIGHT)], np.clip(0.35 + 0.5 * n2 + 0.3 * up, 0, 1))
        col = mixc(col, gcol, R['gold'][..., None])
        cut = 1 - sstep(0.97, 1.0, t)
        return col, cut


# ----------------------------------------------------------------------------- plank (polished walnut + brass)
class GPlank(J.PlankFace):
    kind = 'plank'

    def __init__(self, P=3.2, seed=47):
        J.PlankFace.__init__(self, P, seed)
        self.vseed = None

    def set_variant(self, v):
        self.vseed = v

    def eval(self, s, z):
        R = J.PlankFace.eval(self, s, z)
        s = np.asarray(s, np.float64)
        # brass straps at the plank joints
        sd_ = np.minimum(self.jd(s, 0.0), 9.0)
        sb_ = np.minimum(self.jd(s, self.plen / 2), 9.0)
        strap_d = box(sd_, 0.0, 0.075, 0.01) * R['deck']
        strap_b = box(sb_, 0.0, 0.075, 0.01) * (~R['deck'])
        R['o'] = R['o'] + 0.014 * (strap_d + strap_b)
        R['o_big'] = R['o_big'] + 0.014 * (strap_d + strap_b)
        # brass inlay line along the top edge of the deck and between deck and beam
        line_t = box(np.asarray(z, np.float64), -0.034, -0.012, 0.004)
        line_g = box(np.asarray(z, np.float64), -0.275, -0.26, 0.004)
        R['strap'] = np.clip(strap_d + strap_b, 0, 1)
        R['line'] = np.clip(line_t + line_g, 0, 1)
        return R

    def paint(self, S, Z, R, zr):
        P, sd = self.P, self.seed
        deck, ud, ub = R['deck'], R['ud'], R['ub']
        streak = pn(S, Z * 10.0, 1.8, P, sd + 11, 3)
        broad = pn(S, Z * 1.5, 0.9, P, sd + 12, 2)
        t = np.clip(0.25 + 0.5 * streak + 0.3 * broad, 0, 1)
        col = ramp(WALNUT, t)
        board = np.where(deck, ud, ub)
        edge = np.minimum(sstep(0.0, 0.18, board), sstep(0.0, 0.18, 1 - board))
        col = col * (0.6 + 0.55 * edge)[..., None]
        top_light = (1 - sstep(0.0, 0.5, ud)) * deck
        col = col * (1 + 0.3 * top_light[..., None] * np.array([1.0, 0.85, 0.55]))
        gap = np.exp(-(np.where(deck, R['gd'], R['gb']) / 0.02) ** 2)
        col = col * (1 - 0.8 * gap[..., None])
        gcol = ramp([(0, '#a8742a'), (0.5, GOLD), (1, GOLD_LIGHT)], np.clip(0.4 + 0.5 * pn(S, Z, 12.0, P, sd + 18, 3), 0, 1))
        g = np.clip(R['strap'] + R['line'], 0, 1)
        col = mixc(col, gcol, g[..., None])
        ks, kz, kr = self.knots()
        for k in range(len(ks)):
            for sh in (-P, 0, P):
                rr_ = np.hypot(S - ks[k] - sh, (Z - kz[k]) * 1.4)
                col = col * (1 - 0.5 * (np.exp(-(rr_ / (kr[k] * 1.6)) ** 2) * (0.5 + 0.5 * np.sin(rr_ * 220)))[..., None])
        cut = np.where(Z < R['bot'], 0.0, 1.0)
        return col, cut.astype(np.float64)


# ----------------------------------------------------------------------------- the theme
class Galerie(Theme):
    name = 'galerie'
    presets = dict(
        ground=dict(P=8.0, w_mid=8.0, h=9.5, top=0.55, cap_w=1.6, anchor=0.35, R=0.5, edge=1.25),
        ledge=dict(P=4.0, w_mid=4.0, h=2.5, top=0.55, cap_w=1.4, anchor=0.3, R=0.34, edge=0.9),
        plank=dict(P=3.2, w_mid=3.2, h=1.9, top=0.45, cap_w=1.2, anchor=0.25, R=0.12, edge=0.75),
    )
    variants = dict(ground=['A', 'B', 'C'], ledge=['A', 'B'], plank=['A', 'B'])
    pass_idx = dict(grass=1, leaf=1, petal=1, stem=1, center=1, gold2=1)
    fog = FOG
    depth_kw = dict(ground=dict(k_max=0.8, z0=-1.5, z1=-8.2, dark_amt=0.45, d0=-1.0, d1=-6.5),
                    ledge=dict(z0=-0.4, z1=-2.2, k_max=0.2, dark_amt=0.12, d0=-0.4, d1=-2.0),
                    plank=dict(z0=-0.4, z1=-1.6, k_max=0.08, dark_amt=0.08, d0=-0.4, d1=-1.5))
    sheet_bg = ((0.04, 0.09, 0.09), (0.09, 0.16, 0.15))
    webp_q = 88
    comp_kw = dict(kuw=3.0, kuw_mix=0.7, aniso=True, fol_size=1.5, fol_mix=0.5, glow=0.0)

    def face(self, kind, variant='ref'):
        f = dict(ground=GGround, ledge=GLedge, plank=GPlank)[kind]()
        if variant in ('A', 'B', 'C'):
            f.set_variant('ABC'.index(variant) + 1)
        return f

    def materials(self, kind='ground'):
        P = self.presets[kind]['P']
        g1 = make_tile_image('grain', 1024, 'fbm', 16, 6, 3)
        g2 = make_tile_image('cells', 512, 'cells', 7, 1, 5)
        gw = make_tile_image('wood', 1024, 'fbm', 6, 5, 9)
        mats = {}
        m, nt = new_material('G_face')
        out = NN(nt, 'ShaderNodeOutputMaterial')
        b = NN(nt, 'ShaderNodeBsdfPrincipled')
        col = attribute(nt, 'Col', 'Color')
        if kind == 'plank':
            gr = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', tex_xz(nt, gw, 0.4, 6.0, period=P), 0.6),
                       mathn(nt, 'MULTIPLY', tex_xz(nt, g1, 2.0, period=P), 0.4))
            bh = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', tex_xz(nt, gw, 0.4, 7.0, period=P), 0.8), tex_xz(nt, g1, 3.0, period=P))
            bs, bd = 0.45, 0.008
            rough = 0.38
        else:
            gr = tex_xz(nt, g1, 2.0, period=P)
            bh = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', tex_xz(nt, g1, 1.0, period=P), 0.8),
                       mathn(nt, 'MULTIPLY', tex_xz(nt, g2, 0.5, period=P), 0.25))
            bs, bd = 0.25, 0.015
            rough = 0.62
        gv = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', mathn(nt, 'SUBTRACT', gr, 0.5), 0.3), 1.0)
        col = C._mul_col(nt, col, gv)
        nt.links.new(col, b.inputs['Base Color'])
        gold_m = attribute(nt, 'Gold', 'Fac')
        b.inputs['Roughness'].default_value = rough
        rmix = mathn(nt, 'SUBTRACT', rough, mathn(nt, 'MULTIPLY', gold_m, rough - 0.28))
        nt.links.new(rmix, b.inputs['Roughness'])
        nt.links.new(mathn(nt, 'MULTIPLY', gold_m, 0.9), b.inputs['Metallic'])
        b.inputs['Specular IOR Level'].default_value = 0.35
        if kind == 'plank':
            b.inputs['Coat Weight'].default_value = 0.35
            b.inputs['Coat Roughness'].default_value = 0.15
        bn = NN(nt, 'ShaderNodeBump', {'Height': bh, 'Strength': bs, 'Distance': bd})
        nt.links.new(O(bn, 'Normal'), b.inputs['Normal'])
        tr = NN(nt, 'ShaderNodeBsdfTransparent')
        mx = NN(nt, 'ShaderNodeMixShader', {'Fac': attribute(nt, 'Cut', 'Fac'), 1: O(tr), 2: O(b)})
        nt.links.new(O(mx), out.inputs['Surface'])
        mats['face'] = m
        # velvet: sheen + soft translucency, gold trim through the 'Metal' attribute
        m, nt = new_material('G_velvet')
        out = NN(nt, 'ShaderNodeOutputMaterial')
        b = NN(nt, 'ShaderNodeBsdfPrincipled')
        col = attribute(nt, 'Col', 'Color')
        nt.links.new(col, b.inputs['Base Color'])
        metal = attribute(nt, 'Metal', 'Fac')
        nt.links.new(mathn(nt, 'SUBTRACT', 0.75, mathn(nt, 'MULTIPLY', metal, 0.45)), b.inputs['Roughness'])
        nt.links.new(mathn(nt, 'MULTIPLY', metal, 0.9), b.inputs['Metallic'])
        b.inputs['Sheen Weight'].default_value = 1.0
        b.inputs['Sheen Roughness'].default_value = 0.35
        b.inputs['Sheen Tint'].default_value = (1.0, 0.55, 0.5, 1.0)
        bh = tex_xz(nt, g1, 6.0, period=P)
        bn = NN(nt, 'ShaderNodeBump', {'Height': bh, 'Strength': 0.25, 'Distance': 0.004})
        nt.links.new(O(bn, 'Normal'), b.inputs['Normal'])
        tr = NN(nt, 'ShaderNodeBsdfTransparent')
        mx = NN(nt, 'ShaderNodeMixShader', {'Fac': attribute(nt, 'Cut', 'Fac'), 1: O(tr), 2: O(b)})
        nt.links.new(O(mx), out.inputs['Surface'])
        mats['velvet'] = m
        m, nt = new_material('G_stone')
        out = NN(nt, 'ShaderNodeOutputMaterial')
        b = NN(nt, 'ShaderNodeBsdfPrincipled')
        col = attribute(nt, 'Col', 'Color')
        gr = tex_box(nt, g1, 2.0, period=P)
        col = C._mul_col(nt, col, mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', mathn(nt, 'SUBTRACT', gr, 0.5), 0.6), 1.0))
        nt.links.new(col, b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = 0.75
        bh = mathn(nt, 'ADD', tex_box(nt, g1, 2.0, period=P), mathn(nt, 'MULTIPLY', tex_box(nt, g2, 1.0, period=P), 0.5))
        bn = NN(nt, 'ShaderNodeBump', {'Height': bh, 'Strength': 0.6, 'Distance': 0.02})
        nt.links.new(O(bn, 'Normal'), b.inputs['Normal'])
        nt.links.new(O(b), out.inputs['Surface'])
        mats['stone'] = m
        mats['gold'] = surface_material('G_gold', rough=0.32, spec=0.5, metal=0.9)
        mats['gold2'] = surface_material('G_gold2', rough=0.45, spec=0.4, metal=0.4, translucent=0.0)
        mats['grass'] = surface_material('G_fern', rough=0.55, spec=0.3, sss=0.25, translucent=0.5)
        mats['leaf'] = surface_material('G_leaf', rough=0.5, spec=0.3, translucent=0.5, sss=0.2)
        mats['root'] = surface_material('G_root', rough=0.8, spec=0.2)
        return mats

    def lights(self, kind='ground'):
        sun('Key', (0.45, 0.50, -0.74), (1.0, 0.80, 0.52), 4.0, 4.0)
        sun('Rim', (-0.25, -0.85, -0.45), (0.55, 0.85, 0.95), 2.6, 4.0, loc=(0, 10, 10))
        sun('Fill', (-0.4, 0.3, -0.4), (0.8, 0.6, 0.4), 0.3, 25.0)
        sun('Bounce', (0.15, 0.4, 0.9), (0.95, 0.6, 0.32), 0.8 if kind == 'ground' else 1.2, 40.0, loc=(0, -10, -10))
        sun('Front', (0.1, 1.0, -0.12), (0.95, 0.85, 0.7), 0.25 if kind == 'ground' else 0.8, 30.0, loc=(0, -10, 0))
        setup_world('#ffe2b0', '#7a5a3a', '#3a2515', strength=0.55)

    def commit(self, sg, mats, kind):
        objs = sg.commit(mats, depth_fn_factory(self.fog, **self.depth_kw.get(kind, {})), self.pass_idx)
        return objs

    # ------------------------------------------------------------------------- builders
    def build(self, kind, sg, spec, variant, rx0, rx1, zt, zb, face):
        return dict(ground=self.build_ground, ledge=self.build_ledge, plank=self.build_plank)[kind](sg, spec, variant, rx0, rx1, zt, zb, face)

    def _face(self, sg, plan, face, lo, hi, zb):
        r = build_face_g(sg, plan, face, lo, hi, 0.0, zb)
        return r

    def build_ground(self, sg, spec, variant, rx0, rx1, zt, zb, face):
        P = face.P
        plan = spec['plan']
        lo, hi = plan.s_range(rx0, rx1)
        build_face_g(sg, plan, face, lo, hi, 0.0, zb)
        build_top(sg, plan, lo, hi, lambda S, W: ramp([(0, '#6a4524'), (1, '#2a1a10')], np.clip(W / 2.4, 0, 1)), depth=1.0, extra={'Gold': 0.0})
        rg = np.random.default_rng(600)
        scatter_rubble(sg, plan, face, rg, P, lo, hi)
        res = build_swags(sg, plan, P, lo - 0.6, hi + 0.6)
        hs, zh = res
        keep = np.ones(len(hs), bool)
        tassel_set(sg, plan, face, hs[keep], np.full(keep.sum(), -zh), 0.145, 3)
        # ferns / ivy spilling over the floor edge (sparse), a few hanging ivy strands
        J.scatter_fringe(sg, plan, rg, P, lo, hi, front_per_m=2.5, back_per_m=3, hmax=0.4, seed=23, tips=FERN_TIPS,
                         root_k=(0.35, 0.5, 0.3), teal_p=0.0, width=0.016, face=face)
        edge = self.presets['ground']['edge']
        if variant in ('A', 'B', 'C'):
            vi = 'ABC'.index(variant)
            rv = np.random.default_rng(650 + vi * 7)
            xr = (edge, P - edge)
            s0 = rv.uniform(xr[0], xr[1], 5)
            pos_s = s0
            px, py, nx, ny = plan.eval(pos_s)
            w = rv.uniform(0.0, 0.5, 5)
            base = np.stack([px - nx * w, py - ny * w, np.zeros(5)], -1)
            J.add_tufts(sg, base, J.unit(np.tile([0, 0, 1.0], (5, 1))), rv.uniform(0.25, 0.45, 5), np.full(5, 0.016), np.arange(5) + 9000 + vi * 10,
                        800, (6, 10), fan=0.8, bend_g=(0.15, 0.5), tips=FERN_TIPS, root_k=(0.35, 0.5, 0.3), teal_p=0.0)

    def build_ledge(self, sg, spec, variant, rx0, rx1, zt, zb, face):
        P = face.P
        plan = spec['plan']
        lo, hi = plan.s_range(rx0, rx1)
        build_face_g(sg, plan, face, lo, hi, 0.0, zb)
        build_top(sg, plan, lo, hi, lambda S, W: ramp([(0, '#6a4524'), (1, '#2a1a10')], np.clip(W / 1.4, 0, 1)), depth=1.4, extra={'Gold': 0.0})
        rg = np.random.default_rng(700)
        hs = np.arange(math.floor(lo) + 0.5, hi + 0.01, 1.0)
        hs = hs[(hs >= lo - 0.05) & (hs <= hi + 0.05)]
        zs = -face.dbelly(hs) + 0.02
        # tassels hang from the belly lobes: cord start slightly inside the belly
        o_b = face.eval(hs, zs + 0.01)['o']
        for i in range(len(hs)):
            tassel_set(sg, plan, face, hs[i:i + 1], zs[i:i + 1], float(o_b[i]) + 0.012, 5 + i, size=1.15)
        J.scatter_fringe(sg, plan, rg, P, lo, hi, front_per_m=2.5, back_per_m=2, hmax=0.34, seed=29, tips=FERN_TIPS,
                         root_k=(0.35, 0.5, 0.3), teal_p=0.0, width=0.014, face=face)

    def build_plank(self, sg, spec, variant, rx0, rx1, zt, zb, face):
        P = face.P
        plan = spec['plan']
        lo, hi = plan.s_range(rx0, rx1)
        build_face_g(sg, plan, face, lo, hi, 0.0, zb)
        build_top(sg, plan, lo, hi, lambda S, W: ramp([(0, '#7a4a28'), (1, '#2e1a0e')], np.clip(W / 1.2, 0, 1)), depth=1.2, extra={'Gold': 0.0})
        rg = np.random.default_rng(800)
        L = face.plen
        ks = np.arange(int(math.floor(lo / L)) - 1, int(math.ceil(hi / L)) + 2)
        sn = np.concatenate([ks * L - 0.045, ks * L + 0.045, ks * L + L / 2 - 0.045, ks * L + L / 2 + 0.045])
        zn = np.concatenate([np.full(len(ks) * 2, -0.12), np.full(len(ks) * 2, -0.45)])
        m = (sn >= lo) & (sn <= hi)
        n = int(m.sum())
        o = face.eval(sn[m], zn[m])['o']
        pos, _ = surface_point(plan, face, sn[m], zn[m], lift=0.008, o=o)
        V, F, A = disc_fan(pos, np.full(n, 0.017), np.tile([0, -1.0, 0.1], (n, 1)), np.tile(hx(GOLD_LIGHT), (n, 1)), segs=8, dome=0.011)
        sg.add('gold', V, F, A)
        # tassels at the plank joints (beam bottom)
        hs = ks * L
        hs = hs[(hs >= lo - 0.05) & (hs <= hi + 0.05)]
        zs = face.bottom(hs) + 0.01
        o_b = face.eval(hs, zs + 0.02)['o']
        for i in range(len(hs)):
            tassel_set(sg, plan, face, hs[i:i + 1], zs[i:i + 1], float(o_b[i]) + 0.01, 7 + i, size=1.0)
        J.scatter_fringe(sg, plan, rg, P, lo, hi, front_per_m=1.5, back_per_m=1.0, hmax=0.28, seed=31, tips=FERN_TIPS,
                         root_k=(0.35, 0.5, 0.3), teal_p=0.0, width=0.013, face=face)


def build_face_g(sg, plan, face, s0, s1, zt, zb, ds=0.01):
    """build_face with the extra `Gold` attribute (metallic mask)."""
    s = np.arange(s0, s1 + ds / 2, ds)
    zr = face.zrows(zt, zb)
    S, Z = np.meshgrid(s, zr)
    R = face.eval(S, Z)
    O = R['o']
    px, py, nx, ny = plan.eval(S)
    V = np.stack([px + nx * O, py + ny * O, Z], -1).reshape(-1, 3)
    F = grid_faces(Z.shape[0], Z.shape[1])
    col, cut = face.paint(S, Z, R, zr)
    gold = R.get('gold')
    if gold is None:
        gold = np.clip(R.get('strap', 0) + R.get('line', 0), 0, 1) * np.ones(S.shape)
    sg.add('face', V, F, dict(Col=col_attr(np.clip(col, 0, 1).reshape(-1, 3)), Cut=cut.reshape(-1), Gold=gold.reshape(-1)))
    return dict(S=S, Z=Z, R=R, zr=zr, s=s)


def main():
    run_theme(Galerie())


if __name__ == '__main__':
    main()
