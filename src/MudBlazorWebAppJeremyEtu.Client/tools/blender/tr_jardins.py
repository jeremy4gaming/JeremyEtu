"""Journey Next / Echos - TERRAIN PICTURES for the theme `jardins` (jade forest, amber light).

    tools/blender/run.sh tools/blender/tr_jardins.py -- [--kind ground|ledge|plank|all] [--parts mid:A,capL,...] [--preview]

Design (all original): a cliff-top of the forest floor seen from the front.  A thick roll of turf (moss, fur-like grass,
flowers) rolls over the lip; under it a dark groove with hanging rootlets and vines; below, layered earth strata
(humus -> amber clay -> rust -> sand -> slate -> deep teal) with rounded hard layers, embedded mossy stones, draped roots,
moss on every upward facing ledge, a ragged rooted bottom that fades into the dark teal of the forest depth.
Light: warm key upper-left-front, lime rim from behind (translucent grass glows), teal sky fill, ambient occlusion from
raytracing.  Painterly finish: Kuwahara + soft glow + grade.  Output: wwwroot/img/echo/jardins/*.webp + terrain.json
"""
import os
import sys
import math
import json
import time
import argparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tr_common import *            # noqa
import tr_common as C


# ----------------------------------------------------------------------------- palette
# Guide de style (docs/echo/guide-de-style.md) : une masse mousseuse et arrondie, pas une coupe géologique. Les couches
# restent (elles donnent le relief) mais leurs couleurs ne varient qu'en valeur, du jade éclairé au teal profond.
LAYER_COLS = ['#2c3a26', '#4f6b3c', '#5a7848', '#4e6d4a', '#557452', '#466551', '#3f5e53', '#385653', '#314e51',
              '#2b464d', '#263f49', '#223945', '#203543', '#1e3240', '#1d303e']
FOG_COL = '#143743'
DEEP_STONES = ['#5f7b78', '#52707a', '#6d8276', '#7b8a80', '#4d6a6e']
GRASS_TIPS = [(0.0, '#8fcb4c'), (0.35, '#bfe45a'), (0.7, '#e3ee78'), (1.0, '#7cc25a')]
MOSS_A, MOSS_B = '#244f2a', '#628f3e'
STONE_COLS = ['#6f8572', '#7a8b77', '#5f7472', '#83907a', '#667a6c']
BARK = [(0.0, '#4a3322'), (0.5, '#6b4b32'), (1.0, '#8a6a46')]
LEAF_COLS = [('#2c7440', '#9ed85a'), ('#35804a', '#c4e665'), ('#2a6a46', '#78c066')]
FLOWERS = [('#fff3dc', '#ffd9a8', '#ffc84a'), ('#ff9db8', '#ffd1dc', '#ffb347'), ('#a9d2ff', '#e4f1ff', '#ffe27a'),
           ('#ffcf5a', '#fff0a0', '#d98a1c')]

LEDGE_COLS = ['#2c3a26', '#4f6b3c', '#557452', '#466551', '#3f5e53', '#314e51', '#2b464d', '#223945']
WOOD = [(0.0, '#5a3d24'), (0.5, '#8d6338'), (1.0, '#b88a52')]

# ----------------------------------------------------------------------------- scattering
# Every per-element random value is hash-based on the BASE element id (hr/hn), so the same tuft / stone / root looks
# identical in the mid tiles, in the caps and in every render window: seams cannot differ by "different random draws".
def tuft_blades(base, d, L, width, bid, salt, nb_rng=(5, 9), fan=0.55, bend_g=(0.3, 0.7), spread_x=0.03, lat_bend=0.5,
                depthk=None, tips=None, root_k=(0.28, 0.5, 0.3), teal_p=0.14, segs=4):
    """Clumps: each tuft fans out nb blades around direction d (n,3).  Returns V,F,A (blades)."""
    nt_ = len(base)
    if nt_ == 0:
        return None
    bid = np.asarray(bid, np.int64)
    nb = np.minimum(nb_rng[0] + (hr(bid, salt + 1) * (nb_rng[1] - nb_rng[0] + 1)).astype(np.int64), nb_rng[1])
    tid = np.repeat(np.arange(nt_), nb)
    j = np.concatenate([np.arange(c) for c in nb])
    n = len(tid)
    bi = bid[tid] * 64 + j
    nbt = nb[tid]
    kk = np.where(nbt > 1, j / np.maximum(nbt - 1, 1) * 2 - 1, 0.0)
    k = kk + 0.12 * hn(bi, salt + 2)
    xax = np.array([1.0, 0, 0])
    nz3 = np.stack([hn(bi, salt + 3), hn(bi, salt + 4), hn(bi, salt + 5)], -1)
    dd = unit(d[tid] + xax[None, :] * (k * fan)[:, None] + 0.06 * nz3)
    lenf = (0.62 + 0.38 * np.cos(np.clip(k, -1, 1) * 1.2)) * (0.75 + 0.25 * hr(bi, salt + 6))
    Lb = L[tid] * lenf
    bb = base[tid] + xax[None, :] * (k * spread_x)[:, None] + np.array([0, 1.0, 0])[None, :] * (0.01 * hn(bi, salt + 7))[:, None]
    wb = width[tid] * (0.8 + 0.4 * hr(bi, salt + 8))
    bend = np.stack([k * lat_bend * (0.5 + 0.7 * hr(bi, salt + 9)), 0.1 * hn(bi, salt + 10) - 0.05,
                     -(bend_g[0] + (bend_g[1] - bend_g[0]) * hr(bi, salt + 11))], -1)
    facing = unit(np.stack([0.55 * hn(bi, salt + 12), -np.ones(n), 0.25 * hn(bi, salt + 13)], -1))
    tone = hr(bid, salt + 14)[tid] * 0.8 + 0.2 * hr(bi, salt + 15)
    tip = ramp(tips or GRASS_TIPS, tone)
    teal = (hr(bid, salt + 16) < teal_p)[tid][:, None]
    tip = np.where(teal, tip * np.array([0.7, 1.0, 0.95]), tip)
    tip = tip * (0.88 + 0.24 * hr(bi, salt + 17))[:, None]
    root = tip * np.array(root_k) + np.array([0.02, 0.06, 0.05])
    if depthk is not None:
        kd = depthk[tid][:, None]
        tip = tip * (1 - 0.45 * kd) + np.array([0.18, 0.42, 0.40]) * 0.45 * kd
        root = root * (1 - 0.4 * kd)
    return blades(bb, dd, Lb, wb, bend, facing, root, tip, segs=segs, rnd=hr(bi, salt + 18))


def add_tufts(sg, *a, mat='grass', **kw):
    r = tuft_blades(*a, **kw)
    if r is not None:
        sg.add(mat, *r)


def scatter_lip(sg, plan, face, rg, P, lo, hi, tufts_per_m=26, hang_per_m=9, rk=1.0):
    """Grass tufts on the turf roll + drooping clumps hanging under it."""
    nt_ = int(tufts_per_m * P)
    s0 = rg.uniform(0, P, nt_)
    z0 = -0.46 * rk * rg.random(nt_) ** 1.2
    L0 = rg.uniform(0.08, 0.22, nt_) * (0.6 + 0.4 * rk)
    s, idx = periodic(s0, P, lo, hi)
    z, Lt = z0[idx], L0[idx]
    n = len(s)
    if n:
        pos, nrm = surface_point(plan, face, s, z, lift=0.0)
        e = 0.004
        dodz = (face.eval(s, z - e)['o'] - face.eval(s, z + e)['o']) / (-2 * e)
        n3 = unit(np.stack([nrm[:, 0], nrm[:, 1], -dodz], -1))
        nz = 0.18 * np.stack([hn(idx, 21), hn(idx, 22), hn(idx, 23)], -1)
        d = unit(n3 + np.array([0, 0, -0.35]) + nz)
        add_tufts(sg, pos, d, Lt, np.full(n, 0.015), idx + 1000, 100, (4, 7), fan=0.7, bend_g=(0.4, 0.9))
    nh = int(hang_per_m * P)
    s0 = rg.uniform(0, P, nh)
    zh = -(0.36 + 0.14 * rg.random(nh)) * rk
    Lh = rg.uniform(0.2, 0.5, nh)
    s, idx = periodic(s0, P, lo, hi)
    n = len(s)
    if n:
        pos, nrm = surface_point(plan, face, s, zh[idx], lift=0.01)
        nz = 0.06 * np.stack([hn(idx, 24), hn(idx, 25), hn(idx, 26)], -1)
        d = unit(np.stack([nrm[:, 0] * 0.3, nrm[:, 1] * 0.3, -np.ones(n)], -1) + nz)
        add_tufts(sg, pos, d, Lh[idx], np.full(n, 0.013), idx + 2000, 200, (3, 5), fan=0.35, bend_g=(-0.1, 0.25), lat_bend=0.25)


