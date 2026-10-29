"""Environment kit "Orage" (night-blue basalt, frost glass and cold crystal light) -> wwwroot/models/journey-next/env_orage.glb + .json

Design notes (original work, no franchise reference):
  * Terrain is a basalt cliff of fluted columns: stacked drums with chamfered joints, slate blue fading to indigo, a pale frosty
    glass lip of faceted icicle teeth, icy veins glowing along the joints and small emissive cyan/violet crystal shards embedded
    in the cracks; the columns end in pointed tips at the base with one violet crystal hanging between them.
    Valleys between columns sit exactly on the module seams (x = 0, +-0.5 on the Mid grid) so GroundMid_A/B/C tile freely.
  * Ledges are floating glass-and-stone slabs: a frosted glass deck with a glowing rim, a basalt slab and a faceted rock keel
    tipped with a violet crystal.
  * Backdrop props (authored at final world size, origin at the base centre): glass-crystal spires with emissive cores, floating
    islands, a glowing arch, a star spire, boulders, soft alpha-blended aurora and mist, dark foreground ferns/crystals.
Run: Blender --background --python tools/blender/env_orage.py     (ENV_PARTS=terrain|props builds only a subset)
Conventions: piece spans Y -2..0 (front face toward the camera at Y=-2 = game z +2), top flat at Z=0, origin top-centre.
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

P = {
    'slate': [(0.0, hx('#a7b6da')), (0.12, hx('#8497c6')), (0.3, hx('#6577ae')), (0.5, hx('#4b5894')), (0.72, hx('#38407c')), (1.0, hx('#262a5c'))],
    'violet': hx('#5b4aa8'), 'night': hx('#141a42'),
    'frost_hi': hx('#f7feff'), 'frost': hx('#c4efff'), 'frost_lo': hx('#7cc4f6'), 'frost_v': hx('#bfb2ff'),
    'cyan': hx('#5be6ff'), 'violet_glow': hx('#a77bff'), 'cyan_pale': hx('#d4f8ff'),
}
M_BASALT = mat_std('Basalt', rough=0.8)
M_FROST = mat_std('Frost', rough=0.22, emissive=hx('#8fe4ff'), strength=0.3)
M_SHARD_C = mat_std('ShardCyan', rough=0.2, emissive=hx('#46e4ff'), strength=2.2)
M_SHARD_V = mat_std('ShardViolet', rough=0.2, emissive=hx('#9a6bff'), strength=2.2)
M_VEIN = mat_std('IceVein', rough=0.3, emissive=hx('#79ecff'), strength=2.0)
M_ROCK = mat_std('Rock', rough=0.85, emissive=hx('#2a2f7a'), strength=0.55)

nodes = {}
info = {}
ALL_TOP = []

Y_M = -1.86
BOTTOM = -6.05
RIDGE = 0.17


def indent(z):
    t = max(0.0, min(1.0, -z / 6.05))
    return 0.05 + 0.2 * t ** 1.2 + 0.02 * math.sin(z * 4.1)


def valley_color(p):
    """Colour of the dark valley between two columns: it only depends on the height, so every module agrees on the seams."""
    t = max(0.0, min(1.0, -p.z / 6.0))
    return shade(mixc(ramp(P['slate'], t), P['violet'], 0.12), 0.27)


def drum_color(xri, hw_l, hw_r, z0, z1, vary, hue):
    def f(p, n):
        t = max(0.0, min(1.0, -(p.z) / 6.0))
        c = ramp(P['slate'], t)
        c = mixc(c, P['violet'], hue)
        k = (p.z - z1) / max(1e-6, z0 - z1)
        c = shade(c, (0.82 + 0.3 * max(0.0, min(1.0, k))) * (1 + vary))
        u = min(1.0, abs((p.x - xri) / max(1e-4, (hw_l if p.x < xri else hw_r))))
        c = shade(c, 0.58 + 0.42 * (1 - u) ** 0.5 + 0.12 * (1 - u) ** 3)
        c = mixc(c, hx('#c9dcff'), (1 - u) ** 4 * 0.18 * max(0.0, min(1.0, k)))
        depth = (Y_M - p.y) / RIDGE
        c = shade(c, 0.5 + 0.5 * max(0.0, min(1.0, depth * 1.4)))
        return mixc(valley_color(p), c, smoothstep(0.0, 0.35, depth))
    return f


def column(b, fr, xl, xr, xri, seed, free_l=False, free_r=False, veins=0.4, shards=()):
    rng = random.Random(seed)
    U = [-1.0, -0.5, 0.0, 0.5, 1.0]
    z = -0.3
    drums = []
    while z > BOTTOM + 0.7:
        h = rng.uniform(0.62, 1.1)
        if z - h < BOTTOM + 0.7:
            h = z - (BOTTOM + 0.15 + rng.uniform(0.0, 0.1))
        drums.append((z, z - h))
        z -= h
    ztip = BOTTOM - rng.uniform(0.1, 0.38)
    grooves = []
    for di, (z0, z1) in enumerate(drums):
        last = di == len(drums) - 1
        rr = RIDGE * rng.uniform(0.85, 1.12)
        bulge = rng.uniform(0.0, 0.03)
        vary = (rng.random() - 0.5) * 0.14
        hue = rng.random() * 0.25
        zmid = (z0 + z1) / 2
        c = 0.05
        zrows = [(z0, 0.0, 1.0), (z0 - c, 1.0, 1.0), (zmid, 1.0, 1.0)]
        if not last:
            zrows += [(z1 + c, 1.0, 1.0), (z1, 0.0, 1.0)]
        else:
            zt = z1 - 0.0
            zrows += [(z1 + 0.15, 1.0, 1.0), (z1 - 0.35, 0.85, 0.62), (ztip, 0.35, 0.06)]
        rows = []
        for zz, k, sc in zrows:
            xlz = xl if not free_l else fr.lo + indent(zz)
            xrz = xr if not free_r else fr.hi - indent(zz)
            hwl, hwr = xri - xlz, xrz - xri
            row = []
            for u in U:
                x = xri + u * (hwl if u < 0 else hwr) * sc
                rel = (1 - abs(u) ** (1.5 if (free_l and u < 0) or (free_r and u > 0) else 1.0))
                y = Y_M - (rr * rel * k + (bulge * rel if 0.0 < k else 0.0) * math.sin(math.pi * max(0.0, min(1.0, (zz - z1) / max(1e-6, z0 - z1)))))
                row.append((x, y, zz))
            rows.append(row)
        hwl0 = xri - (xl if not free_l else fr.lo + indent(zmid))
        hwr0 = (xr if not free_r else fr.hi - indent(zmid)) - xri
        b.grid(rows, drum_color(xri, hwl0, hwr0, z0, z1 if not last else ztip, vary, hue), 0, smooth=True, hint=Vector((0, -1, 0)))
        if not last:
            grooves.append((z1, rr, hwl0, hwr0))
    # glowing veins in the grooves and crystals pushing out of them
    for zg, rr, hwl, hwr in grooves:
        if rng.random() < veins:
            pts = []
            for u in (-1.0, -0.5, 0.0, 0.5, 1.0):
                x = xri + u * (hwl if u < 0 else hwr)
                pts.append((x, Y_M - 0.012 - 0.05 * (1 - abs(u)), zg - 0.004))
            b.grid([[(p[0], p[1], p[2] + 0.018) for p in pts], [(p[0], p[1], p[2] - 0.018) for p in pts]], lambda p, n: mixc(P['cyan'], P['cyan_pale'], 0.35), 5, smooth=False, hint=Vector((0, -1, 0)))
    return drums, grooves


def lip(b, fr, seed, mat=1):
    r = random.Random(seed + 9)
    n = int(round((fr.hi - fr.lo) * 20))
    xs = [fr.lo + (fr.hi - fr.lo) * k / n for k in range(n + 1)]
    teeth = {}
    for k in range(-8, 9):
        tx = fr.offset + 0.1 + 0.2 * k
        teeth[round(tx, 4)] = r.choice([0.1, 0.16, 0.24, 0.3, 0.14, 0.2])

    def zb(x):
        base = 0.22 + 0.03 * math.sin(TAU * (x - fr.offset) * 2)
        best = 0.0
        for tx, ln in teeth.items():
            d = abs(x - tx)
            if d < 0.1:
                best = max(best, ln * (1 - d / 0.1) ** 1.0)
        w = fr.seam_window(x, 0.2)
        z = base + best * w
        if fr.free_lo and x < fr.lo + 0.18:
            z += 0.1 * (1 - smoothstep(0.0, 0.18, x - fr.lo))
        if fr.free_hi and x > fr.hi - 0.18:
            z += 0.1 * (1 - smoothstep(0.0, 0.18, fr.hi - x))
        return -z

    prof = [(0.0, 0.2), (0.18, 0.3), (0.5, 0.33), (0.8, 0.26), (1.0, 0.13)]
    R = 0.16

    def roundf(x):
        d = 9.0
        if fr.free_lo:
            d = min(d, x - fr.lo)
        if fr.free_hi:
            d = min(d, fr.hi - x)
        return 1.0 if d >= R else math.sqrt(max(0.0, 1 - (1 - max(0.0, d / R)) ** 2))

    rows = [[(x, Y_M - bulge * roundf(x), zb(x) * s_) for x in xs] for s_, bulge in prof]

    def col(p, n):
        s_ = max(0.0, min(1.0, -p.z / max(1e-6, -zb(p.x))))
        c = ramp([(0.0, P['frost_hi']), (0.3, P['frost_hi']), (0.6, P['frost']), (1.0, P['frost_lo'])], s_)
        c = mixc(c, P['frost_v'], vnoise(p.x * 7 + 2, 0, 0, seed) * 0.35 * s_)
        return c
    b.grid(rows, col, mat, smooth=False, hint=Vector((0, -1, 0)))


def end_wall(b, fr):
    for side, on in ((-1, fr.free_lo), (1, fr.free_hi)):
        if not on:
            continue
        zs = [-0.3, -0.7, -1.2, -1.9, -2.7, -3.5, -4.3, -5.1, BOTTOM]
        edge = fr.lo if side < 0 else fr.hi
        rows = [[(edge, -1.0, z), (edge + (indent(z) if side < 0 else -indent(z)), Y_M, z)] for z in zs]
        b.grid(rows, lambda p, n: shade(mixc(ramp(P['slate'], max(0.0, min(1.0, -p.z / 6.0))), P['violet'], 0.12), 0.45), 0, smooth=True, hint=Vector((side, -1.0, 0.0)))


def shell(b, fr):
    x0, x1 = fr.lo, fr.hi
    b.poly([(x0, -2.06, 0), (x1, -2.06, 0), (x1, 0, 0), (x0, 0, 0)], lambda p, n: shade(P['frost'], 0.7), 1, smooth=False, hint=Vector((0, 0, 1)))
    b.poly([(x0, 0, 0), (x1, 0, 0), (x1, 0, BOTTOM), (x0, 0, BOTTOM)], lambda p, n: P['night'], 0, smooth=False, hint=Vector((0, 1, 0)))
    b.poly([(x0, Y_M, BOTTOM), (x1, Y_M, BOTTOM), (x1, 0, BOTTOM), (x0, 0, BOTTOM)], lambda p, n: P['night'], 0, smooth=False, hint=Vector((0, 0, -1)))
    rows = []
    z = -0.3
    while z > BOTTOM:
        xa = x0 + (indent(z) if fr.free_lo else 0.0)
        xb = x1 - (indent(z) if fr.free_hi else 0.0)
        rows.append([(xa, Y_M + 0.02, z), (xb, Y_M + 0.02, z)])
        z -= 0.9
    b.grid(rows, lambda p, n: shade(mixc(P['night'], P['violet'], 0.2), 0.8), 0, smooth=False, hint=Vector((0, -1, 0)))


def shard(b, x, y, z, dirv, r, ln, mat, rng, sides=5):
    glow = P['cyan'] if mat == 3 else P['violet_glow']
    b.crystal((x, y, z), dirv, r, ln, lambda p, n: mixc(shade(glow, 0.8 + 0.4 * max(0, -n.y)), hx('#ffffff'), max(0.0, (p.z - z) * 0 + 0.15)), mat,
              sides=sides, tip=0.3, taper=0.8, facet_jitter=0.1, seed=rng.randint(0, 999))


def frost_crystals(b, fr, rng, count=4):
    placed = []
    for _ in range(count):
        for _ in range(20):
            x = rng.uniform(fr.lo + 0.12, fr.hi - 0.12)
            if fr.free_lo:
                x = max(x, fr.lo + 0.2)
            if fr.free_hi:
                x = min(x, fr.hi - 0.2)
            if all(abs(x - q) > 0.14 for q in placed):
                placed.append(x)
                break
        else:
            continue
        x = placed[-1]
        ln = rng.uniform(0.16, 0.3)
        d = (rng.uniform(-0.35, 0.35), -0.55, -0.55)
        pale = rng.random() < 0.7
        b.crystal((x, Y_M - 0.28, -0.12), d, rng.uniform(0.035, 0.055), ln,
                  lambda p, n, pale=pale: mixc(P['frost_hi'] if pale else P['frost_v'], P['frost'], max(0.0, -n.y) * 0.3) if True else None, 1,
                  sides=5, tip=0.35, taper=0.75, seed=rng.randint(0, 999))


def ground_piece(name, kind, seed, veins=0.45, n_shards=3, n_frost=4, hang=True):
    fr = Frame(kind)
    b = Build(name, [M_BASALT, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V, M_VEIN])
    rng = random.Random(seed)
    cols = []
    if kind == 'mid':
        cols = [(-0.5, 0.0, -0.25, False, False), (0.0, 0.5, 0.25, False, False)]
    elif kind == 'endL':
        cols = [(fr.lo, 0.3, 0.05, True, False)]
    else:
        cols = [(-0.3, fr.hi, -0.05, False, True)]
    allg = []
    for i, (xl, xr, xri, fl, fh) in enumerate(cols):
        d, g = column(b, fr, xl, xr, xri, seed * 10 + i, fl, fh, veins=veins)
        allg += [(xri,) + gg for gg in g]
    lip(b, fr, seed)
    end_wall(b, fr)
    shell(b, fr)
    # shards pushing out of grooves
    gs = list(allg)
    rng.shuffle(gs)
    for k in range(min(n_shards, len(gs))):
        xri, zg, rr, hwl, hwr = gs[k]
        side = rng.choice([-1, 1])
        x = xri + side * rng.uniform(0.04, 0.1)
        ln = rng.uniform(0.26, 0.4)
        dd = Vector((side * 0.7, -0.45, rng.uniform(-0.5, 0.5))).normalized()
        # keep the whole crystal (base radius + length * lateral direction) inside the module's x range
        for _ in range(2):
            tip_x = x + dd.x * ln
            if tip_x > fr.hi - 0.09 or tip_x < fr.lo + 0.09 or not (fr.lo + 0.09 < x < fr.hi - 0.09):
                side = -side
                x = xri + side * 0.04
                dd = Vector((side * 0.7, -0.45, dd.z)).normalized()
        if not (fr.lo + 0.09 < x + dd.x * ln < fr.hi - 0.09):
            dd = Vector((0.0, -0.8, dd.z)).normalized()
            x = max(fr.lo + 0.1, min(fr.hi - 0.1, x))
        mat = 3 if k % 3 != 2 else 4
        shard(b, x, Y_M - 0.07, zg, dd, rng.uniform(0.05, 0.07), ln, mat, rng)
        sx_ = x + math.copysign(0.04, dd.x)
        if fr.lo + 0.09 < sx_ < fr.hi - 0.09:
            shard(b, sx_, Y_M - 0.06, zg - 0.02, (dd.x * 0.3, -0.7, dd.z - 0.5), 0.035, 0.16, 3 if mat == 4 else 4, rng)
    frost_crystals(b, fr, rng, n_frost)
    if hang and kind == 'mid':
        shard(b, 0.0, Y_M - 0.1, BOTTOM + 0.12, (0.05, -0.15, -1.0), 0.055, 0.36, 4, rng, sides=6)
    return b.to_object(name), fr


def ledge_piece(name, kind, variant, seed):
    fr = Frame(kind)
    b = Build(name, [M_BASALT, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V, M_VEIN])
    rng = random.Random(seed)
    x0, x1 = fr.lo, fr.hi
    free = dict(open_l=not fr.free_lo, open_r=not fr.free_hi, round_l=fr.free_lo, round_r=fr.free_hi, round_c=0.1)

    def glass(p, n):
        k = max(0.0, min(1.0, (p.z + 0.17) / 0.17))
        c = ramp([(0, P['frost_lo']), (0.5, P['frost']), (1, P['frost_hi'])], k)
        return shade(c, 0.6 + 0.4 * max(0.0, min(1.0, (p.y + 1.9) / -0.1)))
    pad(b, x0, x1, 0.0, -0.17, -1.9, -2.0, glass, 1, c=0.04, **free)
    pad(b, x0, x1, -0.165, -0.2, -1.92, -2.0, lambda p, n: mixc(P['cyan'], P['cyan_pale'], 0.4), 5, c=0.012, **free)

    def stone(p, n):
        k = max(0.0, min(1.0, (p.z + 0.38) / 0.18))
        c = ramp([(0, hx('#26306c')), (1, hx('#4d62aa'))], k)
        return shade(mixc(c, P['violet'], 0.15), 0.55 + 0.45 * max(0.0, min(1.0, (p.y + 1.9) / -0.09)))
    # two blocks so that the slab shows a basalt joint (joint at 0 on the Mid grid)
    bnds = [x0] + [j for j in [fr.offset - 0.5, fr.offset, fr.offset + 0.5] if x0 + 0.05 < j < x1 - 0.05] + [x1]
    for a, c_ in zip(bnds[:-1], bnds[1:]):
        o_l = abs(a - x0) < 1e-6 and not fr.free_lo
        o_r = abs(c_ - x1) < 1e-6 and not fr.free_hi
        pad(b, a, c_, -0.2, -0.38, -1.9, -1.99, stone, 0, c=0.04, open_l=False if not (o_l and False) else True, open_r=False, round_l=fr.free_lo and abs(a - x0) < 1e-6, round_r=fr.free_hi and abs(c_ - x1) < 1e-6, round_c=0.1)
    if variant == 'A':
        depth = lambda x: 0.52 * math.cos(math.pi * (x - fr.offset)) ** 2
    else:
        depth = lambda x: 0.36 * abs(math.sin(2 * math.pi * (x - fr.offset))) ** 0.9
    taper = lambda x: 1.0
    if fr.free_lo:
        taper = lambda x: smoothstep(0.0, 0.28, x - fr.lo) ** 0.6 if x < fr.lo + 0.28 else 1.0
    if fr.free_hi:
        taper = lambda x: smoothstep(0.0, 0.28, fr.hi - x) ** 0.6 if x > fr.hi - 0.28 else 1.0
    n = int(round((x1 - x0) * 10))
    ring_rows = []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        d = depth(x) * taper(x)
        row = []
        for j, th in enumerate([math.pi * t / 4 for t in range(5)]):
            jit = 0.0 if (d < 1e-4) else 0.03 * (vnoise(x * 6 + j, j * 2.1, 0, seed) - 0.5)
            row.append((x + jit * 0.5, -1.54 - 0.4 * math.cos(th) + jit, -0.38 - d * math.sin(th) * (1 + 6 * jit)))
        ring_rows.append(row)

    def keel(p, n):
        k = max(0.0, min(1.0, (-p.z - 0.38) / 0.52))
        c = ramp([(0, hx('#38458a')), (0.5, hx('#28306e')), (1.0, hx('#1b1f55'))], k)
        c = mixc(c, P['violet'], k * 0.35)
        return shade(c, 0.7 + 0.35 * max(0.0, -n.y))
    b.grid([[r[j] for r in ring_rows] for j in range(5)], keel, 2, smooth=False, hint=Vector((0, 0, -1)))
    b.poly([(x0, -2.0, 0), (x1, -2.0, 0), (x1, 0, 0), (x0, 0, 0)], lambda p, n: shade(P['frost'], 0.8), 1, smooth=False, hint=Vector((0, 0, 1)))
    b.poly([(x0, 0, 0), (x1, 0, 0), (x1, 0, -0.4), (x0, 0, -0.4)], lambda p, n: P['night'], 0, smooth=False, hint=Vector((0, 1, 0)))
    if variant == 'A':
        cx = 0.0 if kind == 'mid' else (fr.lo + 0.3 if kind == 'endL' else fr.hi - 0.3)
        shard(b, cx, -1.7, -0.78, (0.0, -0.1, -1.0), 0.06, 0.22, 4, rng, sides=6)
        shard(b, cx + 0.12, -1.9, -0.62, (0.5, -0.4, -0.8), 0.035, 0.16, 3, rng)
    else:
        for cx in ((-0.25, 0.25) if kind == 'mid' else ((fr.lo + 0.3,) if kind == 'endL' else (fr.hi - 0.3,))):
            shard(b, cx, -1.7, -0.58, (0.0, -0.1, -1.0), 0.045, 0.2, 3 if cx < 0 else 4, rng)
    frost_crystals(b, fr, rng, 3)
    return b.to_object(name), fr


def build_terrain():
    mids = {}
    for nm, sd in (('GroundMid_A', 11), ('GroundMid_B', 23), ('GroundMid_C', 37)):
        mids[nm], fr = ground_piece(nm, 'mid', sd, veins=0.08, n_shards=2, n_frost=3)
    eL, frl = ground_piece('GroundEndL', 'endL', 51, veins=0.16, n_shards=1, n_frost=3)
    eR, frr = ground_piece('GroundEndR', 'endR', 67, veins=0.16, n_shards=1, n_frost=3)
    lm = {}
    lm['LedgeMid_A'], fa = ledge_piece('LedgeMid_A', 'mid', 'A', 101)
    lm['LedgeMid_B'], fb = ledge_piece('LedgeMid_B', 'mid', 'B', 117)
    leL, fl = ledge_piece('LedgeEndL', 'endL', 'A', 131)
    leR, fr_ = ledge_piece('LedgeEndR', 'endR', 'B', 149)
    for nm, o in mids.items():
        finish_tile(o, Frame('mid'), [], rays=14, distance=0.4, strength=0.7, floor=0.35)
    finish_tile(eL, frl, [(mids['GroundMid_B'], (0.8, 0, 0))], rays=14, distance=0.4, strength=0.7, floor=0.35)
    finish_tile(eR, frr, [(mids['GroundMid_C'], (-0.8, 0, 0))], rays=14, distance=0.4, strength=0.7, floor=0.35)
    for nm, o in lm.items():
        finish_tile(o, Frame('mid'), [], rays=14, distance=0.35, strength=0.6, floor=0.4)
    finish_tile(leL, fl, [(lm['LedgeMid_B'], (0.8, 0, 0))], rays=14, distance=0.35, strength=0.6, floor=0.4)
    finish_tile(leR, fr_, [(lm['LedgeMid_A'], (-0.8, 0, 0))], rays=14, distance=0.35, strength=0.6, floor=0.4)
    out = dict(mids)
    out.update({'GroundEndL': eL, 'GroundEndR': eR})
    out.update(lm)
    out.update({'LedgeEndL': leL, 'LedgeEndR': leR})
    unify_seams(seam_items({'GroundMid_A': (mids['GroundMid_A'], 'mid'), 'GroundMid_B': (mids['GroundMid_B'], 'mid'), 'GroundMid_C': (mids['GroundMid_C'], 'mid'),
                            'GroundEndL': (eL, 'endL'), 'GroundEndR': (eR, 'endR')}))
    for ob_, xs_ in ((mids['GroundMid_A'], [-0.5, 0.5]), (mids['GroundMid_B'], [-0.5, 0.5]), (mids['GroundMid_C'], [-0.5, 0.5]), (eL, [0.3]), (eR, [-0.3])):
        set_seam_colors(ob_, xs_, lambda co: shade(valley_color(co), 0.8))
    unify_seams(seam_items({'LedgeMid_A': (lm['LedgeMid_A'], 'mid'), 'LedgeMid_B': (lm['LedgeMid_B'], 'mid'), 'LedgeEndL': (leL, 'endL'), 'LedgeEndR': (leR, 'endR')}))
    for nm, o in out.items():
        nodes[nm] = o
        ALL_TOP.append(o)
    notes = {
        'GroundMid_A': 'tileable 1.0 m module, top flat at Z=0 (game y=0), 6.4 m deep mass; valleys sit on the seams',
        'GroundMid_B': 'tileable 1.0 m module, same seams as A/C', 'GroundMid_C': 'tileable 1.0 m module, same seams as A/B',
        'GroundEndL': '0.6 m rounded cliff end; free side at local x=-0.3, seam (joins a GroundMid left edge) at x=+0.3',
        'GroundEndR': '0.6 m rounded cliff end; free side at local x=+0.3, seam (joins a GroundMid right edge) at x=-0.3',
        'LedgeMid_A': 'tileable 1.0 m floating slab, 0.38 m thick, rock keel down to 0.9 m at x=0',
        'LedgeMid_B': 'tileable 1.0 m floating slab, two keels at x=+-0.25',
        'LedgeEndL': '0.6 m slab end, free side at x=-0.3', 'LedgeEndR': '0.6 m slab end, free side at x=+0.3',
    }
    for nm, o in out.items():
        info[nm] = manifest_entry(o, 'top-centre: x centre, top surface z=0, back plane y=0 (front face at Y=-2 = game z+2)', notes[nm])


if 'terrain' in PARTS:
    build_terrain()

# ----------------------------------------------------------------------------------------------------------------------
# backdrop props
# ----------------------------------------------------------------------------------------------------------------------
M_GLASS = mat_std('GlassShell', rough=0.08, emissive=hx('#5fc4ff'), strength=0.22, alpha=True)
M_UNLIT = mat_unlit('SkyUnlit')
M_LEAFD = mat_std('DarkFrond', rough=0.6)
M_HALO = mat_unlit('HaloUnlit')

TINTS = [
    (hx('#2a1f8a'), hx('#4f86ff'), hx('#a9ecff')),     # indigo -> periwinkle -> ice
    (hx('#4a1f94'), hx('#a56bff'), hx('#e6ccff')),     # violet -> orchid -> pale
    (hx('#0e4a86'), hx('#22c4ff'), hx('#c8f7ff')),     # deep cyan -> cyan -> ice
]
CORE_MAT = {0: 3, 1: 4, 2: 3}


def shell_color(base, d, ln, tint, a0=0.78, a1=0.34):
    deep, mid, pale = TINTS[tint]
    base = Vector(base)
    d = Vector(d).normalized()

    def f(p, n):
        t = max(0.0, min(1.0, (p - base).dot(d) / ln))
        c = ramp([(0.0, deep), (0.5, mid), (1.0, pale)], t)
        c = shade(c, 0.75 + 0.4 * max(0.0, n.z * 0.5 + 0.5) + 0.15 * max(0.0, -n.y))
        return (c[0], c[1], c[2], a0 + (a1 - a0) * t ** 0.8)
    return f


def glass_crystal(b, base, d, r, ln, rng, tint=0, sides=6, shell_mat=0, twist=0.0, core=True):
    base = Vector(base)
    d = Vector(d).normalized()
    b.crystal(base, d, r, ln, shell_color(base, d, ln, tint), shell_mat, sides=sides, tip=0.24, taper=0.86, mid=0.55, twist=twist,
              facet_jitter=0.12, seed=rng.randint(0, 9999), smooth=False)
    if core:
        deep, mid, pale = TINTS[tint]
        cmat = CORE_MAT[tint] + 0
        cb = base + d * (ln * 0.03)
        b.crystal(cb, d, r * 0.5, ln * 0.88, lambda p, n: mixc(mid, hx('#ffffff'), 0.3 + 0.4 * max(0.0, min(1.0, (p - base).dot(d) / ln))), cmat, sides=5, tip=0.3, taper=0.95,
                  seed=rng.randint(0, 9999), smooth=False, cap_base=False)


def rock_pile_color(seed, frost=0.8, lo=0.0, hi=3.0):
    def f(p, n):
        t = max(0.0, min(1.0, (p.z - lo) / (hi - lo)))
        c = ramp([(0.0, hx('#2a2c58')), (0.4, hx('#454c80')), (0.8, hx('#6b78a8')), (1.0, hx('#9aa8cf'))], t)
        c = mixc(c, P['violet'], 0.1 + 0.15 * vnoise(p.x * 1.3, p.y * 1.3, p.z, seed))
        top = max(0.0, n.z - 0.2) * (0.55 + 0.9 * vnoise(p.x * 1.8, p.y * 1.8, 0, seed + 2)) * frost
        c = mixc(c, P['frost'], min(1.0, top * 1.4))
        c = mixc(c, P['frost_hi'], max(0.0, top - 0.55))
        return shade(c, 0.75 + 0.35 * max(0.0, -n.y))
    return f


def make_crystal(name, seed, specs, rock_r, rock_h):
    b = Build(name, [M_GLASS, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V])
    rng = random.Random(seed)
    b.blob((0, 0, rock_h * 0.3), (rock_r, rock_r * 0.8, rock_h), rock_pile_color(seed, 0.9, 0.0, rock_h * 1.2), 2, seed=seed, amp=0.22, subdiv=2, smooth=True, floor=0.0, sharp=0.4)
    for sp in specs:
        x, y, tilt, az, ln, r, tint = sp
        d = Vector((math.sin(tilt) * math.cos(az), math.sin(tilt) * math.sin(az), math.cos(tilt)))
        glass_crystal(b, (x, y, rock_h * 0.2), d, r, ln, rng, tint, sides=6, twist=0.25)
    return b


ROCK_RAMP = [(0.0, hx('#3a3f72')), (0.3, hx('#5a649a')), (0.65, hx('#8290c0')), (1.0, hx('#b3c0e4'))]


def island_color(seed, top_z, bottom_z, cap=0.9):
    def f(p, n):
        t = max(0.0, min(1.0, (p.z - bottom_z) / (top_z - bottom_z)))
        c = ramp(ROCK_RAMP, t)
        c = mixc(c, P['violet'], 0.1 + 0.2 * vnoise(p.x * 0.5, p.y * 0.5, p.z * 0.5, seed))
        c = shade(c, 0.88 + 0.16 * math.sin(p.z * 3.2 + 3 * vnoise(p.x * 0.4, p.y * 0.4, 0, seed)))
        ridge = abs(fbm(p.x * 0.55 + 4, p.y * 0.55 + 9, p.z * 0.45, seed + 8, 2) - 0.5)
        c = shade(c, 0.62 + 0.5 * smoothstep(0.0, 0.1, ridge))
        # frosty cap: a band under the rim whose lower edge is scalloped by noise
        edge = top_z - cap - 0.9 * vnoise(p.x * 0.9, p.y * 0.9, 0, seed + 4) - 0.35 * max(0.0, n.z)
        k = smoothstep(edge - 0.25, edge + 0.25, p.z)
        c = mixc(c, mixc(P['frost'], P['frost_hi'], max(0.0, n.z)), k)
        return shade(c, 0.75 + 0.35 * max(0.0, -n.y))
    return f


def make_isle(name, seed, R, depth, crystals=4, roots=4, flat=0.4):
    b = Build(name, [M_GLASS, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V])
    rng = random.Random(seed)
    top = depth
    s_ = depth / 7.0
    dome = 0.9 + 0.25 * R / 5
    prof = [(0.0, top + dome), (0.3 * R, top + dome * 0.95), (0.62 * R, top + dome * 0.6), (0.88 * R, top + dome * 0.22), (R, top - 0.1), (1.0 * R, top - 0.6),
            (0.93 * R, top - 1.4 * s_), (0.82 * R, top - 2.4 * s_), (0.7 * R, top - 3.3 * s_), (0.56 * R, top - 4.3 * s_), (0.4 * R, top - 5.2 * s_), (0.26 * R, top - 6.0 * s_),
            (0.13 * R, top - 6.7 * s_), (0.04 * R, top - 7.2 * s_), (0.0, top - 7.5 * s_)]
    b.lumpy_lathe(prof, island_color(seed, top + dome, top - 7.5 * s_), 2, sides=28, amp=0.2, freq=2.2, seed=seed, smooth=True, ellipse=0.72, cap0=False)
    # hanging boulders stuck to the underside
    for k in range(7):
        a = TAU * (k + rng.random() * 0.6) / 7
        t = rng.uniform(0.25, 0.85)
        zz = top - (1.4 + 5.0 * t) * s_
        rr = R * (0.9 - 0.8 * t) * 0.92
        rad = rng.uniform(0.5, 1.2) * (R / 5.5) * (1.0 - 0.45 * t)
        b.blob((math.cos(a) * rr, math.sin(a) * rr * 0.72, zz), (rad, rad * 0.9, rad * 1.3), island_color(seed + k, top + dome, top - 7.5 * s_), 2, seed=seed + k, amp=0.3, subdiv=1, smooth=True)
    # frost icicle fringe hanging from the rim
    for k in range(22):
        a = TAU * k / 22 + rng.uniform(-0.05, 0.05)
        rr = R * 0.99
        ln = rng.uniform(0.5, 1.6)
        b.cone((math.cos(a) * rr, math.sin(a) * rr * 0.72, top - 0.35), (0.0, 0, -1), rng.uniform(0.13, 0.22), 0.0, ln,
               lambda p, n: ramp([(0, P['frost_hi']), (1, P['frost_lo'])], max(0.0, min(1.0, (top - 0.35 - p.z) / 1.6))), 1, sides=4, smooth=False, cap0=False, cap1=False)
    # glowing cracks running down the underside
    for k in range(3):
        a = TAU * (k + 0.2) / 3 + rng.uniform(-0.3, 0.3)
        pts = []
        for i in range(7):
            t = 0.1 + 0.8 * i / 6
            zz = top - (0.8 + 6.2 * t) * s_
            rr = R * (1.0 - 0.95 * t ** 1.05) * 1.0
            aa = a + 0.25 * math.sin(i * 1.7 + k)
            pts.append((math.cos(aa) * rr * 1.0, math.sin(aa) * rr * 0.72 * 1.0 - 0.0, zz))
        # push the vein out of the surface by moving it along the outward direction
        out_pts = [(x * 1.07, y * 1.07 - 0.05, z) for x, y, z in pts]
        b.tube(out_pts, [0.09, 0.09, 0.08, 0.07, 0.06, 0.05, 0.03], lambda p, n: mixc(P['cyan'], hx('#ffffff'), 0.3), 3, sides=4, segs_per=2, cap0=False)
    # crystals on the island top (glass + glowing core), plus a few on the underside
    for k in range(crystals):
        a = TAU * (k + rng.uniform(-0.2, 0.2)) / crystals + 0.4
        rr = R * rng.uniform(0.12, 0.55)
        ln = rng.uniform(1.4, 3.8) * (R / 5.0)
        tilt = rng.uniform(-0.35, 0.35)
        d = Vector((math.sin(tilt), rng.uniform(-0.1, 0.1), math.cos(tilt)))
        glass_crystal(b, (math.cos(a) * rr, math.sin(a) * rr * 0.7, top + dome * 0.7), d, rng.uniform(0.3, 0.55) * (R / 5.0), ln, rng, rng.choice([0, 1, 2]), sides=6, twist=0.2)
    for k in range(3):
        a = TAU * (k + 0.6) / 3
        t = rng.uniform(0.3, 0.6)
        zz = top - (1.4 + 5.0 * t) * s_
        rr = R * (0.9 - 0.8 * t)
        ln = rng.uniform(1.0, 1.8) * (R / 5.0)
        d = Vector((math.cos(a) * 0.55, math.sin(a) * 0.4 - 0.4, -0.75))
        glass_crystal(b, (math.cos(a) * rr * 0.9, math.sin(a) * rr * 0.65 - 0.2, zz), d, 0.22 * (R / 5.0), ln, rng, 1, sides=5)
    # hanging roots with glowing tips
    for k in range(roots + 3):
        a = TAU * (k + rng.random() * 0.5) / (roots + 3)
        rr = R * rng.uniform(0.1, 0.5)
        zs = top - rng.uniform(2.4, 5.0) * s_
        ln = rng.uniform(2.2, 4.6)
        sx, sy = math.cos(a) * rr * 0.65, math.sin(a) * rr * 0.4 - 0.1
        pts = [(sx, sy, zs), (sx + rng.uniform(-0.5, 0.5), sy, zs - ln * 0.35), (sx + rng.uniform(-0.9, 0.9), sy - 0.1, zs - ln * 0.7), (sx + rng.uniform(-0.7, 0.7), sy - 0.15, zs - ln)]
        b.tube(pts, [0.24, 0.17, 0.1, 0.04], lambda p, n: mixc(hx('#38337e'), hx('#7a68c8'), max(0.0, n.z) * 0.3 + (1 - (p.z - (zs - ln)) / ln) * 0.2), 2, sides=6, segs_per=2, cap0=False)
        b.sphere(pts[-1], (0.11, 0.11, 0.15), lambda p, n: hx('#e6fbff'), 3 if k % 2 == 0 else 4, seg=6, rings=4)
    return b


def make_arch():
    b = Build('GlassArch_A', [M_GLASS, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V])
    rng = random.Random(808)
    cz, r = 6.0, 3.4
    # pillars: basalt drums with frost caps
    for sx in (-1, 1):
        x = sx * r
        for i in range(5):
            z0, z1 = i * 1.2, (i + 1) * 1.2
            w = 1.0 - 0.04 * i
            b.box((x, 0, (z0 + z1) / 2), (w + 0.1 * (i % 2), 1.2, 1.2), lambda p, n, i=i: shade(mixc(hx('#26306c'), hx('#5668b0'), 0.15 * i + 0.25 * (p.z % 1.2) / 1.2), 0.8 + 0.3 * max(0, -n.y)), 2, smooth=True, bevel=0.1)
        # glowing inlay strip
        b.box((x, -0.62, 3.0), (0.14, 0.04, 5.2), lambda p, n: P['cyan'], 3, smooth=False)
    # arch ring: hex cross-section tube along a semicircle (glass shell + emissive core)
    def ring_path(rad, n=24):
        return [(rad * math.cos(math.pi - math.pi * i / n), 0.0, cz + rad * math.sin(math.pi - math.pi * i / n)) for i in range(n + 1)]
    path = [Vector(p) for p in ring_path(r)]
    rings = ring_frames(path, [0.5 + 0.1 * math.sin(math.pi * i / 24) for i in range(25)], 6, rot=0.3)
    b.loft(rings, lambda p, n: (*ramp([(0, hx('#4a3cb0')), (0.5, hx('#78a2ff')), (1, hx('#c8f0ff'))], max(0.0, min(1.0, (p.z - 5.5) / 4.0))), 0.62), 0, smooth=False, closed=True, cap0=True, cap1=True)
    rings2 = ring_frames(path, [0.2 + 0.05 * math.sin(math.pi * i / 24) for i in range(25)], 5, rot=0.3)
    b.loft(rings2, lambda p, n: mixc(P['cyan'], hx('#ffffff'), 0.4), 3, smooth=False, closed=True, cap0=False, cap1=False)
    # keystone crystal and pillar spires
    glass_crystal(b, (0, 0, cz + r + 0.3), (0, 0, 1), 0.55, 2.8, rng, 2, sides=6)
    for sx in (-1, 1):
        glass_crystal(b, (sx * r, 0, 6.0), (sx * 0.12, 0, 1), 0.52, 3.4, rng, 0, sides=6)
        glass_crystal(b, (sx * (r + 0.9), -0.2, 0.2), (sx * 0.5, -0.1, 1), 0.3, 2.2, rng, 1, sides=6)
        glass_crystal(b, (sx * (r - 0.8), -0.4, 0.2), (-sx * 0.35, -0.1, 1), 0.22, 1.5, rng, 2, sides=5)
    # floating shards in the opening
    for k in range(6):
        a = math.pi * (0.15 + 0.7 * k / 5)
        rr = r - 1.1 + rng.uniform(-0.25, 0.25)
        cx, cz2 = rr * math.cos(a), cz + rr * math.sin(a) * 0.9
        d = Vector((math.cos(a), 0, math.sin(a)))
        b.crystal((cx, rng.uniform(-0.3, 0.3), cz2), d, 0.12, 0.55, lambda p, n: mixc(P['cyan'], P['cyan_pale'], 0.3), 3 if k % 2 == 0 else 4, sides=4, tip=0.4, smooth=False)
    return b.to_object('GlassArch_A')


def make_star_spire():
    b = Build('StarSpire_A', [M_GLASS, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V, M_HALO])
    rng = random.Random(909)
    # stepped basalt plinth with crystals
    for i, (w, h) in enumerate(((3.6, 0.9), (2.8, 0.9), (2.1, 0.8))):
        z0 = sum(hh for _, hh in ((3.6, 0.9), (2.8, 0.9), (2.1, 0.8))[:i])
        b.box((0, 0, z0 + h / 2), (w, w * 0.8, h), lambda p, n, i=i: shade(mixc(hx('#26306c'), hx('#6578bf'), 0.2 * i + (p.z - z0) * 0.3), 0.8 + 0.3 * max(0, -n.y)), 2, smooth=True, bevel=0.12)
    # spiral spire: octagonal twisted prism, glass shell + core
    zb, H = 2.6, 8.4
    rings = []
    rings2 = []
    steps = 12
    for i in range(steps + 1):
        t = i / steps
        rad = 0.95 * (1 - t) ** 0.9 + 0.1
        ang = t * 1.4
        c = Vector((0, 0, zb + H * t))
        rings.append([c + Vector((math.cos(ang + TAU * k / 8) * rad, math.sin(ang + TAU * k / 8) * rad, 0)) for k in range(8)])
        rr2 = rad * 0.4
        rings2.append([c + Vector((math.cos(ang + TAU * k / 6) * rr2, math.sin(ang + TAU * k / 6) * rr2, 0)) for k in range(6)])
    b.loft(rings, lambda p, n: (*ramp([(0, hx('#3b3a9e')), (0.5, hx('#7a98ff')), (1, hx('#e2f6ff'))], (p.z - zb) / H), 0.9 - 0.4 * (p.z - zb) / H), 0, smooth=False, closed=True, cap0=True)
    b.loft(rings2, lambda p, n: mixc(P['cyan'], P['violet_glow'], (p.z - zb) / H), 3, smooth=False, closed=True)
    # star at the top: 8-point star prism
    zs = zb + H + 1.1
    pts = []
    for k in range(16):
        a = TAU * k / 16 + math.pi / 2
        rr = 1.45 if k % 2 == 0 else 0.55
        pts.append((math.cos(a) * rr, zs + math.sin(a) * rr))
    b.prism(pts, -0.22, 0.22, lambda p, n: mixc(hx('#aef2ff'), hx('#ffffff'), 0.5), 3, smooth=False)
    b.prism([(x * 0.6, (z - zs) * 0.6 + zs) for x, z in pts], -0.34, 0.34, lambda p, n: hx('#ffffff'), 3, smooth=False)
    # halo (unlit alpha) behind the star
    segs = 20
    rows = [[(0.0, 0.3, zs)] * 1]
    ring_rows = []
    for rad, a_ in ((0.0, 0.55), (0.9, 0.42), (1.8, 0.2), (2.8, 0.0)):
        ring_rows.append([(math.cos(TAU * k / segs) * rad, 0.3, zs + math.sin(TAU * k / segs) * rad) for k in range(segs)])
    alph = [0.55, 0.42, 0.2, 0.0]
    hb = {}
    b.grid(ring_rows, lambda p, n: (0.55, 0.9, 1.0, max(0.0, 0.5 * (1 - min(1.0, math.hypot(p.x, p.z - zs) / 2.8)) ** 1.4)), 5, smooth=False, closed_u=True, hint=Vector((0, -1, 0)))
    # orbiting broken rings (static) and floating shards
    for k, (rad, zz, tilt) in enumerate(((2.4, zb + 2.6, 0.35), (2.0, zb + 5.0, -0.3), (1.6, zb + 7.2, 0.5))):
        a0 = k * 1.7
        b.annulus(rad + 0.14, rad - 0.14, -0.14, 0.14, a0, a0 + 2.9, 16, lambda p, n: mixc(hx('#7fd8ff'), hx('#d4f8ff'), 0.4 + 0.4 * max(0, -n.y)), 1, smooth=False, cx=0.0, cz=zz)
    for k in range(5):
        a = TAU * k / 5 + 0.3
        glass_crystal(b, (math.cos(a) * 2.6, math.sin(a) * 1.4, 0.7), (math.cos(a) * 0.3, math.sin(a) * 0.2, 1), 0.2, rng.uniform(1.0, 2.0), rng, k % 3, sides=5)
    return b.to_object('StarSpire_A')


def make_rock_o(name, radii, seed, h):
    b = Build(name, [M_GLASS, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V])
    b.blob((0, 0, h * 0.42), radii, rock_pile_color(seed, 1.0, 0.0, h * 1.1), 2, seed=seed, amp=0.22, freq=1.5, subdiv=3, smooth=True, floor=0.0, sharp=0.5)
    rng = random.Random(seed)
    for k in range(2):
        a = rng.uniform(-1.0, 1.0)
        b.crystal((math.sin(a) * radii[0] * 0.5, -math.cos(a) * radii[1] * 0.6, h * 0.55), (math.sin(a) * 0.4, -0.5, 0.9), 0.14, rng.uniform(0.5, 0.9), lambda p, n: mixc(P['cyan'], P['cyan_pale'], 0.25), 3 if k == 0 else 4,
                  sides=5, tip=0.3, smooth=False)
    return b.to_object(name)


def make_aurora():
    b = Build('Aurora_A', [M_UNLIT])
    W, H = 28.0, 9.0
    nx, nz = 56, 7
    rows = []
    for j in range(nz + 1):
        t = j / nz
        row = []
        for i in range(nx + 1):
            x = -W / 2 + W * i / nx
            s = math.sin(TAU * x / 14.0 + 0.6) * 0.9 + math.sin(TAU * x / 6.0 + 1.9) * 0.35
            row.append((x, 0.0, t * H + s * (0.4 + t) * 0.7))
        rows.append(row)

    def col(p, n):
        t = max(0.0, min(1.0, p.z / (H + 1.0)))
        env = max(0.0, math.sin(math.pi * (p.x + W / 2) / W)) ** 0.6
        streak = 0.62 + 0.38 * math.sin(p.x * 2.3 + 0.4 * math.sin(p.x * 0.6)) * math.sin(p.x * 0.9 + 1.0)
        c = ramp([(0.0, hx('#5cf5b0')), (0.35, hx('#38e0d0')), (0.7, hx('#6f8cff')), (1.0, hx('#b07bff'))], t)
        a = smoothstep(0.0, 0.12, t) * (1 - smoothstep(0.35, 1.0, t)) ** 1.3
        return (c[0], c[1], c[2], 0.78 * a * env * streak)
    b.grid(rows, col, 0, smooth=False, hint=Vector((0, -1, 0)))
    # a second, thinner veil offset in depth for layering
    rows2 = []
    for j in range(5):
        t = j / 4
        rows2.append([(-W / 2 + W * i / nx, 0.4, 0.6 + t * (H - 1.5) + (math.sin(TAU * (-W / 2 + W * i / nx) / 9.0 + 2.0) * 0.6) * (0.4 + t)) for i in range(nx + 1)])

    def col2(p, n):
        t = max(0.0, min(1.0, p.z / H))
        env = max(0.0, math.sin(math.pi * (p.x + W / 2) / W)) ** 0.8
        c = ramp([(0.0, hx('#7affd0')), (0.5, hx('#5aa0ff')), (1.0, hx('#c0a0ff'))], t)
        return (c[0], c[1], c[2], 0.35 * smoothstep(0.0, 0.2, t) * (1 - smoothstep(0.3, 1.0, t)) * env)
    b.grid(rows2, col2, 0, smooth=False, hint=Vector((0, -1, 0)))
    return b.to_object('Aurora_A')


def make_mist():
    b = Build('Mist_A', [M_UNLIT])
    W, H = 30.0, 5.0
    for layer, (yoff, amp, hgt, tint) in enumerate(((0.0, 0.5, 5.0, '#a4b0ea'), (0.5, 0.38, 3.6, '#c7d0ff'), (1.0, 0.3, 2.4, '#e1e6ff'))):
        nx, nz = 30, 6
        rows = []
        for j in range(nz + 1):
            t = j / nz
            rows.append([(-W / 2 + W * i / nx, yoff, hgt * t) for i in range(nx + 1)])
        seed = layer * 17 + 3

        def col(p, n, amp=amp, hgt=hgt, tint=tint, seed=seed):
            u = (p.x / (W / 2))
            v = p.z / hgt
            edge = max(0.0, 1 - u * u) ** 1.2
            vert = math.sin(math.pi * min(1.0, max(0.0, v))) ** 1.2 * (1.0 - 0.15 * v)
            puff = 0.55 + 0.45 * vnoise(p.x * 0.35, p.z * 0.9, 0, seed)
            c = hx(tint)
            return (c[0], c[1], c[2], amp * edge * vert * puff)
        b.grid(rows, col, 0, smooth=False, hint=Vector((0, -1, 0)))
    return b.to_object('Mist_A')


def make_leaf_fg_o(name, seed, nfronds, hmin, hmax, spread, crystals=3):
    b = Build(name, [M_LEAFD, M_FROST, M_ROCK, M_SHARD_C, M_SHARD_V])
    rng = random.Random(seed)
    for i in range(nfronds):
        a = (i / max(1, nfronds - 1) - 0.5) * 2
        h = rng.uniform(hmin, hmax)
        lean = a * 1.0 + rng.uniform(-0.2, 0.2)
        y = rng.uniform(-0.3, 0.3)
        sx = a * spread * 0.3
        pts = [(sx, y, 0.0), (sx + lean * 0.7, y, h * 0.4), (sx + lean * 2.2, y + 0.05, h * 0.74), (sx + lean * 3.6 + math.copysign(0.5, a), y + 0.1, h * 0.86), (sx + lean * 4.4 + math.copysign(1.0, a), y + 0.12, h * 0.8)]
        path, _ = catmull(pts, [0] * len(pts), 4)
        n = len(path)
        for k in range(3, n - 1):
            t = k / (n - 1)
            tg = (path[min(n - 1, k + 1)] - path[k - 1]).normalized()
            side = tg.cross(Vector((0, -1, 0))).normalized()
            ln = (1.05 - 0.75 * t) * (h / 6.0) * 1.0
            for sgn in (-1, 1):
                p0 = path[k]
                tip = p0 + side * sgn * ln + tg * ln * 0.55 + Vector((0, 0, -ln * 0.28))
                wid = ln * 0.2
                a_ = p0 + tg * wid
                c_ = p0 - tg * wid
                b.poly([a_, tip, c_], lambda p, nn, t=t: mixc(mixc(hx('#0a0d2e'), hx('#1a2060'), 0.5), hx('#2fc5d9'), max(0.0, (p - p0).length / ln - 0.55) * 0.9 * 0.4), 0, smooth=False, hint=Vector((0, -1, 0)))
        b.tube([Vector(p) for p in pts], [0.07, 0.06, 0.05, 0.035, 0.02], lambda p, n: shade(hx('#141a4a'), 0.8 + 0.4 * max(0, n.z)), 0, sides=4, segs_per=2, cap0=False)
    for k in range(crystals):
        a = (k / max(1, crystals - 1) - 0.5) * 2
        d = Vector((a * 0.25, -0.05, 1))
        b.crystal((a * spread * 0.45, rng.uniform(-0.3, 0.2), 0.0), d, rng.uniform(0.28, 0.4), rng.uniform(hmin * 0.35, hmin * 0.75),
                  lambda p, n: mixc(hx('#12163f'), hx('#4a5ad0'), max(0.0, n.z * 0.4 + 0.2) + 0.3 * max(0, -n.y)), 2, sides=5, tip=0.3, smooth=False)
    return b.to_object(name)


def ground_to_zero(obj):
    bpy.context.view_layer.update()
    minz = min(v.co.z for v in obj.data.vertices)
    for v in obj.data.vertices:
        v.co.z -= minz
    return -minz


def finish_prop(objs, rays=12, distance=1.0, strength=0.55, floor=0.45, smooth=1, shifts=()):
    bake_ao(objs, shifts=shifts, rays=rays, distance=distance, strength=strength, smooth=smooth, floor=floor)


def build_props():
    notes = {}
    for nm, sd, specs, rr, rh in (
        ('Crystal_A', 21, [(0, 0, 0.04, 0.4, 15.4, 1.15, 0), (1.3, 0.5, 0.32, 0.2, 11.0, 0.8, 2), (-1.4, 0.3, -0.38, 0.0, 8.5, 0.7, 1), (0.8, -0.9, 0.55, -0.6, 5.5, 0.5, 0),
                                       (-0.6, -0.8, -0.6, 0.5, 4.2, 0.4, 2), (2.0, 0.0, 0.8, 0.0, 3.0, 0.32, 1)], 2.4, 1.1),
        ('Crystal_B', 22, [(0, 0, 0.1, 0.0, 10.0, 0.85, 2), (-1.1, 0.3, -0.42, 0.4, 6.8, 0.58, 0), (1.0, -0.4, 0.5, 0.2, 5.4, 0.5, 1), (0.4, 0.8, 0.12, 1.0, 3.6, 0.36, 2)], 1.9, 0.9),
        ('Crystal_C', 23, [(0, 0, 0.0, 0.0, 6.2, 0.6, 1), (-0.8, 0.0, -0.4, 0.0, 4.2, 0.42, 0), (0.7, 0.3, 0.45, 0.0, 3.6, 0.4, 2), (0.0, -0.7, 0.2, 1.0, 2.6, 0.3, 0), (1.3, -0.1, 0.8, 0.0, 1.8, 0.24, 1)], 1.5, 0.7),
    ):
        b = make_crystal(nm, sd, specs, rr, rh)
        o = b.to_object(nm)
        finish_prop([o], distance=0.8, rays=8, floor=0.55)
        nodes[nm] = o
    for nm, sd, R, depth, nc, nr in (('FloatIsle_A', 31, 5.2, 7.4, 4, 4), ('FloatIsle_B', 32, 4.2, 6.6, 3, 3), ('FloatIsle_C', 33, 6.4, 8.0, 5, 5)):
        b = make_isle(nm, sd, R, depth, nc, nr)
        o = b.to_object(nm)
        ground_to_zero(o)
        finish_prop([o], distance=1.2, rays=8, floor=0.5)
        nodes[nm] = o
    ga = make_arch()
    finish_prop([ga], distance=0.8, rays=8, floor=0.55)
    nodes['GlassArch_A'] = ga
    ss = make_star_spire()
    finish_prop([ss], distance=0.8, rays=8, floor=0.55)
    nodes['StarSpire_A'] = ss
    for nm, rad, sd, h in (('Rock_A', (1.9, 1.3, 1.5), 91, 2.6), ('Rock_B', (1.3, 1.0, 1.0), 97, 1.8)):
        r = make_rock_o(nm, rad, sd, h)
        finish_prop([r], distance=0.5, rays=10, floor=0.5)
        nodes[nm] = r
    nodes['Aurora_A'] = make_aurora()
    nodes['Mist_A'] = make_mist()
    la = make_leaf_fg_o('Leaf_Fg_A', 701, 7, 4.5, 7.0, 4.5)
    lb = make_leaf_fg_o('Leaf_Fg_B', 713, 6, 6.5, 9.0, 3.0, crystals=4)
    nodes['Leaf_Fg_A'], nodes['Leaf_Fg_B'] = la, lb
    notes = {
        'Crystal_A': 'tall glass crystal spire cluster 16 m (alpha-blended shells + emissive cores)', 'Crystal_B': 'crystal cluster 10 m', 'Crystal_C': 'crystal cluster 6 m',
        'FloatIsle_A': 'floating island, origin at the lowest hanging tip; top surface about 7.5 m above the origin', 'FloatIsle_B': 'floating island (smaller)', 'FloatIsle_C': 'floating island (widest, 14 m)',
        'GlassArch_A': 'glowing glass arch, opening 6.8 m wide x 6 m to the spring line (centre height 9.4 m)', 'StarSpire_A': 'stepped plinth + twisted spire + emissive 8-point star with an alpha halo',
        'Rock_A': 'slate boulder with frost and small shards', 'Rock_B': 'small slate boulder', 'Aurora_A': 'alpha-blended unlit ribbon, 28 m wide x ~9 m, y-layered veil',
        'Mist_A': 'alpha-blended unlit fog bank, 30 m wide x 5 m, three soft layers', 'Leaf_Fg_A': 'dark foreground ferns + crystals', 'Leaf_Fg_B': 'taller dark foreground ferns + crystals',
    }
    for nm, o in nodes.items():
        if nm in notes:
            info[nm] = manifest_entry(o, 'base centre (x centre, y centre, z=0 at the base)', notes[nm])


if 'props' in PARTS:
    build_props()


if __name__ == '__main__':
    order = ['GroundMid_A', 'GroundMid_B', 'GroundMid_C', 'GroundEndL', 'GroundEndR', 'LedgeMid_A', 'LedgeMid_B', 'LedgeEndL', 'LedgeEndR']
    names = [n for n in order if n in nodes] + [n for n in nodes if n not in order]
    export('env_orage.glb', [nodes[n] for n in names], {n: info[n] for n in names})
    tot = 0
    for n in names:
        print('%-14s tris %5d  size %.2f x %.2f x %.2f' % (n, info[n]['tris'], info[n]['width'], info[n]['height'], info[n]['depth']))
        tot += info[n]['tris']
    print('TOTAL tris', tot, 'time %.1fs' % (time.time() - T0))
