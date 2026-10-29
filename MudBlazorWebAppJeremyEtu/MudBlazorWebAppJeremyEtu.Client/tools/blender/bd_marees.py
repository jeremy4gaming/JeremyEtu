"""Backdrop layers of the theme MAREES (copper water wheels, aqueduct, turquoise water, terracotta, warm dusk) for Journey Next.

Blender is used as an OFFLINE RENDERER (see bd_common2.py): every layer is a lit 3D scene (numpy high-poly meshes + modifiers, procedural
shader nodes, sun + cool rim light, EEVEE Next / Cycles), seen by an orthographic camera, post-processed with numpy (depth haze, DOF
blur, water reflections, foam) and the Blender compositor (anisotropic Kuwahara painterly filter, bloom) and graded.
Everything is deterministic (fixed seeds), no external image.  Original design: a sun-baked copper-and-terracotta harbour at dusk.

usage: tools/blender/run.sh tools/blender/bd_marees.py -- [--layers sky,far,...] [--q prev|final] [--engine EEVEE|CYCLES] [--scale 0.4]
Output: wwwroot/img/journey-next/marees/ (final) or <scratch>/prev/marees (preview).
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bd_common2 import *  # noqa: E402,F401

THEME = 'marees'
P = 48.0
HEIGHT = 30.0
OPTS = parse_args()
Q = OPTS['q']
SCALE = OPTS['scale'] or (1.0 if Q == 'final' else 0.34)
HZ = float(os.environ.get('BD_HZ', '1.0'))      # debug: multiplies every haze amount

# --- palette --------------------------------------------------------------------------------------------------------
SUN_DIR = Vector((0.62, 0.40, -0.30)).normalized()        # direction light TRAVELS (from upper-left-front, low dusk sun)
SUN_COL = (1.0, 0.72, 0.46)
RIM_DIR = Vector((-0.55, -0.60, -0.15)).normalized()
RIM_COL = (0.35, 0.78, 0.85)
SUN_POS = (17.0, 7.9)                                      # (x, world y) of the sun disc in the sky layer


# ======================================================================================================================
# SKY
# ======================================================================================================================
def cloud_puff_cluster(name, rng, cx, cz, cy, w, h, n, mat, coll_):
    """A soft cumulus: n sphere puffs on a flat-bottomed ellipse, noise displaced."""
    mb = MB(name)
    ico = None
    for i in range(n):
        u = rng.r(-1, 1)
        rr = rng.r(0.45, 1.0) * (1 - 0.55 * abs(u)) * h
        px = cx + u * w * 0.5 + rng.r(-0.3, 0.3)
        pz = cz + rr * rng.r(0.15, 0.9) * 0.9
        py = cy + rng.r(-6, 6)
        sub = 4
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
        v = np.array([vv.co[:] for vv in bm.verts], dtype=np.float64)
        f = np.array([[l.vert.index for l in fc.loops] for fc in bm.faces], dtype=np.int64)
        bm.free()
        sd = rng.i(0, 9999)
        d = (fbm(v[:, 0] * 1.7 + sd, v[:, 1] * 1.7, v[:, 2] * 1.7, seed=7, octaves=4) - 0.5) * 0.55
        r = 1.0 + d
        pv = v * r[:, None]
        pv[:, 2] = np.where(pv[:, 2] < -0.3, -0.3 + (pv[:, 2] + 0.3) * 0.25, pv[:, 2])      # flat-ish bottoms
        sc3 = np.array([rr * rng.r(1.0, 1.35), rr * 0.8, rr * rng.r(0.85, 1.05)])
        pv = pv * sc3 + np.array([px, py, pz])
        mb.add(pv, f, h=np.clip((pv[:, 2] - cz) / max(h, 1e-3), 0, 1))
    return mb.obj(mat=mat, collection=coll_)


def build_sky(L, sc):
    setup_world([(0.0, '#e8a089'), (0.42, '#ffc9a0'), (0.52, '#ffe0bc'), (0.75, '#8fb8d0'), (1.0, '#4d86b4')], strength=1.0)
    cs = coll('objs')
    m = new_mat('SkyPlane')
    nb = NB(m)
    pos = nb.geo('Position')
    x, y, z = nb.sep(pos)
    u = nb.mapfloat(z, WL_FAR - 0.3, 11.2, 0.0, 1.0)
    base = nb.ramp(u, [(0.0, '#ffe9c4'), (0.1, '#ffd09c'), (0.24, '#fbac8e'), (0.4, '#e08fa0'), (0.55, '#9d94bb'),
                       (0.72, '#4f90b4'), (0.88, '#256c9c'), (1.0, '#184a80')])
    xs, zs = SUN_POS
    dx = nb.sub(nb.math('FLOORED_MODULO', nb.add(nb.sub(x, xs), P / 2), P), P / 2)
    dz = nb.sub(z, zs)
    d2 = nb.add(nb.mul(dx, dx), nb.mul(dz, dz))
    halo_wide = nb.math('EXPONENT', nb.mul(d2, -1.0 / (2 * 9.0 ** 2)))
    halo_mid = nb.math('EXPONENT', nb.mul(d2, -1.0 / (2 * 2.4 ** 2)))
    col = nb.mixc(base, nb.rgb('#ffcf92'), nb.mul(halo_wide, 0.7))
    col = nb.mixc(col, nb.rgb('#ffe3b0'), nb.mul(halo_mid, 0.8))
    em = nb.n('ShaderNodeEmission', Strength=1.0)
    nb.links.new(col, em.inputs['Color'])
    # sun disc (HDR) for bloom, partly veiled by the low cloud
    disc = nb.smooth(nb.math('SQRT', d2), 0.95, 0.5)
    em2 = nb.n('ShaderNodeEmission', Strength=9.0)
    nb.links.new(nb.rgb('#fff0c0'), em2.inputs['Color'])
    mixs = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.mul(disc, 0.85), mixs.inputs[0])
    nb.links.new(em.outputs[0], mixs.inputs[1])
    nb.links.new(em2.outputs[0], mixs.inputs[2])
    nb.finish(mixs)
    plane = MB('skyplane')
    x0, x1, z0, z1 = -L.margin - 8, P + L.margin + 8, L.yb - 4, L.yb + L.H + 4
    plane.add([(x0, 300, z0), (x1, 300, z0), (x1, 300, z1), (x0, 300, z1)], np.array([[0, 1, 2, 3]]))
    plane.obj(mat=m, collection=cs, recalc=False)
    return ['objs']


# ======================================================================================================================
# materials
# ======================================================================================================================
def rig(ambient=None, key=3.4, rim=1.1, key_size=3.0, mood='warm'):
    """Common lighting: warm low sun from the upper-left-front, cool turquoise rim from the back-right, gradient world.
    mood 'dusk' = shaded near layers (cool teal ambient, weak key, strong warm rim)."""
    if mood == 'dusk':
        amb = ambient or [(0.0, '#1d4d58'), (0.40, '#c9876f'), (0.52, '#e8b08c'), (0.72, '#4f86a0'), (1.0, '#2c5c88')]
        setup_world(amb, strength=0.5)
        sun_light(SUN_DIR, key, (1.0, 0.66, 0.38), key_size, 'key')
        sun_light(Vector((0.55, -0.55, -0.30)), rim * 1.6, (1.0, 0.60, 0.30), 4.0, 'warmrim')   # low sun glow from behind-left (travels towards the camera)
        sun_light(RIM_DIR, rim, RIM_COL, 8.0, 'rim')
    else:
        setup_world(ambient or [(0.0, '#2a6f7a'), (0.40, '#e7a98a'), (0.50, '#ffd2a2'), (0.72, '#7fb0bd'), (1.0, '#3a7da0')], strength=0.62)
        sun_light(SUN_DIR, key * 1.25, SUN_COL, key_size, 'key')
        sun_light(RIM_DIR, rim, RIM_COL, 8.0, 'rim')


def rough(ob, strength=0.05, scale=0.5, depth=3, seed=0):
    """Pit / chip the surface with a displace modifier (after subdivision): breaks the perfect brick silhouettes."""
    d = displace(ob, strength, scale=scale, depth=depth, mid=0.5, coords='OBJECT', name='rough')
    return d


def mat_stone(name, wl, tint=None, wet=1.0, roughness=0.86, pal='terra'):
    m = new_mat(name)
    nb = NB(m)
    pos = nb.coord('Object')
    gz = nb.sep(nb.geo('Position'))[2]
    rnd = nb.attr('rand')
    PALS = {'terra': [(0.0, '#eab088'), (0.25, '#e09a70'), (0.55, '#cf7e5c'), (0.8, '#c06c52'), (1.0, '#a85a4e')],
            'sand': [(0.0, '#fbe6bd'), (0.3, '#f2cf9e'), (0.6, '#e6b583'), (0.85, '#d99d75'), (1.0, '#c98a6a')],
            'rose': [(0.0, '#f2c3a8'), (0.3, '#e5a88f'), (0.6, '#d48a7a'), (0.85, '#bf7080'), (1.0, '#a85d78')]}
    base = nb.ramp(rnd, PALS[pal])
    if tint:
        base = nb.mixc(base, nb.rgb(tint), 0.35)
    n1 = nb.noise(pos, 1.6, 6, 0.6, distort=0.35)
    n2 = nb.noise(pos, 14.0, 5, 0.6)
    n3 = nb.noise(pos, 60.0, 3, 0.5)
    streak = nb.noise(nb.mapping(pos, scale=(1.0, 1.0, 0.07)), 2.2, 4, 0.55, distort=0.2)
    col = base
    col = nb.mixc(col, nb.rgb('#f8dcae'), nb.mul(nb.smooth(n1, 0.45, 0.8), 0.22))
    col = nb.mixc(col, nb.rgb('#6a4146'), nb.mul(nb.smooth(n1, 0.55, 0.88), 0.38))
    col = nb.mixc(col, nb.rgb('#4a2f3c'), nb.mul(nb.smooth(streak, 0.56, 0.82), 0.5))
    col = nb.mixc(col, nb.rgb('#f6d4a0'), nb.mul(nb.smooth(n2, 0.62, 0.8), 0.22))
    col = nb.mixc(col, nb.rgb('#3c8c82'), nb.mul(nb.smooth(nb.mul(streak, nb.sub(1.0, n2)), 0.52, 0.72), 0.3))     # verdigris runs
    wetm = nb.mul(nb.smooth(gz, wl + 1.7, wl - 0.2), wet)
    algae = nb.mixc(nb.rgb('#2e7f73'), nb.rgb('#8fcf9a'), nb.smooth(n2, 0.45, 0.75))
    col = nb.mixc(col, algae, nb.mul(wetm, nb.add(nb.mul(nb.smooth(n1, 0.35, 0.7), 0.7), 0.15)))
    col = nb.mixc(col, nb.rgb('#f4ead2'), nb.mul(nb.smooth(nb.sub(1.0, nb.math('ABSOLUTE', nb.sub(gz, wl + 2.2))), 0.7, 1.0), nb.mul(nb.smooth(n3, 0.5, 0.8), 0.45)))   # salt bloom
    ao = nb.n('ShaderNodeAmbientOcclusion', Distance=0.9, p_samples=8)
    col = nb.mixc(col, nb.mixc(col, nb.rgb('#3a2840'), 0.65), nb.sub(1.0, ao.outputs['AO']), blend='MIX')
    hgt = nb.add(nb.mul(n2, 0.5), nb.mul(n3, 0.3))
    hgt = nb.add(hgt, nb.mul(n1, 0.25))
    nrm = nb.bump(hgt, 0.7, 0.05)
    bs = nb.principled(Roughness=nb.mixf(roughness, 0.4, wetm), Specular_IOR_Level=0.3, Subsurface_Weight=0.05)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(nrm, bs.inputs['Normal'])
    nb.finish(bs)
    return m


def mat_copper(name, wl=0.0, patina=0.6, tint=None):
    m = new_mat(name)
    nb = NB(m)
    pos = nb.coord('Object')
    gz = nb.sep(nb.geo('Position'))[2]
    rnd = nb.attr('rand')
    n_big = nb.noise(pos, 0.55, 6, 0.6, distort=0.5)
    n_str = nb.noise(nb.mapping(pos, scale=(1.0, 1.0, 0.14)), 1.9, 5, 0.55, distort=0.3)
    n_fine = nb.noise(pos, 48.0, 4, 0.55)
    dents = nb.voronoi(pos, 9.0, 'F1', 1.0, 'Distance')
    mask = nb.add(nb.add(nb.mul(n_big, 0.5), nb.mul(n_str, 0.5)), nb.mul(nb.sub(rnd, 0.5), 0.35))
    mask = nb.add(mask, nb.mul(nb.smooth(gz, wl + 2.2, wl - 0.3), 0.28))
    mask = nb.add(mask, patina - 0.55)
    pm = nb.smooth(mask, 0.5, 0.64)
    cu = nb.ramp(n_fine, [(0.0, '#5a2a1e'), (0.45, '#b8683c'), (1.0, '#e89a62')])
    pa = nb.ramp(nb.add(nb.mul(n_fine, 0.6), nb.mul(n_str, 0.4)), [(0.0, '#176557'), (0.5, '#38b095'), (1.0, '#a6e9cf')])
    col = nb.mixc(cu, pa, pm)
    ao = nb.n('ShaderNodeAmbientOcclusion', Distance=0.6, p_samples=8)
    col = nb.mixc(col, nb.mixc(col, nb.rgb('#2a1d35'), 0.7), nb.sub(1.0, ao.outputs['AO']))
    hgt = nb.add(nb.mul(nb.sub(1.0, nb.smooth(dents, 0.0, 0.35)), 0.35), nb.mul(n_fine, 0.35))
    nrm = nb.bump(hgt, 0.4, 0.03)
    bs = nb.principled(Metallic=nb.sub(1.0, nb.mul(pm, 0.88)), Roughness=nb.add(nb.mixf(0.3, 0.72, pm), nb.mul(n_fine, 0.12)))
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(nrm, bs.inputs['Normal'])
    nb.finish(bs)
    return m


def mat_roof(name, polar=True, scale_w=0.36, row_h=0.27, c1='#e07a48', c2='#b44f3c', cm='#4a2a35', mossy=0.35):
    m = new_mat(name)
    nb = NB(m)
    pos = nb.coord('Object')
    x, y, z = nb.sep(pos)
    if polar:
        ang = nb.math('ARCTAN2', y, x)
        vec = nb.comb(nb.mul(ang, 2.2), nb.mul(z, 1.0), 0.0)
    else:
        vec = nb.comb(x, z, 0.0)
    br = nb.n('ShaderNodeTexBrick', Scale=1.0, Mortar_Size=0.03, Mortar_Smooth=0.4, Bias=0.0, Brick_Width=scale_w, Row_Height=row_h,
              p_offset=0.5, p_offset_frequency=2, Color1=c1, Color2=c2, Mortar=cm)
    nb.links.new(vec, br.inputs['Vector'])
    n1 = nb.noise(pos, 1.3, 4, 0.5)
    n2 = nb.noise(pos, 9.0, 4, 0.5)
    col = nb.mixc(br.outputs['Color'], nb.rgb('#f6b072'), nb.mul(nb.smooth(n1, 0.45, 0.85), 0.45))
    col = nb.mixc(col, nb.rgb('#4a8a72'), nb.mul(nb.smooth(n2, 0.62, 0.85), mossy))
    nrm = nb.bump(br.outputs['Fac'], 0.7, 0.07)
    bs = nb.principled(Roughness=0.68)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(nrm, bs.inputs['Normal'])
    nb.finish(bs)
    return m


def mat_glow(name, c0='#ffcf7a', c1='#ff8f3a', strength=5.0):
    m = new_mat(name)
    nb = NB(m)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    u, v, w = nb.sep(uv)
    col = nb.mixc(nb.rgb(c0), nb.rgb(c1), nb.smooth(v, 0.15, 0.95))
    em = nb.n('ShaderNodeEmission', Strength=strength)
    nb.links.new(col, em.inputs['Color'])
    nb.finish(em)
    return m


def mat_dark(name, color='#2c2438'):
    m = new_mat(name)
    nb = NB(m)
    bs = nb.principled(Base_Color=color, Roughness=0.9)
    nb.finish(bs)
    return m


def mat_wood(name, wl=0.0):
    m = new_mat(name)
    nb = NB(m)
    pos = nb.coord('Object')
    rnd = nb.attr('rand')
    grain = nb.noise(nb.mapping(pos, scale=(1.0, 1.0, 0.1)), 7.0, 5, 0.55, distort=0.4)
    base = nb.ramp(rnd, [(0.0, '#6d4328'), (0.5, '#935a35'), (1.0, '#b5774a')])
    col = nb.mixc(base, nb.rgb('#3a2418'), nb.mul(nb.smooth(grain, 0.4, 0.8), 0.5))
    gz = nb.sep(nb.geo('Position'))[2]
    wetm = nb.smooth(gz, wl + 1.0, wl - 0.2)
    col = nb.mixc(col, nb.rgb('#25423f'), nb.mul(wetm, 0.55))
    nrm = nb.bump(grain, 0.5, 0.03)
    bs = nb.principled(Roughness=0.72)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(nrm, bs.inputs['Normal'])
    nb.finish(bs)
    return m


def mat_leaf(name, c_lo='#2c8a6c', c_hi='#e6ec9c', translucency=0.6):
    """Reed blades: gradient along the blade ('t'), per-blade variation, strong translucency (backlit by the low sun)."""
    m = new_mat(name)
    nb = NB(m)
    t = nb.attr('t')
    rnd = nb.attr('rand')
    col = nb.ramp(t, [(0.0, c_lo), (0.5, '#78c47c'), (1.0, c_hi)])
    col = nb.mixc(col, nb.rgb('#d8bc6a'), nb.mul(nb.smooth(rnd, 0.65, 1.0), 0.55))
    bs = nb.principled(Roughness=0.55, Subsurface_Weight=0.35)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(col, bs.inputs['Emission Color'])
    nb.links.new(nb.val(0.35), bs.inputs['Emission Strength'])
    tl = nb.n('ShaderNodeBsdfTranslucent')
    nb.links.new(nb.mixc(col, nb.rgb('#f0f4a8'), 0.4), tl.inputs['Color'])
    mx = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.val(translucency), mx.inputs[0])
    nb.links.new(bs.outputs[0], mx.inputs[1])
    nb.links.new(tl.outputs[0], mx.inputs[2])
    nb.finish(mx)
    return m


# ======================================================================================================================
# masonry builders
# ======================================================================================================================
def ashlar(mb, rng, xa, xb, z0, z1, y0, y1, row_h, wmin, wmax, gap=0.035, skip=None, rows_jitter=0.0, row_seed=0):
    """Course-laid block wall filling [xa,xb] x [z0,z1].  skip(zlo, zhi) -> list of (xs, xe) intervals to leave open."""
    nrow = max(1, int(round((z1 - z0) / row_h)))
    rh = (z1 - z0) / nrow
    corners, rand = [], []
    for r in range(nrow):
        za, zb = z0 + r * rh, z0 + (r + 1) * rh
        rr = Rng(row_seed * 131 + r * 17 + 3)
        # random block widths, row offset
        x = xa - (rr.f() * wmin if r % 2 else 0.0)
        segs = []
        while x < xb:
            w = rr.r(wmin, wmax)
            segs.append((x, x + w))
            x += w
        holes = skip(za, zb) if skip else []
        for (s0, s1) in segs:
            s0c, s1c = max(s0, xa), min(s1, xb)
            if s1c - s0c < 0.12:
                continue
            pieces = [(s0c, s1c)]
            for (h0, h1) in holes:
                np_ = []
                for (p0, p1) in pieces:
                    if p1 <= h0 or p0 >= h1:
                        np_.append((p0, p1))
                    else:
                        if p0 < h0 - 0.12:
                            np_.append((p0, h0))
                        if p1 > h1 + 0.12:
                            np_.append((h1, p1))
                pieces = np_
            for (p0, p1) in pieces:
                corners.append([p0, p1, y0 + rr.r(-0.03, 0.03), y1, za + rr.r(-0.01, 0.01), zb])
                rand.append(rr.f())
    if not corners:
        return
    cn = np.array(corners)
    c = rect_corners(cn[:, 0], cn[:, 1], cn[:, 2], cn[:, 3], cn[:, 4], cn[:, 5])
    mb.hexa(shrink(c, gap), rand=np.array(rand))


def voussoir_ring(mb, rng, cx, cz, r_in, r_out, y0, y1, n, a0=0.0, a1=math.pi, gap=0.03, protrude=0.05):
    ang = np.linspace(a0, a1, n + 1)
    corners, rand = [], []
    for i in range(n):
        ra, rb = ang[i], ang[i + 1]
        ro = r_out + (0.08 if i % 2 else 0.0)
        if i == n // 2:
            ro = r_out + 0.18
        pts = lambda a, y, r: (cx + r * math.cos(a), y, cz + r * math.sin(a))
        cs = [pts(ra, y0 - protrude, r_in), pts(rb, y0 - protrude, r_in), pts(rb, y1, r_in), pts(ra, y1, r_in),
              pts(ra, y0 - protrude, ro), pts(rb, y0 - protrude, ro), pts(rb, y1, ro), pts(ra, y1, ro)]
        corners.append(cs)
        rand.append(rng.f())
    c = np.array(corners)
    mb.hexa(shrink(c, gap), rand=np.array(rand))


def build_aqueduct(cs, wl, L, seed=5, pitch=4.8, nb_=10, depth=1.7, mat_stone_=None):
    """Two-tier arcade of terracotta/sandstone ashlar, voussoir arches, cornices, buttress caps, a channel and copper-clad top.
    One object per period (bays at i*pitch .. (i+1)*pitch); duplicated at +-P by the caller.  Authored with the waterline at wl."""
    rng = Rng(seed)
    mb = MB('aqueduct')
    bk = MB('aq_back')
    y0, y1 = -depth * 0.5, depth * 0.5
    zb = wl - 2.2
    r1 = 1.55
    spring1 = wl + 2.0
    ring1 = 0.62
    cornice1 = spring1 + r1 + ring1 + 0.55
    r2, ring2 = 0.7, 0.36
    spring2 = cornice1 + 0.5 + 0.95
    top2 = spring2 + r2 + ring2 + 0.35
    for i in range(nb_):
        xc = i * pitch + pitch / 2

        def skip1(za, zb_, xc=xc):
            if zb_ <= spring1:
                return [(xc - r1, xc + r1)]
            dz_far = zb_ - spring1
            if dz_far >= r1 + ring1:
                return []
            w_out = math.sqrt(max(0.0, (r1 + ring1) ** 2 - dz_far ** 2))
            return [(xc - w_out, xc + w_out)]
        ashlar(mb, rng, xc - pitch / 2, xc + pitch / 2, zb, cornice1, y0, y1, 0.55, 0.9, 1.9, gap=0.03, skip=skip1, row_seed=100 + i)
        ashlar(bk, rng, xc - pitch / 2, xc + pitch / 2, zb, cornice1, y1 - 0.25, y1 - 0.05, 0.3, 90.0, 90.0, gap=0.0, skip=skip1, row_seed=9)
        voussoir_ring(mb, rng, xc, spring1, r1, r1 + ring1, y0, y1, 13, gap=0.035, protrude=0.16)
        # pier buttress cap: a slightly wider block course at the spring line
        for sx in (-1, 1):
            cap = rect_corners(xc + sx * (r1 - 0.02) - 0.22 + (0.0 if sx < 0 else 0.0), xc + sx * (r1 - 0.02) + 0.22, y0 - 0.1, y1 + 0.05, spring1 - 0.12, spring1 + 0.08)
            mb.hexa(shrink(cap, 0.02), rand=rng.f())
        cn = rect_corners(xc - pitch / 2 - 0.02, xc + pitch / 2 + 0.02, y0 - 0.34, y1 + 0.1, cornice1, cornice1 + 0.5)
        mb.hexa(shrink(cn, 0.025), rand=rng.f())
        for j in range(2):
            xc2 = xc - pitch / 4 + j * pitch / 2

            def skip2(za, zb_, xc2=xc2):
                if zb_ <= spring2:
                    return [(xc2 - r2, xc2 + r2)]
                dz_far = zb_ - spring2
                if dz_far >= r2 + ring2:
                    return []
                w_out = math.sqrt(max(0.0, (r2 + ring2) ** 2 - dz_far ** 2))
                return [(xc2 - w_out, xc2 + w_out)]
            ashlar(mb, rng, xc2 - pitch / 4, xc2 + pitch / 4, cornice1 + 0.5, top2, y0 + 0.1, y1 - 0.1, 0.45, 0.8, 1.5, gap=0.03, skip=skip2, row_seed=300 + i * 2 + j)
            ashlar(bk, rng, xc2 - pitch / 4, xc2 + pitch / 4, cornice1 + 0.5, top2, y1 - 0.3, y1 - 0.12, 0.3, 90.0, 90.0, gap=0.0, skip=skip2, row_seed=9)
            voussoir_ring(mb, rng, xc2, spring2, r2, r2 + ring2, y0 + 0.1, y1 - 0.1, 9, protrude=0.12)
        cn = rect_corners(xc - pitch / 2 - 0.02, xc + pitch / 2 + 0.02, y0 - 0.42, y1 + 0.25, top2, top2 + 0.42)
        mb.hexa(shrink(cn, 0.025), rand=rng.f())
        cn = rect_corners(xc - pitch / 2, xc + pitch / 2, y0 - 0.1, y0 + 0.4, top2 + 0.42, top2 + 0.95)
        mb.hexa(shrink(cn, 0.025), rand=rng.f())
    ob = mb.obj(mat=mat_stone_, collection=cs, recalc=True)
    bevel(ob, 0.06, 2, 50)
    subsurf(ob, 1 if Q != 'final' else 2)
    rough(ob, 0.045, 0.45)
    info = dict(top=top2 + 0.95, spring1=spring1, r1=r1, cornice1=cornice1, spring2=spring2)
    iv = MB('aq_ivy')
    for i in range(nb_):
        xs_ = i * pitch + pitch * (0.1 + 0.8 * rng.arr(3))
        ivy_hang(iv, rng, xs_, cornice1 - 0.05, y0 - 0.45, 0.5 + rng.arr(3) * 1.4, blob=0.17)
        xs2 = i * pitch + pitch * (0.1 + 0.8 * rng.arr(2))
        ivy_hang(iv, rng, xs2, top2 + 0.0, y0 - 0.5, 0.4 + rng.arr(2) * 0.9, blob=0.13, tint0=0.1)
    ivo = iv.obj(mat=mat_ivy('ivyA'), collection=cs)
    info['ivy'] = ivo
    info['back'] = bk.obj(mat=mat_dark('mortarA', '#5a3a42'), collection=cs)
    return ob, info


# ======================================================================================================================
# copper water wheel
# ======================================================================================================================
def lathe_y(profile, seg):
    """Revolve profile [(r, y)] around the Y axis -> verts, faces (XZ is the wheel plane)."""
    prof = np.asarray(profile, dtype=np.float64)
    ang = np.arange(seg) / seg * TAU
    X = prof[None, :, 0] * np.cos(ang)[:, None]
    Z = prof[None, :, 0] * np.sin(ang)[:, None]
    Y = np.broadcast_to(prof[None, :, 1], (seg, len(prof)))
    return np.stack([X, Y, Z], axis=-1).reshape(-1, 3), grid_faces(seg, len(prof), wrap_u=True)


def ring_profile(r0, r1, y0, y1, bevel_=0.05):
    b = bevel_
    return [(r0 + b, y0), (r1 - b, y0), (r1, y0 + b), (r1, y1 - b), (r1 - b, y1), (r0 + b, y1), (r0, y1 - b), (r0, y0 + b), (r0 + b, y0)]


def build_wheel(cs, mat_cu, mat_wood, R=5.0, depth=1.9, n_spokes=12, n_pad=16, rot=0.2, seed=1, cu_mat2=None):
    """Giant copper bucket wheel, axis along Y (we look at its face): open-fronted rim with swept copper buckets visible between two
    riveted copper bands, double spoke sets, tie rings, a bossed hub.  Returns (copper object, wood object) at the wheel centre."""
    rng = Rng(seed)
    cu = MB('wheel_cu')
    wd = MB('wheel_wood')
    yf, yb = -depth / 2, depth / 2
    seg = 160
    bw = 1.05                                             # radial width of the bucket zone
    # outer and inner rim bands on both faces (copper), a thin outer lip
    for (ya, yb_) in ((yf, yf + 0.3), (yb - 0.3, yb)):
        v, f = lathe_y(ring_profile(R - 0.34, R, ya, yb_, 0.07), seg)
        cu.add(v, f, rand=0.2)
        v, f = lathe_y(ring_profile(R - bw - 0.16, R - bw + 0.06, ya + 0.02, yb_ - 0.02, 0.04), seg)
        cu.add(v, f, rand=0.7)
    # dark drum behind the buckets + outer cladding between the bands
    v, f = lathe_y([(R - bw, yf + 0.2), (R - bw, yb - 0.2), (R - 0.3, yb - 0.2)], seg)
    wd.add(v, f, rand=0.15)
    v, f = lathe_y([(R, yf + 0.25), (R, yb - 0.25)], seg)
    wd.add(v, f, rand=0.35)
    # buckets: back board (angled) + bucket floor; both span the width between the shrouds
    for k in range(n_pad):
        a = rot + k / n_pad * TAU
        a2 = a + 0.5
        pa = np.array([[(R - 0.3) * math.cos(a), (R - 0.3) * math.sin(a)]])
        pb = np.array([[(R - bw + 0.1) * math.cos(a2), (R - bw + 0.1) * math.sin(a2)]])
        wd.hexa(bar_corners(pa, pb, 0.2, depth - 0.7, 0.0), rand=rng.f())
        pc = np.array([[(R - 0.3) * math.cos(a + 0.5 + 0.34), (R - 0.3) * math.sin(a + 0.5 + 0.34)]])
        cu.hexa(bar_corners(pb, pc, 0.16, depth - 0.66, 0.0), rand=rng.f())
    # spokes: two sets (front/back) + tie rings
    for side, yy in ((-1, yf + 0.3), (1, yb - 0.3)):
        for k in range(n_spokes):
            a = rot + (k + (0.5 if side > 0 else 0.0)) / n_spokes * TAU
            p0 = np.array([[0.7 * math.cos(a), 0.7 * math.sin(a)]])
            p1 = np.array([[(R - bw - 0.05) * math.cos(a), (R - bw - 0.05) * math.sin(a)]])
            cu.hexa(bar_corners(p0, p1, 0.30, 0.26, yy), rand=rng.f())
            r_m = R * 0.5
            a2 = a + TAU / n_spokes
            q0 = np.array([[r_m * math.cos(a), r_m * math.sin(a)]])
            q1 = np.array([[r_m * math.cos(a2), r_m * math.sin(a2)]])
            cu.hexa(bar_corners(q0, q1, 0.14, 0.18, yy), rand=rng.f())
    for yy in (yf + 0.28, yb - 0.28):
        v, f = lathe_y(ring_profile(R * 0.5 - 0.16, R * 0.5 + 0.16, yy - 0.12, yy + 0.12, 0.04), 96)
        cu.add(v, f, rand=0.5)
    hub = [(0.0, yf - 0.55), (0.35, yf - 0.5), (0.72, yf - 0.28), (0.9, yf - 0.05), (0.95, yf + 0.2), (0.85, yb * 0.2), (0.85, yb - 0.2), (0.95, yb - 0.1),
           (0.9, yb + 0.1), (0.5, yb + 0.12), (0.0, yb + 0.12)]
    v, f = lathe_y(hub, 64)
    cu.add(v, f, rand=0.65)
    for k in range(8):
        a = k / 8 * TAU + rot
        c = np.array([[0.62 * math.cos(a), yf - 0.34, 0.62 * math.sin(a)]])
        add_spheres(cu, c, 0.1, 1, rand=0.9)
    for yy in (yf - 0.01, yb + 0.01):
        n = 56
        ang = np.arange(n) / n * TAU + rot * 0.3
        cc = np.stack([(R - 0.17) * np.cos(ang), np.full(n, yy), (R - 0.17) * np.sin(ang)], axis=1)
        add_spheres(cu, cc, 0.055, 1, rand=0.95)
    ob_cu = cu.obj(mat=mat_cu, collection=cs)
    bevel(ob_cu, 0.025, 2, 50)
    subsurf(ob_cu, 1 if Q != 'final' else 2)
    ob_wd = wd.obj(mat=mat_wood, collection=cs)
    bevel(ob_wd, 0.02, 2, 50)
    subsurf(ob_wd, 1)
    return ob_cu, ob_wd


# ======================================================================================================================
# towers, roofs, windows, houses
# ======================================================================================================================
def poly_mesh(name, pts_xz, y, mat, coll_, flip=False, uv_scale=None):
    """Flat polygon (XZ plane at depth y) triangulated as a fan around the centroid; UV 0..1 over its bbox."""
    pts = np.asarray(pts_xz, dtype=np.float64)
    c = pts.mean(axis=0)
    n = len(pts)
    verts = np.vstack([[c[0], y, c[1]]] + [[p[0], y, p[1]] for p in pts])
    faces = [[0, 1 + i, 1 + (i + 1) % n] for i in range(n)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], faces)
    uvl = mesh.uv_layers.new(name='UVMap')
    mn, mx = pts.min(axis=0), pts.max(axis=0)
    uvs = []
    for f in faces:
        for vi in f:
            uvs.append(((verts[vi][0] - mn[0]) / max(1e-6, mx[0] - mn[0]), (verts[vi][2] - mn[1]) / max(1e-6, mx[1] - mn[1])))
    uvl.data.foreach_set('uv', np.array(uvs, dtype=np.float32).ravel())
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    coll_.objects.link(ob)
    ob.data.materials.append(mat)
    return ob


def arch_pts(cx, zb, w, h_total, n=14):
    """Outline of an arched window: rectangle with a semicircular head, counter-clockwise."""
    r = w / 2
    pts = [(cx - r, zb), (cx + r, zb), (cx + r, zb + h_total - r)]
    for i in range(1, n):
        a = i / n * math.pi
        pts.append((cx + r * math.cos(a), zb + h_total - r + r * math.sin(a)))
    pts.append((cx - r, zb + h_total - r))
    return pts


def add_window(cs, mats, cx, zb, w, h, y, stone_mb, rng, frame=0.16, glow=True, mull=True, zoff=0.0):
    """Arched window: stone frame (voussoirs) added to `stone_mb`; returns the glowing pane + mullion objects."""
    out = []
    pts = arch_pts(cx, zb, w, h)
    if glow:
        g_ = poly_mesh('win', pts, y + 0.02, mats['glow'], cs)
        g_.location.z = zoff
        out.append(g_)
    r = w / 2
    zs = zb + h - r
    voussoir_ring(stone_mb, rng, cx, zs, r, r + frame, y - 0.02, y + 0.16, 9, protrude=0.06, gap=0.012)
    for sx in (-1, 1):
        jb = rect_corners(cx + sx * (r + frame / 2) - frame / 2, cx + sx * (r + frame / 2) + frame / 2, y - 0.08, y + 0.16, zb - 0.05, zs)
        stone_mb.hexa(shrink(jb, 0.01), rand=rng.f())
    sl = rect_corners(cx - r - frame * 1.3, cx + r + frame * 1.3, y - 0.2, y + 0.18, zb - 0.16, zb - 0.02)
    stone_mb.hexa(shrink(sl, 0.01), rand=rng.f())
    if mull:
        mb = MB('mull')
        mb.hexa(rect_corners(cx - 0.025, cx + 0.025, y - 0.03, y + 0.05, zb, zs + r), rand=0.0)
        mb.hexa(rect_corners(cx - r, cx + r, y - 0.03, y + 0.05, zs - 0.45 - 0.025, zs - 0.45 + 0.025), rand=0.0)
        o = mb.obj(mat=mats['dark'], collection=cs)
        o.location.z = zoff
        out.append(o)
    return out


def build_tower(cs, mats, cx, wl, R, H, seed, windows, roof_h=None, flare=0.8, name='tower', balcony=True, taper=0.05, stone='stone', roof_mat='roof'):
    """Round stone tower: courses of wedge blocks, plinth, corbelled balcony, arched glowing windows, ogee terracotta cone roof,
    copper finial.  Origin of every object is (cx, 0, wl)."""
    rng = Rng(seed)
    mb = MB(name + '_stone')
    win_mb = MB(name + '_frames')
    z0 = -1.0
    rows = int(round((H - z0) / 0.42))
    rh = (H - z0) / rows
    base_blocks = max(10, int(round(TAU * R / 0.95)))
    for r in range(rows):
        za, zb = z0 + r * rh, z0 + (r + 1) * rh
        zm = (za + zb) / 2
        rad = R * (1 - taper * zm / H) + (0.35 * max(0.0, 1 - zm / 2.5))
        nbk = base_blocks + (0 if zm > 4 else 1)
        off = (r % 2) * 0.5
        rr = Rng(seed * 97 + r)
        for k in range(nbk):
            a0 = (k + off + rr.r(-0.06, 0.06)) / nbk * TAU
            a1 = (k + 1 + off + rr.r(-0.06, 0.06)) / nbk * TAU
            am = (a0 + a1) / 2
            # skip blocks that a window cuts
            ang_deg = math.degrees(am)
            pts = lambda a, r_, z: (cx + r_ * math.cos(a), r_ * math.sin(a), z)
            ri, ro = rad - 0.45, rad
            cs_ = [pts(a0, ri, za), pts(a1, ri, za), pts(a1, ro, za), pts(a0, ro, za),
                   pts(a0, ri, zb), pts(a1, ri, zb), pts(a1, ro, zb), pts(a0, ro, zb)]
            mb.hexa(shrink(np.array([cs_]), 0.028), rand=rr.f())
    # plinth ring + band courses
    def ring_band(z0_, z1_, r0, r1, n=base_blocks * 2):
        for k in range(n):
            a0, a1 = k / n * TAU, (k + 1) / n * TAU
            pts = lambda a, r_, z: (cx + r_ * math.cos(a), r_ * math.sin(a), z)
            c8 = [pts(a0, r0, z0_), pts(a1, r0, z0_), pts(a1, r1, z0_), pts(a0, r1, z0_),
                  pts(a0, r0, z1_), pts(a1, r0, z1_), pts(a1, r1, z1_), pts(a0, r1, z1_)]
            mb.hexa(shrink(np.array([c8]), 0.012), rand=rng.f())
    ring_band(0.0, 0.35, R - 0.5, R + 0.4)
    z_top = H
    if balcony:
        ring_band(z_top - 0.1, z_top + 0.35, R - 0.3, R + 0.62)
        ring_band(z_top + 0.35, z_top + 0.55, R - 0.3, R + 0.5)
    extra = []
    for (wa, wz, ww, wh) in windows:
        # wa = angle offset from the front (deg), wz = bottom height
        ang = math.radians(-90 + wa)
        wx = cx + (R * (1 - taper * wz / H)) * math.cos(ang)
        wy = (R * (1 - taper * wz / H)) * math.sin(ang) - 0.02
        extra += add_window(cs, mats, wx, wz, ww, wh, wy, win_mb, rng, zoff=wl)
    ob = mb.obj(mat=mats[stone], collection=cs)
    ob.location = (0, 0, wl)
    bevel(ob, 0.04, 2, 55)
    subsurf(ob, 1 if Q != 'final' else 2)
    rough(ob, 0.045, 0.45)
    objs = [ob] + extra
    wf = win_mb.obj(mat=mats['stone'], collection=cs)
    wf.location = (0, 0, wl)
    bevel(wf, 0.015, 1, 55)
    objs.append(wf)
    bkt = MB(name + '_back')
    v, f, _a, _p = lathe([(R - 0.55, z0), (R - 0.18, z0), (R - 0.18 - taper * R, z_top), (R - 0.2, z_top + 0.4), (0.01, z_top + 0.4)], 40)
    bkt.add(v + np.array([cx, 0, 0]), f)
    bko = bkt.obj(mat=mats['mortar'], collection=cs)
    bko.location = (0, 0, wl)
    objs.append(bko)
    iv = MB(name + '_ivy')
    rr_ = Rng(seed + 1)
    ivy_hang(iv, rr_, cx + (rr_.arr(7) - 0.5) * R * 1.5, z_top + 0.1, -R * 0.95, rr_.arr(7) * 1.6 + 0.8, blob=0.15)
    ivy_hang(iv, rr_, cx + (rr_.arr(5) - 0.5) * R * 1.4, 2.4, -R - 0.1, rr_.arr(5) * 1.8 + 1.0, blob=0.14, tint0=0.1)
    ivo = iv.obj(mat=mat_ivy('ivyM'), collection=cs)
    ivo.location = (0, 0, wl)
    objs.append(ivo)
    # ogee cone roof (lathe) + finial
    rh_ = roof_h or R * 2.1
    zr = z_top + 0.55
    prof = [(0.0, zr + rh_ + 0.4), (0.05, zr + rh_ * 0.97), (R * 0.22, zr + rh_ * 0.78), (R * 0.45, zr + rh_ * 0.5), (R * 0.75, zr + rh_ * 0.22),
            (R * (1.0 + flare * 0.5), zr + 0.18), (R * (1.0 + flare), zr), (R * (1.0 + flare), zr - 0.12), (R * 0.9, zr - 0.12)]
    v, f, ang, par = lathe(prof, 72)
    v[:, 0] += 0.0
    mr = MB(name + '_roof')
    mr.add(v, f)
    roof = mr.obj(mat=mats[roof_mat], collection=cs)
    roof.location = (cx, 0, wl)
    subsurf(roof, 1)
    objs.append(roof)
    # copper finial: sphere + spike + pennant
    fm = MB(name + '_fin')
    add_spheres(fm, [(cx, 0, wl + zr + rh_ + 0.5)], 0.22, 2)
    fm.hexa(rect_corners(cx - 0.05, cx + 0.05, -0.05, 0.05, wl + zr + rh_ + 0.5, wl + zr + rh_ + 2.0), rand=0.3)
    fl = [(cx + 0.05, wl + zr + rh_ + 1.9), (cx + 1.5, wl + zr + rh_ + 1.55), (cx + 0.05, wl + zr + rh_ + 1.2)]
    fin = fm.obj(mat=mats['copper'], collection=cs)
    objs.append(fin)
    pen = poly_mesh(name + '_flag', fl, 0.0, mats['flag'], cs)
    objs.append(pen)
    return objs


def mat_flag(name, c0='#2fa7a6', c1='#ffbf8a'):
    m = new_mat(name)
    nb = NB(m)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    u, v, w = nb.sep(uv)
    col = nb.mixc(nb.rgb(c0), nb.rgb(c1), nb.smooth(u, 0.4, 1.0))
    em = nb.n('ShaderNodeBsdfDiffuse')
    nb.links.new(col, em.inputs['Color'])
    nb.finish(em)
    return m


def build_mill(cs, mats, x0, wl, W, Hw, seed, name='mill', windows=2, roof_ridge=2.6, wheel_gap=0.0, stone='stone', roof_mat='roof_flat'):
    """Stone mill house (long side view): ashlar wall, arched lit windows, terracotta tiled roof with copper ridge and chimney."""
    rng = Rng(seed)
    mb = MB(name + '_stone')
    wf = MB(name + '_frames')
    y0, y1 = -0.8, 0.8
    wins = []
    extra = []
    span = W / (windows + 1)
    for i in range(windows):
        wins.append(x0 + span * (i + 1))
    ww, wh = 0.95, 1.9
    wz = 1.6

    def skip(za, zb_):
        out = []
        for xw in wins:
            if zb_ > wz - 0.1 and za < wz + wh + 0.4:
                out.append((xw - ww / 2 - 0.3, xw + ww / 2 + 0.3))
        return out
    ashlar(mb, rng, x0, x0 + W, -1.0, Hw, y0, y1, 0.46, 0.8, 1.5, gap=0.025, skip=skip, row_seed=seed)
    bkm = MB(name + '_back')
    ashlar(bkm, rng, x0, x0 + W, -1.0, Hw, y1 - 0.3, y1 - 0.1, 0.3, 90.0, 90.0, gap=0.0, skip=skip, row_seed=1)
    bko = bkm.obj(mat=mats['mortar'], collection=cs)
    bko.location = (0, 0, wl)
    extra.append(bko)
    # dark filler behind windows
    for xw in wins:
        extra += add_window(cs, mats, xw, wz, ww, wh, y0 - 0.02, wf, rng, zoff=wl)
    # string course and eaves
    cn = rect_corners(x0 - 0.2, x0 + W + 0.2, y0 - 0.25, y1 + 0.2, Hw, Hw + 0.35)
    mb.hexa(shrink(cn, 0.02), rand=rng.f())
    ob = mb.obj(mat=mats[stone], collection=cs)
    ob.location = (0, 0, wl)
    bevel(ob, 0.05, 2, 55)
    subsurf(ob, 1 if Q != 'final' else 2)
    rough(ob, 0.045, 0.45)
    objs = [ob] + extra
    wfo = wf.obj(mat=mats['stone'], collection=cs)
    wfo.location = (0, 0, wl)
    bevel(wfo, 0.015, 1, 55)
    objs.append(wfo)
    iv = MB(name + '_ivy')
    rr_ = Rng(seed + 2)
    ivy_hang(iv, rr_, x0 + W * rr_.arr(9), Hw + 0.2, y0 - 0.3, rr_.arr(9) * 1.7 + 0.7, blob=0.15)
    ivy_hang(iv, rr_, x0 + W * rr_.arr(5), 2.6, y0 - 0.25, rr_.arr(5) * 1.3 + 0.6, blob=0.13, tint0=0.15)
    ivo = iv.obj(mat=mat_ivy('ivyM'), collection=cs)
    ivo.location = (0, 0, wl)
    objs.append(ivo)
    # roof: trapezoid prism (front face = tiles)
    zr = Hw + 0.35
    ov = 0.7
    pts = [(x0 - ov, zr), (x0 + W + ov, zr), (x0 + W - 0.8, zr + roof_ridge), (x0 + 0.8, zr + roof_ridge)]
    roof = MB(name + '_roof')
    yf, yb = y0 - 0.55, y1 + 0.55
    v = []
    for (px, pz) in pts:
        v.append((px, yf, pz))
    for (px, pz) in pts:
        v.append((px, yb, pz))
    roof.add(np.array(v), [np.array([[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]])])
    ro = roof.obj(mat=mats[roof_mat], collection=cs)
    ro.location = (0, 0, wl)
    bevel(ro, 0.04, 2, 40)
    subsurf(ro, 1)
    objs.append(ro)
    # ridge cap (copper) + chimney
    rc = MB(name + '_cap')
    rc.hexa(rect_corners(x0 + 0.7, x0 + W - 0.7, yf - 0.05, yb + 0.05, zr + roof_ridge, zr + roof_ridge + 0.22), rand=0.4)
    rcol = rc.obj(mat=mats['copper'], collection=cs)
    rcol.location = (0, 0, wl)
    bevel(rcol, 0.03, 1, 50)
    objs.append(rcol)
    ch = MB(name + '_chim')
    cx_ = x0 + W * 0.72
    ashlar(ch, rng, cx_ - 0.45, cx_ + 0.45, zr + 0.4, zr + roof_ridge + 1.3, -0.35, 0.35, 0.4, 0.5, 0.9, gap=0.02, row_seed=seed + 5)
    cho = ch.obj(mat=mats[stone], collection=cs)
    cho.location = (0, 0, wl)
    bevel(cho, 0.03, 1, 50)
    objs.append(cho)
    return objs, wins, zr + roof_ridge


# ======================================================================================================================
# water
# ======================================================================================================================
def water_mat(name, wl, zb, pal, sun_x=15.0, seed=0, glint=1.0, caustic=0.5, ripple=1.0):
    """Painted-sea emission shader (periodic).  pal: dict of sRGB hex: far (horizon), shallow, mid, deep, sky, hi, caustic, glint.
    t = 0 at the waterline, 1 at the bottom; perspective-like compression `dco` makes ripples smaller towards the horizon."""
    m = new_mat(name)
    nb = NB(m)
    x, y, z = nb.sep(nb.geo('Position'))
    t = nb.mapfloat(z, wl, zb, 0.0, 1.0)
    dco = nb.div(1.0, nb.add(nb.mul(t, 0.6), 0.4))
    base = nb.ramp(t, [(0.0, pal['far']), (0.05, pal['shallow']), (0.28, pal['mid']), (1.0, pal['deep'])])
    sky_mix = nb.mul(nb.pw(nb.math('MAXIMUM', nb.sub(1.0, nb.mul(t, 6.0)), 0.0), 2.0), 0.35)
    base = nb.mixc(base, nb.rgb(pal['sky']), nb.clamp01(sky_mix))
    # long swells + ripple crests (anisotropic noise on a cylinder -> periodic)
    v1 = nb.periodic(P, 1, zexpr=nb.mul(dco, 38.0))
    n_sw = nb.noise(v1, 0.16, 3, 0.5, distort=0.4)
    v2 = nb.periodic(P, 2, zexpr=nb.mul(dco, 120.0))
    n_rp = nb.noise(v2, 0.33, 2, 0.5, distort=0.55)
    lines = nb.smooth(nb.math('ABSOLUTE', nb.sub(n_rp, 0.5)), 0.06, 0.0)
    v3 = nb.periodic(P, 3, zexpr=nb.mul(dco, 190.0))
    n_rp2 = nb.noise(v3, 0.45, 2, 0.5, distort=0.4)
    lines2 = nb.smooth(nb.math('ABSOLUTE', nb.sub(n_rp2, 0.5)), 0.04, 0.0)
    col = nb.mixc(base, nb.rgb(pal['mid']), nb.mul(nb.smooth(n_sw, 0.4, 0.65), 0.55))
    col = nb.mixc(col, nb.rgb(pal['shallow']), nb.mul(lines, 0.55 * ripple))
    col = nb.mixc(col, nb.rgb(pal['hi']), nb.mul(lines2, nb.mul(0.32 * ripple, nb.sub(1.0, nb.mul(t, 0.5)))))
    # caustic net in the shallows (soft)
    cv = nb.periodic(P, 3, zexpr=nb.mul(dco, 26.0), yscale=0.0)
    ed = nb.voronoi(cv, 0.4, 'DISTANCE_TO_EDGE', 1.0, 'Distance')
    cau = nb.mul(nb.smooth(ed, 0.09, 0.0), nb.mul(nb.smooth(t, 0.0, 0.25), nb.smooth(t, 0.9, 0.35)))
    col = nb.cadd(col, nb.cscale(nb.rgb(pal['caustic']), nb.mul(cau, caustic * 0.7)))
    # sun glitter, concentrated under the sun
    dx = nb.sub(nb.math('FLOORED_MODULO', nb.add(nb.sub(x, sun_x), P / 2), P), P / 2)
    path = nb.add(nb.math('EXPONENT', nb.mul(nb.mul(dx, dx), -1.0 / (2 * 4.0 ** 2))), 0.05)
    v4 = nb.periodic(P, 4, zexpr=nb.mul(dco, 260.0))
    spk = nb.smooth(nb.noise(v4, 0.9, 1, 0.5), 0.74, 0.86)
    glow = nb.mul(nb.mul(spk, path), glint)
    col = nb.cadd(col, nb.cscale(nb.rgb(pal['glint']), nb.mul(glow, 2.2)))
    dbg = os.environ.get('BD_WDBG')
    if dbg:
        col = {'lines': lines, 'lines2': lines2, 'cau': cau, 'spk': spk, 'sw': n_sw, 'rp': n_rp}[dbg]
    em = nb.n('ShaderNodeEmission', Strength=1.0)
    nb.links.new(col, em.inputs['Color'])
    nb.finish(em)
    return m


def water_plane(cs, mat, wl, zb, L):
    mb = MB('water')
    x0, x1 = -L.margin - 8, P + L.margin + 8
    mb.add([(x0, 20, zb), (x1, 20, zb), (x1, 20, wl), (x0, 20, wl)], np.array([[0, 1, 2, 3]]))
    return mb.obj(mat=mat, collection=cs, recalc=False, smooth=False)


def reflect(L, obj, wl, strength=0.65, wob=0.35, fade_m=7.0, blur_m=0.25, tint=None, tint_k=0.35, mirror_gain=0.9):
    """Mirror image of the objects (rows above the waterline) into the rows below, wobbled by ripples, blurred and faded."""
    h, w, _ = obj.shape
    rw = int(round((wl - L.yb) * L.ppm_r))
    rw = max(1, min(rw, h - 1))
    n = min(rw, h - rw)
    refl = np.zeros_like(obj)
    refl[rw - n:rw] = obj[rw:rw + n][::-1]
    k_m = (np.arange(rw)[::-1] * 0.0)  # placeholder
    rows = np.arange(rw - n, rw)
    dist = (rw - 1 - rows) / L.ppm_r                    # metres below the waterline for each output row
    xw = col_x(L, w)[0, :, 0]
    ph = (rows * 0.071)[:, None]
    shift = (np.sin(TAU * 9 * xw[None, :] / P + ph) * 0.55 + np.sin(TAU * 23 * xw[None, :] / P - ph * 1.7) * 0.3 +
             np.sin(TAU * 51 * xw[None, :] / P + ph * 2.9) * 0.15)
    shift = shift * (wob * (0.15 + np.minimum(dist, 6.0) / 6.0) * L.ppm_r * 0.3)[:, None]
    idx = (np.arange(w)[None, :] + np.round(shift).astype(np.int64)) % w
    sec = refl[rw - n:rw]
    sec = np.take_along_axis(sec, idx[:, :, None], axis=1)
    refl[rw - n:rw] = sec
    # blur grows with distance
    b1 = gauss_blur(refl, 0, (blur_m * L.ppm_r * 1.6, blur_m * L.ppm_r * 0.55))
    b2 = gauss_blur(refl, 0, (blur_m * L.ppm_r * 3.5, blur_m * L.ppm_r * 1.4))
    mixk = np.zeros((h, 1, 1), dtype=np.float32)
    mixk[rw - n:rw, 0, 0] = np.clip(dist / 3.0, 0, 1)
    refl = (refl * 0.25 + b1 * 0.75) * (1 - mixk) + b2 * mixk
    fade = np.zeros((h, 1, 1), dtype=np.float32)
    fade[rw - n:rw, 0, 0] = np.exp(-dist / fade_m)
    refl = refl * fade * strength
    if tint:
        tc = np.array(hexc(tint)[:3], dtype=np.float32)
        refl[..., :3] = refl[..., :3] * (1 - tint_k) + tc * refl[..., 3:4] * tint_k
    refl[..., :3] *= mirror_gain
    return refl


def submerge(L, obj, wl, depth_m=0.9, wave=0.06):
    """The part of the objects below the waterline fades into the water (waves on the edge)."""
    h, w, _ = obj.shape
    z = row_z(L, h)
    xw = col_x(L, w)
    wv = (np.sin(TAU * 11 * xw / P) * 0.5 + np.sin(TAU * 29 * xw / P + 1.3) * 0.3) * wave
    d = (wl + wv - z)
    f = np.where(d <= 0, 1.0, np.exp(-np.maximum(d, 0) / depth_m * 3.0))
    f = np.where(d > 0, f * (1.0 - sstep(0.0, 0.12, d) * 0.0), f)
    return obj * f.astype(np.float32)


def foam(L, obj, wl, strength=1.0, seed=3, reach=0.5, col='#fff1dc', col2='#bfeee0', thick=0.4):
    """Lace of foam where solid shapes meet the water: wavy ring bands (sin of distance to the base), broken up by noise, thin and feathered."""
    h, w, _ = obj.shape
    rw = int(round((wl - L.yb) * L.ppm_r))
    xw = col_x(L, w)[0, :, 0]
    rows = np.arange(h)
    zrel = ((rows - rw) / L.ppm_r)[:, None]
    a_row = obj[min(h - 1, rw + max(2, int(0.15 * L.ppm_r))), :, 3]
    a_row = np.clip((a_row - 0.75) * 4.0, 0, 1)
    k = max(1, int(round(0.45 * L.ppm_r)))
    prof = gauss_blur(a_row[None, :, None], 0, (k, 0.01))[0, :, 0]
    prof = np.clip(prof * 1.6, 0, 1)
    ang = TAU * xw / P
    Rr = 3.2 * P / TAU
    nz = fbm(Rr * np.cos(ang)[None, :] + 100, Rr * np.sin(ang)[None, :] + 100, zrel * 6.0, seed=seed, octaves=3)
    nz2 = fbm(2.1 * Rr * np.cos(ang)[None, :] + 40, 2.1 * Rr * np.sin(ang)[None, :] + 40, zrel * 14.0, seed=seed + 4, octaves=3)
    env = np.exp(-((zrel + 0.02) / (thick * 0.7)) ** 2) * prof[None, :]
    ring = 0.5 + 0.5 * np.sin((zrel * 9.0 + nz * 3.0) * 2.0)
    lace = sstep(0.52, 0.8, nz2 * 0.55 + ring * 0.45 + env * 0.6) * np.clip(env * 1.6, 0, 1)
    fo = np.clip(lace * strength * 0.55, 0, 0.6)[:, :, None].astype(np.float32)
    c = np.array(hexc(col)[:3], dtype=np.float32)
    c2 = np.array(hexc(col2)[:3], dtype=np.float32)
    cc = c * 0.75 + c2 * 0.25
    return np.concatenate([cc * fo, fo], axis=-1).astype(np.float32)


def water_compose(L, g, wl, refl_kw=None, foam_kw=None, sub_kw=None, rim_kw=None, obj_post=None, water_post=None):
    """objs + reflection + water + foam.  obj_post(arr) is applied to the objects (haze, calm) BEFORE they are reflected, so the
    reflection carries the same atmosphere; water_post(arr) to the water body."""
    obj = g['objs']
    if obj_post:
        obj = obj_post(obj)
    water = g['water']
    if water_post:
        water = water_post(water)
    refl = reflect(L, obj, wl, **(refl_kw or {}))
    base = water.copy()
    base[..., :3] = base[..., :3] + refl[..., :3]
    obj2 = submerge(L, obj, wl, **(sub_kw or {}))
    if rim_kw:
        obj2 = rim_light(obj2, L, **rim_kw)
    fo = foam(L, obj, wl, **(foam_kw or {}))
    return over(obj2, over(fo, base))


# ======================================================================================================================
# MIDFAR : the aqueduct standing in the sea
# ======================================================================================================================
WL_MIDFAR = 2.5
PAL_WATER_FAR = dict(far='#cfe6d8', shallow='#58cdc2', mid='#2aa0a8', deep='#136075', sky='#ffcfa2', hi='#dffff2', caustic='#a8f7e4', glint='#fff1c8')


def build_midfar(L, sc):
    rig()
    cs, cw = coll('objs'), coll('water')
    wl = WL_MIDFAR
    ms = mat_stone('stoneMF', wl)
    S = 0.6
    ob, info = build_aqueduct(cs, 0.0, L, nb_=16, pitch=5.0, mat_stone_=ms)
    for o_ in (ob, info['ivy'], info['back']):
        o_.scale = (S, S, S)
        o_.location = (0.0, 0.0, wl)
        L.periodic(o_, 0.0, P)
    zb = L.yb - 0.5
    water_plane(cw, water_mat('waterMF', wl, zb, PAL_WATER_FAR, sun_x=SUN_POS[0], caustic=0.0, ripple=0.6), wl, zb, L)
    return ['objs', 'water']


def post_midfar(L, g):
    wl = WL_MIDFAR
    oh = lambda o: haze(o, L, '#e9b8a6', '#9cc0cc', 0.30 * HZ, wl, wl + 9, mist=(wl + 1.0, wl + 5.0, 0.12 * HZ), desat=0.1)
    wh = lambda w: haze(w, L, '#ffe2c4', '#ffe2c4', 0.12 * HZ, wl, wl + 1, mist=(wl - 3.0, wl, 0.12 * HZ))
    return water_compose(L, g, wl, refl_kw=dict(strength=0.7, tint='#2aa0a8'), foam_kw=dict(strength=0.8), sub_kw=dict(depth_m=0.8),
                         rim_kw=dict(strength=0.5, width_m=0.06, soft_m=0.04), obj_post=oh, water_post=wh)


# ======================================================================================================================
# registry + runner
# ======================================================================================================================
SKY_CLOUDS = [   # x, z, w, h (puff radius scale), n puffs
    dict(x=3.0, z=6.9, w=17, h=1.0, n=9, seed=1), dict(x=29.0, z=8.6, w=21, h=1.15, n=10, seed=2), dict(x=43.0, z=7.2, w=14, h=0.95, n=8, seed=3),
    dict(x=12.0, z=9.4, w=16, h=0.9, n=8, seed=4), dict(x=38.0, z=10.0, w=17, h=0.8, n=8, seed=5),
    dict(x=21.0, z=5.2, w=12, h=0.55, n=6, seed=6), dict(x=46.0, z=5.0, w=11, h=0.5, n=6, seed=7), dict(x=7.0, z=4.9, w=10, h=0.4, n=5, seed=8),
]


def post_sky(L, grp):
    base = grp['objs']
    cl = cumulus_rgba(L, SKY_CLOUDS, (SUN_POS[0], SUN_POS[1] + 1.0), seed=5, detail=0.3)
    # clouds melt into the horizon glow
    z = row_z(L, base.shape[0])
    fade = (sstep(WL_FAR + 0.6, WL_FAR + 2.6, z)).astype(np.float32)
    cl = cl * fade
    return over(cl, base)


def leaf_cards(mb, rng, cx, cz, cy, length, width, ang, tint, rand, bend=0.12):
    """Diamond leaf cards: base (cx,cz), length/width in the XZ plane, direction ang; slight bend in depth for shading variety."""
    n = len(cx)
    dx, dz = np.cos(ang), np.sin(ang)
    nx, nz = -dz, dx
    base = np.stack([cx, cy, cz], axis=1)
    mid_l = np.stack([cx + dx * length * 0.42 + nx * width * 0.5, cy - bend, cz + dz * length * 0.42 + nz * width * 0.5], axis=1)
    mid_r = np.stack([cx + dx * length * 0.42 - nx * width * 0.5, cy - bend, cz + dz * length * 0.42 - nz * width * 0.5], axis=1)
    tip = np.stack([cx + dx * length, cy - bend * 2.0, cz + dz * length], axis=1)
    verts = np.stack([base, mid_l, tip, mid_r], axis=1).reshape(-1, 3)
    faces = (np.arange(n)[:, None] * 4 + np.array([[0, 1, 2, 3]])).reshape(-1, 4)
    mb.add(verts, faces, tint=np.repeat(tint, 4), rand=np.repeat(rand, 4))


def ivy_hang(mb, rng, xs, z_top, y, lengths, blob=0.2, tint0=0.0, spread=0.12):
    """Hanging vines of leaf cards (dense, overlapping, varied angle)."""
    CX, CZ, CY, LN, WD, AN, TI, RA = ([] for _ in range(8))
    for x, ln in zip(xs, lengths):
        n = max(6, int(ln / (blob * 0.32)))
        t = np.sort(rng.arr(n)) ** 0.9
        sway = np.sin(t * rng.r(2.5, 5) + rng.r(0, 6)) * spread * ln * 0.4 + rng.r(-0.2, 0.2) * t * ln
        CX.append(x + sway + (rng.arr(n) - 0.5) * blob * 0.9)
        CZ.append(z_top - t * ln)
        CY.append(y + rng.arr(n) * 0.25)
        sz = blob * (0.85 + 1.1 * rng.arr(n)) * (1.0 - 0.4 * t)
        LN.append(sz * 1.5)
        WD.append(sz * 0.8)
        AN.append(-math.pi / 2 + (rng.arr(n) - 0.5) * 2.4)
        TI.append(np.clip(tint0 + rng.arr(n) * 0.65, 0, 1))
        RA.append(rng.arr(n))
    cat = lambda l: np.concatenate(l)
    leaf_cards(mb, rng, cat(CX), cat(CZ), cat(CY), cat(LN), cat(WD), cat(AN), cat(TI), cat(RA))


def mat_ivy(name):
    m = new_mat(name)
    nb = NB(m)
    tint = nb.attr('tint')
    rnd = nb.attr('rand')
    col = nb.ramp(tint, [(0.0, '#1d6a52'), (0.45, '#4fa56a'), (0.8, '#a8c864'), (1.0, '#f2a15c')])
    col = nb.mixc(col, nb.rgb('#143c3a'), nb.mul(nb.smooth(rnd, 0.6, 1.0), 0.45))
    bs = nb.principled(Roughness=0.55, Subsurface_Weight=0.4)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.finish(bs)
    return m


def mat_fall(name):
    """Sheet of falling water: vertical streaks, bright core, soft side edges (alpha)."""
    m = new_mat(name)
    nb = NB(m)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    u, v, w = nb.sep(uv)
    edge = nb.mul(nb.smooth(u, 0.0, 0.18), nb.smooth(u, 1.0, 0.82))
    st = nb.noise(nb.comb(nb.mul(u, 14.0), nb.mul(v, 1.1), nb.attr('rand')), 1.0, 3, 0.6)
    st2 = nb.noise(nb.comb(nb.mul(u, 38.0), nb.mul(v, 2.4), nb.attr('rand')), 1.0, 2, 0.5)
    inten = nb.mul(edge, nb.add(nb.mul(nb.smooth(st, 0.3, 0.7), 0.7), nb.mul(st2, 0.5)))
    col = nb.mixc(nb.rgb('#aef0e6'), nb.rgb('#ffffff'), nb.smooth(st2, 0.45, 0.85))
    em = nb.n('ShaderNodeEmission', Strength=1.6)
    nb.links.new(col, em.inputs['Color'])
    tr = nb.n('ShaderNodeBsdfTransparent')
    mx = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.clamp01(nb.mul(inten, 1.1)), mx.inputs[0])
    nb.links.new(tr.outputs[0], mx.inputs[1])
    nb.links.new(em.outputs[0], mx.inputs[2])
    nb.finish(mx)
    return m


def build_waterfall(cs, x, z_top, z_bot, w, y=-1.0, name='fall', seed=1):
    """Vertical sheet (quad strip with uv) whose width widens slightly towards the bottom."""
    rng = Rng(seed)
    mb = MB(name)
    ns = 6
    pts = []
    for i in range(ns + 1):
        t = i / ns
        zz = z_top + (z_bot - z_top) * t
        ww = w * (0.8 + 0.4 * t)
        pts.append((x - ww / 2 + math.sin(t * 5) * 0.05, y, zz))
        pts.append((x + ww / 2 + math.sin(t * 5) * 0.05, y, zz))
    faces = []
    for i in range(ns):
        faces.append([i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2])
    mb.add(np.array(pts), np.array(faces), rand=rng.f() * 20)
    ob = mb.obj(mat=mat_fall(name + 'M'), collection=cs, recalc=False, smooth=False)
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap')
    uvs = []
    for f in me.polygons:
        for li in f.loop_indices:
            vi = me.loops[li].vertex_index
            uvs.append((vi % 2, 1.0 - (vi // 2) / ns))
    uvl.data.foreach_set('uv', np.array(uvs, dtype=np.float32).ravel())
    return ob


def build_barrel(mb_wood, mb_cu, x, wl, y, S=1.0, rng=None):
    h = 0.95 * S
    prof = [(0.0, 0.0), (0.34 * S, 0.0), (0.4 * S, 0.12 * S), (0.46 * S, h * 0.5), (0.4 * S, h - 0.12 * S), (0.34 * S, h), (0.0, h)]
    v, f, a, par = lathe(prof, 20)
    mb_wood.add(v + np.array([x, y, wl]), f, rand=(rng.f() if rng else 0.5))
    for zz in (0.18, 0.5, 0.78):
        pr = [(0.0, 0.0)]
        r_at = lambda t: 0.34 + 0.12 * math.sin(min(1.0, max(0.0, t)) * math.pi * 0.98)
        rr = r_at(zz) * S + 0.012
        vv, ff, a2, p2 = lathe([(rr, zz * h - 0.03 * S), (rr + 0.015, zz * h - 0.02 * S), (rr + 0.015, zz * h + 0.02 * S), (rr, zz * h + 0.03 * S)], 20)
        mb_cu.add(vv + np.array([x, y, wl]), ff, rand=0.2)


def build_props_dock(cs, mats, x0, x1, wl, rng, y=-1.2, count=5):
    wd, cu = MB('dock_wood'), MB('dock_cu')
    # jetty planks on posts at the waterline
    n = int((x1 - x0) / 1.3)
    for k in range(n):
        xa = x0 + k * 1.3
        wd.hexa(rect_corners(xa + 0.03, xa + 1.25, y - 0.8, y + 0.8, wl + 0.18 + rng.r(-0.02, 0.02), wl + 0.36), rand=rng.f())
    for k in range(n // 2 + 1):
        xp = x0 + 0.4 + k * 2.6
        v, f, a, par = lathe([(0.17, wl - 1.2), (0.2, wl + 0.1), (0.17, wl + 0.2)], 10)
        wd.add(v + np.array([xp, y - 0.7, 0]), f, rand=rng.f())
        wd.add(v + np.array([xp, y + 0.7, 0]), f, rand=rng.f())
    for k in range(count):
        build_barrel(wd, cu, x0 + 0.8 + rng.r(0, x1 - x0 - 1.6), wl + 0.36, y + rng.r(-0.4, 0.4), S=rng.r(0.8, 1.15), rng=rng)
    a = wd.obj(mat=mats['wood'], collection=cs)
    bevel(a, 0.02, 1, 50)
    b = cu.obj(mat=mats['copper'], collection=cs)
    return [a, b]


# ======================================================================================================================
# MID : towers, mills, copper wheels, piers, reeds at the water
# ======================================================================================================================
WL_MID = 1.6
PAL_WATER_MID = dict(far='#8ee0cc', shallow='#2cccbc', mid='#0f97a4', deep='#085070', sky='#ffc99a', hi='#d8fff2', caustic='#9ff8e2', glint='#fff1c8')


def make_mats(wl):
    return dict(stone=mat_stone('stone', wl), sand=mat_stone('sandstone', wl, pal='sand'), rose=mat_stone('rosestone', wl, pal='rose'),
                roof_cu=mat_roof('roofCu', True, c1='#3bb59c', c2='#1f7f78', cm='#16403f', mossy=0.15),
                roof_cu_flat=mat_roof('roofCuF', False, c1='#3bb59c', c2='#1f7f78', cm='#16403f', mossy=0.15), copper=mat_copper('copper', wl), roof=mat_roof('roofP', True), roof_flat=mat_roof('roofF', False),
                glow=mat_glow('glow'), dark=mat_dark('dark'), wood=mat_wood('wood', wl), flag=mat_flag('flag'), leaf=mat_leaf('leaf'), mortar=mat_dark('mortar', '#5a3a42'))


def reed_patch(cs, mats, x0, x1, wl, rng, n, hmin, hmax, name='reeds', cat=0.18, wmin=0.07, wmax=0.14, lean=0.4, yoff=-0.5, seg=6):
    xs = x0 + (x1 - x0) * rng.arr(n)
    zs = np.full(n, wl - 0.1) + rng.arr(n) * 0.15
    ys = yoff + (rng.arr(n) - 0.5) * 1.0
    v, f, at = blades(rng, xs, zs, ys, hmin, hmax, wmin, wmax, lean=lean, seg=seg)
    mb = MB(name)
    mb.add(v, f, **at)
    # cattail heads on a few of the tallest
    k = int(n * cat)
    if k:
        idx = rng.g.choice(n, k, replace=False)
        hh = hmin + (hmax - hmin) * (0.7 + 0.3 * rng.arr(k))
        cc = np.stack([xs[idx] + 0.0, ys[idx], zs[idx] + hh * 0.93], axis=1)
        add_spheres(mb, cc, 0.07, 1, squash=(1, 1, 3.2), t=0.5, rand=0.05)
    return mb.obj(mat=mats['leaf'], collection=cs)


def build_flume(cs, mats, x_from, z_from, x_to, z_to, wl, y=-1.4):
    """Copper-lined wooden trough on stilts feeding the top of a wheel + a falling sheet of water."""
    wd = MB('flume_wood')
    cu = MB('flume_cu')
    p0 = np.array([[x_from, z_from]])
    p1 = np.array([[x_to, z_to]])
    wd.hexa(bar_corners(p0, p1, 0.5, 1.5, y), rand=0.4)
    cu.hexa(bar_corners(p0 + [[0, 0.25]], p1 + [[0, 0.25]], 0.10, 1.62, y), rand=0.2)
    n = max(2, int((x_to - x_from) / 3.2))
    for i in range(n + 1):
        t = i / n
        xx = x_from + (x_to - x_from) * t
        zz = z_from + (z_to - z_from) * t
        wd.hexa(rect_corners(xx - 0.2, xx + 0.2, y - 0.5, y + 0.5, wl - 1.0, zz - 0.25), rand=rng_f(i))
        if i % 2 == 0:
            cu.hexa(bar_corners(np.array([[xx - 0.2, zz - 1.7]]), np.array([[xx + 1.4, zz - 0.3]]), 0.12, 0.2, y - 0.5), rand=0.5)
    a = wd.obj(mat=mats['wood'], collection=cs)
    bevel(a, 0.03, 2, 50)
    b = cu.obj(mat=mats['copper'], collection=cs)
    bevel(b, 0.02, 1, 50)
    return [a, b]


def rng_f(i):
    return (i * 0.6180339) % 1.0


class Group:
    """Collects objects authored at scale 1 around a waterline, then applies a uniform scale about (0,*,wl) and instances +-P."""

    def __init__(self, L, wl, S):
        self.L, self.wl, self.S = L, wl, S
        self.items = []

    def add(self, objs, lo, hi):
        self.items.append(([o for o in objs if o is not None], lo, hi))

    def finish(self):
        S, wl = self.S, self.wl
        for objs, lo, hi in self.items:
            for o in objs:
                o.scale = (S, S, S)
                o.location = (S * o.location.x, S * o.location.y, wl + S * (o.location.z - wl))
            for o in objs:
                self.L.periodic(o, S * lo, S * hi)


def build_mid(L, sc):
    rig()
    cs, cw = coll('objs'), coll('water')
    wl = WL_MID
    S = 0.8
    mats = make_mats(wl)
    rng = Rng(21)
    G = Group(L, wl, S)
    # --- Mill A with wheel A in front of its right part, waterfall into the pool
    objs, wins, zt = build_mill(cs, mats, 1.5, wl, 13.0, 4.8, 7, name='millA', windows=3)
    for o in objs:
        o.location.y = 1.4
    G.add(objs, -0.5, 13.5)
    a, b = build_wheel(cs, mats['copper'], mats['wood'], R=4.4, rot=0.21, seed=3)
    for o in (a, b):
        o.location = (9.2, -0.6, wl + 4.0)
    G.add([a, b], 3.0, 15.5)
    fl = build_flume(cs, mats, 2.0, wl + 9.6, 9.6, wl + 9.4, wl)
    G.add(fl, 1.0, 11.0)
    wf = build_waterfall(cs, 12.6, wl + 5.2, wl + 0.1, 1.3, y=-0.3, name='fallA', seed=2)
    G.add([wf], 11.0, 14.5)
    # --- twin towers
    ta = build_tower(cs, mats, 22.0, wl, 1.9, 10.5, 11, [(-18, 3.0, 0.9, 1.7), (16, 5.6, 0.9, 1.7), (-8, 8.0, 0.8, 1.6)], name='towA', stone='sand', roof_mat='roof_cu')
    G.add(ta, 18.5, 26.0)
    tb = build_tower(cs, mats, 29.0, wl, 1.4, 7.2, 12, [(10, 2.6, 0.75, 1.5), (-14, 4.8, 0.75, 1.5)], name='towB', roof_h=3.2, flare=0.6, stone='rose')
    G.add(tb, 26.5, 32.0)
    # --- Mill B + wheel B on its right
    objs, wins, zt = build_mill(cs, mats, 38.0, wl, 12.0, 4.2, 9, name='millB', windows=3, stone='sand', roof_mat='roof_cu_flat')
    for o in objs:
        o.location.y = 1.4
    G.add(objs, 37.0, 51.0)
    a, b = build_wheel(cs, mats['copper'], mats['wood'], R=4.9, rot=0.47, seed=5)
    for o in (a, b):
        o.location = (49.0, -0.6, wl + 4.5)
    G.add([a, b], 43.5, 55.0)
    fl = build_flume(cs, mats, 32.5, wl + 8.6, 48.4, wl + 9.4, wl)
    G.add(fl, 32.0, 50.0)
    wf = build_waterfall(cs, 52.6, wl + 5.0, wl + 0.1, 1.2, y=-0.3, name='fallB', seed=3)
    G.add([wf], 50.5, 55.0)
    G.add(build_props_dock(cs, mats, 14.0, 18.0, wl, rng), 13.5, 18.5)
    G.add(build_props_dock(cs, mats, 33.0, 37.0, wl, rng), 32.5, 37.5)
    for (x0_, x1_, n_, h0, h1) in ((18.5, 21.5, 80, 0.8, 1.9), (54.5, 58.5, 90, 0.7, 1.7), (-3.0, -0.3, 70, 0.8, 1.8)):
        G.add([reed_patch(cs, mats, x0_, x1_, wl, rng, n_, h0, h1)], x0_ - 1, x1_ + 1)
    G.finish()
    zb = L.yb - 0.5
    water_plane(cw, water_mat('waterM', wl, zb, PAL_WATER_MID, sun_x=SUN_POS[0], caustic=0.08), wl, zb, L)
    return ['objs', 'water']


def post_mid(L, g):
    wl = WL_MID
    oh = lambda o: calm2(haze(o, L, '#e9b8a6', '#8fb8c8', 0.2 * HZ, wl, wl + 12, mist=(wl, wl + 3.0, 0.07 * HZ)), L, -2.0, 7.0, k=0.3,
                         sigma_m=0.22, detail_sigma_m=0.012, fog_col='#2f8c96', fog_k=0.08, dim=1.0, knee=0.9)
    wh = lambda w: haze(w, L, '#ffe2c4', '#ffe2c4', 0.04 * HZ, wl, wl + 1, mist=(wl - 2.0, wl, 0.08 * HZ))
    return water_compose(L, g, wl, refl_kw=dict(strength=0.8, tint='#139fa8'), foam_kw=dict(strength=0.55), sub_kw=dict(depth_m=0.8),
                         rim_kw=dict(strength=0.7, width_m=0.07, soft_m=0.04), obj_post=oh, water_post=wh)


# ======================================================================================================================
# FAR : distant coast, tiny town, aqueduct and sails on the hazy sea
# ======================================================================================================================
WL_FAR = 3.7
PAL_WATER_FAR2 = dict(far='#f8d6b8', shallow='#a6dccd', mid='#58b3bb', deep='#2a7c92', sky='#ffcfa2', hi='#fff0dc', caustic='#d4fff0', glint='#fff1c8')


def hill_field(x, y, wl, seed, amp, ncell=3):
    """Periodic (in x) hill heights above wl: headlands that rise towards the back."""
    u = x / P * ncell
    n1 = fbm(u, y * 0.035, np.zeros_like(x), seed=seed, octaves=4, px=ncell)
    n2 = fbm(u * 3.0, y * 0.09, np.zeros_like(x), seed=seed + 7, octaves=3, px=ncell * 3)
    ridge = np.clip((n1 - 0.40) * 2.4, 0, 1)
    back = np.clip(1.0 - y / 70.0, 0, 1) ** 0.6 * (0.55 + 0.45 * np.clip(y / 14.0, 0, 1))
    h = amp * ridge * (0.55 + 0.9 * n2) * (0.35 + 0.65 * back)
    return wl - 0.6 + h


def mat_far_land(name, wl):
    m = new_mat(name)
    nb = NB(m)
    pos = nb.coord('Object')
    x, y, z = nb.sep(nb.geo('Position'))
    n1 = nb.noise(pos, 0.6, 5, 0.6)
    n2 = nb.noise(pos, 3.2, 4, 0.55)
    base = nb.ramp(nb.mapfloat(z, wl, wl + 6.0, 0.0, 1.0), [(0.0, '#4c8f84'), (0.35, '#7aa27c'), (0.7, '#c9a477'), (1.0, '#f0bf8d')])
    col = nb.mixc(base, nb.rgb('#4a6f77'), nb.mul(nb.smooth(n1, 0.5, 0.8), 0.45))
    col = nb.mixc(col, nb.rgb('#e6b27c'), nb.mul(nb.smooth(n2, 0.62, 0.85), 0.3))
    nrm = nb.bump(nb.add(nb.mul(n1, 0.6), nb.mul(n2, 0.4)), 0.8, 0.5)
    bs = nb.principled(Roughness=0.9)
    nb.links.new(col, bs.inputs['Base Color'])
    nb.links.new(nrm, bs.inputs['Normal'])
    nb.finish(bs)
    return m


def heightfield(name, fn, x0, x1, y0, y1, nx, ny, mat, cs):
    xs = np.linspace(x0, x1, nx)
    ys = np.linspace(y0, y1, ny)
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    Z = fn(X, Y)
    v = np.stack([X, Y, Z], axis=-1).reshape(-1, 3)
    f = grid_faces(nx, ny)
    mb = MB(name)
    mb.add(v, f)
    return mb.obj(mat=mat, collection=cs, recalc=True), (X, Y, Z)


def tiny_town(cs, mats, wl, rng, fn, count, y0, y1):
    """Little terracotta houses with glowing windows and a few towers scattered on the slopes (read as texture at distance).
    Placed in [0, P) on the periodic height function fn(x, y) and replicated at +-P."""
    body, roof, glow = MB('town_b'), MB('town_r'), MB('town_g')
    placed = 0
    tries = 0
    while placed < count and tries < count * 60:
        tries += 1
        x = rng.r(0, P)
        y = rng.r(y0, y1)
        z = float(fn(np.array([x]), np.array([y]))[0])
        if z < wl + 0.25:
            continue
        slope = abs(float(fn(np.array([x + 0.5]), np.array([y]))[0]) - float(fn(np.array([x - 0.5]), np.array([y]))[0]))
        if slope > 0.55:
            continue
        w = rng.r(0.35, 0.8)
        h = rng.r(0.3, 0.7) * (1.8 if rng.f() < 0.12 else 1.0)
        yy = y - 0.1
        rb, rr_, rg = rng.f(), rng.f(), rng.f()
        for k in (-1, 0, 1):
            xk = x + k * P
            if xk < -8 or xk > P + 8:
                continue
            body.hexa(rect_corners(xk - w / 2, xk + w / 2, yy - 0.2, yy + 0.2, z - 0.05, z + h), rand=rb)
            roof.hexa(rect_corners(xk - w / 2 - 0.05, xk + w / 2 + 0.05, yy - 0.28, yy + 0.28, z + h, z + h + 0.16), rand=rr_)
            if rg < 0.55:
                glow.hexa(rect_corners(xk - 0.06, xk + 0.06, yy - 0.215, yy - 0.2, z + h * 0.3, z + h * 0.3 + 0.16), rand=0.0)
        placed += 1
    objs = []
    o = body.obj(mat=mats['stone'], collection=cs)
    bevel(o, 0.02, 1, 50)
    objs.append(o)
    o = roof.obj(mat=mats['roof_flat'], collection=cs)
    bevel(o, 0.02, 1, 50)
    objs.append(o)
    mg = emission_mat('townglow', hexc('#ffc86a'), 6.0)
    o = glow.obj(mat=mg, collection=cs)
    objs.append(o)
    return objs


def sail_boat(mb_hull, mb_sail, x, wl, sc, rng):
    hh = 0.22 * sc
    mb_hull.hexa(rect_corners(x - 0.5 * sc, x + 0.5 * sc, -0.15 * sc, 0.15 * sc, wl - 0.05, wl + hh), rand=rng.f())
    mb_sail.add([(x - 0.35 * sc, 0, wl + hh), (x + 0.3 * sc, 0, wl + hh), (x + 0.0 * sc, 0, wl + hh + 1.6 * sc)], np.array([[0, 1, 2]]))
    mb_sail.add([(x + 0.45 * sc, 0, wl + hh), (x + 0.05 * sc, 0, wl + hh), (x + 0.07 * sc, 0, wl + hh + 1.2 * sc)], np.array([[0, 1, 2]]))


def build_far(L, sc):
    rig()
    cs, cw = coll('objs'), coll('water')
    wl = WL_FAR
    mats = make_mats(wl)
    rng = Rng(31)
    fn = lambda X, Y: np.maximum(hill_field(X, Y, wl, 4, 5.2), wl - 0.6)
    ml = mat_far_land('farland', wl)
    ob, (X, Y, Z) = heightfield('farhills', fn, -L.margin - 2, P + L.margin + 2, 12.0, 90.0, 360, 90, ml, cs)
    town = tiny_town(cs, mats, wl, rng, fn, 150, 12.0, 52.0)
    # a tiny aqueduct crossing a headland + sails
    mb_h, mb_s = MB('hulls'), MB('sails')
    for x in (6.0, 21.0, 33.5, 44.0):
        scb = rng.r(0.9, 1.5)
        for k in (-1, 0, 1):
            sail_boat(mb_h, mb_s, x + k * P, wl + 0.0, scb, Rng(int(x)))
    hull = mb_h.obj(mat=mats['wood'], collection=cs)
    sails = mb_s.obj(mat=emission_mat('sailm', hexc('#fff0da'), 1.1), collection=cs, recalc=False)
    for o in (hull, sails):
        o.location.y = -2.0
    zb = L.yb - 0.5
    pw = water_plane(cw, water_mat('waterF', wl, zb, PAL_WATER_FAR2, sun_x=SUN_POS[0], caustic=0.0, glint=1.4), wl, zb, L)
    pw.location.y = -8.0
    return ['objs', 'water']


def post_far(L, g):
    wl = WL_FAR
    arr = water_compose(L, g, wl, refl_kw=dict(strength=0.55, tint='#58b3bb', fade_m=5.0), foam_kw=dict(strength=0.0), sub_kw=dict(depth_m=0.5))
    arr = haze(arr, L, '#e8b7b0', '#a0a8c8', 0.52 * HZ, wl, wl + 8, mist=(wl, wl + 3.5, 0.18 * HZ), desat=0.18)
    return arr


# ======================================================================================================================
# NEAR : gate, giant wheel, mast, mooring, tall reeds
# ======================================================================================================================
WL_NEAR = 0.8
PAL_WATER_NEAR = dict(far='#52d4bc', shallow='#1fc4b4', mid='#0b8fa0', deep='#064a70', sky='#ffc99a', hi='#d8fff2', caustic='#9cf8e4', glint='#fff1c8')


def build_gate(cs, mats, x0, wl, rng):
    """Two stone pylons joined by a big voussoir arch, cornice, parapet with merlons, glowing arrow-slit windows."""
    mb = MB('gate_stone')
    wf = MB('gate_frames')
    extra = []
    y0, y1 = -1.3, 1.3
    wp = 2.3
    span = 4.6
    r = span / 2
    spring = wl + 5.6
    ring = 0.8
    top_arch = spring + r + ring
    wall_top = top_arch + 1.0
    xl0, xl1 = x0, x0 + wp
    xr0, xr1 = x0 + wp + span, x0 + 2 * wp + span
    xc = x0 + wp + r
    zb = wl - 1.5

    def skip(za, zb_):
        if zb_ <= spring:
            return [(xl1, xr0)]
        dz = zb_ - spring
        if dz >= r + ring:
            return []
        w = math.sqrt(max(0.0, (r + ring) ** 2 - dz ** 2))
        return [(xc - w, xc + w)]
    ashlar(mb, rng, x0, x0 + 2 * wp + span, zb, wall_top, y0, y1, 0.62, 1.0, 2.0, gap=0.03, skip=skip, row_seed=501)
    bkg = MB('gate_back')
    ashlar(bkg, rng, x0, x0 + 2 * wp + span, zb, wall_top, y1 - 0.35, y1 - 0.1, 0.3, 90.0, 90.0, gap=0.0, skip=skip, row_seed=2)
    extra.append(bkg.obj(mat=mats['mortar'], collection=cs))
    voussoir_ring(mb, rng, xc, spring, r, r + ring, y0, y1, 17, gap=0.045, protrude=0.2)
    for sx in (-1, 1):
        cap = rect_corners(xc + sx * r - 0.4, xc + sx * r + 0.4, y0 - 0.12, y1 + 0.06, spring - 0.14, spring + 0.1)
        mb.hexa(shrink(cap, 0.03), rand=rng.f())
    cn = rect_corners(x0 - 0.2, x0 + 2 * wp + span + 0.2, y0 - 0.5, y1 + 0.3, wall_top, wall_top + 0.55)
    mb.hexa(shrink(cn, 0.03), rand=rng.f())
    # parapet merlons
    nm = int((2 * wp + span) / 1.3)
    for k in range(nm):
        xm = x0 + 0.2 + k * (2 * wp + span - 0.4) / nm
        mb.hexa(shrink(rect_corners(xm, xm + 0.75, y0 - 0.2, y0 + 0.7, wall_top + 0.55, wall_top + 1.35), 0.02), rand=rng.f())
    # arrow-slit windows
    for (xw, zw) in ((x0 + wp / 2, wl + 8.6), (xr0 + wp / 2, wl + 9.4)):
        extra += add_window(cs, mats, xw, zw, 0.7, 1.6, y0 - 0.02, wf, rng, frame=0.2, zoff=0.0)
    ob = mb.obj(mat=mats['sand'], collection=cs)
    bevel(ob, 0.06, 2, 55)
    subsurf(ob, 1 if Q != 'final' else 2)
    rough(ob, 0.045, 0.45)
    wfo = wf.obj(mat=mats['sand'], collection=cs)
    bevel(wfo, 0.02, 1, 55)
    iv = MB('gate_ivy')
    ivy_hang(iv, rng, x0 + 2 * wp + span * rng.arr(12) * 0.2 + np.linspace(0, 2 * wp + span, 12) * 0.8, wall_top + 0.2, y0 - 0.6, rng.arr(12) * 3.0 + 1.0, blob=0.28)
    ivy_hang(iv, rng, xc + (rng.arr(9) - 0.5) * 2 * r * 0.9, spring + r + 0.1, y0 - 0.5, rng.arr(9) * 1.5 + 0.5, blob=0.22, tint0=0.1)
    ivo = iv.obj(mat=mat_ivy('ivyG'), collection=cs)
    return [ob, wfo, ivo] + extra, dict(xc=xc, spring=spring, top=wall_top + 1.35)


def build_lantern(cs, mats, x, z, y, S=1.0, name='lantern'):
    """Copper cage lantern with a glowing core, hanging on a chain."""
    cu = MB(name + '_cu')
    prof = [(0.02, 0.0), (0.18, 0.02), (0.22, 0.12), (0.26, 0.5), (0.2, 0.62), (0.28, 0.7), (0.0, 0.92)]
    v, f, a, par = lathe([(r_ * S, z_ * S) for r_, z_ in prof], 18)
    cu.add(v + np.array([x, y, z]), f, rand=0.3)
    cu.hexa(rect_corners(x - 0.012, x + 0.012, y - 0.012, y + 0.012, z + 0.92 * S, z + 1.9 * S), rand=0.1)
    o = cu.obj(mat=mats['copper'], collection=cs)
    gm = MB(name + '_glow')
    add_spheres(gm, [(x, y, z + 0.34 * S)], 0.17 * S, 2)
    g = gm.obj(mat=emission_mat(name + 'g', hexc('#ffb54a'), 9.0), collection=cs)
    return [o, g]


def build_mast(cs, mats, x, wl, H, rng):
    """Wooden mast with yard arm, crow's nest ring and rope loops."""
    wd = MB('mast')
    v, f, a, par = lathe([(0.26, wl - 1.0), (0.26, wl + 1.0), (0.2, wl + H * 0.5), (0.12, wl + H)], 14)
    wd.add(v + np.array([x, 0, 0]), f, rand=0.4)
    wd.hexa(rect_corners(x - 3.6, x + 3.6, -0.1, 0.1, wl + H - 2.0, wl + H - 1.85), rand=0.6)
    wd.hexa(rect_corners(x - 0.9, x + 0.9, -0.5, 0.5, wl + H * 0.62, wl + H * 0.62 + 0.22), rand=0.6)
    o = wd.obj(mat=mats['wood'], collection=cs)
    bevel(o, 0.02, 1, 50)
    return [o]