def scatter_fringe(sg, plan, rg, P, lo, hi, front_per_m=14, back_per_m=16, hmax=0.52, seed=3, tips=None, root_k=(0.28, 0.5, 0.3), teal_p=0.14, width=0.019, face=None):
    """Tufts standing on the top plane: the fringe above the walking line."""
    r2 = np.random.default_rng(seed)
    for off, (dens, w0, w1, hscale) in enumerate(((front_per_m, -0.04, 0.3, 1.0), (back_per_m, 0.25, 1.7, 0.85))):
        nb = int(dens * P)
        s0 = r2.uniform(0, P, nb)
        w0_ = r2.uniform(w0, w1, nb)
        L0 = r2.uniform(0.35, 1.0, nb)
        s, idx = periodic(s0, P, lo, hi)
        if len(s) == 0:
            continue
        n = len(s)
        w = w0_[idx]
        px, py, nx, ny = plan.eval(s)
        base = np.stack([px - nx * w, py - ny * w, np.zeros(n)], -1)
        clump = 0.5 + 0.7 * pn(s, 1.0, 0.9, P, 101, 3)
        H = np.minimum(L0[idx] * hmax * np.clip(clump, 0.3, 1.2) * hscale + 0.08, hmax)
        d = unit(np.stack([0.12 * hn(idx, 31 + off), 0.08 * hn(idx, 33 + off), np.ones(n)], -1))
        dk = np.clip(w / 1.8, 0, 1)
        ok = plan.inside(base[:, 0], base[:, 1] + 0.001)
        keep = ok
        if face is not None and hasattr(face, 'vkeep'):
            keep = ok & face.vkeep(s, idx + 3000 + 1000 * off, 0.8, 930)
        add_tufts(sg, base[keep], d[keep], H[keep], np.full(keep.sum(), width), idx[keep] + 3000 + 1000 * off, 300 + 100 * off, (6, 11),
                  fan=0.8, bend_g=(0.15, 0.5), spread_x=0.05, lat_bend=0.7, depthk=dk[keep], tips=tips, root_k=root_k, teal_p=teal_p)


def moss_probe(face, s, z, e=0.006):
    o1 = face.eval(s, z + e)['o_big']
    o2 = face.eval(s, z - e)['o_big']
    return np.clip(-(o2 - o1) / (-2 * e) * 2.0, 0, 1)


def scatter_moss(sg, plan, face, rg, P, lo, hi, per_m=16, roll_per_m=14, seed=61, zr=(-0.55, -6.55)):
    """Moss lumps (clusters of tiny bumpy blobs) on ledge tops and on the turf roll."""
    cand = int(per_m * P * 4)
    s0 = rg.uniform(0, P, cand)
    z0 = zr[0] + (zr[1] - zr[0]) * rg.random(cand) ** 1.8
    up = moss_probe(face, s0, z0) if cand else np.zeros(0)
    acc = np.nonzero(rg.random(cand) < up * 1.3)[0][:int(per_m * P)]
    s1, z1 = s0[acc], z0[acc]
    nr = int(roll_per_m * P)
    s2 = rg.uniform(0, P, nr)
    z2 = -0.02 - 0.42 * rg.random(nr) ** 1.2
    sb = np.concatenate([s1, s2])
    zb_ = np.concatenate([z1, z2])
    rb = np.concatenate([rg.uniform(0.035, 0.10, len(s1)), rg.uniform(0.035, 0.075, nr)])
    s, idx = periodic(sb, P, lo, hi)
    if len(s) == 0:
        return
    z, rx = zb_[idx], rb[idx]
    k = 6
    n0 = len(s)
    cid = np.repeat(idx, k) * 8 + np.tile(np.arange(k), n0) + seed * 100000
    s = np.repeat(s, k) + hn(cid, 1) * np.repeat(rx, k) * 0.9
    z = np.repeat(z, k) + hn(cid, 2) * np.repeat(rx, k) * 0.35
    rx = np.repeat(rx, k) * (0.28 + 0.22 * hr(cid, 3))
    n = len(s)
    o = face.eval(s, z)['o']
    pos, nrm = surface_point(plan, face, s, z, lift=rx * 0.1, o=o)
    radii = np.stack([rx * (1.0 + 0.5 * hr(cid, 4)), rx * (0.7 + 0.3 * hr(cid, 5)), rx * (0.7 + 0.3 * hr(cid, 6))], -1)

    def cf(d, i, sid):
        t = fbm3(d[:, 0] * 2.5 + sid, d[:, 1] * 2.5, d[:, 2] * 2.5, 17 + sid % 97, 2)
        return ramp([(0, '#2b5a2d'), (0.5, '#4d8a37'), (1, '#9bc650')], np.clip(0.2 + 0.5 * t + 0.4 * d[:, 2], 0, 1))
    V, F, A = blobs(pos, radii, 0.3 * hn(cid, 7), cf, seed=seed, subdiv=1, rough=0.4, freq=2.0, lump=0.3, ids=cid)
    sg.add('mosspil', V, F, A)


def scatter_undersides(sg, plan, face, rg, P, lo, hi, per_m=4.0):
    """Drooping grass tufts hanging from the bottom edge of the protruding hard layers."""
    n0 = int(per_m * P)
    s0 = rg.uniform(0, P, n0)
    kk = rg.integers(0, 9, n0)
    Lh = rg.uniform(0.14, 0.4, n0)
    s, idx = periodic(s0, P, lo, hi)
    if len(s) == 0:
        return
    k = kk[idx]
    b = face.bounds(s)
    z = np.take_along_axis(b, (k + 1)[None], 0)[0] + 0.02
    ok = (face.hard[k] > 0.5) & (z > -6.0)
    s, z, idx = s[ok], z[ok], idx[ok]
    n = len(s)
    if n == 0:
        return
    pos, nrm = surface_point(plan, face, s, z, lift=0.012)
    nz = 0.05 * np.stack([hn(idx, 41), hn(idx, 42), hn(idx, 43)], -1)
    d = unit(np.stack([nrm[:, 0] * 0.25, nrm[:, 1] * 0.25, -np.ones(n)], -1) + nz)
    add_tufts(sg, pos, d, Lh[idx], np.full(n, 0.012), idx + 4000, 400, (3, 6), fan=0.5, bend_g=(0.0, 0.3), lat_bend=0.3)


def scatter_belly(sg, plan, face, rg, P, lo, hi, per_m=6.0, zfn=None, Lr=(0.14, 0.38)):
    n0 = max(1, int(per_m * P))
    s0 = rg.uniform(0, P, n0)
    Lh = rg.uniform(Lr[0], Lr[1], n0)
    s, idx = periodic(s0, P, lo, hi)
    n = len(s)
    if n == 0:
        return
    z = zfn(s) + 0.05
    pos, nrm = surface_point(plan, face, s, z, lift=0.015)
    nz = 0.06 * np.stack([hn(idx, 44), hn(idx, 45), hn(idx, 46)], -1)
    d = unit(np.stack([nrm[:, 0] * 0.2, nrm[:, 1] * 0.2, -np.ones(n)], -1) + nz)
    add_tufts(sg, pos, d, Lh[idx], np.full(n, 0.012), idx + 5000, 500, (3, 6), fan=0.5, bend_g=(0.0, 0.3), lat_bend=0.3)


