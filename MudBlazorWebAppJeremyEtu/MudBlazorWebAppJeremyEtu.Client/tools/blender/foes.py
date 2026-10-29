"""Foes + projectiles of Journey Next "Echos" v2: Ronceur, Carapace, Tireur, Luciole, Gardien-racine, shots.

Run (all models, uses Cycles CPU for the AO bake):   tools/blender/run.sh tools/blender/foes.py
One or more models:                                  tools/blender/run.sh tools/blender/foes.py -- ronceur tireur
(FOES_AO=0 skips the AO bake, FOES_DUMP=<dir> dumps the atlases as PNG, FOES_WEBP=<q> sets the WebP quality.)

ORIGINAL DESIGN NOTES (nothing here copies another game's character):
  * Ronceur   - grumpy bramble-snail: a ridged slate-blue shell of overlapping scute bands, creamy thorns, a coral leaf crest,
                a dark mask face with big glossy amber eyes, heavy brow-lids, a frowning mouth with two little fangs and a jaw.
  * Carapace  - the same cousin hiding behind a domed cream/steel guard plate with a carved leaf rosette, stitched border,
                gold rim and amber gem studs; only its eyes peek over. Guard pops a gold spark star, Stagger orbits sparkles.
  * Tireur    - a seed-pod plant: thick leafy rosette, S-curved ribbed stem, freckled coral bulb with eyes and brows, a petal-lipped
                trumpet mouth with tiny teeth. Telegraph inflates the bulb and lights amber veins + a charging orb.
  * Luciole   - a furry thorned amber firefly: one huge lashed eye, glowing lantern tail, antennae, jointed legs, four veined wings.
  * Gardien   - mossy bark golem with real bark relief, glowing amber roots, mushrooms, leaf crown, burning eyes, a toothy jaw.
  * shots     - a glowing thorned Seed and a true crescent-moon shock Wave.

Pipeline (see foes_lib.py): parts built with bmesh + UV islands -> shelf-packed atlas (1024^2, gardien 2048^2) -> procedural numpy
painting (baseColor, height->normal, packed ORM, emissive) -> Cycles AO baked in with a warm shadow tint -> glTF PBR (WebP).
Materials carry extras.noOutline where the game's Look.js must not draw an outline (eyes, glow, wings, stars, flash).
Clips are authored in WORLD axes (degrees) and keyed from frame 0 so a clip starts at t=0 and loops close exactly.
Rare "popper" parts (flash stars, orbs, veins, dizzy sparkles) are authored at 1/60 size around their bone head and scaled x60 by
that bone only inside the clips that need them.

OUTPUT (wwwroot/models/journey-next, 30 fps, +X forward, origin = centre of the feet):
  ronceur.glb  bones root body jaw legL legR eyeL eyeR browL browR crest1 crest2 crest3        clips Idle Walk Hurt
  carapace.glb bones (ronceur) + plate flash stars                                              clips Idle Walk Guard Stagger
  tireur.glb   bones root stem1 stem2 bulb nozzle eyeL eyeR browL browR leafA leafB glow flash veins   clips Idle Telegraph Fire
  luciole.glb  bones root body eye lantern wingFL wingFR wingBL wingBR legF legB antL antR      clips Idle
  gardien.glb  bones root torso head jaw crownF crownB eyeL eyeR armUL armFL fistL armUR armFR fistR thighL shinL footL
               thighR shinR footR stars                                                         clips Walk Raise Slam Stun Idle
  shots.glb    nodes Seed (clip Spin), Wave (clip Ripple); node-level animation, origin = centre of the box
"""
import sys
import os
import math
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from foes_lib import *   # noqa: F401,F403
import foes_lib as lib

PI = math.pi
sin, cos = math.sin, math.cos
tau = 2 * PI


def ss(e0, e1, x):
    """Scalar smoothstep for the clip code."""
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def only_args():
    argv = sys.argv
    return [a.lower() for a in argv[argv.index('--') + 1:]] if '--' in argv else []


# =========================================================================================================== PAINTERS
def p_flat(c, color='#888888', amount=0.05, scale=0.05, rough=0.6, seed=1, **kw):
    o = new_out(c)
    o['c'] = dye(c, bc(hs(color), o['c'].shape), amount, scale, seed)
    o['r'][:] = rough
    return o


def p_leaf(c, base=('#c04a5e', '#ffa070'), edge='#ffd9a0', veinc='#ffe2b0', back=0.86, spacing=0.032, tint_edge=0.5, rough=0.55, seed=3, vein_amp=0.0006, **kw):
    """Blade strip UVs: u 0..0.5 top surface (midrib .25), 0.5..1 bottom (midrib .75), v along."""
    o = new_out(c)
    u, v = c.U, c.V
    top = u < 0.5
    d = np.where(top, np.abs(u - 0.25), np.abs(u - 0.75)) / 0.25        # 0 midrib .. 1 edge
    hw = c.Wm / 4.0
    col = grad([(0.0, base[0]), (1.0, base[1])], v ** 0.85)
    col = dye(c, col, 0.07, 0.06, seed)
    col = np.where(top[..., None], col, col * back + (1 - back) * hs(edge) * 0.35)
    col = mixc(col, bc(hs(edge), col.shape), sstep(0.78, 1.0, d) * tint_edge)
    mid = line_mask(c, d * hw, 0.0042)
    q = v * c.Hm / spacing - d * hw / spacing * 0.9
    vein = np.exp(-(((q % 1.0) - 0.5) / 0.09) ** 2) * (d < 0.94) * (1 - 0.5 * v)
    col = mixc(col, bc(hs(veinc), col.shape), np.clip(mid * 0.7 + vein * 0.42, 0, 1))
    f1, f2, cid = c.cells(0.012, 31)
    col *= (0.95 + 0.1 * (cid - 0.5) + 0.05 * np.clip((f2 - f1) * 1.5, 0, 1))[..., None]
    o['c'] = col
    o['h'] += mid * 0.0012 + vein * vein_amp + np.clip((f2 - f1) * 1.5, 0, 1) * 0.00012
    o['r'] = (rough + 0.12 * c.noise(0.02, 2, 7)).astype(np.float32)
    return o


def p_shell(c, base='#4b82b4', hi='#9bd0ee', lo='#1c3366', warm='#caa07a', rings=12, plate=None, seed=5, **kw):
    """Banded shell about an X pole: u = azimuth (top of the shell at u=.5), v = rear pole .. front pole."""
    o = new_out(c)
    u, v = c.U, c.V
    az = (u - 0.5) * 2 * PI
    topk = np.cos(az)                                   # +1 on the back of the shell, -1 underneath
    k = 0.5 + 0.5 * topk
    col = grad([(0.0, '#3a2c3a'), (0.18, lo), (0.45, base), (0.8, hi), (1.0, hi)], k ** 0.9)
    band = v * rings
    bt = band - np.floor(band)
    prof = np.sin(PI * np.clip(bt, 0.0, 1.0)) ** 0.65
    col = col * (0.66 + 0.46 * prof)[..., None]
    groove = (1 - prof) ** 3
    col = mixc(col, bc(hs(lo) * 0.55, col.shape), groove * 0.7)
    # scutes: soft cells in every band, edge-darkened
    f1, f2, cid = c.cells(0.034, 11)
    edge = np.clip((f2 - f1) * 3.2, 0, 1)
    col *= (0.88 + 0.16 * cid)[..., None] * (0.80 + 0.2 * edge)[..., None]
    # painted highlight on the crest of every band (warm, upper half only)
    hl = np.exp(-((bt - 0.42) / 0.12) ** 2) * sstep(0.1, 0.9, k)
    col = mixc(col, bc(hs('#e9f6ff'), col.shape), hl * 0.28)
    # warm sandy belly rim where the shell meets the ground + lichen specks
    under = sstep(0.34, 0.05, k)
    col = mixc(col, bc(hs(warm), col.shape), under * 0.55)
    lf1, lf2, lcid = c.cells(0.016, 41)
    speck = c.aa(0.0016 - lf1 * 0.016, 1.0) * (lcid > 0.72) * (0.2 + 0.8 * groove)
    col = mixc(col, bc(hs('#b9d66a'), col.shape), speck * 0.7 * sstep(0.7, 0.2, k))
    scr = c.noise(0.004, 3, 77, aniso=7.0)
    col *= (0.93 + 0.12 * scr)[..., None]
    o['c'] = col
    o['h'] += prof * 0.0014 + edge * 0.0004 - groove * 0.0008 + (scr - 0.5) * 0.00018
    o['r'] = (0.42 + 0.22 * groove + 0.12 * c.noise(0.03, 2, 4) - 0.1 * hl).astype(np.float32)
    return o


def p_face(c, base='#35557a', hi='#6c97bc', lo='#17243e', cheek='#ee7c78', muzzle='#7fa4c4', seed=9, brows='#14233a', **kw):
    """Face mask (lat-long ellipsoid, front at u=.5)."""
    o = new_out(c)
    az = (c.U - 0.5) * 360.0
    el = -90 + 180.0 * c.V
    col = grad([(-90, lo), (-40, base), (10, hi), (60, base), (90, lo)], el)
    col = dye(c, col, 0.05, 0.05, seed)

    def blob(a0, e0, ra, re):
        da = ((az - a0 + 180) % 360) - 180
        return np.exp(-((da / ra) ** 2 + ((el - e0) / re) ** 2))
    col = mixc(col, bc(hs(muzzle), col.shape), 0.55 * blob(0, -22, 30, 17))
    for s_ in (-1, 1):
        col = mixc(col, bc(hs(cheek), col.shape), 0.62 * blob(s_ * 44, -14, 15, 11))
        col = mixc(col, bc(hs('#0e1a30'), col.shape), 0.55 * blob(s_ * 30, 4, 17, 17))       # eye sockets
        col = mixc(col, bc(hs(brows), col.shape), 0.5 * blob(s_ * 30, 30, 20, 8))
    f1, f2, cid = c.cells(0.011, 23)
    pores = c.aa(0.0011 - f1 * 0.011, 1.0) * (cid > 0.55)
    freck = np.maximum(blob(40, -6, 17, 12), blob(-40, -6, 17, 12))
    col = mixc(col, bc(hs('#b85a58'), col.shape), pores * freck * 0.5)
    col = mixc(col, bc(hs(hi), col.shape), pores * 0.10 * (1 - freck))
    # tiny whisker dots on the muzzle
    for s_ in (-1, 1):
        for (a0, e0) in ((s_ * 14, -19), (s_ * 20, -22), (s_ * 12, -25)):
            col = mixc(col, bc(hs('#d9ecff'), col.shape), 0.65 * blob(a0, e0, 1.4, 1.4))
    o['c'] = col
    o['h'] += (c.noise(0.02, 3, 12) - 0.5) * 0.0004 - pores * 0.0002
    o['r'] = (0.55 + 0.1 * c.noise(0.03, 2, 4)).astype(np.float32)
    return o


def p_eye(c, sgn=1, sclera='#fff1b8', sclera_edge='#f3b85a', iris=(('#ffe27a', 0.0), ('#ffb23a', 0.3), ('#e0701c', 0.62), ('#7a3410', 0.88), ('#2a1408', 1.0)),
          ri=41.0, rp=21.0, slit=0.0, seed=91, **kw):
    """Polar-cap eye (pole at the island centre): sclera + painted iris + pupil + catchlights."""
    o = new_out(c)
    du, dv = c.U - 0.5, c.V - 0.5
    r = np.hypot(du, dv)
    th = r * 2 * 108.0
    phi = np.arctan2(dv, du)
    sc = mixc(bc(hs(sclera), o['c'].shape), bc(hs(sclera_edge), o['c'].shape), np.clip((th - 38) / 55, 0, 1) * 0.9)
    veins = c.noise(0.004, 3, seed)
    sc = mixc(sc, bc(hs('#e07a5a'), sc.shape), np.clip((th - 55) / 40, 0, 1) * 0.35 * veins)
    fib = vnoise(np.cos(phi) * 14 + 40, np.sin(phi) * 14 + th * 0.12, 5) * 0.6 + vnoise(np.cos(phi) * 40 + 90, np.sin(phi) * 40 + th * 0.3, 6) * 0.4
    tt = np.clip((th - rp) / (ri - rp), 0, 1)
    iris_c = grad([(p, h) for h, p in iris], tt)
    iris_c = iris_c * (0.8 + 0.38 * fib)[..., None]
    iris_c = mixc(iris_c, bc(hs('#fff0a0'), iris_c.shape), 0.4 * np.exp(-((th - 29) / 3.5) ** 2))
    low = sstep(0.0, -0.12, dv) * (1 - tt) ** 0.6
    iris_c = mixc(iris_c, bc(hs('#ffd27a'), iris_c.shape), 0.4 * low)
    # pupil: round, or a vertical slit when slit > 0
    px = np.cos(phi) * th * (1.0 + 2.2 * slit)
    py = np.sin(phi) * th
    pupil = sstep(rp + 0.9, rp - 0.9, np.hypot(px, py))
    isi = sstep(ri + 0.9, ri - 0.9, th)
    col = mixc(sc, iris_c, isi)
    col = mixc(col, bc(hs('#0c0809'), col.shape), pupil)
    s_ = float(sgn)
    for (ox, oy, rr_, st) in ((0.062 * s_, 0.078, 0.048, 1.0), (-0.074 * s_, -0.062, 0.021, 0.95), (0.022 * s_, -0.097, 0.011, 0.9)):
        d = np.hypot(du - ox, dv - oy)
        col = mixc(col, bc(hs('#ffffff'), col.shape), sstep(rr_ + 0.006, rr_ - 0.006, d) * st)
    o['c'] = col
    o['r'][:] = 0.06
    o['h'] += isi * 0.0001
    return o


def p_lid(c, color='#1a2c4c', hi='#4a76a0', rim='#0c1426', seed=61, **kw):
    """Brow/lid ellipsoid: dark enamel with a lighter top edge, scale bumps."""
    o = new_out(c)
    el = -90 + 180.0 * c.V
    col = grad([(-90, rim), (-20, color), (45, hi), (90, color)], el)
    col = dye(c, col, 0.06, 0.04, seed)
    f1, f2, cid = c.cells(0.012, 27)
    col *= (0.9 + 0.2 * cid)[..., None] * (0.82 + 0.18 * np.clip((f2 - f1) * 3, 0, 1))[..., None]
    o['c'] = col
    o['h'] += np.clip((f2 - f1) * 3, 0, 1) * 0.0004
    o['r'] = (0.4 + 0.1 * c.noise(0.02, 2, 3)).astype(np.float32)
    return o


def p_lip(c, color='#b06a82', seed=89, **kw):
    o = new_out(c)
    o['c'] = dye(c, bc(hs(color), o['c'].shape), 0.07, 0.02, seed)
    fine = 0.5 + 0.5 * np.sin(2 * PI * c.X / 0.0022)
    o['c'] *= (0.94 + 0.08 * fine)[..., None]
    o['c'] = mixc(o['c'], bc(hs('#e9a0b0'), o['c'].shape), np.clip(1 - np.abs(c.V - 0.35) * 4, 0, 1) * 0.35)
    o['h'] += fine * 0.00012
    o['r'][:] = 0.3
    return o


def p_cavity(c, **kw):
    o = new_out(c)
    v, u = c.V, c.U
    col = grad([(0.0, '#2a0a12'), (0.5, '#5a1a26'), (1.0, '#3b0f18')], v)
    tongue = (sstep(0.05, 0.45, v) * (1 - sstep(0.55, 0.95, v))) * c.aa(0.30 - np.abs(u - 0.5), 1.0)
    col = mixc(col, bc(hs('#d86a80'), col.shape), tongue * 0.85)
    o['c'] = col
    o['r'][:] = 0.2
    return o


def p_thorn(c, base='#6a4a32', mid='#f0cf9a', tip='#fff3d6', rings=5.0, seed=21, warm_tip=None, **kw):
    """Tapered spike (limb UV: u around, v along base->tip)."""
    o = new_out(c)
    v = c.V
    col = grad([(0.0, base), (0.22, mid), (0.85, tip), (1.0, warm_tip or tip)], v)
    ring = 0.5 + 0.5 * np.sin(v * rings * 2 * PI + c.noise(0.02, 2, seed) * 3)
    col *= (0.88 + 0.16 * ring)[..., None]
    col = dye(c, col, 0.05, 0.02, seed)
    o['c'] = col
    o['h'] += ring * 0.0008 + (c.noise(0.004, 2, 3) - 0.5) * 0.0004
    o['r'] = (0.46 + 0.1 * ring).astype(np.float32)
    return o