def build_mooring(cs, mats, x0, x1, wl, rng, n=5):
    wd = MB('posts')
    cu = MB('posts_cu')
    for k in range(n):
        x = x0 + (x1 - x0) * (k + rng.r(-0.2, 0.2)) / max(1, n - 1)
        h = rng.r(1.4, 2.4)
        v, f, a, par = lathe([(0.24, wl - 1.2), (0.28, wl + 0.2), (0.24, wl + h), (0.18, wl + h + 0.15)], 12)
        wd.add(v + np.array([x, rng.r(-0.7, 0.4), 0]), f, rand=rng.f())
        add_spheres(cu, [(x, rng.r(-0.4, 0.2), wl + h + 0.2)], 0.22, 2, squash=(1, 1, 0.7), rand=0.4)
    a = wd.obj(mat=mats['wood'], collection=cs)
    b = cu.obj(mat=mats['copper'], collection=cs)
    return [a, b]


def build_near(L, sc):
    rig(key=2.4, rim=1.9, mood='dusk')
    cs, cw = coll('objs'), coll('water')
    wl = WL_NEAR
    mats = make_mats(wl)
    rng = Rng(41)
    gate, gi = build_gate(cs, mats, 1.5, wl, rng)
    for o in gate:
        o.location.y = 0.5
        L.periodic(o, 0.0, 17.0)
    # lanterns hanging in the arch
    for o in build_lantern(cs, mats, gi['xc'], gi['spring'] - 2.4, -0.3, S=1.3, name='lanG'):
        L.periodic(o, gi['xc'] - 1, gi['xc'] + 1)
    # giant wheel with a stone bracket behind
    a, b = build_wheel(cs, mats['copper'], mats['wood'], R=5.0, depth=2.2, rot=0.33, seed=8)
    for o in (a, b):
        o.location = (31.5, -0.4, wl + 11.4)
        L.periodic(o, -6.5, 6.5)
    br = MB('bracket')
    ashlar(br, rng, 29.2, 33.8, wl - 1.5, wl + 11.6, 0.8, 2.6, 0.5, 0.8, 1.6, gap=0.03, row_seed=700)
    br.hexa(shrink(rect_corners(28.9, 34.1, 0.4, 2.9, wl + 11.6, wl + 12.05), 0.02), rand=0.4)
    br.hexa(shrink(rect_corners(28.9, 34.1, 0.4, 2.9, wl - 1.5, wl + 0.5), 0.02), rand=0.6)
    ob = br.obj(mat=mats['rose'], collection=cs)
    bevel(ob, 0.06, 2, 55)
    subsurf(ob, 1 if Q != 'final' else 2)
    rough(ob, 0.045, 0.45)
    L.periodic(ob, 29.0, 34.0)
    for o in build_mast(cs, mats, 43.5, wl, 13.5, rng):
        L.periodic(o, 39.0, 48.0)
    for (x0_, x1_, n_) in ((18.5, 21.5, 5), (36.5, 41.0, 6)):
        for o in build_mooring(cs, mats, x0_, x1_, wl, rng, n_):
            L.periodic(o, x0_ - 1, x1_ + 1)
    # tall reeds + cattails at the waterline
    for (x0_, x1_, n_, h0, h1) in ((15.5, 18.0, 50, 1.2, 2.4), (22.5, 25.5, 60, 0.9, 2.1), (45.0, 48.0, 60, 1.2, 2.4)):
        L.periodic(reed_patch(cs, mats, x0_, x1_, wl, rng, n_, h0, h1, wmin=0.12, wmax=0.22, yoff=-1.0), x0_ - 1, x1_ + 1)
    zb = L.yb - 0.5
    pw = water_plane(cw, water_mat('waterN', wl, zb, PAL_WATER_NEAR, sun_x=SUN_POS[0], caustic=0.08), wl, zb, L)
    pw.location.y = -3.0
    return ['objs', 'water']