def scatter_flowers(sg, plan, P, lo, hi, per_m=1.6, seed=5, region=None, size=1.0, hmax=0.46):
    rr = np.random.default_rng(seed)
    nb = max(1, int(per_m * P))
    s_b = rr.uniform(region[0] if region else 0, region[1] if region else P, nb)
    w_b = rr.uniform(-0.02, 0.9, nb)
    sp_b = rr.integers(0, len(FLOWERS), nb)
    H_b = rr.uniform(0.2, hmax, nb)
    lean_b = rr.normal(0, 0.18, nb)
    npet_b = rr.integers(6, 9, nb)
    Rf_b = rr.uniform(0.05, 0.085, nb) * size
    poff_b = rr.uniform(0, 0.4, (nb, 8))
    yb_b = rr.normal(0, 1, nb)
    if region is None:
        s, idx = periodic(s_b, P, lo, hi)
    else:
        s, idx = s_b, np.arange(nb)
    if len(s) == 0:
        return
    w, sp, H, lean, npet, Rf, poff, yb = w_b[idx], sp_b[idx], H_b[idx], lean_b[idx], npet_b[idx], Rf_b[idx], poff_b[idx], yb_b[idx]
    px, py, nx, ny = plan.eval(s)
    base = np.stack([px - nx * w, py - ny * w, np.zeros(len(s))], -1)
    ok = plan.inside(base[:, 0], base[:, 1] + 0.001)
    base, sp, H, lean, npet, Rf, poff, yb = base[ok], sp[ok], H[ok], lean[ok], npet[ok], Rf[ok], poff[ok], yb[ok]
    n = len(base)
    if n == 0:
        return
    m = 6
    t = np.linspace(0, 1, m)
    paths = np.zeros((n, m, 3))
    paths[:, :, 0] = base[:, None, 0] + lean[:, None] * H[:, None] * t[None, :] ** 1.6
    paths[:, :, 1] = base[:, None, 1] - 0.05 * t[None, :] * yb[:, None]
    paths[:, :, 2] = H[:, None] * t[None, :]
    rad = np.tile(np.linspace(0.007, 0.005, m), (n, 1))
    cs = np.tile(np.array([0.2, 0.45, 0.2]), (n, 1))
    V, F, A = tubes(paths, rad, sides=4, col0=cs * 0.7, col1=cs * 1.2)
    sg.add('stem', V, F, A)
    head = paths[:, -1, :]
    allB, allD, allU, allL, allW, allBd, allC0, allC1, allR = [], [], [], [], [], [], [], [], []
    for k in range(8):
        sel = npet > k
        if sel.sum() == 0:
            continue
        ang = 2 * np.pi * k / npet[sel] + poff[sel, k]
        face_dir = unit(np.stack([lean[sel] * 0.5, -np.ones(sel.sum()), 0.35 * np.ones(sel.sum())], -1))
        e1 = np.tile(np.array([1.0, 0, 0]), (sel.sum(), 1))
        e2 = unit(np.cross(face_dir, e1))
        e1 = unit(np.cross(e2, face_dir))
        d = np.cos(ang)[:, None] * e1 + np.sin(ang)[:, None] * e2
        allB.append(head[sel])
        allD.append(d)
        allU.append(face_dir)
        allL.append(Rf[sel])
        allW.append(Rf[sel] * 0.36)
        allBd.append(face_dir * -0.18)
        allC0.append(np.array([hx(FLOWERS[i][0]) for i in sp[sel]]) * 0.85)
        allC1.append(np.array([hx(FLOWERS[i][1]) for i in sp[sel]]))
        allR.append(poff[sel, k])
    cat = np.concatenate
    V, F, A = cards(cat(allB), cat(allD), cat(allU), cat(allL), cat(allW), cat(allBd), cat(allC0), cat(allC1), rows=3,
                    fold=0.15, shape='round', rnd=cat(allR))
    sg.add('petal', V, F, A)
    cc = np.array([hx(FLOWERS[i][2]) for i in sp])
    V, F, A = disc_fan(head + np.array([0, -0.01, 0]), Rf * 0.34, np.tile([0, -1.0, 0.25], (n, 1)), cc, segs=8, dome=0.014)
    sg.add('center', V, F, A)


def stone_color_fn(zs=None, moss_amt=1.0):
    def fn(d, i, sid):
        deep = zs is not None and zs[i] < -3.2
        base = hx((DEEP_STONES if deep else STONE_COLS)[sid % 5])
        nz = fbm3(d[:, 0] * 2.2 + sid, d[:, 1] * 2.2, d[:, 2] * 2.2, 55 + sid % 211, 3)
        c = base[None, :] * (0.72 + 0.5 * nz[:, None])
        top = np.clip((d[:, 2] - 0.15) * 1.8, 0, 1) * np.clip(0.5 + 1.4 * (fbm3(d[:, 0] * 3 + 4, d[:, 1] * 3, d[:, 2] * 3, 91 + sid % 211, 3) - 0.5), 0, 1) * moss_amt
        mc = ramp([(0, MOSS_A), (1, MOSS_B)], np.clip(nz * 1.3, 0, 1))
        c = mixc(c, mc, sstep(0.25, 0.6, top)[:, None])
        c = c + 0.05 * np.clip(-d[:, 0] * 0.5 + d[:, 2] * 0.5, 0, 1)[:, None] * np.array([1.0, 0.8, 0.3])
        return np.clip(c, 0, 1)
    return fn


def scatter_stones(sg, plan, face, specs, seed):
    """specs rows: (s, z, rx, rz_ratio, ry_ratio, rot, embed, id)."""
    if len(specs) == 0:
        return
    specs = np.asarray(specs, np.float64)
    if hasattr(face, 'vkeep'):
        specs = specs[face.vkeep(specs[:, 0], specs[:, 7] + seed * 10000, 0.6)]
        if len(specs) == 0:
            return
    s, z, rx = specs[:, 0], specs[:, 1], specs[:, 2]
    ry = rx * specs[:, 4]
    rzz = rx * specs[:, 3]
    o = face.eval(s, z)['o']
    pos, nrm = surface_point(plan, face, s, z, lift=-specs[:, 6] * ry, o=o)
    radii = np.stack([rx, ry, rzz], -1)
    sub = 3 if rx.max() < 0.3 else 4
    V, F, A = blobs(pos, radii, specs[:, 5], stone_color_fn(z), seed=seed, subdiv=sub, rough=0.3, freq=1.4, lump=0.3,
                    rough2=0.05, ids=specs[:, 7].astype(np.int64) + seed * 10000)
    sg.add('stone', V, F, A)


def stone_specs(rr, P, lo, hi, n, zr, rx_rng, shared=True, xr=None, face=None):
    s0 = rr.uniform(xr[0] if xr else 0, xr[1] if xr else P, n)
    z0 = rr.uniform(min(zr), max(zr), n)
    rx0 = rr.uniform(*rx_rng, n)
    zr0 = rr.uniform(0.62, 0.95, n)
    yr0 = rr.uniform(0.42, 0.62, n)
    rot0 = rr.normal(0, 0.25, n)
    em0 = rr.uniform(0.15, 0.4, n)
    if shared:
        s, idx = periodic(s0, P, lo, hi)
    else:
        s, idx = s0, np.arange(n)
    return np.stack([s, z0[idx], rx0[idx], zr0[idx], yr0[idx], rot0[idx], em0[idx], idx.astype(np.float64)], 1)


