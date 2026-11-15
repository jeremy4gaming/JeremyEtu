"""tr_marees.py - TERRAIN PICTURES of the theme `marees` (copper, terracotta and turquoise harbour).

Ground  : sun-baked sandstone / terracotta ashlar courses with a riveted copper strap (green patina streaks), a fat turquoise
          moss lip that drips over the stonework, the stone sinking into a wet dark teal reef base with barnacles, coral, shells
          and kelp.  Variant A: wooden pier shoring + mooring post with rope.  B: copper down-pipe + timber beam ends.
          C: arched sluice niche with coral + glowing algae.
Ledge   : copper-and-wood pier: planked deck with a copper strap, rivets, timber keel with barnacles.
Plank   : weathered wood planks with rope ties (crumbling bridge segments).
Run:  tools/blender/run.sh tools/blender/tr_marees.py -- [piece ...] [--quick]      piece = ground_mid_A ... plank_capR | all
"""
import sys
import os
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tr_common2 import *   # noqa: E402,F401

THEME = 'marees'
PER = 8.0

# ----------------------------------------------------------------------------------------------------------------------
# palette (sRGB)
# ----------------------------------------------------------------------------------------------------------------------
H = hx
PAL = {
    # Guide de style : pierre de quai froide (gris-vert pâle → vert d'eau → bleu nuit), le cuivre reste l'accent.
    'sand': [H('#c9d3c2'), H('#bcc8b8'), H('#c4cfbf'), H('#b2bfb0')],
    'terra': [H('#8fa79a'), H('#839c90'), H('#7a9389'), H('#94aa9c'), H('#86a093')],
    'rose': [H('#5f8584'), H('#567c7d'), H('#4f7476'), H('#628a88')],
    'teal': [H('#587a84'), H('#4a6c76'), H('#628388'), H('#6a7c82')],
    'mortar': H('#3b2b35'),
    'moss_hi': H('#b8f7cc'), 'moss': H('#46d2ab'), 'moss_lo': H('#1b8c8a'), 'moss_dk': H('#0f5f66'), 'moss_lime': H('#c6e68c'),
    'patina': H('#45b59a'), 'patina_hi': H('#9af0cf'), 'patina_lo': H('#1f6b6a'),
    'copper': H('#e58b4a'), 'copper_hi': H('#ffd2a0'), 'copper_lo': H('#8e4a2c'),
    'wet': H('#12303a'), 'abyss': H('#0a1c24'),
    'coral': H('#ff8a7a'), 'coral2': H('#ffbf8a'), 'cream': H('#f8e6c4'), 'teal_c': H('#2fa7a6'),
    'wood_hi': H('#e8b27a'), 'wood': H('#b57844'), 'wood_lo': H('#5c3a30'), 'wood_gray': H('#a69584'),
    'kelp': H('#8d9c3c'), 'kelp_dk': H('#3f6b3a'),
    'rope': H('#d9b98a'), 'rope_lo': H('#8a6a46'),
    'shadow': H('#2e2c4a'),
}
STONE_RAMP = [(0.0, H('#d2dccb')), (0.12, H('#b6c6b6')), (0.3, H('#93ab9f')), (0.46, H('#76938c')), (0.62, H('#5a7c7c')),
              (0.78, H('#3f6470')), (1.0, H('#24485a'))]

SS = 2
QUICK = False
TAG = ''

# ----------------------------------------------------------------------------------------------------------------------
# ground
# ----------------------------------------------------------------------------------------------------------------------
G_TOP, G_H = 0.55, 9.5
GROWS = [(0.0, -0.46), (-0.46, -0.98), (-0.98, -1.45), (-1.45, -1.78), (-1.78, -2.36), (-2.36, -3.0), (-3.0, -3.72),
         (-3.72, -4.55), (-4.55, -5.5)]
G_BAND = 3
G_PAL = ['sand', 'sand', 'sand', None, 'terra', 'terra', 'terra', 'rose', 'teal']
G_CORNER = [(0.05, 0.13)] * 9
G_CORNER[G_BAND] = (0.012, 0.02)
G_IND = [0.0, 0.03, 0.0, 0.06, 0.05, 0.1, 0.14, 0.19, 0.24]      # end indent per row (cliff end rounds off)
PE = 0.35                                                        # platform end anchor (m from the picture edge)


def lin3(c):
    return to_lin(c)


def pick_pal(pal, rnd):
    """pick a colour from list `pal` by per-pixel random in 0..1 with a soft blend."""
    n = len(pal)
    x = rnd * n
    i = np.clip(np.floor(x).astype(np.int32), 0, n - 1)
    out = np.zeros(rnd.shape + (3,), np.float32)
    arr = np.stack(pal)
    return arr[i]


def ground_canvas(kind, vi):
    if kind == 'mid':
        return Canvas('ground_mid_' + 'ABC'[vi], 8.0, G_H, G_TOP, margin=0.5, per=PER, ss=SS, xoff=0.0)
    if kind == 'capL':
        return Canvas('ground_capL', 1.6, G_H, G_TOP, margin=0.5, per=PER, ss=SS, xoff=-1.6)
    return Canvas('ground_capR', 1.6, G_H, G_TOP, margin=0.5, per=PER, ss=SS, xoff=0.0)



# ----------------------------------------------------------------------------------------------------------------------
# ground variant features
# ----------------------------------------------------------------------------------------------------------------------
def crop(cv, x0, x1, z0, z1):
    """slices covering mid-frame x in [x0,x1] and z in [z1,z0] (z0 > z1)."""
    ix0 = int(np.clip((x0 - cv.xoff - cv.xs[0]) / cv.dx, 0, cv.nx - 1))
    ix1 = int(np.clip((x1 - cv.xoff - cv.xs[0]) / cv.dx + 1, 1, cv.nx))
    iz0 = int(np.clip((cv.zs[0] - z0) / cv.dx, 0, cv.nz - 1))
    iz1 = int(np.clip((cv.zs[0] - z1) / cv.dx + 1, 1, cv.nz))
    return slice(iz0, iz1), slice(ix0, ix1)


def put(A, sl, m, h=None, col=None, rgh=None, mtl=None, emi=None):
    """composite a feature (arrays on slice sl) into A with mask m (0..1)."""
    if h is not None:
        A['H'][sl] += (h - A['H'][sl]) * m
    if col is not None:
        A['col'][sl] += (col - A['col'][sl]) * m[..., None]
    if rgh is not None:
        A['rgh'][sl] += (rgh - A['rgh'][sl]) * m
    if mtl is not None:
        A['mtl'][sl] += (mtl - A['mtl'][sl]) * m
    if emi is not None:
        A['emi'][sl] += (emi - A['emi'][sl]) * m


def wood_color(u, z, fl_n, wet, tint=0.5, gray=0.0):
    """weathered wood albedo from a grain noise field (0..1)."""
    base = rgb_lerp(PAL['wood_hi'], PAL['wood'], np.clip(tint, 0, 1))
    base = rgb_lerp(base, PAL['wood_gray'], gray)
    base = base * (0.62 + 0.72 * fl_n)[..., None]
    base = rgb_lerp(base, PAL['wood_lo'], wet * 0.7)
    return base


def feat_A(A):
    cv = A['cv']
    # shoring panel of vertical planks ----------------------------------------------------------------------------------
    x0, x1, n = 2.9, 4.54, 8
    zt0 = -1.84
    sl = crop(cv, x0 - 0.1, x1 + 0.1, zt0 + 0.1, -6.0)
    u, z = cv.U[sl], cv.Z[sl]
    pw = (x1 - x0) / n
    pid = np.floor((u - x0) / pw)
    pidc = np.clip(pid, 0, n - 1).astype(int)
    rs = np.random.default_rng(321)
    ztop = zt0 - rs.uniform(0.0, 0.16, n)
    zbot = -5.35 - rs.uniform(0.0, 0.9, n)
    tint = rs.uniform(0.0, 1.0, n)
    tilt = rs.uniform(-0.03, 0.03, n)
    lu = (u - x0) / pw - pid
    dxe = np.minimum(lu, 1 - lu) * pw - 0.007
    dze = np.minimum(ztop[pidc] - z, z - zbot[pidc])
    inpan = (pid >= 0) & (pid < n)
    msk = ss(0.0, 0.005, np.minimum(dxe, dze)) * inpan
    hp = 0.075 * (1 - (1 - np.clip(dxe / 0.03, 0, 1)) ** 2) + tilt[pidc] * (lu - 0.5) * 0.5
    gr = fbm(u * 8.0, z * 0.35, 1, 1, 361, 3)                    # vertical grain
    gr2 = fbm(u, z, 0.02, 0.5, 365, 2)
    wet = ss(-2.6, -5.2, z)
    wc = wood_color(u, z, 0.5 * gr + 0.5 * gr2, wet, tint[pidc], gray=ss(-1.9, -2.6, z) * 0.45)
    wc = wc * (1 - 0.35 * ss(0.012, 0.0, dxe))[..., None]
    wc = rgb_lerp(wc, H('#2a8f8b'), ss(0.6, 0.85, fbm(u, z, 0.3, 0.25, 371, 3)) * ss(-3.0, -5.0, z) * 0.55)
    h = hp + 0.012 * (gr - 0.5) + 0.004 * (gr2 - 0.5)
    put(A, sl, msk, h=h, col=wc, rgh=np.full_like(h, 0.7), mtl=np.zeros_like(h), emi=np.zeros_like(h))
    # copper straps across the planks
    for zc in (-2.55, -4.3):
        sl2 = crop(cv, x0 - 0.15, x1 + 0.15, zc + 0.2, zc - 0.2)
        u2, z2 = cv.U[sl2], cv.Z[sl2]
        d = np.minimum(z2 - (zc - 0.085), (zc + 0.085) - z2)
        mk = ss(0.0, 0.004, d) * ss(0.0, 0.004, np.minimum(u2 - (x0 - 0.06), (x1 + 0.06) - u2))
        eb = 1 - (1 - np.clip(d / 0.03, 0, 1)) ** 2
        pat = ss(0.52, 0.72, fbm(u2, z2, 0.2, 0.15, 391, 3) + 0.25 * (1 - eb))
        cc = rgb_lerp(rgb_lerp(PAL['copper_lo'], PAL['copper'], 0.4 + 0.6 * eb), rgb_lerp(PAL['patina_lo'], PAL['patina'], 0.5), pat)
        put(A, sl2, mk, h=0.145 * eb + 0.02, col=cc, rgh=0.35 + 0.35 * pat, mtl=0.95 * (1 - 0.8 * pat), emi=np.zeros_like(d))
    # fender pile (round log) ------------------------------------------------------------------------------------------
    xc, r = 5.2, 0.2
    sl = crop(cv, xc - r - 0.2, xc + r + 0.2, 0.0, -6.4)
    u, z = cv.U[sl], cv.Z[sl]
    s_ = (u - xc) / r
    inside = np.abs(s_) < 1
    zend = -6.15 + 0.12 * np.sin(u * 40)
    msk = ss(0.0, 0.006, (1 - np.abs(s_)) * r) * ss(0.0, 0.01, z - zend)
    cyl = np.sqrt(np.clip(1 - np.clip(s_, -1, 1) ** 2, 0, 1))
    gr = fbm(u * 9, z * 0.3, 1, 1, 401, 3)
    h = 0.06 + 0.17 * cyl + 0.01 * (gr - 0.5)
    wet = ss(-1.2, -4.6, z)
    wc = wood_color(u, z, gr, wet, 0.4 + 0.2 * gr, gray=ss(0.0, -1.0, z) * 0.3)
    wc = wc * (0.55 + 0.45 * cyl)[..., None]                        # cylinder darkening toward the sides (AO-ish)
    wc = rgb_lerp(wc, H('#2a8f8b'), ss(0.58, 0.82, fbm(u, z, 0.3, 0.2, 405, 3)) * ss(-2.5, -4.5, z) * 0.6)
    put(A, sl, msk, h=h, col=wc, rgh=np.full_like(h, 0.7), mtl=np.zeros_like(h), emi=np.zeros_like(h))
    # copper rings on the pile + rope wrap
    for zc, hh in ((-0.95, 0.10), (-3.4, 0.10), (-4.9, 0.10)):
        d = np.minimum(z - (zc - hh), (zc + hh) - z)
        mk = ss(0.0, 0.004, d) * msk
        eb = 1 - (1 - np.clip(d / 0.028, 0, 1)) ** 2
        pat = ss(0.5, 0.7, fbm(u, z, 0.18, 0.12, 411 + int(zc * 7), 3) + 0.2 * (1 - eb))
        cc = rgb_lerp(rgb_lerp(PAL['copper_lo'], PAL['copper'], 0.45 + 0.55 * eb), rgb_lerp(PAL['patina_lo'], PAL['patina'], 0.6), pat) * (0.5 + 0.5 * cyl)[..., None]
        put(A, sl, mk, h=0.065 + 0.185 * cyl + 0.01 * eb, col=cc, rgh=0.35 + 0.35 * pat, mtl=0.95 * (1 - 0.8 * pat), emi=np.zeros_like(h))
    z0, z1 = -1.75, -2.55
    d = np.minimum(z - z1, z0 - z)
    mk = ss(0.0, 0.005, d) * msk
    ph = (z * 22.0 + s_ * 2.2) % 1.0
    strand = np.sin(ph * np.pi) ** 0.6
    hr = 0.065 + 0.20 * np.sqrt(np.clip(1 - np.clip(s_, -1, 1) ** 2, 0, 1)) + 0.03 * strand * cyl
    rc = rgb_lerp(PAL['rope_lo'], PAL['rope'], strand * 0.8 + 0.15) * (0.55 + 0.45 * cyl)[..., None]
    put(A, sl, mk, h=hr, col=rc, rgh=np.full_like(h, 0.85), mtl=np.zeros_like(h), emi=np.zeros_like(h))
    A['A_info'] = dict(pile=(xc, r), panel=(x0, x1), rope=(z0, z1), straps=(-2.55, -4.3))


