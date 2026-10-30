"""tr_orage.py - TERRAIN PICTURES of the theme `orage` (indigo night, glass crystals, aurora).

Ground : fractured night-blue basalt / slate slabs (warped Voronoi columns, bevelled, strata, pits) whose joints glow with cold
         light, icy veins, a pale frosty lip with icicles and growing faceted glass crystals (glass BSDF + emissive cores that light
         the stone around them), the rock sinking into a deep indigo base with a violet geode glow.
         A: a geode cave with amethyst + cyan crystals.  B: a frozen waterfall.  C: carved constellation glyph band.
Ledge  : floating slab of stone and glass: frost cap, glowing glass seam, rocky belly with a glowing crystal underside, drifting pebbles.
Plank  : glass-and-metal bridge segment: pewter frame, rivets, inset glowing glass panels, hanging crystals.
Run:  tools/blender/run.sh tools/blender/tr_orage.py -- [piece ...] [--quick] [--ss1] [--tag=x]
"""
import sys
import os
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tr_common2 import *   # noqa: E402,F401

THEME = 'orage'
PER = 8.0
H = hx

PAL = {
    'slate': [H('#2c3a6a'), H('#3a3f7a'), H('#25406a'), H('#34457e'), H('#2e3468'), H('#2a4a72'), H('#40407e')],
    'slate_hi': H('#7c96d2'), 'slate_dk': H('#141a35'), 'abyss': H('#0a0e22'),
    'frost': H('#f2fbff'), 'frost2': H('#cdebf7'), 'frost3': H('#8fc4e0'), 'ice': H('#6fc0e8'),
    'cyan': H('#79f0ff'), 'cyan_dk': H('#1fa7d6'), 'violet': H('#a082ff'), 'violet_dk': H('#4d2f9e'), 'magenta': H('#ff7be0'),
    'teal': H('#4cffd2'), 'gold': H('#ffd98a'),
    'pewter': H('#59647f'), 'pewter_hi': H('#a6b4d6'), 'pewter_dk': H('#262d44'), 'iron': H('#323a55'),
}
SS = 2
QUICK = False
TAG = ''

G_TOP, G_H = 0.55, 9.5
PE = 0.35


def PE_R():
    return 1.6 - PE


def ground_canvas(kind, vi):
    if kind == 'mid':
        return Canvas('ground_mid_' + 'ABC'[vi], 8.0, G_H, G_TOP, margin=0.5, per=PER, ss=SS, xoff=0.0)
    if kind == 'capL':
        return Canvas('ground_capL', 1.6, G_H, G_TOP, margin=0.5, per=PER, ss=SS, xoff=-1.6)
    return Canvas('ground_capR', 1.6, G_H, G_TOP, margin=0.5, per=PER, ss=SS, xoff=0.0)


def put(A, sl, m, h=None, col=None, rgh=None, mtl=None, emi=None):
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


def crop(cv, x0, x1, z0, z1):
    ix0 = int(np.clip((x0 - cv.xoff - cv.xs[0]) / cv.dx, 0, cv.nx - 1))
    ix1 = int(np.clip((x1 - cv.xoff - cv.xs[0]) / cv.dx + 1, 1, cv.nx))
    iz0 = int(np.clip((cv.zs[0] - z0) / cv.dx, 0, cv.nz - 1))
    iz1 = int(np.clip((cv.zs[0] - z1) / cv.dx + 1, 1, cv.nz))
    return slice(iz0, iz1), slice(ix0, ix1)


def rnd_round(d, w):
    return 1 - (1 - np.clip(d / w, 0, 1)) ** 2


R = lambda t: np.sqrt(np.clip(1 - (1 - np.clip(t, 0, 1)) ** 2, 0, 1))


# ----------------------------------------------------------------------------------------------------------------------
# crystals
# ----------------------------------------------------------------------------------------------------------------------
def crystal_tpl(rng, sides=6, tip=0.30, taper=0.92, jitter=0.10, shoulder=0.70):
    """hexagonal-ish prism with a pointed termination: unit length along +Z, base radius 1.  Unwelded (one vertex set per face) so every
    facet can carry its own shade.  Returns V, F, N (per-vertex face normal, local)."""
    jit = 1 + rng.uniform(-jitter, jitter, sides)
    rings = [(0.0, 1.0), (shoulder * (1 - tip), taper), (1 - tip, taper * 0.96), (1.0, 0.0)]
    pts = []
    for z, r in rings:
        if r == 0.0:
            pts.append([(0, 0, z)])
            continue
        pts.append([(r * jit[s] * math.cos(2 * math.pi * s / sides), r * jit[s] * math.sin(2 * math.pi * s / sides), z) for s in range(sides)])
    faces = []
    for i in range(2):
        for s in range(sides):
            s2 = (s + 1) % sides
            faces.append([pts[i][s], pts[i][s2], pts[i + 1][s2], pts[i + 1][s]])
    for s in range(sides):
        faces.append([pts[2][s], pts[2][(s + 1) % sides], pts[3][0]])
    faces.append([pts[0][k] for k in range(sides - 1, -1, -1)])
    V, F, N = [], [], []
    for f in faces:
        a = np.array(f, np.float32)
        n = np.cross(a[1] - a[0], a[2] - a[0])
        n = n / max(np.linalg.norm(n), 1e-6)
        base = len(V)
        V.extend(f)
        N.extend([n] * len(f))
        F.append(tuple(range(base, base + len(f))))
    return np.array(V, np.float32), F, np.array(N, np.float32)


KEY_L = np.array([-0.55, -0.55, 0.65], np.float32)
KEY_L /= np.linalg.norm(KEY_L)


def add_crystal(PG, PC, base, direction, length, radius, rng, pal, core=True, emi_core=3.4, glass_emi=0.22, sides=None):
    sides = sides or int(rng.choice([5, 6, 6, 6, 7]))
    V, F, N = crystal_tpl(rng, sides, tip=rng.uniform(0.2, 0.36), taper=rng.uniform(0.82, 0.97))
    rot = aim(direction)
    c_out, c_in = pal
    Nw = N @ rot.T
    # per-facet shade: key light + random facet brightness + a bright rim on the faces looking along the camera axis
    fid = np.zeros(len(V), np.int32)
    k = 0
    for f in F:
        fid[list(f)] = k
        k += 1
    rf = rng.uniform(0.86, 1.14, k)[fid]
    lam = np.clip(Nw @ KEY_L, 0, 1)
    shade = (0.50 + 0.80 * lam) * rf
    shade = shade[:, None]
    col = np.clip(np.asarray(c_out)[None, :] * shade + np.asarray(c_in)[None, :] * np.clip(shade - 1.0, 0, 1) * 0.9, 0, 1)
    PG.add(V, F, col=col, pos=base, rot=rot, scale=(radius, radius, length), smooth=False, rgh=0.04, emi=glass_emi)
    if core:
        PC.add(V, F, col=c_in, pos=np.asarray(base) + np.asarray(direction) / np.linalg.norm(direction) * length * 0.05, rot=rot,
               scale=(radius * 0.34, radius * 0.34, length * 0.78), smooth=False, rgh=0.3, emi=emi_core)


CRY_PALS = [
    (H('#3fd8ff'), H('#c4fbff')),      # cyan
    (H('#9a62ff'), H('#e6d6ff')),      # violet
    (H('#30f0b4'), H('#c8fff0')),      # teal
    (H('#ff5ed0'), H('#ffd2f6')),      # magenta (rare)
    (H('#4f8cff'), H('#cfe2ff')),      # blue
]


def pick_pal(rng, weights=(0.38, 0.28, 0.14, 0.06, 0.14)):
    return CRY_PALS[int(rng.choice(len(CRY_PALS), p=np.array(weights) / sum(weights)))]


def cluster(PG, PC, base, rng, n, spread=0.9, size=1.0, up=(0, 0, 1), pal=None, lean=0.55, sizes=(0.12, 0.42), maxlen=9.0):
    """a cluster of crystals growing from base (x, y, z) roughly along `up` (rotated by lean).  size scales lengths."""
    pal = pal or pick_pal(rng)
    for i in range(n):
        a = rng.normal(0.0, lean * 0.55)
        d = np.array([math.sin(a) * spread, 0.0, math.cos(a)], np.float32)
        d = d + np.asarray(up, np.float32) * 0.0
        d[1] = -abs(rng.uniform(0.2, 0.6))                    # tilt toward the camera so the prism faces show
        d /= np.linalg.norm(d)
        L_ = min(maxlen, rng.uniform(*sizes) * size * (1.0 if i else 1.45))
        r_ = L_ * rng.uniform(0.13, 0.20)
        off = np.array([rng.uniform(-0.05, 0.05) * size, 0, 0], np.float32)
        add_crystal(PG, PC, np.asarray(base, np.float32) + off, d, L_, r_, rng, pal if rng.random() < 0.8 else pick_pal(rng))