def scatter_roots(sg, plan, face, rr, P, lo, hi, n, zstart, length, r0, kind='root', shared=True, xr=None, branch=True,
                  hang=False, z_fn=None, salt=0):
    """Roots draped on the face (tubes), with side branches; thin hanging rootlets when hang=True."""
    m = 34
    s0 = rr.uniform(xr[0] if xr else 0, xr[1] if xr else P, n)
    z0 = rr.uniform(min(zstart), max(zstart), n)
    if z_fn is not None:
        z0 = z_fn(s0)
    L = rr.uniform(*length, n)
    th0 = rr.normal(0, 0.45 if not hang else 0.12, n)
    ph = rr.uniform(0, 6.28, n)
    fq = rr.uniform(0.6, 1.5, n)
    rad0 = rr.uniform(*r0, n)
    if shared:
        s, idx = periodic(s0, P, lo - 1.5, hi + 1.5)
    else:
        s, idx = s0, np.arange(n)
    N = len(s)
    if N == 0:
        return
    bid = idx.astype(np.int64) + salt * 10000
    if shared and hasattr(face, 'vkeep'):
        km = face.vkeep(s, bid, 0.65, 910)
        s, idx, bid = s[km], idx[km], bid[km]
        N = len(s)
        if N == 0:
            return
    z0, L, th0, ph, fq, rad0 = z0[idx], L[idx], th0[idx], ph[idx], fq[idx], rad0[idx]
    t = np.linspace(0, 1, m)

    def trace(s_start, z_start, Lr, th, phase, freq, rad_start, wob=0.55):
        dl = Lr[:, None] / (m - 1)
        theta = th[:, None] + wob * np.sin(2 * np.pi * (t[None, :] * freq[:, None]) + phase[:, None]) * (0.4 + 0.6 * t[None, :])
        ds_ = np.sin(theta) * dl
        dz_ = -np.cos(theta) * dl * (0.85 + 0.15 * t[None, :])
        ss = s_start[:, None] + np.cumsum(ds_, 1) - ds_[:, :1]
        zz = z_start[:, None] + np.cumsum(dz_, 1) - dz_[:, :1]
        rad = rad_start[:, None] * (1 - 0.92 * t[None, :] ** 0.9) * (1 + 0.14 * np.sin(t[None, :] * 31 + phase[:, None]))
        return ss, zz, rad

    ss, zz, rad = trace(s, z0, L, th0, ph, fq, rad0)
    sets = [(ss, zz, rad, bid)]
    if branch:
        for br in range(2):
            j = (8 + hr(bid, 40 + br) * 12).astype(int)
            sel = hr(bid, 42 + br) < (0.75 if br == 0 else 0.45)
            if sel.sum() == 0:
                continue
            ii = np.nonzero(sel)[0]
            sj, zj, rj = ss[ii, j[ii]], zz[ii, j[ii]], rad[ii, j[ii]] * 0.8
            Lb = L[ii] * (0.3 + 0.3 * hr(bid[ii], 44 + br))
            sgn = np.where(hr(bid[ii], 46 + br) < 0.5, -1.0, 1.0)
            thb = th0[ii] + sgn * (0.45 + 0.5 * hr(bid[ii], 48 + br))
            sets.append(trace(sj, zj, Lb, thb, ph[ii] + 1.7, fq[ii] * 1.3, rj, 0.7) + (bid[ii] + 500 * (br + 1),))
    paths, rads, bids = [], [], []
    for (ss_, zz_, rad_, b_) in sets:
        n_ = ss_.shape[0]
        eo = face.eval(ss_, zz_)['o']
        lift = (0.42 if not hang else 0.0) * rad_ + (0.012 if hang else 0.0)
        pos, nrm = surface_point(plan, face, ss_.ravel(), zz_.ravel(), lift=lift.ravel(), o=eo.ravel())
        pos = pos.reshape(n_, m, 3)
        keep = zz_[:, 0] > face.zbot
        paths.append(pos[keep])
        rads.append(np.maximum(rad_[keep], 0.0015))
        bids.append(b_[keep])
    P_ = np.concatenate(paths)
    R_ = np.concatenate(rads)
    B_ = np.concatenate(bids)
    n_ = len(P_)
    if n_ == 0:
        return
    tone = hr(B_, 50)
    if kind == 'root':
        c0 = ramp(BARK, tone * 0.5) * 0.85
        c1 = ramp(BARK, 0.35 + tone * 0.5)
        mossy = hr(B_, 51) < 0.5
        c1 = np.where(mossy[:, None], mixc(c1, np.array(hx(MOSS_A)), 0.55), c1)
    else:
        c0 = ramp(BARK, tone * 0.4) * 0.8
        c1 = ramp(BARK, 0.5 + tone * 0.4)
    V, F, A = tubes(P_, R_, sides=6 if not hang else 4, col0=c0, col1=c1)
    sg.add('root', V, F, A)


def scatter_vines(sg, plan, face, rr, P, lo, hi, n, length, shared=True, xr=None, zs=-0.47):
    m = 30
    s0 = rr.uniform(xr[0] if xr else 0, xr[1] if xr else P, n)
    L = rr.uniform(*length, n)
    ph = rr.uniform(0, 6.28, n)
    fqv = rr.uniform(1.2, 2.4, n)
    cv = rr.random(n)
    if shared:
        s, idx = periodic(s0, P, lo - 0.5, hi + 0.5)
    else:
        s, idx = s0, np.arange(n)
    N = len(s)
    if N == 0:
        return
    if shared and hasattr(face, 'vkeep'):
        km = face.vkeep(s, idx + 77000, 0.65, 920)
        s, idx = s[km], idx[km]
        N = len(s)
        if N == 0:
            return
    L, ph, fqv, cv = L[idx], ph[idx], fqv[idx], cv[idx]
    t = np.linspace(0, 1, m)
    z = zs - L[:, None] * t[None, :]
    ss = s[:, None] + 0.07 * np.sin(2 * np.pi * (t[None, :] * fqv[:, None]) + ph[:, None]) * (t[None, :] ** 0.5) * (1 + L[:, None] * 0.3)
    eo = face.eval(ss, z)['o']
    lift = 0.03 + 0.012 * np.sin(t * 9)[None, :].repeat(N, 0)
    pos, nrm = surface_point(plan, face, ss.ravel(), z.ravel(), lift=lift.ravel(), o=eo.ravel())
    pos = pos.reshape(N, m, 3)
    rad = np.tile(np.linspace(0.011, 0.005, m), (N, 1))
    cvine = ramp([(0, '#3b5a2a'), (1, '#5c7a30')], cv)
    V, F, A = tubes(pos, rad, sides=4, col0=cvine * 0.8, col1=cvine * 1.1)
    sg.add('root', V, F, A)
    nl = 9
    lid = (idx.astype(np.int64)[:, None] * 16 + np.arange(nl)[None, :]) + 700000 * (1 if shared else 2) + (int(round(zs * 100)) % 997) * 17
    sel_t = np.sort(0.12 + 0.86 * hr(lid, 61), 1)
    jj = np.clip((sel_t * (m - 1)).astype(int), 0, m - 2)
    pts = np.take_along_axis(pos, jj[:, :, None].repeat(3, 2), 1).reshape(-1, 3)
    lidf = lid.ravel()
    sgn = np.tile(np.where(np.arange(nl) % 2 == 0, 1.0, -1.0), (N, 1)).ravel()
    n_ = len(pts)
    dirv = unit(np.stack([sgn * (0.5 + 0.5 * hr(lidf, 62)), -(0.1 + 0.5 * hr(lidf, 63)), -(0.15 + 0.55 * hr(lidf, 64))], -1))
    up = np.tile(np.array([0.0, -1.0, 0.0]), (n_, 1))
    Ll = 0.09 + 0.07 * hr(lidf, 65)
    ci = (hr(lidf, 66) * len(LEAF_COLS)).astype(int)
    c0 = np.array([hx(LEAF_COLS[i][0]) for i in ci])
    c1 = np.array([hx(LEAF_COLS[i][1]) for i in ci])
    V, F, A = cards(pts, dirv, up, Ll, Ll * (0.38 + 0.12 * hr(lidf, 67)), np.stack([np.zeros(n_), np.zeros(n_), -(0.1 + 0.3 * hr(lidf, 68))], -1),
                    c0, c1, rows=4, fold=0.2, shape='ovate', rnd=hr(lidf, 69))
    sg.add('leaf', V, F, A)