def feat_B(A):
    cv = A['cv']
    # copper down-pipe with brackets, elbow and spout --------------------------------------------------------------------
    xc, r = 3.25, 0.105
    zpipe0, zpipe1, zs = -0.3, -3.5, -3.45
    sl = crop(cv, xc - 0.3, xc + 0.7, zpipe0, zs - 0.3)
    u, z = cv.U[sl], cv.Z[sl]
    s_ = (u - xc) / r
    mv = ss(0.0, 0.005, (1 - np.abs(s_)) * r) * ss(0.0, 0.006, z - (zs - r)) * ss(0.0, 0.006, zpipe0 - z)
    cylv = np.sqrt(np.clip(1 - np.clip(s_, -1, 1) ** 2, 0, 1))
    zc2 = zs
    t_ = (z - zc2) / r
    mh = ss(0.0, 0.005, (1 - np.abs(t_)) * r) * ss(0.0, 0.006, u - xc) * ss(0.0, 0.006, (xc + 0.46) - u)
    cylh = np.sqrt(np.clip(1 - np.clip(t_, -1, 1) ** 2, 0, 1))
    mp = np.maximum(mv, mh)
    h = np.maximum(0.06 + 0.11 * cylv * mv, 0.06 + 0.11 * cylh * mh)
    pat_n = fbm(u, z, 0.22, 0.4, 421, 3)
    pat = ss(0.46, 0.68, pat_n + 0.35 * ss(-2.0, -3.4, z))
    shade_ = np.maximum(cylv * mv, cylh * mh)
    cc = rgb_lerp(rgb_lerp(PAL['copper_lo'], PAL['copper'], 0.2 + 0.8 * shade_), rgb_lerp(PAL['patina_lo'], PAL['patina'], 0.5 + 0.5 * shade_), pat)
    cc = rgb_lerp(cc, PAL['copper_hi'], ss(0.85, 1.0, shade_) * 0.4 * (1 - pat))
    put(A, sl, mp, h=h, col=cc, rgh=0.3 + 0.35 * pat, mtl=0.95 * (1 - 0.75 * pat), emi=np.zeros_like(h))
    # brackets
    for zc in (-0.85, -1.75, -2.65):
        sl2 = crop(cv, xc - 0.3, xc + 0.3, zc + 0.15, zc - 0.15)
        u2, z2 = cv.U[sl2], cv.Z[sl2]
        d = np.minimum(z2 - (zc - 0.045), (zc + 0.045) - z2)
        mk = ss(0.0, 0.004, d) * ss(0.0, 0.004, np.abs(u2 - xc) * -1 + 0.145)
        eb = 1 - (1 - np.clip(d / 0.02, 0, 1)) ** 2
        cc = rgb_lerp(PAL['copper_lo'], PAL['copper_hi'], 0.2 + 0.6 * eb)
        s2 = (u2 - xc) / 0.145
        put(A, sl2, mk, h=0.09 + 0.11 * np.sqrt(np.clip(1 - np.clip(s2, -1, 1) ** 2, 0, 1)), col=cc, rgh=np.full_like(d, 0.3), mtl=np.full_like(d, 1.0),
            emi=np.zeros_like(d))
    # wet / patina stain under the spout
    sl3 = crop(cv, xc + 0.2, xc + 0.7, zs - 0.1, -6.0)
    u3, z3 = cv.U[sl3], cv.Z[sl3]
    xs_ = xc + 0.46
    stream = ss(0.15, 0.0, np.abs(u3 - xs_ - 0.03 * np.sin(z3 * 5.0))) * ss(zs + 0.0, zs - 0.4, z3) * ss(-6.0, -5.0, z3)
    A['col'][sl3] = rgb_lerp(A['col'][sl3], A['col'][sl3] * 0.45 * np.array([0.9, 1.05, 1.15], np.float32), stream * 0.9)
    A['col'][sl3] = rgb_lerp(A['col'][sl3], PAL['patina'], ss(0.07, 0.02, np.abs(u3 - xs_ - 0.03 * np.sin(z3 * 5.0))) * ss(zs - 0.2, zs - 1.2, z3) * 0.5)
    A['rgh'][sl3] = np.where(stream > 0.3, 0.15, A['rgh'][sl3])
    # timber beam ends ------------------------------------------------------------------------------------------------------
    for (bx, bz, bw, bh) in ((5.55, -2.05, 0.40, 0.30), (6.12, -3.55, 0.32, 0.32)):
        sl = crop(cv, bx - bw, bx + bw, bz + bh, bz - bh)
        u, z = cv.U[sl], cv.Z[sl]
        dx_ = bw / 2 - np.abs(u - bx)
        dz_ = bh / 2 - np.abs(z - bz)
        d = np.minimum(dx_, dz_)
        mk = ss(0.0, 0.005, d)
        e = 1 - (1 - np.clip(d / 0.03, 0, 1)) ** 2
        rr = np.sqrt(((u - bx) / 1.0) ** 2 + ((z - bz) / 1.15) ** 2)
        ringn = fbm(u, z, 0.05, 0.05, 441, 2)
        rings = np.sin(rr * 2 * np.pi / 0.032 + ringn * 4.0) * 0.5 + 0.5
        crack = ss(0.012, 0.0, np.abs((u - bx) - 0.03 * (z - bz) / 0.1)) * ss(0.0, 0.05, (z - bz) * -1 + 0.14) * 0.0
        cc = rgb_lerp(H('#8a5a34'), H('#d9a66c'), rings * 0.8 + 0.1)
        cc = rgb_lerp(cc, H('#3d2a24'), ss(0.02, 0.0, rr) * 0.5)
        cc = cc * (0.65 + 0.35 * e)[..., None]
        put(A, sl, mk, h=0.065 + 0.12 * e + 0.006 * rings, col=cc, rgh=np.full_like(d, 0.75), mtl=np.zeros_like(d), emi=np.zeros_like(d))
        # dark stain under the beam
        sl4 = crop(cv, bx - bw, bx + bw, bz - bh, bz - 1.4)
        u4, z4 = cv.U[sl4], cv.Z[sl4]
        st = ss(bw * 0.9, 0.0, np.abs(u4 - bx)) * ss(bz - bh, bz - bh - 1.2, z4) * -1 + ss(bw * 0.9, 0.0, np.abs(u4 - bx)) * ss(bz - bh - 1.3, bz - bh, z4)
        A['col'][sl4] = A['col'][sl4] * (1 - 0.35 * np.clip(st, 0, 1))[..., None]
    A['B_info'] = dict(pipe=(xc, r, zpipe0, zs), spout=(xc + 0.46, zs), beams=((5.55, -2.05, 0.40, 0.30), (6.12, -3.55, 0.32, 0.32)))


def feat_C(A):
    cv = A['cv']
    # arched sluice niche with a glowing tide pool ----------------------------------------------------------------------
    xc, zb_, zt_, hw = 4.1, -4.55, -2.15, 0.62
    zs = zt_ - hw + 0.0 + 0.0                    # spring line
    zspring = zt_ - hw
    sl = crop(cv, xc - hw - 0.5, xc + hw + 0.5, zt_ + 0.4, zb_ - 0.2)
    u, z = cv.U[sl], cv.Z[sl]
    dxn = u - xc
    # arch opening signed distance: rectangle below the spring line + semicircle above
    d_circ = np.hypot(dxn, z - (zt_ - hw)) - hw
    d_rect = np.maximum(np.abs(dxn) - hw, np.maximum(zb_ - z, z - (zt_ - hw)))
    sdo = np.where(z > zt_ - hw, d_circ, np.maximum(np.abs(dxn) - hw, zb_ - z))
    inside = ss(0.0, -0.006, sdo)                                  # 1 inside the opening
    # voussoir ring
    ring_w = 0.22
    in_ring = ss(0.0, 0.006, sdo) * ss(ring_w + 0.006, ring_w, sdo)
    ang = np.arctan2(z - (zt_ - hw), dxn)                          # 0..pi above spring
    nb = 9
    ab = np.clip(ang, 0, np.pi) / np.pi * nb
    bidx = np.floor(ab)
    lb = (ab - bidx)
    edge_a = np.minimum(lb, 1 - lb) * (np.pi * (hw + ring_w * 0.5) / nb)
    edge_r = np.minimum(sdo, ring_w - sdo)
    dv = np.minimum(edge_a, edge_r) - 0.008
    side_blocks = np.where(z <= zt_ - hw, 1.0, 0.0)
    # below the spring line the jambs are plain stones in courses of 0.45
    jj = np.floor((z - zb_) / 0.45)
    lj = ((z - zb_) / 0.45) - jj
    dj = np.minimum(np.minimum(lj, 1 - lj) * 0.45, ring_w - np.maximum(sdo, 0)) - 0.008
    dv = np.where(side_blocks > 0, np.minimum(dj, np.minimum(sdo * 0 + 9, edge_r)), dv)
    hv = 0.12 * (1 - (1 - np.clip(dv / 0.04, 0, 1)) ** 2) + 0.01
    rid = hash01(np.where(side_blocks > 0, jj * 2 + np.sign(dxn), bidx).astype(np.int64) + 5500, 1)
    vc = rgb_lerp(PAL['sand'][0], PAL['sand'][2], rid) * (0.8 + 0.3 * fbm(u, z, 0.15, 0.15, 451, 3))[..., None]
    vc = rgb_lerp(vc, H('#2a8f8b'), ss(0.6, 0.85, fbm(u, z, 0.25, 0.2, 453, 3)) * 0.4)
    vc = np.where((dv < 0.0)[..., None], PAL['mortar'], vc)
    put(A, sl, in_ring * ss(-0.02, 0.0, dv + 0.02), h=np.where(dv > 0, hv, 0.0), col=vc, rgh=np.full_like(u, 0.8), mtl=np.zeros_like(u), emi=np.zeros_like(u))
    # recess + interior
    depth_in = -0.16 * (1 - np.clip(-sdo / 0.05, 0, 1) ** 2) * 1.0
    wall_n = fbm(u, z, 0.12, 0.12, 457, 3)
    wcol = rgb_lerp(H('#183842'), H('#0e252c'), np.clip((zt_ - z) / 2.4, 0, 1))
    wcol = wcol * (0.8 + 0.4 * wall_n)[..., None]
    water_z = zb_ + 0.55
    wl = ss(water_z + 0.03, water_z - 0.03, z)                    # 1 in the pool
    glow = ss(water_z + 0.7, water_z, z) * 0.9
    wc = rgb_lerp(wcol, H('#30c9b4'), glow * 0.55)
    wc = rgb_lerp(wc, H('#8ff3d8'), wl * (0.65 + 0.3 * fbm(u * 3.0, z * 8, 0.4, 0.05, 459, 2)))
    em = glow * 0.9 + wl * 1.6
    hin = -0.16 + 0.015 * wall_n + 0.004 * np.sin(z * 90.0) * wl
    put(A, sl, inside, h=hin, col=wc, rgh=np.where(wl > 0.5, 0.04, 0.8), mtl=np.zeros_like(u), emi=em * 0.5)
    A['C_info'] = dict(xc=xc, zb=zb_, zt=zt_, hw=hw, water=water_z)