def post_near(L, g):
    wl = WL_NEAR
    oh = lambda o: calm2(haze(o, L, '#2c6c80', '#4f86a6', 0.10 * HZ, wl, wl + 12, mist=(wl, wl + 5.0, 0.12 * HZ)), L, -2.0, 7.5, k=0.5,
                         sigma_m=0.25, detail_sigma_m=0.014, fog_col='#1f5f78', fog_k=0.32, dim=0.84, knee=0.65)
    wh = lambda w: w
    return water_compose(L, g, wl, refl_kw=dict(strength=0.9, tint='#0f9fa8', fade_m=9.0), foam_kw=dict(strength=0.55, thick=0.45),
                         sub_kw=dict(depth_m=0.9), rim_kw=dict(strength=0.9, width_m=0.10, soft_m=0.05, col='#ffa85a'), obj_post=oh, water_post=wh)


# ======================================================================================================================
# FG : hanging bunting, lanterns and weed hugging the top edge
# ======================================================================================================================
def rope_tube(p0, p1, sag, r, n=40, sides=5):
    t = np.linspace(0, 1, n)
    x = p0[0] + (p1[0] - p0[0]) * t
    z = p0[2] + (p1[2] - p0[2]) * t - sag * 4 * t * (1 - t)
    y = np.full(n, p0[1])
    path = np.stack([x, y, z], axis=1)
    ang = np.arange(sides) / sides * TAU
    verts = []
    for i in range(n):
        for a in ang:
            verts.append((path[i, 0], path[i, 1] + r * math.cos(a), path[i, 2] + r * math.sin(a)))
    return np.array(verts), grid_faces(n, sides, wrap_v=True), path