# ----------------------------------------------------------------------------- the cliff face (ground)
class GroundFace:
    """Periodic relief o(s, z): outward distance (towards the camera) of the front face from the plan outline."""
    kind = 'ground'

    def __init__(self, P=8.0, seed=11):
        self.P, self.seed = P, seed
        self.h = np.array([0.50, 0.58, 0.46, 0.74, 0.58, 0.92, 0.72, 1.10, 0.90, 1.30, 1.2, 1.4, 1.5, 1.6, 1.8])
        self.hard = np.array([1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1], np.float64)
        self.amp = np.array([0.07, 0.0, 0.15, 0.10, 0.02, 0.17, 0.0, 0.15, 0.11, 0.0, 0.13, 0.0, 0.12, 0.12, 0.1])
        self.layer_cols = LAYER_COLS
        self.lump_k = 1.7
        self.roll_k = 1.0
        self.zbot = -9.05
        self.amp = self.amp * 0.45
        self.vseed = None          # variant seed: interior-only modulation (0 near the periodic seams)
        self.vedge = (0.7, 1.9)

    def vwin(self, s):
        """0 near the tile seams, 1 in the interior (periodic in s)."""
        s = np.asarray(s, np.float64)
        sm = s - np.floor(s / self.P) * self.P
        a, b = self.vedge
        return sstep(a, b, sm) * sstep(a, b, self.P - sm)

    def vkeep(self, s, ids, p=0.6, salt=900):
        """Shared decorations stay everywhere near the seams, but in the interior only a per-variant subset survives."""
        if self.vseed is None:
            return np.ones(np.shape(s), bool)
        w = self.vwin(s)
        return (w < 0.02) | (hr(np.asarray(ids, np.int64) + 1000 * self.vseed, salt) < p)

    def bounds(self, s):
        P, sd = self.P, self.seed
        b = [np.full(s.shape, -0.56 * self.roll_k) + 0.07 * (pn(s, 0.0, 0.6, P, sd + 3, 2) - 0.5)]
        for k in range(len(self.h)):
            w = pn(s, 5.1 * k + 1.0, 0.5, P, sd + 10 + k, 2)
            wave = 0.16 * np.sin(2 * np.pi * ((1 + k % 2) * s / P + 0.37 * k)) + 0.14 * (pn(s, 9.0 * k, 1.3, P, sd + 90 + k, 2) - 0.5)
            vw = 0.0
            if self.vseed is not None:
                vw = self.vwin(s) * 0.45 * (pn(s, 3.7 * k + 11.0, 0.8, P, sd + 500 + 37 * self.vseed + k, 2) - 0.5) * (self.h[k] / 0.8) ** 0.5
            b.append(b[-1] - self.h[k] * (0.6 + 0.8 * w) + wave * (0.5 if k == 0 else 1.0) * 0.6 * (self.h[k] / 0.8) ** 0.5 + vw)
        return np.stack(b)

    def eval(self, s, z):
        s, z = np.broadcast_arrays(np.asarray(s, np.float64), np.asarray(z, np.float64))
        P, sd = self.P, self.seed
        rk = self.roll_k
        rz = (0.19 + 0.10 * pn(s, 11.0, 0.55, P, sd + 1, 2)) * rk
        ro = (0.17 + 0.14 * pn(s, 3.0, 0.8, P, sd + 2, 2)) * rk
        zz = np.clip((z + rz) / rz, -1, 1)
        win = np.sqrt(np.clip(1 - zz * zz, 0, 1))
        o_roll = -0.03 + ro * win + (pn(s, z * 1.0, 3.2, P, sd + 4, 2) - 0.5) * 0.12 * win
        b = self.bounds(s)
        K = b.shape[0] - 1
        L = np.clip((z[None] < b[:-1]).sum(0) - 1, 0, K - 1)
        top = np.take_along_axis(b, L[None], 0)[0]
        bot = np.take_along_axis(b, (L + 1)[None], 0)[0]
        u = np.clip((top - z) / np.maximum(top - bot, 1e-3), 0, 1)
        A = self.amp[L] * 1.45 * (1 - 0.75 * sstep(-3.4, -6.0, z)) * (0.35 + 1.3 * pn(s, L * 7.7 + 2.0, 0.7, P, sd + 30, 2))
        vlump = 0.0
        if self.vseed is not None:
            vw = self.vwin(s)
            A = A * (1 + vw * 1.0 * (pn(s, L * 5.1 + 7.0, 0.6, P, sd + 520 + 11 * self.vseed, 2) - 0.5))
            vlump = vw * ((pn(s, z, 1.1, P, sd + 530 + 13 * self.vseed, 2) - 0.5) * 0.34 + (pn(s, z, 3.1, P, sd + 540 + 7 * self.vseed, 2) - 0.5) * 0.12) * self.lump_k
        hard = self.hard[L]
        bev = sstep(0, 0.22, u)
        droop = 1 - 0.42 * sstep(0.25, 1.0, u)
        o_layer = A * bev * droop * hard + (1 - hard) * 0.04 * np.sin(np.pi * u)
        o_fine = (pn(s, z, 9.0, P, sd + 40, 3) - 0.5) * 0.08 + (pn(s, z, 31.0, P, sd + 41, 2) - 0.5) * 0.02
        lump = ((pn(s, z, 0.9, P, sd + 42, 2) - 0.5) * 0.34 + (pn(s, z, 2.6, P, sd + 43, 2) - 0.5) * 0.14) * self.lump_k
        fade = sstep(-0.50 * rk, -0.95 * rk, z)
        groove = -0.075 * rk * np.exp(-((z + 0.57 * rk) / (0.075 * rk)) ** 2)
        o_big = o_roll + (o_layer + lump + vlump) * fade + groove
        o = o_big + o_fine * (0.35 + 0.65 * bev) * fade
        return dict(o=o, o_big=o_big, L=L, u=u, hard=hard, A=A, rz=rz, ro=ro, fade=fade)

    def ragged(self, s):
        P, sd = self.P, self.seed
        return -7.7 - 0.55 * pn(s, 1.0, 1.1, P, sd + 60, 2) - 0.35 * pn(s, 4.0, 4.0, P, sd + 61, 2)

    def zrows(self, zt, zb):
        return rows_z(zt, zb)

    def cut_mask(self, S, Z, R):
        zb_r = self.ragged(S)
        dn = pn(S, Z, 7.0, self.P, self.seed + 62, 3)
        return sstep(0.0, 0.18, (Z - zb_r) / 0.5 + (dn - 0.5) * 0.7 + 0.1)

    def paint(self, S, Z, R, zr):
        P, sd = self.P, self.seed
        L, u = R['L'], R['u']
        lc = np.array([hx(c) for c in self.layer_cols])
        base = lc[np.minimum(L, len(lc) - 1)]
        var = pn(S, Z * 0.6 + L * 3.1, 3.5, P, sd + 50, 3)
        base = base * (0.78 + 0.44 * var[..., None])
        tint = pn(S, Z * 0.35, 1.6, P, sd + 51, 2)[..., None]
        base = mixc(base, base * np.array([1.12, 0.96, 0.78]), tint)
        base = base * (1.18 - 0.5 * sstep(0.0, 1.0, u) ** 0.8)[..., None] * (1.0 - 0.45 * sstep(-1.5, -7.5, Z))[..., None]
        dodz = np.gradient(R['o_big'], zr, axis=0)
        up = np.clip(-dodz * 2.0, 0, 1)
        nh = pn(S, Z, 5.0, P, sd + 70, 3)
        nh2 = pn(S, Z, 26.0, P, sd + 79, 2)
        drip = pn(S, Z * 0.22, 5.0, P, sd + 71, 2) * np.exp(-np.maximum(-Z - 0.5, 0) / 1.3)
        msk = up * 1.25 + (nh - 0.5) * 0.7 + (nh2 - 0.5) * 0.18 + drip * 0.5 - 0.08 + 0.3 * sstep(-0.6, -1.0, Z) * pn(S, Z, 6.0, P, sd + 72, 2)
        moss = sstep(0.32, 0.6, msk) * (1 - 0.85 * sstep(-4.0, -7.5, Z))
        mn = pn(S, Z, 9.0, P, sd + 73, 3)
        moss_col = ramp([(0, MOSS_A), (0.55, '#3d7032'), (1, MOSS_B)], np.clip(mn * 1.1 + up * 0.15, 0, 1))
        col = mixc(base, moss_col, moss[..., None])
        streak = sstep(0.55, 0.8, pn(S, Z * 0.18, 8.0, P, sd + 74, 2)) * (1 - sstep(-1.0, -6.0, Z))
        col = col * (1 - 0.28 * streak[..., None])
        rollm = sstep(-0.64 * self.roll_k, -0.46 * self.roll_k, Z)[..., None]
        rg = ramp([(0.0, '#1f4a2c'), (0.38, '#3b843a'), (0.75, '#7db443'), (1.0, '#aed45a')], np.clip((Z + 0.52 * self.roll_k) / (0.5 * self.roll_k), 0, 1) ** 0.9 * (0.7 + 0.45 * mn))
        rg = rg * (0.7 + 0.6 * pn(S, Z, 11.0, P, sd + 75, 3))[..., None]
        col = mixc(col, rg, rollm)
        dap = sstep(0.5, 0.75, pn(S, Z, 0.7, P, sd + 80, 3)) * (1 - sstep(-1.0, -5.0, Z))
        col = col * (1 + 0.28 * dap[..., None] * np.array([1.0, 0.85, 0.5])[None, None, :])
        return col, self.cut_mask(S, Z, R)


class LedgeFace(GroundFace):
    """One-way slab: turf roll on top, thin strata face, rounded rocky belly that recedes and hangs to ~0.9 m."""
    kind = 'ledge'

    def __init__(self, P=4.0, seed=23):
        self.P, self.seed = P, seed
        self.h = np.array([0.22, 0.20, 0.24, 0.28, 0.30, 0.34, 0.40, 0.50])
        self.hard = np.array([1, 0, 1, 0, 1, 0, 1, 0], np.float64)
        self.amp = np.array([0.05, 0.0, 0.07, 0.0, 0.06, 0.0, 0.05, 0.0])
        self.layer_cols = LEDGE_COLS
        self.lump_k = 0.3
        self.roll_k = 0.72
        self.zbot = -2.0
        self.zc = -0.42
        self.vseed = None
        self.vedge = (0.5, 1.2)

    def zbelly(self, s):
        P, sd = self.P, self.seed
        return -0.84 - 0.2 * pn(s, 1.3, 0.6, P, sd + 5, 2) - 0.1 * pn(s, 3.0, 2.2, P, sd + 6, 2)

    def eval(self, s, z):
        R = GroundFace.eval(self, s, z)
        zb = self.zbelly(np.asarray(s, np.float64))
        t = np.clip((self.zc - z) / (self.zc - zb), 0, 1)
        bellyo = -0.55 * (1 - np.sqrt(1 - t * t)) + 0.05 * (pn(s, z, 7.0, self.P, self.seed + 8, 2) - 0.5) * t
        R['o'] = R['o'] + bellyo
        R['o_big'] = R['o_big'] + bellyo
        R['t'] = t
        return R

    def zrows(self, zt, zb):
        return rows_z(zt, zb, fine_to=-5.0)

    def cut_mask(self, S, Z, R):
        return 1 - sstep(0.965, 1.0, R['t'])

    def paint(self, S, Z, R, zr):
        col, cut = GroundFace.paint(self, S, Z, R, zr)
        t = R['t']
        rock = ramp([(0, '#82604a'), (0.5, '#5a666c'), (1, '#37495a')], np.clip(t * 1.1, 0, 1))
        col = mixc(col, rock * (0.9 + 0.3 * pn(S, Z, 8.0, self.P, self.seed + 9, 3))[..., None], sstep(0.4, 0.8, t)[..., None])
        col = col * (1 - 0.22 * t[..., None] ** 1.3)
        return col, cut