def apply_ground_feature(A, vi):
    if vi == 0:
        feat_A(A)
    elif vi == 1:
        feat_B(A)
    else:
        feat_C(A)



def build_ground(kind, vi):
    t0 = time.time()
    cv = ground_canvas(kind, vi)
    U, Z = cv.U, cv.Z
    fl = Fld(cv, vi)
    nz, nx = U.shape
    side = 0
    if kind == 'capL':
        side = -1
    elif kind == 'capR':
        side = 1
    # -- platform ends --------------------------------------------------------------------------------------------------
    end_u = None
    if side:
        jit = np.random.default_rng(77 + side).uniform(-0.03, 0.03, len(GROWS))
        if side < 0:
            end_u = [-1.6 + PE + g + j for g, j in zip(G_IND, jit)]
        else:
            end_u = [PE_R() - g - j for g, j in zip(G_IND, jit)]
    layout = block_layout(GROWS, vi, PER, kind, end_u, seed=1000, widths=(1.1, 1.75))
    # -- masonry --------------------------------------------------------------------------------------------------------
    Uw, Zw = warp(U, Z, 0.02, 0.5, 0.5, 11, PER)
    M = masonry(cv, GROWS, layout, Uw, Zw, PER, corner=G_CORNER)
    dd, rnd, rnd2, rnd3 = M['dd'], M['rnd'], M['rnd2'], M['rnd3']
    row = M['row']
    valid = M['valid']
    bu, bv, bw, bh = M['bu'], M['bv'], M['bw'], M['bh']
    print('  masonry', round(time.time() - t0, 1), flush=True)
    depth = ss(-0.3, -7.5, Z)                         # 0 at the line, 1 deep
    wet = ss(-2.4, -6.0, Z)
    JW = 0.013
    dd = dd - JW
    bev = 0.05 + 0.05 * rnd3
    e = np.where(dd > 0, 1 - (1 - np.clip(dd / bev, 0, 1)) ** 2.2, 0.0)
    h0 = 0.07 + 0.05 * rnd + 0.02 * (row > 4)
    dome = (np.maximum(np.sin(np.pi * np.clip(bu, 0, 1)), 0) ** 0.7) * (np.maximum(np.sin(np.pi * np.clip(bv, 0, 1)), 0) ** 0.7)
    sx = (rnd2 - 0.5) * 0.10
    sz = (rnd3 - 0.5) * 0.08
    tilt = (bu - 0.5) * bw * sx + (bv - 0.5) * bh * sz
    wear = fl.n(0.14, 0.14, 5, 3)
    fine = fl.n(0.035, 0.035, 8, 2)
    f1, f2, pid = worley(U, Z, 0.11, 31, PER)
    pits = (pid > 0.55) * ss(0.026, 0.0, f1)
    crackn = np.abs(fl.n(0.7, 0.6, 14, 3) - 0.5)
    crack = ss(0.012, 0.0, crackn) * (rnd > 0.62)
    hc1, hc2, hcid = worley(U, Z, 0.085, 33, PER)
    patch = ss(0.58, 0.76, fl.n(0.8, 0.6, 35, 3)) * (rnd > 0.40) * (row <= 6) * (row != G_BAND)
    hpit = patch * ss(0.030, 0.008, hc1) * (0.5 + 0.5 * hcid) * (hcid > 0.25)
    hrim = patch * ss(0.012, 0.040, hc1) * ss(0.055, 0.040, hc1)
    hb = h0 * e + 0.022 * dome * e + tilt * e + 0.016 * (wear - 0.5) * e + 0.006 * (fine - 0.5) - 0.014 * pits * e - 0.016 * crack * e - 0.030 * hpit * e + 0.006 * hrim * e
    hb = np.where(dd > 0, hb, 0.0 + 0.004 * (fine - 0.5))
    # -- colour of the stone -------------------------------------------------------------------------------------------
    base = np.zeros((nz, nx, 3), np.float32)
    for r, nm in enumerate(G_PAL):
        if nm is None:
            continue
        m = (row == r)
        base[m] = pick_pal(PAL[nm], rnd[m])
    base = rgb_lerp(base, ramp(STONE_RAMP, depth), 0.42)
    vary = 1.0 + (rnd2 - 0.5) * 0.20
    mott = fl.n(0.30, 0.24, 41, 3)
    dapple = 0.86 + 0.28 * fl.n(2.6, 2.2, 43, 2)
    c = base * (vary * (0.84 + 0.32 * mott))[..., None]
    c = c * (1.0 + 0.22 * (fine - 0.5))[..., None] * (1 - 0.22 * hpit)[..., None] * (1.0 - 0.22 * pits)[..., None] * (1.0 - 0.35 * crack)[..., None]
    edge = np.clip(1 - dd / 0.02, 0, 1) * (dd > 0)
    c = c + (H('#ffe9c4') - c) * (edge * 0.22)[..., None] * (1 - depth)[..., None]
    # efflorescence (salt crust), algae stains, wet streaks
    eff = ss(0.62, 0.80, fl.n(0.26, 0.20, 52, 3)) * (1 - depth) * 0.55
    c = rgb_lerp(c, H('#f8ecd2'), eff)
    stn = fl.n(0.07, 1.6, 61, 3)
    streak = ss(0.55, 0.80, stn) * (0.35 + 0.65 * ss(0.0, -1.5, Z))
    c = rgb_lerp(c, c * 0.62 * np.array([0.9, 1.0, 1.1], np.float32), streak * 0.65)
    alg = ss(0.52, 0.78, fl.n(0.45, 0.3, 71, 3)) * ss(-1.6, -5.0, Z)
    c = rgb_lerp(c, H('#2a8f8b'), alg * 0.5)
    c = c * (1 - 0.58 * wet)[..., None]
    c = rgb_lerp(c, ramp(STONE_RAMP, np.full_like(Z, 0.95)), 0.30 * wet)
    # mortar
    mort = rgb_lerp(PAL['mortar'], H('#173540'), depth) * (0.8 + 0.4 * fine)[..., None]
    mmask = ss(-0.004, 0.008, dd)
    col = rgb_lerp(mort, c, mmask) * dapple[..., None]
    H_ = hb.copy()
    rgh = 0.86 - 0.42 * wet - 0.12 * streak
    mtl = np.zeros_like(Z)
    emi = np.zeros_like(Z)
    # -- copper strap (row G_BAND) ---------------------------------------------------------------------------------------
    zt, zb_ = GROWS[G_BAND]
    inband = ss(0.004, -0.004, np.abs(Zw - (zt + zb_) / 2) - (zt - zb_) / 2)
    dband = np.minimum(Zw - zb_, zt - Zw)
    eb = 1 - (1 - np.clip(dband / 0.035, 0, 1)) ** 2
    seam_groove = ss(0.0, 0.007, dd) * (row == G_BAND)
    hband = 0.075 * eb * (0.7 + 0.3 * seam_groove) + 0.004 * (fine - 0.5)
    pat_n = fl.n(0.22, 0.18, 91, 3)
    pat_streak = fl.n(0.06, 0.9, 93, 3)
    patina = ss(0.50, 0.72, pat_n + 0.25 * (1 - eb) + 0.35 * (pat_streak - 0.5))
    ccol = rgb_lerp(rgb_lerp(PAL['copper_lo'], PAL['copper'], 0.4 + 0.6 * np.clip(eb * 1.2, 0, 1)), PAL['copper_hi'], ss(0.8, 1.0, eb) * 0.35)
    ccol = rgb_lerp(ccol, rgb_lerp(PAL['patina_lo'], PAL['patina'], 0.3 + 0.7 * fine), patina)
    ccol = rgb_lerp(ccol, PAL['patina_hi'], ss(0.7, 0.95, patina * fine) * 0.5)
    ccol = ccol * (0.35 + 0.65 * ss(0.0, 0.006, dd))[..., None]
    mband = inband
    H_ = np.where(mband > 0.5, hband, H_)
    col = rgb_lerp(col, ccol, mband)
    mtl = np.where(mband > 0.5, 0.95 * (1 - 0.8 * patina), mtl)
    rgh = np.where(mband > 0.5, 0.32 + 0.4 * patina, rgh)
    # patina streaks dripping below the strap onto the stone
    drip_under = ss(zb_ + 0.02, zb_ - 0.15, Z) * ss(zb_ - 2.0, zb_ - 0.3, Z) * (Z < zb_)
    dstreak = ss(0.56, 0.78, fl.n(0.09, 1.2, 97, 3)) * drip_under
    col = rgb_lerp(col, rgb_lerp(PAL['patina_lo'], PAL['patina'], fine), dstreak * 0.6 * (dd > 0))
    print('  strap', round(time.time() - t0, 1), flush=True)
    # -- reef (wet dark base) ---------------------------------------------------------------------------------------------
    wr = ss(-5.0, -5.9, Z + 0.25 * (fl.n(0.5, 0.4, 111, 2) - 0.5))
    Uq, Zq = warp(U, Z, 0.30, 1.1, 1.1, 119, PER)
    rid_f = fbm(Uq, Zq * 1.5, 0.42, 0.42, 121, 4, per=PER)
    big = ridged(Uq, Zq * 1.4, 0.9, 0.8, 123, 3, PER)
    mid_r = ridged(Uq, Zq * 1.2, 0.34, 0.3, 125, 3, PER)
    small = fbm(U, Z, 0.09, 0.09, 127, 3, per=PER)
    rn = fl.n(0.6, 0.5, 141, 4)
    strata = np.sin((Z + 0.35 * rn) * 13.0) * 0.5 + 0.5
    # boulders (stretched voronoi domes) over the ridged base
    bsh = seam_cols(0.80, PER, 0.85)
    b1, b2, bid, box, boz = worley_vec(Uq, Zq, 0.80, 129, PER, 0.85, 0.8, bsh, 9100 + vi)
    dome_b = np.sqrt(np.clip(1 - (b1 / 0.58) ** 2, 0, 1))
    gap_b = ss(0.0, 0.07, b2 - b1)
    Hr = 0.02 + 0.07 * big + 0.05 * mid_r + 0.03 * small + 0.012 * strata + 0.20 * dome_b * (0.4 + 0.6 * gap_b) + 0.03 * dome_b * (small - 0.5)
    crev = ss(0.45, 0.2, mid_r) * ss(0.5, 0.25, big)
    rcol = rgb_lerp(H('#4f8a8c'), H('#25505b'), np.clip(rn * 1.2, 0, 1))
    rcol = rgb_lerp(rcol, H('#a8705a'), ss(0.45, 0.9, bid) * 0.55)                          # rusty / iron stained boulders
    rcol = rgb_lerp(rcol, H('#c2ad8c'), ss(0.82, 1.0, bid) * 0.5)                            # pale limestone boulders
    rcol = rgb_lerp(rcol, H('#b4e0c8'), ss(0.45, 0.95, dome_b) * 0.28 * (1 - ss(-6.4, -8.8, Z)))   # sun-bleached tops
    rcol = rgb_lerp(rcol, H('#2fa39a'), ss(0.56, 0.78, fl.n(0.28, 0.22, 147, 3)) * 0.5)
    rcol = rcol * (0.5 + 0.5 * gap_b)[..., None] * (0.85 + 0.3 * strata)[..., None] * (0.7 + 0.3 * ss(-0.1, 0.5, dome_b))[..., None]
    # caustic light ripples (water light): bright turquoise network on the wet zone
    cau = ridged(Uq * 1.0, Zq * 1.2, 0.30, 0.26, 133, 3, PER)
    cau2 = ridged(Uq + 3.1, Zq * 0.9 - 1.3, 0.21, 0.19, 135, 3, PER)
    caus = np.clip(ss(0.80, 0.97, cau * cau2 ** 0.5), 0, 1)
    rcol = rgb_lerp(rcol, H('#9ff7e0'), caus * 0.42 * ss(-5.2, -6.2, Z) * (1 - ss(-7.2, -9.0, Z)))
    rcol = rgb_lerp(rcol, H('#10262e'), ss(-6.2, -8.8, Z) * 0.88)
    gap = 1 - crev
    H_ = np.where(wr > 0, H_ * (1 - wr) + Hr * wr, H_)
    col = rgb_lerp(col, rcol, wr)
    emi = emi + wr * caus * 0.10 * ss(-5.2, -6.2, Z) * (1 - ss(-7.2, -9.0, Z))
    rgh = rgh * (1 - wr) + (0.40 + 0.3 * small) * wr
    # deep fade (alpha stays; colour sinks into the abyss)
    sink = ss(-6.8, -9.0, Z) * 0.85
    col = rgb_lerp(col, PAL['abyss'] * 1.0, sink)
    # -- variant features (interior of the tile only) ---------------------------------------------------------------------
    A = dict(cv=cv, fl=fl, H=np.array(H_, np.float32), col=np.array(col, np.float32), rgh=np.array(rgh, np.float32), mtl=np.array(mtl, np.float32),
             emi=np.array(emi, np.float32), row=row, kind=kind, vi=vi)
    if kind == 'mid':
        apply_ground_feature(A, vi)
    H_, col, rgh, mtl, emi = A['H'], A['col'], A['rgh'], A['mtl'], A['emi']
    print('  features', round(time.time() - t0, 1), flush=True)
    # -- moss lip ---------------------------------------------------------------------------------------------------------
    xs = cv.xs + cv.xoff
    w1 = np.abs(np.mod(xs + 4, 8) - 4)
    w1 = ss(0.8, 1.5, w1)

    def n1(cx, seed, oct=2):
        a = fbm(xs, np.zeros_like(xs), cx, 1.0, seed, oct, per=PER)
        b = fbm(xs, np.zeros_like(xs), cx, 1.0, seed + 1000 * (vi + 1), oct, per=PER)
        return a + (b - a) * w1

    # drips: shared ones near the seam + variant ones (elliptical lobes, smooth-unioned into the lip band)
    rs = np.random.default_rng(401)
    rv = np.random.default_rng(402 + vi)
    dpos = np.concatenate([rs.uniform(-0.8, 0.8, 3), rv.uniform(0.8, 7.2, 12)])
    ddep = np.concatenate([rs.uniform(0.10, 0.42, 3), rv.uniform(0.10, 0.55, 12)])
    dwid = np.concatenate([rs.uniform(0.09, 0.17, 3), rv.uniform(0.08, 0.2, 12)])
    base_thick = 0.25 + 0.12 * n1(1.2, 21) + 0.05 * n1(0.33, 22)
    zt1 = 0.012 + 0.03 * n1(0.5, 23, 2) - 0.012
    LT = np.broadcast_to(zt1[None, :], Z.shape)
    sdf_lip, zb1 = lip_field(cv, cv.xs + cv.xoff, PER, base_thick, list(zip(dpos, dwid, ddep)), 0.0)
    db = sdf_lip
    dtp = (LT - Z)
    R = lambda t: np.sqrt(np.clip(1 - (1 - np.clip(t, 0, 1)) ** 2, 0, 1))
    inlip = ss(-0.004, 0.006, db) * ss(-0.004, 0.006, dtp)
    Uc, Zc = warp(U, Z, 0.05, 0.3, 0.3, 149, PER)
    mc1, mc2, mid_ = worley(Uc, Zc, 0.16, 151, PER)
    c1b, c2b, idb = worley(Uc, Zc, 0.075, 157, PER)
    clump = 0.62 * np.clip(1 - mc1 / 0.10, 0, 1) ** 0.7 + 0.38 * np.clip(1 - c1b / 0.055, 0, 1) ** 0.7
    fuzz = fl.n(0.03, 0.03, 153, 2)
    hl = 0.26 * R(db / 0.2) * R(dtp / 0.11) + 0.04 * clump + 0.008 * (fuzz - 0.5)
    mcol = ramp([(0.0, PAL['moss_dk']), (0.3, PAL['moss_lo']), (0.62, PAL['moss']), (0.9, PAL['moss_hi'])],
                np.clip(0.18 + 0.62 * clump + 0.28 * (fuzz - 0.5) + 0.25 * R(dtp / 0.15) * (1 - 0.35 * np.clip(-db / 0.4, 0, 1)), 0, 1))
    mcol = rgb_lerp(mcol, PAL['moss_lime'], ss(0.76, 0.9, mid_) * 0.55 * ss(0.0, 0.1, clump))
    mcol = rgb_lerp(mcol, PAL['moss_lo'], (1 - R(db / 0.12)) * 0.55)                 # darker where it meets the stone
    H_ = np.where(inlip > 0.5, 0.045 + hl, H_)
    col = rgb_lerp(col, mcol, inlip)
    rgh = np.where(inlip > 0.5, 0.55 - 0.15 * clump, rgh)
    mtl = np.where(inlip > 0.5, 0.0, mtl)
    emi = np.where(inlip > 0.5, 0.03 * clump, emi)
    # moss growing in the upper joints / on block tops
    top_edge = ss(0.16, 0.0, bv) * (row <= 2) * ss(0.0, 0.03, dd)
    pat_m = ss(0.55, 0.75, fl.n(0.5, 0.2, 161, 3))
    mp = top_edge * pat_m * (1 - inlip) * (Z < -0.2)
    H_ = H_ + 0.02 * mp * clump
    col = rgb_lerp(col, mcol, mp * 0.9)
    print('  lip', round(time.time() - t0, 1), flush=True)
    # -- coverage (silhouette) ------------------------------------------------------------------------------------------
    cov = np.full(Z.shape, 5.0, np.float32)
    cov = np.minimum(cov, LT - Z + 0.02)                                      # top
    zbot = -8.78 + 0.25 * fl.n(0.7, 0.5, 171, 3)
    cov = np.minimum(cov, Z - zbot)
    if side:
        rowend = np.array(end_u, np.float32)
        ridx = row.astype(np.int32)
        eu = rowend[ridx]
        cov_end = (U - eu) if side < 0 else (eu - U)
        # moss lip bulb overhanging the end
        pe = (-1.6 + PE) if side < 0 else PE_R()
        zc = -0.2
        ell = 0.36 - np.sqrt(((U - pe) * side * 1.0) ** 2 * 0 + (np.clip((Z - zc) / 0.34, -1, 1) * 0.0) ** 2)
        # lip end: x_lip_end = pe - side*0.36*sqrt(1-((z-zc)/0.34)^2) (the overhang), silhouette = distance to that curve
        g = np.sqrt(np.clip(1 - ((Z - zc) / 0.36) ** 2, 0, 1))
        lip_lim = pe + side * 0.36 * g                                      # outer extent of the lip along x
        lip_cov = (U - lip_lim) if side < 0 else (lip_lim - U)
        lip_cov = np.where(Z > zc - 0.36, lip_cov, -1.0)
        lip_cov = np.minimum(lip_cov, (LT - Z + 0.02))
        cov = np.minimum(cov, np.maximum(cov_end, lip_cov))
        # lip bulb height & colour near the end
        endrel = np.where(side < 0, U - lip_lim, lip_lim - U)
        round_end = R(endrel / 0.25)
        H_ = np.where(inlip > 0.5, 0.045 + hl * (0.35 + 0.65 * round_end), H_)
    else:
        pass
    # lip must exist where the cap overhangs the stone
    return dict(cv=cv, fl=fl, H=H_, col=col, rgh=rgh, mtl=mtl, emi=emi, cov=cov, zb1=zb1, xs=xs, side=side, end_u=end_u,
                row=row, dd=dd, depth=depth, **{k: v for k, v in A.items() if k.endswith('_info')})