def p_skin(c, color='#406e92', hi='#7aa8c6', lo='#1c3350', scales=True, seed=33, rough=0.55, cell=0.014, **kw):
    """Generic skin: vertical gradient along v (hi at the top of the island), soft scale cells."""
    o = new_out(c)
    col = grad([(0.0, lo), (0.5, color), (1.0, hi)], c.V)
    col = dye(c, col, 0.06, 0.05, seed)
    if scales:
        f1, f2, cid = c.cells(cell, seed)
        e = np.clip((f2 - f1) * 3.0, 0, 1)
        col *= (0.9 + 0.14 * cid)[..., None] * (0.82 + 0.18 * e)[..., None]
        o['h'] += e * 0.0005
    o['c'] = col
    o['r'] = (rough + 0.1 * c.noise(0.03, 2, 4)).astype(np.float32)
    return o


# geometry helpers shared by creatures --------------------------------------------------------------------------
def surf(c, r, d):
    d = V(d).normalized()
    k = 1.0 / math.sqrt((d.x / r[0]) ** 2 + (d.y / r[1]) ** 2 + (d.z / r[2]) ** 2)
    return V(c) + d * k


def eyecap(b, name, p, n, radii, sgn, bone, theta=104.0, nth=11, nphi=32, **args):
    """Glossy eye (polar cap with iris painting) at p looking along n."""
    bm = sbm()
    B = frame_from_x(n)
    size = polar_cap(bm, p, radii, B, nth=nth, nphi=nphi, theta_max=theta)
    args = dict(args)
    args['sgn'] = sgn
    return b.part(name, bm, size, p_eye, mat='eyes', bone=bone, closed=False, center=p, args=args, density=2.0, shadow='#6a4a40')


def p_gold(c, base='#d9aa4a', hi='#fff0a8', lo='#7a521c', bead=0.018, seed=71, **kw):
    """Gold rim (torus UV: u along the ring, v around the tube): brushed metal with a beaded line and a zigzag engraving."""
    o = new_out(c)
    u, v = c.U, c.V
    col = grad([(0.0, lo), (0.25, base), (0.5, hi), (0.75, base), (1.0, lo)], v)
    along = u * c.Wm
    bead_p = (along / bead) % 1.0
    beads = np.exp(-((np.abs(bead_p - 0.5)) / 0.28) ** 2) * (np.abs(v - 0.5) < 0.12)
    col = mixc(col, bc(hs('#fff6c8'), col.shape), beads * 0.5)
    zig = np.abs(((along / 0.03) % 1.0) - 0.5) * 2
    zl = line_mask(c, (v - 0.22 - zig * 0.05) * c.Hm, 0.0016) + line_mask(c, (v - 0.78 + zig * 0.05) * c.Hm, 0.0016)
    col = mixc(col, bc(hs(lo), col.shape), np.clip(zl, 0, 1) * 0.7)
    brush = c.noise(0.003, 3, seed, aniso=0.12)
    col *= (0.92 + 0.14 * brush)[..., None]
    o['c'] = col
    o['h'] += beads * 0.0014 - zl * 0.0006
    o['r'] = (0.28 + 0.2 * brush).astype(np.float32)
    o['m'][:] = 0.85
    return o


def p_plate(c, base='#a9c5c8', cream='#f1f0da', lo='#4f7285', gold='#d9aa4a', ink='#2f4f63', petals=8, seed=17, **kw):
    """Domed guard plate (polar-cap UV, pole = centre of the island): carved leaf rosette, stitched border, gold inlay, wear."""
    o = new_out(c)
    du, dv = c.U - 0.5, c.V - 0.5
    rho = np.hypot(du, dv) * 2.0
    phi = np.arctan2(dv, du)
    R = c.Wm / 2.0                                   # metres from the centre to the rim along the surface
    col = grad([(0.0, cream), (0.35, '#dcead8'), (0.7, base), (1.0, lo)], rho)
    col = dye(c, col, 0.06, 0.06, seed)
    # carved petals
    q = (phi * petals / (2 * PI)) % 1.0
    qa = np.abs(q - 0.5) * 2                         # 0 at the petal axis, 1 at the seam between petals
    rin, rout = 0.24, 0.80
    t = np.clip((rho - rin) / (rout - rin), 0, 1)
    half = np.sin(PI * t) ** 0.75 * 0.9
    inside = (rho > rin) & (rho < rout)
    dpet = (half - qa) * (R * rho * 2 * PI / petals / 2)            # metres to the petal outline (inside >0)
    pet_in = c.aa(dpet, 1.2) * inside
    pet_line = c.aa(0.0016 - np.abs(dpet), 1.0) * inside
    col = mixc(col, bc(hs('#ffffff'), col.shape), pet_in * 0.12 * (1 - t))
    col = mixc(col, bc(hs(ink), col.shape), pet_line * 0.8)
    # petal midrib + side veins
    mid = c.aa(0.0012 - np.abs(qa) * (R * rho * 2 * PI / petals / 2), 1.0) * pet_in * (t < 0.85)
    veins = np.exp(-(((t * 7 + qa * 2.0) % 1.0 - 0.5) / 0.1) ** 2) * pet_in * (qa < 0.8)
    col = mixc(col, bc(hs(lo), col.shape), np.clip(mid * 0.5 + veins * 0.22, 0, 1))
    # centre rosette rings
    for rr in (0.09, 0.155, 0.2):
        col = mixc(col, bc(hs(gold), col.shape), c.aa(0.0017 - np.abs(rho - rr) * R, 1.0) * 0.9)
    # border: dark band, gold inlay line, cream stitches, wavy vine
    band = c.aa((rho - 0.84) * R, 1.0) * c.aa((0.995 - rho) * R, 1.0)
    col = mixc(col, bc(hs('#31506a'), col.shape), band * 0.6)
    col = mixc(col, bc(hs(gold), col.shape), c.aa(0.0022 - np.abs(rho - 0.865) * R, 1.0))
    col = mixc(col, bc(hs(gold), col.shape), c.aa(0.0022 - np.abs(rho - 0.975) * R, 1.0))
    arc = phi * R * 0.9
    st = stitches(c, (rho - 0.915) * R, arc, spacing=0.0105, length=0.0066, width=0.0019)
    col = mixc(col, bc(hs('#fff4d0'), col.shape), st * 0.95)
    vine = line_mask(c, ((rho - 0.944) * R) - 0.0042 * np.sin(arc / 0.012), 0.0016) * band
    col = mixc(col, bc(hs(gold), col.shape), vine * 0.8)
    # wear: scratches, verdigris in the carved lines, darker rim
    scr = c.noise(0.004, 3, seed + 3, aniso=6.0)
    col *= (0.93 + 0.12 * scr)[..., None]
    col = mixc(col, bc(hs('#5aa89a'), col.shape), np.clip(pet_line * 0.0 + (1 - pet_in) * (c.noise(0.03, 3, seed + 9) > 0.62) * inside * 0.0, 0, 1))
    o['c'] = col
    o['h'] += -pet_line * 0.0016 - mid * 0.0008 - veins * 0.0003 + pet_in * 0.0007 * (0.3 + t) + st * 0.0006 + (scr - 0.5) * 0.0002
    o['h'] += c.aa(0.0022 - np.abs(rho - 0.865) * R, 1.0) * 0.0009 + c.aa(0.0022 - np.abs(rho - 0.975) * R, 1.0) * 0.0009
    o['r'] = (0.34 + 0.2 * scr).astype(np.float32)
    o['m'][:] = 0.18 + 0.25 * (c.aa(0.0022 - np.abs(rho - 0.865) * R, 1.0) + c.aa(0.0022 - np.abs(rho - 0.975) * R, 1.0)).clip(0, 1)
    return o


def p_gem(c, base='#ff9a1a', hi='#ffe27a', **kw):
    """Amber gem stud (lat-long ellipsoid or cap): facets + hot core; emissive."""
    o = new_out(c)
    u, v = c.U, c.V
    az = (u - 0.5) * 2 * PI
    fac = np.abs(((az * 6 / (2 * PI)) % 1.0) - 0.5) * 2
    k = 0.45 + 0.55 * v
    col = grad([(0.0, '#a04a08'), (0.5, base), (1.0, hi)], k)
    col = col * (0.82 + 0.28 * fac)[..., None]
    o['c'] = col
    o['e'] = col * np.array([1.0, 0.8, 0.5], np.float32)
    o['h'] += fac * 0.0006
    o['r'][:] = 0.08
    return o


def p_leather(c, base='#6a3f2a', **kw):
    o = new_out(c)
    col = dye(c, bc(hs(base), o['c'].shape), 0.12, 0.05, 5)
    f1, f2, cid = c.cells(0.01, 8)
    e = np.clip((f2 - f1) * 3, 0, 1)
    col *= (0.84 + 0.16 * e)[..., None]
    o['c'] = col
    o['h'] += e * 0.0006
    o['r'][:] = 0.62
    return o


def p_spark(c, core='#fff4c0', outer='#ffb02a', **kw):
    o = new_out(c)
    r = np.hypot(c.U - 0.5, c.V - 0.5) * 2
    col = grad([(0.0, core), (0.45, '#ffe07a'), (1.0, outer)], r)
    o['c'] = col
    o['e'] = col
    o['r'][:] = 0.3
    return o