# ----------------------------------------------------------------------------------------------------------------------
# ground
# ----------------------------------------------------------------------------------------------------------------------
def build_ground(kind, vi):
    t0 = time.time()
    cv = ground_canvas(kind, vi)
    U, Z = cv.U, cv.Z
    fl = Fld(cv, vi)
    nz, nx = U.shape
    side = {'mid': 0, 'capL': -1, 'capR': 1}[kind]
    vseed = 7000 + vi * 131
    # -- slabs: warped stretched Voronoi ---------------------------------------------------------------------------------------
    Uq, Zq = warp(U, Z, 0.10, 0.9, 1.1, 211, PER)
    sh1 = seam_cols(0.60, PER, 0.85)
    f1, f2, rid, ox, oz = worley_vec(Uq, Zq, 0.60, 41, PER, 0.9, 2.3, sh1, vseed + 1)
    e = (f2 - f1) * 0.5
    JW = 0.010
    de = e - JW
    bev = 0.05 + 0.04 * rid
    ee = np.where(de > 0, 1 - (1 - np.clip(de / bev, 0, 1)) ** 2.0, 0.0)
    # second (finer) fracture network inside the slabs
    sh2 = seam_cols(0.28, PER, 0.85)
    g1, g2, gid, gox, goz = worley_vec(Uq, Zq, 0.28, 51, PER, 0.95, 1.6, sh2, vseed + 2)
    ge = (g2 - g1) * 0.5
    sub = ss(0.006, 0.020, ge - 0.004) * (0.7 + 0.3 * ss(0.35, 0.8, rid))
    print('  slabs', round(time.time() - t0, 1), flush=True)
    depth = ss(-0.3, -7.8, Z)
    wear = fl.n(0.16, 0.16, 5, 3)
    fine = fl.n(0.035, 0.035, 8, 2)
    strata = np.sin((Zq * 11.0 + 3.0 * fl.n(0.8, 0.5, 9, 2)) * 1.0) * 0.5 + 0.5
    tilt = (ox * (rid - 0.5) * 0.12 + oz * (rid * 7 % 1 - 0.5) * 0.10)
    h0 = 0.075 + 0.06 * rid
    dome = np.clip(1 - (f1 / 0.45) ** 2, 0, 1)
    pf1, pf2, pid = worley(U, Z, 0.10, 61, PER)
    pit = (pid > 0.62) * ss(0.022, 0.0, pf1)
    flake = 0.010 * strata * ss(0.5, 0.9, gid)
    hb = (h0 + 0.03 * dome + tilt + 0.014 * (wear - 0.5) + 0.008 * (fine - 0.5) + flake - 0.012 * pit) * ee
    hb = hb + 0.012 * sub * ee * (gid - 0.5)                                 # sub-facets lean differently
    hb = np.where(de > 0, hb - 0.010 * (1 - sub) * ee, 0.0 + 0.004 * (fine - 0.5))
    # -- stone colour ---------------------------------------------------------------------------------------------------------------
    base = pick_cols(PAL['slate'], rid)
    base = rgb_lerp(base, ramp([(0, H('#3a4a82')), (0.35, H('#2a3562')), (0.7, H('#1b2347')), (1.0, H('#0e1330'))], depth), 0.55)
    mott = fl.n(0.30, 0.24, 41, 3)
    cc = base * (0.80 + 0.40 * mott)[..., None] * (0.86 + 0.28 * strata * 0.6 + 0.1 * (fine - 0.5))[..., None]
    cc = cc * (1 - 0.30 * pit)[..., None]
    edge_hi = np.clip(1 - de / 0.022, 0, 1) * (de > 0)
    cc = cc + (PAL['slate_hi'] - cc) * (edge_hi * 0.30 * (1 - depth))[..., None]
    # frost rime: gathers along the TOP edge of every slab (oz > 0 = above the slab centre) and thins out with depth
    topness = ss(0.18, 0.55, oz / 0.69 + 0.15 * (fl.n(0.2, 0.1, 71, 3) - 0.5))
    rime = topness * (1 - ss(-0.4, -4.2, Z)) * ss(0.35, 0.7, fl.n(0.3, 0.3, 73, 3) + 0.3) * ss(0.0, 0.025, de)
    cc = rgb_lerp(cc, PAL['frost3'], rime * 0.55)
    cc = rgb_lerp(cc, PAL['frost2'], ss(0.5, 1.0, rime) * 0.5)
    # hoarfrost veins: thin branching ridged lines
    vein_n = ridged(Uq, Zq, 0.7, 0.6, 81, 4, PER)
    vein = ss(0.965, 0.99, vein_n) * ss(-1.2, -2.6, Z) * 0.85 * ss(0.0, 0.02, de)
    cc = rgb_lerp(cc, PAL['frost2'], vein * 0.55)
    # mica glints
    mic = ss(0.965, 0.995, fl.n(0.025, 0.025, 75, 2))
    cc = cc + (H('#cfe6ff') - cc) * (mic * 0.5)[..., None]
    cc = rgb_lerp(cc, base * 0.45, (1 - ss(0.0, 0.02, ge - 0.0)) * 0.5 * (de > 0))     # sub-joint darkening
    dap = 0.80 + 0.40 * fl.n(2.4, 2.0, 77, 3)
    cc = cc * dap[..., None]
    # joints: dark groove with cold glow that grows with depth and with the local noise
    gl_n = fl.n(0.5, 0.7, 91, 3)
    glow_amt = np.clip(0.10 + 0.9 * ss(0.30, 0.74, gl_n), 0, 1) * (0.25 + 0.75 * ss(-0.6, -4.5, Z))
    glow_col = rgb_lerp(PAL['cyan_dk'], PAL['cyan'], np.clip(gl_n * 1.4, 0, 1))
    glow_col = rgb_lerp(glow_col, PAL['violet'], ss(-3.5, -7.5, Z) * 0.8 * fl.n(0.8, 0.8, 93, 2))
    jmask = np.clip(1 - e / (JW * 1.2), 0, 1) ** 0.6
    groove_col = rgb_lerp(PAL['abyss'] * 1.2, glow_col, glow_amt * 0.95)
    col = rgb_lerp(cc, groove_col, jmask)
    emi = jmask * glow_amt * 2.4
    # soft light spill from the joints on to the slab edges
    spill = ss(0.07, 0.0, de) * (de > 0) * glow_amt
    col = rgb_lerp(col, glow_col, spill * 0.35)
    emi = emi + spill * 0.12
    # hairline cracks across slab faces (also glowing)
    ck = np.abs(fl.n(0.85, 0.7, 101, 4) - 0.5)
    crack = ss(0.008, 0.0, ck) * (rid > 0.45) * ss(0.0, 0.03, de) * ss(-0.7, -1.5, Z)
    col = rgb_lerp(col, glow_col * 1.1, crack)
    emi = emi + crack * glow_amt * 1.6
    H_ = hb.copy()
    H_ = H_ - 0.012 * crack
    rgh = 0.70 - 0.30 * vein - 0.30 * rime + 0.0 * fine
    mtl = np.zeros_like(Z)
    print('  stone', round(time.time() - t0, 1), flush=True)
    # -- deep base: amethyst druse patches (faceted violet crystal beds) ----------------------------------------------------------
    deep = ss(-4.8, -6.6, Z)
    dn = fl.n(0.9, 0.7, 111, 4)
    patch = ss(0.80, 0.84, dn) * deep * 0.0
    d1, d2, did, dox, doz = worley_vec(Uq, Zq, 0.095, 113, PER, 0.95, 1.0, seam_cols(0.095, PER, 0.85), vseed + 5)
    dfac = ss(0.0, 0.025, d2 - d1)
    pk = np.clip(1 - d1 / 0.062, 0, 1)                                      # pyramid profile of each crystal tip
    h_dr = 0.03 + (0.03 + 0.07 * did) * pk ** 0.8
    # facet shading: the side of the pyramid facing the light (upper left) is bright
    facing = np.clip(0.5 + (-dox * 0.7 + doz * 0.9) / 0.062 * 0.5, 0, 1)
    shade_d = np.clip(0.25 + 0.55 * did + 0.5 * facing * pk, 0, 1.2)
    dr_col = rgb_lerp(PAL['violet_dk'], PAL['violet'], np.clip(shade_d, 0, 1))
    dr_col = rgb_lerp(dr_col, H('#f0e6ff'), ss(0.85, 1.15, shade_d) * 0.6)
    dr_col = rgb_lerp(dr_col, H('#2a1a66'), (1 - dfac) * 0.6)
    H_ = H_ + (h_dr - H_) * patch * 0.9
    col = rgb_lerp(col, dr_col, patch * 0.95)
    emi = emi * (1 - patch) + patch * (0.18 + 0.7 * did * pk)
    rgh = rgh * (1 - patch) + 0.12 * patch
    ore = patch
    col = rgb_lerp(col, PAL['abyss'], ss(-6.2, -9.0, Z) * 0.65)
    emi = emi * (1 - 0.30 * ss(-7.5, -9.0, Z))
    # -- variant features ----------------------------------------------------------------------------------------------------------------
    A = dict(cv=cv, fl=fl, H=np.array(H_, np.float32), col=np.array(col, np.float32), rgh=np.array(rgh, np.float32), mtl=np.array(mtl, np.float32),
             emi=np.array(emi, np.float32), kind=kind, vi=vi)
    if kind == 'mid':
        [feat_A, feat_B, feat_C][vi](A)
    H_, col, rgh, mtl, emi = A['H'], A['col'], A['rgh'], A['mtl'], A['emi']
    print('  features', round(time.time() - t0, 1), flush=True)
    # -- frost lip -------------------------------------------------------------------------------------------------------------------------
    xs = cv.xs + cv.xoff
    w1 = np.abs(np.mod(xs + 4, 8) - 4)
    w1 = ss(0.8, 1.5, w1)

    def n1(cx, seed, oct=2):
        a = fbm(xs, np.zeros_like(xs), cx, 1.0, seed, oct, per=PER)
        b = fbm(xs, np.zeros_like(xs), cx, 1.0, seed + 1000 * (vi + 1), oct, per=PER)
        return a + (b - a) * w1

    rs = np.random.default_rng(601)
    rv = np.random.default_rng(602 + vi)
    dpos = np.concatenate([rs.uniform(-0.8, 0.8, 3), rv.uniform(0.8, 7.2, 14)])
    ddep = np.concatenate([rs.uniform(0.15, 0.6, 3), rv.uniform(0.15, 0.9, 14)])
    dwid = np.concatenate([rs.uniform(0.06, 0.13, 3), rv.uniform(0.05, 0.14, 14)])
    base_thick = 0.20 + 0.10 * n1(1.3, 21) + 0.05 * n1(0.30, 22)
    zt1 = 0.014 + 0.026 * n1(0.45, 23, 2) - 0.012
    LT = np.broadcast_to(zt1[None, :], Z.shape)
    sdf_lip, zb1 = lip_field(cv, cv.xs + cv.xoff, PER, base_thick, list(zip(dpos, dwid, ddep)), 0.0)
    db = sdf_lip
    dtp = (LT - Z)
    R = lambda t: np.sqrt(np.clip(1 - (1 - np.clip(t, 0, 1)) ** 2, 0, 1))
    inlip = ss(-0.004, 0.006, db) * ss(-0.004, 0.006, dtp)
    mc1, mc2, mid_ = worley(U, Z, 0.17, 151, PER)
    clump = np.clip(1 - mc1 / 0.10, 0, 1) ** 0.7
    fuzz = fl.n(0.03, 0.03, 153, 2)
    hl = 0.22 * R(db / 0.18) * R(dtp / 0.10) + 0.035 * clump + 0.008 * (fuzz - 0.5)
    lcol = ramp([(0.0, PAL['frost3']), (0.35, PAL['frost2']), (0.7, PAL['frost']), (1.0, H('#ffffff'))],
                np.clip(0.30 + 0.45 * clump + 0.2 * (fuzz - 0.5) + 0.35 * R(dtp / 0.12), 0, 1))
    lcol = rgb_lerp(lcol, PAL['ice'], (1 - R(db / 0.15)) * 0.55)
    lcol = rgb_lerp(lcol, PAL['cyan'], ss(0.8, 0.95, mid_) * 0.25)
    H_ = np.where(inlip > 0.5, 0.045 + hl, H_)
    col = rgb_lerp(col, lcol, inlip)
    rgh = np.where(inlip > 0.5, 0.18 + 0.2 * clump, rgh)
    mtl = np.where(inlip > 0.5, 0.0, mtl)
    emi = np.where(inlip > 0.5, 0.06 + 0.10 * R(db / 0.2) * (1 - R(dtp / 0.1)), emi)
    trn = np.where(inlip > 0.5, 0.30 * (1 - R(db / 0.14)) * (1 - 0.6 * R(dtp / 0.12)), 0.0)
    # snow/frost drifts on the slab tops
    top_edge = ss(0.0, 0.2, 1 - np.clip(-Z / 3.0, 0, 1)) * 0.0
    print('  lip', round(time.time() - t0, 1), flush=True)
    # -- coverage ----------------------------------------------------------------------------------------------------------------------------
    cov = np.full(Z.shape, 5.0, np.float32)
    cov = np.minimum(cov, LT - Z + 0.02)
    # ragged bottom: stalactite teeth + noise
    zbot = -8.80 + 0.30 * fl.n(0.7, 0.5, 171, 3)
    tooth = np.abs(np.mod(U * 1.0 + 0.37 * fl.n(0.6, 0.6, 173, 2) * 4, 0.46) / 0.46 - 0.5) * 2
    zbot = zbot + 0.18 * (1 - tooth) ** 1.5 * ss(0.4, 0.7, fl.n(0.9, 1.0, 175, 2))
    cov = np.minimum(cov, Z - zbot)
    end_u = None
    if side:
        # cliff end: irregular indent by height, rounded frost bulb on top
        zz = cv.zs
        ind = 0.04 * np.sin(zz * 3.1) + 0.14 * ss(-0.5, -6.0, zz) + 0.07 * (fbm(zz[:, None] * 0 + 0.0, zz[:, None], 1.0, 0.45, 181, 3)[:, 0] - 0.5)
        ind = ind.astype(np.float32)[:, None]
        pe = (-1.6 + PE) if side < 0 else PE_R()
        eu = pe + ind * (1 if side < 0 else -1)
        cov_end = (U - eu) if side < 0 else (eu - U)
        zc = -0.22
        g = np.sqrt(np.clip(1 - ((Z - zc) / 0.34) ** 2, 0, 1))
        lip_lim = pe + side * 0.34 * g
        lip_cov = (U - lip_lim) if side < 0 else (lip_lim - U)
        lip_cov = np.where(Z > zc - 0.34, lip_cov, -1.0)
        lip_cov = np.minimum(lip_cov, (LT - Z + 0.02))
        cov = np.minimum(cov, np.maximum(cov_end, lip_cov))
        endrel = (U - lip_lim) if side < 0 else (lip_lim - U)
        round_end = R(endrel / 0.25)
        H_ = np.where(inlip > 0.5, 0.045 + hl * (0.35 + 0.65 * round_end), H_)
        # rounded stone end: the slab face curves away
        edge_d = np.minimum(cov_end, 9.0)
        H_ = H_ - 0.10 * (1 - R(edge_d / 0.22)) * (inlip < 0.5)
        col = col * (0.55 + 0.45 * R(edge_d / 0.18))[..., None]
    return dict(cv=cv, fl=fl, H=H_, col=col, rgh=rgh, mtl=mtl, emi=emi, trn=trn, cov=cov, zb1=zb1, xs=xs, side=side, kind=kind, vi=vi,
                glow_amt=glow_amt, **{k: v for k, v in A.items() if k.endswith('_info')})