def PE_R():
    return PE_R_VAL


PE_R_VAL = 1.6 - PE


# ----------------------------------------------------------------------------------------------------------------------
# details (instanced)
# ----------------------------------------------------------------------------------------------------------------------
def sample_h(F, x, z):
    cv = F['cv']
    ix = np.clip(((np.asarray(x) - cv.xs[0]) / cv.dx).astype(int), 0, cv.nx - 1)
    iz = np.clip(((cv.zs[0] - np.asarray(z)) / cv.dx).astype(int), 0, cv.nz - 1)
    return F['H'][iz, ix]


def inside_platform(F, x, z):
    cv = F['cv']
    ix = np.clip(((np.asarray(x) - cv.xs[0]) / cv.dx).astype(int), 0, cv.nx - 1)
    iz = np.clip(((cv.zs[0] - np.asarray(z)) / cv.dx).astype(int), 0, cv.nz - 1)
    return F['cov'][iz, ix] > 0.02


T_SPH = tpl_sphere(8, 5)
T_DOME = tpl_hemi(8, 3)
T_CONE5 = tpl_cone(5, 1.0, 0.45, 1.0, cap=False)
T_CONE6 = tpl_cone(7, 1.0, 0.35, 1.0, cap=True)
BV, BF, BM = tpl_barnacle(7)


def tuft_fan(P_, x, y, z, r_, hmax=0.3, wscale=1.0, palette=None):
    """a fan of 3-6 curved blades growing from one root (moss / sea-grass tuft)."""
    k = int(r_.integers(3, 7))
    c_main = palette or (PAL['moss_hi'] if r_.random() < 0.35 else (PAL['moss'] if r_.random() < 0.7 else PAL['moss_lime']))
    spread = r_.uniform(0.35, 0.8)
    for j in range(k):
        lean = (j - (k - 1) / 2) / max(1, k - 1) * 2 * spread + r_.uniform(-0.12, 0.12)
        L_ = hmax * r_.uniform(0.45, 1.0) * (1.0 - 0.35 * abs(j - (k - 1) / 2) / max(1, k / 2))
        V, Fc = blade((x + r_.uniform(-0.008, 0.008), y, z), (math.sin(lean), math.cos(lean)), L_, r_.uniform(0.012, 0.022) * wscale,
                      bend=lean * 0.9 + r_.uniform(-0.4, 0.4), taper=0.92, segs=5, fold=0.6)
        P_.add(V, Fc, col=c_main, rgh=0.55, smooth=True, trn=0.55,
               colfn=lambda W, c0=c_main, z0=z: rgb_lerp(PAL['moss_lo'], c0, np.clip((W[:, 2] - z0 + 0.02) / (hmax * 0.8), 0, 1)))


def coral_branch(P_, p0, ang, length, rad, depth, rng, c0, c1, sides=5):
    """recursive branching coral in the XZ plane (front facing)."""
    d = np.array([math.sin(ang), 0.0, math.cos(ang)], np.float32)
    wob = rng.uniform(-0.25, 0.25)
    p1 = p0 + d * length * 0.5 + np.array([math.cos(ang), 0, -math.sin(ang)], np.float32) * wob * length * 0.3 + np.array([0, -0.01, 0], np.float32)
    p2 = p0 + d * length + np.array([0, -0.02, 0], np.float32)
    V, Fc = tube(np.array([p0, p1, p2], np.float32), [rad, rad * 0.85, rad * 0.55], sides=sides, cap=True)
    P_.add(V, Fc, col=c0, rgh=0.55, smooth=True, colfn=lambda W, p0=p0, L=length: rgb_lerp(c0, c1, np.clip(np.linalg.norm(W - p0, axis=1) / (L * 1.1), 0, 1)))
    if depth > 0:
        k = 2 if rng.random() < 0.7 else 3
        for i in range(k):
            a2 = ang + (i - (k - 1) / 2) * rng.uniform(0.5, 0.9) + rng.uniform(-0.15, 0.15)
            coral_branch(P_, p2, a2, length * rng.uniform(0.55, 0.8), rad * 0.72, depth - 1, rng, c0, c1, sides)
    else:
        P_.add(*T_SPH, col=c1, pos=p2, scale=rad * 0.9, rgh=0.5)