def build_fg(L, sc):
    rig(key=2.0, rim=1.6, mood='dusk')
    cs = coll('objs')
    mats = make_mats(9.0)
    rng = Rng(51)
    top = L.yb + L.H + 0.3
    cm = new_mat('fgcloth')
    nb = NB(cm)
    tint = nb.attr('tint')
    col = nb.ramp(tint, [(0.0, '#d9553f'), (0.25, '#f2a84a'), (0.5, '#2fb5ad'), (0.75, '#fff0d4'), (1.0, '#8a4fa0')])
    pat = nb.noise(nb.coord('Object'), 30.0, 3, 0.5)
    col = nb.mixc(col, nb.rgb('#40262c'), nb.mul(nb.smooth(pat, 0.55, 0.85), 0.22))
    bs = nb.principled(Roughness=0.8, Sheen_Weight=0.5)
    nb.links.new(col, bs.inputs['Base Color'])
    tl = nb.n('ShaderNodeBsdfTranslucent')
    nb.links.new(nb.mixc(col, nb.rgb('#ffe0a0'), 0.4), tl.inputs['Color'])
    mx = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.val(0.35), mx.inputs[0])
    nb.links.new(bs.outputs[0], mx.inputs[1])
    nb.links.new(tl.outputs[0], mx.inputs[2])
    nb.finish(mx)
    rope_m = mat_dark('rope', '#3a2a24')
    # three swooping bunting lines (periodic anchors every 16 m)
    anchors = [(0.0, 0.0), (16.0, 0.4), (32.0, -0.2), (48.0, 0.0)]
    rm, flags = MB('ropes'), MB('flags')
    for (xa, za), (xb, zb_) in zip(anchors[:-1], anchors[1:]):
        p0 = (xa, -0.3, top + za)
        p1 = (xb, -0.3, top + zb_)
        sag = 1.5 + rng.r(-0.3, 0.5)
        v, f, path = rope_tube(p0, p1, sag, 0.035)
        rm.add(v, f)
        nflag = 14
        for k in range(1, nflag):
            tt = k / nflag
            idx = int(tt * (len(path) - 1))
            x, y, z = path[idx]
            w = rng.r(0.32, 0.48)
            h = rng.r(0.5, 0.78)
            tintv = rng.f()
            flags.add([(x - w / 2, y, z), (x + w / 2, y, z), (x, y - 0.02, z - h)], np.array([[0, 1, 2]]), tint=tintv)
    # long hanging weed / ivy strands from the very top edge
    n = 70
    xs = np.sort(rng.arr(n) * P)
    v, f, at = blades(rng, xs, np.full(n, top + 0.1), -0.6 + rng.arr(n) * 0.5, -2.4, -0.9, 0.12, 0.26, lean=0.25, seg=8)
    wm = MB('weed')
    wm.add(v, f, **at)
    # lanterns on chains
    lant = []
    for (xl, drop) in ((6.5, 2.1), (21.0, 1.7), (38.5, 2.4)):
        lant += build_lantern(cs, mats, xl, top - drop, -0.2, S=1.1, name='lanF%d' % int(xl))
    objs = [rm.obj(mat=rope_m, collection=cs), flags.obj(mat=cm, collection=cs, recalc=False, smooth=False), wm.obj(mat=mat_leaf('fgleaf', '#17564c', '#6fc77d'), collection=cs)] + lant
    for o in objs:
        L.periodic(o, 0.0, P)
    return ['objs']