T_DOME = tpl_hemi(8, 3)


def pick_cols(pal, rnd):
    n = len(pal)
    i = np.clip(np.floor(rnd * n).astype(np.int32), 0, n - 1)
    return np.stack(pal)[i]


# ----------------------------------------------------------------------------------------------------------------------
# ground variant features
# ----------------------------------------------------------------------------------------------------------------------
def feat_A(A):
    """geode cave: a rough arch opening with a glowing violet / cyan interior."""
    cv = A['cv']
    xc, zb_, zt_, hw = 3.9, -4.6, -1.85, 0.78
    sl = crop(cv, xc - hw - 0.5, xc + hw + 0.5, zt_ + 0.5, zb_ - 0.3)
    u, z = cv.U[sl], cv.Z[sl]
    wob = 0.07 * (fbm(u, z, 0.35, 0.35, 701, 3) - 0.5) * 2
    dxn = u - xc
    d_arc = np.hypot(dxn * 1.0, (z - (zt_ - hw * 1.2)) * 0.82) - hw
    sdo = np.where(z > zt_ - hw * 1.2, d_arc, np.maximum(np.abs(dxn) - hw, zb_ - z)) + wob
    inside = ss(0.0, -0.008, sdo)
    rim = ss(0.0, 0.008, sdo) * ss(0.15, 0.135, sdo)
    # rim stones: rough lumps around the opening (frosted)
    ln = fbm(u, z, 0.12, 0.12, 703, 3)
    rim_h = 0.10 + 0.07 * ln + 0.08 * rnd_round(0.15 - sdo, 0.1)
    rim_c = rgb_lerp(H('#46598f'), H('#202a52'), ss(-1.8, -4.5, z))
    rim_c = rgb_lerp(rim_c, PAL['frost3'], ss(0.55, 0.85, fbm(u, z, 0.2, 0.2, 705, 3)) * 0.55 * ss(-3.5, -1.5, z))
    put(A, sl, rim, h=rim_h, col=rim_c * (0.8 + 0.4 * ln)[..., None], rgh=np.full_like(u, 0.65), mtl=np.zeros_like(u), emi=np.zeros_like(u))
    # cavity interior: recessed, dark violet with strong inner glow toward the floor
    vv = np.clip((zt_ - z) / (zt_ - zb_), 0, 1)
    wall = fbm(u, z, 0.10, 0.10, 707, 3)
    inner_c = rgb_lerp(H('#1a1138'), H('#3d2a8a'), vv * 0.8 + 0.2 * wall)
    inner_c = rgb_lerp(inner_c, PAL['violet'], ss(0.45, 1.0, vv) * 0.55)
    inner_c = rgb_lerp(inner_c, PAL['cyan'], ss(0.8, 1.0, vv) * 0.35)
    inner_e = (0.25 + 1.4 * ss(0.2, 1.0, vv)) * 0.7
    # faceted floor pool of light
    put(A, sl, inside, h=np.full_like(u, -0.22) + 0.03 * wall, col=inner_c, rgh=np.full_like(u, 0.5), mtl=np.zeros_like(u), emi=inner_e)
    A['A_info'] = dict(xc=xc, zb=zb_, zt=zt_, hw=hw)