def tpl_scallop():
    vs, fs = [], []
    nr, nth = 5, 15
    for i in range(nr):
        rho = (i + 0.0) / (nr - 1)
        for j in range(nth):
            th = -1.15 + 2.3 * j / (nth - 1)
            rib = 0.045 * math.sin(th * 11) * rho
            vs.append((rho * math.sin(th), -(0.30 * (1 - rho * rho) + rib + 0.02), rho * math.cos(th) * 0.95))
    for i in range(nr - 1):
        for j in range(nth - 1):
            a = i * nth + j
            fs.append((a, a + 1, a + nth + 1, a + nth))
    return np.array(vs, np.float32), fs


SC_V, SC_F = tpl_scallop()


def rope_tail(P_, pts, rad, strand=(3, 0.28)):
    path = np.array(pts, np.float32)
    # densify with a catmull-rom like smoothing
    dense = []
    for i in range(len(path) - 1):
        for t in np.linspace(0, 1, 6, endpoint=False):
            p0 = path[max(0, i - 1)]
            p1, p2 = path[i], path[i + 1]
            p3 = path[min(len(path) - 1, i + 2)]
            dense.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    dense.append(path[-1])
    V, Fc = tube(np.array(dense, np.float32), rad, sides=8, twist=0.9, strand=strand)
    P_.add(V, Fc, col=PAL['rope'], rgh=0.85, smooth=True, colfn=lambda W: np.broadcast_to(PAL['rope'], (len(W), 3)) * (0.7 + 0.3 * (np.sin(W[:, 2:3] * 60) * 0.5 + 0.5)))


def build_parts_ground(F, kind, vi):
    cv = F['cv']
    P_ = Parts('details')
    zb1, xs = F['zb1'], F['xs']
    t0 = time.time()
    inb = lambda x, z: bool(inside_platform(F, np.array([x]), np.array([z]))[0])

    def y_at(x, z, lift=0.0):
        return -(sample_h(F, x, z) + lift)

    # rivets on the copper strap: two rows
    zc = (GROWS[G_BAND][0] + GROWS[G_BAND][1]) / 2
    nr_ = int(round(PER / 0.258))
    for k in range(-2, nr_ + 3):
        u = (k + 0.5) * (PER / nr_)
        x = u - cv.xoff
        if x < -cv.margin or x > cv.width + cv.margin:
            continue
        for zz in (zc + 0.115, zc - 0.115):
            if not inb(x, zz):
                continue
            P_.add(*T_DOME, col=PAL['copper'], pos=(x, y_at(x, zz, -0.004), zz), scale=(0.03, 0.02, 0.026), rgh=0.25, mtl=1.0,
                   colfn=lambda W, zz=zz: np.where((W[:, 2:3] - zz) > 0.0, PAL['copper_hi'], PAL['copper']))
    # barnacle clusters in the wet base ----------------------------------------------------------------------------------
    def zbarn(rng_, k, u):
        z = rng_.uniform(-8.3, -2.8, k)
        return z, np.clip((-z - 2.8) / 3.5, 0, 1) ** 0.8 * 0.9 + 0.05
    cl = scatter(cv, vi, 60, 5, zbarn)
    for (x, z, sid) in cl:
        if not inb(x, z):
            continue
        r_ = prng(sid)
        nb = int(r_.integers(5, 13))
        rc = r_.uniform(0.06, 0.18)
        for j in range(nb):
            a = r_.uniform(0, 6.28)
            rr = rc * np.sqrt(r_.uniform(0, 1))
            bx, bz = x + rr * np.cos(a), z + rr * np.sin(a) * 0.8
            r0 = r_.uniform(0.024, 0.055)
            hh = r0 * r_.uniform(0.8, 1.5)
            base_c = PAL['cream'] if r_.random() < 0.8 else H('#e8b8a0')
            h0_ = sample_h(F, bx, bz)
            cols = np.where(BM[:, None] > 0, H('#2e2428'), base_c * 1.0)
            P_.add(BV, BF, col=cols, pos=(bx, -(h0_ - 0.006), bz), rot=aim((r_.uniform(-0.3, 0.3), -1, r_.uniform(-0.2, 0.3))),
                   scale=(r0, r0, hh), rgh=0.65, smooth=True)
    print('  barnacles', len(cl), round(time.time() - t0, 1), flush=True)
    # corals and shells -------------------------------------------------------------------------------------------------------
    def zcor(rng_, k, u):
        z = rng_.uniform(-8.0, -3.8, k)
        return z, np.clip((-z - 3.8) / 2.0, 0, 1) * 0.8 + 0.1
    for (x, z, sid) in scatter(cv, vi, 11, 15, zcor):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        pal = [(PAL['coral'], H('#ffd7b0')), (H('#ff9f6a'), H('#ffe2b8')), (H('#e86a8a'), H('#ffc6d2')), (H('#f2b84b'), H('#fff0b8'))][int(r_.integers(0, 4))]
        s_ = r_.uniform(0.7, 1.3)
        h0_ = sample_h(F, x, z)
        for k in range(int(r_.integers(2, 4))):
            coral_branch(P_, np.array([x + (k - 1) * 0.07 * s_, -(h0_ - 0.01), z], np.float32), r_.uniform(-0.6, 0.6), 0.16 * s_, 0.017 * s_, 2, r_, pal[0], pal[1])
    def zshell(rng_, k, u):
        return rng_.uniform(-6.6, -0.6, k), np.ones(k)
    for (x, z, sid) in scatter(cv, vi, 14, 17, zshell):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        s_ = r_.uniform(0.04, 0.075)
        h0_ = sample_h(F, x, z)
        c0 = [PAL['cream'], H('#f6c4b4'), H('#f0d6a0'), H('#e8a89a')][int(r_.integers(0, 4))]
        P_.add(SC_V, SC_F, col=c0, pos=(x, -(h0_ - 0.012), z), rot=rot_y(r_.uniform(-0.5, 0.5)) @ aim((0, 0, 1)), scale=s_, rgh=0.35, smooth=True,
               colfn=lambda W, c0=c0, z=z, s_=s_: rgb_lerp(c0 * 0.78, c0 * 1.1, np.clip((W[:, 2] - z) / (s_ * 1.0), 0, 1)))
    # moss tufts rising above the walking line (fans of blades + small shells / pebbles / blossoms) -------------------------
    for (x, z, sid) in scatter(cv, vi, 52, 7, (0.0, 0.0)):
        if not inb(x, -0.06):
            continue
        r_ = prng(sid)
        tuft_fan(P_, x, y_at(x, 0.0, 0.07), -0.03, r_, hmax=r_.uniform(0.14, 0.42))
    for (x, z, sid) in scatter(cv, vi, 16, 8, (0.0, 0.0)):
        if not inb(x, -0.06):
            continue
        r_ = prng(sid)
        kind_ = r_.random()
        if kind_ < 0.45:      # tiny sea-pink blossom on a stalk
            stem = r_.uniform(0.07, 0.16)
            pcol = [H('#ff9fb0'), H('#ffd0a0'), H('#fff0c8')][int(r_.integers(0, 3))]
            V, Fc = blade((x, y_at(x, 0.0, 0.07), -0.03), (r_.uniform(-0.2, 0.2), 1.0), stem, 0.006, bend=r_.uniform(-0.3, 0.3), taper=0.2, segs=3, fold=0.2)
            P_.add(V, Fc, col=PAL['moss_lo'], rgh=0.6, smooth=True)
            P_.add(*T_SPH, col=pcol, pos=(x, y_at(x, 0.0, 0.07) - 0.01, -0.03 + stem), scale=(0.022, 0.016, 0.02), rgh=0.5, smooth=True)
            P_.add(*T_SPH, col=H('#ffe8a0'), pos=(x, y_at(x, 0.0, 0.07) - 0.025, -0.03 + stem), scale=0.008, rgh=0.5, smooth=True)
        elif kind_ < 0.75:    # scallop shell resting on the lip
            s_ = r_.uniform(0.045, 0.08)
            c0 = [PAL['cream'], H('#f6c4b4'), H('#f0d6a0')][int(r_.integers(0, 3))]
            P_.add(SC_V, SC_F, col=c0, pos=(x, y_at(x, 0.0, 0.06), 0.0), rot=rot_y(r_.uniform(-0.4, 0.4)), scale=s_, rgh=0.35, smooth=True,
                   colfn=lambda W, c0=c0, s_=s_: rgb_lerp(c0 * 0.78, c0 * 1.1, np.clip(W[:, 2] / (s_ * 1.0), 0, 1)))
        else:                 # smooth pebble
            s_ = r_.uniform(0.025, 0.05)
            P_.add(*T_SPH, col=H('#9aa0a0') if r_.random() < 0.5 else H('#c9b79e'), pos=(x, y_at(x, 0.0, 0.05), s_ * 0.6), scale=(s_, s_ * 0.8, s_ * 0.65), rgh=0.5, smooth=True)
    # hanging strands from the lip border + droplets --------------------------------------------------------------------------
    for (x, z, sid) in scatter(cv, vi, 64, 9, (0.0, 0.0)):
        r_ = prng(sid)
        ix = int(np.clip((x - cv.xs[0]) / cv.dx, 0, cv.nx - 1))
        zb = zb1[ix]
        if not inb(x, zb + 0.06):
            continue
        L_ = r_.uniform(0.15, 0.85) * (1.0 if r_.random() < 0.7 else 1.6)
        V, Fc = blade((x, y_at(x, zb + 0.02, 0.02), zb + 0.04), (r_.uniform(-0.15, 0.15), -1.0), L_, r_.uniform(0.008, 0.02),
                      bend=r_.uniform(-0.5, 0.5), taper=0.95, segs=6, fold=0.5, y_curve=0.04)
        P_.add(V, Fc, col=PAL['moss'], rgh=0.45, smooth=True, trn=0.5,
               colfn=lambda W, zb=zb: rgb_lerp(PAL['moss'], PAL['moss_dk'], np.clip((zb - W[:, 2]) / 0.8, 0, 1)))
        if r_.random() < 0.4:
            tz = zb + 0.04 - L_ * 0.95
            P_.add(*T_SPH, col=H('#d8fff4'), pos=(x, -(sample_h(F, x, max(tz, -8)) + 0.035), tz), scale=r_.uniform(0.012, 0.022), rgh=0.03, smooth=True)
    print('  moss', round(time.time() - t0, 1), flush=True)
    # kelp at the bottom ------------------------------------------------------------------------------------------------------
    for (x, z, sid) in scatter(cv, vi, 12, 11, (-6.6, -5.5)):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        L_ = r_.uniform(0.55, 1.5)
        c0 = PAL['kelp'] if r_.random() < 0.5 else H('#5f9a58')
        V, Fc = blade((x, y_at(x, z, 0.04), z), (r_.uniform(-0.35, 0.35), -1.0), L_, r_.uniform(0.045, 0.085), bend=r_.uniform(-1.4, 1.4),
                      taper=0.55, segs=12, fold=0.35, y_curve=0.06)
        P_.add(V, Fc, col=c0, rgh=0.45, smooth=True, trn=0.45,
               colfn=lambda W, c0=c0: rgb_lerp(c0 * 0.5, c0 * 1.2, np.clip((W[:, 2] + 8.0) / 3.0, 0, 1)))
    # variant specific parts ---------------------------------------------------------------------------------------------------
    r_ = np.random.default_rng(5000 + vi)
    if kind == 'mid' and vi == 0:
        xc, rr = F['A_info']['pile']
        yr = y_at(xc, -2.6, 0.30)
        rope_tail(P_, [(xc + 0.10, yr, -2.52), (xc + 0.30, yr - 0.07, -2.68), (xc + 0.42, yr - 0.09, -3.0), (xc + 0.40, yr - 0.09, -3.4), (xc + 0.28, yr - 0.08, -3.68),
                       (xc + 0.18, yr - 0.07, -3.46), (xc + 0.24, yr - 0.06, -3.1), (xc + 0.10, yr - 0.02, -2.85)], 0.036, strand=(3, 0.30))
        x0, x1 = F['A_info']['panel']
        pw = (x1 - x0) / 8
        for zc_ in F['A_info']['straps']:
            for k in range(8):
                xn = x0 + (k + 0.5) * pw
                for dz in (-0.045, 0.045):
                    P_.add(*T_DOME, col=PAL['copper_hi'], pos=(xn, y_at(xn, zc_ + dz, -0.002) - 0.0, zc_ + dz), scale=(0.02, 0.014, 0.02), rgh=0.25, mtl=1.0)
        # a shackle ring on the pile
        P_.add(*tpl_torus(1.0, 0.16, 20, 6), col=H('#4b4a52'), pos=(xc - 0.03, y_at(xc, -0.45, 0.28), -0.45), rot=rot_x(math.pi / 2), scale=0.075, rgh=0.4, mtl=0.9)
    if kind == 'mid' and vi == 1:
        xc, r, zp0, zs = F['B_info']['pipe']
        sx_, sz_ = F['B_info']['spout']
        # water stream from the spout
        V, Fc = blade((sx_, y_at(sx_, zs, 0.14), zs - 0.07), (0.25, -1.0), 1.9, 0.026, bend=-0.35, taper=0.7, segs=12, fold=0.6, y_curve=0.14)
        P_.add(V, Fc, col=H('#a8ece8'), rgh=0.03, smooth=True, trn=0.6, emi=0.12)
        for k in range(14):
            tz = zs - 0.3 - r_.uniform(0, 2.2)
            tx = sx_ + 0.22 * (zs - tz) * 0.5 + r_.uniform(-0.07, 0.07)
            P_.add(*T_SPH, col=H('#e6fffa'), pos=(tx, y_at(tx, max(tz, -8), 0.12), tz), scale=r_.uniform(0.01, 0.022), rgh=0.02, smooth=True)
        for (bx, bz, bw, bh) in F['B_info']['beams']:
            rope_tail(P_, [(bx - 0.09, y_at(bx, bz, 0.22), bz - bh * 0.5), (bx - 0.16, y_at(bx, bz, 0.2), bz - bh * 0.5 - 0.35), (bx - 0.02, y_at(bx, bz, 0.2), bz - bh * 0.5 - 0.65),
                           (bx + 0.12, y_at(bx, bz, 0.2), bz - bh * 0.5 - 0.5), (bx + 0.1, y_at(bx, bz, 0.2), bz - bh * 0.5 - 0.15)], 0.022)
    if kind == 'mid' and vi == 2:
        ci = F['C_info']
        xc, zb_ = ci['xc'], ci['zb']
        h_in = -0.16
        for k in range(5):
            pal = [(PAL['coral'], H('#ffd7b0')), (H('#ff9f6a'), H('#ffe2b8')), (H('#e86a8a'), H('#ffc6d2'))][k % 3]
            px = xc - 0.4 + k * 0.2 + r_.uniform(-0.04, 0.04)
            coral_branch(P_, np.array([px, 0.05 - 0.16 - 0.02, ci['water'] - 0.2 + 0.3], np.float32), r_.uniform(-0.5, 0.5), 0.2, 0.02, 2, r_, pal[0], pal[1])
        for k in range(10):
            bz = ci['water'] + r_.uniform(0.0, 1.2)
            bx = xc + r_.uniform(-0.45, 0.45)
            P_.add(*T_SPH, col=H('#c8fff0'), pos=(bx, -0.0, bz), scale=r_.uniform(0.01, 0.025), rgh=0.03, emi=0.7)
    return P_