# =============================================================================================================== RONCEUR
def build_ronceur(carapace=False):
    nm = 'Carapace' if carapace else 'Ronceur'
    b = Builder(nm, (1.0, 1.4) if carapace else (0.88, 1.35), atlas=1024, ao_dist=0.11, ao_samples=8)
    b.material('main')
    b.material('eyes', no_outline=True)
    if carapace:
        b.material('glow', emissive=1.8, no_outline=True)
    # ---------------- bones (names unchanged; jaw is new on the Ronceur)
    q = 0.84 if carapace else 1.0                                              # carapace carries a plate: slightly lighter meshes elsewhere
    qi = lambda n: max(6, int(round(n * q)))
    Z0 = -0.07 if carapace else -0.05                                         # the whole upper body sits lower on shorter legs
    shell_c = V((-0.08, 0, 0.70 + Z0)) if carapace else V((-0.02, 0, 0.62 + Z0))
    shell_r = (0.42, 0.40, 0.40) if carapace else (0.40, 0.40, 0.40)          # (x, y, z) world radii
    eye_x, eye_y = (0.30, 0.145) if carapace else (0.34, 0.15)
    eye_z = (0.97 if carapace else 0.645) + Z0
    brow_z = eye_z + 0.15
    crest_base = V((-0.02, 0, 1.08 + Z0)) if carapace else V((-0.08, 0, 0.99 + Z0))
    b.bone('root', (0, 0, 0), (0, 0, 0.15))
    b.bone('body', (0, 0, 0.30), (0, 0, 0.9), 'root')
    b.bone('legL', (0.03, 0.2, 0.32), (0.03, 0.2, 0.05), 'root')
    b.bone('legR', (0.03, -0.2, 0.32), (0.03, -0.2, 0.05), 'root')
    for s_, side in ((1, 'L'), (-1, 'R')):
        b.bone('eye' + side, (eye_x, s_ * eye_y, eye_z), (eye_x + 0.1, s_ * eye_y, eye_z), 'body')
        b.bone('brow' + side, (eye_x - 0.01, s_ * eye_y, brow_z), (eye_x + 0.08, s_ * eye_y, brow_z), 'body')
    for i in range(3):
        b.bone('crest%d' % (i + 1), tuple(crest_base), (crest_base.x, 0, crest_base.z + 0.2), 'body')
    if not carapace:
        b.bone('jaw', (0.22, 0, 0.45 + Z0), (0.36, 0, 0.45 + Z0), 'body')
    pc = V((0.14, 0, 0.60 + Z0))
    pr = (0.30, 0.46, 0.43)                      # plate dome radii (depth, y, z)
    if carapace:
        b.bone('plate', (0.20, 0, 0.30 + Z0 * 0.5), (0.40, 0, 0.30 + Z0 * 0.5), 'body')
        b.bone('flash', (pc.x + pr[0] + 0.1, 0, pc.z + 0.04), (pc.x + pr[0] + 0.2, 0, pc.z + 0.04), 'plate')
        b.bone('stars', (0.0, 0, 1.62 + Z0), (0.0, 0, 1.8 + Z0), 'body')

    # ---------------- shell (rings of constant x -> real ridges + painted bands)
    RINGS = 12
    bm = sbm()
    size = ell(bm, shell_c, (shell_r[2], shell_r[1], shell_r[0]), basis=pole_basis((1, 0, 0)), nu=qi(56), nv=qi(44))

    def ridge(co, n, uv):
        bt = (uv[1] * RINGS) % 1.0
        prof = math.sin(math.pi * bt) ** 0.65
        return 0.020 * (prof - 0.55)
    displace(bm, ridge)
    cols_shell = dict(base='#3f7aa0', hi='#86c0d6', lo='#16285a') if carapace else dict(base='#4b82b4', hi='#9bd0ee', lo='#1c3366')
    b.part('Shell', bm, size, p_shell, bone='body', periodic=True, density=1.3, args=dict(rings=RINGS, **cols_shell), shadow='#5e5a9c')

    # ---------------- face
    if carapace:
        fc, fr = V((0.12, 0, 0.93 + Z0)), (0.25, 0.31, 0.21)
    else:
        fc, fr = V((0.17, 0, 0.57 + Z0)), (0.26, 0.32, 0.28)

    def face_pt(az, el, off=0.0):
        a, e = rad(az), rad(el)
        p = V((fr[0] * math.cos(e) * math.cos(a), fr[1] * math.cos(e) * math.sin(a), fr[2] * math.sin(e)))
        n = V((p.x / fr[0] ** 2, p.y / fr[1] ** 2, p.z / fr[2] ** 2)).normalized()
        return fc + p + n * off, n

    bm = sbm()
    size = ell(bm, fc, fr, nu=qi(40), nv=qi(26))
    fcols = dict(base='#2f5878', hi='#5f93b4', lo='#14233e', muzzle='#6f9bba') if carapace else dict(base='#35557a', hi='#6c97bc', lo='#17243e')
    b.part('Face', bm, size, p_face, bone='body', periodic=True, density=1.6, args=fcols, shadow='#5e5a9c')
    # nose
    npnt, nn = face_pt(0, -4, 0.01)
    bm = sbm()
    size = ell(bm, npnt, (0.034, 0.044, 0.03), basis=frame_from_x(nn), nu=20, nv=12)
    b.part('Nose', bm, size, p_flat, bone='body', periodic=True, density=0.7, args=dict(color='#7fa4c4', amount=0.06, scale=0.02, rough=0.45), shadow='#5e5a9c')

    # ---------------- eyes + brow lids
    for s_, side in ((1, 'L'), (-1, 'R')):
        ep = V((eye_x, s_ * eye_y, eye_z))
        n = V((1.0, s_ * 0.3, 0.1))
        eyecap(b, 'Eye' + side, ep, n, (0.092, 0.112, 0.128), s_, 'eye' + side)
        bm = sbm()
        rot = Matrix.Rotation(s_ * rad(26), 3, 'X')
        size = ell(bm, V((eye_x - 0.005, s_ * eye_y, brow_z - 0.012)), (0.07, 0.14, 0.05), basis=rot, nu=16, nv=10)
        b.part('Brow' + side, bm, size, p_lid, bone='brow' + side, periodic=True, density=0.8, args=dict(color='#17335c' if not carapace else '#14305a'), shadow='#5e5a9c')

    # ---------------- mouth (Ronceur): lips, cavity patch, fangs; jaw bone opens it
    if not carapace:
        A = 25.0
        up_el = lambda a: -26.0 - 10.0 * (abs(a) / A) ** 1.5
        lo_el = lambda a: up_el(a) - 6.5 * (1 - (abs(a) / A) ** 2)
        azs = [-A, -16, -8, 0, 8, 16, A]
        up_pts = [face_pt(a, up_el(a), 0.008)[0] for a in azs]
        lo_pts = [face_pt(a, lo_el(a), 0.009)[0] for a in azs]
        bm = sbm()
        size = limb(bm, up_pts, [0.006, 0.0095, 0.0105, 0.0115, 0.0105, 0.0095, 0.006], sides=10, sub=3, capn=2)
        b.part('LipUpper', bm, size, p_lip, bone='body', periodic=True, density=0.7, shadow='#8a4a6a')

        def az_of(p):
            return math.degrees(math.atan2(p.y, p.x - fc.x))

        def w_lower(p):
            k = sm((1 - abs(az_of(p)) / A) * 1.5)
            return {'jaw': k, 'body': 1 - k}
        bm = sbm()
        size = limb(bm, lo_pts, [0.006, 0.0105, 0.0125, 0.0135, 0.0125, 0.0105, 0.006], sides=10, sub=3, capn=2)
        b.part('LipLower', bm, size, p_lip, wfn=w_lower, periodic=True, density=0.7, shadow='#8a4a6a')
        # cavity: quad grid between the lips, slightly inset
        bm = sbm()
        uvl = bm.loops.layers.uv.verify()
        NC, NR = 18, 3
        grid = []
        for r in range(NR):
            row = []
            for ci in range(NC + 1):
                a = -A * 0.96 + 2 * A * 0.96 * ci / NC
                el = up_el(a) + (lo_el(a) - up_el(a)) * (r / (NR - 1))
                row.append(bm.verts.new(face_pt(a, el, 0.0035)[0]))
            grid.append(row)
        for r in range(NR - 1):
            for ci in range(NC):
                mkface(bm, uvl, (grid[r][ci], grid[r][ci + 1], grid[r + 1][ci + 1], grid[r + 1][ci]),
                       ((ci / NC, 1 - r / (NR - 1)), ((ci + 1) / NC, 1 - r / (NR - 1)), ((ci + 1) / NC, 1 - (r + 1) / (NR - 1)), (ci / NC, 1 - (r + 1) / (NR - 1))))

        def w_cav(p):
            el = math.degrees(math.asin(max(-1, min(1, (p.z - fc.z) / fr[2]))))
            a = az_of(p)
            mid = (up_el(a) + lo_el(a)) / 2
            k = sm((mid - el) / 2.5 + 0.5) * sm((1 - abs(a) / A) * 2.0)
            return {'jaw': k, 'body': 1 - k}
        bm.normal_update()
        b.part('MouthCavity', bm, (0.18, 0.04), p_cavity, wfn=w_cav, closed=False, center=fc, density=0.5, shadow='#2a0a12')
        for s_ in (-1, 1):
            pf, nf = face_pt(s_ * 9.5, lo_el(s_ * 9.5) + 0.8, 0.008)
            bm = sbm()
            size = thorn(bm, pf, pf + V((0.012, 0, 0.05)), 0.012, sides=6)
            b.part('Fang' + ('L' if s_ > 0 else 'R'), bm, size, p_thorn, bone='jaw', density=0.5, args=dict(base='#d9c8a8', mid='#fff4e0', tip='#ffffff', rings=0.0), shadow='#8a6a50')

    # ---------------- legs + feet + toes
    for s_, side in ((1, 'L'), (-1, 'R')):
        bm = sbm()
        size = limb(bm, [V((0.03, s_ * 0.2, 0.34)), V((0.03, s_ * 0.2, 0.2)), V((0.045, s_ * 0.2, 0.10))], [0.125, 0.112, 0.1], sides=18, sub=5, capn=3)
        b.part('Leg' + side, bm, size, p_skin, bone='leg' + side, periodic=True, density=0.9,
               args=dict(color='#46708a', hi='#80aac2', lo='#233a54', cell=0.018, seed=40 + int(s_)), shadow='#5e5a9c')
        bm = sbm()
        size = ell(bm, V((0.11, s_ * 0.2, 0.066)), (0.2, 0.14, 0.076), nu=qi(28), nv=qi(16))
        displace(bm, lambda co, n, uv: 0.004 * (math.sin(uv[0] * 40) * math.sin(uv[1] * 18)))
        b.part('Foot' + side, bm, size, p_skin, bone='leg' + side, periodic=True, density=0.8,
               args=dict(color='#385a76', hi='#6a94ae', lo='#1c3048', cell=0.016, seed=50 + int(s_)), shadow='#5e5a9c')
        for k, dy in enumerate((-0.07, 0.0, 0.07)):
            bm = sbm()
            p0 = V((0.285, s_ * 0.2 + dy, 0.052))
            size = limb(bm, [p0 - V((0.03, 0, 0)), p0 + V((0.045, 0, -0.004)), p0 + V((0.085, 0, -0.02))], [0.034, 0.03, 0.012], sides=10, sub=3, capn=2)
            b.part('Toe%s%d' % (side, k), bm, size, p_thorn, bone='leg' + side, density=0.35,
                   args=dict(base='#d9c4a0', mid='#f4e6c4', tip='#fff8e8', rings=0.0), shadow='#8a6a50')

    # ---------------- bramble thorns (Ronceur) / carapace stays smooth
    if not carapace:
        spots = [V((-math.sin(rad(a)), 0, math.cos(rad(a)))) for a in (8, 32, 56)] + [V((-0.35, 0.82, 0.42)).normalized(), V((-0.35, -0.82, 0.42)).normalized()]
        for k, d in enumerate(spots):
            base = surf(shell_c, shell_r, d) - d * 0.02
            bm = sbm()
            size = thorn(bm, base, base + d * (0.13 if k < 3 else 0.115), 0.044, sides=8, curve=V((-0.01, 0, 0.01)))
            b.part('Thorn%d' % k, bm, size, p_thorn, bone='body', density=0.5, args=dict(base='#6a4630', mid='#ecc98e', tip='#fff3d4', seed=90 + k), shadow='#8a6a50')

    # ---------------- leaf crest
    if not carapace:
        cols_leaf = dict(base=('#b02e50', '#ff9a6a'), edge='#ffe0b0', veinc='#ffd6a0')
        crest = [  # (bone, direction, curl direction, length, width, extra pitch)
            ('crest1', (-0.62, 0.10, 0.78), (-1, 0.2, 0.2), 0.40, 0.095),
            ('crest2', (0.05, 0.36, 0.93), (0, 1, 0.2), 0.43, 0.10),
            ('crest3', (0.45, -0.28, 0.85), (1, -0.3, 0.2), 0.40, 0.095),
            ('crest1', (-0.2, -0.3, 0.93), (0, -1, 0.2), 0.30, 0.075),
            ('crest3', (0.2, 0.3, 0.93), (0, 1, 0.2), 0.28, 0.07),
        ]
    else:
        cols_leaf = dict(base=('#5a2c58', '#e88a86'), edge='#ffd0b8', veinc='#ffc8b0')
        crest = [
            ('crest1', (-0.35, 0.0, 0.94), (-1, 0, 0.2), 0.27, 0.07),
            ('crest2', (0.25, 0.20, 0.95), (0, 1, 0.2), 0.25, 0.065),
            ('crest3', (0.08, -0.24, 0.97), (0, -1, 0.2), 0.30, 0.075),
            ('crest2', (-0.1, 0.1, 0.99), (-1, 0.5, 0.2), 0.20, 0.055),
        ]
    for k, (bone, d, cd, ln, wd) in enumerate(crest):
        dd = V(d).normalized()
        cc = V(cd)
        cc = (cc - dd * cc.dot(dd)).normalized()
        pts = [crest_base, crest_base + dd * ln * 0.5 + cc * ln * 0.07, crest_base + dd * ln + cc * ln * 0.26]
        bm = sbm()
        size = strip(bm, pts, lambda t, wd=wd: wd * math.sin(math.pi * min(1, t ** 0.72)) * (1 - 0.2 * t), 0.012, thickdir=cc, sub=6, cup=0.10)
        b.part('Crest%d' % k, bm, size, p_leaf, mat='main', bone=bone, density=0.7, args=dict(seed=70 + k, **cols_leaf), shadow='#a04a5c')
        # carapace tuft shares the same builder

    # ---------------- carapace: plate, rim, studs, back, poppers
    if carapace:
        bm = sbm()
        size = polar_cap(bm, pc, pr, Matrix.Identity(3), nth=18, nphi=48, theta_max=90.0)
        b.part('Plate', bm, (size[0] * 1.05, size[1] * 1.05), p_plate, bone='plate', closed=False, center=pc - V((0.4, 0, 0)), density=1.7, shadow='#3a4a70')
        bm = sbm()
        size = torus(bm, pc, (1, 0, 0), 1.0, 0.032, nseg=64, sides=8, ru=pr[2] * 1.0, rv=pr[1] * 1.0)
        b.part('Rim', bm, size, p_gold, bone='plate', periodic=True, density=0.9, shadow='#5a3a10')
        bm = sbm()
        size = ell(bm, pc + V((0.0, 0, 0)), (0.05, pr[1] * 0.97, pr[2] * 0.97), basis=Matrix.Identity(3), nu=28, nv=14)
        b.part('PlateBack', bm, size, p_leather, bone='plate', periodic=True, density=0.5, shadow='#3a1a10')
        gems = []
        for k in range(8):
            a = rad(22.5 + 45 * k)
            d = V((0.55, math.cos(a), math.sin(a))).normalized()
            gems.append(surf(pc, pr, d) + d * 0.004)
        for k, p0 in enumerate(gems):
            bm = sbm()
            n = (p0 - pc)
            n = V((n.x / pr[0] ** 2, n.y / pr[1] ** 2, n.z / pr[2] ** 2)).normalized()
            size = ell(bm, p0 - n * 0.008, (0.034, 0.042, 0.042), basis=frame_from_x(n), nu=12, nv=8)
            b.part('Stud%d' % k, bm, size, p_gem, mat='glow', bone='plate', periodic=True, density=0.5, shadow='#7a2a08')
        bm = sbm()
        size = ell(bm, V((pc.x + pr[0] * 0.98, 0, pc.z)), (0.05, 0.08, 0.08), nu=18, nv=12)
        b.part('Boss', bm, size, p_gem, mat='glow', bone='plate', periodic=True, density=0.7, shadow='#7a2a08')
        # poppers: gold spark burst at the plate face (Guard); dizzy sparkles above the crest (Stagger)
        fcen = (pc.x + pr[0] + 0.1, 0, pc.z + 0.04)
        for k, (uu, vv, ro, ri) in enumerate((((1, 0, 0), (0, 0, 1), 0.62, 0.16), ((0, 1, 0), (0, 0, 1), 0.46, 0.13))):
            bm = sbm()
            size = star_mesh(bm, fcen, uu, vv, ro, ri, points=8, thick=0.03)
            b.part('Flash%d' % k, bm, size, p_spark, mat='glow', bone='flash', pop=fcen, density=0.3, shadow='#ffb02a')
        for k in range(3):
            a = 2 * PI * k / 3
            scn = V((0.34 * math.cos(a), 0.34 * math.sin(a), 1.62 + Z0 + 0.04 * (k % 2)))
            for j, (uu, vv) in enumerate((((1, 0, 0), (0, 0, 1)), ((0, 1, 0), (0, 0, 1)))):
                bm = sbm()
                size = star_mesh(bm, scn, uu, vv, 0.17, 0.05, points=4, thick=0.017)
                b.part('Spark%d_%d' % (k, j), bm, size, p_spark, mat='glow', bone='stars', pop=(0.0, 0.0, 1.62), density=0.25, shadow='#ffb02a')
    b.build()
    return b


def ronceur_clips(b, carapace=False):
    HIDE = {'flash': dict(sc=1.0), 'stars': dict(sc=1.0)} if carapace else {}

    def idle(f, p):
        a = tau * p
        blink = 1.0 - 0.9 * (ss(0.80, 0.83, p) - ss(0.86, 0.91, p))
        look = 7.0 * sin(a * 1.0 - 0.4) * (1 - ss(0.3, 0.4, p) + ss(0.7, 0.8, p) - 1 + 1) * 0 + 7.0 * sin(a)
        sp = {
            'body': dict(sc=(1 - 0.022 * sin(a), 1 - 0.022 * sin(a), 1 + 0.038 * sin(a) + 0.014 * sin(2 * a)), rot=(1.6 * sin(a + 1), 0.0, 1.2 * sin(a))),
            'eyeL': dict(sc=(1, 1, blink), rot=(0, 0, look)), 'eyeR': dict(sc=(1, 1, blink), rot=(0, 0, look)),
            'browL': dict(rot=(2.0 * sin(a), 0, 0), loc=(0, 0, 0.006 * sin(a + 1))), 'browR': dict(rot=(-2.0 * sin(a), 0, 0), loc=(0, 0, 0.006 * sin(a + 1))),
        }
        if not carapace:
            sp['jaw'] = dict(rot=(0, 2.5 + 3.0 * max(0.0, sin(2 * a + 0.5)) ** 2, 0))
        for i in range(3):
            sp['crest%d' % (i + 1)] = dict(rot=(4.0 * sin(a - 0.7 * i + 2), 7.0 * sin(a - 0.9 * i), 3.0 * sin(a - i)))
        if carapace:
            sp['plate'] = dict(rot=(0, -1.3 * sin(a + 1.4), 0), loc=(0.006 * sin(a), 0, 0.01 * sin(a + 0.5)))
        sp.update(HIDE)
        return sp

    def walk(f, p):
        a = tau * p
        lift = lambda ph: max(0.0, cos(ph)) ** 1.5
        sp = {}
        sp['legL'] = dict(rot=(0, -30 * sin(a), 0), loc=(0, 0, 0.075 * lift(a)))
        sp['legR'] = dict(rot=(0, 30 * sin(a), 0), loc=(0, 0, 0.075 * lift(a + PI)))
        bob = abs(sin(a))
        sp['body'] = dict(rot=(-7.5 * sin(a), 2.5 + 2.0 * cos(2 * a), 5.5 * cos(a)), loc=(0.0, 0.0, 0.04 * bob),
                          sc=(1 + 0.025 * cos(2 * a), 1 + 0.025 * cos(2 * a), 1 - 0.035 * cos(2 * a)))
        sp['eyeL'] = dict(sc=(1, 1, 1), rot=(0, 0, 3 * sin(2 * a)))
        sp['eyeR'] = dict(sc=(1, 1, 1), rot=(0, 0, 3 * sin(2 * a)))
        sp['browL'] = dict(rot=(1.5 * sin(2 * a), 0, 0))
        sp['browR'] = dict(rot=(-1.5 * sin(2 * a), 0, 0))
        if not carapace:
            sp['jaw'] = dict(rot=(0, 4.0 + 5.0 * max(0.0, -cos(2 * a)), 0))
        for i in range(3):
            sp['crest%d' % (i + 1)] = dict(rot=(5.0 * sin(a - 0.8 * i), 10.0 * sin(2 * a - 0.9 * i - 0.5) - 6.0, 4.0 * sin(2 * a - 1.0 * i)))
        if carapace:
            sp['plate'] = dict(rot=(1.5 * sin(2 * a), -1.0 * sin(2 * a + 0.8), 0), loc=(0.0, 0, 0.012 * sin(2 * a)))
        sp.update(HIDE)
        return sp

    b.loop('Idle', 36, idle)
    b.loop('Walk', 24, walk)

    def pose(**kw):
        d = dict(HIDE)
        d.update(kw)
        return d

    if not carapace:
        def hurt(body, eyes, brow, crest, legs=0, jaw=0.0):
            sp = pose(body=body, eyeL=dict(sc=(1, 1, eyes)), eyeR=dict(sc=(1, 1, eyes)), jaw=dict(rot=(0, jaw, 0)),
                      browL=dict(rot=(brow, 0, 0), loc=(0, 0, -0.01)), browR=dict(rot=(-brow, 0, 0), loc=(0, 0, -0.01)),
                      legL=dict(rot=(0, legs, 0)), legR=dict(rot=(0, -legs, 0)))
            for i in range(3):
                sp['crest%d' % (i + 1)] = dict(rot=(crest * 0.3, crest * (1 - 0.15 * i), 0))
            return sp

        b.once('Hurt', {
            1: hurt(dict(), 1.0, 0, 0),
            2: hurt(dict(loc=(-0.05, 0, -0.025), rot=(0, -12, 0), sc=(1.16, 1.12, 0.8)), 0.15, -42, 30, 12, jaw=26),
            4: hurt(dict(loc=(-0.1, 0, 0.03), rot=(0, -20, 0), sc=(0.92, 0.94, 1.14)), 0.12, -40, 45, 18, jaw=30),
            7: hurt(dict(loc=(-0.04, 0, -0.01), rot=(0, -7, 0), sc=(1.06, 1.05, 0.93)), 0.45, -18, 10, 6, jaw=14),
            10: hurt(dict(loc=(0, 0, 0), rot=(0, 2, 0), sc=(0.99, 0.99, 1.02)), 0.9, -3, -6, -2, jaw=4),
            12: hurt(dict(), 1.0, 0, 0, jaw=2.5),
        })
    else:
        def guard(plate, body, eyes, flash, brow=0.0):
            return pose(plate=plate, body=body, eyeL=dict(sc=(1, 1, eyes)), eyeR=dict(sc=(1, 1, eyes)), flash=dict(sc=flash),
                        browL=dict(rot=(brow, 0, 0)), browR=dict(rot=(-brow, 0, 0)))

        b.once('Guard', {
            1: guard(dict(), dict(), 1.0, 1.0),
            2: guard(dict(loc=(-0.03, 0, 0.17), rot=(0, -17, 0), sc=(1.04, 1.04, 1.04)), dict(loc=(-0.05, 0, 0.01), rot=(0, -4, 0)), 0.5, 24, 6),
            3: guard(dict(loc=(-0.05, 0, 0.12), rot=(0, -12, 0), sc=(1.1, 1.1, 1.1)), dict(loc=(-0.07, 0, 0), rot=(0, -6, 0), sc=(1.04, 1.04, 0.96)), 0.5, 38, 8),
            5: guard(dict(loc=(-0.03, 0, 0.1), rot=(0, -9, 0), sc=(1.04, 1.04, 1.04)), dict(loc=(-0.05, 0, 0), rot=(0, -4, 0)), 0.6, 30, 5),
            8: guard(dict(loc=(-0.01, 0, 0.05), rot=(0, -4, 0)), dict(loc=(-0.02, 0, 0), rot=(0, -1.5, 0)), 0.85, 1.6, 3),
            11: guard(dict(loc=(0, 0, 0.015), rot=(0, 1.5, 0)), dict(rot=(0, 0.5, 0)), 1.0, 1.0, 0),
            14: guard(dict(), dict(), 1.0, 1.0),
        })

        def stagger(f, p):
            a = tau * p
            sp = pose()
            sp['body'] = dict(rot=(10 * sin(a), 4 * sin(2 * a + 1), 5 * sin(a + 0.6)), loc=(0.06 * sin(a + 0.4), 0.05 * sin(a), -0.02 + 0.015 * sin(2 * a)),
                              sc=(1 + 0.02 * sin(2 * a), 1 + 0.02 * sin(2 * a), 1 - 0.03 * sin(2 * a)))
            sp['plate'] = dict(rot=(10 * sin(a - 0.8), 24 + 4 * sin(2 * a), 6 * sin(a + 1.5)), loc=(0.02, 0, -0.17 + 0.01 * sin(2 * a)))
            e = 0.5 + 0.1 * sin(a * 2)
            sp['eyeL'] = dict(sc=(1, 1, e), rot=(0, 0, 8 * sin(a)))
            sp['eyeR'] = dict(sc=(1, 1, e), rot=(0, 0, -8 * sin(a)))
            sp['browL'] = dict(rot=(-34, 0, 0), loc=(0, 0, 0.012))
            sp['browR'] = dict(rot=(34, 0, 0), loc=(0, 0, 0.012))
            sp['legL'] = dict(rot=(0, 9 * sin(a), 0))
            sp['legR'] = dict(rot=(0, -9 * sin(a), 0))
            for i in range(3):
                sp['crest%d' % (i + 1)] = dict(rot=(8 * sin(a - 0.8 * i), 22 + 6 * sin(a - i), 5 * sin(a - 0.5 * i)))
            sp['stars'] = dict(sc=60.0, rot=(0, 0, -360 * p), loc=(0, 0, 0.02 * sin(2 * a)))
            return sp

        b.loop('Stagger', 24, stagger)