def post_fg(L, g):
    arr = g['objs']
    arr = rim_light(arr, L, strength=1.2, width_m=0.08)
    arr = gauss_blur(arr, 0, (L.ppm_r * 0.05, L.ppm_r * 0.05))
    return arr


# ======================================================================================================================
# LIGHT : additive god rays, motes, bubbles and glints
# ======================================================================================================================
def build_light(L, sc):
    cs = coll('objs')
    rng = Rng(61)
    top = L.yb + L.H
    # beams from the sun (fan below the horizon), additive
    bm = new_mat('beam')
    nb = NB(bm)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    u, v, w = nb.sep(uv)
    across = nb.pw(nb.math('SUBTRACT', 1.0, nb.math('ABSOLUTE', nb.sub(nb.mul(u, 2.0), 1.0)), clamp=True), 1.8)
    along = nb.mul(nb.smooth(v, 0.0, 0.12), nb.pw(nb.math('SUBTRACT', 1.0, v, clamp=True), 0.8))
    stripe = nb.noise(nb.comb(nb.mul(u, 6.0), nb.mul(v, 1.5), nb.attr('rand')), 1.0, 3, 0.5)
    inten = nb.mul(nb.mul(across, along), nb.add(0.45, nb.mul(nb.smooth(stripe, 0.35, 0.75), 0.9)))
    em = nb.n('ShaderNodeEmission', Strength=1.0)
    nb.links.new(nb.mixc(nb.rgb('#ffcf8a'), nb.rgb('#ffe9c4'), nb.smooth(v, 0.0, 0.5)), em.inputs['Color'])
    tr = nb.n('ShaderNodeBsdfTransparent')
    mxs = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.mul(nb.clamp01(inten), nb.attr('tint')), mxs.inputs[0])
    nb.links.new(tr.outputs[0], mxs.inputs[1])
    nb.links.new(em.outputs[0], mxs.inputs[2])
    nb.finish(mxs)
    mb = MB('beams')
    sx, sz = SUN_POS
    n = 16
    for k in range(n):
        ang = math.radians(-8 - k * (172.0 / n) + rng.r(-4, 4))
        ln = rng.r(22, 36)
        w0, w1 = rng.r(0.15, 0.5), rng.r(2.2, 5.0)
        dx, dz = math.cos(ang), math.sin(ang)
        nx, nz = -dz, dx
        p = [(sx - nx * w0 / 2, 40, sz - nz * w0 / 2), (sx + nx * w0 / 2, 40, sz + nz * w0 / 2),
             (sx + dx * ln + nx * w1 / 2, 40, sz + dz * ln + nz * w1 / 2), (sx + dx * ln - nx * w1 / 2, 40, sz + dz * ln - nz * w1 / 2)]
        i0 = mb.n
        mb.add(p, np.array([[0, 1, 2, 3]]), tint=rng.r(0.05, 0.22) * (1.0 - abs(math.sin(ang + 1.2)) * 0.2), rand=rng.f() * 10)
    ob = mb.obj(mat=bm, collection=cs, recalc=False, smooth=False)
    # uv for beams (quad: u across, v along)
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap')
    nq = len(me.polygons)
    uvs = np.tile(np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=np.float32), (nq, 1))
    uvl.data.foreach_set('uv', uvs.ravel())
    L.periodic(ob, sx - 40, sx + 40)
    # motes, bubbles (generated over one period, replicated at +-P)
    spr = coll('objs')
    mm = soft_sprite_mat('mote', strength=4.0, falloff=2.0, base=('#ffe6b4', '#fff6dc'))
    n = 300
    xs = rng.arr(n) * P
    zs = L.yb + 3.0 + rng.arr(n) * (L.H - 6.0)
    sz_ = 0.05 + 0.2 * rng.arr(n) ** 2.4
    rr_, tt_ = rng.arr(n), rng.arr(n)
    cat = lambda a_: np.concatenate([a_, a_, a_])
    xs3 = np.concatenate([xs - P, xs, xs + P])
    sprite_quads('motes', np.stack([xs3, np.full(3 * n, 30.0), cat(zs)], axis=1), cat(sz_), rand=cat(rr_), tint=cat(tt_), mat=mm, collection=spr)
    bmat = soft_sprite_mat('bubble', strength=1.5, falloff=2.5, ring=0.9, base=('#aef0e6', '#ffd8b0'))
    n = 34
    xs = rng.arr(n) * P
    zs = L.yb + 2.0 + rng.arr(n) * (L.H - 5.0)
    sz_ = 0.14 + 0.42 * rng.arr(n) ** 2.4
    rr_, tt_ = rng.arr(n), rng.arr(n)
    xs3 = np.concatenate([xs - P, xs, xs + P])
    sprite_quads('bubbles', np.stack([xs3, np.full(3 * n, 30.0), cat(zs)], axis=1), cat(sz_), rand=cat(rr_), tint=cat(tt_), mat=bmat, collection=spr)
    return ['objs']