def feat_B(A):
    """frozen waterfall: translucent fluted ice flowing from the lip down the wall."""
    cv = A['cv']
    xc, zt_, zb_, hw = 3.7, 0.0, -4.9, 0.85
    sl = crop(cv, xc - hw - 0.6, xc + hw + 0.6, zt_ + 0.0, zb_ - 0.6)
    u, z = cv.U[sl], cv.Z[sl]
    wob = 0.10 * (fbm(u, z, 0.5, 1.5, 711, 3) - 0.5)
    flare = 0.35 * ss(-2.5, -4.9, z)                              # widens into a pool
    half = hw * (0.78 + 0.34 * ss(-0.2, -1.2, z) * 0.0) + flare + 0.07 * np.sin(z * 2.1 + 1.0)
    sd = half - np.abs(u - xc) + wob
    zend = zb_ + 0.12 * np.sin(u * 12) + 0.1 * fbm(u, z, 0.3, 0.3, 713, 2)
    sd = np.minimum(sd, z - zend)
    m = ss(0.0, 0.010, sd)
    flute = np.sin((u - xc) * 26.0 + 2.0 * fbm(u, z, 0.5, 2.5, 715, 3)) * 0.5 + 0.5
    bulge = np.sqrt(np.clip(1 - np.clip((u - xc) / (half + 0.02), -1, 1) ** 2, 0, 1))
    h = 0.07 + 0.12 * bulge + 0.035 * flute * bulge
    h = h + 0.04 * ss(0.6, 0.9, fbm(u, z, 0.14, 0.14, 717, 3)) * bulge
    inner = np.clip(1 - np.abs((u - xc) / (half + 0.02)), 0, 1)         # 1 at the centre, 0 at the edges
    ice_c = ramp([(0.0, H('#1d6fb4')), (0.35, H('#52b4e6')), (0.7, H('#a6e4fa')), (1.0, H('#f2fcff'))],
                 np.clip(0.18 + 0.42 * flute * bulge + 0.38 * inner ** 0.8 + 0.12 * (fbm(u, z, 0.1, 0.3, 719, 2) - 0.5), 0, 1))
    ice_c = rgb_lerp(ice_c, H('#17539c'), ss(-1.0, -4.8, z) * 0.4)
    fr_ = ss(0.55, 0.62, fbm(u, z, 0.55, 0.30, 721, 3))                      # internal fractures
    ice_c = rgb_lerp(ice_c, H('#f4fdff'), ss(0.012, 0.0, np.abs(fbm(u, z, 0.22, 0.45, 723, 3) - 0.5)) * 0.8)
    e_ = 0.10 + 0.30 * ss(-0.5, -4.8, z) * (0.5 + 0.5 * flute)
    put(A, sl, m, h=h, col=ice_c, rgh=np.full_like(u, 0.05), mtl=np.zeros_like(u), emi=e_)
    # frozen foam rings at the bottom of the fall
    A['B_info'] = dict(xc=xc, hw=hw, zb=zb_)


def feat_C(A):
    """carved constellation panel: a recessed night-sky disc/band framed by a chamfered rim, cold glowing star links."""
    cv = A['cv']
    zc, hh = -2.25, 0.62
    x0, x1 = 1.7, 6.5
    sl = crop(cv, x0 - 0.3, x1 + 0.3, zc + hh + 0.3, zc - hh - 0.3)
    u, z = cv.U[sl], cv.Z[sl]
    # rounded rectangle SDF
    cx_, cz_ = (x0 + x1) / 2, zc
    qx = np.abs(u - cx_) - (x1 - x0) / 2 + 0.28
    qz = np.abs(z - cz_) - hh + 0.28
    wob = 0.02 * (fbm(u, z, 0.4, 0.4, 721, 3) - 0.5)
    sdf = np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0) - 0.28 + wob
    frame = ss(0.0, 0.008, -sdf + 0.20) * ss(0.0, 0.008, sdf + 0.0) * 0 + ss(0.0, 0.008, -sdf) * (1 - ss(0.0, 0.008, -sdf - 0.0))
    inner = ss(0.0, 0.01, -sdf - 0.17)                       # recessed field
    rim = ss(0.0, 0.008, -sdf) * (1 - inner)
    grain = fbm(u, z, 0.06, 0.06, 723, 3)
    er = rnd_round(-sdf, 0.05)
    rc = rgb_lerp(H('#2f3d78'), H('#6f84c6'), np.clip(0.2 + 0.7 * er * (0.7 + 0.5 * grain), 0, 1))
    rc = rgb_lerp(rc, PAL['frost3'], ss(0.58, 0.8, fbm(u, z, 0.2, 0.2, 725, 3)) * 0.5 * ss(-1.6, -1.8, z))
    hr = 0.11 + 0.09 * er + 0.01 * (grain - 0.5)
    put(A, sl, rim, h=hr, col=rc, rgh=np.full_like(u, 0.5), mtl=np.zeros_like(u), emi=np.zeros_like(u))
    # recessed field: deep indigo with a vertical glow gradient
    vv = np.clip((z - (zc - hh)) / (2 * hh), 0, 1)
    fc = rgb_lerp(H('#10173a'), H('#243073'), vv) * (0.85 + 0.3 * grain)[..., None]
    fc = rgb_lerp(fc, PAL['violet_dk'], ss(0.5, 0.0, vv) * 0.5)
    put(A, sl, inner, h=np.full_like(u, 0.03) + 0.01 * (grain - 0.5), col=fc, rgh=np.full_like(u, 0.4), mtl=np.zeros_like(u), emi=np.full_like(u, 0.18))
    # constellation graph
    rs = np.random.default_rng(731)
    nodes = []
    xcur = x0 + 0.5
    while xcur < x1 - 0.4:
        nodes.append((xcur, zc + rs.uniform(-0.30, 0.30), rs.uniform(0.026, 0.05)))
        xcur += rs.uniform(0.42, 0.8)
    best = np.full(u.shape, 9.0, np.float32)

    def seg(a, b, off=0.0):
        px, pz = u - a[0], z - a[1]
        vx, vz = b[0] - a[0], b[1] - a[1]
        t = np.clip((px * vx + pz * vz) / (vx * vx + vz * vz), 0, 1)
        return np.hypot(px - t * vx, pz - t * vz) + off
    for a, b in zip(nodes[:-1], nodes[1:]):
        best = np.minimum(best, seg(a, b))
    for i in range(0, len(nodes) - 2, 2):
        best = np.minimum(best, seg(nodes[i], nodes[i + 2], 0.0035))
    node_d = np.full(u.shape, 9.0, np.float32)
    for (nx_, nz_, r_) in nodes:
        node_d = np.minimum(node_d, np.hypot(u - nx_, z - nz_) - r_)
    # faint dust stars
    st = ss(0.985, 0.995, vnoise(u, z, 0.03, 0.03, 733, None)) * inner
    groove = ss(0.010, 0.004, best) * inner
    node = ss(0.004, -0.002, node_d) * inner
    halo = ss(0.16, 0.0, node_d) * inner
    cur = A['H'][sl]
    put(A, sl, groove, h=cur - 0.015, col=np.broadcast_to(PAL['cyan'], u.shape + (3,)), emi=np.full_like(u, 1.1))
    put(A, sl, node, h=cur - 0.0, col=np.broadcast_to(H('#e8fdff'), u.shape + (3,)), emi=np.full_like(u, 2.4))
    put(A, sl, st, col=np.broadcast_to(H('#cfe9ff'), u.shape + (3,)), emi=np.full_like(u, 1.2))
    A['emi'][sl] += halo * 0.20
    A['col'][sl] = rgb_lerp(A['col'][sl], PAL['cyan'], halo * 0.16)
    A['C_info'] = dict(nodes=nodes, zc=zc)