def side_out(F, x):
    return False


# ----------------------------------------------------------------------------------------------------------------------
# shared small helpers (ledge / plank)
# ----------------------------------------------------------------------------------------------------------------------
def rnd_round(d, w):
    return 1 - (1 - np.clip(d / w, 0, 1)) ** 2


def moss_strip(A, depth_m, hmax, seed, per):
    """thin turquoise algae lip along the top edge z=0 (depth_m metres deep), with fuzzy lower border."""
    cv, fl = A['cv'], A['fl']
    Z, U = cv.Z, cv.U
    lowb = -(depth_m * (0.55 + 0.9 * fl.n(0.28, 1.0, seed, 3)))
    db = Z - lowb
    dt = 0.012 - Z
    inl = ss(-0.003, 0.004, db) * ss(-0.003, 0.004, dt)
    c1, c2, cid = worley(U, Z, 0.07, seed + 3, per)
    clump = np.clip(1 - c1 / 0.05, 0, 1) ** 0.7
    hl = hmax * rnd_round(db, 0.05) * rnd_round(dt, 0.04) + 0.012 * clump
    col = ramp([(0.0, PAL['moss_dk']), (0.3, PAL['moss_lo']), (0.62, PAL['moss']), (0.9, PAL['moss_hi'])], np.clip(0.2 + 0.6 * clump + 0.25 * rnd_round(dt, 0.05), 0, 1))
    col = rgb_lerp(col, PAL['moss_lime'], ss(0.78, 0.92, cid) * 0.5 * clump)
    A['H'] = np.where(inl > 0.5, 0.035 + hl, A['H'])
    A['col'] = rgb_lerp(A['col'], col, inl)
    A['rgh'] = np.where(inl > 0.5, 0.55, A['rgh'])
    A['mtl'] = np.where(inl > 0.5, 0.0, A['mtl'])
    A['zlow'] = lowb[:, 0] if False else None
    return lowb


def new_arrays(cv):
    z = np.zeros(cv.U.shape, np.float32)
    return dict(cv=cv, H=z.copy(), col=np.zeros(cv.U.shape + (3,), np.float32) + PAL['wet'], rgh=z + 0.8, mtl=z.copy(), emi=z.copy())


# ----------------------------------------------------------------------------------------------------------------------
# ledge : copper-and-wood pier
# ----------------------------------------------------------------------------------------------------------------------
L_TOP, L_H, L_PER = 0.5, 1.9, 4.0
L_PE = 0.30


def ledge_canvas(kind, vi):
    if kind == 'mid':
        return Canvas('ledge_mid_' + 'AB'[vi], 4.0, L_H, L_TOP, margin=0.4, per=L_PER, ss=SS, xoff=0.0)
    if kind == 'capL':
        return Canvas('ledge_capL', 1.2, L_H, L_TOP, margin=0.4, per=L_PER, ss=SS, xoff=-1.2)
    return Canvas('ledge_capR', 1.2, L_H, L_TOP, margin=0.4, per=L_PER, ss=SS, xoff=0.0)


def seg_info(U, bounds, per):
    """segment index and distance to the nearest joint for sorted joint positions (mid-frame) inside [0, per); the tile joint 0/per is implicit."""
    b = np.array([0.0] + list(bounds) + [per], np.float32)
    um = np.mod(U, per)
    idx = np.clip(np.searchsorted(b, um, side='right') - 1, 0, len(b) - 2)
    dj = np.minimum(um - b[idx], b[idx + 1] - um)
    return idx, dj


def build_ledge(kind, vi):
    cv = ledge_canvas(kind, vi)
    U, Z = cv.U, cv.Z
    fl = Fld(cv, vi, per=L_PER, seam=0.5, blend=0.4)
    side = {'mid': 0, 'capL': -1, 'capR': 1}[kind]
    if side < 0:
        pe_u = -1.2 + L_PE
        e_f = pe_u - 0.26
    elif side > 0:
        pe_u = 0.9
        e_f = pe_u + 0.26
    else:
        pe_u = e_f = None

    def inside(e, inset=0.0):
        return (U - (e + inset)) if side < 0 else ((e - inset) - U)

    def lim(d, e, inset=0.0):
        return np.minimum(d, inside(e, inset)) if side else d
    L = Layers(U.shape, PAL['wet'])
    n_w = fl.n(0.55, 0.035, 301, 3)
    n_w2 = fl.n(0.14, 0.02, 303, 3)
    blot = fl.n(0.3, 0.25, 305, 3)
    fine = fl.n(0.03, 0.03, 307, 2)
    zs_ = np.zeros(U.shape, np.float32)
    # -- back plane -------------------------------------------------------------------------------------------------------------
    bk = rgb_lerp(H('#2a3f4a'), H('#0f1c24'), ss(-0.25, -0.95, Z)) * (0.8 + 0.4 * fine)[..., None]
    L.comp(lim(np.minimum(Z + 0.94, 0.0 - Z), pe_u, 0.06), np.full(U.shape, -0.03, np.float32), bk, 0.85)
    # -- keel stringer with barnacles ----------------------------------------------------------------------------------------------
    kb = -0.97 - 0.04 * fl.n(0.7, 0.5, 311, 3)
    dk = lim(np.minimum(Z - kb, -0.77 - Z), pe_u, 0.0)
    kc = rgb_lerp(H('#6a4c3a'), H('#2d4443'), 0.45 + 0.5 * blot) * (0.7 + 0.5 * n_w)[..., None]
    kc = rgb_lerp(kc, H('#2a8f8b'), ss(0.52, 0.78, fl.n(0.2, 0.15, 313, 3)) * 0.6)
    L.comp(dk, 0.065 * rnd_round(dk, 0.05) + 0.02 + 0.012 * (n_w2 - 0.5), kc, 0.55)
    # -- joist ends: square timbers on a 0.8 m pitch ------------------------------------------------------------------------------------
    jk = np.floor(U / 0.8 + 1e-6).astype(np.int64)
    jx = U - (jk * 0.8 + 0.4)
    jr = hash01(jk % 5 + 3, 7)
    jz = -0.585 + (jr - 0.5) * 0.05
    dj = np.minimum(0.14 + 0.015 * jr - np.abs(jx), 0.17 - np.abs(Z - jz))
    dj = lim(dj, pe_u, 0.14)
    ej = rnd_round(dj, 0.03)
    rr = np.sqrt(jx ** 2 + ((Z - jz) / 1.1) ** 2)
    rings = np.sin(rr * 2 * np.pi / 0.034 + fbm(U, Z, 0.05, 0.05, 321, 2, per=L_PER) * 3.5) * 0.5 + 0.5
    jc = rgb_lerp(H('#8a5a34'), H('#e0ad74'), rings * 0.75 + 0.1)
    jc = rgb_lerp(jc, H('#2c2020'), ss(0.03, 0.0, rr) * 0.45) * (0.55 + 0.45 * ej)[..., None]
    L.comp(dj, 0.055 + 0.13 * ej + 0.006 * rings, jc, 0.75)
    # -- lower rim board ----------------------------------------------------------------------------------------------------------------
    rb_b = [1.45, 3.2] if vi == 0 else [0.9, 2.1, 3.05]
    sid, dsj = seg_info(U, rb_b, L_PER)
    rtint = hash01(sid + 10 * vi + 5, 3)
    dl = lim(np.minimum(-0.20 - Z, Z + 0.40), e_f, 0.0)
    el = rnd_round(dl, 0.03)
    grv = ss(0.0, 0.01, dsj - 0.005)
    lc = wood_color(U, Z, 0.5 * n_w + 0.5 * n_w2, 0.25, 0.55 + 0.4 * rtint, gray=0.3 * blot)
    lc = lc * (0.45 + 0.4 * el)[..., None] * (0.75 + 0.25 * grv)[..., None]
    L.comp(dl, (0.115 * el + 0.015 * (n_w - 0.5)) * (0.55 + 0.45 * grv) + 0.05, lc, 0.75)
    # -- copper strap -----------------------------------------------------------------------------------------------------------------------
    ds = lim(np.minimum(-0.155 - Z, Z + 0.325), e_f, 0.012)
    es = rnd_round(ds, 0.03)
    pat_n = fl.n(0.2, 0.12, 341, 3)
    pat = ss(0.48, 0.7, pat_n + 0.3 * (1 - es))
    cc = rgb_lerp(rgb_lerp(PAL['copper_lo'], PAL['copper'], 0.4 + 0.6 * es), rgb_lerp(PAL['patina_lo'], PAL['patina'], 0.4 + 0.6 * fine), pat)
    cc = rgb_lerp(cc, PAL['copper_hi'], ss(0.8, 1.0, es) * 0.4 * (1 - pat))
    L.comp(ds, 0.175 + 0.03 * es + 0.004 * (fine - 0.5), cc, 0.3 + 0.35 * pat, 0.95 * (1 - 0.8 * pat))
    # -- deck plank board (top) with butt joints --------------------------------------------------------------------------------------------------
    db_ = [1.25, 2.75] if vi == 0 else [1.55, 2.9]
    sid2, dsj2 = seg_info(U, db_, L_PER)
    ttint = hash01(sid2 + 20 * vi + 11, 5)
    dp = lim(np.minimum(0.0 - Z + 0.012, Z + 0.17), e_f, -0.0)
    ep = rnd_round(dp, 0.04)
    grv2 = ss(0.0, 0.012, dsj2 - 0.006)
    grain = 0.5 * fbm(U, Z * 8.0, 0.8 + 0.1 * ttint[0, 0], 0.5, 351, 3, per=L_PER) + 0.5 * n_w2
    crack = ss(0.006, 0.0, np.abs(fl.n(0.7, 0.1, 355, 3) - 0.5)) * ss(0.5, 0.6, fl.n(0.5, 0.3, 357, 2))
    pc = wood_color(U, Z, grain, 0.0, 0.2 + 0.5 * ttint, gray=0.25 + 0.3 * blot)
    pc = pc * (0.74 + 0.26 * ep)[..., None] * (0.7 + 0.3 * grv2)[..., None] * (1 - 0.55 * crack)[..., None]
    pc = rgb_lerp(pc, H('#f0cf9a'), ss(0.05, 0.0, 0.012 - Z) * 0.35)
    pc = rgb_lerp(pc, H('#2a8f8b'), ss(0.62, 0.84, fl.n(0.4, 0.2, 331, 3)) * ss(-0.05, -0.17, Z) * 0.5)
    L.comp(dp, (0.12 * ep + 0.02 * (grain - 0.5) - 0.02 * crack) * (0.5 + 0.5 * grv2) + 0.07, pc, 0.7)
    cov = np.minimum(L.cov, 0.012 - Z + 0.02)
    # butt-joint plates (copper) over the tile seam
    for sx in ((0.0, L_PER) if kind != 'mid' else (0.0, L_PER)):
        dxp = 0.12 - np.abs(U - sx)
        dzp = np.minimum(-0.155 - Z + 0.0, Z + 0.325) * 0 + np.minimum(-Z + 0.0, Z + 0.395)
        dpp = lim(np.minimum(dxp, dzp), e_f, 0.0)
        epp = rnd_round(dpp, 0.02)
        L.comp(dpp, 0.215 + 0.02 * epp, rgb_lerp(rgb_lerp(PAL['copper_lo'], PAL['copper'], 0.5 + 0.5 * epp), PAL['patina'], ss(0.5, 0.75, pat_n) * 0.5), 0.32, 0.9, cov=False)
    A = dict(cv=cv, fl=fl, H=L.H, col=L.col, rgh=L.rgh, mtl=L.mtl, emi=L.emi)
    lowb = moss_strip(A, 0.10, 0.08, 351, L_PER)
    return dict(cv=cv, fl=fl, H=A['H'], col=A['col'], rgh=A['rgh'], mtl=A['mtl'], emi=A['emi'], cov=cov, side=side, kind=kind, e_f=e_f, pe_u=pe_u,
                lowb=lowb, seam=0.5, deck_b=db_, rim_b=rb_b)