class PlankFace:
    """Weathered timber: deck plank on a stringer beam; joints, nails, knots, moss in the crevices."""
    kind = 'plank'

    def __init__(self, P=3.2, seed=31):
        self.P, self.seed = P, seed
        self.zd, self.zg, self.zbm = -0.25, -0.285, -0.62
        self.plen = 1.6
        self.zbot = -1.0

    def bottom(self, s):
        return self.zbm - 0.035 * pn(s, 2.0, 1.5, self.P, self.seed + 1, 2)

    @staticmethod
    def _arc(x):
        x = np.clip(x, 0, 1)
        return np.sqrt(1 - (1 - x) ** 2)

    def jd(self, s, shift=0.0):
        L = self.plen
        return np.abs(((s - shift + L / 2) % L) - L / 2)

    def knots(self):
        r = np.random.default_rng(self.seed + 77)
        n = 6
        s = r.uniform(0, self.P, n)
        z = np.where(np.arange(n) % 2 == 0, r.uniform(-0.2, -0.05, n), r.uniform(-0.55, -0.34, n))
        rad = r.uniform(0.025, 0.05, n)
        return s, z, rad

    def eval(self, s, z):
        s, z = np.broadcast_arrays(np.asarray(s, np.float64), np.asarray(z, np.float64))
        P, sd = self.P, self.seed
        bot = self.bottom(s)
        ud = np.clip(-z / -self.zd, 0, 1)
        ub = np.clip((self.zg - z) / (self.zg - bot), 0, 1)
        deck = (z > (self.zd + self.zg) / 2)
        arc = self._arc
        o_deck = 0.065 * arc(ud / 0.16) * arc((1 - ud) / 0.16)
        o_beam = 0.035 * arc(ub / 0.1) * arc((1 - ub) / 0.12)
        gd = self.jd(s, 0.0)
        gb = self.jd(s, self.plen / 2)
        gap_d = np.exp(-(gd / 0.013) ** 2)
        gap_b = np.exp(-(gb / 0.013) ** 2)
        grain = (pn(s, z * 9.0, 2.2, P, sd + 3, 3) - 0.5) * 0.02 + (pn(s, z * 38.0, 1.4, P, sd + 4, 2) - 0.5) * 0.008
        # per-plank slight sag/offset
        bank = (np.floor((s) / self.plen + 0.5) % 2) * 0.012
        o = np.where(deck, o_deck - 0.085 * gap_d + bank, o_beam - 0.085 * gap_b - 0.01 - bank * 0.5) + grain
        ks, kz, kr = self.knots()
        for k in range(len(ks)):
            for sh in (-P, 0, P):
                rr_ = np.hypot(s - ks[k] - sh, (z - kz[k]) * 1.4)
                o = o - 0.02 * np.exp(-(rr_ / kr[k]) ** 2) * (1 + 0.25 * np.sin(rr_ * 150))
        return dict(o=o, o_big=o - grain, deck=deck, ud=ud, ub=ub, gd=gd, gb=gb, bot=bot, knot=None,
                    L=np.zeros(s.shape, int), u=np.zeros(s.shape), fade=np.ones(s.shape))

    def zrows(self, zt, zb):
        return rows_z(zt, zb, fine_to=-2.0, d1=0.008, top_d=0.004, top_to=-0.1)

    def paint(self, S, Z, R, zr):
        P, sd = self.P, self.seed
        deck, ud, ub = R['deck'], R['ud'], R['ub']
        streak = pn(S, Z * 10.0, 1.8, P, sd + 11, 3)
        broad = pn(S, Z * 1.5, 0.9, P, sd + 12, 2)
        t = np.clip(0.2 + 0.5 * streak + 0.35 * broad, 0, 1)
        col = ramp(WOOD, t)
        board = np.where(deck, ud, ub)
        edge = np.minimum(sstep(0.0, 0.18, board), sstep(0.0, 0.18, 1 - board))
        col = col * (0.58 + 0.5 * edge)[..., None]
        top_light = (1 - sstep(0.0, 0.5, ud)) * deck
        col = col * (1 + 0.28 * top_light[..., None] * np.array([1.0, 0.9, 0.6]))
        gap = np.exp(-(np.where(deck, R['gd'], R['gb']) / 0.02) ** 2)
        col = col * (1 - 0.8 * gap[..., None])
        # grey weathering + dark crack lines along the grain
        crack = sstep(0.62, 0.7, pn(S * 1.0, Z * 30.0, 2.5, P, sd + 13, 2)) * 0.5
        col = col * (1 - crack[..., None])
        grey = sstep(0.55, 0.8, pn(S, Z * 3.0, 2.0, P, sd + 14, 3)) * 0.4
        col = mixc(col, np.array([0.45, 0.42, 0.36]) * (0.8 + 0.4 * streak[..., None]), grey[..., None])
        # moss in the crevices & the top bevel
        dodz = np.gradient(R['o_big'], zr, axis=0)
        up = np.clip(-dodz * 2.0, 0, 1)
        msk = (1 - sstep(0.0, 0.14, ud)) * deck * 0.9 + gap * 0.7 + (pn(S, Z, 8.0, P, sd + 15, 3) - 0.55) * 1.2 + up * 0.3
        moss = sstep(0.45, 0.8, msk) * (0.7 + 0.3 * pn(S, Z, 20.0, P, sd + 16, 2))
        moss_col = ramp([(0, MOSS_A), (0.6, '#4f8a38'), (1, MOSS_B)], np.clip(pn(S, Z, 11.0, P, sd + 17, 3) * 1.2, 0, 1))
        col = mixc(col, moss_col, moss[..., None])
        # knots: dark rings
        ks, kz, kr = self.knots()
        for k in range(len(ks)):
            for sh in (-P, 0, P):
                rr_ = np.hypot(S - ks[k] - sh, (Z - kz[k]) * 1.4)
                ring = np.exp(-(rr_ / (kr[k] * 1.6)) ** 2) * (0.5 + 0.5 * np.sin(rr_ * 220))
                col = col * (1 - 0.55 * ring[..., None])
        cut = 1 - sstep(-0.004, 0.006, R['bot'] - Z) * 1.0
        cut = np.where(Z < R['bot'], 0.0, 1.0)
        return col, cut.astype(np.float64)


# ----------------------------------------------------------------------------- belly tufts and ropes (ledge / plank)
def scatter_rope(sg, plan, face, s_c, zt, zb_, n_strokes=5, seed=3):
    """A rope lashing around the beam: a few diagonal, twisted strokes."""
    r2 = np.random.default_rng(seed)
    m = 14
    t = np.linspace(0, 1, m)
    paths = []
    for i in range(n_strokes):
        x0 = s_c + (i - n_strokes / 2) * 0.034
        ss = x0 + 0.045 * t + 0.004 * np.sin(t * 25 + i)
        zz = zt + (zb_ - zt) * t
        o = face.eval(ss, zz)['o'] + 0.022
        pos, _ = surface_point(plan, face, ss, zz, o=o)
        paths.append(pos)
    P_ = np.array(paths)
    n = len(P_)
    rad = np.full((n, m), 0.017) * (1 + 0.15 * np.sin(np.linspace(0, 40, m)))[None, :]
    V, F, A = tubes(P_, rad, sides=5, col0=np.tile(hx('#9c8350'), (n, 1)), col1=np.tile(hx('#c9b27a'), (n, 1)))
    sg.add('rope', V, F, A)