# =============================================================================================================== TIREUR
def p_soil(c, top='#6a5a3a', mid='#4a3f2c', lo='#241d14', moss='#5f8a3c', seed=101, **kw):
    """Mound soil: dark loam, pebble cells, moss flecks on top, grit."""
    o = new_out(c)
    col = grad([(0.0, lo), (0.5, mid), (1.0, top)], c.V)
    col = dye(c, col, 0.12, 0.05, seed)
    f1, f2, cid = c.cells(0.02, seed + 1)
    e = np.clip((f2 - f1) * 3.0, 0, 1)
    peb = (cid > 0.55)
    col = mixc(col, bc(hs('#8a7a62'), col.shape), peb * e * 0.7)
    m = (c.noise(0.03, 3, seed + 2) > 0.62) * sstep(0.4, 0.8, c.V)
    col = mixc(col, bc(hs(moss), col.shape), m * 0.8)
    g = c.noise(0.004, 2, seed + 3)
    col *= (0.9 + 0.2 * g)[..., None]
    o['c'] = col
    o['h'] += e * peb * 0.0009 + (g - 0.5) * 0.0004
    o['r'] = (0.92 + 0.05 * g).astype(np.float32)
    return o


def p_stem(c, base='#2f7d54', hi='#8fd07a', lo='#173d36', seed=111, **kw):
    """Ribbed stem: vertical gradient, 14 ribs around, pale fuzz speckle."""
    o = new_out(c)
    col = grad([(0.0, lo), (0.45, base), (1.0, hi)], c.V)
    col = dye(c, col, 0.08, 0.06, seed)
    ribs = 0.5 + 0.5 * np.sin(2 * PI * c.X / 0.028)
    col *= (0.86 + 0.20 * ribs)[..., None]
    fz = c.noise(0.003, 2, seed + 1)
    col = mixc(col, bc(hs('#c8e8a8'), col.shape), (fz > 0.78) * 0.35)
    o['c'] = col
    o['h'] += (ribs - 0.5) * 0.0011 + (fz - 0.5) * 0.0003
    o['r'] = (0.62 + 0.1 * (1 - ribs)).astype(np.float32)
    return o


def p_pod(c, deep='#6a2a52', mid='#e0626a', hi='#ffb89a', seed=121, **kw):
    """Seed-pod bulb (lat-long ellipsoid): coral gradient, 6 painted ribs aligned with the
    displaced geometry ridges, freckles and warm blush patches."""
    o = new_out(c)
    col = grad([(0.0, deep), (0.45, mid), (0.8, hi), (1.0, '#ffd0a8')], c.V)
    col = dye(c, col, 0.07, 0.06, seed)
    rib = 0.5 + 0.5 * np.cos(2 * PI * c.U * 6.0)
    groove = (1 - rib) ** 2
    col *= (0.84 + 0.22 * rib)[..., None]
    col = mixc(col, bc(hs(deep), col.shape), groove * 0.35)
    f1, f2, cid = c.cells(0.016, seed + 2)
    fr = c.aa(0.0016 - f1 * 0.016, 1.0) * (cid > 0.6)
    col = mixc(col, bc(hs('#ffd9a0'), col.shape), fr * 0.55)
    bl = c.noise(0.07, 3, seed + 3)
    col = mixc(col, bc(hs('#ff7a68'), col.shape), np.clip((bl - 0.55) * 2, 0, 1) * 0.4 * sstep(0.3, 0.7, c.V))
    o['c'] = col
    o['h'] += (rib - 0.5) * 0.0012 - groove * 0.0006 - fr * 0.0002
    o['r'] = (0.42 + 0.18 * groove).astype(np.float32)
    return o


def p_nozzle(c, base='#a24a60', hi='#e08a80', lo='#5a2040', seed=131, **kw):
    """Trumpet nozzle (tube UV: u around, v base->lip): rose gradient, lengthwise stripes, pale lip."""
    o = new_out(c)
    col = grad([(0.0, lo), (0.55, base), (1.0, hi)], c.V)
    col = dye(c, col, 0.06, 0.04, seed)
    stripes = 0.5 + 0.5 * np.sin(2 * PI * c.U * 10.0)
    col *= (0.88 + 0.16 * stripes)[..., None]
    col = mixc(col, bc(hs('#ffd0a0'), col.shape), sstep(0.82, 1.0, c.V) * 0.55)
    o['c'] = col
    o['h'] += (stripes - 0.5) * 0.0006
    o['r'] = (0.45 + 0.1 * stripes).astype(np.float32)
    return o


def p_vein(c, base='#ffcf6a', hot='#fff0b0', **kw):
    """Glowing amber veins / charging orb pulse (emissive)."""
    o = new_out(c)
    k = 0.5 + 0.5 * np.sin(2 * PI * c.V * 3.0)
    col = mixc(bc(hs(base), o['c'].shape), bc(hs(hot), o['c'].shape), k * 0.7)
    o['c'] = col
    o['e'] = col * 1.4
    o['r'][:] = 0.35
    return o


def build_tireur():
    SX = 0.09  # v1 centering shift, baked into every X coordinate
    b = Builder('Tireur', (0.9, 1.35), atlas=1024, ao_dist=0.11, ao_samples=8)
    b.material('main')
    b.material('eyes', no_outline=True)
    b.material('glow', emissive=2.2, no_outline=True)
    BC = V((-0.10 + SX, 0, 0.90))
    BR = (0.31, 0.30, 0.33)
    NZ = 0.82
    b.bone('root', (0, 0, 0), (0, 0, 0.12))
    b.bone('stem1', (-0.10 + SX, 0, 0.12), (-0.20 + SX, 0, 0.42), 'root')
    b.bone('stem2', (-0.20 + SX, 0, 0.42), (-0.10 + SX, 0, 0.72), 'stem1')
    b.bone('bulb', tuple(BC), (BC.x, 0, 1.2), 'stem2')
    b.bone('nozzle', (0.12 + SX, 0, NZ), (0.36 + SX, 0, NZ), 'bulb')
    for s_, side in ((1, 'L'), (-1, 'R')):
        b.bone('eye' + side, (0.14 + SX, s_ * 0.14, 1.0), (0.24 + SX, s_ * 0.14, 1.0), 'bulb')
        b.bone('brow' + side, (0.15 + SX, s_ * 0.14, 1.14), (0.24 + SX, s_ * 0.14, 1.14), 'bulb')
    b.bone('leafA', (-0.10 + SX, 0, 0.10), (-0.10 + SX, 0, 0.3), 'root')
    b.bone('leafB', (-0.10 + SX, 0, 0.10), (-0.10 + SX, 0, 0.3), 'root')
    b.bone('glow', (0.40 + SX, 0, NZ), (0.48 + SX, 0, NZ), 'nozzle')
    b.bone('flash', (0.46 + SX, 0, NZ), (0.54 + SX, 0, NZ), 'nozzle')
    b.bone('veins', tuple(BC), (BC.x, 0, 1.2), 'bulb')

    # ---------------- mound
    bm = sbm()
    size = ell(bm, (-0.10 + SX, 0, 0.07), (0.27, 0.27, 0.12), nu=30, nv=14)
    displace(bm, lambda co, n, uv: 0.006 * (scalar_fbm(uv[0], uv[1], 9, 3, 4) - 0.5))
    b.part('Mound', bm, size, p_soil, bone='root', periodic=True, density=1.0, shadow='#3a2f1c')

    # ---------------- ground rosette: two tiers, broad cupped leaves (v1 weakness: rosette too thin)
    greens = dict(base=('#1f6a46', '#8fcf6a'), edge='#d8eca0', veinc='#eaffc0')
    tiers = [  # (yaw deg, pitch, length, half-width, bone)
        (-35, 0.38, 0.55, 0.150, 'leafA'), (30, 0.42, 0.52, 0.148, 'leafA'), (95, 0.36, 0.56, 0.150, 'leafA'),
        (160, 0.40, 0.53, 0.148, 'leafB'), (215, 0.37, 0.55, 0.150, 'leafB'), (275, 0.42, 0.52, 0.148, 'leafB'),
        (60, 0.85, 0.40, 0.128, 'leafA'), (180, 0.90, 0.42, 0.130, 'leafB'), (300, 0.85, 0.40, 0.128, 'leafA'),
        (125, 1.10, 0.24, 0.085, 'leafB'), (245, 1.05, 0.23, 0.082, 'leafA'), (5, 1.12, 0.24, 0.085, 'leafB'),
    ]
    for k, (yaw, pitch, ln, wd, bone) in enumerate(tiers):
        ya = rad(yaw)
        d = V((cos(ya) * cos(pitch), sin(ya) * cos(pitch), sin(pitch)))
        base = V((-0.10 + SX, 0, 0.10))
        mid = base + d * ln * 0.5 + V((0, 0, 0.035))
        tip = base + d * ln + V((0, 0, 0.02))
        bm = sbm()
        size = strip(bm, [base, mid, tip], lambda t, wd=wd: wd * sin(PI * min(1, t ** 0.7)) * (1 - 0.15 * t),
                     0.014, thickdir=(0, 0, 1), sub=6, cup=0.14)
        b.part('Leaf%d' % k, bm, size, p_leaf, mat='main', bone=bone, density=0.8,
               args=dict(seed=200 + k, **greens), shadow='#2a5a34')

    # ---------------- stem (chain skinned over stem1/stem2)
    bm = sbm()
    size = limb(bm, [(-0.10 + SX, 0, 0.10), (-0.20 + SX, 0, 0.30), (-0.18 + SX, 0, 0.5), (-0.10 + SX, 0, 0.66), (-0.10 + SX, 0, 0.78)],
                [0.105, 0.09, 0.08, 0.075, 0.07], sides=20, sub=5, capn=3)
    displace(bm, lambda co, n, uv: 0.0022 * math.sin(2 * PI * uv[0] * 14.0))
    J = [V((-0.10 + SX, 0, 0.12)), V((-0.20 + SX, 0, 0.42)), V((-0.10 + SX, 0, 0.74))]
    b.part('Stem', bm, size, p_stem, wfn=lambda p, J=J: chain(p, J, ['stem1', 'stem2'], 0.14),
           periodic=True, density=1.0, shadow='#2a5a34')

    # ---------------- bulb: ribbed pod
    bm = sbm()
    size = ell(bm, BC, BR, nu=52, nv=34)
    displace(bm, lambda co, n, uv: 0.011 * math.cos(tau * 6.0 * uv[0]))
    b.part('Bulb', bm, size, p_pod, bone='bulb', periodic=True, density=1.4, shadow='#7a3a4a')

    # ---------------- eyes + brows
    for s_, side in ((1, 'L'), (-1, 'R')):
        eyecap(b, 'Eye' + side, V((0.14 + SX, s_ * 0.14, 1.0)), V((1.0, s_ * 0.25, 0.05)), (0.082, 0.10, 0.115), s_, 'eye' + side)
        bm = sbm()
        rot = Matrix.Rotation(s_ * rad(24), 3, 'X')
        size = ell(bm, (0.14 + SX, s_ * 0.14, 1.145), (0.06, 0.115, 0.032), basis=rot, nu=16, nv=10)
        b.part('Brow' + side, bm, size, p_lid, bone='brow' + side, periodic=True, density=0.7,
               args=dict(color='#7a2c4c'), shadow='#4a1c34')

    # ---------------- trumpet nozzle: flared tube, open mouth, cream lip, dark throat
    bm = sbm()
    size = limb(bm, [(0.10 + SX, 0, NZ), (0.22 + SX, 0, NZ), (0.33 + SX, 0, NZ)], [0.085, 0.115, 0.15],
                sides=24, sub=3, capn=2, caps=(True, False))
    for f in [f for f in bm.faces if f.calc_center_median().x > 0.325 + SX]:
        bm.faces.remove(f)
    b.part('Nozzle', bm, size, p_nozzle, bone='nozzle', periodic=True, density=1.0, shadow='#7a2a3a')
    bm = sbm()
    size = torus(bm, (0.335 + SX, 0, NZ), (1, 0, 0), 0.15, 0.028, nseg=28, sides=10)
    b.part('Lip', bm, size, p_flat, bone='nozzle', periodic=True, density=0.7,
           args=dict(color='#f0c890', amount=0.04, scale=0.02, rough=0.5), shadow='#7a5230')
    bm = sbm()
    size = ell(bm, (0.30 + SX, 0, NZ), (0.02, 0.135, 0.135), nu=20, nv=12)
    b.part('Throat', bm, size, p_flat, bone='nozzle', periodic=True, density=0.5,
           args=dict(color='#241018', amount=0.02, scale=0.03, rough=0.9), shadow='#100408')

    # ---------------- pod spines + calyx sepals
    cream = dict(base='#8a4a3a', mid='#f2c78a', tip='#fff1c9', rings=0.0)
    for k, (ya, pa) in enumerate(((200, 40), (160, 40), (180, 75), (230, 70), (130, 70), (270, 40), (90, 40), (20, 55))):
        ya_, pa_ = rad(ya), rad(pa)
        d = V((cos(ya_) * cos(pa_), sin(ya_) * cos(pa_), sin(pa_)))
        if d.x > 0.55 and abs(d.y) < 0.45:
            continue  # keep the face/nozzle side clear
        b0 = surf(BC, BR, d) - d * 0.02
        bm = sbm()
        size = thorn(bm, b0, b0 + d * 0.12, 0.04, sides=7)
        b.part('Spine%d' % k, bm, size, p_thorn, bone='bulb', density=0.5, args=dict(seed=300 + k, **cream), shadow='#7a5230')
    for k in range(5):
        ya = rad(36 + 72 * k)
        d = V((cos(ya) * 0.75, sin(ya) * 0.75, 0.65))
        base = V((BC.x, 0, 0.62))
        bm = sbm()
        size = strip(bm, [base, base + d * 0.13 + V((0, 0, 0.02)), base + d * 0.24], lambda t: 0.075 * sin(PI * min(1, t ** 0.8)),
                     0.010, thickdir=(cos(ya), sin(ya), 0.2), sub=3, cup=0.1)
        b.part('Sepal%d' % k, bm, size, p_leaf, mat='main', bone='bulb', density=0.5,
               args=dict(seed=310 + k, base=('#2b7a50', '#9ccf72'), edge='#d8eca0', veinc='#eaffc0'), shadow='#2a5a34')

    # ---------------- poppers: charging orb, muzzle burst, glowing veins
    orb_c = (0.40 + SX, 0, NZ)
    bm = sbm()
    size = ell(bm, orb_c, (0.15, 0.15, 0.15), nu=16, nv=10)
    b.part('Orb', bm, size, p_spark, mat='glow', bone='glow', pop=orb_c, density=0.5, shadow='#ffb02a')
    fc = (0.46 + SX, 0, NZ)
    for k, (uu, vv, ro, ri) in enumerate((((1, 0, 0), (0, 0, 1), 0.5, 0.13), ((0, 1, 0), (0, 0, 1), 0.4, 0.11))):
        bm = sbm()
        size = star_mesh(bm, fc, uu, vv, ro, ri, points=8, thick=0.03)
        b.part('Flash%d' % k, bm, size, p_spark, mat='glow', bone='flash', pop=fc, density=0.3, shadow='#ffb02a')
    for k in range(6):
        al = rad(30 + 60 * k)
        pts = []
        for beta in (50, 70, 90, 110, 130):
            b_ = rad(beta)
            d = V((cos(b_), sin(b_) * cos(al), sin(b_) * sin(al)))
            pts.append(surf(BC, BR, d) + d * 0.012)
        bm = sbm()
        size = limb(bm, pts, [0.022] * 5, sides=5, sub=2, capn=1)
        b.part('Vein%d' % k, bm, size, p_vein, mat='glow', bone='veins', pop=tuple(BC), density=0.4, shadow='#ffb02a')
    b.build()
    return b