def sample_h(F, x, z):
    cv = F['cv']
    ix = np.clip(((np.asarray(x) - cv.xs[0]) / cv.dx).astype(int), 0, cv.nx - 1)
    iz = np.clip(((cv.zs[0] - np.asarray(z)) / cv.dx).astype(int), 0, cv.nz - 1)
    return F['H'][iz, ix]


def sample_c(F, x, z):
    cv = F['cv']
    ix = np.clip(((np.asarray(x) - cv.xs[0]) / cv.dx).astype(int), 0, cv.nx - 1)
    iz = np.clip(((cv.zs[0] - np.asarray(z)) / cv.dx).astype(int), 0, cv.nz - 1)
    return F['cov'][iz, ix]


def build_parts_ground(F, kind, vi):
    cv = F['cv']
    PS = Parts('stone_details')
    PG = Parts('glass')
    PC = Parts('cores')
    zb1 = F['zb1']
    inb = lambda x, z: bool(sample_c(F, x, z) > 0.02)
    y_at = lambda x, z, lift=0.0: -(float(sample_h(F, x, z)) + lift)
    t0 = time.time()
    # -- crystals growing on the lip (above the walking line, up to 0.55 m) -------------------------------------------------------------
    for (x, z, sid) in scatter(cv, vi, 15, 3, (0.0, 0.0)):
        if not inb(x, -0.05):
            continue
        r_ = prng(sid)
        base = (x, y_at(x, -0.03, 0.0) - 0.04, -0.035)
        cluster(PG, PC, base, r_, int(r_.integers(2, 6)), size=r_.uniform(0.7, 1.15), lean=0.6, sizes=(0.10, 0.34), maxlen=0.44)
    # small frost spikes along the lip
    for (x, z, sid) in scatter(cv, vi, 90, 5, (0.0, 0.0)):
        if not inb(x, -0.05):
            continue
        r_ = prng(sid)
        V, Fc = tpl_cone(5, 1.0, 0.0, 1.0, cap=False)
        a = r_.uniform(-0.5, 0.5)
        L_ = r_.uniform(0.05, 0.16)
        PS.add(V, Fc, col=PAL['frost'], pos=(x, y_at(x, -0.03, 0.02), -0.035), rot=aim((math.sin(a), -0.1, math.cos(a))), scale=(L_ * 0.22, L_ * 0.22, L_), rgh=0.2, smooth=False, trn=0.4)
    # icicles hanging from the lip lobes (translucent cones)
    for (x, z, sid) in scatter(cv, vi, 26, 9, (0.0, 0.0)):
        ix = int(np.clip((x - cv.xs[0]) / cv.dx, 0, cv.nx - 1))
        zb = zb1[ix]
        if not inb(x, zb + 0.06):
            continue
        r_ = prng(sid)
        L_ = r_.uniform(0.12, 0.55)
        V, Fc = tpl_cone(6, 1.0, 0.0, 1.0, cap=False, rings=2)
        PS.add(V, Fc, col=PAL['frost2'], pos=(x, y_at(x, zb + 0.05, 0.03), zb + 0.05), rot=aim((r_.uniform(-0.08, 0.08), 0, -1)), scale=(r_.uniform(0.016, 0.03), r_.uniform(0.016, 0.03), L_),
               rgh=0.1, smooth=True, trn=0.55, emi=0.12)
    print('  lip crystals', round(time.time() - t0, 1), flush=True)
    # -- stone ledges: crystals sprouting from the joints deep down ---------------------------------------------------------------------
    def zdeep(rng_, k, u):
        z = rng_.uniform(-8.4, -2.2, k)
        return z, np.clip((-z - 2.2) / 3.0, 0, 1) * 0.8 + 0.12
    for (x, z, sid) in scatter(cv, vi, 34, 11, zdeep):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        base = (x, y_at(x, z, -0.01), z)
        pal = CRY_PALS[1] if z < -5 and r_.random() < 0.65 else pick_pal(r_)
        big = z < -4.6
        cluster(PG, PC, base, r_, int(r_.integers(4, 9)) if big else int(r_.integers(3, 5)), spread=1.0, size=r_.uniform(0.8, 1.5) if big else r_.uniform(0.5, 0.9),
                lean=0.9, sizes=(0.10, 0.46) if big else (0.07, 0.26), pal=pal)
    # -- stalactite crystals at the ragged bottom -------------------------------------------------------------------------------------------
    for (x, z, sid) in scatter(cv, vi, 14, 13, (-8.75, -8.75)):
        r_ = prng(sid)
        base = (x, y_at(x, -8.3, 0.0), -8.30)
        d = np.array([r_.uniform(-0.3, 0.3), -0.1, -1], np.float32)
        add_crystal(PG, PC, base, d, r_.uniform(0.15, 0.5), r_.uniform(0.03, 0.07), r_, CRY_PALS[1], emi_core=2.0)
    # -- sparkle motes (tiny emissive beads) ----------------------------------------------------------------------------------------------
    for (x, z, sid) in scatter(cv, vi, 60, 15, (-8.0, -0.2)):
        if not inb(x, z):
            continue
        r_ = prng(sid)
        PC.add(*tpl_sphere(5, 3), col=H('#e6fbff'), pos=(x, y_at(x, z, 0.02), z), scale=r_.uniform(0.006, 0.014), emi=3.5, smooth=True)
    print('  deep crystals', round(time.time() - t0, 1), flush=True)
    # -- variant specific -------------------------------------------------------------------------------------------------------------------
    r_ = np.random.default_rng(8000 + vi)
    if kind == 'mid' and vi == 0:
        i_ = F['A_info']
        xc, zb_, zt_, hw = i_['xc'], i_['zb'], i_['zt'], i_['hw']
        yb = -0.20
        # big central amethyst + cyan clusters standing on the cavity floor
        for k, (dx_, sz, pal) in enumerate([(-0.45, 0.85, CRY_PALS[1]), (-0.12, 1.25, CRY_PALS[1]), (0.22, 1.0, CRY_PALS[0]), (0.5, 0.7, CRY_PALS[4]), (0.0, 0.6, CRY_PALS[3])]):
            cluster(PG, PC, (xc + dx_, yb - 0.05 - k * 0.012, zb_ + 0.05), r_, int(r_.integers(2, 5)), size=sz, lean=0.55, sizes=(0.25, 0.9), pal=pal)
        # hanging crystals from the arch ceiling
        for k in range(7):
            ang = r_.uniform(0.2, math.pi - 0.2)
            rr = hw * 0.93
            px, pz = xc + math.cos(ang) * rr * 0.92, zt_ - hw * 1.2 + math.sin(ang) * rr * 0.82
            d = np.array([-math.cos(ang) * 0.3, -0.1, -1.0], np.float32)
            add_crystal(PG, PC, (px, yb, pz), d, r_.uniform(0.12, 0.34), r_.uniform(0.02, 0.045), r_, CRY_PALS[1] if r_.random() < 0.6 else CRY_PALS[0], emi_core=2.2)
        for k in range(14):
            PC.add(*tpl_sphere(5, 3), col=H('#d8fbff'), pos=(xc + r_.uniform(-0.6, 0.6), yb + 0.02, zb_ + r_.uniform(0.1, 2.4)), scale=r_.uniform(0.008, 0.018), emi=4.0)
    if kind == 'mid' and vi == 1:
        i_ = F['B_info']
        xc, hw, zb_ = i_['xc'], i_['hw'], i_['zb']
        # icicle fringe along the ice-fall's lower end and hanging beads
        for k in range(16):
            px = xc + r_.uniform(-hw * 1.1, hw * 1.1)
            L_ = r_.uniform(0.1, 0.35)
            pz = zb_ + 0.12
            V, Fc = tpl_cone(6, 1.0, 0.0, 1.0, cap=False, rings=2)
            PS.add(V, Fc, col=PAL['frost2'], pos=(px, y_at(px, pz, 0.05), pz), rot=aim((r_.uniform(-0.1, 0.1), 0, -1)), scale=(r_.uniform(0.02, 0.04), r_.uniform(0.02, 0.04), L_), rgh=0.1, trn=0.5, emi=0.15)
        for k in range(5):
            px = xc + r_.uniform(-hw, hw)
            cluster(PG, PC, (px, y_at(px, zb_ + 0.2, 0.05), zb_ + 0.2), r_, int(r_.integers(2, 4)), size=r_.uniform(0.6, 1.0), lean=0.8, sizes=(0.12, 0.5), pal=CRY_PALS[0] if r_.random() < 0.7 else CRY_PALS[4])
        for k in range(30):
            px = xc + r_.uniform(-hw, hw)
            pz = r_.uniform(zb_ + 0.2, -0.3)
            PC.add(*tpl_sphere(5, 3), col=H('#e8fcff'), pos=(px, y_at(px, pz, 0.14), pz), scale=r_.uniform(0.006, 0.014), emi=3.0)
    if kind == 'mid' and vi == 2:
        for (nx_, nz_, rr_) in F['C_info']['nodes']:
            PC.add(*tpl_sphere(8, 5), col=H('#e8fdff'), pos=(nx_, y_at(nx_, nz_, 0.03), nz_), scale=rr_ * 0.55, emi=6.0, smooth=True)
            if r_.random() < 0.5:
                cluster(PG, PC, (nx_, y_at(nx_, nz_ - 0.2, 0.05), nz_ - 0.2 - 0.0), r_, 2, size=0.5, lean=0.5, sizes=(0.08, 0.22), pal=CRY_PALS[0])
    return PS, PG, PC


