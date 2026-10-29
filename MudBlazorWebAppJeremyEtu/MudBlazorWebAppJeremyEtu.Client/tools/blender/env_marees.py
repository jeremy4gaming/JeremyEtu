"""Environment kit "Marees" (copper, terracotta and turquoise harbour) -> wwwroot/models/journey-next/env_marees.glb + .json

Design notes (original work, no franchise reference):
  * Terrain is a salt-worn harbour wall: sun-baked terracotta and sandstone ashlar courses (puffy, chamfered blocks laid in
    staggered courses), a copper trim band riveted with green patina, a turquoise moss lip that drips over the stonework, and
    the stone sinking into a wet dark teal base with barnacles, coral fans and hanging weed.  Pieces are x-periodic (joints sit
    at 0, +-0.25 and +-0.5) so GroundMid_A/B/C tile with each other and with the ends; seam-straddling blocks use a row-only seed.
  * Ledges are copper-and-wood piers: bullnose plank ends, a copper strap with rivets, and a keel/belly of barnacled timber.
  * Backdrop props are authored at their final world size (origin at the base centre) with painted gradients and baked AO.
  * Emissive: tower windows, lantern flame.  Water is an unlit alpha strip with a foam crest.
Run: Blender --background --python tools/blender/env_marees.py     (ENV_PARTS=terrain|props builds only a subset)
Conventions: piece spans Y -2..0 (front face toward the camera at Y=-2 = game z +2), top flat at Z=0, origin top-centre
(x centre, back plane y=0).
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from envb_common import *

T0 = time.time()
PARTS = os.environ.get('ENV_PARTS', 'terrain,props')
kit.reset()

# ----------------------------------------------------------------------------------------------------------------------
# palette (sRGB) and materials
# ----------------------------------------------------------------------------------------------------------------------
P = {
    'stone': [(0.0, hx('#f4b072')), (0.12, hx('#e9925a')), (0.3, hx('#d4764c')), (0.46, hx('#b65f4c')), (0.62, hx('#8c5560')),
              (0.78, hx('#52707c')), (1.0, hx('#2a6270'))],
    'sand': hx('#f2cf98'),
    'mortar': hx('#4a3338'),
    'patina': hx('#45b59a'), 'patina_hi': hx('#9af0cf'), 'patina_lo': hx('#1f6b6a'),
    'copper': hx('#e08b4c'), 'copper_hi': hx('#ffd7a0'),
    'moss_hi': hx('#b4f5c8'), 'moss': hx('#4fd0ad'), 'moss_lo': hx('#1e8d8a'),
    'wet': hx('#133038'),
    'coral': hx('#ff8a7a'), 'coral2': hx('#ffbf8a'), 'cream': hx('#f8e6c4'), 'teal': hx('#2fa7a6'),
    'wood_hi': hx('#e1a66a'), 'wood': hx('#b27240'), 'wood_lo': hx('#5c3a30'),
    'shadow': hx('#2e2c4a'),
}
M_STONE = mat_std('Stone', rough=0.82)
M_COPPER = mat_std('Copper', rough=0.4, metal=0.4)
M_MOSS = mat_std('Moss', rough=0.92)
M_CORAL = mat_std('Coral', rough=0.55)
M_WOOD = mat_std('Wood', rough=0.78)
M_GLOW = mat_std('WarmGlow', rough=0.5, emissive=hx('#ffb347'), strength=2.4)
M_LEAF = mat_std('Leaf', rough=0.7)
M_WATER = mat_unlit('WaterUnlit')

nodes = {}       # name -> top-level object
info = {}        # name -> manifest entry
ALL_TOP = []

# ----------------------------------------------------------------------------------------------------------------------
# masonry
# ----------------------------------------------------------------------------------------------------------------------
Y_M = -1.86        # mortar plane (deepest groove)
Y_S = -2.00        # stone face
Y_T = -2.03        # trim face
BOTTOM = -6.05     # bottom of the stone mass (hanging details reach ~-6.45)

TOP_BAND = (-0.34, -0.62)
# (height, joint type, tone); a 'band' entry is the mid-height copper trim.  Heights are scaled so the mass ends at BOTTOM.
ROWS = [(0.34, 'T1', 'sand'), (0.28, 'T2', 'sand'), (0.36, 'T3', 'sand'), (0.30, 'T4', None), (0.38, 'T2', None), ('band', 0.14),
        (0.36, 'T1', None), (0.34, 'T4', None), (0.40, 'T2', None), (0.38, 'T3', None), (0.44, 'T1', None), (0.42, 'T4', None),
        (0.48, 'T2', None), (0.50, 'T3', None), (0.52, 'T1', None)]
JOINTS = {'T1': (0.5, 1.0), 'T2': (0.0, 1.0), 'T3': (0.0, 0.5), 'T4': (0.25, 0.5)}   # (phase, period) in Mid-local x
FREE_MIN = 0.16


def rowseed(i):
    return 1000 + i * 31


def joint_list(rtype, lo, hi, offset):
    ph, per = JOINTS[rtype]
    out = []
    k = math.floor((lo - offset - ph) / per) - 1
    while True:
        x = offset + ph + k * per
        if x > hi + per:
            break
        out.append(x)
        k += 1
    return out


def stone_base(zmid, tone):
    t = max(0.0, min(1.0, -zmid / 6.0))
    base = ramp(P['stone'], t)
    if tone == 'sand':
        base = mixc(base, P['sand'], 0.62 - 0.9 * t)
    return base


def block_color(base, z0, z1, ylo, yface, wetness, moss_top=0.0, vary=0.0, streaks=(), dark=0.45):
    hh = yface - ylo

    def f(p, n):
        k = (p.z - z1) / max(1e-6, z0 - z1)
        depth = max(0.0, min(1.0, (p.y - ylo) / hh)) if hh else 1.0
        c = shade(base, (0.84 + 0.30 * k) * (1 + vary))
        c = mixc(c, P['shadow'], (1 - k) * 0.12 + wetness * 0.22)
        c = mixc(c, hx('#ffe6b8'), max(0.0, k - 0.7) * 0.5)
        c = shade(c, dark + (1 - dark) * (depth ** 0.7))
        if moss_top:
            c = mixc(c, P['moss'], moss_top * max(0.0, k - 0.45) * 1.4)
        for sx, hw, zt, zb, sc, amt in streaks:
            if abs(p.x - sx) < hw and zb < p.z < zt:
                c = mixc(c, sc, amt * (1 - abs(p.x - sx) / hw) * smoothstep(zb, zb + 0.4, p.z))
        return c
    return f


def indent(z):
    """Free-end indent of the cliff face at height z (the end tapers like a rounded cliff)."""
    t = max(0.0, min(1.0, -z / 6.05))
    return 0.06 + 0.2 * t ** 1.25 + 0.02 * math.sin(z * 5.3)


def rivet_positions(x0, x1, offset, margin=0.04):
    return [offset - 0.375 + 0.25 * k for k in range(-12, 13) if x0 + margin < offset - 0.375 + 0.25 * k < x1 - margin]


def rivet(b, x, y, z, r=0.04, mat=1):
    b.cone((x, y, z), (0, -1, 0), r, r * 0.55, r * 0.8,
           lambda p, n: mixc(P['copper'], P['copper_hi'], max(0, -n.y) * 0.8 + max(0, n.z) * 0.2), mat, sides=5, smooth=True, cap0=False, cap1=True)


def band(b, x0, x1, z0, z1, fr, face_y, rivets=0.04):
    def bandcol(p, n):
        k = (p.z - z1) / (z0 - z1)
        c = ramp([(0, P['patina_lo']), (0.55, P['patina']), (1, P['patina_hi'])], k)
        return shade(c, 0.5 + 0.5 * max(0.0, min(1.0, (p.y - Y_M) / (face_y - Y_M))))
    pad(b, x0, x1, z0, z1, Y_M, face_y, bandcol, 1, c=0.03, open_l=not fr.free_lo, open_r=not fr.free_hi,
        round_l=fr.free_lo, round_r=fr.free_hi)
    if rivets:
        for rx in rivet_positions(x0, x1, fr.offset):
            rivet(b, rx, face_y, (z0 + z1) / 2, rivets)


def build_rows(b, fr, seed, streaks=()):
    lo, hi = fr.lo, fr.hi
    placed = []
    # top copper trim band under the lip
    x0 = lo + (indent(-0.5) if fr.free_lo else 0.0)
    x1 = hi - (indent(-0.5) if fr.free_hi else 0.0)
    band(b, x0, x1, TOP_BAND[0], TOP_BAND[1], fr, Y_T - 0.02, 0.055)
    z = TOP_BAND[1]
    total_h = sum(r[0] for r in ROWS if r[0] != 'band')
    bands = sum(r[1] for r in ROWS if r[0] == 'band')
    scale = (-BOTTOM + z - bands) / total_h
    for i, item in enumerate(ROWS):
        if item[0] == 'band':
            h = item[1]
            z0, z1 = z, z - h
            zmid = (z0 + z1) / 2
            x0 = lo + (indent(zmid) if fr.free_lo else 0.0)
            x1 = hi - (indent(zmid) if fr.free_hi else 0.0)
            band(b, x0, x1, z0, z1, fr, Y_T - 0.015, 0.04)
            placed.append((z0, z1, 'band', x0, x1))
            z = z1
            continue
        h, rtype, tone = item
        h *= scale
        z0, z1 = z, z - h
        zmid = (z0 + z1) / 2
        base = stone_base(zmid, tone)
        wet = max(0.0, (-zmid - 4.6) / 1.4)
        ind = indent(zmid)
        allj = joint_list(rtype, lo - 1.5, hi + 1.5, fr.offset)
        bnds = [lo] + [j for j in allj if lo + 0.02 < j < hi - 0.02] + [hi]
        blocks = []
        for a, bb in zip(bnds[:-1], bnds[1:]):
            fa = max([j for j in allj if j <= a + 1e-6], default=a)
            fb = min([j for j in allj if j >= bb - 1e-6], default=bb)
            blocks.append([a, bb, fa, fb])
        # no sliver blocks on the free sides: merge them into their neighbour (the nominal block extent stays that of the grid)
        if fr.free_lo and len(blocks) > 1 and blocks[0][1] - lo - ind < FREE_MIN:
            blocks[1][0], blocks[1][2] = lo, blocks[1][2]
            del blocks[0]
        if fr.free_hi and len(blocks) > 1 and hi - ind - blocks[-1][0] < FREE_MIN:
            blocks[-2][1], blocks[-2][3] = hi, blocks[-2][3]
            del blocks[-1]
        for a, bb, fa, fb in blocks:
            joint_lo = any(abs(j - lo) < 1e-6 for j in allj)
            joint_hi = any(abs(j - hi) < 1e-6 for j in allj)
            seam_l = abs(a - lo) < 1e-6 and fr.seam_lo and not joint_lo
            seam_r = abs(bb - hi) < 1e-6 and fr.seam_hi and not joint_hi
            fre_l = abs(a - lo) < 1e-6 and fr.free_lo
            fre_r = abs(bb - hi) < 1e-6 and fr.free_hi
            straddle = seam_l or seam_r
            sd = rowseed(i) if straddle else seed + i * 7 + int((a + 3) * 100)
            r = random.Random(sd)
            vary = (r.random() - 0.5) * 0.16
            xa = a + (ind if fre_l else 0.0)
            xb = bb - (ind if fre_r else 0.0)
            moss = max(0.0, 1.0 - i / 5.0) * (0.3 + 0.35 * r.random())
            col = block_color(base, z0, z1, Y_M, Y_S, wet, moss, vary, streaks if not straddle else (), 0.7 if (fre_l or fre_r) else 0.45)
            pad(b, xa, xb, z0, z1, Y_M, Y_S - 0.012 * r.random(), col, 0, c=0.045, open_l=seam_l, open_r=seam_r, round_l=fre_l,
                round_r=fre_r, full=(fa, fb), puff=0.04 + 0.02 * r.random(), wobble=0.01, seed=sd, round_c=0.15)
        placed.append((z0, z1, rtype, lo, hi))
        z = z1
    return placed


def mortar(b, fr):
    rows = []
    z = -0.4
    while z > BOTTOM + 0.01:
        x0 = fr.lo + (indent(z) if fr.free_lo else 0.0)
        x1 = fr.hi - (indent(z) if fr.free_hi else 0.0)
        rows.append([(x0, Y_M, z), (x1, Y_M, z)])
        z -= 0.8
    x0 = fr.lo + (indent(BOTTOM) if fr.free_lo else 0.0)
    x1 = fr.hi - (indent(BOTTOM) if fr.free_hi else 0.0)
    rows.append([(x0, Y_M, BOTTOM), (x1, Y_M, BOTTOM)])
    b.grid(rows, lambda p, n: shade(mixc(P['mortar'], P['wet'], max(0.0, -p.z / 6.0)), 0.7), 0, smooth=False, hint=Vector((0, -1, 0)))


def lip(b, fr, seed, variant_amp=1.0):
    r = random.Random(seed + 5)
    f = 2 + r.randint(0, 1)
    ph = r.random() * TAU
    amp = (0.07 + 0.07 * r.random()) * variant_amp
    n = int(round((fr.hi - fr.lo) * 20))
    xs = [fr.lo + (fr.hi - fr.lo) * k / n for k in range(n + 1)]

    def zb(x):
        xm = x - fr.offset
        base = 0.30 + 0.05 * (0.5 - 0.5 * math.cos(4 * math.pi * xm))
        w = fr.seam_window(x)
        drip = max(0.0, math.sin(TAU * f * x + ph)) ** 2
        z = base + amp * w * drip
        if fr.free_lo and x < fr.lo + 0.2:
            z += 0.12 * (1 - smoothstep(0.0, 0.2, x - fr.lo))
        if fr.free_hi and x > fr.hi - 0.2:
            z += 0.12 * (1 - smoothstep(0.0, 0.2, fr.hi - x))
        return -z

    prof = [(0.0, 0.20), (0.14, 0.30), (0.38, 0.34), (0.7, 0.31), (1.0, 0.23)]
    R = 0.16

    def roundf(x):
        d = 9.0
        if fr.free_lo:
            d = min(d, x - fr.lo)
        if fr.free_hi:
            d = min(d, fr.hi - x)
        if d >= R:
            return 1.0
        t = max(0.0, d / R)
        return math.sqrt(max(0.0, 1 - (1 - t) ** 2))

    rows = []
    for s_, bulge in prof:
        rows.append([(x, Y_M - bulge * roundf(x), zb(x) * s_) for x in xs])

    def col(p, n):
        s_ = max(0.0, min(1.0, -p.z / max(1e-6, -zb(p.x))))
        c = ramp([(0.0, P['moss_hi']), (0.25, P['moss_hi']), (0.55, P['moss']), (1.0, P['moss_lo'])], s_)
        c = mixc(c, hx('#d6ffe6'), max(0.0, s_ - 0.85) * 1.2)
        c = mixc(c, P['patina_hi'], vnoise(p.x * 14 + 3, 0, 0, seed) * 0.25 * fr.seam_window(p.x, 0.1))
        return c
    b.grid(rows, col, 2, smooth=True, hint=Vector((0, -1, 0)))
    for sx, on in ((fr.lo, fr.free_lo), (fr.hi, fr.free_hi)):
        if on:
            sign = 1 if sx == fr.lo else -1
            b.sphere((sx + sign * 0.13, Y_M - 0.08, -0.22), (0.14, 0.2, 0.2), col, 2, seg=8, rings=5)


def end_wall(b, fr):
    """The cliff end: a stone strip that slopes from the indented face back toward the rear plane (no black gap at the ends)."""
    for side, on in ((-1, fr.free_lo), (1, fr.free_hi)):
        if not on:
            continue
        zs = [-0.3, -0.64, -1.1, -1.7, -2.4, -3.1, -3.8, -4.5, -5.2, BOTTOM]
        edge = fr.lo if side < 0 else fr.hi
        rows = []
        for z in zs:
            xi = edge - side * 0.0 + side * 0.0
            xin = edge + (indent(z) if side < 0 else -indent(z))
            rows.append([(edge, -1.0, z), (xin, Y_M, z)])
        hint = Vector((side, -1.0, 0.0))

        def col(p, n, zs=zs):
            t = max(0.0, min(1.0, -p.z / 6.0))
            c = shade(ramp(P['stone'], t), 0.62)
            return mixc(c, P['moss_lo'], max(0.0, 1 - (-p.z) / 0.8) * 0.7)
        b.grid(rows, col, 0, smooth=True, hint=hint)


def shell(b, fr):
    x0, x1 = fr.lo, fr.hi
    b.poly([(x0, -2.06, 0), (x1, -2.06, 0), (x1, 0, 0), (x0, 0, 0)], lambda p, n: shade(P['moss_lo'], 0.5), 2, smooth=False, hint=Vector((0, 0, 1)))
    b.poly([(x0, 0, 0), (x1, 0, 0), (x1, 0, BOTTOM), (x0, 0, BOTTOM)], lambda p, n: shade(P['wet'], 0.6), 0, smooth=False, hint=Vector((0, 1, 0)))
    b.poly([(x0, Y_M, BOTTOM), (x1, Y_M, BOTTOM), (x1, 0, BOTTOM), (x0, 0, BOTTOM)], lambda p, n: shade(P['wet'], 0.6), 0, smooth=False, hint=Vector((0, 0, -1)))


def barnacles(b, x, z, rng, count=5, scale=1.0, y=Y_S):
    for k in range(count):
        px = x + (rng.random() - 0.5) * 0.16 * scale
        pz = z + (rng.random() - 0.5) * 0.13 * scale
        r0 = (0.035 + 0.03 * rng.random()) * scale
        ln = r0 * (1.3 + rng.random())
        pick = rng.random()
        c = P['cream'] if pick < 0.5 else (P['coral'] if pick < 0.8 else P['teal'])
        d = Vector((rng.uniform(-0.3, 0.3), -1, rng.uniform(-0.2, 0.3)))
        b.cone((px, y + 0.01, pz), d, r0, r0 * 0.4, ln, lambda p, n, c=c: shade(mixc(c, hx('#ffffff'), max(0, -n.y) * 0.2), 0.65 + 0.4 * max(0, -n.y)), 3,
               sides=5, smooth=False, cap0=False)


def coral_fan(b, x, z, rng, scale=1.0, y=Y_S):
    c0 = rng.choice([P['coral'], P['coral2']])
    for k in range(3):
        ang = (k - 1) * 0.6 + rng.uniform(-0.12, 0.12)
        ln = (0.24 + rng.random() * 0.1) * scale
        pts = [(x, y, z), (x + math.sin(ang) * ln * 0.5, y - 0.05 * scale, z + math.cos(ang) * ln * 0.55), (x + math.sin(ang) * ln, y - 0.08 * scale, z + math.cos(ang) * ln)]
        b.tube(pts, [0.026 * scale, 0.02 * scale, 0.01 * scale], lambda p, n, c0=c0: shade(mixc(c0, hx('#fff0d8'), max(0, p.z - z) * 2.0), 0.75 + 0.35 * max(0, -n.y)), 3, sides=5, segs_per=1, cap0=False)


def plate(b, x, zc, w, h, rng, y=Y_S):
    z0, z1 = zc + h / 2, zc - h / 2

    def col(p, n):
        k = (p.z - z1) / (z0 - z1)
        c = ramp([(0, P['patina_lo']), (0.5, P['patina']), (1, P['patina_hi'])], k)
        return shade(c, 0.55 + 0.45 * max(0.0, min(1.0, (p.y - y) / -0.05 + 0.2)))
    pad(b, x - w / 2, x + w / 2, z0, z1, y + 0.005, y - 0.05, col, 1, c=0.03)
    for dx in (-1, 1):
        for dz in (-1, 1):
            rivet(b, x + dx * (w / 2 - 0.05), y - 0.05, zc + dz * (h / 2 - 0.045), 0.035)


def porthole(b, x, z, y=Y_S, r=0.2):
    rim = lambda p, n: mixc(P['copper'], P['copper_hi'], max(0, -n.y) * 0.9 + (0.25 if math.hypot(p.x - x, p.z - z) > r * 0.9 else 0.0))
    b.cone((x, y + 0.01, z), (0, -1, 0), r * 1.12, r * 1.0, 0.07, rim, 1, sides=14, smooth=True, cap0=False, cap1=True)
    glass = lambda p, n: mixc(hx('#7ff0e0'), hx('#1d7f94'), max(0.0, min(1.0, (z + r * 0.7 - p.z) / (r * 1.2) + (p.x - x) / r * 0.2)))
    b.cone((x, y - 0.055, z), (0, -1, 0), r * 0.74, r * 0.66, 0.03, glass, 2, sides=14, smooth=True, cap0=False, cap1=True)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        rivet(b, x + math.cos(a) * r * 0.9, y - 0.06, z + math.sin(a) * r * 0.9, 0.03)


def downpipe(b, x, z0, z1, y=Y_S):
    pipe = lambda p, n: mixc(P['copper'], P['patina'], smoothstep(z0 - 0.4, z1, p.z * 1.0) if False else max(0.0, min(1.0, (z0 - p.z) / (z0 - z1))) * 0.6) if max(0, -n.y) >= 0 else P['copper']
    b.cone((x, y - 0.035, z0), (0, 0, -1), 0.052, 0.052, z0 - z1, lambda p, n: shade(mixc(P['copper'], P['patina'], max(0.0, min(1.0, (z0 - p.z) / (z0 - z1))) * 0.7), 0.7 + 0.45 * max(0, -n.y) + 0.2 * max(0, -n.x)), 1, sides=8, smooth=True, cap0=False, cap1=True)
    zz = z0 - 0.15
    while zz > z1 + 0.1:
        b.cone((x, y - 0.035, zz), (0, 0, -1), 0.082, 0.08, 0.06, lambda p, n: mixc(P['copper_hi'], P['patina'], 0.3), 1, sides=8, smooth=True, cap0=True, cap1=True)
        zz -= 0.55
    b.cone((x, y - 0.035, z1 + 0.05), (0, -0.7, -0.7), 0.052, 0.07, 0.14, lambda p, n: shade(P['patina_lo'], 1.0 + 0.3 * max(0, -n.y)), 1, sides=8, smooth=True, cap0=False, cap1=True)


def rope_floats(b, x0, x1, z, sag, rng, y=Y_S):
    pts = [(x0 + (x1 - x0) * t, y - 0.045, z - sag * math.sin(math.pi * t) - 0.06 * t) for t in (0, 0.25, 0.5, 0.75, 1.0)]
    b.tube(pts, [0.013] * 5, lambda p, n: shade(P['cream'], 0.8 + 0.3 * max(0, -n.y)), 0, sides=4, segs_per=1, cap0=False, cap1=False)
    for t, c in ((0.2, P['coral']), (0.5, P['cream']), (0.8, P['coral'])):
        px = x0 + (x1 - x0) * t
        pz = z - sag * math.sin(math.pi * t) - 0.06 * t
        b.sphere((px, y - 0.075, pz - 0.055), (0.075, 0.075, 0.09), lambda p, n, c=c: shade(c, 0.75 + 0.4 * max(0, -n.y) + 0.2 * max(0, n.z)), 3, seg=6, rings=3)


def hang_details(b, fr, rng, count=4):
    placed = []
    for k in range(count):
        for _ in range(20):
            x = rng.uniform(fr.lo + 0.12, fr.hi - 0.12)
            if fr.free_lo:
                x = max(x, fr.lo + 0.3)
            if fr.free_hi:
                x = min(x, fr.hi - 0.3)
            if all(abs(x - q) > 0.14 for q in placed):
                placed.append(x)
                break
        else:
            continue
        x = placed[-1]
        ln = 0.2 + rng.random() * 0.2
        r0 = 0.055 + rng.random() * 0.035
        zb = BOTTOM + 0.03
        yy = Y_S + 0.02 + rng.uniform(-0.01, 0.01)
        tipc = rng.random() < 0.6
        wetc = lambda p, n, tipc=tipc: mixc(mixc(P['wet'], P['teal'], max(0.0, 1 - (BOTTOM - p.z) / 0.5) * 0.55 + max(0, -n.y) * 0.1), P['coral'], 0.7 if (tipc and p.z < BOTTOM - ln * 0.8) else 0.0)
        b.cone((x, yy, zb), (rng.uniform(-0.1, 0.1), -0.08, -1), r0, r0 * 0.12, ln, wetc, 0, sides=6, smooth=True, cap0=False, bulge=0.012)


def ground_piece(name, kind, variant_seed, feature=None, plates=1, bn=2, fans=1, hangs=4):
    fr = Frame(kind)
    b = Build(name, [M_STONE, M_COPPER, M_MOSS, M_CORAL])
    rng = random.Random(variant_seed)
    streaks = []
    if feature == 'pipe':
        streaks.append((0.2, 0.09, -0.62, -3.6, P['patina'], 0.45))
    placed = build_rows(b, fr, variant_seed, streaks)
    mortar(b, fr)
    lip(b, fr, variant_seed)
    end_wall(b, fr)
    shell(b, fr)
    usable = [p for p in placed if p[2] != 'band']
    if kind == 'mid':
        if feature == 'porthole':
            porthole(b, 0.02, -3.05)
        elif feature == 'pipe':
            downpipe(b, 0.2, -0.62, -3.6)
        elif feature == 'rope':
            rope_floats(b, -0.38, 0.38, -2.35, 0.14, rng)
    for _ in range(plates):
        p = rng.choice(usable[0:4] + usable[7:10])
        x = rng.choice([-1, 1]) * rng.uniform(0.2, 0.34) if kind == 'mid' else (fr.lo + 0.4 if kind == 'endL' else fr.hi - 0.4)
        if feature == 'pipe' and abs(x - 0.2) < 0.2:
            x = -0.3
        plate(b, x, (p[0] + p[1]) / 2, 0.28, min(0.2, (p[0] - p[1]) - 0.12), rng)
    for _ in range(bn):
        p = rng.choice(usable[-6:])
        barnacles(b, rng.uniform(fr.lo + 0.2, fr.hi - 0.2), (p[0] + p[1]) / 2, rng, rng.randint(4, 6), 1.2)
    for _ in range(fans):
        p = rng.choice(usable[-5:])
        coral_fan(b, rng.uniform(fr.lo + 0.22, fr.hi - 0.22), (p[0] + p[1]) / 2 - 0.08, rng, 1.0)
    hang_details(b, fr, rng, hangs)
    return b.to_object(name), fr


# ----------------------------------------------------------------------------------------------------------------------
# ledges: copper-and-wood piers
# ----------------------------------------------------------------------------------------------------------------------
def ledge_piece(name, kind, variant, seed):
    fr = Frame(kind)
    b = Build(name, [M_WOOD, M_COPPER, M_CORAL, M_MOSS])
    rng = random.Random(seed)
    x0, x1 = fr.lo, fr.hi
    YF = -2.0
    bcol = lambda base: (lambda p, n: shade(mixc(base, P['wood_hi'], max(0.0, (p.z + 0.12) * 6)), 0.6 + 0.5 * max(0.0, min(1.0, 1 + p.z / 0.2 * 0.6))))
    k0 = math.floor((x0 - fr.offset + 0.5) / 0.25) - 1
    planks = []
    for k in range(k0, k0 + 8):
        a = fr.offset - 0.5 + 0.25 * k
        lo_, hi_ = max(a, x0), min(a + 0.25, x1)
        if hi_ - lo_ >= 0.1:
            planks.append((lo_, hi_))
    for lo_, hi_ in planks:
        pr = random.Random(seed * 13 + int((lo_ - fr.offset + 5) * 100))
        w = hi_ - lo_ - 0.012
        cx = (lo_ + hi_) / 2
        prot = pr.uniform(0.0, 0.05)
        base = mixc(P['wood'], P['wood_hi'], pr.random() * 0.6)
        b.box((cx, YF + 0.12 - prot, -0.10), (w, 0.30, 0.20), bcol(shade(base, pr.uniform(0.9, 1.1))), 0, smooth=True, bevel=0.028)

    def strap(p, n):
        k = (p.z + 0.30) / 0.10
        c = ramp([(0, P['patina_lo']), (0.5, P['patina']), (1, P['patina_hi'])], max(0, min(1, k)))
        return shade(c, 0.6 + 0.4 * max(0.0, min(1.0, (p.y + 1.9) / -0.14)))
    pad(b, x0, x1, -0.19, -0.30, -1.90, YF + 0.0, strap, 1, c=0.03, open_l=not fr.free_lo, open_r=not fr.free_hi, round_l=fr.free_lo, round_r=fr.free_hi, round_c=0.1)
    for rx in rivet_positions(x0, x1, fr.offset):
        rivet(b, rx, YF - 0.002, -0.245, 0.04)

    def beam(p, n):
        k = (p.z + 0.40) / 0.10
        return shade(mixc(P['wood_lo'], P['wood'], max(0, min(1, k)) * 0.8), 0.55 + 0.45 * max(0.0, min(1.0, (p.y + 1.88) / -0.1)))
    pad(b, x0, x1, -0.30, -0.40, -1.88, YF + 0.02, beam, 0, c=0.03, open_l=not fr.free_lo, open_r=not fr.free_hi, round_l=fr.free_lo, round_r=fr.free_hi, round_c=0.1)
    if variant == 'A':
        depth = lambda x: 0.50 * math.cos(math.pi * (x - fr.offset)) ** 2
    else:
        depth = lambda x: 0.34 * abs(math.sin(2 * math.pi * (x - fr.offset))) ** 0.9
    taper = lambda x: 1.0
    if fr.free_lo:
        taper = lambda x, f=fr: smoothstep(0.0, 0.28, x - f.lo) ** 0.6 if x < f.lo + 0.28 else 1.0
    if fr.free_hi:
        taper = lambda x, f=fr: smoothstep(0.0, 0.28, f.hi - x) ** 0.6 if x > f.hi - 0.28 else 1.0
    n = int(round((x1 - x0) * 14))
    ring_rows = []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        d = depth(x) * taper(x)
        ring_rows.append([(x, -1.54 - 0.44 * math.cos(th), -0.40 - d * math.sin(th)) for th in [math.pi * t / 6 for t in range(7)]])

    def keel(p, n):
        k = max(0.0, min(1.0, (-p.z - 0.40) / 0.52))
        c = ramp([(0, P['wood_lo']), (0.5, hx('#74503f')), (1.0, hx('#2c5557'))], k)
        c = mixc(c, P['teal'], max(0, k - 0.65) * 0.5)
        return shade(c, 0.7 + 0.35 * max(0.0, -n.y))
    b.grid([[r[j] for r in ring_rows] for j in range(7)], keel, 0, smooth=True, hint=Vector((0, 0, -1)))
    b.poly([(x0, -2.0, 0), (x1, -2.0, 0), (x1, 0, 0), (x0, 0, 0)], lambda p, n: shade(P['wood_hi'], 0.9), 0, smooth=False, hint=Vector((0, 0, 1)))
    b.poly([(x0, 0, 0), (x1, 0, 0), (x1, 0, -0.4), (x0, 0, -0.4)], lambda p, n: shade(P['wood_lo'], 0.6), 0, smooth=False, hint=Vector((0, 1, 0)))
    if variant == 'A':
        cx = 0.0 if kind == 'mid' else (fr.lo + 0.3 if kind == 'endL' else fr.hi - 0.3)
        barnacles(b, cx - 0.03, -0.80, rng, 5, 1.1, y=-1.99)
        coral_fan(b, cx + (0.13 if kind == 'mid' else -0.02), -0.86, rng, 1.0, y=-2.0)
        if kind == 'mid':
            b.tube([(0.34, -2.02, -0.40), (0.35, -2.05, -0.58), (0.34, -2.05, -0.72)], [0.013] * 3, lambda p, n: P['cream'], 0, sides=4, segs_per=1, cap0=False, cap1=False)
            b.sphere((0.34, -2.05, -0.83), (0.09, 0.09, 0.1), lambda p, n: shade(P['coral'], 0.85 + 0.3 * max(0, -n.y)), 2, seg=7, rings=4)
    else:
        for cx in ((-0.25, 0.25) if kind == 'mid' else ((fr.lo + 0.3,) if kind == 'endL' else (fr.hi - 0.3,))):
            barnacles(b, cx, -0.62, rng, 4, 1.0, y=-1.99)
        coral_fan(b, rng.uniform(-0.1, 0.1) if kind == 'mid' else 0.0, -0.46, rng, 0.9, y=-2.02)
    return b.to_object(name), fr


def build_terrain():
    mids = {}
    feats = {'GroundMid_A': 'porthole', 'GroundMid_B': 'pipe', 'GroundMid_C': 'rope'}
    for nm, sd in (('GroundMid_A', 11), ('GroundMid_B', 23), ('GroundMid_C', 37)):
        mids[nm], fr = ground_piece(nm, 'mid', sd, feature=feats[nm], plates=1 if nm == 'GroundMid_C' else 0, bn=2, fans=1, hangs=4)
    eL, frl = ground_piece('GroundEndL', 'endL', 51, plates=0, bn=1, fans=1, hangs=2)
    eR, frr = ground_piece('GroundEndR', 'endR', 67, plates=0, bn=1, fans=1, hangs=2)
    lm = {}
    lm['LedgeMid_A'], fa = ledge_piece('LedgeMid_A', 'mid', 'A', 101)
    lm['LedgeMid_B'], fb = ledge_piece('LedgeMid_B', 'mid', 'B', 117)
    leL, fl = ledge_piece('LedgeEndL', 'endL', 'A', 131)
    leR, fr_ = ledge_piece('LedgeEndR', 'endR', 'B', 149)
    for nm, o in mids.items():
        finish_tile(o, Frame('mid'), [], rays=14)
    finish_tile(eL, frl, [(mids['GroundMid_B'], (0.8, 0, 0))], rays=14)
    finish_tile(eR, frr, [(mids['GroundMid_C'], (-0.8, 0, 0))], rays=14)
    for nm, o in lm.items():
        finish_tile(o, Frame('mid'), [], rays=14, distance=0.35, strength=0.7)
    finish_tile(leL, fl, [(lm['LedgeMid_B'], (0.8, 0, 0))], rays=14, distance=0.35, strength=0.7)
    finish_tile(leR, fr_, [(lm['LedgeMid_A'], (-0.8, 0, 0))], rays=14, distance=0.35, strength=0.7)
    out = dict(mids)
    out.update({'GroundEndL': eL, 'GroundEndR': eR})
    out.update(lm)
    out.update({'LedgeEndL': leL, 'LedgeEndR': leR})
    unify_seams(seam_items({'GroundMid_A': (mids['GroundMid_A'], 'mid'), 'GroundMid_B': (mids['GroundMid_B'], 'mid'), 'GroundMid_C': (mids['GroundMid_C'], 'mid'),
                            'GroundEndL': (eL, 'endL'), 'GroundEndR': (eR, 'endR')}))
    unify_seams(seam_items({'LedgeMid_A': (lm['LedgeMid_A'], 'mid'), 'LedgeMid_B': (lm['LedgeMid_B'], 'mid'), 'LedgeEndL': (leL, 'endL'), 'LedgeEndR': (leR, 'endR')}))
    for nm, o in out.items():
        nodes[nm] = o
        ALL_TOP.append(o)
    notes = {
        'GroundMid_A': 'tileable 1.0 m module (porthole), top flat at Z=0 (game y=0), 6.5 m deep mass; lip/trim/joints identical at both seams',
        'GroundMid_B': 'tileable 1.0 m module (copper downpipe), same seams as A/C', 'GroundMid_C': 'tileable 1.0 m module (rope + floats), same seams as A/B',
        'GroundEndL': '0.6 m rounded cliff end; free side at local x=-0.3, seam (joins a GroundMid left edge) at x=+0.3',
        'GroundEndR': '0.6 m rounded cliff end; free side at local x=+0.3, seam (joins a GroundMid right edge) at x=-0.3',
        'LedgeMid_A': 'tileable 1.0 m pier, 0.38 m slab, keel down to 0.9 m at x=0', 'LedgeMid_B': 'tileable 1.0 m pier, two keels at x=+-0.25',
        'LedgeEndL': '0.6 m pier end, free side at x=-0.3', 'LedgeEndR': '0.6 m pier end, free side at x=+0.3',
    }
    for nm, o in out.items():
        info[nm] = manifest_entry(o, 'top-centre: x centre, top surface z=0, back plane y=0 (front face at Y=-2 = game z+2)', notes[nm])


if 'terrain' in PARTS:
    build_terrain()

# ----------------------------------------------------------------------------------------------------------------------
# backdrop props
# ----------------------------------------------------------------------------------------------------------------------
def tone_fn(stops, z_lo, z_hi):
    return lambda z: ramp(stops, (z - z_lo) / (z_hi - z_lo))


AQ_TONE = tone_fn([(0.0, hx('#2f5f66')), (0.07, hx('#8a5a4c')), (0.2, hx('#d98a58')), (0.55, hx('#efb07a')), (1.0, hx('#fad6a0'))], 0.0, 14.0)
TW_TONE = tone_fn([(0.0, hx('#3c6a6e')), (0.08, hx('#a8604a')), (0.3, hx('#dc7c4e')), (0.7, hx('#f0a06a')), (1.0, hx('#fbc690'))], 0.0, 13.0)
WHEEL_TONE = tone_fn([(0.0, hx('#3c6a6e')), (0.1, hx('#a8604a')), (0.5, hx('#e0905a')), (1.0, hx('#f3c08a'))], -0.9, 8.0)


def prop_block_color(tone, z0, z1, ylo, yface, vary=0.0, moss=0.0, sand=0.0):
    hh = yface - ylo

    def f(p, n):
        k = (p.z - z1) / max(1e-6, z0 - z1)
        base = tone(p.z)
        if sand:
            base = mixc(base, P['sand'], sand)
        depth = max(0.0, min(1.0, (p.y - ylo) / hh)) if hh else 1.0
        c = shade(base, (0.86 + 0.26 * k) * (1 + vary))
        c = mixc(c, P['shadow'], (1 - k) * 0.1)
        c = shade(c, 0.5 + 0.5 * (depth ** 0.7))
        if moss:
            c = mixc(c, P['moss'], moss * max(0.0, k - 0.5) * 1.2)
        return c
    return f


def ashlar_row(b, xa, xb, z0, z1, ylo, yface, rng, wb, tone, ends=(None, None), c=0.05, puff=0.05, moss=0.0, sand=0.0, round_c=0.1, row_id=0):
    """Fill [xa, xb] of one course with blocks ~wb wide.  ends=(left, right): None free, 'open' = the block continues over the
    seam (its colour only depends on row_id so both halves match), 'groove' = chamfered joint."""
    width = xb - xa
    if width < 0.12:
        return
    n = max(1, int(round(width / wb)))
    ws = [rng.uniform(0.8, 1.25) for _ in range(n)]
    fixed = {}
    if n >= 2:
        if ends[0] == 'open':
            fixed[0] = wb * 0.5
        if ends[1] == 'open':
            fixed[n - 1] = wb * 0.5
    free = [i for i in range(n) if i not in fixed]
    rest = width - sum(fixed.values())
    sw = sum(ws[i] for i in free)
    for i in free:
        ws[i] = ws[i] * rest / sw
    for i, v in fixed.items():
        ws[i] = v
    x = xa
    for i, w in enumerate(ws):
        open_l = (i == 0 and ends[0] == 'open')
        open_r = (i == n - 1 and ends[1] == 'open')
        sd = (7000 + row_id) if (open_l or open_r) else rng.randint(0, 99999)
        r = random.Random(sd)
        col = prop_block_color(tone, z0, z1, ylo, yface, (r.random() - 0.5) * 0.16, moss * r.random(), sand)
        full = None
        if open_l:
            full = (x - w, x + w)
        elif open_r:
            full = (x, x + 2 * w)
        pad(b, x, x + w, z0, z1, ylo, yface - 0.01 * r.random(), col, 0, c=c, open_l=open_l, open_r=open_r, full=full,
            puff=puff * (0.7 + 0.6 * r.random()), wobble=0.012, seed=sd)
        x += w


def wedge(b, corners, y_base, y_face, k, col, mat=0):
    """Chamfered voussoir: corners = 4 (x, z) points; the front face is shrunk toward its centroid by k."""
    cen = (sum(p[0] for p in corners) / 4, sum(p[1] for p in corners) / 4)
    inner = [(cen[0] + (p[0] - cen[0]) * k, cen[1] + (p[1] - cen[1]) * k) for p in corners]
    base = [(p[0], y_base, p[1]) for p in corners]
    face = [(p[0], y_face, p[1]) for p in inner]
    b.grid([base + [base[0]], face + [face[0]]], col, mat, smooth=False, hint=lambda c: Vector((c.x - cen[0], 0, c.z - cen[1])))
    b.poly(face, col, mat, smooth=False, hint=Vector((0, -1, 0)))


def voussoirs(b, cx, cz, r, ring, n, y_base, y_face, rng, tone, keystone=True):
    da = math.pi / n
    for i in range(n):
        a0, a1 = math.pi - i * da, math.pi - (i + 1) * da
        key = keystone and i == n // 2
        ro = r + ring * (1.0 + (0.12 if i % 2 else 0.0)) + (0.12 if key else 0.0)
        corners = [(cx + r * math.cos(a0), cz + r * math.sin(a0)), (cx + ro * math.cos(a0), cz + ro * math.sin(a0)),
                   (cx + ro * math.cos(a1), cz + ro * math.sin(a1)), (cx + r * math.cos(a1), cz + r * math.sin(a1))]
        zc = cz + (r + ro) / 2 * math.sin((a0 + a1) / 2)
        vary = (rng.random() - 0.5) * 0.18
        base_c = tone(zc)
        col = lambda p, nn, key=key, vary=vary, base_c=base_c: shade(mixc(base_c, P['sand'], 0.45 if not key else 0.2), (0.82 + 0.35 * max(0.0, -nn.y)) * (1 + vary))
        wedge(b, corners, y_base, y_face - (0.07 if key else 0.0), 0.9, col)
        if key:
            b.cone(((corners[1][0] + corners[2][0]) / 2, y_face - 0.12, (corners[1][1] + corners[2][1]) / 2 - 0.2), (0, -1, 0), 0.19, 0.16, 0.06,
                   lambda p, nn: mixc(P['patina'], P['patina_hi'], max(0, -nn.y)), 1, sides=10, smooth=True, cap0=False)


def make_aqueduct():
    b = Build('Aqueduct_A', [M_STONE, M_COPPER, M_MOSS, M_WATER])
    rng = random.Random(404)
    YF, YM = -0.15, 0.0
    openings = [dict(cx=0.0, cz=5.4, r=3.0, ring=0.55, z0=0.0)] + [dict(cx=cx, cz=10.5, r=0.6, ring=0.3, z0=9.45) for cx in (-2.4, 0.0, 2.4)]

    def hw_at(o, z):
        if z < o['z0'] - 1e-6:
            return 0.0
        if z <= o['cz']:
            return o['r']
        dz = z - o['cz']
        rr = o['r'] + o['ring']
        return math.sqrt(max(0.0, rr * rr - dz * dz)) if dz < rr else 0.0

    def intervals(zb):
        free = [(-4.0, 4.0)]
        for o in openings:
            hw = hw_at(o, zb + 1e-4)
            if hw > 0:
                a, c = o['cx'] - hw, o['cx'] + hw
                nf = []
                for (x0, x1) in free:
                    if c <= x0 or a >= x1:
                        nf.append((x0, x1))
                    else:
                        if a > x0:
                            nf.append((x0, a))
                        if c < x1:
                            nf.append((c, x1))
                free = nf
        return free

    rows = []
    z = 0.0
    for h, nrows in ((5.4, 11), (3.6, 7)):
        for _ in range(nrows):
            rows.append((z, z + h / nrows, 'lower'))
            z += h / nrows
    rows.append((9.0, 9.45, 'band'))
    z = 9.45
    for h, nrows in ((1.05, 3), (1.8, 5)):
        for _ in range(nrows):
            rows.append((z, z + h / nrows, 'upper'))
            z += h / nrows
    cornice = (12.3, 13.0)
    for ri, (zb, zt, kind) in enumerate(rows):
        zmid = (zb + zt) / 2
        if kind == 'band':
            def bandcol(p, n, zb=zb, zt=zt):
                k = (p.z - zb) / (zt - zb)
                return shade(ramp([(0, P['patina_lo']), (0.5, P['patina']), (1, P['patina_hi'])], k), 0.55 + 0.45 * max(0.0, min(1.0, (p.y - YM) / (YF - 0.06 - YM))))
            pad(b, -4.0, 4.0, zt, zb, YM, YF - 0.06, bandcol, 1, c=0.05, open_l=True, open_r=True)
            for rx in [x * 0.5 + 0.25 for x in range(-8, 8)]:
                rivet(b, rx, YF - 0.06, (zb + zt) / 2, 0.08)
            continue
        parity = ri % 2
        for (xa, xb) in intervals(zb):
            ends = [None, None]
            if abs(xa + 4.0) < 1e-6:
                ends[0] = 'open' if parity == 0 else 'groove'
            if abs(xb - 4.0) < 1e-6:
                ends[1] = 'open' if parity == 0 else 'groove'
            b.poly([(xa, YM, zb), (xb, YM, zb), (xb, YM, zt), (xa, YM, zt)], lambda p, n: shade(P['mortar'], 0.7), 0, smooth=False, hint=Vector((0, -1, 0)))
            ashlar_row(b, xa, xb, zt, zb, YM, YF, rng, 0.95 if kind == 'lower' else 0.7, AQ_TONE, tuple(ends), c=0.05, puff=0.05,
                       moss=0.35 if zmid > 6 else 0.0, row_id=ri)
    for o in openings:
        n = 15 if o['r'] > 1 else 7
        voussoirs(b, o['cx'], o['cz'], o['r'], o['ring'], n, YM, YF, rng, AQ_TONE)
        ar = [math.pi - i * math.pi / 24 for i in range(25)]
        b.grid([[(o['cx'] + o['r'] * math.cos(a), YM + 0.01, o['cz'] + o['r'] * math.sin(a)) for a in ar],
                [(o['cx'] + (o['r'] + o['ring']) * math.cos(a), YM + 0.01, o['cz'] + (o['r'] + o['ring']) * math.sin(a)) for a in ar]],
               lambda p, n: shade(P['mortar'], 0.6), 0, smooth=False, hint=Vector((0, -1, 0)))

    def cornice_col(p, n):
        k = (p.z - cornice[0]) / (cornice[1] - cornice[0])
        return shade(mixc(AQ_TONE(p.z), P['sand'], 0.25), 0.7 + 0.3 * k + 0.2 * max(0, -n.y))
    pad(b, -4.0, 4.0, cornice[1], cornice[0], YM, YF - 0.28, cornice_col, 0, c=0.06, open_l=True, open_r=True)
    for cx_ in [x * 1.0 - 3.5 for x in range(0, 8)]:
        b.box((cx_, YF + 0.12, 12.1), (0.34, 0.5, 0.45), lambda p, n: shade(mixc(P['sand'], hx('#d88c5c'), 0.4), 0.8 + 0.3 * max(0, -n.y)), 0, smooth=True, bevel=0.05)
    for k_, (z0_, z1_) in enumerate(((13.0, 13.5), (13.5, 14.0))):
        ashlar_row(b, -4.0, 4.0, z1_, z0_, YM, YF - 0.06, rng, 0.9, AQ_TONE, ('open', 'open') if k_ == 0 else ('groove', 'groove'), c=0.05, puff=0.04, sand=0.3, row_id=90 + k_)
    for sx in (-2.4, 2.4):
        b.cone((sx, YF - 0.3, 12.65), (0, -1, -0.15), 0.2, 0.15, 0.4, lambda p, n: mixc(P['copper'], P['patina'], 0.35 + 0.3 * max(0, -n.y)), 1, sides=8, smooth=True, cap0=False)
        top, bot = 12.5, 9.9
        rows_w = []
        for j in range(7):
            t = j / 6
            zz = top - (top - bot) * t
            half = 0.12 + 0.05 * t
            rows_w.append([(sx - half, YF - 0.34 - 0.1 * t, zz), (sx + half, YF - 0.34 - 0.1 * t, zz)])
        b.grid(rows_w, lambda p, n: (0.62, 0.98, 0.93, 0.7 * (1 - 0.8 * max(0.0, (12.5 - p.z) / 2.6) ** 2) + 0.05), 3, smooth=False, hint=Vector((0, -1, 0)))
    return b.to_object('Aqueduct_A')


def make_wheel(name, R, depth, seed, flume=2.0):
    rng = random.Random(seed)
    hub_z = R - 0.6
    rb_ = Build(name, [M_WOOD, M_COPPER, M_STONE, M_WATER, M_MOSS])
    YB = depth / 2 + 0.55
    bx = 1.45
    zt = hub_z + 1.35
    rows = int((zt + 0.9) / 0.55)
    for i in range(rows):
        z0_, z1_ = -0.9 + i * (zt + 0.9) / rows, -0.9 + (i + 1) * (zt + 0.9) / rows
        taper = 0.12 * (1 - (z0_ + 0.9) / (zt + 0.9))
        ashlar_row(rb_, -bx - taper, bx + taper, z1_, z0_, YB + 0.18, YB, rng, 0.8, WHEEL_TONE, (None, None), c=0.045, puff=0.05, moss=0.3 if i < 4 else 0.0, row_id=i)
    rb_.poly([(-bx - 0.1, YB + 0.18, -0.9), (bx + 0.1, YB + 0.18, -0.9), (bx + 0.1, YB + 0.18, zt), (-bx - 0.1, YB + 0.18, zt)], lambda p, n: shade(P['mortar'], 0.6), 2, smooth=False, hint=Vector((0, -1, 0)))
    rb_.prism([(-bx - 0.25, zt), (bx + 0.25, zt), (bx + 0.25, zt + 0.28), (-bx - 0.25, zt + 0.28)], YB - 0.05, YB + 0.7,
              lambda p, n: mixc(P['copper'], P['patina'], 0.45 + 0.3 * (p.z - zt) / 0.28), 1, smooth=False)
    rb_.box((0, YB - 0.3, hub_z), (1.0, 0.7, 1.0), lambda p, n: shade(mixc(P['wood'], P['wood_lo'], 0.4), 0.8 + 0.3 * max(0, -n.y)), 0, smooth=True, bevel=0.1)
    for sx in (-1, 1):
        rb_.blob((sx * (bx + 0.5), YB - 0.2, -0.3), (0.9, 0.7, 0.8), lambda p, n: mixc(mixc(P['wet'], P['teal'], 0.4), P['moss'], max(0.0, p.z + 0.2) * 0.9), 2, seed=seed + sx, amp=0.18, subdiv=1, smooth=True)
    # flume
    fx0, fx1 = -(R + flume), -R * 0.12
    fz0, fz1 = hub_z + R + 1.6, hub_z + R + 0.55
    L = math.hypot(fx1 - fx0, fz1 - fz0)
    ang = math.atan2(fz1 - fz0, fx1 - fx0)
    pl = lambda p, n: shade(mixc(P['wood_lo'], P['wood_hi'], 0.45 + 0.5 * max(0, -n.y)), 0.75 + 0.3 * max(0, n.z))
    cxm, czm = (fx0 + fx1) / 2, (fz0 + fz1) / 2
    rb_.box((cxm, -0.55, czm - 0.1), (L, 1.2, 0.18), pl, 0, smooth=True, rot=(0, -ang, 0), bevel=0.03)
    rb_.box((cxm, -1.12, czm + 0.2), (L, 0.14, 0.7), pl, 0, smooth=True, rot=(0, -ang, 0), bevel=0.03)
    for t in (0.18, 0.65):
        px = fx0 + (fx1 - fx0) * t
        pz = fz0 + (fz1 - fz0) * t - 0.2
        hh = pz + 0.5
        for dy in (-0.15, -0.95):
            rb_.box((px, dy, pz - hh / 2), (0.42, 0.42, hh), lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.5 + 0.3 * (p.z / max(1.0, pz))), 0.8 + 0.3 * max(0, -n.y)), 0, smooth=True, bevel=0.05)
            rb_.box((px, dy - 0.05, 0.5), (0.5, 0.5, 0.35), lambda p, n: mixc(P['wet'], P['teal'], 0.3), 2, smooth=True, bevel=0.05)
        rb_.box((px, -0.55, pz - hh * 0.55), (0.3, 1.0, 0.26), pl, 0, smooth=True, bevel=0.03)
        rb_.box((px, -1.2, pz - hh * 0.45), (0.2, 0.1, hh * 0.8), pl, 0, smooth=True, bevel=0.02, rot=(0, 0.45 if t < 0.5 else -0.45, 0))
        rb_.box((px, -1.12, pz + 0.55), (0.9, 0.16, 0.2), lambda p, n: mixc(P['patina'], P['patina_hi'], 0.3), 1, smooth=True, bevel=0.03)
    rows_w = []
    for j in range(8):
        t = j / 7
        zz = fz1 - 0.12 - 1.5 * t
        half = 0.3 - 0.1 * t
        xx = fx1 + 0.05 * t
        rows_w.append([(xx - half, -1.1 - 0.03 * t, zz), (xx, -1.1 - 0.05 * t, zz), (xx + half, -1.1 - 0.03 * t, zz)])
    rb_.grid(rows_w, lambda p, n: (0.42 + 0.3 * (1 - abs(p.x - fx1) / 0.3), 0.9, 0.86, 0.5 * (1 - 0.85 * max(0.0, (fz1 - 0.12 - p.z) / 1.5) ** 1.5) * (0.55 + 0.45 * (1 - abs(p.x - fx1) / 0.32))), 3, smooth=False, hint=Vector((0, -1, 0)))
    root = rb_.to_object(name)
    # rotor
    rb = Build(name + '_Rotor', [M_WOOD, M_COPPER, M_STONE, M_WATER, M_MOSS])
    y0, y1 = -depth / 2, depth / 2
    rim_w = 0.5
    seg = 12
    for plane, (ya, yb) in enumerate(((y0, y0 + 0.34), (y1 - 0.34, y1))):
        for s_ in range(seg):
            a0, a1 = TAU * s_ / seg, TAU * (s_ + 1) / seg
            tone = 0.88 + 0.16 * ((s_ * 7) % 5) / 4
            rb.annulus(R, R - rim_w, ya, yb, a0, a1, 3,
                       (lambda tn: (lambda p, n: shade(mixc(P['wood_lo'], P['wood_hi'], 0.35 + 0.5 * max(0, -n.y) + 0.12 * (math.hypot(p.x, p.z) - R + rim_w) / rim_w), tn)))(tone), 0, smooth=False)
        rb.annulus(R * 0.55 + 0.1, R * 0.55 - 0.1, ya + 0.04, yb - 0.04, 0, TAU, 24, lambda p, n: mixc(hx('#b86a3c'), P['copper'], 0.3 + 0.5 * max(0, -n.y)), 1, smooth=False)
    # shroud: wide wooden boards (16 bucket cells) on both faces, with dark slits between them, and copper plates over the rim joints
    for yy_a, yy_b in ((y0 - 0.1, y0 + 0.04), (y1 - 0.04, y1 + 0.1)):
        for k in range(16):
            a0 = TAU * k / 16 + 0.03
            a1 = TAU * (k + 1) / 16 - 0.03
            tn = 0.9 + 0.14 * ((k * 5) % 3) / 2
            rb.annulus(R - 0.5, R - 1.55, yy_a, yy_b, a0, a1, 2,
                       (lambda tn: (lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.5 + 0.3 * max(0, -n.y) + 0.5 * (math.hypot(p.x, p.z) - (R - 1.55)) / 1.05 * 0.3), tn)))(tn), 0, smooth=False)
    for k in range(12):
        a = TAU * k / 12
        rb.annulus(R + 0.03, R - 0.52, y0 - 0.14, y0 + 0.4, a - 0.045, a + 0.045, 1, lambda p, n: mixc(P['patina'], P['patina_hi'], 0.25 + 0.5 * max(0, -n.y)), 1, smooth=False)
        rivet(rb, (R - 0.26) * math.cos(a), y0 - 0.15, (R - 0.26) * math.sin(a), 0.06)
    spokes = 12
    for plane, (ya, yb) in enumerate(((y0 + 0.08, y0 + 0.26), (y1 - 0.26, y1 - 0.08))):
        for k in range(spokes):
            a = TAU * k / spokes
            ux, uz = math.cos(a), math.sin(a)
            nx, nz = -uz, ux
            r0, r1 = 0.8, R - rim_w + 0.15
            w0, w1 = 0.2, 0.13
            poly = [(ux * r0 + nx * w0, uz * r0 + nz * w0), (ux * r1 + nx * w1, uz * r1 + nz * w1), (ux * r1 - nx * w1, uz * r1 - nz * w1), (ux * r0 - nx * w0, uz * r0 - nz * w0)]
            rb.prism(poly, ya, yb, lambda p, n: shade(mixc(P['wood_lo'], P['wood_hi'], 0.4 + 0.45 * max(0, -n.y)), 0.85 + 0.2 * (1 - math.hypot(p.x, p.z) / R)), 0, smooth=False)
    nb = 16
    for k in range(nb):
        a = TAU * (k + 0.5) / nb
        ri, ro = R - rim_w - 0.95, R - 0.05
        pa = (ri * math.cos(a), ri * math.sin(a))
        pb = (ro * math.cos(a + 0.14), ro * math.sin(a + 0.14))
        d = (pb[0] - pa[0], pb[1] - pa[1])
        dl = math.hypot(*d)
        nx, nz = -d[1] / dl, d[0] / dl
        t = 0.1
        poly = [(pa[0] + nx * t, pa[1] + nz * t), (pb[0] + nx * t, pb[1] + nz * t), (pb[0] - nx * t, pb[1] - nz * t), (pa[0] - nx * t, pa[1] - nz * t)]
        rb.prism(poly, y0 + 0.36, y1 - 0.36, lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.55 + 0.3 * max(0, -n.y)), 0.8 + 0.4 * (math.hypot(p.x, p.z) - (R - 1.5)) / 1.5), 0, smooth=False)
        qa = (pb[0] - d[0] * 0.18, pb[1] - d[1] * 0.18)
        poly2 = [(qa[0] + nx * 0.14, qa[1] + nz * 0.14), (pb[0] + nx * 0.14, pb[1] + nz * 0.14), (pb[0] - nx * 0.04, pb[1] - nz * 0.04), (qa[0] - nx * 0.04, qa[1] - nz * 0.04)]
        rb.prism(poly2, y0 + 0.34, y1 - 0.34, lambda p, n: mixc(P['copper'], P['patina'], 0.35), 1, smooth=False)
    rb.cone((0, y1 + 0.1, 0), (0, -1, 0), 0.85, 0.85, depth + 0.3, lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.6), 0.9), 0, sides=14, smooth=True, cap0=True, cap1=True)
    rb.cone((0, y0 + 0.06, 0), (0, -1, 0), 1.05, 0.95, 0.3, lambda p, n: mixc(P['copper'], P['copper_hi'], max(0, -n.y) * 0.8), 1, sides=14, smooth=True, cap0=False, cap1=True)
    rb.cone((0, y0 - 0.24, 0), (0, -1, 0), 0.5, 0.36, 0.2, lambda p, n: mixc(P['patina'], P['patina_hi'], max(0, -n.y) * 0.9), 1, sides=12, smooth=True, cap0=False, cap1=True)
    for k in range(8):
        a = TAU * k / 8
        rivet(rb, 0.8 * math.cos(a), y0 - 0.2, 0.8 * math.sin(a), 0.07)
    rot = rb.to_object(name + '_Rotor', parent=root, location=(0, 0, hub_z))
    return root, rot


def stone_ring_color(tone, z0, z1, r_nom):
    def f(p, n):
        rr = math.hypot(p.x, p.y)
        k = (p.z - z0) / max(1e-6, z1 - z0)
        c = tone(p.z)
        c = shade(c, 0.86 + 0.25 * k)
        c = shade(c, 0.55 + 0.45 * max(0.0, min(1.0, 1 - (r_nom(p.z) - rr) / 0.09)))
        return c
    return f


def arch_window(b, ang, rr, zc, w, h, mat_glass=2, frame=True):
    """Arched glowing window on a cylinder of radius rr at azimuth ang (0 = facing the camera), base height zc."""
    n = Vector((math.sin(ang), -math.cos(ang), 0))
    t = Vector((math.cos(ang), math.sin(ang), 0))

    def pt(u, v, off):
        return n * (rr + off) + t * u + Vector((0, 0, zc + v))

    def outline(w_, h_, steps=8):
        pts = [(-w_ / 2, 0), (w_ / 2, 0)]
        rr_ = w_ / 2
        for i in range(steps + 1):
            a = math.pi * i / steps
            pts.append((rr_ * math.cos(a), h_ - rr_ + rr_ * math.sin(a)))
        return pts
    if frame:
        fr_pts = [pt(u * 1.0, v, 0.02) for u, v in outline(w + 0.28, h + 0.14)]
        b.poly(fr_pts, lambda p, nn: mixc(P['copper'], P['patina'], 0.45), 1, smooth=False, hint=n)
    gp = [pt(u, v + 0.02, 0.06) for u, v in outline(w, h)]
    b.poly(gp, lambda p, nn: mixc(hx('#ffb347'), hx('#fff1c4'), max(0.0, 1 - math.hypot(p.x - gp[0].x * 0 - n.x * 0, 0) * 0.0) * 0.5 + 0.35 * (p.z - zc) / h), mat_glass, smooth=False, hint=n)
    # mullion
    b.poly([pt(-0.03, 0.02, 0.075), pt(0.03, 0.02, 0.075), pt(0.03, h * 0.8, 0.075), pt(-0.03, h * 0.8, 0.075)], lambda p, nn: P['wood_lo'], 0, smooth=False, hint=n)


def cyl_pad(b, a0, a1, z0, z1, rfun, rmortar, col, c_a, c_z, puff=0.04, mat=0, seed=0):
    """Chamfered puffy block on a vertical cylinder (angle 0 faces the camera, x = r sin a, y = -r cos a).  z0 top, z1 bottom."""
    da = a1 - a0
    arc = [0.0, c_a, 1.0 - c_a, 1.0]
    ks_a = [0.0, 1.0, 1.0, 0.0]
    az = [(z0, 0.0), (z0 - c_z, 1.0), ((z0 + z1) / 2, 1.0), (z1 + c_z, 1.0), (z1, 0.0)]
    rows = []
    for z, kz in az:
        row = []
        for u, ka in zip(arc, ks_a):
            a = a0 + da * u
            k = min(ka, kz)
            bump = math.sin(math.pi * u) ** 0.7 * math.sin(math.pi * max(0.0, min(1.0, (z - z1) / (z0 - z1)))) ** 0.7
            r = rmortar + (rfun(z) - rmortar) * k - puff * bump * k
            row.append((r * math.sin(a), -r * math.cos(a), z))
        rows.append(row)
    b.grid(rows, col, mat, smooth=True, hint=lambda c: Vector((c.x, c.y, 0)))


def make_tower_a():
    b = Build('Tower_A', [M_STONE, M_COPPER, M_GLOW, M_MOSS, M_WOOD])
    H = 8.6
    r0_, r1_ = 2.6, 2.2
    rz = lambda z: r0_ + (r1_ - r0_) * max(0.0, min(1.0, z / H))
    tone = TW_TONE
    # inner core (closes the back, also gives mortar colour between the blocks)
    core = [(rz(0) - 0.14, 0.0), (rz(H) - 0.14, H)]
    b.lathe(core, lambda p, n: shade(P['mortar'], 0.75), 0, sides=24, smooth=True, cap0=True)
    rng = random.Random(955)
    z = 0.9
    ncourse = 12
    ch = (H - 0.9) / ncourse
    for i in range(ncourse):
        za, zb = z + i * ch, z + (i + 1) * ch
        zmid = (za + zb) / 2
        r_here = rz(zmid)
        nb = int(round(math.pi * r_here / 0.92))
        off = (i % 2) * 0.5
        for k in range(-1, nb + 1):
            u0 = (k + off) / nb
            u1 = (k + 1 + off) / nb
            a0, a1 = -math.pi / 2 + math.pi * u0, -math.pi / 2 + math.pi * u1
            if a1 < -math.pi / 2 - 0.01 or a0 > math.pi / 2 + 0.01:
                continue
            a0, a1 = max(a0, -math.pi / 2 - 0.2), min(a1, math.pi / 2 + 0.2)
            if a1 - a0 < 0.1:
                continue
            r = random.Random(1000 + i * 31 + k)
            vary = (r.random() - 0.5) * 0.16
            moss = max(0.0, 1 - (zmid - 0.9) / 1.6) * 0.45 * (0.5 + r.random() * 0.5)
            sandy = 0.0
            cz_ = za
            cb = zb

            def col(p, n, za=za, zb=zb, vary=vary, moss=moss):
                k_ = (p.z - zb) / (za - zb)
                ang = math.atan2(p.x, -p.y)
                c = shade(tone(p.z), (0.86 + 0.26 * k_) * (1 + vary))
                c = mixc(c, P['shadow'], (1 - k_) * 0.1)
                c = shade(c, 0.74 + 0.28 * max(0.0, math.cos(ang)) + 0.0)
                depth = max(0.0, min(1.0, (math.hypot(p.x, p.y) - (rz(p.z) - 0.14)) / 0.14))
                c = shade(c, 0.55 + 0.45 * depth ** 0.7)
                return mixc(c, P['moss'], moss * max(0.0, k_ - 0.3))
            cyl_pad(b, a0, a1, zb, za, rz, rz(zmid) - 0.12, col, 0.06, 0.05, puff=0.04, seed=i * 17 + k)
    # plinth
    b.lathe([(3.15, 0.0), (3.2, 0.35), (3.0, 0.85), (2.95, 0.9)], lambda p, n: shade(mixc(P['wet'], P['teal'], 0.3 + 0.2 * p.z), 0.8 + 0.25 * max(0, -n.y)), 0, sides=18, smooth=True)
    for ang in (-0.7, -0.2, 0.35, 0.8):
        barnacles(b, math.sin(ang) * 3.1, 0.35, random.Random(int(ang * 100)), 3, 1.1, y=-math.cos(ang) * 3.1 - 0.03)
    # door
    b.poly([(-0.5, -rz(0) - 0.35, 0.9), (0.5, -rz(0) - 0.35, 0.9), (0.5, -rz(0) - 0.35, 2.0)] + [(0.5 * math.cos(a), -rz(0) - 0.35, 2.0 + 0.5 * math.sin(a)) for a in [math.pi * i / 6 for i in range(1, 6)]] + [(-0.5, -rz(0) - 0.35, 2.0)],
           lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.4 + 0.3 * (p.z - 0.9)), 0.9), 4, smooth=False, hint=Vector((0, -1, 0)))
    # windows
    for zc, angs, w, h in ((2.9, (-0.55, 0.0, 0.55), 0.62, 1.15), (5.0, (-0.35, 0.35), 0.62, 1.15), (6.9, (0.0,), 0.7, 1.2)):
        for a in angs:
            arch_window(b, a, rz(zc + 0.5) + 0.06, zc, w, h)
    # balcony ring + posts
    rbz = rz(H)
    b.lathe([(rbz - 0.1, H - 0.35), (rbz + 0.85, H - 0.35), (rbz + 0.9, H - 0.1), (rbz + 0.82, H + 0.02), (rbz - 0.1, H + 0.02)], lambda p, n: mixc(P['copper'], P['patina'], 0.3 + 0.3 * max(0, -n.y)), 1, sides=18, smooth=True, cap1=True)
    for k in range(12):
        a = TAU * k / 12
        b.cone((math.cos(a) * (rbz + 0.78), math.sin(a) * (rbz + 0.78), H + 0.02), (0, 0, 1), 0.05, 0.04, 0.8, lambda p, n: mixc(P['copper'], P['copper_hi'], 0.3), 1, sides=5, smooth=True, cap0=False)
    b.lathe([(rbz + 0.84, H + 0.8), (rbz + 0.74, H + 0.8), (rbz + 0.74, H + 0.88), (rbz + 0.84, H + 0.88)], lambda p, n: mixc(P['copper_hi'], P['patina'], 0.2), 1, sides=18, smooth=True)
    # lantern room + roof
    lr = 1.75
    b.lathe([(lr, H), (lr + 0.04, H + 0.05), (lr, H + 1.7)], lambda p, n: shade(mixc(TW_TONE(H), P['sand'], 0.5), 0.8 + 0.25 * max(0, -n.y)), 0, sides=18, smooth=True)
    for a in (-0.9, -0.3, 0.3, 0.9):
        arch_window(b, a, lr + 0.03, H + 0.35, 0.5, 1.0)
    rz0 = H + 1.7
    rprof = [(2.7, rz0 - 0.05), (2.78, rz0 + 0.1), (2.4, rz0 + 0.35), (1.7, rz0 + 1.5), (1.0, rz0 + 2.6), (0.45, rz0 + 3.5), (0.12, rz0 + 4.1), (0.0, rz0 + 4.2)]

    def roof_col(p, n):
        t = max(0.0, min(1.0, (p.z - rz0) / 4.2))
        ang = math.atan2(p.x, -p.y)
        rib = 0.5 + 0.5 * math.cos(ang * 9)
        c = ramp([(0, hx('#c9703c')), (0.6, hx('#e8905a')), (1.0, P['copper_hi'])], t)
        c = mixc(c, P['patina'], (0.6 * (1 - t) ** 1.6) * (0.5 + 0.5 * rib) + 0.25 * (rib > 0.75))
        return shade(c, 0.8 + 0.25 * rib + 0.3 * max(0, -n.y))
    b.lathe(rprof, roof_col, 1, sides=18, smooth=True)
    b.sphere((0, 0, rz0 + 4.25), (0.2, 0.2, 0.2), lambda p, n: P['copper_hi'], 1, seg=8, rings=5)
    b.cone((0, 0, rz0 + 4.4), (0, 0, 1), 0.06, 0.0, 0.8, lambda p, n: P['copper_hi'], 1, sides=5, smooth=True, cap0=False, cap1=False)
    return b.to_object('Tower_A')


def make_tower_b():
    b = Build('Tower_B', [M_STONE, M_COPPER, M_GLOW, M_MOSS, M_WOOD])
    rng = random.Random(512)
    YF, YM = -1.7, -1.55
    W = 2.1
    Hs = 7.6
    tone = TW_TONE
    rows = 15
    for i in range(rows):
        z0_, z1_ = 0.0 + i * Hs / rows, (i + 1) * Hs / rows
        ashlar_row(b, -W, W, z1_, z0_, YM, YF, rng, 1.0 if i % 2 else 0.8, tone, (None, None), c=0.05, puff=0.05, moss=0.4 if i < 4 else 0.0, row_id=i)
    b.poly([(-W - 0.1, YM, 0), (W + 0.1, YM, 0), (W + 0.1, YM, Hs), (-W - 0.1, YM, Hs)], lambda p, n: shade(P['mortar'], 0.7), 0, smooth=False, hint=Vector((0, -1, 0)))
    # quoins (copper-green patina corner strips with rivets)
    for sx in (-1, 1):
        pad(b, sx * W - 0.16, sx * W + 0.16, Hs, 0.0, YM, YF - 0.12, lambda p, n: shade(mixc(P['sand'], tone(p.z), 0.5), 0.8 + 0.3 * max(0, -n.y)), 0, c=0.04)
    # windows with copper frames
    def win(xc, zc, w, h, glow=True):
        pts = [(xc - w / 2, zc), (xc + w / 2, zc)]
        steps = 8
        for i in range(steps + 1):
            a = math.pi * i / steps
            pts.append((xc + (w / 2) * math.cos(a), zc + h - w / 2 + (w / 2) * math.sin(a)))
        fp = [(xc + (x - xc) * 1.0 + (0.1 if x > xc else -0.1) * 0, z) for x, z in pts]
        fr = []
        for x, z in pts:
            fr.append((xc + (x - xc) * (1 + 0.28 / w), zc + (z - zc) * (1 + 0.1 / h) - 0.05))
        b.prism(fr, YF - 0.02, YM + 0.1, lambda p, n: mixc(P['copper'], P['patina'], 0.5 + 0.2 * (1 - max(0, -n.y))), 1, smooth=False)
        b.poly([(x, YF - 0.05, z) for x, z in pts], lambda p, n: mixc(hx('#ff9d3c'), hx('#fff0bd'), 0.15 + 0.5 * (p.z - zc) / h), 2, smooth=False, hint=Vector((0, -1, 0)))
        b.poly([(xc - 0.03, YF - 0.06, zc), (xc + 0.03, YF - 0.06, zc), (xc + 0.03, YF - 0.06, zc + h * 0.8), (xc - 0.03, YF - 0.06, zc + h * 0.8)], lambda p, n: P['wood_lo'], 0, smooth=False, hint=Vector((0, -1, 0)))
    win(-1.0, 2.3, 0.7, 1.3)
    win(1.0, 2.3, 0.7, 1.3)
    win(0.0, 5.0, 0.85, 1.5)
    win(-1.1, 5.4, 0.55, 1.0)
    win(1.1, 5.4, 0.55, 1.0)
    # door
    b.prism([(-0.55, 0.0), (0.55, 0.0), (0.55, 1.5)] + [(0.55 * math.cos(a), 1.5 + 0.55 * math.sin(a)) for a in [math.pi * i / 6 for i in range(1, 6)]] + [(-0.55, 1.5)], YF - 0.05, YM + 0.1,
            lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.4), 0.9), 4, smooth=False)
    # copper cornice
    pad(b, -W - 0.35, W + 0.35, Hs + 0.5, Hs, YM, YF - 0.35, lambda p, n: mixc(P['copper'], P['patina'], 0.35 + 0.4 * (p.z - Hs) / 0.5), 1, c=0.05)
    for k in range(9):
        rivet(b, -W + 0.2 + k * (2 * W - 0.4) / 8, YF - 0.35, Hs + 0.25, 0.06)
    # lantern stage: smaller block with big glowing arches
    W2 = 1.35
    z2 = Hs + 0.5
    for i in range(4):
        zz0, zz1 = z2 + i * 0.8, z2 + (i + 1) * 0.8
        ashlar_row(b, -W2, W2, zz1, zz0, YM, YF + 0.1, rng, 0.9, tone, (None, None), c=0.045, puff=0.04, row_id=40 + i)
    b.poly([(-W2 - 0.1, YM, z2), (W2 + 0.1, YM, z2), (W2 + 0.1, YM, z2 + 3.2), (-W2 - 0.1, YM, z2 + 3.2)], lambda p, n: shade(P['mortar'], 0.7), 0, smooth=False, hint=Vector((0, -1, 0)))
    for xc in (-0.6, 0.6):
        win(xc, z2 + 0.7, 0.62, 1.7)
    # pyramid roof (copper) with eaves and ribs
    zr = z2 + 3.2
    rings = [[(-W2 - 0.55, -0.0 - 0.0, zr), (W2 + 0.55, 0.0, zr)]]
    ex = W2 + 0.55
    ey = 1.4
    pts0 = [(-ex, -ey, zr), (ex, -ey, zr), (ex, ey, zr), (-ex, ey, zr)]
    pts1 = [(-ex * 0.82, -ey * 0.82, zr + 0.35), (ex * 0.82, -ey * 0.82, zr + 0.35), (ex * 0.82, ey * 0.82, zr + 0.35), (-ex * 0.82, ey * 0.82, zr + 0.35)]
    pts2 = [(-ex * 0.36, -ey * 0.36, zr + 2.2), (ex * 0.36, -ey * 0.36, zr + 2.2), (ex * 0.36, ey * 0.36, zr + 2.2), (-ex * 0.36, ey * 0.36, zr + 2.2)]
    tip = [(0, 0, zr + 3.4)]

    def rcol(p, n):
        t = max(0.0, min(1.0, (p.z - zr) / 3.4))
        c = ramp([(0, hx('#c9703c')), (0.6, hx('#e8905a')), (1.0, P['copper_hi'])], t)
        rib = 0.5 + 0.5 * math.cos(p.x * 5.5)
        c = mixc(c, P['patina'], (0.55 * (1 - t) ** 1.6) * (0.5 + 0.5 * rib) + 0.2 * (rib > 0.75))
        return shade(c, 0.8 + 0.25 * rib + 0.3 * max(0, -n.y))
    b.loft([pts0, pts1, pts2, tip], rcol, 1, smooth=True, closed=True, cap0=True)
    # small finial: star-shaped ornament with a lit bead
    b.cone((0, 0, zr + 3.35), (0, 0, 1), 0.07, 0.0, 0.7, lambda p, n: P['copper_hi'], 1, sides=5, smooth=True, cap0=False, cap1=False)
    b.sphere((0, -0.02, zr + 3.25), (0.16, 0.16, 0.16), lambda p, n: hx('#fff0bd'), 2, seg=7, rings=4)
    # side/back mass (hidden except for lighting)
    b.box((0, 0.2, Hs / 2), (2 * W, 2.9, Hs), lambda p, n: shade(tone(p.z), 0.8), 0, smooth=False)
    b.box((0, 0.2, z2 + 1.6), (2 * W2, 2.3, 3.2), lambda p, n: shade(tone(p.z), 0.8), 0, smooth=False)
    return b.to_object('Tower_B')


def reed_color(h):
    def f(p, n, t, s):
        c = ramp([(0.0, hx('#17463f')), (0.25, hx('#2f9a78')), (0.65, hx('#7fcf86')), (0.9, hx('#e3dd8a')), (1.0, hx('#f2c872'))], t)
        c = mixc(c, hx('#c8f5c0'), abs(s) * 0.2)
        return shade(c, 0.85 + 0.25 * max(0.0, -n.y))
    return f


def reed_group(b, rng, xs, hmin, hmax, lean_sign, width=0.1, cattail=False):
    for x in xs:
        h = rng.uniform(hmin, hmax)
        lean = rng.uniform(0.15, 0.5) * rng.choice([-1, 1]) * lean_sign
        y = rng.uniform(-0.3, 0.3)
        pts = [(x, y, 0.0), (x + lean * 0.12 * h, y, h * 0.33), (x + lean * 0.38 * h, y + 0.05, h * 0.68), (x + lean * 0.8 * h, y + 0.08, h * 0.92), (x + lean * 1.0 * h, y + 0.1, h * 0.97)]
        b.blade(pts, [width * 0.9, width, width * 0.8, width * 0.4, 0.012], reed_color(h), 4, fold=0.25, segs_per=2, ts=True)
    if cattail:
        x = xs[0] + 0.25
        h = rng.uniform(hmin * 0.8, hmax * 0.9)
        b.tube([(x, 0, 0), (x + 0.08, 0, h * 0.5), (x + 0.12, 0, h)], [0.025, 0.02, 0.017], lambda p, n: shade(hx('#6aa86a'), 0.8 + 0.3 * max(0, -n.y)), 4, sides=5, segs_per=2, cap0=False)
        b.cone((x + 0.115, 0, h * 0.78), (0.1, 0, 1), 0.075, 0.06, 0.5, lambda p, n: shade(mixc(hx('#6b3d2c'), hx('#b0793f'), max(0, -n.y) * 0.6), 0.75 + 0.3 * max(0, -n.y)), 4, sides=7, smooth=True, cap0=True, cap1=True)
        b.cone((x + 0.14, 0, h * 0.78 + 0.5), (0.1, 0, 1), 0.016, 0.0, 0.2, lambda p, n: hx('#e9d089'), 4, sides=4, smooth=True, cap0=False, cap1=False)


def make_reed(name, seed, groups_cfg, phase):
    rng = random.Random(seed)
    root = empty(name)
    kids = []
    for gi, (xs, hmin, hmax, cat, sign) in enumerate(groups_cfg):
        b = Build('%s_s%d' % (name, gi + 1), [M_STONE, M_COPPER, M_MOSS, M_WATER, M_LEAF])
        reed_group(b, rng, xs, hmin, hmax, sign, cattail=cat)
        # little mud/stone base is shared by the first group
        if gi == 0:
            b.blob((0, 0.0, 0.08), (0.7 + 0.1 * len(groups_cfg), 0.4, 0.2), lambda p, n: mixc(mixc(P['wet'], P['teal'], 0.5), P['moss'], max(0.0, n.z) * 0.6), 2, seed=seed, amp=0.2, subdiv=1, smooth=True, floor=0.0)
        o = b.to_object('%s_s%d' % (name, gi + 1), parent=root)
        kids.append(o)
    # Sway: 120 frames (4 s) loop, each group offset in phase
    for gi, o in enumerate(kids):
        keys = {}
        for f in range(0, 121, 8):
            ph = TAU * f / 120.0 + phase + gi * 2.1
            keys[f] = (0.02 * math.sin(ph * 2 + gi), 0.07 * math.sin(ph) * (1 + 0.15 * gi) + 0.02 * math.sin(ph * 3), 0.0)
        keys[120] = keys[0]
        animate(o, 'Sway', keys, linear=False)
    return root, kids


def make_pier():
    b = Build('Pier_A', [M_WOOD, M_COPPER, M_CORAL, M_STONE, M_MOSS])
    rng = random.Random(77)
    deck_z = 3.6
    xs = [-3.5 + 1.4 * i for i in range(6)]
    wood = lambda lo, hi: (lambda p, n: shade(mixc(P['wood_lo'], P['wood_hi'], max(0.0, min(1.0, (p.z - lo) / (hi - lo))) * 0.8), 0.78 + 0.3 * max(0, -n.y)))
    # planks
    for i in range(29):
        x = -3.9 + i * 0.275
        r = random.Random(i * 5 + 1)
        b.box((x, 0, deck_z), (0.255, 2.7, 0.2), lambda p, n, r=r: shade(mixc(P['wood'], P['wood_hi'], 0.4 + 0.5 * max(0, -n.y)), 0.82 + 0.2 * r.random() + 0.2 * max(0, n.z)), 0, smooth=True, bevel=0.025)
    for row, yy in ((0, -0.95), (1, 0.95)):
        for x in xs:
            pr = random.Random(int(x * 10) + row)
            top = deck_z - 0.1 + (0.0 if row else 0.0)
            zlo = -0.5
            b.cone((x + pr.uniform(-0.04, 0.04), yy, zlo), (0, 0, 1), 0.3, 0.26, top - zlo, lambda p, n: shade(ramp([(0.0, hx('#1f5560')), (0.12, mixc(hx('#1f5560'), P['wood_lo'], 0.6)), (0.4, P['wood_lo']), (1.0, P['wood'])], (p.z + 0.5) / 4.1), 0.85 + 0.3 * max(0, -n.y)), 0, sides=8, smooth=True, cap0=False, cap1=False, bulge=0.025)
            if row == 0:
                b.cone((x, yy - 0.01, 2.0), (0, 0, 1), 0.325, 0.325, 0.16, lambda p, n: mixc(P['copper'], P['patina'], 0.35), 1, sides=8, smooth=True, cap0=False, cap1=False)
                barnacles(b, x, 0.7, pr, 3, 1.1, y=yy - 0.32)
    # stringer + cross braces
    b.box((0, -0.95, deck_z - 0.38), (8.0, 0.32, 0.3), wood(2.8, 3.8), 0, smooth=True, bevel=0.04)
    for x0_ in xs[:-1]:
        x1_ = x0_ + 1.4
        ang = math.atan2(2.2, 1.4)
        L = math.hypot(2.2, 1.4)
        b.box(((x0_ + x1_) / 2, -1.0, 1.9), (L, 0.2, 0.22), wood(1.0, 3.0), 0, smooth=True, bevel=0.03, rot=(0, -ang if int(x0_ * 10) % 2 else ang, 0))
    # railing at both ends
    for x in (-3.9, 3.9, 0.0):
        b.box((x, -1.2, deck_z + 0.6), (0.14, 0.14, 1.1), wood(3.7, 4.7), 0, smooth=True, bevel=0.02)
    b.tube([(-3.9, -1.2, deck_z + 1.1), (-2.0, -1.2, deck_z + 0.78), (0.0, -1.2, deck_z + 1.1), (2.0, -1.2, deck_z + 0.78), (3.9, -1.2, deck_z + 1.1)], [0.05] * 5,
           lambda p, n: shade(P['cream'], 0.78 + 0.3 * max(0, -n.y)), 0, sides=5, segs_per=3, cap0=True, cap1=True)
    # mooring bollards + a hanging lantern hook with a lit lantern
    for x in (-3.0, 3.0):
        b.cone((x, -1.0, deck_z + 0.1), (0, 0, 1), 0.2, 0.15, 0.6, lambda p, n: mixc(P['copper'], P['patina'], 0.3 + 0.3 * max(0, -n.y)), 1, sides=8, smooth=True, cap0=False)
    b.tube([(2.6, -1.2, deck_z + 1.1), (2.6, -1.25, deck_z + 0.7), (2.6, -1.25, deck_z + 0.5)], [0.03] * 3, lambda p, n: P['copper'], 1, sides=4, segs_per=1)
    b.cone((2.6, -1.25, deck_z - 0.05), (0, 0, 1), 0.2, 0.16, 0.5, lambda p, n: mixc(hx('#ffb347'), hx('#fff1c4'), 0.4), 2, sides=6, smooth=True, cap0=True, cap1=True)
    return b.to_object('Pier_A')


def make_barrel():
    b = Build('Barrel_A', [M_WOOD, M_COPPER, M_STONE, M_CORAL, M_MOSS])
    prof = [(0.4, 0.0), (0.46, 0.15), (0.51, 0.45), (0.52, 0.55), (0.51, 0.65), (0.46, 0.95), (0.4, 1.1)]

    def stave(p, n):
        ang = math.atan2(p.y, p.x)
        k = int((ang + math.pi) / (TAU / 16))
        t = 0.88 + 0.18 * (((k * 7) % 5) / 4)
        c = mixc(P['wood_lo'], P['wood_hi'], 0.35 + 0.55 * max(0.0, min(1.0, (p.z) / 1.1)))
        c = mixc(c, P['wet'], max(0.0, 0.25 - p.z) * 1.2)
        return shade(c, t * (0.8 + 0.3 * max(0, -n.y)))
    b.lathe(prof, stave, 0, sides=16, smooth=True, cap0=True, cap1=True)
    for z_ in (0.14, 0.55, 0.96):
        r_ = 0.46 + 0.06 * (1 - abs(z_ - 0.55) / 0.55) ** 0.6 * 1.0 + 0.01
        b.cone((0, 0, z_ - 0.05), (0, 0, 1), r_ + 0.015, r_ + 0.015, 0.1, lambda p, n: mixc(P['copper'], P['copper_hi'], 0.3 + 0.4 * max(0, -n.y)), 1, sides=16, smooth=True, cap0=False, cap1=False)
        for k in range(3):
            a = -1.5 + k * 0.45
            rivet(b, math.cos(a - 0.0) * 0.0 + math.sin(a) * (r_ + 0.015), -math.cos(a) * (r_ + 0.015), z_, 0.025)
    b.lathe([(0.0, 1.1), (0.35, 1.1), (0.38, 1.08)], lambda p, n: shade(P['wood_hi'], 0.85 + 0.25 * (p.x + 0.4)), 0, sides=16, smooth=False)
    barnacles(b, -0.15, 0.22, random.Random(5), 4, 1.0, y=-0.52)
    return b.to_object('Barrel_A')


def make_crate():
    b = Build('Crate_A', [M_WOOD, M_COPPER, M_STONE, M_CORAL, M_MOSS])
    S = 1.2
    YF = -0.6
    for i in range(4):
        z0_, z1_ = S * (i + 1) / 4, S * i / 4
        r = random.Random(30 + i)
        pad(b, -0.6, 0.6, z0_, z1_, YF + 0.06, YF, lambda p, n, r=r, i=i: shade(mixc(P['wood_lo'], P['wood_hi'], 0.4 + 0.45 * (p.z - 0.3 * i) / 0.3), 0.8 + 0.25 * r.random() + 0.2 * max(0, -n.y)), 0, c=0.035, puff=0.02, open_l=False, open_r=False)
    # frame + diagonal brace
    for sx in (-1, 1):
        b.box((sx * 0.55, YF - 0.03, S / 2), (0.14, 0.1, S), lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.5), 0.85 + 0.25 * max(0, -n.y)), 0, smooth=True, bevel=0.02)
    ang = math.atan2(S - 0.2, 1.0)
    b.box((0, YF - 0.03, S / 2), (math.hypot(1.0, S - 0.2), 0.08, 0.14), lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.55), 0.85 + 0.25 * max(0, -n.y)), 0, smooth=True, bevel=0.02, rot=(0, -ang, 0))
    for sx in (-1, 1):
        for sz in (0, 1):
            zz = 0.06 + sz * (S - 0.12)
            pad(b, sx * 0.6 - (0.12 if sx > 0 else 0.0) if False else (sx * 0.6 - 0.12 if sx > 0 else sx * 0.6), sx * 0.6 if sx > 0 else sx * 0.6 + 0.12, zz + 0.12, zz - 0.0 if False else zz, YF + 0.06, YF - 0.06, lambda p, n: mixc(P['patina'], P['patina_hi'], 0.4 * max(0, -n.y)), 1, c=0.02)
            rivet(b, sx * 0.54, YF - 0.06, zz + 0.06, 0.03)
    b.box((0, 0.0, S / 2 - 0.02), (S, S, S - 0.04), lambda p, n: shade(mixc(P['wood_lo'], P['wood'], 0.5), 0.9), 0, smooth=False)
    # rope coil on top
    b.tube([(-0.25, -0.15, S + 0.04), (0.0, -0.3, S + 0.06), (0.25, -0.15, S + 0.04), (0.0, 0.0, S + 0.06), (-0.25, -0.15, S + 0.04)], [0.045] * 5, lambda p, n: shade(P['cream'], 0.8 + 0.25 * max(0, n.z)), 0, sides=5, segs_per=2)
    return b.to_object('Crate_A')


def rock_color(seed, top_moss=0.7, hmax=2.6):
    def f(p, n):
        z = p.z
        c = ramp([(0.0, hx('#1d4a52')), (0.14, hx('#2f7378')), (0.3, hx('#a8644e')), (0.65, hx('#dc905c')), (1.0, hx('#f2b27a'))], z / hmax)
        band = smoothstep(0.35, 0.65, 0.5 + 0.5 * math.sin(z * 6.5 + 4 * vnoise(p.x * 0.7, z * 1.5, 0, seed)))
        c = shade(mixc(c, hx('#ffe0b0'), 0.12 * band), 0.86 + 0.18 * band)
        top = max(0.0, n.z - 0.2) * (0.6 + 0.8 * vnoise(p.x * 2.3, p.y * 2.3, 0, seed + 3)) * top_moss
        c = mixc(c, P['moss'], min(1.0, top * 1.5))
        c = mixc(c, P['moss_hi'], max(0.0, top - 0.5) * 0.5)
        return shade(c, 0.74 + 0.4 * max(0, -n.y) + 0.12 * max(0.0, n.x * -1))
    return f


def make_rock(name, radii, seed, h):
    b = Build(name, [M_STONE, M_COPPER, M_MOSS, M_CORAL])
    col = rock_color(seed, 0.7, h)
    b.blob((0, 0, h * 0.40), radii, col, 0, seed=seed, amp=0.26, freq=1.5, subdiv=3, smooth=True, floor=0.0, sharp=1.0)
    b.blob((radii[0] * 0.8, -radii[1] * 0.2, h * 0.17), (radii[0] * 0.5, radii[1] * 0.6, h * 0.34), col, 0, seed=seed + 5, amp=0.26, freq=1.5, subdiv=2, smooth=True, floor=0.0, sharp=1.0)
    b.blob((-radii[0] * 0.75, -radii[1] * 0.35, h * 0.14), (radii[0] * 0.38, radii[1] * 0.5, h * 0.28), col, 0, seed=seed + 9, amp=0.26, freq=1.5, subdiv=2, smooth=True, floor=0.0, sharp=1.0)
    rng = random.Random(seed)
    for _ in range(3):
        a = rng.uniform(-0.9, 0.9)
        barnacles(b, math.sin(a) * radii[0] * 0.78, 0.4 + rng.random() * 0.4, rng, 4, 1.4, y=-math.cos(a) * radii[1] * 0.78 - 0.04)
    coral_fan(b, rng.uniform(-0.8, 0.8), 0.6, rng, 1.8, y=-radii[1] * 0.78)
    return b.to_object(name)


def make_lantern():
    b = Build('Lantern_Fg', [M_STONE, M_COPPER, M_GLOW, M_CORAL, M_WOOD])
    cop = lambda p, n: shade(mixc(P['copper'], P['patina'], 0.25 + 0.35 * (1 - p.z / 3.3)), 0.75 + 0.3 * max(0, -n.y))
    b.cone((0, 0, 0), (0, 0, 1), 0.2, 0.09, 2.9, cop, 1, sides=8, smooth=True, cap0=True, cap1=False, bulge=0.0)
    b.cone((0, 0, 0), (0, 0, 1), 0.34, 0.26, 0.28, lambda p, n: mixc(P['wet'], P['wood_lo'], 0.5), 4, sides=8, smooth=True, cap0=True)
    b.tube([(0, 0, 2.7), (0.2, 0, 3.05), (0.6, 0, 3.12), (0.82, 0, 2.95)], [0.06, 0.055, 0.05, 0.045], cop, 1, sides=6, segs_per=3)
    lx, lz = 0.82, 2.35
    b.cone((lx, 0, lz), (0, 0, 1), 0.3, 0.24, 0.58, lambda p, n: mixc(hx('#ffa736'), hx('#fff3c6'), 0.35 + 0.5 * (1 - abs(p.z - (lz + 0.29)) / 0.29)), 2, sides=6, smooth=True, cap0=True, cap1=True)
    for k in range(6):
        a = TAU * k / 6
        b.cone((lx + math.cos(a) * 0.29, math.sin(a) * 0.29, lz), (0, 0, 1), 0.035, 0.03, 0.58, cop, 1, sides=4, smooth=True, cap0=False, cap1=False)
    b.cone((lx, 0, lz - 0.06), (0, 0, 1), 0.34, 0.3, 0.07, cop, 1, sides=6, smooth=False, cap0=True, cap1=True)
    b.cone((lx, 0, lz + 0.56), (0, 0, 1), 0.38, 0.0, 0.34, lambda p, n: mixc(P['copper'], P['patina'], 0.4 + 0.3 * (1 - (p.z - lz - 0.56) / 0.34)), 1, sides=6, smooth=True, cap0=True, cap1=False)
    b.sphere((lx, 0, lz + 0.94), (0.06, 0.06, 0.06), lambda p, n: P['copper_hi'], 1, seg=6, rings=4)
    return b.to_object('Lantern_Fg')


def make_leaf_fg(name, seed, count, hmin, hmax, spread, reedy=False):
    b = Build(name, [M_STONE, M_COPPER, M_MOSS, M_CORAL, M_LEAF])
    rng = random.Random(seed)

    def lc(p, n, t, s):
        c = ramp([(0.0, hx('#06201f')), (0.4, hx('#0b3a3c')), (0.8, hx('#165e5c')), (1.0, hx('#2a8a78'))], t)
        c = mixc(c, hx('#3fb59a'), abs(s) * 0.38 * (0.4 + 0.6 * t))
        c = mixc(c, hx('#0a1d24'), max(0.0, 0.5 - t) * 0.2)
        return shade(c, 0.8 + 0.4 * max(0.0, n.z))
    for i in range(count):
        a = (i / max(1, count - 1) - 0.5) * 2
        h = rng.uniform(hmin, hmax)
        sx = a * spread
        lean = a * (0.9 if not reedy else 0.35) + rng.uniform(-0.15, 0.15)
        y = rng.uniform(-0.3, 0.3)
        w = rng.uniform(0.55, 0.85) if not reedy else rng.uniform(0.14, 0.2)
        pts = [(sx * 0.15, y, 0.0), (sx * 0.2 + lean * 0.5, y, h * 0.35), (sx * 0.3 + lean * 1.9, y + 0.05, h * 0.7), (sx * 0.5 + lean * 3.4 + math.copysign(0.6 * h * 0.12, a), y + 0.1, h * (0.86 if not reedy else 0.97))]
        pts.append((pts[-1][0] + lean * 1.1 + math.copysign(0.3, a), y + 0.12, pts[-1][2] - (0.9 if not reedy else 0.2) * h * 0.1))
        widths = [w * 0.35, w * 0.75, w, w * 0.62, 0.02] if not reedy else [w * 0.8, w, w * 0.8, w * 0.5, 0.015]
        b.blade(pts, widths, lc, 4, fold=0.3, segs_per=2, ts=True)
    return b.to_object(name)


def make_waterband():
    b = Build('WaterBand', [M_WATER])
    W, H = 20.0, 6.0
    nx, nz = 40, 10

    def crest(x):
        return H - 0.1 + 0.14 * math.sin(TAU * x / 5.0 + 0.8) + 0.08 * math.sin(TAU * x / 2.5 + 2.0)
    rows = []
    for j in range(nz + 1):
        t = j / nz
        rows.append([(-W / 2 + W * i / nx, 0.0, crest(-W / 2 + W * i / nx) * t) for i in range(nx + 1)])

    def col(p, n):
        t = max(0.0, min(1.0, p.z / (H + 0.15)))
        streak = 0.5 + 0.5 * math.sin(TAU * p.x / 5.0 * 2 + p.z * 0.9) * math.sin(TAU * p.x / 20.0 * 3 - p.z * 0.4)
        base = ramp([(0.0, hx('#0c5470')), (0.45, hx('#169a9c')), (0.85, hx('#38c4b2')), (1.0, hx('#7fe8d0'))], t)
        base = mixc(base, hx('#6fe6d6'), streak * 0.16 * t)
        alpha = (0.02 + 0.8 * smoothstep(0.0, 0.3, t)) * (1.0 - 0.28 * smoothstep(0.3, 0.9, t))
        return (base[0], base[1], base[2], alpha)
    b.grid(rows, col, 0, smooth=False, hint=Vector((0, -1, 0)))
    # foam crest: a scalloped soft ribbon that fades downward (period divides 20 m, so strips tile)
    nxf = 120
    crest_rows = []
    for j, (dz, a_) in enumerate(((0.0, 0.0), (-0.07, 0.95), (-0.34, 0.5), (-0.7, 0.0))):
        row = []
        for i in range(nxf + 1):
            x = -W / 2 + W * i / nxf
            bump = 0.13 * abs(math.sin(TAU * x / 0.8 + 0.5 * math.sin(TAU * x / 5.0))) ** 0.8 if j == 0 else 0.05 * abs(math.sin(TAU * x / 0.8)) if j == 1 else 0.0
            row.append((x, 0.012, crest(x) + dz + bump))
        crest_rows.append(row)
    alphas = [0.0, 0.95, 0.5, 0.0]
    ys = {round(r[0][2], 3): a for r, a in zip(crest_rows, alphas)}
    b.grid(crest_rows, lambda p, n: (0.93, 1.0, 0.98, max(0.0, min(1.0, 0.95 - 0.95 * max(0.0, (crest(p.x) + 0.0 - p.z) / 0.7) ** 0.9)) if p.z < crest(p.x) else 0.55), 0, smooth=False, hint=Vector((0, -1, 0)))
    return b.to_object('WaterBand')


def finish_prop(objs, rays=14, distance=1.0, strength=0.6, floor=0.3, smooth=1, shifts=()):
    bake_ao(objs, shifts=shifts, rays=rays, distance=distance, strength=strength, smooth=smooth, floor=floor)


def build_props():
    # aqueduct (tileable in x)
    aq = make_aqueduct()
    finish_prop([aq], shifts=((-8, 0, 0), (8, 0, 0)), distance=0.7, rays=10, floor=0.35)
    match_seams(aq, -4.0, 4.0)
    seam_normals(aq, -4.0, 4.0)
    nodes['Aqueduct_A'] = aq
    wheels = {}
    for nm, R, d, sd in (('WaterWheel_A', 5.0, 1.5, 61), ('WaterWheel_B', 4.0, 1.3, 83)):
        root, rot = make_wheel(nm, R, d, sd)
        finish_prop([root, rot], distance=0.9, rays=10, floor=0.35)
        animate(rot, 'Turn', {0: (0, 0, 0), 240: (0, -TAU, 0)}, linear=True)
        nodes[nm] = root
        wheels[nm] = (root, rot)
    ta = make_tower_a()
    finish_prop([ta], distance=0.9, rays=10, floor=0.35)
    tb = make_tower_b()
    finish_prop([tb], distance=0.9, rays=10, floor=0.35)
    nodes['Tower_A'], nodes['Tower_B'] = ta, tb
    reeds = {}
    cfgs = {
        'Reed_A': (601, [([-0.5, -0.2, 0.15, 0.45], 2.2, 3.4, True, 1), ([-0.35, 0.0, 0.3], 1.6, 2.6, False, -1), ([-0.1, 0.25, 0.55], 2.0, 3.0, False, 1)], 0.0),
        'Reed_B': (611, [([-0.4, 0.0, 0.4], 1.4, 2.2, False, 1), ([-0.2, 0.2], 1.1, 1.8, True, -1), ([-0.55, 0.3, 0.6], 1.3, 2.0, False, 1)], 1.3),
        'Reed_C': (621, [([-0.3, 0.1, 0.35], 3.0, 4.2, True, -1), ([-0.1, 0.2], 2.4, 3.4, False, 1), ([-0.45, 0.4], 2.6, 3.8, False, -1)], 2.6),
    }
    for nm, (sd, grp, ph) in cfgs.items():
        root, kids = make_reed(nm, sd, grp, ph)
        finish_prop(kids, distance=0.4, rays=8, floor=0.45, smooth=1)
        nodes[nm] = root
        reeds[nm] = (root, kids)
    pier = make_pier()
    finish_prop([pier], distance=0.6, rays=10, floor=0.4)
    nodes['Pier_A'] = pier
    barrel = make_barrel()
    finish_prop([barrel], distance=0.25, rays=10, floor=0.5)
    nodes['Barrel_A'] = barrel
    crate = make_crate()
    finish_prop([crate], distance=0.25, rays=10, floor=0.5)
    nodes['Crate_A'] = crate
    for nm, rad, sd, h in (('Rock_A', (1.9, 1.3, 1.5), 91, 2.6), ('Rock_B', (1.3, 1.0, 1.0), 97, 1.8)):
        r = make_rock(nm, rad, sd, h)
        finish_prop([r], distance=0.5, rays=10, floor=0.45)
        nodes[nm] = r
    lan = make_lantern()
    finish_prop([lan], distance=0.3, rays=8, floor=0.55)
    nodes['Lantern_Fg'] = lan
    la = make_leaf_fg('Leaf_Fg_A', 701, 7, 5.0, 7.0, 1.5)
    lb = make_leaf_fg('Leaf_Fg_B', 713, 9, 6.0, 8.8, 1.6, reedy=True)
    nodes['Leaf_Fg_A'], nodes['Leaf_Fg_B'] = la, lb
    wb = make_waterband()
    nodes['WaterBand'] = wb
    notes = {
        'WaterWheel_A': 'wheel 10 m diameter (flume on the left makes the node 12.9 m wide); the child node WaterWheel_A_Rotor carries clip Turn (counter-clockwise from the camera, one revolution in 240 frames = 8 s, linear, loops); hub 4.4 m above the origin, wheel dips 0.6 m below it (waterline = origin)',
        'WaterWheel_B': 'wheel 8 m diameter (flume on the left); child node WaterWheel_B_Rotor carries clip Turn (same 240 frames); hub 3.4 m above the origin',
        'Aqueduct_A': 'tileable in X as a row: place copies every 8.0 m (seams at x=+-4 share colours, normals and half-block joints); 14 m tall; thin wall (~1 m deep) whose front face is at local z=0.15; arches show the sky',
        'Tower_A': 'round tower, copper roof, lit windows (emissive WarmGlow)', 'Tower_B': 'square keep, stepped lantern stage, copper pyramid roof',
        'Reed_A': 'empty root with children Reed_A_s1..s3 (each carries a Sway track); clip Sway = 120 frames (4 s) seamless loop, keys at frames 0..120 (glTF times 0..4.0 s)', 'Reed_B': 'empty root with children Reed_B_s1..s3; clip Sway',
        'Reed_C': 'empty root with children Reed_C_s1..s3; clip Sway',
        'Pier_A': 'wooden pier, deck at z=3.6, posts dip to z=-0.5', 'Barrel_A': 'barrel 1.1 m tall', 'Crate_A': 'crate 1.2 m cube',
        'Rock_A': 'boulder', 'Rock_B': 'small boulder', 'Lantern_Fg': 'lamp post + hanging lantern (emissive), foreground',
        'Leaf_Fg_A': 'dark broad foreground leaves', 'Leaf_Fg_B': 'dark tall foreground reeds',
        'WaterBand': '20 x 6 m translucent water strip (unlit, alpha blend), z=0..6, foam crest on top',
    }
    for nm, o in nodes.items():
        if nm in notes:
            info[nm] = manifest_entry(o, 'base centre (x centre, y centre, z=0 at the base)', notes[nm])


if 'props' in PARTS:
    build_props()


if __name__ == '__main__':
    order = ['GroundMid_A', 'GroundMid_B', 'GroundMid_C', 'GroundEndL', 'GroundEndR', 'LedgeMid_A', 'LedgeMid_B', 'LedgeEndL', 'LedgeEndR']
    names = [n for n in order if n in nodes] + [n for n in nodes if n not in order]
    export('env_marees.glb', [nodes[n] for n in names], {n: info[n] for n in names})
    tot = 0
    for n in names:
        print('%-14s tris %5d  size %.2f x %.2f x %.2f' % (n, info[n]['tris'], info[n]['width'], info[n]['height'], info[n]['depth']))
        tot += info[n]['tris']
    print('TOTAL tris', tot, 'time %.1fs' % (time.time() - T0))