def tireur_clips(b):
    HIDE = {'glow': dict(sc=1.0), 'flash': dict(sc=1.0), 'veins': dict(sc=1.0)}

    def base(a, sway=1.0):
        return {
            'stem1': dict(rot=(0, 4.0 * sway * sin(a), 0)),
            'stem2': dict(rot=(2.5 * sway * sin(a - 0.7), 6.0 * sway * sin(a - 0.8), 0)),
            'leafA': dict(rot=(3.0 * sin(a + 0.5), 5.0 * sin(a + 0.3), 0)),
            'leafB': dict(rot=(3.0 * sin(a + 2.5), 5.0 * sin(a + 2.7), 0)),
        }

    def idle(f, p):
        a = tau * p
        sp = base(a)
        blink = 1.0 - 0.88 * (ss(0.40, 0.44, p) - ss(0.46, 0.52, p))
        sp['bulb'] = dict(rot=(2.0 * sin(a - 1.4), 6.0 * sin(a - 1.5), 0), sc=(1 + 0.025 * sin(a), 1 + 0.025 * sin(a), 1 - 0.02 * sin(a)))
        sp['nozzle'] = dict(rot=(0, 3.0 * sin(a - 2.0), 0), sc=(1, 1 + 0.06 * sin(2 * a), 1 + 0.06 * sin(2 * a)))
        sp['eyeL'] = dict(sc=(1, 1, blink))
        sp['eyeR'] = dict(sc=(1, 1, blink))
        sp['browL'] = dict(rot=(1.5 * sin(a), 0, 0))
        sp['browR'] = dict(rot=(-1.5 * sin(a), 0, 0))
        sp.update(HIDE)
        return sp

    def telegraph(f, p):
        a = tau * p
        pulse = 0.5 + 0.5 * sin(tau * 3 * p - 0.6)
        jit = 1.0 if f % 2 else -1.0
        sp = {
            'stem1': dict(rot=(0, -7 + 1.5 * sin(tau * 3 * p), 0), loc=(0.012 * jit, 0, 0)),
            'stem2': dict(rot=(1.5 * jit, -13 + 2.0 * sin(tau * 3 * p - 0.5), 0), loc=(-0.01 * jit, 0, 0)),
            'bulb': dict(rot=(0, -7, 0), sc=(1.14 + 0.1 * pulse, 1.14 + 0.1 * pulse, 1.14 + 0.08 * pulse), loc=(0, 0.01 * jit, 0)),
            'nozzle': dict(sc=(1.0 - 0.1 * pulse, 1.35 + 0.22 * pulse, 1.35 + 0.22 * pulse)),
            'eyeL': dict(sc=(1.2, 1.2 + 0.1 * pulse, 1.2 + 0.1 * pulse)), 'eyeR': dict(sc=(1.2, 1.2 + 0.1 * pulse, 1.2 + 0.1 * pulse)),
            'browL': dict(rot=(16, 0, 0), loc=(0, 0, -0.03)), 'browR': dict(rot=(-16, 0, 0), loc=(0, 0, -0.03)),
            'leafA': dict(rot=(-6, 8 * sin(tau * 3 * p), 0)), 'leafB': dict(rot=(6, -8 * sin(tau * 3 * p), 0)),
            'glow': dict(sc=24 + 14 * pulse),
            'veins': dict(sc=52 + 8 * pulse),
            'flash': dict(sc=1.0),
        }
        return sp

    b.loop('Idle', 36, idle)
    b.loop('Telegraph', 18, telegraph)

    def fire(stem2_y, stem1_y, bulb, noz, glow_s, flash_s, veins_s, bulb_y=0.0, eyes=1.2, brow=14, jit=0.0):
        return {
            'stem1': dict(rot=(0, stem1_y, 0)), 'stem2': dict(rot=(0, stem2_y, 0), loc=(jit, 0, 0)),
            'bulb': dict(rot=(0, bulb_y, 0), sc=bulb),
            'nozzle': dict(sc=noz),
            'eyeL': dict(sc=(1, 1, eyes)), 'eyeR': dict(sc=(1, 1, eyes)),
            'browL': dict(rot=(brow, 0, 0)), 'browR': dict(rot=(-brow, 0, 0)),
            'leafA': dict(rot=(0, -stem2_y * 0.4, 0)), 'leafB': dict(rot=(0, -stem2_y * 0.4, 0)),
            'glow': dict(sc=glow_s), 'flash': dict(sc=flash_s), 'veins': dict(sc=veins_s),
        }

    b.once('Fire', {
        1: fire(-13, -7, (1.24, 1.24, 1.2), (0.95, 1.5, 1.5), 36, 1.0, 58, -7, 1.25, 16),
        2: fire(12, 6, (0.80, 0.84, 0.74), (1.35, 0.8, 0.8), 1.0, 40, 1.0, 8, 1.3, 14),
        3: fire(16, 8, (0.84, 0.86, 0.78), (1.4, 0.78, 0.78), 1.0, 52, 1.0, 10, 1.3, 6, 0.01),
        5: fire(-9, -4, (1.0, 1.0, 1.1), (1.1, 0.9, 0.9), 1.0, 24, 1.0, -4, 1.0, 0),
        7: fire(4, 2, (1.07, 1.07, 0.97), (0.96, 1.08, 1.08), 1.0, 1.0, 1.0, 2, 1.0, 0),
        9: fire(-2, -1, (0.99, 0.99, 1.02), (1.0, 0.98, 0.98), 1.0, 1.0, 1.0, -1, 1.0, 0),
        11: fire(0, 0, (1, 1, 1), (1, 1, 1), 1.0, 1.0, 1.0, 0, 1.0, 0),
    })


# =============================================================================================================== LUCIOLE
def p_fur(c, deep='#a8402e', mid='#e8913f', hi='#ffe08a', seed=401, **kw):
    """Furry amber orb: warm vertical gradient, directional fur streaks, glowing belly bounce."""
    o = new_out(c)
    col = grad([(0.0, deep), (0.5, mid), (1.0, hi)], c.V)
    col = dye(c, col, 0.08, 0.05, seed)
    streak = c.noise(0.004, 3, seed + 1, aniso=0.18)
    col *= (0.88 + 0.22 * streak)[..., None]
    o['h'] += (streak - 0.5) * 0.0012
    # lantern light bouncing from below-back
    bounce = sstep(0.55, 0.05, c.V) * (0.5 + 0.5 * c.noise(0.05, 2, seed + 2))
    col = mixc(col, bc(hs('#ffcf7a'), col.shape), bounce * 0.45)
    # dark speckle between tufts
    sp = c.noise(0.003, 2, seed + 3)
    col = mixc(col, bc(hs(deep), col.shape), (sp > 0.8) * 0.4)
    o['c'] = col
    o['r'] = (0.55 + 0.15 * (1 - streak)).astype(np.float32)
    return o


def p_lantern(c, base='#ffb040', hot='#fff0b0', deep='#c06018', seed=411, **kw):
    """Lantern tail: honeycomb cells over a hot gradient, strong emissive."""
    o = new_out(c)
    col = grad([(0.0, deep), (0.45, base), (0.75, hot), (1.0, base)], c.V)
    col = dye(c, col, 0.05, 0.03, seed)
    f1, f2, cid = c.cells(0.018, seed + 1)
    e = np.clip((f2 - f1) * 3.0, 0, 1)
    col *= (0.82 + 0.18 * e)[..., None]
    col = mixc(col, bc(hs(deep), col.shape), (1 - e) * 0.35)
    o['c'] = col
    o['e'] = np.clip(col * 1.6, 0, 1)
    o['h'] += e * 0.0005
    o['r'][:] = 0.35
    return o


def p_wing(c, root='#fff6d2', tip='#8fd9d0', seed=421, **kw):
    """Translucent wing membrane (planar UVs, hinge at v=0, u across): milky root fading to a
    mint tip, radial veins from the hinge (faintly emissive), soft alpha rim."""
    o = new_out(c)
    col = grad([(0.0, root), (0.55, '#e8fff0'), (1.0, tip)], c.V ** 0.9)
    col = dye(c, col, 0.04, 0.05, seed)
    du, dv = (c.U - 0.5) * c.Wm, c.V * c.Hm + 0.02
    r = np.hypot(du, dv)
    phi = np.arctan2(dv, du)
    vn = (0.5 + 0.5 * np.sin(phi * 9.0)) * np.exp(-r / 0.28)
    col = mixc(col, bc(hs('#4a8a84'), col.shape), np.clip(vn, 0, 1) * 0.38)
    col = mixc(col, bc(hs('#ffffff'), col.shape), np.clip(vn - 0.55, 0, 1) * 0.5)
    o['c'] = col
    o['e'] = np.clip(vn[..., None] * np.array([0.35, 0.75, 0.68], np.float32) * 0.8, 0, 1)
    # alpha: opaque at the hinge, softening toward tip and side rims
    a = np.minimum(sstep(1.0, 0.86, c.V) * 0.45 + 0.55, sstep(0.5, 0.42, np.abs(c.U - 0.5)) * 0.5 + 0.5)
    o['a'] = np.clip(a, 0.15, 1.0).astype(np.float32)
    o['h'] += vn * 0.0002
    o['r'][:] = 0.35
    return o


def wing_membrane(bm, hinge, direction, length, width, camber=0.06, nL=9, nW=7):
    """Flat fan membrane: rows along `direction`, width swells mid-blade, arched camber.
    Planar UVs (u across, v along, hinge at v=0). Returns (2*width, length)."""
    uvl = bm.loops.layers.uv.verify()
    U = URect((0, 0, 1, 1))
    d = V(direction).normalized()
    side = d.cross(V((0, 0, 1)))
    if side.length < 1e-4:
        side = V((0, 1, 0))
    side = side.normalized()
    hinge = V(hinge)
    rows = []
    for i in range(nL):
        t = i / (nL - 1)
        w = width * sin(PI * min(1, 0.12 + 0.88 * t ** 0.8)) * (1 - 0.2 * t) + 0.004
        centre = hinge + d * (length * t) + V((0, 0, camber * sin(PI * t)))
        rows.append([bm.verts.new(centre + side * (w * (2 * j / (nW - 1) - 1))) for j in range(nW)])
    for i in range(nL - 1):
        for j in range(nW - 1):
            mkface(bm, uvl, (rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]),
                   (U(j / (nW - 1), i / (nL - 1)), U((j + 1) / (nW - 1), i / (nL - 1)),
                    U((j + 1) / (nW - 1), (i + 1) / (nL - 1)), U(j / (nW - 1), (i + 1) / (nL - 1))))
    return (2 * width, length)


def build_luciole():
    b = Builder('Luciole', (0.8, 0.9), atlas=1024, wing_atlas=512, ao_dist=0.10, ao_samples=8)
    b.material('main')
    b.material('eyes', no_outline=True)
    b.material('glow', emissive=2.6, no_outline=True)
    b.material('wing', emissive=0.5, double=True, no_outline=True, atlas='W', alpha=True)
    C = V((0.0, 0.0, 0.45))
    R = (0.25, 0.24, 0.25)
    b.bone('root', (0, 0, 0), (0, 0, 0.15))
    b.bone('body', tuple(C), (0, 0, 0.7), 'root')
    b.bone('eye', (0.17, 0, 0.45), (0.3, 0, 0.45), 'body')
    b.bone('lantern', (-0.26, 0, 0.34), (-0.4, 0, 0.34), 'body')
    for s_, side in ((1, 'L'), (-1, 'R')):
        b.bone('wingF' + side, (-0.07, s_ * 0.07, 0.60), (-0.32, s_ * 0.20, 0.98), 'body')
        b.bone('wingB' + side, (-0.09, s_ * 0.07, 0.55), (-0.39, s_ * 0.22, 0.75), 'body')
    b.bone('legF', (0.08, 0, 0.24), (0.08, 0, 0.06), 'body')
    b.bone('legB', (-0.08, 0, 0.24), (-0.08, 0, 0.06), 'body')
    for s_, side in ((1, 'L'), (-1, 'R')):
        b.bone('ant' + side, (0.10, s_ * 0.06, 0.62), (0.28, s_ * 0.10, 0.78), 'body')

    # ---------------- furry orb
    bm = sbm()
    size = ell(bm, C, R, nu=44, nv=28)
    displace(bm, lambda co, n, uv: 0.004 * (scalar_fbm(uv[0], uv[1], 26, 3, 9) - 0.5))
    b.part('Orb', bm, size, p_fur, bone='body', periodic=True, density=1.4, shadow='#7a3a20')

    # ---------------- thorn crown (skip the face and the wing roots)
    plum = dict(color='#8a3f5a', hi='#d07a8c', lo='#4a1c34', cell=0.012)
    for k, ang in enumerate((-150, -115, -80, -45, 175, 140, -15)):
        a_ = rad(ang)
        d = V((cos(a_), 0.0, sin(a_)))
        b0 = surf(C, R, d) - d * 0.02
        bm = sbm()
        size = thorn(bm, b0, b0 + d * 0.14, 0.042, sides=7)
        b.part('Thorn%d' % k, bm, size, p_skin, bone='body', density=0.5, args=dict(seed=440 + k, **plum), shadow='#4a1c34')
    for k, (sy, ang) in enumerate(((1, -30), (-1, -30), (1, 200), (-1, 200))):
        a_ = rad(ang)
        d = V((cos(a_) * 0.5, sy * 0.85, sin(a_) * 0.5)).normalized()
        b0 = surf(C, R, d) - d * 0.02
        bm = sbm()
        size = thorn(bm, b0, b0 + d * 0.12, 0.038, sides=7)
        b.part('SideThorn%d' % k, bm, size, p_skin, bone='body', density=0.5, args=dict(seed=450 + k, **plum), shadow='#4a1c34')

    # ---------------- one huge lashed eye + heavy upper lid
    eyecap(b, 'Eye', V((0.175, 0, 0.45)), V((1.0, 0, 0.02)), (0.10, 0.125, 0.15), 1, 'eye')
    bm = sbm()
    size = ell(bm, (0.155, 0, 0.565), (0.085, 0.15, 0.05), nu=18, nv=10)
    b.part('Lid', bm, size, p_lid, bone='eye', periodic=True, density=0.6, args=dict(color='#5a2440'), shadow='#3a1428')

    # ---------------- lantern tail + cage
    bm = sbm()
    size = ell(bm, (-0.27, 0, 0.34), (0.10, 0.085, 0.085), nu=26, nv=16)
    b.part('Lantern', bm, size, p_lantern, mat='glow', bone='lantern', periodic=True, density=0.9, shadow='#7a2a08')
    for k, off in enumerate(((-0.015, 0), (0.015, 0))):
        bm = sbm()
        size = torus(bm, (-0.27 + off[0], 0, 0.34), (1, 0, 0), 0.092, 0.008, nseg=20, sides=6)
        b.part('Cage%d' % k, bm, size, p_flat, bone='lantern', periodic=True, density=0.4,
               args=dict(color='#4a2c3a', amount=0.03, scale=0.02, rough=0.5), shadow='#2a1420')

    # ---------------- jointed legs (front pair / back pair)
    for lx, bone in ((0.08, 'legF'), (-0.08, 'legB')):
        for k, s_ in enumerate((1, -1)):
            bm = sbm()
            size = limb(bm, [(lx, s_ * 0.09, 0.27), (lx + 0.03, s_ * 0.13, 0.17), (lx + 0.05, s_ * 0.14, 0.07)],
                        [0.036, 0.030, 0.028], sides=8, sub=2, capn=2)
            b.part('Leg%s%d' % (bone[-1], k if s_ > 0 else k + 2), bm, size, p_skin, bone=bone, density=0.4,
                   args=dict(color='#8a3f5a', hi='#d07a8c', lo='#4a1c34', cell=0.010, seed=460 + k), shadow='#4a1c34')
            bm = sbm()
            size = ell(bm, (lx + 0.05, s_ * 0.14, 0.05), (0.045, 0.04, 0.035), nu=12, nv=8)
            b.part('Foot%s%d' % (bone[-1], k if s_ > 0 else k + 2), bm, size, p_skin, bone=bone, density=0.3,
                   args=dict(color='#7a3350', hi='#c8707f', lo='#3f1830', cell=0.010, seed=470 + k), shadow='#4a1c34')

    # ---------------- antennae (new bones antL/antR) with glowing tips
    for s_, side in ((1, 'L'), (-1, 'R')):
        base = V((0.10, s_ * 0.06, 0.62))
        tip = V((0.28, s_ * 0.10, 0.78))
        mid = (base + tip) / 2 + V((0.02, s_ * 0.01, 0.03))
        bm = sbm()
        size = limb(bm, [base, mid, tip], [0.016, 0.013, 0.010], sides=8, sub=3, capn=2)
        b.part('Ant' + side, bm, size, p_skin, bone='ant' + side, density=0.4,
               args=dict(color='#8a3f5a', hi='#d07a8c', lo='#4a1c34', cell=0.008, seed=480 + int(s_)), shadow='#4a1c34')
        bm = sbm()
        size = ell(bm, tip, (0.026, 0.026, 0.026), nu=12, nv=8)
        b.part('AntTip' + side, bm, size, p_spark, mat='glow', bone='ant' + side, density=0.3, shadow='#ffb02a')

    # ---------------- four veined wing membranes + shaft veins
    wings = [  # (name, hinge, direction, length, width, bone)
        ('F', (-0.07, 0.07, 0.60), (-0.72, 0.42, 0.50), 0.52, 0.150, 'wingFL'),
        ('F', (-0.07, -0.07, 0.60), (-0.72, -0.42, 0.50), 0.52, 0.150, 'wingFR'),
        ('B', (-0.09, 0.07, 0.55), (-0.85, 0.35, 0.18), 0.40, 0.120, 'wingBL'),
        ('B', (-0.09, -0.07, 0.55), (-0.85, -0.35, 0.18), 0.40, 0.120, 'wingBR'),
    ]
    for k, (kind, hinge, direction, ln, wd, bone) in enumerate(wings):
        bm = sbm()
        size = wing_membrane(bm, hinge, direction, ln, wd, camber=0.05)
        b.part('Wing%s%d' % (kind, k), bm, size, p_wing, mat='wing', bone=bone, closed=False, density=0.6,
               args=dict(seed=490 + k), shadow='#4a8a84')
        d = V(direction).normalized()
        h = V(hinge)
        bm = sbm()
        size = limb(bm, [h, h + d * ln * 0.5 + V((0, 0, 0.02)), h + d * ln * 0.92], [0.012, 0.009, 0.005], sides=5, sub=2, capn=1)
        b.part('WingVein%d' % k, bm, size, p_flat, bone=bone, density=0.3,
               args=dict(color='#e8fff0', amount=0.02, scale=0.02, rough=0.5), shadow='#4a8a84')
    b.build()
    return b