# ----------------------------------------------------------------------------------------------------------------------
# frost lip for thin platforms
# ----------------------------------------------------------------------------------------------------------------------
def frost_strip(A, depth_m, hmax, seed, per, icicles=True):
    cv, fl = A['cv'], A['fl']
    Z, U = cv.Z, cv.U
    lowb = -(depth_m * (0.55 + 0.9 * fl.n(0.30, 1.0, seed, 3)))
    db = Z - lowb
    dt = 0.012 - Z
    inl = ss(-0.003, 0.004, db) * ss(-0.003, 0.004, dt)
    c1, c2, cid = worley(U, Z, 0.08, seed + 3, per)
    clump = np.clip(1 - c1 / 0.055, 0, 1) ** 0.7
    hl = hmax * rnd_round(db, 0.05) * rnd_round(dt, 0.04) + 0.012 * clump
    col = ramp([(0.0, PAL['frost3']), (0.35, PAL['frost2']), (0.7, PAL['frost']), (1.0, H('#ffffff'))], np.clip(0.25 + 0.55 * clump + 0.3 * rnd_round(dt, 0.05), 0, 1))
    col = rgb_lerp(col, PAL['ice'], (1 - rnd_round(db, 0.05)) * 0.45)
    A['H'] = np.where(inl > 0.5, 0.035 + hl, A['H'])
    A['col'] = rgb_lerp(A['col'], col, inl)
    A['rgh'] = np.where(inl > 0.5, 0.2, A['rgh'])
    A['mtl'] = np.where(inl > 0.5, 0.0, A['mtl'])
    A['emi'] = np.where(inl > 0.5, 0.07, A['emi'])
    return lowb


def common_top(PG, PC, PS, F, cv, vi, per, nclus, nspike, seed, inb, y_at, seam):
    for (x, z, sid) in scatter(cv, vi, nclus, seed, (0.0, 0.0), seam=seam, per=per):
        if not inb(x, -0.03):
            continue
        r_ = prng(sid)
        cluster(PG, PC, (x, y_at(x, -0.03, 0.0) - 0.03, -0.03), r_, int(r_.integers(2, 5)), size=r_.uniform(0.5, 0.95), lean=0.6, sizes=(0.08, 0.30), maxlen=0.38)
    for (x, z, sid) in scatter(cv, vi, nspike, seed + 1, (0.0, 0.0), seam=seam, per=per):
        if not inb(x, -0.03):
            continue
        r_ = prng(sid)
        V, Fc = tpl_cone(5, 1.0, 0.0, 1.0, cap=False)
        a = r_.uniform(-0.5, 0.5)
        L_ = r_.uniform(0.04, 0.12)
        PS.add(V, Fc, col=PAL['frost'], pos=(x, y_at(x, -0.03, 0.02), -0.03), rot=aim((math.sin(a), -0.1, math.cos(a))), scale=(L_ * 0.22, L_ * 0.22, L_), rgh=0.2, smooth=False, trn=0.4)


# ----------------------------------------------------------------------------------------------------------------------
# ledge : floating slab of stone and glass, glowing underside
# ----------------------------------------------------------------------------------------------------------------------
L_TOP, L_H, L_PER = 0.5, 2.0, 4.0
L_PE = 0.30


def ledge_canvas(kind, vi):
    if kind == 'mid':
        return Canvas('ledge_mid_' + 'AB'[vi], 4.0, L_H, L_TOP, margin=0.4, per=L_PER, ss=SS, xoff=0.0)
    if kind == 'capL':
        return Canvas('ledge_capL', 1.2, L_H, L_TOP, margin=0.4, per=L_PER, ss=SS, xoff=-1.2)
    return Canvas('ledge_capR', 1.2, L_H, L_TOP, margin=0.4, per=L_PER, ss=SS, xoff=0.0)


def build_ledge(kind, vi):
    cv = ledge_canvas(kind, vi)
    U, Z = cv.U, cv.Z
    fl = Fld(cv, vi, per=L_PER, seam=0.5, blend=0.4)
    side = {'mid': 0, 'capL': -1, 'capR': 1}[kind]
    pe_u = (-1.2 + L_PE) if side < 0 else (0.9 if side > 0 else None)
    L = Layers(U.shape, PAL['abyss'])
    fine = fl.n(0.03, 0.03, 307, 2)
    blot = fl.n(0.3, 0.25, 305, 3)
    sub = (0.25, 0.25)
    # --- belly: tapered rock with a jagged bottom, glowing --------------------------------------------------------------------------------
    taper = 0.0
    bt = -0.30
    prof = -0.62 - 0.28 * fl.n(0.9, 1.0, 401, 3) - 0.08 * fl.n(0.3, 1.0, 403, 2)
    # stalactites (shared near seams + variant)
    rs = np.random.default_rng(411)
    rv = np.random.default_rng(412 + vi)
    pos = np.concatenate([rs.uniform(-0.45, 0.45, 2), rv.uniform(0.5, L_PER - 0.5, 4)])
    dep = np.concatenate([rs.uniform(0.15, 0.45, 2), rv.uniform(0.15, 0.55, 4)])
    wid = np.concatenate([rs.uniform(0.07, 0.14, 2), rv.uniform(0.06, 0.15, 4)])
    zx = cv.xs + cv.xoff
    extra = np.zeros_like(zx)
    for sh in (-L_PER, 0.0, L_PER):
        for p_, d_, w_ in zip(pos, dep, wid):
            extra = np.maximum(extra, d_ * np.clip(1 - np.abs((zx - (p_ + sh)) / w_), 0, 1) ** 1.2)
    bottom = prof - extra[None, :]
    # side taper of the belly at the ends
    dbelly = np.minimum(bottom * -1 * -1 + 0 * Z, 0) if False else (Z - bottom)
    dbelly = np.minimum(dbelly, 0.0 - Z)
    if side:
        # the belly pulls in 0.25 m + a slanted end
        dbelly = np.minimum(dbelly, ((U - (pe_u + 0.06 + 0.45 * np.clip(-Z - 0.3, 0, 1))) if side < 0 else ((pe_u - 0.06 - 0.45 * np.clip(-Z - 0.3, 0, 1)) - U)))
    B1, B2, bid, box, boz = worley_vec(U, Z, 0.45, 421, L_PER, 0.9, 1.4, None, None)
    be = (B2 - B1) * 0.5
    bshape = ss(0.0, 0.05, be - 0.004)
    nrm = fl.n(0.25, 0.25, 425, 3)
    vv = np.clip((-Z - 0.3) / 1.2, 0, 1)
    bc = rgb_lerp(H('#3a4684'), H('#1a2150'), vv) * (0.75 + 0.5 * nrm)[..., None]
    gl = ss(0.05, 1.0, vv) * (0.45 + 0.55 * fl.n(0.7, 0.4, 427, 3))
    glc = rgb_lerp(PAL['violet'], PAL['cyan'], np.clip(fl.n(1.0, 0.5, 429, 2) * 1.6 - 0.2, 0, 1))
    bc = rgb_lerp(bc, glc, gl * 0.8 * (0.4 + 0.6 * (1 - bshape)))
    bh = 0.14 * rnd_round(dbelly, 0.12) + 0.07 * (1 - np.abs(be - 0.1) * 0 ) * bshape + 0.03 * (nrm - 0.5)
    L.comp(dbelly, bh, bc, 0.5, 0.0, 0.25 + 1.4 * gl * (1 - 0.6 * bshape))
    # glowing cracks in the belly
    ck = np.abs(fl.n(0.5, 0.35, 431, 4) - 0.5)
    crack = ss(0.012, 0.0, ck) * ss(0.0, 0.03, dbelly) * ss(-0.45, -0.7, Z)
    L.col = rgb_lerp(L.col, PAL['cyan'], crack)
    L.emi = L.emi + crack * 1.8
    # --- glass seam band ---------------------------------------------------------------------------------------------------------------
    dg = np.minimum(-0.335 - Z, Z + 0.50)
    if side:
        dg = np.minimum(dg, (U - (pe_u + 0.02)) if side < 0 else ((pe_u - 0.02) - U))
    eg = rnd_round(dg, 0.03)
    rib = np.abs(np.mod(U + 0.2, 0.8) - 0.4)                          # ribs every 0.8 m
    ribm = ss(0.045, 0.035, rib)
    gcol = ramp([(0.0, H('#1d5fb0')), (0.45, H('#2fb4e8')), (0.85, H('#8fe8fb')), (1.0, H('#dffbff'))], np.clip(0.10 + 0.55 * eg + 0.35 * fl.n(0.4, 0.2, 441, 3), 0, 1))
    gcol = rgb_lerp(gcol, PAL['pewter'], ribm * 0.9)
    gfac = fl.n(0.3, 0.16, 443, 3)
    gcol = gcol * (0.55 + 0.4 * gfac)[..., None]
    gcol = rgb_lerp(gcol, H('#d8fbff'), ss(0.012, 0.0, np.abs(np.mod(U * 1.7 + Z * 3.0, 1.0) - 0.5) - 0.46) * 0.5)   # diagonal glints
    L.comp(dg, 0.06 + 0.05 * eg + 0.03 * ribm, gcol, 0.1 + 0.5 * ribm, 0.8 * ribm, 0.30 * (1 - ribm) * (0.5 + 0.5 * gfac))
    # --- stone slab body ---------------------------------------------------------------------------------------------------------------------
    sh_ = seam_cols(0.55, L_PER, 0.5)
    f1, f2, rid, ox, oz = worley_vec(U, Z, 0.55, 451, L_PER, 0.85, 0.65, sh_, 4500 + vi)
    e = (f2 - f1) * 0.5
    de = e - 0.008
    ee = np.where(de > 0, rnd_round(de, 0.035), 0.0)
    dsl = np.minimum(0.012 - Z, Z + 0.345)
    if side:
        dsl = np.minimum(dsl, (U - (pe_u - 0.22)) if side < 0 else ((pe_u + 0.22) - U))
    base = pick_cols(PAL['slate'], rid) * (0.85 + 0.3 * blot)[..., None]
    edge_hi = np.clip(1 - de / 0.02, 0, 1) * (de > 0)
    sc = base + (PAL['slate_hi'] - base) * (edge_hi * 0.35)[..., None]
    sc = sc * (0.82 + 0.3 * ss(-0.0, -0.3, Z))[..., None]
    gl_n = fl.n(0.45, 0.2, 461, 3)
    sc = rgb_lerp(sc, PAL['cyan'] * 0.8, np.clip(1 - e / 0.012, 0, 1) ** 0.7 * ss(0.35, 0.7, gl_n))
    emi_s = np.clip(1 - e / 0.012, 0, 1) ** 0.7 * ss(0.35, 0.7, gl_n) * 1.8
    L.comp(dsl, 0.075 + 0.08 * rnd_round(dsl, 0.05) * 0 + 0.07 * ee * (0.8 + 0.4 * rid) + 0.01 * (fine - 0.5), sc, 0.66, 0.0, emi_s)
    cov = np.minimum(L.cov, 0.012 - Z + 0.02)
    A = dict(cv=cv, fl=fl, H=L.H, col=L.col, rgh=L.rgh, mtl=L.mtl, emi=L.emi)
    lowb = frost_strip(A, 0.12, 0.09, 351, L_PER)
    return dict(cv=cv, fl=fl, H=A['H'], col=A['col'], rgh=A['rgh'], mtl=A['mtl'], emi=A['emi'], cov=cov, side=side, kind=kind, pe_u=pe_u, lowb=lowb,
                seam=0.5, bottom=bottom, belly=pos)