def sample_xz(F, x, z, key='H'):
    cv = F['cv']
    ix = np.clip(((np.asarray(x) - cv.xs[0]) / cv.dx).astype(int), 0, cv.nx - 1)
    iz = np.clip(((cv.zs[0] - np.asarray(z)) / cv.dx).astype(int), 0, cv.nz - 1)
    return F[key][iz, ix]


def common_hang(P_, F, cv, vi, per, zline, nt, nh, seed, hang_z=None, inb=None):
    """moss tufts above the walking line + hanging algae strands + drops."""
    def y_at(x, z, lift=0.0):
        return -(float(sample_xz(F, x, z)) + lift)
    for (x, z, sid) in scatter(cv, vi, nt, seed, (0.0, 0.0), seam=F.get('seam', 0.5), per=per):
        if inb and not inb(x, -0.02):
            continue
        r_ = prng(sid)
        L_ = r_.uniform(0.08, 0.34)
        lean = r_.uniform(-0.7, 0.7)
        c0 = PAL['moss_hi'] if r_.random() < 0.4 else (PAL['moss'] if r_.random() < 0.7 else PAL['moss_lime'])
        V, Fc = blade((x, y_at(x, -0.02, 0.05), -0.02), (math.sin(lean), math.cos(lean)), L_, r_.uniform(0.01, 0.022), bend=r_.uniform(-0.9, 0.9), taper=0.9, segs=5, fold=0.6)
        P_.add(V, Fc, col=c0, rgh=0.55, smooth=True, trn=0.55, colfn=lambda W, c0=c0: rgb_lerp(PAL['moss_lo'], c0, np.clip((W[:, 2] + 0.03) / 0.22, 0, 1)))
    if hang_z is None:
        return
    for (x, z, sid) in scatter(cv, vi, nh, seed + 2, (0.0, 0.0), seam=F.get('seam', 0.5), per=per):
        r_ = prng(sid)
        zb = float(hang_z(x))
        if inb and not inb(x, zb + 0.05):
            continue
        L_ = r_.uniform(0.12, 0.5)
        V, Fc = blade((x, y_at(x, zb + 0.03, 0.02), zb + 0.04), (r_.uniform(-0.2, 0.2), -1.0), L_, r_.uniform(0.01, 0.022), bend=r_.uniform(-0.6, 0.6), taper=0.95, segs=6, fold=0.5, y_curve=0.04)
        kel = r_.random() < 0.45
        c0 = PAL['kelp'] if kel else PAL['moss']
        P_.add(V, Fc, col=c0, rgh=0.45, smooth=True, trn=0.5, colfn=lambda W, c0=c0, zb=zb: rgb_lerp(c0, PAL['moss_dk'], np.clip((zb - W[:, 2]) / 0.6, 0, 1)))
        if r_.random() < 0.4:
            tz = zb + 0.04 - L_ * 0.95
            P_.add(*T_SPH, col=H('#d8fff4'), pos=(x, y_at(x, max(tz, -1.4), 0.035), tz), scale=r_.uniform(0.012, 0.02), rgh=0.03, smooth=True)


def build_parts_ledge(F, kind, vi):
    cv = F['cv']
    F['seam'] = 0.5
    P_ = Parts('details')
    inb = lambda x, z: bool(sample_xz(F, x, z, 'cov') > 0.02)
    y_at = lambda x, z, lift=0.0: -(float(sample_xz(F, x, z)) + lift)
    # rivets on the strap (two rows) and on butt plates
    for k in range(-1, 17):
        u = 0.125 + k * 0.25
        x = u - cv.xoff
        if x < -cv.margin or x > cv.width + cv.margin:
            continue
        for zz in (-0.205, -0.275):
            if inb(x, zz):
                P_.add(*T_DOME, col=PAL['copper'], pos=(x, y_at(x, zz, -0.004), zz), scale=(0.024, 0.016, 0.02), rgh=0.25, mtl=1.0,
                       colfn=lambda W, zz=zz: np.where((W[:, 2:3] - zz) > 0.0, PAL['copper_hi'], PAL['copper']))
    # nails at the ends of the deck boards (pairs either side of every butt joint) and on the rim board
    for jx_ in [0.0, L_PER] + list(F['deck_b']):
        for sh in (-L_PER, 0.0, L_PER):
            for off in (-0.085, 0.085):
                for zz in (-0.05, -0.12):
                    x = jx_ + sh + off - cv.xoff
                    if -cv.margin < x < cv.width + cv.margin and inb(x, zz):
                        P_.add(*T_DOME, col=H('#3b3a42'), pos=(x, y_at(x, zz, -0.004), zz), scale=(0.014, 0.012, 0.014), rgh=0.4, mtl=0.8)
    # barnacles on the keel / joists
    def zk(rng_, k, u):
        return rng_.uniform(-0.98, -0.45, k), np.ones(k)
    for (x, z, sid) in scatter(cv, vi, 22, 5, zk, seam=0.5, per=L_PER):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        for j in range(int(r_.integers(3, 8))):
            a = r_.uniform(0, 6.28)
            rr = r_.uniform(0, 0.09)
            bx, bz = x + rr * np.cos(a), z + rr * np.sin(a) * 0.6
            r0 = r_.uniform(0.016, 0.034)
            hh = r0 * r_.uniform(0.8, 1.5)
            base_c = PAL['cream']
            cols = np.where(BM[:, None] > 0, H('#2e2428'), base_c * 1.0)
            P_.add(BV, BF, col=cols, pos=(bx, y_at(bx, bz, -0.006), bz), rot=aim((r_.uniform(-0.3, 0.3), -1, r_.uniform(-0.2, 0.3))), scale=(r0, r0, hh), rgh=0.65, smooth=True)
    # hanging algae, drops, tufts
    lowb = F['lowb']
    zline = 0.0
    keel_b = lambda x: -0.97
    common_hang(P_, F, cv, vi, L_PER, zline, 36, 30, 7, hang_z=keel_b, inb=inb)
    # rope loops between joists, a barrel / cleat on top
    r_ = np.random.default_rng(6000 + vi + (0 if kind == 'mid' else 10))
    if kind == 'mid':
        if vi == 0:
            for xk in (1.0, 2.8):
                rope_tail(P_, [(xk - 0.2, y_at(xk, -0.5, 0.1), -0.5), (xk - 0.28, y_at(xk, -0.5, 0.1) - 0.0, -0.75), (xk, y_at(xk, -0.5, 0.1), -1.05),
                               (xk + 0.3, y_at(xk, -0.5, 0.1), -0.78), (xk + 0.2, y_at(xk, -0.5, 0.1), -0.5)], 0.022)
            # copper cleat on deck
            xcl = 1.55
            P_.add(*tpl_lathe([(0.0, 0.0), (0.07, 0.0), (0.065, 0.02), (0.035, 0.06), (0.045, 0.1), (0.0, 0.11)], 10), col=PAL['copper'], pos=(xcl, -0.1, 0.0),
                   scale=(1.0, 0.5, 1.5), rgh=0.3, mtl=1.0)
            P_.add(*tpl_lathe([(0.0, 0.0), (0.2, 0.0), (0.2, 0.04), (0.0, 0.05)], 12), col=PAL['wood'], pos=(xcl, -0.1, 0.0), rgh=0.8)
        else:
            xb = 1.6
            prof = [(0.0, 0.0), (0.12, 0.0), (0.15, 0.1), (0.17, 0.22), (0.15, 0.34), (0.12, 0.38), (0.0, 0.38)]
            P_.add(*tpl_lathe(prof, 14), col=PAL['wood'], pos=(xb, -0.12, 0.0), rgh=0.8,
                   colfn=lambda W: rgb_lerp(PAL['wood_lo'], PAL['wood_hi'], np.clip(0.55 + 0.25 * np.sin(W[:, 0] * 70) - 0.3 * np.clip(-(W[:, 1] + 0.12) * 5, 0, 1), 0, 1)))
            for hz in (0.07, 0.31):
                rr = 0.12 + (0.05 if hz < 0.2 else 0.0) * 0 + 0.045 * (1 - abs(hz - 0.2) / 0.2) * 0.8
                P_.add(*tpl_torus(rr, 0.014, 20, 6), col=PAL['copper'], pos=(xb, -0.12, hz), rgh=0.3, mtl=1.0)
    return P_


# ----------------------------------------------------------------------------------------------------------------------
# plank : weathered wood with rope ties (crumbling bridge segments)
# ----------------------------------------------------------------------------------------------------------------------
PK_TOP, PK_H, PK_PER = 0.45, 1.5, 3.0
PK_PE = 0.30


def plank_canvas(kind, vi):
    if kind == 'mid':
        return Canvas('plank_mid_' + 'AB'[vi], 3.0, PK_H, PK_TOP, margin=0.4, per=PK_PER, ss=SS, xoff=0.0)
    if kind == 'capL':
        return Canvas('plank_capL', 1.2, PK_H, PK_TOP, margin=0.4, per=PK_PER, ss=SS, xoff=-1.2)
    return Canvas('plank_capR', 1.2, PK_H, PK_TOP, margin=0.4, per=PK_PER, ss=SS, xoff=0.0)