def luciole_clips(b):
    def idle(f, p):
        a = tau * p
        flap = sin(2 * a)
        flap2 = sin(2 * a - 0.7)
        sp = {
            'body': dict(loc=(0, 0, 0.035 * sin(a) + 0.012 * sin(2 * a - 1)), rot=(2.0 * sin(a), 4.0 * sin(a + 0.5), 0),
                           sc=(1 + 0.02 * sin(2 * a), 1 + 0.02 * sin(2 * a), 1 - 0.02 * sin(2 * a))),
            'eye': dict(sc=(1, 1 + 0.05 * sin(a), 1 + 0.05 * sin(a)), rot=(0, 0, 4 * sin(a))),
            'lantern': dict(sc=(1 + 0.12 * sin(a + 1), 1 + 0.12 * sin(a + 1), 1 + 0.12 * sin(a + 1)), rot=(0, 6 * sin(a), 0)),
            'legF': dict(rot=(10 * sin(a), 12 * sin(a + 1.0), 0)),
            'legB': dict(rot=(-10 * sin(a), -12 * sin(a + 1.0), 0)),
            'antL': dict(rot=(6 * sin(a + 0.8), 8 * sin(a + 0.4), 0)),
            'antR': dict(rot=(-6 * sin(a + 0.8), 8 * sin(a + 0.4), 0)),
        }
        for s_, side in ((1, 'L'), (-1, 'R')):
            sp['wingF' + side] = dict(rot=(s_ * (6 + 34 * flap), 6 * flap, 0))
            sp['wingB' + side] = dict(rot=(s_ * (4 + 30 * flap2), -5 * flap2, 0))
        return sp

    b.loop('Idle', 12, idle)


# ================================================================================================================ SHOTS
def p_seed(c, deep='#a01830', mid='#e8523a', hi='#ffb878', seed=601, **kw):
    """Molten seed core: deep red cracks over orange, hot freckles, strong emissive."""
    o = new_out(c)
    col = grad([(0.0, deep), (0.5, mid), (1.0, hi)], c.V)
    col = dye(c, col, 0.10, 0.05, seed)
    f1, f2, cid = c.cells(0.030, seed + 1)
    crack = np.clip((f2 - f1) * 2.2, 0, 1)
    col = mixc(col, bc(hs(deep), col.shape), (1 - crack) * 0.65)
    col = mixc(col, bc(hs('#fff0b0'), col.shape), (cid > 0.78) * crack * 0.7)
    o['c'] = col
    o['e'] = np.clip(col * 1.5, 0, 1)
    o['h'] += crack * 0.0006 - (1 - crack) * 0.0005
    o['r'] = (0.38 + 0.2 * (1 - crack)).astype(np.float32)
    return o


def p_wave(c, dark='#8a3238', mid='#e8704a', hot='#ffb25a', seed=611, **kw):
    """Shock-wave horn: ember gradient (dark tail -> hot prow), porous slag cells, slag drips."""
    o = new_out(c)
    t = c.V
    col = grad([(0.0, dark), (0.5, mid), (0.85, hot), (1.0, '#ffe0a0')], t)
    col = dye(c, col, 0.09, 0.05, seed)
    f1, f2, cid = c.cells(0.035, seed + 1)
    e = np.clip((f2 - f1) * 2.6, 0, 1)
    col *= (0.80 + 0.28 * e)[..., None]
    col = mixc(col, bc(hs(dark), col.shape), (1 - e) * 0.4 * (1 - t))
    drip = c.noise(0.02, 2, seed + 2, aniso=0.3)
    col = mixc(col, bc(hs(hot), col.shape), np.clip((drip - 0.6) * 2.5, 0, 1) * t * 0.5)
    o['c'] = col
    o['e'] = np.clip(col * sstep(0.45, 0.95, t)[..., None] * 1.2, 0, 1)
    o['h'] += e * 0.0008 + (drip - 0.5) * 0.0005
    o['r'] = (0.55 + 0.2 * (1 - t)).astype(np.float32)
    return o


def p_crest(c, base='#ffe8a0', tip='#ff9a3c', **kw):
    """White-hot crest line (emissive)."""
    o = new_out(c)
    col = mixc(bc(hs(base), o['c'].shape), bc(hs(tip), o['c'].shape), np.clip(c.V, 0, 1))
    o['c'] = col
    o['e'] = np.clip(col * 1.8, 0, 1)
    o['r'][:] = 0.3
    return o


def horn(bm, pts, radii, sides=12, sub=3):
    """Curved horn with elliptical cross-section (ra in the path plane, rb lateral)."""
    return limb(bm, pts, radii, sides=sides, sub=sub, capn=3, caps=(True, True))


def build_shots():
    b = Builder('Shots', None, atlas=1024, ao_dist=0.10, ao_samples=8)
    b.material('main')
    b.material('glow', emissive=2.0, no_outline=True)

    # ---------------- Seed: molten core + 12 fibonacci thorns (origin = centre)
    bm = sbm()
    size = ell(bm, (0, 0, 0), (0.125, 0.12, 0.125), nu=30, nv=20)
    b.part('Core', bm, size, p_seed, bone=None, density=1.2, shadow='#5a1010', group='Seed')
    n = 12
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n
        r = math.sqrt(max(0.0, 1 - y * y))
        th = i * 2.399963
        d = V((r * cos(th), r * sin(th), y))
        bm = sbm()
        size = thorn(bm, d * 0.105, d * 0.215, 0.036, sides=6)
        b.part('SeedThorn%d' % i, bm, size, p_thorn, bone=None, density=0.4,
               args=dict(base='#9a4a62', mid='#ffc080', tip='#ffe8b0', rings=0.0, seed=620 + i),
               shadow='#5a1c34', group='Seed')

    # ---------------- Wave: solid curved horn (reads as a crescent from any angle) + echo + hot crest
    spine = [(-0.58, -0.28), (-0.40, 0.00), (-0.14, 0.18), (0.12, 0.29), (0.32, 0.32), (0.36, 0.40),
             (0.48, 0.32), (0.55, 0.10), (0.52, -0.20), (0.36, -0.33)]
    radii = [(0.035, 0.07), (0.055, 0.12), (0.070, 0.15), (0.075, 0.16), (0.065, 0.14), (0.050, 0.10),
             (0.060, 0.12), (0.075, 0.15), (0.070, 0.14), (0.060, 0.11)]
    bm = sbm()
    size = horn(bm, [(x, 0, z) for x, z in spine], radii, sides=12, sub=3)
    b.part('WaveBody', bm, size, p_wave, bone=None, periodic=True, density=1.3, shadow='#5a1c20', group='Wave')
    echo = [(x * 0.5 - 0.34, z * 0.5 - 0.10) for x, z in spine]
    eradii = [(a * 0.55, c * 0.55) for a, c in radii]
    bm = sbm()
    size = horn(bm, [(x, 0, z) for x, z in echo], eradii, sides=10, sub=2)
    b.part('WaveEcho', bm, size, p_wave, bone=None, density=0.8, args=dict(dark='#5a1c28', mid='#a23a3a', hot='#e8704a', seed=630),
           shadow='#3a0e18', group='Wave')
    crest_pts = [(-0.58, 0, -0.28), (-0.40, 0, 0.00), (-0.14, 0, 0.18), (0.12, 0, 0.29), (0.32, 0, 0.32), (0.36, 0, 0.40), (0.48, 0, 0.32)]
    bm = sbm()
    size = limb(bm, [V(p) + V((0.012, 0, 0.028)) for p in crest_pts], [0.014, 0.019, 0.024, 0.026, 0.022, 0.019, 0.016],
                sides=6, sub=4, capn=2)
    b.part('WaveCrest', bm, size, p_crest, mat='glow', bone=None, density=0.5, shadow='#ffb02a', group='Wave')
    b.build_static()
    return b


def shots_clips(b):
    seed = next(m for m in b.meshes if m.name == 'Seed')
    wave = next(m for m in b.meshes if m.name == 'Wave')
    b.obj_loop(seed, 'Spin', 20,
               lambda f, p: dict(rot=(0, 360 * p, 0), sc=1.0 + 0.06 * (0.5 - 0.5 * cos(4 * PI * p))), linear=True)
    b.obj_loop(wave, 'Ripple', 24,
               lambda f, p: dict(sc=(1.0 + 0.05 * sin(tau * p + 1.2), 1.0 + 0.03 * sin(tau * p), 1.0 + 0.10 * sin(tau * p)),
                                 rot=(0, 2.5 * sin(tau * p + 0.6), 0),
                                 loc=(0.02 * sin(tau * p + 2.0), 0, 0.012 * sin(tau * p))))


# =============================================================================================================== GARDIEN
def p_bark(c, deep='#312015', mid='#8a5f36', hi='#d8b078', seed=701, moss_amt=0.5, **kw):
    """Old bark: warm vertical gradient, 9 painted grooves, grain streaks, moss settling in patches."""
    o = new_out(c)
    g = 0.5 + 0.5 * np.sin(2 * PI * c.U * 9.0 + c.noise(0.06, 2, seed) * 4.0)
    col = grad([(0.0, deep), (0.5, mid), (1.0, hi)], c.V)
    col = dye(c, col, 0.10, 0.07, seed)
    col *= (0.72 + 0.38 * g)[..., None]
    col = mixc(col, bc(hs(deep), col.shape), (1 - g) ** 3 * 0.5)
    gr = c.noise(0.015, 3, seed + 1, aniso=4.0)
    col *= (0.92 + 0.14 * gr)[..., None]
    m = sstep(0.58, 0.75, c.noise(0.05, 3, seed + 2)) * moss_amt
    mcol = mixc(bc(hs('#3f6f38'), col.shape), bc(hs('#79a64a'), col.shape), c.noise(0.02, 2, seed + 3))
    col = mixc(col, mcol, np.clip(m, 0, 1) * 0.9)
    knot = sstep(0.72, 0.9, c.noise(0.09, 2, seed + 4))
    col = mixc(col, bc(hs(deep), col.shape), knot * 0.45)
    o['c'] = col
    o['h'] += (g - 0.5) * 0.0022 + (gr - 0.5) * 0.0006 - knot * 0.0008
    o['r'] = (0.85 + 0.1 * (1 - g)).astype(np.float32)
    return o


def p_moss(c, dark='#3f6f38', hi='#a8e070', deep='#1c5a2a', seed=711, **kw):
    """Moss cushion: clumped cells, tiny leaf speckle, dark soil gaps."""
    o = new_out(c)
    f1, f2, cid = c.cells(0.030, seed)
    e = np.clip((f2 - f1) * 2.4, 0, 1)
    col = mixc(bc(hs(dark), o['c'].shape), bc(hs(hi), o['c'].shape), cid * 0.75 + e * 0.25)
    col = dye(c, col, 0.10, 0.04, seed + 1)
    col = mixc(col, bc(hs(deep), col.shape), (1 - e) * 0.55)
    sp = c.noise(0.006, 2, seed + 2)
    col = mixc(col, bc(hs('#c8e890'), col.shape), (sp > 0.76) * 0.6)
    o['c'] = col
    o['h'] += e * 0.0012 + (sp - 0.5) * 0.0004
    o['r'] = (0.9 + 0.05 * sp).astype(np.float32)
    return o


def p_mushcap(c, base='#b03a30', dot='#fff2dc', seed=721, **kw):
    """Toadstool cap (lat-long ellipsoid): russet gradient, cream warts, pale rim."""
    o = new_out(c)
    col = grad([(0.0, '#7a241e'), (0.55, base), (1.0, '#d86a50')], c.V)
    col = dye(c, col, 0.06, 0.03, seed)
    f1, f2, cid = c.cells(0.022, seed + 1)
    dots = c.aa(0.0045 - f1 * 0.022, 1.0) * (cid > 0.45) * sstep(0.25, 0.6, c.V)
    col = mixc(col, bc(hs(dot), col.shape), dots * 0.95)
    o['c'] = col
    o['h'] += dots * 0.0004 + (c.noise(0.008, 2, seed + 2) - 0.5) * 0.0003
    o['r'][:] = 0.5
    return o


def p_mouth(c, deep='#2a0a12', gum='#7a2a34', seed=731, **kw):
    """Open jaw: near-black throat, gum rim at the lip edge."""
    o = new_out(c)
    col = grad([(0.0, deep), (0.7, '#4a1420'), (1.0, gum)], c.V)
    o['c'] = col
    o['e'] = bc(hs(deep), col.shape) * 0.4
    o['r'][:] = 0.55
    return o


def p_seam(c, base='#c07020', hot='#ffb040', seed=761, **kw):
    """Smouldering root seams: dark bark crack with an amber heart, moderate emissive."""
    o = new_out(c)
    k = 0.5 + 0.5 * np.sin(2 * PI * c.V * 2.0)
    col = mixc(bc(hs('#5a2810'), o['c'].shape), bc(hs(base), o['c'].shape), 0.35 + 0.4 * k)
    col = mixc(col, bc(hs(hot), col.shape), np.clip(k - 0.55, 0, 1) * 0.9)
    o['c'] = col
    o['e'] = np.clip(col * 0.8, 0, 1)
    o['r'][:] = 0.5
    return o


def bark_disp(amp=0.030, freq=9.0, seed=3):
    def fn(co, n, uv):
        return amp * (abs(sin(freq * uv[0] * tau + 1.2 * sin(2.3 * uv[1] * tau + seed))) ** 0.6 - 0.5) * 2.0
    return fn