def scatter_nails(sg, plan, face, ss, zs):
    n = len(ss)
    o = face.eval(ss, zs)['o']
    pos, _ = surface_point(plan, face, ss, zs, lift=0.006, o=o)
    cols = np.tile(hx('#33302f'), (n, 1))
    V, F, A = disc_fan(pos, np.full(n, 0.02), np.tile([0, -1.0, 0.1], (n, 1)), cols, segs=8, dome=0.012)
    sg.add('rope', V, F, A)


# ----------------------------------------------------------------------------- materials & lights
class Jardins(Theme):
    name = 'jardins'
    presets = dict(
        ground=dict(P=8.0, w_mid=8.0, h=9.5, top=0.55, cap_w=1.6, anchor=0.35, R=0.55, edge=1.25),
        ledge=dict(P=4.0, w_mid=4.0, h=2.5, top=0.55, cap_w=1.4, anchor=0.3, R=0.36, edge=0.95),
        plank=dict(P=3.2, w_mid=3.2, h=1.9, top=0.45, cap_w=1.2, anchor=0.25, R=0.12, edge=0.75),
    )
    variants = dict(ground=['A', 'B', 'C'], ledge=['A', 'B'], plank=['A', 'B'])
    pass_idx = dict(grass=1, leaf=1, petal=1, stem=1, center=1, mosspil=1)
    fog = FOG_COL
    depth_kw = dict(ground={}, ledge=dict(z0=-0.4, z1=-2.2, k_max=0.25, dark_amt=0.15, d0=-0.4, d1=-2.0),
                    plank=dict(z0=-0.4, z1=-1.6, k_max=0.1, dark_amt=0.1, d0=-0.4, d1=-1.5))
    sheet_bg = ((0.07, 0.19, 0.2), (0.12, 0.3, 0.33))
    webp_q = 88
    comp_kw = dict(kuw=4.0, kuw_mix=0.8, aniso=True, fol_size=1.5, fol_mix=0.55, glow=0.0)

    def face(self, kind, variant='ref'):
        f = dict(ground=GroundFace, ledge=LedgeFace, plank=PlankFace)[kind]()
        if variant in ('A', 'B', 'C') and hasattr(f, 'vseed'):
            f.vseed = 'ABC'.index(variant) + 1
        return f

    def commit(self, sg, mats, kind):
        return sg.commit(mats, depth_fn_factory(self.fog, **self.depth_kw.get(kind, {})), self.pass_idx)

    def materials(self, kind='ground'):
        P = self.presets[kind]['P']
        g1 = make_tile_image('grain', 1024, 'fbm', 16, 6, 3)
        g2 = make_tile_image('cells', 512, 'cells', 7, 1, 5)
        gw = make_tile_image('wood', 1024, 'fbm', 6, 5, 9)
        mats = {}
        # ---- earth / turf face
        m, nt = new_material('J_face')
        out = NN(nt, 'ShaderNodeOutputMaterial')
        b = NN(nt, 'ShaderNodeBsdfPrincipled')
        col = attribute(nt, 'Col', 'Color')
        if kind == 'plank':
            gr = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', tex_xz(nt, gw, 0.4, 6.0, period=P), 0.6),
                       mathn(nt, 'MULTIPLY', tex_xz(nt, g1, 2.0, period=P), 0.4))
            gv = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', mathn(nt, 'SUBTRACT', gr, 0.5), 0.35), 1.0)
            bh = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', tex_xz(nt, gw, 0.4, 7.0, period=P), 0.8), tex_xz(nt, g1, 3.0, period=P))
            b.inputs['Roughness'].default_value = 0.7
            b.inputs['Specular IOR Level'].default_value = 0.3
            bs, bd = 0.7, 0.012
        else:
            gr = tex_xz(nt, g1, 2.0, period=P)
            gv = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', mathn(nt, 'SUBTRACT', gr, 0.5), 0.28), 1.0)
            bh = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', tex_xz(nt, g1, 1.0, period=P), 0.8),
                       mathn(nt, 'MULTIPLY', tex_xz(nt, g2, 0.5, period=P), 0.35))
            b.inputs['Roughness'].default_value = 0.88
            b.inputs['Specular IOR Level'].default_value = 0.18
            bs, bd = 0.55, 0.03
        col = C._mul_col(nt, col, gv)
        nt.links.new(col, b.inputs['Base Color'])
        bn = NN(nt, 'ShaderNodeBump', {'Height': bh, 'Strength': bs, 'Distance': bd})
        nt.links.new(O(bn, 'Normal'), b.inputs['Normal'])
        tr = NN(nt, 'ShaderNodeBsdfTransparent')
        mx = NN(nt, 'ShaderNodeMixShader', {'Fac': attribute(nt, 'Cut', 'Fac'), 1: O(tr), 2: O(b)})
        nt.links.new(O(mx), out.inputs['Surface'])
        mats['face'] = m
        # ---- stones (box projected)
        m, nt = new_material('J_stone')
        out = NN(nt, 'ShaderNodeOutputMaterial')
        b = NN(nt, 'ShaderNodeBsdfPrincipled')
        col = attribute(nt, 'Col', 'Color')
        gr = tex_box(nt, g1, 2.0, period=P)
        gv = mathn(nt, 'ADD', mathn(nt, 'MULTIPLY', mathn(nt, 'SUBTRACT', gr, 0.5), 0.6), 1.0)
        col = C._mul_col(nt, col, gv)
        nt.links.new(col, b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = 0.7
        b.inputs['Specular IOR Level'].default_value = 0.3
        bh = mathn(nt, 'ADD', tex_box(nt, g1, 2.0, period=P), mathn(nt, 'MULTIPLY', tex_box(nt, g2, 1.0, period=P), 0.5))
        bn = NN(nt, 'ShaderNodeBump', {'Height': bh, 'Strength': 0.6, 'Distance': 0.02})
        nt.links.new(O(bn, 'Normal'), b.inputs['Normal'])
        nt.links.new(O(b), out.inputs['Surface'])
        mats['stone'] = m
        mats['root'] = surface_material('J_root', rough=0.82, spec=0.2)
        mats['grass'] = surface_material('J_grass', rough=0.55, spec=0.3, sss=0.25, translucent=0.5)
        mats['leaf'] = surface_material('J_leaf', rough=0.5, spec=0.3, translucent=0.5, sss=0.2)
        mats['mosspil'] = surface_material('J_mosspil', rough=0.95, spec=0.1, sss=0.4, sheen=0.6, translucent=0.25)
        mats['petal'] = surface_material('J_petal', rough=0.5, spec=0.25, translucent=0.45)
        mats['center'] = surface_material('J_center', rough=0.7, spec=0.2)
        mats['stem'] = surface_material('J_stem', rough=0.6, spec=0.2, translucent=0.3)
        mats['rope'] = surface_material('J_rope', rough=0.6, spec=0.4)
        return mats

    def lights(self, kind='ground'):
        sun('Key', (0.45, 0.50, -0.74), (1.0, 0.86, 0.62), 4.6, 5.0)
        sun('Rim', (-0.25, -0.85, -0.45), (0.80, 1.0, 0.55), 3.2, 4.0, loc=(0, 10, 10))
        sun('Fill', (-0.4, 0.3, -0.4), (0.45, 0.78, 0.85), 0.35, 25.0)
        sun('Bounce', (0.15, 0.4, 0.9), (0.95, 0.65, 0.38), 0.7 if kind == 'ground' else 1.1, 40.0, loc=(0, -10, -10))
        sun('Front', (0.1, 1.0, -0.12), (0.85, 0.95, 0.85), 0.25 if kind == 'ground' else 0.85, 30.0, loc=(0, -10, 0))
        setup_world('#a6e0cc', '#5aa59a', '#8b6a3c', strength=0.75)

    # ------------------------------------------------------------------------- builders
    def build(self, kind, sg, spec, variant, rx0, rx1, zt, zb, face):
        return dict(ground=self.build_ground, ledge=self.build_ledge, plank=self.build_plank)[kind](
            sg, spec, variant, rx0, rx1, zt, zb, face)

    @staticmethod
    def green_top(S, W):
        return ramp([(0, '#4b8f3a'), (1, '#1f4a30')], np.clip(W / 2.4, 0, 1))

    def build_ground(self, sg, spec, variant, rx0, rx1, zt, zb, face):
        P = face.P
        plan = spec['plan']
        lo, hi = plan.s_range(rx0, rx1)
        build_face(sg, plan, face, lo, hi, 0.0, zb)
        build_top(sg, plan, lo, hi, self.green_top)
        rg = np.random.default_rng(100)
        scatter_lip(sg, plan, face, rg, P, lo, hi)
        scatter_fringe(sg, plan, rg, P, lo, hi)
        scatter_flowers(sg, plan, P, lo, hi, per_m=0.45, seed=5, size=1.15)
        sp1 = stone_specs(rg, P, lo - 0.7, hi + 0.7, 12, (-0.9, -3.4), (0.12, 0.3), True)
        sp3 = stone_specs(rg, P, lo - 1.0, hi + 1.0, 26, (-3.0, -7.8), (0.25, 0.6), True)
        scatter_stones(sg, plan, face, sp3, 23)
        sp2 = stone_specs(rg, P, lo - 0.3, hi + 0.3, 36, (-0.8, -7.0), (0.035, 0.1), True)
        scatter_stones(sg, plan, face, sp1, 21)
        scatter_stones(sg, plan, face, sp2, 22)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 4, (-0.5, -1.3), (1.0, 2.4), (0.035, 0.06), 'root', salt=1)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 5, (-1.8, -5.5), (1.2, 2.6), (0.03, 0.06), 'root', salt=2)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 16, (-7, -7), (0.35, 1.0), (0.02, 0.05), 'root', branch=True,
                      z_fn=lambda s_: face.ragged(s_) + 0.25, salt=3)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 90, (-0.42, -0.5), (0.3, 1.4), (0.006, 0.014), 'hang', branch=False, hang=True, salt=4)
        scatter_vines(sg, plan, face, rg, P, lo, hi, 6, (0.5, 1.6))
        scatter_moss(sg, plan, face, rg, P, lo, hi)
        scatter_undersides(sg, plan, face, rg, P, lo, hi)
        edge = self.presets['ground']['edge']
        if variant in ('A', 'B', 'C'):
            vi = 'ABC'.index(variant)
            rv = np.random.default_rng(300 + vi * 17)
            xr = (edge, P - edge)
            sp = stone_specs(rv, P, lo, hi, 3, (-1.6, -6.0), (0.28, 0.5), False, xr)
            scatter_stones(sg, plan, face, sp, 40 + vi)
            scatter_roots(sg, plan, face, rv, P, lo, hi, 3, (-0.5, -1.0), (1.8, 3.6), (0.05, 0.09), 'root', False, xr, salt=5)
            scatter_vines(sg, plan, face, rv, P, lo, hi, 3, (1.0, 2.6), False, xr)
            scatter_flowers(sg, plan, P, lo, hi, per_m=0.15, seed=70 + vi, region=xr)
        elif variant == 'cap':
            rv = np.random.default_rng(777 if plan.mode == 'L' else 778)
            xe = spec['end']
            xr = (xe + 0.1, xe + 0.55) if plan.mode == 'L' else (xe - 0.55, xe - 0.1)
            sp = stone_specs(rv, P, lo, hi, 2, (-1.0, -5.0), (0.2, 0.3), False, xr)
            scatter_stones(sg, plan, face, sp, 45)
            scatter_roots(sg, plan, face, rv, P, lo, hi, 2, (-0.5, -0.9), (1.5, 3.0), (0.045, 0.07), 'root', False, xr, salt=6)
            scatter_vines(sg, plan, face, rv, P, lo, hi, 1, (0.8, 1.6), False, xr)

    def build_ledge(self, sg, spec, variant, rx0, rx1, zt, zb, face):
        P = face.P
        plan = spec['plan']
        lo, hi = plan.s_range(rx0, rx1)
        build_face(sg, plan, face, lo, hi, 0.0, zb)
        build_top(sg, plan, lo, hi, lambda S, W: ramp([(0, '#4b8f3a'), (1, '#1f4a30')], np.clip(W / 1.4, 0, 1)), depth=1.4)
        rg = np.random.default_rng(200)
        scatter_lip(sg, plan, face, rg, P, lo, hi, tufts_per_m=24, hang_per_m=3, rk=0.72)
        scatter_fringe(sg, plan, rg, P, lo, hi, front_per_m=12, back_per_m=9, hmax=0.46, seed=13)
        scatter_flowers(sg, plan, P, lo, hi, per_m=1.3, seed=15)
        sp = stone_specs(rg, P, lo - 0.3, hi + 0.3, 8, (-0.5, -0.7), (0.07, 0.15), True)
        scatter_stones(sg, plan, face, sp, 24)
        scatter_moss(sg, plan, face, rg, P, lo, hi, per_m=0, roll_per_m=12, zr=(-0.5, -0.6), seed=64)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 22, (-0.6, -0.6), (0.3, 1.0), (0.008, 0.018), 'hang', branch=False, hang=True,
                      z_fn=lambda s_: face.zbelly(s_) + 0.06, salt=7)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 2, (-0.5, -0.8), (0.5, 1.0), (0.03, 0.045), 'root', True, salt=8)
        scatter_belly(sg, plan, face, rg, P, lo, hi, 7.0, face.zbelly)
        scatter_vines(sg, plan, face, rg, P, lo, hi, 3, (0.4, 1.0), zs=-0.36)
        edge = self.presets['ledge']['edge']
        if variant in ('A', 'B'):
            vi = 'AB'.index(variant)
            rv = np.random.default_rng(400 + vi * 13)
            xr = (edge, P - edge)
            scatter_vines(sg, plan, face, rv, P, lo, hi, 2, (0.5, 1.2), False, xr)
            scatter_roots(sg, plan, face, rv, P, lo, hi, 2, (-0.5, -0.7), (0.5, 1.1), (0.03, 0.05), 'root', False, xr, salt=9)
            scatter_flowers(sg, plan, P, lo, hi, per_m=1.0, seed=75 + vi, region=xr)
            sp = stone_specs(rv, P, lo, hi, 2, (-0.5, -0.6), (0.09, 0.14), False, xr)
            scatter_stones(sg, plan, face, sp, 50 + vi)
        elif variant == 'cap':
            rv = np.random.default_rng(477 if plan.mode == 'L' else 478)
            xe = spec['end']
            xr = (xe + 0.1, xe + 0.4) if plan.mode == 'L' else (xe - 0.4, xe - 0.1)
            scatter_vines(sg, plan, face, rv, P, lo, hi, 1, (0.5, 1.0), False, xr)

    def build_plank(self, sg, spec, variant, rx0, rx1, zt, zb, face):
        P = face.P
        plan = spec['plan']
        lo, hi = plan.s_range(rx0, rx1)
        build_face(sg, plan, face, lo, hi, 0.0, zb)
        build_top(sg, plan, lo, hi, lambda S, W: ramp([(0, '#8d6338'), (1, '#4c3622')], np.clip(W / 1.2, 0, 1)), depth=1.2)
        rg = np.random.default_rng(300)
        scatter_fringe(sg, plan, rg, P, lo, hi, front_per_m=3, back_per_m=3, hmax=0.34, seed=17)
        scatter_flowers(sg, plan, P, lo, hi, per_m=0.5, seed=19)
        scatter_moss(sg, plan, face, rg, P, lo, hi, per_m=14, roll_per_m=0, zr=(-0.02, -0.22), seed=65)
        scatter_roots(sg, plan, face, rg, P, lo, hi, 20, (-0.6, -0.6), (0.3, 1.0), (0.007, 0.014), 'hang', branch=False, hang=True,
                      z_fn=lambda s_: face.bottom(s_) + 0.03, salt=10)
        scatter_belly(sg, plan, face, rg, P, lo, hi, 5.0, face.bottom, (0.1, 0.3))
        # nails at the plank joints
        L = face.plen
        ks = np.arange(int(math.floor(lo / L)) - 1, int(math.ceil(hi / L)) + 2)
        sn = np.concatenate([ks * L - 0.13, ks * L + 0.13, ks * L + L / 2 - 0.13, ks * L + L / 2 + 0.13])
        zn = np.concatenate([np.full(len(ks) * 2, -0.12), np.full(len(ks) * 2, -0.45)])
        m = (sn >= lo) & (sn <= hi)
        scatter_nails(sg, plan, face, sn[m], zn[m])
        edge = self.presets['plank']['edge']
        if variant in ('A', 'B'):
            vi = 'AB'.index(variant)
            rv = np.random.default_rng(500 + vi * 11)
            xr = (edge, P - edge)
            scatter_rope(sg, plan, face, 1.6 + (0.1 if vi else -0.1), -0.02, face.zbm + 0.03, seed=5 + vi)
            scatter_vines(sg, plan, face, rv, P, lo, hi, 1, (0.3, 0.7), False, xr)
            scatter_flowers(sg, plan, P, lo, hi, per_m=0.8, seed=80 + vi, region=xr)


def main():
    run_theme(Jardins())


if __name__ == '__main__':
    main()