def rope_band(U, Z, xc, hw, z0, z1, ph, strength=1.0):
    """vertical rope lashing: returns d (inside distance), height field, colour."""
    dx = hw - np.abs(U - xc)
    dz = np.minimum(Z - z0, z1 - Z)
    d = np.minimum(dx, dz)
    s = np.clip((U - xc) / hw, -1, 1)
    cyl = np.sqrt(np.clip(1 - s * s, 0, 1))
    phs = ((Z * 17.0 + s * 1.6 + ph) % 1.0)
    strand = np.maximum(np.sin(phs * np.pi), 0) ** 0.6
    h = 0.045 + 0.02 * cyl + 0.016 * strand
    col = rgb_lerp(PAL['rope_lo'], PAL['rope'], strand * 0.85 + 0.15) * (0.6 + 0.4 * cyl)[..., None]
    return d, h, col


def build_plank(kind, vi):
    cv = plank_canvas(kind, vi)
    U, Z = cv.U, cv.Z
    fl = Fld(cv, vi, per=PK_PER, seam=0.45, blend=0.4)
    side = {'mid': 0, 'capL': -1, 'capR': 1}[kind]
    if side < 0:
        pe_u = -1.2 + PK_PE
        e_f = pe_u - 0.22
    elif side > 0:
        pe_u = 0.9
        e_f = pe_u + 0.22
    else:
        pe_u = e_f = None

    def inside(e, inset=0.0):
        return (U - (e + inset)) if side < 0 else ((e - inset) - U)
    L = Layers(U.shape, PAL['wet'])
    gr1 = fl.n(0.9, 0.035, 501, 3)
    gr2 = fl.n(0.25, 0.02, 503, 3)
    blot = fl.n(0.35, 0.25, 505, 3)
    fine = fl.n(0.03, 0.03, 507, 2)
    # bearer beam (lower) ---------------------------------------------------------------------------------------------------
    d_t, d_b = -0.325 - Z, Z + 0.62 - 0.0
    db_ = np.minimum(d_t * -1 + 0.0, 0)  # placeholder (unused)
    dbm = np.minimum(Z + 0.60, -0.31 - Z)
    if side:
        dbm = np.minimum(dbm, inside(e_f, 0.10))
    eb = rnd_round(dbm, 0.045)
    bc = wood_color(U, Z, 0.6 * gr1 + 0.4 * gr2, ss(-0.3, -0.62, Z) * 0.7, 0.5 + 0.3 * blot, gray=0.25)
    bc = bc * (0.55 + 0.35 * eb)[..., None] * 0.9
    bc = rgb_lerp(bc, H('#2a8f8b'), ss(0.6, 0.82, fl.n(0.3, 0.2, 511, 3)) * 0.5 * ss(-0.35, -0.6, Z))
    L.comp(dbm, 0.045 + 0.10 * eb + 0.02 * (gr2 - 0.5), bc, 0.65)
    # deck plank (upper) with a butt joint at the seam ----------------------------------------------------------------------
    dpt = np.minimum(0.012 - Z, Z + 0.285)
    if side:
        dpt = np.minimum(dpt, inside(e_f))
    seam_d = np.abs(np.mod(U + PK_PER / 2, PK_PER) - PK_PER / 2)
    jg = ss(0.0, 0.016, seam_d - 0.008)
    ep = rnd_round(dpt, 0.05)
    crack = ss(0.006, 0.0, np.abs(fl.n(0.8, 0.12, 515, 3) - 0.5)) * ss(0.45, 0.55, fl.n(0.5, 0.3, 517, 2))
    hp = (0.13 * ep + 0.02 * (gr1 - 0.5) + 0.005 * (fine - 0.5)) * (0.5 + 0.5 * jg) + 0.06 - 0.02 * crack
    pcol = wood_color(U, Z, 0.55 * gr1 + 0.45 * gr2, ss(-0.15, -0.3, Z) * 0.3, 0.3 + 0.5 * blot, gray=0.2 + 0.4 * blot)
    pcol = pcol * (0.80 + 0.2 * ep)[..., None] * (0.7 + 0.3 * jg)[..., None] * (1 - 0.5 * crack)[..., None]
    pcol = rgb_lerp(pcol, H('#e6bf8c'), ss(0.04, 0.0, 0.012 - Z) * 0.3)
    L.comp(dpt, hp, pcol, 0.7)
    # rope tie across the seam (shared) + a variant tie ----------------------------------------------------------------------
    ties = [(0.0, 0.0), (PK_PER, 0.0)]
    if kind == 'mid':
        ties += [(1.45 if vi == 0 else 1.15, 0.37), (2.3 if vi == 1 else 9.0, 0.71)]
    else:
        ties += [((-0.9 + 0.36) if side < 0 else 0.9 - 0.36, 0.37)] if side else []
    for xc, ph in ties:
        dtie, h_t, c_t = rope_band(U, Z, xc, 0.075, -0.665, 0.05, ph)
        if side:
            dtie = np.minimum(dtie, inside(e_f, 0.02))
        L.comp(dtie, h_t + 0.13, c_t, 0.85)
    # iron strap + nails (variant B) -------------------------------------------------------------------------------------------
    cov = L.cov
    cov = np.minimum(cov, 0.012 - Z + 0.02)
    # moss strip on the top edge
    A = dict(cv=cv, fl=fl, H=L.H, col=L.col, rgh=L.rgh, mtl=L.mtl, emi=L.emi)
    lowb = moss_strip(A, 0.10, 0.07, 541, PK_PER)
    return dict(cv=cv, fl=fl, H=A['H'], col=A['col'], rgh=A['rgh'], mtl=A['mtl'], emi=A['emi'], cov=cov, side=side, kind=kind, e_f=e_f, pe_u=pe_u,
                ties=ties, seam=0.45, lowb=lowb)


def build_parts_plank(F, kind, vi):
    cv = F['cv']
    F['seam'] = 0.45
    P_ = Parts('details')
    inb = lambda x, z: bool(sample_xz(F, x, z, 'cov') > 0.02)
    y_at = lambda x, z, lift=0.0: -(float(sample_xz(F, x, z)) + lift)
    # nails
    for k in range(-1, 10):
        for zz in (-0.08, -0.52):
            x = (0.35 + 0.33 * k) - cv.xoff
            if -cv.margin < x < cv.width + cv.margin and inb(x, zz):
                P_.add(*T_DOME, col=H('#3b3a42'), pos=(x, y_at(x, zz, -0.003), zz), scale=(0.015, 0.012, 0.015), rgh=0.4, mtl=0.8)
    # rope knots + tails at every tie
    for xc, ph in F['ties']:
        x = xc - cv.xoff
        if not (-cv.margin < x < cv.width + cv.margin) or not inb(x, -0.3):
            continue
        r_ = prng(int(abs(xc) * 1000) + 77)
        zk_ = -0.62
        P_.add(*T_SPH, col=PAL['rope'], pos=(x, y_at(x, zk_, 0.0) - 0.02, zk_), scale=(0.07, 0.04, 0.05), rgh=0.85)
        for sgn in (-1, 1):
            rope_tail(P_, [(x + sgn * 0.03, y_at(x, zk_, 0.0) - 0.04, zk_ - 0.02), (x + sgn * 0.07, y_at(x, zk_, 0.0) - 0.05, zk_ - 0.08),
                           (x + sgn * (0.06 + r_.uniform(0, 0.05)), y_at(x, zk_, 0.0) - 0.06, zk_ - 0.17 - r_.uniform(0, 0.05))], 0.014)
    # barnacles under the beam
    def zk(rng_, k, u):
        return rng_.uniform(-0.6, -0.36, k), np.ones(k)
    for (x, z, sid) in scatter(cv, vi, 12, 5, zk, seam=0.45, per=PK_PER):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        for j in range(int(r_.integers(3, 7))):
            a = r_.uniform(0, 6.28)
            rr = r_.uniform(0, 0.08)
            bx, bz = x + rr * np.cos(a), z + rr * np.sin(a) * 0.5
            r0 = r_.uniform(0.014, 0.03)
            hh = r0 * r_.uniform(0.8, 1.4)
            cols = np.where(BM[:, None] > 0, H('#2e2428'), PAL['cream'] * 1.0)
            P_.add(BV, BF, col=cols, pos=(bx, y_at(bx, bz, -0.006), bz), rot=aim((r_.uniform(-0.3, 0.3), -1, r_.uniform(-0.2, 0.3))), scale=(r0, r0, hh), rgh=0.65, smooth=True)
    common_hang(P_, F, cv, vi, PK_PER, 0.0, 26, 18, 9, hang_z=lambda x: -0.62, inb=inb)
    return P_



# ----------------------------------------------------------------------------------------------------------------------
# rendering
# ----------------------------------------------------------------------------------------------------------------------
LIGHT = dict(key_dir=(0.78, 0.5, -0.5), key_col=H('#ffd6a0'), key_energy=5.0, key_angle=5.0,
             rim_dir=(-0.35, -0.65, -0.45), rim_col=H('#8fe0ff'), rim_energy=2.2,
             fill_dir=(-0.3, 0.8, -0.2), fill_col=H('#6fc2c8'), fill_energy=0.0,
             w_top=H('#ffc99a'), w_mid=H('#7fc0c2'), w_bot=H('#173f4a'), w_strength=1.15)
GRADE = dict(lift=(0.98, 1.0, 1.04), gamma=(1.0, 1.0, 1.0), gain=(1.04, 1.02, 0.98), sat=1.08, contrast=0.06)


def make_ground(kind, vi):
    reset_scene()
    t0 = time.time()
    F = build_ground(kind, vi)
    cv = F['cv']
    mat = surface_material('Surf', grain=0.35, grain_scale=300.0)
    H_ = F['H'].astype(np.float32)
    field_mesh('terrain', cv, H_, to_lin(np.clip(F['col'], 0, 1)), pack_attrs(H_, F['rgh'], F['mtl'], F['emi']), F['cov'].astype(np.float32), mat)
    print(' fields', round(time.time() - t0, 1), flush=True)
    parts = build_parts_ground(F, kind, vi)
    parts.build(mat)
    print(' parts', round(time.time() - t0, 1), flush=True)
    pic = render_canvas(cv, cv.name, LIGHT, GRADE, samples=64, kuwa=3, kuwa_mix=0.75, quick=QUICK)
    return cv, pic


def make_generic(build_fn, parts_fn, kind, vi, name_cb=None):
    reset_scene()
    t0 = time.time()
    F = build_fn(kind, vi)
    cv = F['cv']
    mat = surface_material('Surf', grain=0.35, grain_scale=300.0)
    H_ = F['H'].astype(np.float32)
    field_mesh('terrain', cv, H_, to_lin(np.clip(F['col'], 0, 1)), pack_attrs(H_, F['rgh'], F['mtl'], F['emi']), F['cov'].astype(np.float32), mat)
    parts = parts_fn(F, kind, vi)
    parts.build(mat)
    print(' built', round(time.time() - t0, 1), flush=True)
    pic = render_canvas(cv, cv.name, LIGHT, GRADE, samples=64, kuwa=3, kuwa_mix=0.75, quick=QUICK)
    return cv, pic


def make_piece(kind, sub, v):
    vi = ('ABC'.index(v) if v else {'capL': 3, 'capR': 4}[sub])
    if kind == 'ground':
        return make_ground(sub, vi) if 'make_ground' in globals() else make_generic(build_ground, build_parts_ground, sub, vi)
    if kind == 'ledge':
        return make_generic(build_ledge, build_parts_ledge, sub, vi)
    return make_generic(build_plank, build_parts_plank, sub, vi)


def main():
    global SS, QUICK, TAG
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    QUICK = '--quick' in args
    TAG = ''.join(a[6:] for a in args if a.startswith('--tag='))
    TAG = ('_' + TAG) if TAG else ''
    if '--ss1' in args:
        SS = 1
    final = '--final' in args
    sel = [a for a in args if not a.startswith('--')] or (['all'] if final else ['ground_mid_A'])
    run_pieces(THEME, make_piece, dict(ground=dict(mid=(8.0, G_H, G_TOP), cap=(1.6, G_H, G_TOP, PE)), ledge=dict(mid=(4.0, L_H, L_TOP), cap=(1.2, L_H, L_TOP, L_PE)), plank=dict(mid=(3.0, PK_H, PK_TOP), cap=(1.2, PK_H, PK_TOP, PK_PE))), sel, final, TAG)


if __name__ == '__main__':
    main()