def build_parts_ledge(F, kind, vi):
    cv = F['cv']
    PS, PG, PC = Parts('stone_details'), Parts('glass'), Parts('cores')
    inb = lambda x, z: bool(sample_c(F, x, z) > 0.02)
    y_at = lambda x, z, lift=0.0: -(float(sample_h(F, x, z)) + lift)
    common_top(PG, PC, PS, F, cv, vi, L_PER, 4, 26, 3, inb, y_at, 0.5)
    # crystals hanging from the belly (the underside glow) + drifting pebbles
    bottom = F['bottom']
    for (x, z, sid) in scatter(cv, vi, 11, 21, (-0.9, -0.9), seam=0.5, per=L_PER):
        ix = int(np.clip((x - cv.xs[0]) / cv.dx, 0, cv.nx - 1))
        zb = float(bottom[0, ix])
        if not inb(x, zb + 0.06):
            continue
        r_ = prng(sid)
        pal = pick_pal(r_, (0.3, 0.45, 0.1, 0.05, 0.1))
        for k in range(int(r_.integers(1, 4))):
            d = np.array([r_.uniform(-0.5, 0.5), -0.1, -1], np.float32)
            add_crystal(PG, PC, (x + r_.uniform(-0.05, 0.05), y_at(x, zb + 0.05, 0.02), zb + 0.06), d, r_.uniform(0.1, 0.34), r_.uniform(0.022, 0.05), r_, pal, emi_core=2.6, glass_emi=0.3)
    for (x, z, sid) in scatter(cv, vi, 8, 23, (-1.5, -1.05), seam=0.5, per=L_PER):
        r_ = prng(sid)
        s_ = r_.uniform(0.025, 0.07)
        V, Fc = tpl_sphere(6, 4)
        P0 = V + r_.uniform(-0.2, 0.2, V.shape)
        PS.add(P0, Fc, col=H('#5a6cb4'), pos=(x, -0.05, z), scale=(s_, s_ * 0.8, s_), rgh=0.6, smooth=False,
               colfn=lambda W, z=z, s_=s_: rgb_lerp(H('#2a3470'), H('#8aa0e0'), np.clip((W[:, 2] - z) / (s_ * 1.6) + 0.5, 0, 1)))
        PC.add(*tpl_sphere(5, 3), col=PAL['cyan'], pos=(x, -0.05 - s_ * 0.9, z - s_ * 0.5), scale=s_ * 0.30, emi=5.0)
    for k in range(40):
        pass
    # glow motes under the slab
    for (x, z, sid) in scatter(cv, vi, 24, 25, (-1.6, -0.5), seam=0.5, per=L_PER):
        r_ = prng(sid)
        PC.add(*tpl_sphere(5, 3), col=H('#c8f8ff'), pos=(x, -0.1, z), scale=r_.uniform(0.006, 0.013), emi=3.5)
    return PS, PG, PC


# ----------------------------------------------------------------------------------------------------------------------
# plank : glass-and-metal bridge segment
# ----------------------------------------------------------------------------------------------------------------------
PK_TOP, PK_H, PK_PER = 0.45, 1.5, 3.0
PK_PE = 0.30


def plank_canvas(kind, vi):
    if kind == 'mid':
        return Canvas('plank_mid_' + 'AB'[vi], 3.0, PK_H, PK_TOP, margin=0.4, per=PK_PER, ss=SS, xoff=0.0)
    if kind == 'capL':
        return Canvas('plank_capL', 1.2, PK_H, PK_TOP, margin=0.4, per=PK_PER, ss=SS, xoff=-1.2)
    return Canvas('plank_capR', 1.2, PK_H, PK_TOP, margin=0.4, per=PK_PER, ss=SS, xoff=0.0)