def post_light(L, g):
    arr = g['objs']
    return arr


def build_lab(L, sc):
    rig()
    cs = coll('objs')
    wl = 0.0
    mcu = mat_copper('cuL', wl)
    mwd = mat_wood('wdL', wl)
    a, b = build_wheel(cs, mcu, mwd, R=5.0)
    for o in (a, b):
        o.location = (24.0, 0.0, 7.0)
    return ['objs']


def post_lab(L, g):
    return g['objs']


LAYERS = [
    dict(name='near', build=build_near, post=post_near, ppm=84, H=22.0, yb=-6.0, parallax=0.78, py=0.9, z=-4, order=4, opaque=False,
         blend='normal', kuw=3.5, keep=0.3, bloom=0.35, bloom_thr=1.0, bloom_size=0.35, grade=dict(saturation=1.0, contrast=1.05, shoulder=0.88, exposure=-0.4, lift=(0.0, 0.012, 0.03), gain=(1.02, 0.98, 0.98), alpha_glow=1.0)),
    dict(name='light', build=build_light, post=post_light, ppm=40, H=24.0, yb=-8.0, parallax=0.4, py=0.55, z=-8, order=5, opaque=False,
         blend='additive', kuw=0.0, keep=0.0, bloom=0.5, bloom_thr=0.8, grade=dict(saturation=1.0, contrast=1.0, shoulder=0.98, alpha_glow=1.0)),
    dict(name='fg', build=build_fg, post=post_fg, ppm=88, H=7.2, yb=3.2, parallax=1.3, py=0.1, z=8, order=6, opaque=False,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.0, grade=dict(saturation=1.12, contrast=1.05, shoulder=0.88)),
    dict(name='far', build=build_far, post=post_far, ppm=48, H=22.0, yb=-8.0, parallax=0.15, py=0.3, z=-30, order=1, opaque=False, blur_m=0.035,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.0, grade=dict(saturation=1.1, contrast=1.02, shoulder=0.9)),
    dict(name='mid', build=build_mid, post=post_mid, ppm=72, H=24.0, yb=-8.0, parallax=0.5, py=0.6, z=-10, order=3, opaque=False,
         blend='normal', kuw=3.5, keep=0.3, bloom=0.35, bloom_thr=0.9, bloom_size=0.35, grade=dict(saturation=1.12, contrast=1.03, shoulder=0.88, exposure=-0.05, alpha_glow=1.0)),
    dict(name='lab', build=build_lab, post=post_lab, ppm=56, H=22.0, yb=-2.0, parallax=0.5, py=0.6, z=-10, order=9, opaque=False,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.0, grade=dict(saturation=1.1, contrast=1.03, shoulder=0.9)),
    dict(name='midfar', build=build_midfar, post=post_midfar, ppm=56, H=22.0, yb=-8.0, parallax=0.3, py=0.45, z=-18, order=2, opaque=False, blur_m=0.022,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.3, bloom_thr=0.9, bloom_size=0.4, grade=dict(saturation=1.12, contrast=1.04, shoulder=0.88, alpha_glow=1.0)),
    dict(name='sky', build=build_sky, post=post_sky, ppm=40, H=26.0, yb=-8.0, parallax=0.05, py=0.15, z=-40, order=0, opaque=True,
         blend='normal', kuw=3.0, keep=0.35, bloom=0.5, bloom_thr=1.5, bloom_size=0.6, grade=dict(saturation=1.1, contrast=1.04, shoulder=0.9)),
]


def main():
    run_layers(THEME, P, HEIGHT, LAYERS, OPTS, SCALE)


if __name__ == '__main__':
    main()