def build_gardien():
    b = Builder('Gardien', (2.4, 3.1), atlas=2048, ao_dist=0.25, ao_samples=8)
    b.material('main')
    b.material('eyes', no_outline=True)
    b.material('glow', emissive=2.0, no_outline=True)
    BARK = dict(seed=701)
    ARM = dict(seed=702, moss_amt=0.35)
    DARKBARK = dict(seed=703, moss_amt=0.25, mid='#6c4a2e', hi='#bb9058', deep='#24160f')
    b.bone('root', (0, 0, 0), (0, 0, 0.3))
    b.bone('torso', (0, 0, 1.2), (0, 0, 2.3), 'root')
    b.bone('head', (0.15, 0, 2.45), (0.3, 0, 2.9), 'torso')
    b.bone('crownF', (0.3, 0, 2.95), (0.4, 0, 3.15), 'head')
    b.bone('crownB', (-0.05, 0, 2.95), (-0.15, 0, 3.15), 'head')
    SH, EL, WR = {}, {}, {}
    for s_, side in ((1, 'L'), (-1, 'R')):
        SH[side] = (0.0, s_ * 1.0, 2.25)
        EL[side] = (0.28, s_ * 1.2, 1.52)
        WR[side] = (0.55, s_ * 1.14, 0.9)
        b.bone('eye' + side, (0.81, s_ * 0.22, 2.68), (0.91, s_ * 0.22, 2.68), 'head')
        b.bone('armU' + side, SH[side], EL[side], 'torso')
        b.bone('armF' + side, EL[side], WR[side], 'armU' + side)
        b.bone('fist' + side, WR[side], (0.66, s_ * 1.12, 0.6), 'armF' + side)
        b.bone('thigh' + side, (0.0, s_ * 0.55, 1.22), (0.12, s_ * 0.6, 0.7), 'root')
        b.bone('shin' + side, (0.12, s_ * 0.6, 0.7), (0.05, s_ * 0.62, 0.18), 'thigh' + side)
        b.bone('foot' + side, (0.05, s_ * 0.62, 0.18), (0.5, s_ * 0.62, 0.1), 'shin' + side)
    b.bone('stars', (0.2, 0, 3.3), (0.2, 0, 3.5), 'root')

    # ---------------- torso mass
    bm = sbm()
    size = ell(bm, (0.08, 0, 1.95), (0.76, 0.92, 0.70), nu=64, nv=40)
    displace(bm, bark_disp(0.045, 7.0, 3))
    b.part('Chest', bm, size, p_bark, bone='torso', periodic=True, density=1.2, args=dict(**BARK), shadow='#4a2c1a')
    bm = sbm()
    size = ell(bm, (0.0, 0, 1.48), (0.64, 0.72, 0.52), nu=40, nv=26)
    displace(bm, bark_disp(0.035, 8.0, 5))
    b.part('Belly', bm, size, p_bark, bone='torso', periodic=True, density=1.0,
           args=dict(seed=705, moss_amt=0.6, mid='#6a4b2f', hi='#a78251', deep='#26190f'), shadow='#4a2c1a')
    for s_ in (1, -1):
        bm = sbm()
        size = ell(bm, (0.0, s_ * 1.02, 2.3), (0.4, 0.38, 0.4), nu=24, nv=16)
        displace(bm, bark_disp(0.030, 8.0, 8 + s_))
        b.part('Shoulder%d' % (1 if s_ > 0 else 2), bm, size, p_bark, bone='torso', periodic=True, density=0.8,
               args=dict(**ARM), shadow='#4a2c1a')
    # back thorns
    for k, (x, y, z, dx, dy, dz) in enumerate(((-0.62, 0.3, 2.3, -0.6, 0.2, 0.8), (-0.7, -0.25, 2.05, -0.8, -0.1, 0.5), (-0.6, 0.0, 2.55, -0.4, 0.0, 0.9))):
        d = V((dx, dy, dz)).normalized()
        bm = sbm()
        size = thorn(bm, V((x, y, z)), V((x, y, z)) + d * 0.45, 0.1, sides=7)
        b.part('BackThorn%d' % k, bm, size, p_thorn, bone='torso', density=0.5,
               args=dict(base='#8a6a42', mid='#d9b073', tip='#f0dcae', rings=3.0, seed=740 + k), shadow='#5a4028')
    # moss cushions
    for k, (cc, rr) in enumerate((((0.0, 0.68, 2.62), (0.46, 0.4, 0.13)), ((0.1, -0.6, 2.68), (0.44, 0.38, 0.13)), ((-0.5, 0.0, 2.2), (0.36, 0.55, 0.14)),
                                  ((0.46, 0.32, 1.6), (0.26, 0.3, 0.09)), ((0.34, -0.5, 1.3), (0.26, 0.26, 0.09)), ((-0.35, 0.45, 1.4), (0.3, 0.24, 0.1)), ((0.36, 0.0, 2.52), (0.2, 0.34, 0.08)))):
        bm = sbm()
        size = ell(bm, cc, rr, nu=14, nv=9)
        b.part('Moss%d' % k, bm, size, p_moss, bone='torso', periodic=True, density=0.5, args=dict(seed=750 + k), shadow='#2a4a22')
    # glowing root seams across the chest
    for k, sp_ in enumerate(([(0.80, -0.16, 2.42), (0.84, -0.04, 2.22), (0.82, 0.08, 2.06), (0.84, 0.0, 1.88)],
                             [(0.82, 0.12, 2.3), (0.86, 0.22, 2.18), (0.83, 0.3, 2.04)],
                             [(0.84, -0.04, 2.14), (0.86, -0.2, 2.02), (0.82, -0.3, 1.9)])):
        bm = sbm()
        size = limb(bm, sp_, [0.022] * len(sp_), sides=5, sub=3, capn=1)
        b.part('Seam%d' % k, bm, size, p_seam, mat='glow', bone='torso', density=0.4, args=dict(seed=760 + k), shadow='#7a2a08')
    # shoulder twigs + leaf tufts
    for s_ in (1, -1):
        b0, b1 = V((-0.05, s_ * 1.0, 2.62)), V((-0.1, s_ * 1.2, 2.98))
        bm = sbm()
        size = limb(bm, [b0, (b0 + b1) / 2 + V((0.05, s_ * 0.04, 0)), b1], [0.1, 0.075, 0.045], sides=8, sub=3, capn=2)
        b.part('Twig%d' % (1 if s_ > 0 else 2), bm, size, p_bark, bone='torso', density=0.5, args=dict(seed=770 + s_, moss_amt=0.3), shadow='#4a2c1a')
        for k, (yw, pt) in enumerate(((0, 50), (60, 35), (-60, 35))):
            ya, pa = rad(yw), rad(pt)
            d = V((cos(ya) * cos(pa) * 0.6 - 0.3, s_ * (0.55 + 0.4 * sin(ya)), sin(pa) * 0.6))
            bm = sbm()
            size = strip(bm, [b1, b1 + d * 0.14 + V((0, 0, 0.02)), b1 + d * 0.26], lambda t: 0.09 * sin(PI * min(1, t ** 0.8)),
                         0.010, thickdir=(0, 0, 1), sub=3, cup=0.1)
            b.part('TwigLeaf%d%d' % ((1 if s_ > 0 else 2), k), bm, size, p_leaf, mat='main', bone='torso', density=0.4,
                   args=dict(seed=780 + k * 2 + (1 if s_ > 0 else 0), base=('#25702f', '#8cd05a'), edge='#d8eca0', veinc='#eaffc0'), shadow='#2a5a34')

    # ---------------- head with a real snout, open jaw and chin (v1 weakness: mouth hidden)
    hc, hr = V((0.36, 0, 2.62)), (0.56, 0.62, 0.46)
    bm = sbm()
    size = ell(bm, hc, hr, nu=56, nv=34)
    displace(bm, bark_disp(0.028, 7.0, 11))
    b.part('Head', bm, size, p_bark, bone='head', periodic=True, density=1.2,
           args=dict(seed=706, moss_amt=0.35, mid='#7a5a38', hi='#c49b64', deep='#2c1f16'), shadow='#4a2c1a')

    def fp(y, z, off=0.0):
        k = math.sqrt(max(1e-4, 1 - (y / hr[1]) ** 2 - ((z - hc[2]) / hr[2]) ** 2))
        return V((hc[0] + hr[0] * k + off, y, z))

    for s_, side in ((1, 'L'), (-1, 'R')):
        bm = sbm()
        size = ell(bm, fp(s_ * 0.22, 2.68, -0.03), (0.08, 0.17, 0.15), nu=14, nv=10)
        b.part('Socket' + side, bm, size, p_flat, bone='head', density=0.5,
               args=dict(color='#1c1109', amount=0.02, scale=0.03, rough=0.9), shadow='#0c0805')
        eyecap(b, 'Eye' + side, fp(s_ * 0.22, 2.68, 0.0), V((1.0, s_ * 0.35, 0.1)), (0.055, 0.135, 0.115), s_, 'eye' + side,
               theta=100.0, iris=(('#ffe27a', 0.0), ('#ffb23a', 0.3), ('#e0701c', 0.62), ('#7a3410', 0.88), ('#2a1408', 1.0)), slit=0.55)
        bm = sbm()
        size = ell(bm, fp(s_ * 0.22, 2.83, -0.02), (0.16, 0.25, 0.08), basis=Matrix.Rotation(s_ * rad(26), 3, 'X'), nu=14, nv=9)
        b.part('Brow' + side, bm, size, p_bark, bone='head', periodic=True, density=0.5,
               args=dict(seed=790 + int(s_), moss_amt=0.2, mid='#5a4228', hi='#8a6a42', deep='#1f150d'), shadow='#3a2818')
    # nose wedge
    bm = sbm()
    size = limb(bm, [fp(0, 2.56, -0.02), fp(0, 2.52, 0.10), fp(0, 2.50, 0.20)], [0.12, 0.09, 0.055], sides=9, sub=2, capn=2)
    b.part('Nose', bm, size, p_bark, bone='head', density=0.5,
           args=dict(seed=707, moss_amt=0.15, mid='#8a6a42', hi='#c7a06a', deep='#3a2918'), shadow='#4a2c1a')
    # protruding muzzle + open mouth disc + teeth + chin
    bm = sbm()
    size = ell(bm, (0.78, 0, 2.42), (0.22, 0.34, 0.16), nu=28, nv=18)
    displace(bm, bark_disp(0.015, 9.0, 13))
    b.part('Muzzle', bm, size, p_bark, bone='head', periodic=True, density=0.9,
           args=dict(seed=708, moss_amt=0.2, mid='#6a4c31', hi='#a8825a', deep='#2a1c14'), shadow='#4a2c1a')
    bm = sbm()
    size = ell(bm, (0.97, 0, 2.375), (0.035, 0.20, 0.075), nu=22, nv=12)
    b.part('Mouth', bm, size, p_mouth, bone='head', periodic=True, density=0.6, shadow='#2a0a12')
    for k, y in enumerate((-0.15, -0.05, 0.05, 0.15)):
        p0 = V((0.99, y, 2.42))
        bm = sbm()
        size = thorn(bm, p0, p0 + V((0.02, 0, -0.11)), 0.036, sides=5)
        b.part('ToothU%d' % k, bm, size, p_thorn, bone='head', density=0.3,
               args=dict(base='#c8a878', mid='#f0d9a8', tip='#fff3d2', rings=0.0, seed=800 + k), shadow='#6a5238')
    for k, y in enumerate((-0.10, 0.0, 0.10)):
        p0 = V((0.97, y, 2.31))
        bm = sbm()
        size = thorn(bm, p0, p0 + V((0.015, 0, 0.09)), 0.032, sides=5)
        b.part('ToothL%d' % k, bm, size, p_thorn, bone='head', density=0.3,
               args=dict(base='#c8a878', mid='#f0d9a8', tip='#fff3d2', rings=0.0, seed=810 + k), shadow='#6a5238')
    bm = sbm()
    size = ell(bm, (0.60, 0, 2.20), (0.28, 0.30, 0.18), nu=26, nv=16)
    displace(bm, bark_disp(0.020, 8.0, 15))
    b.part('Chin', bm, size, p_bark, bone='head', periodic=True, density=0.8,
           args=dict(seed=709, moss_amt=0.3, mid='#5a4228', hi='#9c7446', deep='#21150d'), shadow='#4a2c1a')
    for cc, rr in (((0.17, 0.2, 3.04), (0.34, 0.28, 0.07)), ((0.23, -0.34, 2.92), (0.22, 0.2, 0.06))):
        bm = sbm()
        size = ell(bm, cc, rr, nu=14, nv=9)
        b.part('HeadMoss%d' % (0 if cc[1] > 0 else 1), bm, size, p_moss, bone='head', periodic=True, density=0.4,
               args=dict(seed=752 + (0 if cc[1] > 0 else 1)), shadow='#2a4a22')
    # leaf crown (tips stay under the box top + 0.15)
    leaf_cols = dict(base=('#25702f', '#8cd05a'), edge='#d8eca0', veinc='#eaffc0')
    crown = ((0, 24, 0.62, 'crownF'), (50, 26, 0.58, 'crownF'), (-50, 26, 0.58, 'crownF'),
             (100, 24, 0.55, 'crownB'), (-100, 24, 0.55, 'crownB'), (155, 26, 0.58, 'crownB'), (-155, 26, 0.58, 'crownB'), (180, 24, 0.62, 'crownB'))
    for k, (yaw, pitch, ln, bone) in enumerate(crown):
        ya, pa = rad(yaw), rad(pitch)
        d = V((cos(ya) * cos(pa), sin(ya) * cos(pa), sin(pa)))
        base = V((0.2 + 0.14 * cos(ya), 0.17 * sin(ya), 2.9))
        bm = sbm()
        size = strip(bm, [base, base + d * ln * 0.55 + V((0, 0, 0.04)), base + d * ln], lambda t, ln=ln: 0.16 * sin(PI * min(1, t ** 0.75)) * (ln / 0.62),
                     0.014, thickdir=(0, 0, 1), sub=5, cup=0.12)
        b.part('Crown%d' % k, bm, size, p_leaf, mat='main', bone=bone, density=0.6,
               args=dict(seed=820 + k, **leaf_cols), shadow='#2a5a34')

    # ---------------- arms (chain skinned) + root-finger fists
    for s_, side in ((1, 'L'), (-1, 'R')):
        S, E, W = SH[side], EL[side], WR[side]
        mid1 = tuple((S[i] + E[i]) / 2 + (0.0, s_ * 0.06, 0.0)[i] for i in range(3))
        mid2 = tuple((E[i] + W[i]) / 2 for i in range(3))
        J = [V(S), V(E), V(W)]
        bm = sbm()
        size = limb(bm, [S, mid1, E, mid2, W], [0.34, 0.33, 0.31, 0.30, 0.27], sides=16, sub=3, capn=3)
        displace(bm, bark_disp(0.030, 8.0, 30 + s_))
        b.part('Arm' + side, bm, size, p_bark,
               wfn=lambda p, J=J, side=side: chain(p, J, ['armU' + side, 'armF' + side], 0.2),
               periodic=True, density=1.0, args=dict(**ARM), shadow='#4a2c1a')
        bm = sbm()
        size = thorn(bm, V((E[0] - 0.05, E[1] + s_ * 0.2, E[2] + 0.1)), V((E[0] - 0.22, E[1] + s_ * 0.42, E[2] + 0.28)), 0.13, sides=7)
        b.part('Elbow' + side, bm, size, p_thorn, bone='armF' + side, density=0.4,
               args=dict(base='#8a6a42', mid='#d9b073', tip='#f0dcae', rings=2.0, seed=830 + int(s_)), shadow='#5a4028')
        fc = (0.66, s_ * 1.12, 0.62)
        bm = sbm()
        size = ell(bm, fc, (0.4, 0.38, 0.36), nu=28, nv=18)
        displace(bm, bark_disp(0.025, 7.0, 40 + s_))
        b.part('Fist' + side, bm, size, p_bark, bone='fist' + side, periodic=True, density=0.9,
               args=dict(seed=710 + int(s_), moss_amt=0.2, mid='#573e25', hi='#9c7446', deep='#21150d'), shadow='#4a2c1a')
        for k, dy in enumerate((-0.24, -0.08, 0.08, 0.24)):
            fy = fc[1] + dy
            pts = [(fc[0] + 0.28, fy, fc[2] + 0.12), (fc[0] + 0.5, fy + dy * 0.15, fc[2] + 0.0), (fc[0] + 0.52, fy + dy * 0.25, fc[2] - 0.2)]
            bm = sbm()
            size = limb(bm, pts, [0.095, 0.08, 0.055], sides=8, sub=2, capn=2)
            b.part('Finger%s%d' % (side, k), bm, size, p_bark, bone='fist' + side, density=0.4,
                   args=dict(seed=840 + k * 2 + (1 if s_ > 0 else 0), moss_amt=0.1, mid='#8a6a42', hi='#d9b073', deep='#3a2918'), shadow='#4a2c1a')
        for cc, rr, tag in (((0.18, s_ * 1.2, 2.45), (0.3, 0.26, 0.08), 'U'), ((0.4, s_ * 1.32, 1.25), (0.2, 0.18, 0.07), 'F')):
            bm = sbm()
            size = ell(bm, cc, rr, nu=12, nv=8)
            b.part('ArmMoss%s%s' % (side, tag), bm, size, p_moss, bone='armU' + side if tag == 'U' else 'armF' + side,
                   periodic=True, density=0.35, args=dict(seed=754 + k + (10 if s_ > 0 else 0)), shadow='#2a4a22')

    # ---------------- legs (chain skinned) + feet
    for s_, side in ((1, 'L'), (-1, 'R')):
        H, K, A = (0.0, s_ * 0.55, 1.26), (0.12, s_ * 0.6, 0.7), (0.05, s_ * 0.62, 0.24)
        J = [V(H), V(K), V(A)]
        bm = sbm()
        size = limb(bm, [H, ((H[0] + K[0]) / 2, (H[1] + K[1]) / 2, (H[2] + K[2]) / 2), K,
                          ((K[0] + A[0]) / 2, (K[1] + A[1]) / 2, (K[2] + A[2]) / 2), A],
                    [0.4, 0.36, 0.33, 0.30, 0.27], sides=16, sub=3, capn=3)
        displace(bm, bark_disp(0.030, 8.0, 50 + s_))
        b.part('Leg' + side, bm, size, p_bark,
               wfn=lambda p, J=J, side=side: chain(p, J, ['thigh' + side, 'shin' + side], 0.22),
               periodic=True, density=1.0,
               args=dict(seed=712 + int(s_), moss_amt=0.4, mid='#6a4b2f', hi='#a98250', deep='#26190f'), shadow='#4a2c1a')
        bm = sbm()
        size = ell(bm, (0.24, s_ * 0.62, 0.15), (0.42, 0.3, 0.13), nu=22, nv=12)
        b.part('Foot' + side, bm, size, p_bark, bone='foot' + side, periodic=True, density=0.6,
               args=dict(seed=713 + int(s_), moss_amt=0.2, mid='#573e25', hi='#9c7446', deep='#21150d'), shadow='#4a2c1a')
        for k, dy in enumerate((-0.16, 0.0, 0.16)):
            ty = s_ * 0.62 + dy
            bm = sbm()
            size = limb(bm, [(0.52, ty, 0.12), (0.72, ty + dy * 0.4, 0.09), (0.90, ty + dy * 0.5, 0.05)], [0.10, 0.07, 0.02], sides=8, sub=2, capn=2)
            b.part('Toe%s%d' % (side, k), bm, size, p_thorn, bone='foot' + side, density=0.35,
                   args=dict(base='#8a6a42', mid='#d9b073', tip='#f0dcae', rings=0.0, seed=850 + k * 2 + (1 if s_ > 0 else 0)), shadow='#5a4028')
        bm = sbm()
        size = limb(bm, [(-0.12, s_ * 0.62, 0.16), (-0.26, s_ * 0.62, 0.10), (-0.38, s_ * 0.62, 0.05)], [0.10, 0.07, 0.02], sides=8, sub=2, capn=2)
        b.part('Heel' + side, bm, size, p_thorn, bone='foot' + side, density=0.35,
               args=dict(base='#8a6a42', mid='#d9b073', tip='#f0dcae', rings=0.0, seed=860 + (1 if s_ > 0 else 0)), shadow='#5a4028')
        bm = sbm()
        size = ell(bm, (0.1, s_ * 0.86, 0.9), (0.18, 0.14, 0.2), nu=12, nv=8)
        b.part('LegMoss' + side, bm, size, p_moss, bone='thigh' + side, periodic=True, density=0.35,
               args=dict(seed=756 + (1 if s_ > 0 else 0)), shadow='#2a4a22')

    # ---------------- toadstools on shoulder + head (new dressing, rigid)
    for k, (cc, bone, seed_) in enumerate((((0.05, 1.05, 2.68), 'torso', 900), ((-0.15, -1.0, 2.6), 'torso', 901),
                                           ((0.05, 0.25, 3.02), 'head', 902), ((0.45, 1.25, 1.7), 'armUR', 903))):
        bm = sbm()
        size = limb(bm, [cc, (cc[0], cc[1], cc[2] + 0.05), (cc[0], cc[1], cc[2] + 0.09)], [0.05, 0.042, 0.035], sides=10, sub=1, capn=2)
        b.part('MushStalk%d' % k, bm, size, p_flat, bone=bone, density=0.3,
               args=dict(color='#e8d8b8', amount=0.04, scale=0.02, rough=0.7), shadow='#7a6a50')
        bm = sbm()
        size = ell(bm, (cc[0], cc[1], cc[2] + 0.10), (0.085, 0.085, 0.055), nu=16, nv=10)
        b.part('MushCap%d' % k, bm, size, p_mushcap, bone=bone, periodic=True, density=0.4, args=dict(seed=seed_), shadow='#7a2a20')

    # ---------------- popper: dizzy sparkles above the head (Stun clip)
    for k in range(3):
        a = tau * k / 3
        scn = V((0.2 + 0.75 * cos(a), 0.75 * sin(a), 3.3 + 0.1 * (k % 2)))
        for j, (uu, vv) in enumerate((((1, 0, 0), (0, 0, 1)), ((0, 1, 0), (0, 0, 1)))):
            bm = sbm()
            size = star_mesh(bm, scn, uu, vv, 0.3, 0.09, points=4, thick=0.03)
            b.part('Spark%d_%d' % (k, j), bm, size, p_spark, mat='glow', bone='stars', pop=(0.2, 0.0, 3.3), density=0.25, shadow='#ffb02a')
    b.build()
    return b