def build_plank(kind, vi):
    cv = plank_canvas(kind, vi)
    U, Z = cv.U, cv.Z
    fl = Fld(cv, vi, per=PK_PER, seam=0.45, blend=0.4)
    side = {'mid': 0, 'capL': -1, 'capR': 1}[kind]
    pe_u = (-1.2 + PK_PE) if side < 0 else (0.9 if side > 0 else None)
    e_f = None if not side else (pe_u - 0.12 if side < 0 else pe_u + 0.12)

    def lim(d, e, inset=0.0):
        if not side:
            return d
        return np.minimum(d, (U - (e + inset)) if side < 0 else ((e - inset) - U))
    L = Layers(U.shape, PAL['abyss'])
    fine = fl.n(0.03, 0.03, 507, 2)
    blot = fl.n(0.35, 0.25, 505, 3)
    scr = fl.n(0.5, 0.02, 509, 3)
    # lower girder -----------------------------------------------------------------------------------------------------------------------------
    dgir = lim(np.minimum(-0.58 - Z, Z + 0.72), e_f, 0.04)
    egi = rnd_round(dgir, 0.04)
    brushed = 0.85 + 0.25 * scr
    gc = rgb_lerp(PAL['pewter_dk'], PAL['pewter'], 0.3 + 0.7 * egi) * brushed[..., None] * (0.7 + 0.3 * egi)[..., None]
    L.comp(dgir, 0.05 + 0.10 * egi, gc, 0.35, 0.9)
    # glass panels between pewter ribs --------------------------------------------------------------------------------------------------------
    pitch = 0.75
    rx = np.abs(np.mod(U - 0.0 + pitch / 2, pitch) - pitch / 2)          # distance to the nearest rib centre (ribs at k*pitch)
    kk = np.floor((U + pitch / 2) / pitch).astype(np.int64)
    dglass = lim(np.minimum(rx - 0.05, np.minimum(-0.20 - Z, Z + 0.54)), e_f, 0.02)
    eg = rnd_round(dglass, 0.025)
    pidx = np.floor(np.mod(U, PK_PER) / pitch).astype(np.int64)                       # glass panel index 0..3 (ribs at k * pitch)
    pr = hash01(np.where((pidx == 0) | (pidx == 3), pidx + 3, pidx + 10 * (vi + 1) + 3), 9)    # panels touching the tile joint are shared
    gcol = ramp([(0.0, H('#1d5fb0')), (0.45, H('#2fb4e8')), (0.85, H('#8fe8fb')), (1.0, H('#dffbff'))], np.clip(0.10 + 0.50 * eg + 0.35 * fl.n(0.4, 0.2, 511, 3), 0, 1))
    gcol = rgb_lerp(gcol, PAL['violet'], ss(0.6, 1.0, pr) * 0.55)
    crack_g = ss(0.006, 0.0, np.abs(fl.n(0.6, 0.3, 513, 3) - 0.5)) * ss(0.55, 0.7, pr)
    gcol = rgb_lerp(gcol, H('#ffffff'), crack_g * 0.8)
    gfac = fl.n(0.3, 0.16, 517, 3)
    gcol = gcol * (0.50 + 0.42 * gfac)[..., None]
    gcol = rgb_lerp(gcol, H('#e8fdff'), ss(0.02, 0.0, np.abs(np.mod(U * 2.3 - Z * 2.6, 1.0) - 0.5) - 0.455) * 0.7)    # diagonal glints
    L.comp(dglass, 0.045 + 0.03 * eg, gcol, 0.06, 0.0, 0.22 * (0.4 + 0.6 * (1 - eg)) * (0.6 + 0.6 * gfac) + 0.5 * crack_g)
    # pewter top rail ----------------------------------------------------------------------------------------------------------------------------
    drl = lim(np.minimum(0.012 - Z, Z + 0.20), e_f, 0.0)
    er = rnd_round(drl, 0.035)
    seam_d = np.abs(np.mod(U + PK_PER / 2, PK_PER) - PK_PER / 2)
    jg = ss(0.0, 0.012, seam_d - 0.007)
    rc = rgb_lerp(PAL['pewter'], PAL['pewter_hi'], np.clip(er * 1.1 * brushed, 0, 1))
    rc = rgb_lerp(rc, PAL['frost3'], ss(0.62, 0.84, fl.n(0.3, 0.2, 515, 3)) * 0.5 * ss(-0.05, 0.0, Z))
    rc = rc * (0.78 + 0.22 * jg)[..., None]
    L.comp(drl, (0.10 * er + 0.008 * (scr - 0.5)) * (0.6 + 0.4 * jg) + 0.07, rc, 0.28, 0.9)
    # rib brackets: vertical pewter bars (shared at the seam) --------------------------------------------------------------------------------
    drib = lim(np.minimum(0.045 - rx, np.minimum(-0.18 - Z, Z + 0.70)), e_f, 0.02)
    er2 = rnd_round(drib, 0.02)
    L.comp(drib, 0.13 + 0.03 * er2, rgb_lerp(PAL['pewter'], PAL['pewter_hi'], er2 * 0.8) * 0.9, 0.3, 0.9)
    cov = np.minimum(L.cov, 0.012 - Z + 0.02)
    A = dict(cv=cv, fl=fl, H=L.H, col=L.col, rgh=L.rgh, mtl=L.mtl, emi=L.emi)
    lowb = frost_strip(A, 0.10, 0.07, 541, PK_PER)
    return dict(cv=cv, fl=fl, H=A['H'], col=A['col'], rgh=A['rgh'], mtl=A['mtl'], emi=A['emi'], cov=cov, side=side, kind=kind, pe_u=pe_u, lowb=lowb, seam=0.45, pitch=pitch)


def build_parts_plank(F, kind, vi):
    cv = F['cv']
    PS, PG, PC = Parts('stone_details'), Parts('glass'), Parts('cores')
    inb = lambda x, z: bool(sample_c(F, x, z) > 0.02)
    y_at = lambda x, z, lift=0.0: -(float(sample_h(F, x, z)) + lift)
    pitch = F['pitch']
    # rivets on the top rail and along the girder
    for k in range(-2, 8):
        for off in (0.0,):
            x = k * pitch - cv.xoff + 0.375
            for zz, rr_ in ((-0.10, 0.026), (-0.65, 0.022)):
                if -cv.margin < x < cv.width + cv.margin and inb(x, zz):
                    PS.add(*T_DOME, col=PAL['pewter_hi'], pos=(x, y_at(x, zz, -0.004), zz), scale=(rr_, rr_ * 0.7, rr_), rgh=0.25, mtl=1.0)
            x = k * pitch - cv.xoff
            for zz in (-0.28, -0.46, -0.64):
                if -cv.margin < x < cv.width + cv.margin and inb(x, zz):
                    PS.add(*T_DOME, col=PAL['pewter_hi'], pos=(x, y_at(x, zz, -0.004), zz), scale=(0.018, 0.012, 0.018), rgh=0.25, mtl=1.0)
    common_top(PG, PC, PS, F, cv, vi, PK_PER, 3, 20, 3, inb, y_at, 0.45)
    # hanging crystals + glow beads under the girder
    for (x, z, sid) in scatter(cv, vi, 9, 21, (-0.72, -0.72), seam=0.45, per=PK_PER):
        if not inb(x, -0.70):
            continue
        r_ = prng(sid)
        pal = pick_pal(r_, (0.4, 0.35, 0.1, 0.05, 0.1))
        for k in range(int(r_.integers(1, 3))):
            d = np.array([r_.uniform(-0.4, 0.4), -0.1, -1], np.float32)
            add_crystal(PG, PC, (x + r_.uniform(-0.04, 0.04), y_at(x, -0.7, 0.02), -0.70), d, r_.uniform(0.08, 0.3), r_.uniform(0.018, 0.04), r_, pal, emi_core=2.6, glass_emi=0.3)
    for (x, z, sid) in scatter(cv, vi, 14, 25, (-1.1, -0.75), seam=0.45, per=PK_PER):
        r_ = prng(sid)
        PC.add(*tpl_sphere(5, 3), col=H('#c8f8ff'), pos=(x, -0.05, z), scale=r_.uniform(0.006, 0.013), emi=3.5)
    return PS, PG, PC


# ----------------------------------------------------------------------------------------------------------------------
# rendering
# ----------------------------------------------------------------------------------------------------------------------
LIGHT = dict(key_dir=(0.80, 0.50, -0.46), key_col=H('#e4e0ff'), key_energy=4.6, key_angle=5.0,
             rim_dir=(-0.35, -0.65, -0.45), rim_col=H('#74e6ff'), rim_energy=2.0,
             fill_dir=(-0.3, 0.8, -0.2), fill_col=H('#8a7cff'), fill_energy=0.0,
             w_top=H('#7f93e8'), w_mid=H('#3a4a96'), w_bot=H('#10163a'), w_strength=1.05)
GRADE = dict(lift=(0.98, 0.99, 1.03), gamma=(1.0, 1.0, 1.0), gain=(0.99, 1.0, 1.05), sat=1.10, contrast=0.07)


def make_generic(build_fn, parts_fn, kind, vi):
    reset_scene()
    t0 = time.time()
    F = build_fn(kind, vi)
    cv = F['cv']
    mat = surface_material('Surf', grain=0.35, grain_scale=300.0)
    H_ = F['H'].astype(np.float32)
    attrs = pack_attrs(H_, F['rgh'], F['mtl'], F['emi'])
    if 'trn' in F:
        attrs['trn'] = F['trn'].astype(np.float32)
    field_mesh('terrain', cv, H_, to_lin(np.clip(F['col'], 0, 1)), attrs, F['cov'].astype(np.float32), mat)
    PS, PG, PC = parts_fn(F, kind, vi)
    PS.build(mat)
    glass = glass_material('Glass', rough=0.03, ior=1.5)
    PG.build(glass)
    PC.build(mat)
    print(' built', round(time.time() - t0, 1), flush=True)
    pic = render_canvas(cv, cv.name, LIGHT, GRADE, samples=96, kuwa=3, kuwa_mix=0.7, quick=QUICK, glow=0.55, glow_kw=dict(thresh=0.66, sat_min=0.15))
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