def gardien_clips(b):
    HIDE = {'stars': dict(sc=1.0)}

    def pose(**kw):
        d = dict(HIDE)
        d.update(kw)
        return d

    def arms(sp, uL, fL, uR=None, fR=None, roll=0.0, fist=(1.0, 1.0, 1.0)):
        uR = uL if uR is None else uR
        fR = fL if fR is None else fR
        sp['armUL'] = dict(rot=(roll, uL, 0))
        sp['armUR'] = dict(rot=(-roll, uR, 0))
        sp['armFL'] = dict(rot=(0, fL, 0))
        sp['armFR'] = dict(rot=(0, fR, 0))
        sp['fistL'] = dict(sc=fist)
        sp['fistR'] = dict(sc=fist)

    def idle(f, p):
        a = tau * p
        blink = 1.0 - 0.9 * (ss(0.80, 0.83, p) - ss(0.85, 0.89, p))
        glow_s = 1.0 + 0.05 * sin(2 * a)
        sp = pose(
            torso=dict(sc=(1 - 0.012 * sin(a), 1 - 0.012 * sin(a), 1 + 0.028 * sin(a)), rot=(1.2 * sin(a + 1), 2.0 + 1.0 * sin(a), 1.5 * sin(a)), loc=(0, 0, 0.012 * sin(a))),
            head=dict(rot=(1.5 * sin(a - 1), 2.5 * sin(a - 1.2) - 2, 3.0 * sin(a - 0.6))),
            crownF=dict(rot=(4 * sin(a - 1.4), 6 * sin(a - 1.6), 3 * sin(a - 1))), crownB=dict(rot=(-4 * sin(a - 2), 6 * sin(a - 2.1), 3 * sin(a - 1.4))),
            eyeL=dict(sc=(glow_s, glow_s, glow_s * blink)), eyeR=dict(sc=(glow_s, glow_s, glow_s * blink)),
            thighL=dict(rot=(0, -2, 0)), thighR=dict(rot=(0, -2, 0)), shinL=dict(rot=(0, 3, 0)), shinR=dict(rot=(0, 3, 0)),
            footL=dict(rot=(0, -1, 0)), footR=dict(rot=(0, -1, 0)))
        arms(sp, 4 + 3 * sin(a - 0.5), -14 + 3 * sin(a - 1.0), 4 + 3 * sin(a - 0.5 + 0.3), -14 + 3 * sin(a - 1.0 + 0.3), roll=3 + 1.5 * sin(a))
        return sp

    def walk(f, p):
        a = tau * p
        bendL = 34 * max(0.0, cos(a)) ** 1.1
        bendR = 34 * max(0.0, -cos(a)) ** 1.1
        tl, tr = -27 * sin(a), 27 * sin(a)
        sl, sr = 4 + bendL, 4 + bendR
        sp = pose(
            torso=dict(loc=(0.03 * sin(2 * a - 1), 0, -0.07 * sin(a) ** 2 - 0.02), rot=(6 * sin(a), 7 + 2 * cos(2 * a), 6 * cos(a)), sc=(1 + 0.012 * cos(2 * a), 1 + 0.012 * cos(2 * a), 1 - 0.02 * cos(2 * a))),
            head=dict(rot=(-3 * sin(a), -5 + 3 * sin(2 * a - 1), -4 * cos(a))),
            crownF=dict(rot=(5 * sin(2 * a - 1), 8 * sin(2 * a - 1.4), 3 * sin(a))), crownB=dict(rot=(-5 * sin(2 * a - 2), 8 * sin(2 * a - 2.2), 3 * sin(a))),
            eyeL=dict(sc=1.0), eyeR=dict(sc=1.0),
            thighL=dict(rot=(0, tl, 0)), thighR=dict(rot=(0, tr, 0)), shinL=dict(rot=(0, sl, 0)), shinR=dict(rot=(0, sr, 0)),
            footL=dict(rot=(0, -(tl + sl) * 0.85, 0), loc=(0, 0, 0)), footR=dict(rot=(0, -(tr + sr) * 0.85, 0)))
        arms(sp, 16 * sin(a), -22 + 6 * sin(a + 1.0) - 6 * cos(2 * a), -16 * sin(a), -22 - 6 * sin(a - 1.0) - 6 * cos(2 * a), roll=6 + 3 * cos(2 * a))
        sp['armUR']['rot'] = (-(6 + 3 * cos(2 * a)), -16 * sin(a), 0)
        return sp

    def raise_pose(f, p):
        a = tau * p
        jit = 1.0 if f % 2 else -1.0
        throb = 0.5 + 0.5 * sin(tau * 2 * p)
        e = 1.35 + 0.2 * throb
        sp = pose(
            torso=dict(rot=(1.2 * jit, -14 + 2 * sin(tau * 2 * p), 1.5 * jit), loc=(0.02 * jit, 0.014 * jit, -0.22 + 0.02 * throb), sc=(1.04 + 0.02 * throb, 1.04 + 0.02 * throb, 1.0 + 0.025 * throb)),
            head=dict(rot=(0, -12 + 3 * sin(tau * 2 * p), 0)),
            crownF=dict(rot=(8 * sin(tau * 3 * p), 10 * sin(tau * 3 * p - 0.7), 5 * sin(tau * 3 * p))), crownB=dict(rot=(-8 * sin(tau * 3 * p - 1), 10 * sin(tau * 3 * p - 1.7), 5 * sin(tau * 3 * p - 0.4))),
            eyeL=dict(sc=(e, e, e)), eyeR=dict(sc=(e, e, e)),
            thighL=dict(rot=(1.5 * jit, -22, 0)), thighR=dict(rot=(-1.5 * jit, -22, 0)), shinL=dict(rot=(0, 38 + 2 * jit, 0)), shinR=dict(rot=(0, 38 - 2 * jit, 0)),
            footL=dict(rot=(0, -8, 0)), footR=dict(rot=(0, -8, 0)))
        up = -132 - 6 * throb
        arms(sp, up, -30 - 6 * throb, up, -30 - 6 * throb, roll=20 + 3 * throb, fist=(1.12 + 0.06 * throb,) * 3)
        return sp

    b.loop('Idle', 48, idle)
    b.loop('Walk', 36, walk)
    b.loop('Raise', 24, raise_pose)

    def slam(torso, head, thigh, shin, uA, fA, eye, torso_sc=(1, 1, 1), roll=18, foot=0, fist=(1, 1, 1), crown=0.0):
        sp = pose(torso=torso, head=head, eyeL=dict(sc=eye), eyeR=dict(sc=eye),
                  thighL=dict(rot=(0, thigh, 0)), thighR=dict(rot=(0, thigh, 0)), shinL=dict(rot=(0, shin, 0)), shinR=dict(rot=(0, shin, 0)),
                  footL=dict(rot=(0, foot, 0)), footR=dict(rot=(0, foot, 0)),
                  crownF=dict(rot=(0, crown, 0)), crownB=dict(rot=(0, crown * 0.6, 0)))
        arms(sp, uA, fA, roll=roll, fist=fist)
        return sp

    b.once('Slam', {
        1: slam(dict(rot=(0, -14, 0), loc=(0, 0, -0.22), sc=(1.04, 1.04, 1.02)), dict(rot=(0, -12, 0)), -22, 38, -132, -30, 1.45, roll=22, foot=-8, fist=(1.14,) * 3),
        2: slam(dict(rot=(0, -20, 0), loc=(-0.06, 0, -0.1), sc=(1.0, 1.0, 1.04)), dict(rot=(0, -16, 0)), -12, 22, -150, -24, 1.6, roll=26, foot=-6, fist=(1.16,) * 3, crown=-14),
        4: slam(dict(rot=(0, 26, 0), loc=(0.2, 0, -0.5), sc=(1.0, 1.0, 1.0)), dict(rot=(0, -8, 0)), -38, 58, -66, -14, 1.5, roll=6, foot=-20, crown=20),
        5: slam(dict(rot=(0, 30, 0), loc=(0.24, 0, -0.62), sc=(1.14, 1.12, 0.84)), dict(rot=(0, -6, 0)), -42, 66, -62, -12, 1.2, roll=4, foot=-24, fist=(1.12, 1.1, 0.88), crown=34),
        7: slam(dict(rot=(0, 24, 0), loc=(0.18, 0, -0.52), sc=(0.97, 0.98, 1.05)), dict(rot=(0, -8, 0)), -36, 58, -64, -12, 1.0, roll=6, foot=-20, crown=10),
        9: slam(dict(rot=(0, 27, 0), loc=(0.2, 0, -0.55), sc=(1.03, 1.03, 0.97)), dict(rot=(0, -7, 0)), -39, 61, -64, -12, 1.0, roll=6, foot=-21, crown=22),
        13: slam(dict(rot=(0, 26, 0), loc=(0.2, 0, -0.54), sc=(1.0, 1.0, 1.0)), dict(rot=(0, -7, 0)), -38, 60, -64, -12, 1.0, roll=6, foot=-21, crown=16),
    })

    def stun(f, p):
        a = tau * p
        br = sin(a)
        sp = pose(
            torso=dict(rot=(5 * sin(a - 0.3), 22 + 2 * br, 3 * sin(a)), loc=(0.13, 0, -0.34 + 0.015 * br), sc=(1 - 0.015 * br, 1 - 0.015 * br, 1 + 0.035 * br)),
            head=dict(rot=(-24 + 3 * sin(a - 0.5), 2 + 2 * sin(a - 0.8), 0)),
            crownF=dict(rot=(5 * sin(a - 1), 26 + 4 * sin(a - 1.2), 0)), crownB=dict(rot=(-5 * sin(a - 1.6), 20 + 4 * sin(a - 1.5), 0)),
            eyeL=dict(sc=(1.0, 1.0, 0.07)), eyeR=dict(sc=(1.0, 1.0, 0.07)),
            thighL=dict(rot=(0, -24, 0)), thighR=dict(rot=(0, -24, 0)), shinL=dict(rot=(0, 38, 0)), shinR=dict(rot=(0, 38, 0)),
            footL=dict(rot=(0, -12, 0)), footR=dict(rot=(0, -12, 0)))
        arms(sp, -4 + 4 * sin(a - 0.8), -20 + 5 * sin(a - 1.2), -2 + 4 * sin(a - 1.1), -18 + 5 * sin(a - 1.5), roll=14 + 3 * sin(a))
        sp['stars'] = dict(sc=60.0, rot=(0, 0, -360 * p), loc=(0.2, 0, -0.65 + 0.04 * sin(2 * a)))
        return sp

    b.loop('Stun', 30, stun)


def make_gardien():
    b = build_gardien()
    gardien_clips(b)
    b.export('gardien.glb', 45000)


def make_shots():
    b = build_shots()
    shots_clips(b)
    b.export_static('shots.glb', 6000)


def make_luciole():
    b = build_luciole()
    luciole_clips(b)
    b.export('luciole.glb', 18000)


def make_tireur():
    b = build_tireur()
    tireur_clips(b)
    b.export('tireur.glb', 18000)


def make_ronceur():
    b = build_ronceur(False)
    ronceur_clips(b, False)
    b.export('ronceur.glb', 18000)


def make_carapace():
    b = build_ronceur(True)
    ronceur_clips(b, True)
    b.export('carapace.glb', 18000)


BUILDERS = {'ronceur': make_ronceur, 'carapace': make_carapace, 'tireur': make_tireur, 'luciole': make_luciole, 'shots': make_shots, 'gardien': make_gardien}


def main():
    want = only_args()
    for key, fn in BUILDERS.items():
        if not want or key in want:
            fn()


if __name__ == '__main__':
    main()
