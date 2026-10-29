"""Level props for Journey Next "Echos" v2: ONE glTF (13 top-level prop nodes) + a JSON manifest, textured like Sile.

Run (Client project root, heavy: use the lock):
    tools/blender/run.sh tools/blender/props.py                        # everything -> wwwroot/models/journey-next/props.glb + props.json
    tools/blender/run.sh tools/blender/props.py -- --only Spring,Shard --out props_test.glb      # subset, scratch file
    PROPS_AO=0 (skip the AO bake) PROPS_SIZE=1024 (half-size atlases) PROPS_WEBP=86 PROPS_DUMP=/tmp/dir (write atlas PNGs)

DESIGN (original; nothing copies another game's props):
  Shard        amber crystal ~0.5 m: elongated 8-sided double-pointed cut in two halves with a glowing core belt, faceted bevels,
               amber glass painted with inner light. ONE mesh (Shard_Gem), ONE material (the game instances it).
  MemoryOrb    a layered seed-orb: two translucent shells (rim-lit alpha), a glowing mint core seed, a green sprout curled inside,
               a gold seam ridge, three tilted-orbit motes.
  Spring       coral mushroom-trampoline: slender cream stem with a golden coil, gilled underside, glossy cap with cream spots and a
               rolled cream rim, leaf petals and a flared mossy foot.
  Checkpoint   chunky carved totem post on a stone plinth, teal tiled roof, gold inlays, a big lantern and a swallow-tail banner on a
               5-bone cloth chain (ONE node, two states: Dim sage / Lit gold, the unused chain collapses to a point).
  Arch         goal gate: bevelled voussoirs with carved relief and moss, gold keystone + inlay + gem, carved pillars, ivy, lanterns.
  Thorns A/B/C coral crystal thorn clusters: angular bevelled crystals over a dark cracked crust, glowing tips.
  Lantern      gold cage lantern with glass panes and a two-layer flame.
  PortalFrame  carved dark wood frame (stepped moulding, gilded relief scrolls), corner sunburst rosettes, cords ending in tassels.
               PortalPlane = UV quad for the painting (uses its own cream material, not the atlas).
  Pedestal     carved stone plinth, fluted shaft with gold bands, glowing lobed pod lantern.
  PlankWood    tileable plank slab with carved planks, nails and lashed ropes.

PIPELINE (deterministic, fixed seeds, no external image):
  1. parts are modelled with bmesh / lathes / tubes + bevel + weighted normals (smooth normals so the game's outline hull never cracks);
  2. Blender's smart UV project + island scale + pack puts every part into one of TWO 2048^2 atlases (A: stone/wood/gold, B: organic/glow);
  3. every texel is rasterised to its 3D position / normal / tangent frame; Cycles bakes ambient occlusion; procedural painters written
     in numpy (functions of position, normal, AO and convexity) produce baseColor, height (-> normal map), roughness/metal (ORM),
     emissive and alpha, so UV seams are invisible;
  4. glTF 2.0 PBR export with WebP textures; `extras.noOutline` on glow / shell materials (the game's Look.js skips their outline).
"""
import sys
import os
import math
import json
import time
import random

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, Quaternion
import kit
from kit import apply_modifiers, stats

T0 = time.time()
PI = math.pi
TAU = 2 * math.pi
V = Vector
ATLAS = int(os.environ.get('PROPS_SIZE', '2048'))
PAD = max(4, ATLAS // 330)
DO_AO = os.environ.get('PROPS_AO', '1') != '0'
np.seterr(all='ignore')
BUILD_ARGS = {}
if '--' in sys.argv:
    _a = sys.argv[sys.argv.index('--') + 1:]
    _i = 0
    while _i < len(_a):
        if _a[_i].startswith('--'):
            _has = _i + 1 < len(_a) and not _a[_i + 1].startswith('--')
            BUILD_ARGS[_a[_i][2:]] = _a[_i + 1] if _has else True
            _i += 2 if _has else 1
        else:
            _i += 1


def tick(msg):
    print('[%6.1fs] %s' % (time.time() - T0, msg), flush=True)


# ------------------------------------------------------------------------------------------------------ colour + noise
def hs(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def hx(h):
    return tuple(float(x) for x in hs(h))


def sstep(e0, e1, x):
    t = np.clip((np.asarray(x, np.float32) - e0) / (e1 - e0 + 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mixc(a, b, t):
    t = np.asarray(t, dtype=np.float32)
    return a + (b - a) * t[..., None]


def grad(stops, t):
    """Multi-stop gradient: stops = [(pos, hex), ...] ascending; t array -> (..., 3)."""
    t = np.asarray(t, dtype=np.float32)
    out = np.zeros(t.shape + (3,), dtype=np.float32) + hs(stops[0][1])
    for (p0, c0), (p1, c1) in zip(stops[:-1], stops[1:]):
        k = np.clip((t - p0) / (p1 - p0 + 1e-9), 0, 1)
        out = np.where((t >= p0)[..., None], hs(c0) + (hs(c1) - hs(c0)) * k[..., None], out)
    return out


def _h3(ix, iy, iz, seed):
    h = (ix.astype(np.uint32) * np.uint32(374761393)) ^ (iy.astype(np.uint32) * np.uint32(668265263)) ^ (iz.astype(np.uint32) * np.uint32(2147483647))
    h ^= np.uint32((seed * 2246822519 + 12345) & 0xFFFFFFFF)
    h ^= h >> np.uint32(13)
    h *= np.uint32(1274126177)
    h ^= h >> np.uint32(16)
    return (h & np.uint32(0xFFFFFF)).astype(np.float32) / np.float32(16777216.0)


def vn3(p, seed=0):
    """3D value noise, p (K,3) float -> (K,) in 0..1."""
    f = np.floor(p)
    fr = (p - f).astype(np.float32)
    i = f.astype(np.int64)
    s = fr * fr * (3 - 2 * fr)
    x0, y0, z0 = i[:, 0], i[:, 1], i[:, 2]
    c = lambda dx, dy, dz: _h3(x0 + dx, y0 + dy, z0 + dz, seed)
    sx, sy, sz = s[:, 0], s[:, 1], s[:, 2]
    a = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * sx
    b = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * sx
    d = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * sx
    e = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * sx
    return (a + (b - a) * sy) + ((d + (e - d) * sy) - (a + (b - a) * sy)) * sz


def fbm3(p, octaves=3, seed=0, gain=0.5):
    tot, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        tot = tot + amp * vn3(p * (2.0 ** o) + o * 17.3, seed + o * 31)
        norm += amp
        amp *= gain
    return (tot / norm).astype(np.float32)


def voronoi3(p, seed=0):
    """3D cellular noise: returns (f1, f2, cell id 0..1) for p (K,3)."""
    f = np.floor(p)
    fr = (p - f).astype(np.float32)
    i = f.astype(np.int64)
    f1 = np.full(len(p), 9.0, np.float32)
    f2 = f1.copy()
    cid = np.zeros(len(p), np.float32)
    for dz in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                cx, cy, cz = i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz
                jx, jy, jz = _h3(cx, cy, cz, seed), _h3(cx, cy, cz, seed + 101), _h3(cx, cy, cz, seed + 202)
                d = np.sqrt((dx + jx - fr[:, 0]) ** 2 + (dy + jy - fr[:, 1]) ** 2 + (dz + jz - fr[:, 2]) ** 2)
                m = d < f1
                f2 = np.where(m, f1, np.minimum(f2, d))
                cid = np.where(m, _h3(cx, cy, cz, seed + 7), cid)
                f1 = np.where(m, d, f1)
    return f1, f2, cid


# ------------------------------------------------------------------------------------------------------ geometry helpers
def link(obj):
    if obj.name not in bpy.context.collection.objects:
        bpy.context.collection.objects.link(obj)
    return obj


def mk(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    link(obj)
    return obj


def fix_normals(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def transform_verts(obj, matrix):
    obj.data.transform(matrix)
    obj.data.update()
    return obj


def mat_t(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return Matrix.Translation(loc) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))


def catmull(pts, n=4):
    out = []
    P = [Vector(p) for p in pts]
    for i in range(len(P) - 1):
        p0 = P[i - 1] if i > 0 else P[i] * 2 - P[i + 1]
        p1, p2 = P[i], P[i + 1]
        p3 = P[i + 2] if i + 2 < len(P) else P[i + 1] * 2 - P[i]
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)))
    out.append(tuple(P[-1]))
    return out


def lathe(name, profile, segs, phase=0.0, wobble=None, cap_bottom=False, cap_top=False, center=(0, 0, 0), lean=None, scale_xy=(1.0, 1.0)):
    """Surface of revolution around Z. profile [(r, z)] (any direction: orientation is fixed automatically).
    wobble(theta, z) multiplies r; lean(z) -> (dx, dy) bends the axis."""
    verts, faces = [], []
    profile = list(profile)
    poly = profile + [(0.0, profile[-1][1]), (0.0, profile[0][1])]
    area = sum(poly[k][0] * poly[(k + 1) % len(poly)][1] - poly[(k + 1) % len(poly)][0] * poly[k][1] for k in range(len(poly)))
    if area < -1e-9:
        profile.reverse()
    rings = []
    for (r, z) in profile:
        ox, oy = lean(z) if lean else (0.0, 0.0)
        if r < 1e-7:
            verts.append((center[0] + ox, center[1] + oy, center[2] + z))
            rings.append([len(verts) - 1])
        else:
            ring = []
            for j in range(segs):
                th = phase + TAU * j / segs
                rr = r * (wobble(th, z) if wobble else 1.0)
                verts.append((center[0] + ox + rr * math.cos(th) * scale_xy[0], center[1] + oy + rr * math.sin(th) * scale_xy[1], center[2] + z))
                ring.append(len(verts) - 1)
            rings.append(ring)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        for j in range(segs):
            j2 = (j + 1) % segs
            if len(a) == 1:
                faces.append((a[0], b[j2], b[j]))
            elif len(b) == 1:
                faces.append((a[j], a[j2], b[0]))
            else:
                faces.append((a[j], a[j2], b[j2], b[j]))
    if cap_bottom and len(rings[0]) > 1:
        faces.append(tuple(reversed(rings[0])))
    if cap_top and len(rings[-1]) > 1:
        faces.append(tuple(rings[-1]))
    return mk(name, verts, faces)


def ellipsoid(name, c, radii, segs=16, rings=10, rot=None):
    prof = [(math.sin(PI * k / rings), -math.cos(PI * k / rings)) for k in range(rings + 1)]
    prof[0] = (0.0, -1.0)
    prof[-1] = (0.0, 1.0)
    obj = lathe(name, prof, segs)
    transform_verts(obj, Matrix.Translation(c) @ (Euler(rot, 'XYZ').to_matrix().to_4x4() if rot else Matrix.Identity(4)) @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0)))
    return obj


def tube(name, pts, radius, taper=None, res=6, cap=True, n=3):
    """Round tube along a Catmull-Rom path (parallel-transport frames). radius: float or f(t)."""
    P = [Vector(p) for p in (catmull(pts, n) if n > 1 else pts)]
    cnt = len(P)
    T = [(P[min(i + 1, cnt - 1)] - P[max(i - 1, 0)]).normalized() for i in range(cnt)]
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = T[0].cross(up).normalized()
    verts, faces = [], []
    for i in range(cnt):
        nrm = (nrm - T[i] * nrm.dot(T[i])).normalized()
        bn = T[i].cross(nrm)
        t = i / max(1, cnt - 1)
        r = radius(t) if callable(radius) else radius * ((taper[0] + (taper[1] - taper[0]) * t) if taper else 1.0)
        for k in range(res):
            a = TAU * k / res
            verts.append(tuple(P[i] + (nrm * math.cos(a) + bn * math.sin(a)) * r))
    for i in range(cnt - 1):
        for k in range(res):
            k2 = (k + 1) % res
            faces.append((i * res + k, i * res + k2, (i + 1) * res + k2, (i + 1) * res + k))
    if cap:
        faces.append(tuple(reversed(range(res))))
        faces.append(tuple((cnt - 1) * res + k for k in range(res)))
    return mk(name, verts, faces)


def block(name, c, size, rot=(0, 0, 0)):
    """Box centred at c (raw: bevel it through the part's finish settings)."""
    hx_, hy_, hz_ = size[0] / 2, size[1] / 2, size[2] / 2
    v = [(-hx_, -hy_, -hz_), (hx_, -hy_, -hz_), (hx_, hy_, -hz_), (-hx_, hy_, -hz_), (-hx_, -hy_, hz_), (hx_, -hy_, hz_), (hx_, hy_, hz_), (-hx_, hy_, hz_)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    obj = mk(name, v, f)
    fix_normals(obj)
    transform_verts(obj, Matrix.Translation(c) @ Euler(rot, 'XYZ').to_matrix().to_4x4())
    return obj


def sub_block(name, c, size, cuts=(1, 1, 1), rot=(0, 0, 0)):
    """Box with subdivided faces (needed so relief / bevels have vertices to work with)."""
    obj = block(name, c, size, rot)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for axis, n in enumerate(cuts):
        if n > 1:
            edges = [e for e in bm.edges if abs(e.verts[0].co[axis] - e.verts[1].co[axis]) > 1e-6 and all(abs(e.verts[0].co[o] - e.verts[1].co[o]) < 1e-6 for o in range(3) if o != axis)]
            # rotated blocks: fall back to bmesh subdivide of all edges
            if edges:
                bmesh.ops.subdivide_edges(bm, edges=edges, cuts=n - 1, use_grid_fill=True)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def torus_ring(name, c, major, minor, axis='Z', segs=24, minor_segs=8, scale=(1, 1, 1)):
    verts, faces = [], []
    for i in range(segs):
        a = TAU * i / segs
        for j in range(minor_segs):
            b = TAU * j / minor_segs
            r = major + minor * math.cos(b)
            verts.append((r * math.cos(a) * scale[0], r * math.sin(a) * scale[1], minor * math.sin(b) * scale[2]))
    for i in range(segs):
        for j in range(minor_segs):
            a0, a1 = i, (i + 1) % segs
            b0, b1 = j, (j + 1) % minor_segs
            faces.append((a0 * minor_segs + b0, a1 * minor_segs + b0, a1 * minor_segs + b1, a0 * minor_segs + b1))
    obj = mk(name, verts, faces)
    fix_normals(obj)
    rot = {'Z': Matrix.Identity(4), 'X': Matrix.Rotation(PI / 2, 4, 'Y'), 'Y': Matrix.Rotation(PI / 2, 4, 'X')}[axis]
    transform_verts(obj, Matrix.Translation(c) @ rot)
    return obj


def arc_band(name, c, r0, r1, y0, y1, a0, a1, steps):
    """Closed band along an arc in the XZ plane (angle from +X toward +Z), thickness along Y."""
    verts, faces = [], []
    for k in range(steps + 1):
        a = a0 + (a1 - a0) * k / steps
        ca, sa = math.cos(a), math.sin(a)
        for r in (r0, r1):
            for y in (y0, y1):
                verts.append((c[0] + r * ca, y, c[2] + r * sa))
    for k in range(steps):
        b = k * 4
        n = b + 4
        faces += [(b + 0, n + 0, n + 1, b + 1), (b + 2, b + 3, n + 3, n + 2), (b + 0, b + 2, n + 2, n + 0), (b + 1, n + 1, n + 3, b + 3)]
    faces.append((0, 1, 3, 2))
    e = steps * 4
    faces.append((e + 0, e + 2, e + 3, e + 1))
    obj = mk(name, verts, faces)
    return fix_normals(obj)


def wedge(name, c, r0, r1, a0, a1, y0, y1, subs=(1, 1)):
    """Arch stone: annular sector in the XZ plane (angles from +X toward +Z), thickness y0..y1; subs = (radial, angular) cuts."""
    nr, na = subs
    verts, faces = [], []
    idx = {}
    for yi, y in enumerate((y0, y1)):
        for ri in range(nr + 1):
            for ai in range(na + 1):
                r = r0 + (r1 - r0) * ri / nr
                a = a0 + (a1 - a0) * ai / na
                # chord-flat faces at the radial limits keep the stone straight edged
                idx[(yi, ri, ai)] = len(verts)
                verts.append((c[0] + r * math.cos(a), y, c[2] + r * math.sin(a)))
    quad = lambda yi, ri, ai: (idx[(yi, ri, ai)], idx[(yi, ri + 1, ai)], idx[(yi, ri + 1, ai + 1)], idx[(yi, ri, ai + 1)])
    for ri in range(nr):
        for ai in range(na):
            faces.append(quad(0, ri, ai))
            faces.append(quad(1, ri, ai)[::-1])
    for ri in range(nr):          # radial sides (a0, a1 ends)
        for yi_ in range(1):
            faces.append((idx[(0, ri, 0)], idx[(1, ri, 0)], idx[(1, ri + 1, 0)], idx[(0, ri + 1, 0)]))
            faces.append((idx[(0, ri + 1, na)], idx[(1, ri + 1, na)], idx[(1, ri, na)], idx[(0, ri, na)]))
    for ai in range(na):          # inner and outer arcs
        faces.append((idx[(0, 0, ai + 1)], idx[(1, 0, ai + 1)], idx[(1, 0, ai)], idx[(0, 0, ai)]))
        faces.append((idx[(0, nr, ai)], idx[(1, nr, ai)], idx[(1, nr, ai + 1)], idx[(0, nr, ai + 1)]))
    obj = mk(name, verts, faces)
    return fix_normals(obj)


def rect_path(hw, hh, nx, nz):
    pts = []
    for k in range(nx):
        pts.append((-hw + 2 * hw * k / nx, -hh))
    for k in range(nz):
        pts.append((hw, -hh + 2 * hh * k / nz))
    for k in range(nx):
        pts.append((hw - 2 * hw * k / nx, hh))
    for k in range(nz):
        pts.append((-hw, hh - 2 * hh * k / nz))
    return pts


def sweep_loop(name, path, profile):
    """Sweep a closed profile [(offset, y)] along a closed CCW path [(x, z)] with exact mitres."""
    n, m = len(path), len(profile)
    P = [Vector((p[0], p[1])) for p in path]
    miter = []
    for i in range(n):
        d0 = (P[i] - P[i - 1]).normalized()
        d1 = (P[(i + 1) % n] - P[i]).normalized()
        n0, n1 = Vector((d0.y, -d0.x)), Vector((d1.y, -d1.x))
        miter.append((n0 + n1) / (1 + n0.dot(n1)))
    verts, faces = [], []
    for (off, y) in profile:
        for i in range(n):
            verts.append((P[i].x + miter[i].x * off, y, P[i].y + miter[i].y * off))
    for j in range(m):
        j2 = (j + 1) % m
        for i in range(n):
            i2 = (i + 1) % n
            faces.append((j * n + i, j * n + i2, j2 * n + i2, j2 * n + i))
    obj = mk(name, verts, faces)
    return fix_normals(obj)


def leaf_blade(name, length, width, curl=0.2, cols=4, rows=8, droop=0.0, fold=0.12, tip=0.0):
    """Single-sided leaf blade along +X (midrib fold, curled tip, optional droop); double-sided material."""
    verts, faces = [], []
    for i in range(rows + 1):
        t = i / rows
        x = t * length
        w = width * (math.sin(PI * min(1.0, t ** 0.75)) ** 0.9) * (1.0 - 0.1 * t) + 0.002
        z = curl * (t ** 2) * length - droop * math.sin(PI * t) * length * 0.1 + tip * (t ** 4) * length
        for j in range(cols + 1):
            u = (j / cols) * 2 - 1
            verts.append((x, u * w, z + fold * w * (1 - abs(u)) * (1 - 0.5 * t) - 0.04 * w * u * u))
    for i in range(rows):
        for j in range(cols):
            a = i * (cols + 1) + j
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    return mk(name, verts, faces)


def empty(name, loc=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    link(obj)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.location = loc
    if parent is not None:
        obj.parent = parent
    return obj


def set_pivot(obj, pivot):
    pivot = Vector(pivot)
    obj.data.transform(Matrix.Translation(-pivot))
    obj.data.update()
    obj.location = pivot
    return obj


def obj_action(obj, name, frames, loop=True, interp='BEZIER', cyclic=True):
    """frames: {frame: {'loc','rot','scale'}} (0-based). Looping: first key duplicated after the last. Stashed on an NLA track."""
    rest = {'loc': tuple(obj.location), 'rot': tuple(obj.rotation_euler), 'scale': tuple(obj.scale)}
    obj.rotation_mode = 'XYZ'
    keys = sorted(frames)
    frames = dict(frames)
    if loop and frames[keys[-1]] != frames[keys[0]]:
        step = max(1, keys[-1] - keys[-2]) if len(keys) > 1 else 1
        frames[keys[-1] + step] = frames[keys[0]]
        keys = sorted(frames)
    if obj.animation_data is None:
        obj.animation_data_create()
    act = bpy.data.actions.new(name)
    obj.animation_data.action = act
    for f in keys:
        cur = {k: frames[f].get(k, rest[k]) for k in rest}
        obj.location, obj.rotation_euler, obj.scale = cur['loc'], cur['rot'], cur['scale']
        for path in ('location', 'rotation_euler', 'scale'):
            obj.keyframe_insert(path, frame=f)
    obj.location, obj.rotation_euler, obj.scale = rest['loc'], rest['rot'], rest['scale']
    try:
        fcs = act.fcurves
    except Exception:
        fcs = []
    for fc in fcs:
        mode = interp.get(fc.data_path, 'BEZIER') if isinstance(interp, dict) else interp
        for kp in fc.keyframe_points:
            kp.interpolation = mode
        if loop and cyclic and mode != 'LINEAR':
            fc.modifiers.new('CYCLES')
    track = obj.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(keys[0]), act)
    obj.animation_data.action = None
    act.use_fake_user = True
    return act


def sinus(f, period, amp, phase=0.0, offset=0.0):
    return offset + amp * math.sin(TAU * (f / period) + phase)


# ===================================================================================================== part registry + finish
PARTS = []
PROPS = {}      # name -> Prop (build-time)
BUILT = {}      # name -> dict(root, objs, clips, pivot, notes, size_objs, extra)  (export time)


class Part:
    def __init__(self, prop, name, obj, painter, mat, atlas, density, bevel, sub, wn, ao, occ, group, args):
        self.prop, self.name, self.obj, self.painter, self.mat, self.atlas = prop, name, obj, painter, mat, atlas
        self.density, self.bevel, self.sub, self.wn, self.ao, self.occ, self.group, self.args = density, bevel, sub, wn, ao, occ, group, args
        self.idx = len(PARTS)


class Prop:
    def __init__(self, name, atlas, ao_dist=0.3, ao_gain=1.0):
        self.name, self.atlas, self.ao_dist, self.ao_gain = name, atlas, ao_dist, ao_gain
        self.parts, self.hooks = [], []
        PROPS[name] = self

    def part(self, name, obj, painter, mat='main', group=None, density=1.0, bevel=None, sub=0, wn=True, ao=True, occ=True, **args):
        obj.name = f'{self.name}_{name}'
        p = Part(self, name, obj, painter, mat, self.atlas, density, bevel, sub, wn, ao, occ, group or self.name, args)
        PARTS.append(p)
        self.parts.append(p)
        return p

    def objs(self, group):
        return [p.obj for p in self.parts if p.group == group]

    def join(self, group, name):
        objs = self.objs(group)
        for o in bpy.context.selected_objects:
            o.select_set(False)
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        obj = bpy.context.active_object
        obj.name = name
        obj.data.name = name
        return obj


def finish_part(p):
    """Bevel / subsurf / weighted normals (smooth normals everywhere so the outline hull never cracks)."""
    o = p.obj
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    if p.bevel:
        w, seg = p.bevel[0], p.bevel[1]
        ang = p.bevel[2] if len(p.bevel) > 2 else 28
        m = o.modifiers.new('Bevel', 'BEVEL')
        m.width, m.segments, m.limit_method, m.angle_limit = w, seg, 'ANGLE', math.radians(ang)
        apply_modifiers(o)
    if p.sub:
        m = o.modifiers.new('Subsurf', 'SUBSURF')
        m.levels = m.render_levels = p.sub
        apply_modifiers(o)
    me = o.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    if p.wn:
        m = o.modifiers.new('WN', 'WEIGHTED_NORMAL')
        m.mode, m.weight, m.keep_sharp, m.thresh = 'FACE_AREA', 55, False, 0.01
        apply_modifiers(o)


# ===================================================================================================== UV unwrap + pack
def uv_edit(objs):
    for x in bpy.context.selected_objects:
        x.select_set(False)
    for o in objs:
        o.select_set(True)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')


def unwrap_atlas(atlas):
    parts = [p for p in PARTS if p.atlas == atlas]
    objs = [p.obj for p in parts]
    uv_edit(objs)
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    # relative texel density per part
    for p in parts:
        if abs(p.density - 1.0) < 1e-6:
            continue
        me = p.obj.data
        n = len(me.uv_layers[0].data)
        uv = np.empty(n * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        ctr = uv.mean(0)
        uv = ctr + (uv - ctr) * math.sqrt(p.density)
        me.uv_layers[0].data.foreach_set('uv', uv.ravel())
    uv_edit(objs)
    bpy.ops.uv.pack_islands(rotate=True, margin=PAD * 1.3 / ATLAS, margin_method='ADD', shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    # texel density report
    tot_uv = tot_3d = 0.0
    for p in parts:
        me = p.obj.data
        me.calc_loop_triangles()
        uv = np.empty(len(me.uv_layers[0].data) * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        tl = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get('loops', tl)
        tv = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get('vertices', tv)
        a3 = np.linalg.norm(np.cross(co[tv[1::3]] - co[tv[0::3]], co[tv[2::3]] - co[tv[0::3]]), axis=1).sum() / 2
        e1, e2 = uv[tl[1::3]] - uv[tl[0::3]], uv[tl[2::3]] - uv[tl[0::3]]
        au = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum() / 2
        p.density_px = math.sqrt(au / max(a3, 1e-9)) * ATLAS
        p.area3d = a3
        tot_uv += au
        tot_3d += a3
    tick('atlas %s: %d parts, UV fill %.0f%%, mean %.0f px/m' % (atlas, len(parts), tot_uv * 100, math.sqrt(tot_uv / max(tot_3d, 1e-9)) * ATLAS))


# ===================================================================================================== rasterise texels -> 3D
def raster_atlas(parts, S):
    pid = np.full((S, S), -1, np.int16)
    P = np.zeros((S, S, 3), np.float32)
    N = np.zeros((S, S, 3), np.float32)
    T = np.zeros((S, S, 3), np.float32)
    B = np.zeros((S, S, 3), np.float32)
    MU = np.ones((S, S, 2), np.float32)       # metres per texel along u (T) and v (B)
    for pi, p in enumerate(parts):
        me = p.obj.data
        me.calc_loop_triangles()
        nl = len(me.loops)
        uvl = np.empty(nl * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uvl)
        uvl = uvl.reshape(-1, 2) * S
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        cn = np.empty(nl * 3, np.float32)
        me.corner_normals.foreach_get('vector', cn)
        cn = cn.reshape(-1, 3)
        nt = len(me.loop_triangles)
        tl = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get('loops', tl)
        tl = tl.reshape(-1, 3)
        lv = np.empty(nl, np.int32)
        me.loops.foreach_get('vertex_index', lv)
        for t in range(nt):
            l0, l1, l2 = tl[t]
            u0, u1, u2 = uvl[l0], uvl[l1], uvl[l2]
            det = (u1[0] - u0[0]) * (u2[1] - u0[1]) - (u2[0] - u0[0]) * (u1[1] - u0[1])
            if abs(det) < 1e-9:
                continue
            x0 = int(math.floor(min(u0[0], u1[0], u2[0]) - 0.5)); x1 = int(math.ceil(max(u0[0], u1[0], u2[0]) + 0.5))
            y0 = int(math.floor(min(u0[1], u1[1], u2[1]) - 0.5)); y1 = int(math.ceil(max(u0[1], u1[1], u2[1]) + 0.5))
            x0, y0, x1, y1 = max(0, x0), max(0, y0), min(S - 1, x1), min(S - 1, y1)
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1, dtype=np.float32) + 0.5, np.arange(y0, y1 + 1, dtype=np.float32) + 0.5)
            w1 = ((gx - u0[0]) * (u2[1] - u0[1]) - (u2[0] - u0[0]) * (gy - u0[1])) / det
            w2 = ((u1[0] - u0[0]) * (gy - u0[1]) - (gx - u0[0]) * (u1[1] - u0[1])) / det
            w0 = 1.0 - w1 - w2
            tol = -0.02
            inside = (w0 >= tol) & (w1 >= tol) & (w2 >= tol)
            if not inside.any():
                continue
            iy, ix = np.nonzero(inside)
            a0, a1, a2 = w0[inside][:, None], w1[inside][:, None], w2[inside][:, None]
            p0, p1, p2 = co[lv[l0]], co[lv[l1]], co[lv[l2]]
            pos = a0 * p0 + a1 * p1 + a2 * p2
            nrm = a0 * cn[l0] + a1 * cn[l1] + a2 * cn[l2]
            nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
            e1, e2 = p1 - p0, p2 - p0
            d1u, d1v = u1[0] - u0[0], u1[1] - u0[1]
            d2u, d2v = u2[0] - u0[0], u2[1] - u0[1]
            tu = (e1 * d2v - e2 * d1v) / det          # dP/du_texel
            tv = (e2 * d1u - e1 * d2u) / det          # dP/dv_texel
            lu, lv_ = np.linalg.norm(tu), np.linalg.norm(tv)
            if lu < 1e-12 or lv_ < 1e-12:
                continue
            tn = tu[None, :] - nrm * (nrm @ tu)[:, None]
            tn /= np.maximum(np.linalg.norm(tn, axis=1, keepdims=True), 1e-9)
            bn = tv[None, :] - nrm * (nrm @ tv)[:, None]
            bn /= np.maximum(np.linalg.norm(bn, axis=1, keepdims=True), 1e-9)
            yy, xx = iy + y0, ix + x0
            pid[yy, xx] = pi
            P[yy, xx] = pos
            N[yy, xx] = nrm
            T[yy, xx] = tn
            B[yy, xx] = bn
            MU[yy, xx, 0] = lu
            MU[yy, xx, 1] = lv_
    return pid, P, N, T, B, MU


def dilate(stack, mask, iters):
    img = stack.copy()
    m = mask.copy()
    for _ in range(iters):
        if m.all():
            break
        new = m.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sm = np.roll(m, (dy, dx), (0, 1))
            take = (~new) & sm
            if take.any():
                img[take] = np.roll(img, (dy, dx), (0, 1))[take]
                new |= take
        m = new
    return img, m


# ===================================================================================================== AO bake (Cycles)
AO_IMG = {}


def ao_prepare(atlas):
    if atlas in AO_IMG:
        return AO_IMG[atlas]
    img = bpy.data.images.new('ao' + atlas, ATLAS, ATLAS, float_buffer=True, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.ones(ATLAS * ATLAS * 4, np.float32))
    AO_IMG[atlas] = img
    return img


def ao_bake_prop(prop):
    img = ao_prepare(prop.atlas)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = int(os.environ.get('PROPS_AO_SAMPLES', '8'))
    sc.cycles.use_denoising = False
    mat = bpy.data.materials.new('BakeAO' + prop.name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    aon = nt.nodes.new('ShaderNodeAmbientOcclusion')
    aon.inputs['Distance'].default_value = prop.ao_dist
    aon.samples = 24
    em = nt.nodes.new('ShaderNodeEmission')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = img
    nt.links.new(aon.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    nt.nodes.active = tx
    for x in bpy.context.selected_objects:
        x.select_set(False)
    sel = []
    for p in PARTS:
        if p.prop is prop and p.occ:
            p.obj.hide_render = p.obj.hide_viewport = False
            if p.ao:
                p.obj.data.materials.clear()
                p.obj.data.materials.append(mat)
                p.obj.select_set(True)
                sel.append(p.obj)
        else:
            p.obj.hide_render = p.obj.hide_viewport = True
    if sel:
        bpy.context.view_layer.objects.active = sel[0]
        bpy.ops.object.bake(type='EMIT', margin=PAD * 2, margin_type='EXTEND', use_clear=False)
    for p in PARTS:
        p.obj.hide_render = p.obj.hide_viewport = False
        p.obj.data.materials.clear()
    bpy.data.materials.remove(mat)


# ===================================================================================================== painters infrastructure
PAINTERS = {}


def painter(fn):
    PAINTERS[fn.__name__[2:]] = fn
    return fn


def seed_of(name):
    return sum(ord(ch) * (i + 3) for i, ch in enumerate(name)) % 9973


class Out:
    def __init__(self, K, color=None):
        self.c = np.zeros((K, 3), np.float32) if color is None else np.tile(np.asarray(color, np.float32), (K, 1))
        self.h = np.zeros(K, np.float32)
        self.r = np.full(K, 0.7, np.float32)
        self.m = np.zeros(K, np.float32)
        self.e = np.zeros((K, 3), np.float32)
        self.a = np.ones(K, np.float32)
        self.shade = None          # shadow tint (sRGB) used by the AO multiply; None -> default


class Ctx:
    """Texels of one part: world position, normal, tangent frame, AO and convexity, plus noise helpers (metres)."""

    def __init__(self, p, P, N, T, B, ao, cv, px):
        self.p, self.P, self.N, self.T, self.B, self.ao, self.cv, self.px = p, P, N, T, B, ao, cv, px
        self.K = len(P)
        self.seed = seed_of(p.prop.name + p.name)
        self.lo, self.hi = P.min(0), P.max(0)
        self.c0 = (self.lo + self.hi) / 2
        self.x, self.y, self.z = P[:, 0], P[:, 1], P[:, 2]
        self.nz = N[:, 2]

    def n(self, scale, octaves=3, seed=0, off=None):
        q = self.P if off is None else self.P - np.asarray(off, np.float32)
        return fbm3(q / scale, octaves, self.seed + seed)

    def cells(self, scale, seed=0):
        return voronoi3(self.P / scale, self.seed + seed)

    def aa(self, d, soft=1.2):
        s = (soft * self.px).astype(np.float32)
        return np.clip((d + s) / (2 * s + 1e-9), 0, 1) ** 2 * (3 - 2 * np.clip((d + s) / (2 * s + 1e-9), 0, 1))

    def convex(self, k=40.0):
        return np.clip(self.cv / k, 0.0, 1.0)

    def cavity(self, k=40.0):
        return np.clip(-self.cv / k, 0.0, 1.0)

    def out(self, color=None):
        return Out(self.K, color)


# ===================================================================================================== compose one atlas
def blur2(a, passes=1):
    for _ in range(passes):
        a = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) * 0.25
        a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) * 0.25
    return a


FINAL = {}


def compose_atlas(atlas):
    S = ATLAS
    parts = [p for p in PARTS if p.atlas == atlas]
    tick('rasterising atlas %s (%d parts)' % (atlas, len(parts)))
    pid, P, N, T, B, MU = raster_atlas(parts, S)
    mask = pid >= 0
    # ---- AO from the Cycles bake
    if DO_AO and atlas in AO_IMG:
        px = np.empty(S * S * 4, np.float32)
        AO_IMG[atlas].pixels.foreach_get(px)
        AO = blur2(np.clip(px.reshape(S, S, 4)[..., 0], 0, 1), 1)
    else:
        AO = np.ones((S, S), np.float32)
    # ---- convexity (+ convex edge, - cavity) from the normals
    same = np.ones((S, S), bool)
    for ax, sh in ((1, 1), (1, -1), (0, 1), (0, -1)):
        same &= (np.roll(pid, sh, ax) == pid)
    dNu = (np.roll(N, -1, 1) - np.roll(N, 1, 1)) * 0.5
    dNv = (np.roll(N, -1, 0) - np.roll(N, 1, 0)) * 0.5
    cv = (dNu * T).sum(-1) / np.maximum(MU[..., 0], 1e-5) + (dNv * B).sum(-1) / np.maximum(MU[..., 1], 1e-5)
    cv = np.where(same & mask, np.clip(cv, -300, 300), 0.0).astype(np.float32)
    cv = blur2(cv, 1)
    tick('convexity done')
    col = np.zeros((S, S, 3), np.float32)
    H = np.zeros((S, S), np.float32)
    R = np.full((S, S), 0.7, np.float32)
    Mt = np.zeros((S, S), np.float32)
    E = np.zeros((S, S, 3), np.float32)
    A = np.ones((S, S), np.float32)
    SH = np.tile(hs('#7a4a3a'), (S, S, 1))
    GA = np.ones((S, S), np.float32)
    flat = pid.ravel()
    order = np.argsort(flat, kind='stable')
    cuts = np.searchsorted(flat[order], np.arange(-1, len(parts) + 1))
    Pf, Nf, Tf, Bf = P.reshape(-1, 3), N.reshape(-1, 3), T.reshape(-1, 3), B.reshape(-1, 3)
    AOf, CVf, MUf = AO.ravel(), cv.ravel(), MU.reshape(-1, 2)
    colf, Hf, Rf, Mf, Ef, Af, SHf, GAf = col.reshape(-1, 3), H.ravel(), R.ravel(), Mt.ravel(), E.reshape(-1, 3), A.ravel(), SH.reshape(-1, 3), GA.ravel()
    for pi, p in enumerate(parts):
        idx = order[cuts[pi + 1]:cuts[pi + 2]]
        if len(idx) == 0:
            continue
        ctx = Ctx(p, Pf[idx], Nf[idx], Tf[idx], Bf[idx], AOf[idx], CVf[idx], (MUf[idx, 0] + MUf[idx, 1]) * 0.5)
        o = PAINTERS[p.painter](ctx, **p.args)
        colf[idx] = np.clip(o.c, 0, 1)
        Hf[idx], Rf[idx], Mf[idx], Ef[idx], Af[idx] = o.h, np.clip(o.r, 0.04, 1), np.clip(o.m, 0, 1), np.clip(o.e, 0, 1), np.clip(o.a, 0, 1)
        GAf[idx] = p.prop.ao_gain
        if o.shade is not None:
            SHf[idx] = o.shade
    tick('painted atlas %s' % atlas)
    stack = np.concatenate([col, H[..., None], R[..., None], Mt[..., None], E, A[..., None], SH, MU, AO[..., None], GA[..., None]], axis=-1)
    stack, _ = dilate(stack, mask, PAD * 2)
    col, H, R, Mt, E, A, SH, MU, AO, GA = stack[..., 0:3], stack[..., 3], stack[..., 4], stack[..., 5], stack[..., 6:9], stack[..., 9], stack[..., 10:13], stack[..., 13:15], stack[..., 15], stack[..., 16]
    # ---- height -> tangent-space normal map
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * 0.5 / np.maximum(MU[..., 0], 1e-5)
    gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * 0.5 / np.maximum(MU[..., 1], 1e-5)
    ln = np.sqrt(gx * gx + gy * gy + 1.0)
    nrm = np.stack([-gx / ln * 0.5 + 0.5, -gy / ln * 0.5 + 0.5, 1.0 / ln * 0.5 + 0.5], axis=-1).astype(np.float32)
    # ---- compose colour: warm shadow-tinted AO, a touch more saturation (the game's toon ramp keeps colour rich)
    occ = np.clip((1.0 - AO) ** 0.9 * 1.25 * GA, 0, 1)[..., None]
    col_f = col * (1.0 - occ * (1.0 - SH))
    lum = (col_f * np.array([0.299, 0.587, 0.114], np.float32)).sum(-1, keepdims=True)
    col_f = np.clip(lum + (col_f - lum) * 1.14, 0, 1) ** 1.06
    half = S // 2
    orm = np.stack([np.ones((S, S), np.float32), R, Mt], axis=-1)
    orm2 = orm.reshape(half, 2, half, 2, 3).mean((1, 3))
    emi2 = E.reshape(half, 2, half, 2, 3).mean((1, 3))
    FINAL[atlas] = dict(col=np.clip(col_f, 0, 1), alpha=np.clip(A, 0, 1), nrm=nrm, orm=orm2, emi=emi2)
    tick('composed atlas %s' % atlas)
    del P, N, T, B, MU, stack


# ===================================================================================================== materials (glTF PBR)
MATS = {}
IMGS = {}
MAT_KINDS = {
    'main': dict(), 'glow': dict(emissive=2.3, no_outline=True), 'gem': dict(emissive=1.3), 'ridge': dict(emissive=1.2),
    'cloth': dict(double=True), 'clothlit': dict(double=True, emissive=0.7), 'leaf': dict(double=True),
    'shell': dict(blend=True, double=True, emissive=0.9, no_outline=True),
}


def make_image(name, arr, noncolor, alpha=None):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=alpha is not None)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    if alpha is not None:
        rgba[..., 3] = alpha
    im.pixels.foreach_set(rgba.ravel())
    im.pack()
    return im


def make_images(atlas):
    f = FINAL[atlas]
    has_alpha = bool((f['alpha'] < 0.999).any())
    IMGS[atlas] = {
        'c': make_image('PropsColor' + atlas, f['col'], False, f['alpha'] if has_alpha else None),
        'n': make_image('PropsNormal' + atlas, f['nrm'], True),
        'o': make_image('PropsORM' + atlas, f['orm'], True),
        'e': make_image('PropsEmissive' + atlas, f['emi'], False) if f['emi'].max() > 0.004 else None,
        'alpha': has_alpha,
    }
    if os.environ.get('PROPS_DUMP'):
        d = os.environ['PROPS_DUMP']
        os.makedirs(d, exist_ok=True)
        for kind, im in IMGS[atlas].items():
            if kind == 'alpha' or im is None:
                continue
            im.filepath_raw = os.path.join(d, 'props_%s_%s.png' % (atlas, kind))
            im.file_format = 'PNG'
            im.save()


def get_material(atlas, kind):
    key = (atlas, kind)
    if key in MATS:
        return MATS[key]
    spec = MAT_KINDS[kind]
    I = IMGS[atlas]
    mat = bpy.data.materials.new('Props%s_%s' % (atlas, kind))
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']

    def tx(img, y):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        t.location = (-700, y)
        return t
    tc = tx(I['c'], 300)
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    if spec.get('blend'):
        nt.links.new(tc.outputs['Alpha'], bsdf.inputs['Alpha'])
        mat.blend_method = 'BLEND'
        try:
            mat.surface_render_method = 'BLENDED'
        except Exception:
            pass
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tx(I['n'], 0).outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    to = tx(I['o'], -300)
    sp = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(to.outputs['Color'], sp.inputs['Color'])
    nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
    if spec.get('emissive') and I['e'] is not None:
        nt.links.new(tx(I['e'], -600).outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = spec['emissive']
    else:
        bsdf.inputs['Emission Strength'].default_value = 0.0
    bsdf.inputs['Specular IOR Level'].default_value = 0.35
    mat.use_backface_culling = not spec.get('double', False)
    if spec.get('no_outline'):
        mat['noOutline'] = 1
    MATS[key] = mat
    return mat


def portal_cream():
    if 'cream' in MATS:
        return MATS['cream']
    mat = bpy.data.materials.new('PortalCream')
    mat.use_nodes = True
    b = mat.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.9, 0.79, 0.57, 1.0)
    b.inputs['Roughness'].default_value = 1.0
    b.inputs['Emission Color'].default_value = (1.0, 0.88, 0.63, 1.0)
    b.inputs['Emission Strength'].default_value = 0.9
    mat.use_backface_culling = False
    MATS['cream'] = mat
    return mat


# ===================================================================================================== registry for export
def register(name, root, objs, clips=(), pivot='', notes='', size_objs=None, extra=None):
    BUILT[name] = dict(root=root, objs=list(objs), clips=list(clips), pivot=pivot, notes=notes, size_objs=list(size_objs) if size_objs else None, extra=extra or {})


def assign_materials():
    for p in PARTS:
        p.obj.data.materials.clear()
        p.obj.data.materials.append(get_material(p.atlas, p.mat))


def static_hook(prop, node_name=None, pivot='', notes='', extra=None, clips=()):
    """Join every part of a prop into one mesh node named after the prop."""
    def hook():
        obj = prop.join(prop.name, node_name or prop.name)
        register(prop.name, obj, [obj], clips, pivot, notes, extra=extra)
    prop.hooks.append(hook)


# ===================================================================================================== PAINTERS
BUILDERS = {}


def builder(name):
    def deco(fn):
        BUILDERS[name] = fn
        return fn
    return deco


def snoise(c, scale, octaves=3, seed=0):
    return c.n(scale, octaves, seed) * 2.0 - 1.0


@painter
def p_amber(c, core=False, **kw):
    """Amber crystal: honey gradient with swirled inclusions, bubbles, cracks and inner light."""
    o = c.out()
    z = c.z
    az = np.abs(z)
    a = np.arctan2(c.y, c.x)
    t = np.clip(az / 0.25, 0, 1)
    n1, n2 = c.n(0.07, 3, 1), c.n(0.022, 3, 2)
    veins = 0.5 + 0.5 * np.sin(z * 38 + n1 * 9.0 + a * 1.5)
    if core:
        # glowing belt: hot centre line, rim darker orange, drifting swirl
        sw = 0.5 + 0.5 * np.sin(a * 6 + n1 * 7 + z * 90)
        col = grad([(0, '#ff8a14'), (0.5, '#ffc13a'), (1.0, '#fff2b8')], np.clip(1.0 - np.abs(z) / 0.021, 0, 1) * 0.8 + sw * 0.2)
        o.c = col * (0.9 + 0.15 * n2[:, None])
        o.h = (sw - 0.5) * 0.0012
        o.r[:] = 0.3
        o.e = col * (0.78 + 0.2 * sw)[:, None]
        o.shade = hs('#b04c0a')
        return o
    col = grad([(0, '#c9460a'), (0.28, '#ee7d14'), (0.62, '#ffaa2a'), (1.0, '#ffd465')], t)
    col = col * (0.84 + 0.22 * veins[:, None]) * (0.9 + 0.2 * n2[:, None])
    q = np.floor(c.N * 3.0 + 0.5).astype(np.int64)
    fh = _h3(q[:, 0], q[:, 1], q[:, 2], c.seed)
    col = col * (0.74 + 0.5 * fh)[:, None]
    col = mixc(col, hs('#ffe7a0'), np.clip((fh - 0.82) * 4, 0, 1) * 0.45)
    f1, f2, cid = c.cells(0.09, 3)
    crack = sstep(0.06, 0.0, f2 - f1)
    b1, _, bid = c.cells(0.04, 9)
    bubble = (bid > 0.8) * sstep(0.2, 0.12, b1)
    ring = (bid > 0.8) * sstep(0.035, 0.0, np.abs(b1 - 0.17))
    col = mixc(col, hs('#ffe9a8'), np.clip(crack * 0.35 + bubble * 0.2 + ring * 0.5, 0, 1))
    col = mixc(col, hs('#ffefb8'), c.convex(45) * 0.35)
    col = mixc(col, hs('#7e2a06'), c.cavity(60) * 0.5)
    o.c = col
    o.h = -crack * 0.0008 + bubble * 0.0006 + (n2 - 0.5) * 0.0004
    o.r[:] = 0.14 + 0.1 * n2
    glow = np.exp(-(az / 0.075) ** 2)
    em = 0.1 + 0.62 * glow + 0.12 * c.convex(40) + 0.12 * veins * glow + 0.12 * crack
    o.e = np.tile(hs('#ff8f1a'), (c.K, 1)) * np.clip(em, 0, 1)[:, None]
    o.shade = hs('#9a3a08')
    return o


def gem_half(name, sign, g, radii, zs, apex, sides=8):
    ring = lambda r, z, off: [(r * math.cos(off + TAU * k / sides), r * math.sin(off + TAU * k / sides), sign * z) for k in range(sides)]
    half = PI / sides
    v = ring(radii[0], zs[0], 0) + ring(radii[1], zs[1], half) + ring(radii[2], zs[2], 0) + ring(radii[3], zs[3], half) + [(0, 0, sign * apex)]
    n = sides
    R = lambda b, i: b * n + i % n
    f = [tuple(R(0, i) for i in range(n))]
    for b in range(3):
        for i in range(n):
            if b % 2 == 0:          # lower ring at 0 deg, upper ring at half-step
                f.append((R(b, i), R(b, i + 1), R(b + 1, i)))
                f.append((R(b + 1, i - 1), R(b, i), R(b + 1, i)))
            else:                   # lower ring at half-step, upper ring at 0 deg
                f.append((R(b, i), R(b, i + 1), R(b + 1, i + 1)))
                f.append((R(b + 1, i), R(b + 1, i + 1), R(b, i)))
    for i in range(n):
        f.append((R(3, i), R(3, i + 1), 4 * n))
    obj = mk(name, v, f)
    return fix_normals(obj)


@builder('Shard')
def build_shard():
    P = Prop('Shard', 'B', ao_dist=0.1)
    g = 0.017
    crown = gem_half('crown', +1, g, (0.112, 0.124, 0.084, 0.044), (g, g + 0.04, g + 0.13, g + 0.19), 0.25)
    pav = gem_half('pav', -1, g, (0.112, 0.124, 0.082, 0.042), (g, g + 0.045, g + 0.135, g + 0.195), 0.25)
    P.part('crown', crown, 'amber', mat='gem', group='Shard_Gem', bevel=(0.004, 2, 12), ao=False)
    P.part('pav', pav, 'amber', mat='gem', group='Shard_Gem', bevel=(0.004, 2, 12), ao=False)
    belt = lathe('belt', [(0.113, -g - 0.002), (0.113, g + 0.002)], 8, phase=PI / 8, cap_bottom=True, cap_top=True)
    P.part('belt', belt, 'amber', mat='gem', group='Shard_Gem', bevel=(0.004, 2, 12), ao=False, core=True)

    def hook():
        gem = P.join('Shard_Gem', 'Shard_Gem')
        root = empty('Shard')
        gem.parent = root
        frames = {f: {'rot': (0, 0, TAU * f / 60), 'loc': (0, 0, 0.014 * (math.cos(TAU * f / 60) - 1.0))} for f in (0, 15, 30, 45, 60)}
        obj_action(gem, 'Spin', frames, loop=False, interp={'rotation_euler': 'LINEAR', 'location': 'BEZIER', 'scale': 'LINEAR'})
        register('Shard', root, [root, gem], ['Spin'], 'centre of the gem (the glowing belt); 0.5 m tall, ONE mesh Shard_Gem with ONE material',
                 'the game instances Shard_Gem.geometry: scale 1.0 gives 0.5 m')
    P.hooks.append(hook)


# ---------------------------------------------------------------------------------------------------- shared painters
@painter
def p_gold(c, warm=0.0, **kw):
    """Gilded metal: hammered dimples, warm gradient, bright convex edges, dark cavities."""
    o = c.out()
    n = c.n(0.02, 3, 1)
    f1, f2, cid = c.cells(0.028, 5)
    dimple = sstep(0.6, 0.0, f1)
    t = np.clip(0.5 + 0.38 * c.nz + (n - 0.5) * 0.5 + dimple * 0.08 - 0.12 * c.cavity(50), 0, 1)
    col = grad([(0.0, '#7d4a14'), (0.35, '#c88a26'), (0.65, '#f0b83e'), (0.88, '#ffd978'), (1.0, '#fff2b8')], t)
    col = mixc(col, hs('#fff4c0'), c.convex(35) * 0.55)
    col = mixc(col, hs('#5a300c'), c.cavity(40) * 0.55)
    o.c = col
    o.h = (dimple - 0.5) * 0.0007 + (n - 0.5) * 0.0004
    o.r[:] = 0.28 + 0.12 * n
    o.m[:] = 0.0
    o.shade = hs('#7a3a10')
    return o


@painter
def p_ground(c, **kw):
    """Mossy earth: dark soil, green moss on the top and in damp places, pebbles."""
    o = c.out()
    n1, n2 = c.n(0.12, 3, 1), c.n(0.03, 3, 2)
    soil = grad([(0, '#3e2b22'), (0.5, '#6a4934'), (1.0, '#8a6444')], n1 * 0.7 + n2 * 0.3)
    moss_m = sstep(0.35, 0.65, 0.5 * c.nz + 0.55 + (n1 - 0.5) * 0.9 - 0.4 * c.z / max(c.hi[2], 0.05) * 0.0)
    moss = grad([(0, '#2f7a3e'), (0.5, '#5cae48'), (1.0, '#98d964')], c.n(0.02, 3, 4))
    f1, f2, cid = c.cells(0.07, 6)
    peb = (cid > 0.7) * sstep(0.3, 0.2, f1)
    col = mixc(soil, moss, moss_m)
    col = mixc(col, grad([(0, '#8d8579'), (1, '#c9c0ad')], c.n(0.04, 2, 8)), peb * (1 - moss_m * 0.6))
    o.c = col
    o.h = (n2 - 0.5) * 0.004 + peb * 0.004
    o.r[:] = 0.9
    o.shade = hs('#3a2a40')
    return o


@painter
def p_leaf(c, o0=(0, 0, 0), ang=0.0, deep='#2f8f4a', light='#8fd85c', **kw):
    """Leaf blade along local +X: midrib, lateral veins, edge light, a little leaf-miner speckle."""
    o = c.out()
    dx, dy = c.x - o0[0], c.y - o0[1]
    ca, sa = math.cos(ang), math.sin(ang)
    lx = dx * ca + dy * sa
    ly = -dx * sa + dy * ca
    L = max(0.3, float(np.percentile(np.abs(lx), 98)))
    w = np.abs(ly)
    t = np.clip(lx / L, 0, 1)
    n = c.n(0.04, 3, 3)
    col = grad([(0, deep), (0.55, '#4fb552'), (1, light)], np.clip(t * 0.6 + (w / 0.2) * 0.4 + (n - 0.5) * 0.3, 0, 1))
    rib = c.aa(0.006 * (1 - 0.7 * t) - w, 1.0)
    vein = np.abs(((lx * 22 - w * 14) % 1.0) - 0.5)
    vmask = sstep(0.1, 0.03, vein) * (1 - rib) * sstep(0.005, 0.02, w)
    col = mixc(col, hs('#c8f08c'), rib * 0.8 + vmask * 0.28)
    col = mixc(col, hs('#1f5f34'), c.cavity(40) * 0.4)
    o.c = col
    o.h = -vmask * 0.0006 + rib * 0.0009
    o.r[:] = 0.55
    o.shade = hs('#1f4a3a')
    return o


def make_spots(seed, n, rmax=0.72):
    rnd = random.Random(seed)
    spots = [(0.0, 0.0, 0.13)]
    tries = 0
    while len(spots) < n and tries < 4000:
        tries += 1
        rr = math.sqrt(rnd.random()) * rmax
        th = rnd.random() * TAU
        rad = rnd.uniform(0.05, 0.115) * (1.0 if rr < 0.5 else 0.82)
        x, y = rr * math.cos(th), rr * math.sin(th)
        if all(math.hypot(x - sx, y - sy) > rad + srad + 0.035 for sx, sy, srad in spots):
            spots.append((x, y, rad))
    return spots


CAP_SPOTS = make_spots(11, 16)


@painter
def p_cap(c, **kw):
    """Coral mushroom cap: glossy gradient skin, cream wart spots, cream rolled rim, gilled underside."""
    o = c.out()
    x, y, z = c.x, c.y, c.z
    r = np.hypot(x, y)
    th = np.arctan2(y, x)
    under = sstep(-0.1, -0.45, c.nz)
    skin = c.n(0.035, 3, 1)
    t = np.clip((z - 0.45) / 0.38, 0, 1)
    top = grad([(0, '#c03038'), (0.25, '#e8483f'), (0.62, '#ff6a52'), (1.0, '#ffa07a')], t)
    top = top * (0.92 + 0.14 * skin)[:, None]
    # faint radial streaks of the cuticle
    streak = fbm3(np.stack([th * 9.0, r * 3.0, z * 1.0], 1), 3, c.seed + 3)
    top = top * (0.95 + 0.1 * streak)[:, None]
    hgt = (skin - 0.5) * 0.0015
    mask_spot = np.zeros(c.K, np.float32)
    ring_spot = np.zeros(c.K, np.float32)
    for k, (sx, sy, rad) in enumerate(CAP_SPOTS):
        d = np.hypot(x - sx, y - sy)
        wob = 1.0 + 0.05 * np.sin(3 * np.arctan2(y - sy, x - sx) + k * 1.7) + 0.04 * np.sin(7 * np.arctan2(y - sy, x - sx) + k) + 0.05 * (c.n(0.05, 2, 20 + k) - 0.5)
        dd = d / (rad * wob)
        mask_spot = np.maximum(mask_spot, sstep(1.0, 0.78, dd))
        ring_spot = np.maximum(ring_spot, sstep(1.45, 1.0, dd) * (1 - sstep(1.0, 0.8, dd)))
    spot_c = grad([(0, '#f1d6b0'), (1, '#fff6e2')], np.clip(c.nz * 0.5 + 0.55 + (c.n(0.02, 2, 5) - 0.5) * 0.4, 0, 1))
    top = mixc(top, hs('#a02828'), ring_spot * 0.28)
    top = mixc(top, spot_c, mask_spot)
    hgt = hgt + mask_spot * 0.006 + ring_spot * 0.001
    # rolled rim in cream with a row of tiny painted dots
    rim = sstep(0.715, 0.775, r) * (1 - sstep(0.55, 0.62, z))
    dots = sstep(0.34, 0.2, np.hypot(((th * r * 24 / 1.0) % 1.0) - 0.5, ((z * 40) % 1.0) - 0.5))
    rim_c = grad([(0, '#e9a878'), (1, '#fff0d0')], np.clip(0.55 + 0.4 * c.nz + (skin - 0.5) * 0.4, 0, 1))
    rim_c = mixc(rim_c, hs('#e8554c'), dots * 0.5)
    top = mixc(top, rim_c, rim)
    hl = np.exp(-(((x + 0.3) / 0.22) ** 2 + ((y + 0.34) / 0.1) ** 2)) * sstep(0.55, 0.75, z) * (1 - under)
    hl2 = np.exp(-(((x + 0.38) / 0.06) ** 2 + ((y + 0.4) / 0.035) ** 2)) * sstep(0.5, 0.7, z) * (1 - under)
    top = mixc(top, hs('#ffc6b0'), hl * 0.35)
    top = mixc(top, hs('#fff4ea'), np.clip(hl2 * 0.9, 0, 1))
    # ---- underside: lamellae
    g = 0.5 + 0.5 * np.sin(th * 120 + (c.n(0.08, 2, 7) - 0.5) * 3.0)
    gill = grad([(0, '#a86b46'), (0.5, '#e7bd88'), (1, '#fbe6c0')], g * 0.8 + 0.1)
    gill = gill * (0.55 + 0.45 * np.clip(r / 0.7, 0, 1))[:, None]
    gill = mixc(gill, hs('#fff0d2'), sstep(0.7, 0.8, r) * 0.5)
    col = mixc(top, gill, under)
    hgt = np.where(under > 0.5, g * 0.004 - (r < 0.2) * 0.002, hgt)
    o.c = col
    o.h = hgt
    o.r = np.where(under > 0.5, 0.75, 0.16 + 0.12 * (1 - mask_spot)).astype(np.float32)
    o.shade = hs('#82241f')
    return o


@painter
def p_stem(c, dirt=True, **kw):
    """Cream mushroom stem: fine vertical fibres, a blush near the cap, damp earth and moss at the foot."""
    o = c.out()
    z = c.z
    fib = fbm3(np.stack([c.x * 38.0, c.y * 38.0, z * 4.5], 1), 3, c.seed + 2)
    n2 = c.n(0.05, 3, 4)
    base = grad([(0, '#d8c39b'), (0.5, '#f1e1bd'), (1.0, '#f9efd4')], np.clip(z / 0.5, 0, 1))
    col = base * (0.9 + 0.2 * fib)[:, None]
    col = mixc(col, hs('#f2b49a'), sstep(0.35, 0.5, z) * 0.35 * n2)
    if dirt:
        d = sstep(0.1, 0.0, z) * (0.6 + 0.4 * n2)
        col = mixc(col, hs('#5f4630'), d)
        moss = sstep(0.07, 0.15, z) * sstep(0.3, 0.1, z) * sstep(0.45, 0.62, n2)
        col = mixc(col, hs('#6aa94e'), moss * 0.8)
    col = mixc(col, hs('#a9835a'), c.cavity(30) * 0.4)
    o.c = col
    o.h = (fib - 0.5) * 0.0025
    o.r[:] = 0.6
    o.shade = hs('#b89a78')
    return o


# ===================================================================================================== SPRING
SPRING_H = 0.54


@builder('Spring')
def build_spring():
    P = Prop('Spring', 'B', ao_dist=0.26, ao_gain=0.5)
    # ---- cap (pivot at the underside centre)
    cap_pts = [(0.0, 0.50), (0.16, 0.498), (0.36, 0.472), (0.56, 0.446), (0.72, 0.428), (0.79, 0.434), (0.822, 0.46), (0.805, 0.495), (0.75, 0.545),
               (0.65, 0.62), (0.51, 0.70), (0.34, 0.765), (0.17, 0.81), (0.0, 0.826)]
    prof = [(r, z + 0.04) for r, z in catmull(cap_pts, 3)]
    prof[0] = (0.0, prof[0][1])
    prof[-1] = (0.0, prof[-1][1])
    P.part('cap', lathe('cap', prof, 64), 'cap', group='Spring_Cap', density=1.5)
    # ---- stem + annulus + coil
    stem_pts = [(0.0, 0.0), (0.30, 0.0), (0.315, 0.04), (0.275, 0.09), (0.19, 0.15), (0.15, 0.24), (0.148, 0.34), (0.16, 0.44), (0.20, 0.50), (0.215, 0.545)]
    sp = catmull(stem_pts, 3)
    P.part('stem', lathe('stem', sp, 40), 'stem', group='Spring_Stem', density=1.2)
    ann = [(0.165, 0.435), (0.215, 0.428), (0.275, 0.395), (0.305, 0.36), (0.29, 0.358), (0.245, 0.378), (0.18, 0.398)]
    P.part('annulus', lathe('annulus', ann, 40, wobble=lambda th, z: 1.0 + 0.05 * math.sin(14 * th)), 'stem', group='Spring_Stem', dirt=False)
    turns, per = 3.0, 14
    helix = [(0.185 * math.cos(TAU * k / per), 0.185 * math.sin(TAU * k / per), 0.10 + 0.20 * k / (turns * per)) for k in range(int(turns * per) + 1)]
    P.part('coil', tube('coil', helix, 0.028, res=7, n=1), 'gold', group='Spring_Stem', density=0.9)
    # ---- base: mossy mound + leaf petals
    mound = lathe('mound', [(0.72, 0.0), (0.7, 0.035), (0.6, 0.085), (0.42, 0.115), (0.28, 0.105), (0.0, 0.105)], 36, wobble=lambda th, z: 1.0 + 0.05 * math.sin(5 * th) + 0.03 * math.sin(11 * th))
    P.part('mound', mound, 'ground', group='Spring_Base')
    rnd = random.Random(5)
    for k in range(9):
        th = TAU * k / 9 + 0.15
        big = k % 2 == 0
        ln = (0.46 if big else 0.34) + 0.06 * rnd.random()
        lf = leaf_blade('leaf', ln, 0.19 if big else 0.15, curl=0.1, droop=0.5, cols=4, rows=7)
        transform_verts(lf, Matrix.Translation((0.2 * math.cos(th), 0.2 * math.sin(th), 0.16)) @ Matrix.Rotation(th, 4, 'Z') @ Matrix.Rotation(-0.1, 4, 'Y'))
        P.part(f'leaf{k}', lf, 'leaf', mat='leaf', group='Spring_Base', density=0.9, o0=(0.2 * math.cos(th), 0.2 * math.sin(th), 0.16), ang=th)

    def hook():
        root = empty('Spring')
        base = P.join('Spring_Base', 'Spring_Base')
        stem = P.join('Spring_Stem', 'Spring_Stem')
        cap = P.join('Spring_Cap', 'Spring_Cap')
        set_pivot(cap, (0, 0, SPRING_H))
        for o in (base, stem, cap):
            o.parent = root
        idle, stem_idle = {}, {}
        for f in (0, 15, 30, 45, 60):
            b = math.sin(TAU * f / 60)
            idle[f] = {'rot': (0.022 * b, 0.016 * math.sin(TAU * f / 60 + 1.3), 0.012 * math.sin(TAU * f / 60 + 0.4)),
                       'scale': (1 - 0.006 * b, 1 - 0.006 * b, 1 + 0.015 * b), 'loc': (0, 0, SPRING_H * (1 - 0.012 * b))}
            stem_idle[f] = {'scale': (1 + 0.004 * b, 1 + 0.004 * b, 1 - 0.012 * b)}
        obj_action(cap, 'Idle', idle, loop=False)
        obj_action(stem, 'Idle', stem_idle, loop=False)
        sq = {0: (1, 1, 1, 1), 2: (0.30, 1.16, 0.55, 1.15), 4: (0.82, 1.02, 0.97, 1.0), 5: (1.18, 0.93, 1.14, 0.93), 7: (0.93, 1.04, 0.94, 1.03), 9: (1.03, 0.99, 1.02, 0.99), 10: (1, 1, 1, 1)}
        obj_action(stem, 'Squash', {f: {'scale': (v[1], v[1], v[0])} for f, v in sq.items()}, loop=False)
        obj_action(cap, 'Squash', {f: {'scale': (v[3], v[3], v[2]), 'loc': (0, 0, SPRING_H * v[0])} for f, v in sq.items()}, loop=False)
        register('Spring', root, [root, base, stem, cap], ['Idle', 'Squash'], 'ground centre; cap width 1.64 m, cap top 0.87 m at rest (0.38 m squashed)',
                 'nodes Spring_Base (static), Spring_Stem (animated), Spring_Cap (animated, pivot at the cap underside z=0.54)',
                 extra={'capWidth': 1.64, 'capTopAtRest': 0.87, 'squashTopHeight': 0.38})
    P.hooks.append(hook)


# ---------------------------------------------------------------------------------------------------- lantern / rope / glow painters
@painter
def p_rope(c, tone='#cdb07a', axis=2, **kw):
    """Twisted rope: helical strands along the tube axis (param axis = dominant world axis of the cord)."""
    o = c.out()
    along = c.P[:, axis] if axis in (0, 1, 2) else c.z
    ang = np.arctan2(c.P[:, (axis + 2) % 3] - c.c0[(axis + 2) % 3], c.P[:, (axis + 1) % 3] - c.c0[(axis + 1) % 3])
    st = 0.5 + 0.5 * np.sin(ang * 3 + along * 60.0)
    n = c.n(0.01, 2, 1)
    col = grad([(0, '#7a5a34'), (0.5, tone), (1, '#f1dfae')], np.clip(st * 0.8 + (n - 0.5) * 0.3, 0, 1))
    o.c = col
    o.h = (st - 0.5) * 0.0016
    o.r[:] = 0.85
    o.shade = hs('#5a3a22')
    return o


@painter
def p_lamp(c, lit=True, **kw):
    """Glowing lantern glass: bright core, amber rim, painted pane frames and a soft flame glow."""
    o = c.out()
    z = c.z
    r = np.hypot(c.x - c.c0[0], c.y - c.c0[1])
    th = np.arctan2(c.y - c.c0[1], c.x - c.c0[0])
    zc = (z - c.lo[2]) / max(1e-6, c.hi[2] - c.lo[2])
    pane = np.abs(((th / TAU * 8) % 1.0) - 0.5) * 2          # 0 centre of a pane, 1 at the bar
    glow = np.clip(1.0 - np.abs(zc - 0.45) * 1.6, 0, 1) * (1 - pane ** 3 * 0.5)
    col = grad([(0, '#ff8a1a'), (0.5, '#ffd25a'), (1, '#fff5c8')], glow)
    swirl = c.n(0.03, 3, 2)
    col = col * (0.9 + 0.2 * swirl)[:, None]
    o.c = col
    o.h = (swirl - 0.5) * 0.0006
    o.r[:] = 0.25
    o.e = col * (0.7 + 0.3 * glow)[:, None] if lit else np.zeros((c.K, 3), np.float32)
    o.shade = hs('#a8480c')
    return o


@painter
def p_glassdim(c, **kw):
    o = c.out(hs('#5b4a3a'))
    n = c.n(0.03, 3, 2)
    o.c = grad([(0, '#3c3a38'), (1, '#8a7a5a')], n)
    o.r[:] = 0.2
    o.shade = hs('#2a2420')
    return o


def lantern_parts(P, tag, origin=(0, 0, 0), scale=1.0, group=None, lit=True, detail=1.0, with_glow=True, dim_glass=False, glow_group=None):
    """Registers the lantern parts on prop P. Local frame: top of the cord = origin, hanging down to -0.5*scale."""
    M = mat_t(origin, scale=(scale, scale, scale))
    gr = group

    def add(name, obj, painter_, mat='main', grp=None, **kw):
        transform_verts(obj, M)
        P.part(f'{tag}_{name}', obj, painter_, mat=mat, group=grp or gr, **kw)
    add('hook', torus_ring('h', (0, 0, -0.006), 0.026, 0.0065, axis='Y', segs=16, minor_segs=6), 'gold')
    add('cord', tube('c', [(0, 0, -0.02), (0, 0, -0.07), (0, 0, -0.125)], 0.0085, res=6, n=1, cap=False), 'rope', axis=2)
    add('cap', lathe('cp', [(0.0, -0.108), (0.034, -0.12), (0.09, -0.152), (0.125, -0.185), (0.138, -0.203), (0.108, -0.208), (0.0, -0.208)], 16,
                     wobble=lambda th, z: 1.0 + 0.045 * math.cos(8 * th)), 'gold', bevel=None)
    add('knob', ellipsoid('k', (0, 0, -0.114), (0.02, 0.02, 0.024), 10, 6), 'gold')
    nb = 8 if detail >= 1 else 6
    for k in range(nb):
        th = PI / nb + TAU * k / nb
        cs, sn = math.cos(th), math.sin(th)
        add(f'bar{k}', tube('b', [(0.1 * cs, 0.1 * sn, -0.206), (0.113 * cs, 0.113 * sn, -0.305), (0.1 * cs, 0.1 * sn, -0.404)], 0.0078, res=5 if detail >= 1 else 4, n=2, cap=False), 'gold')
    add('band', torus_ring('bd', (0, 0, -0.305), 0.113, 0.0078, axis='Z', segs=20, minor_segs=6), 'gold')
    add('base', lathe('bs', [(0.108, -0.402), (0.12, -0.416), (0.096, -0.44), (0.056, -0.468), (0.022, -0.49), (0.0, -0.5)], 16, wobble=lambda th, z: 1.0 + 0.03 * math.cos(8 * th)), 'gold')
    glass = lathe('gl', [(0.0, -0.206), (0.085, -0.208), (0.099, -0.26), (0.101, -0.305), (0.099, -0.35), (0.085, -0.402), (0.0, -0.404)], 16)
    if dim_glass:
        add('glassdim', lathe('gd', [(0.0, -0.206), (0.082, -0.208), (0.096, -0.26), (0.098, -0.305), (0.096, -0.35), (0.082, -0.402), (0.0, -0.404)], 16), 'glassdim', grp=group)
    if with_glow:
        add('glass', glass, 'lamp', mat='glow', grp=glow_group or gr, ao=False, lit=lit)


# ---------------------------------------------------------------------------------------------------- Lantern prop
@builder('Lantern')
def build_lantern():
    P = Prop('Lantern', 'A', ao_dist=0.1, ao_gain=0.6)
    lantern_parts(P, 'l', group='Lantern')
    static_hook(P, pivot='top of the cord (hang point), body hangs down to -0.5 m', notes='gold caged lantern with a glowing glass body')


# ---------------------------------------------------------------------------------------------------- Thorns
@painter
def p_crystal(c, h=0.7, base='#8a2440', **kw):
    """Coral crystal: rose root fading to bright coral and a pale tip, per-facet tone, inner veining and frost."""
    o = c.out()
    t = np.clip((c.z - c.lo[2]) / max(h, 1e-3), 0, 1)
    n1, n2 = c.n(0.1, 3, 1), c.n(0.03, 3, 2)
    col = grad([(0, base), (0.3, '#e8483f'), (0.62, '#ff7148'), (0.9, '#ffa07a'), (1, '#ffd2a8')], np.clip(t + (n1 - 0.5) * 0.18, 0, 1))
    q = np.floor(c.N * 2.5 + 0.5).astype(np.int64)
    fh = _h3(q[:, 0], q[:, 1], q[:, 2], c.seed)
    col = col * (0.8 + 0.4 * fh)[:, None]
    vein = np.abs(np.sin(c.z * 25 + n1 * 8)) ** 6
    col = mixc(col, hs('#ffd2b8'), vein * 0.22 * (0.4 + t))
    f1, f2, cid = c.cells(0.07, 4)
    crack = sstep(0.05, 0.0, f2 - f1)
    col = mixc(col, hs('#ffe2cc'), crack * 0.35)
    col = mixc(col, hs('#ffd7bd'), c.convex(40) * 0.5)
    col = mixc(col, hs('#5e1030'), c.cavity(60) * 0.5)
    o.c = col
    o.h = -crack * 0.0007 + (n2 - 0.5) * 0.0007
    o.r[:] = 0.22 + 0.18 * n2
    o.shade = hs('#6a1030')
    return o


@painter
def p_tip(c, **kw):
    o = c.out()
    t = np.clip((c.z - c.lo[2]) / max(1e-3, c.hi[2] - c.lo[2]), 0, 1)
    n = c.n(0.03, 3, 2)
    col = grad([(0, '#ff7048'), (0.5, '#ff9a62'), (1, '#ffdda8')], t)
    o.c = col * (0.92 + 0.14 * n)[:, None]
    o.h = (n - 0.5) * 0.0006
    o.r[:] = 0.3
    o.e = grad([(0, '#ff6a40'), (1, '#ffb070')], t) * (0.55 + 0.45 * t)[:, None]
    o.shade = hs('#9a2a28')
    return o


@painter
def p_crust(c, **kw):
    """Dark plum rock with glowing coral cracks."""
    o = c.out()
    n1, n2 = c.n(0.12, 3, 1), c.n(0.035, 3, 2)
    base = grad([(0, '#2c1a28'), (0.5, '#4e3042'), (1, '#78546a')], n1 * 0.6 + n2 * 0.4)
    f1, f2, cid = c.cells(0.16, 3)
    crack = sstep(0.1, 0.0, f2 - f1)
    glow = crack * sstep(0.2, 0.55, n1)
    col = mixc(base, hs('#ff6a50'), glow * 0.8)
    col = mixc(col, hs('#9a7488'), c.convex(40) * 0.4)
    o.c = col
    o.h = -crack * 0.006 + (n2 - 0.5) * 0.004
    o.r[:] = 0.85
    o.e = np.tile(hs('#ff6a50'), (c.K, 1)) * (glow * 0.9)[:, None]
    o.shade = hs('#2a1428')
    return o


THORN_SPECS = {
    # (x, y, height, radius, leanx, leany, sides)
    'A': (1.3, [(0.0, 0.0, 0.74, 0.17, 0.05, 0.0, 5), (-0.33, 0.1, 0.55, 0.13, -0.14, 0.0, 5), (0.34, -0.09, 0.6, 0.135, 0.15, 0.02, 5),
                (-0.56, -0.06, 0.36, 0.1, -0.16, 0.0, 5), (0.58, 0.07, 0.4, 0.105, 0.17, 0.0, 5), (0.13, 0.21, 0.42, 0.095, 0.02, 0.12, 5),
                (-0.14, -0.2, 0.36, 0.09, 0.0, -0.1, 5), (-0.62, 0.12, 0.2, 0.065, -0.08, 0.03, 4), (0.64, -0.1, 0.22, 0.065, 0.09, -0.02, 4)]),
    'B': (1.5, [(-0.3, 0.0, 0.62, 0.17, -0.16, 0.0, 6), (0.32, 0.05, 0.56, 0.16, 0.17, 0.04, 6), (0.0, -0.18, 0.34, 0.12, 0.0, -0.1, 5),
                (-0.66, 0.05, 0.4, 0.11, -0.26, 0.0, 5), (0.7, -0.05, 0.42, 0.115, 0.27, 0.0, 5), (0.02, 0.2, 0.46, 0.11, 0.0, 0.14, 5),
                (-0.46, -0.16, 0.26, 0.08, -0.14, -0.08, 4), (0.5, 0.18, 0.28, 0.085, 0.14, 0.09, 4), (-0.86, -0.02, 0.18, 0.065, -0.2, 0.0, 4), (0.88, 0.05, 0.2, 0.065, 0.22, 0.0, 4)]),
    'C': (1.6, [(0.0, 0.0, 0.76, 0.18, 0.02, 0.0, 6), (-0.38, 0.08, 0.6, 0.14, -0.12, 0.03, 6), (0.4, -0.06, 0.64, 0.145, 0.13, 0.0, 6),
                (-0.7, -0.04, 0.46, 0.115, -0.2, 0.0, 5), (0.72, 0.05, 0.5, 0.12, 0.21, 0.0, 5), (-0.15, -0.22, 0.4, 0.095, 0.0, -0.1, 5),
                (0.18, 0.22, 0.44, 0.1, 0.0, 0.11, 5), (-0.92, 0.06, 0.26, 0.075, -0.14, 0.0, 4), (0.94, -0.05, 0.28, 0.075, 0.15, 0.0, 4),
                (-0.5, 0.2, 0.3, 0.075, -0.05, 0.08, 4), (0.5, -0.22, 0.3, 0.075, 0.05, -0.08, 4)]),
}


def build_thorns(variant):
    width, specs = THORN_SPECS[variant]
    name = 'Thorns' + variant
    P = Prop(name, 'B', ao_dist=0.22, ao_gain=0.8)
    rnd = random.Random(40 + ord(variant))
    crust = lathe('crust', [(0.0, 0.0), (0.5, 0.0), (0.54, 0.03), (0.47, 0.085), (0.3, 0.115), (0.0, 0.12)], 24,
                  wobble=lambda th, z: 1.0 + 0.1 * math.sin(3 * th + 1.0) + 0.06 * math.sin(7 * th) + 0.03 * math.sin(13 * th))
    transform_verts(crust, Matrix.Diagonal((width * 0.49 / 0.5, 0.78, 1.0, 1.0)))
    P.part('crust', crust, 'crust', mat='glow', density=0.8, ao=True)
    for k, (x, y, h, r, lx, ly, sides) in enumerate(specs):
        ph = rnd.random() * TAU
        leanf = lambda z, lx=lx, ly=ly, h=h: (lx * (z / h) ** 1.7, ly * (z / h) ** 1.7)
        body = lathe('b', [(r, 0.0), (0.88 * r, 0.3 * h), (0.62 * r, 0.6 * h)], sides, phase=ph, center=(x, y, 0.05), lean=leanf)
        tip = lathe('t', [(0.62 * r, 0.6 * h), (0.34 * r, 0.8 * h), (0.0, h)], sides, phase=ph, center=(x, y, 0.05), lean=leanf)
        P.part(f'b{k}', body, 'crystal', bevel=(0.004, 2, 30), h=h)
        P.part(f't{k}', tip, 'tip', mat='glow', bevel=(0.004, 2, 30), ao=False)

    def hook():
        obj = P.join(name, name)
        lo, hi = game_bounds([obj])
        sx = width / max(1e-6, hi.x - lo.x)
        obj.data.transform(Matrix.Diagonal((sx, 1.0, 1.0, 1.0)))
        obj.data.update()
        register(name, obj, [obj], [], 'ground centre (y = 0 is the base of the crust); width scales on X',
                 f'coral crystal thorns, authored {width} m wide; the lead scales X to the hazard width')
    P.hooks.append(hook)


BUILDERS['ThornsA'] = lambda: build_thorns('A')
BUILDERS['ThornsB'] = lambda: build_thorns('B')
BUILDERS['ThornsC'] = lambda: build_thorns('C')


# ---------------------------------------------------------------------------------------------------- wood / stone / cloth / orb / plank painters
@painter
def p_wood(c, base='#8e5d3a', dark='#5a3826', light='#c08a52', **kw):
    """Carved wood: long grain, plank streaks, dark cavities, warm convex edges."""
    o = c.out()
    n1, n2 = c.n(0.06, 3, 1), c.n(0.015, 3, 2)
    th = np.arctan2(c.y - c.c0[1], c.x - c.c0[0])
    grain = 0.5 + 0.5 * np.sin(th * 12.0 + (n1 - 0.5) * 4.0)
    streak = 0.5 + 0.5 * np.sin(c.z * 47.0 + th * 3.0 + (n2 - 0.5) * 5.0)
    t = np.clip(0.45 + (n1 - 0.5) * 0.7 + (grain - 0.5) * 0.35, 0, 1)
    col = grad([(0, dark), (0.5, base), (1, light)], t)
    col = col * (0.93 + 0.12 * streak)[:, None]
    col = mixc(col, hs(dark), c.cavity(45) * 0.5)
    col = mixc(col, hs(light), c.convex(45) * 0.3)
    o.c = col
    o.h = (grain - 0.5) * 0.0012 + (streak - 0.5) * 0.0006
    o.r[:] = 0.62 + 0.1 * n2
    o.shade = hs('#4a2c1e')
    return o


@painter
def p_stone(c, light='#ecdcb9', mid='#c9b28f', dark='#8d7a78', moss=0.6, **kw):
    """Pale carved stone: chiselled facets, tooling lines, moss in damp cavities and on top faces."""
    o = c.out()
    n1, n2 = c.n(0.09, 3, 1), c.n(0.025, 3, 2)
    f1, f2, cid = c.cells(0.055, 3)
    chip = sstep(0.5, 0.0, f1)
    col = grad([(0, dark), (0.55, mid), (1, light)], np.clip(n1 * 0.65 + n2 * 0.35, 0, 1))
    col = col * (0.9 + 0.2 * chip)[:, None]
    tool = 0.5 + 0.5 * np.sin(c.z * 90.0 + (n1 - 0.5) * 6.0)
    col = col * (0.96 + 0.06 * tool)[:, None]
    m = np.clip(c.cavity(50) * 0.8 + sstep(0.4, 0.75, 0.5 * c.nz + 0.5 + (n1 - 0.5) * 0.7) * 0.35, 0, 1) * moss
    moss_c = grad([(0, '#2f7a44'), (1, '#7cc65a')], n2)
    col = mixc(col, moss_c, np.clip(m, 0, 1) * 0.85)
    o.c = col
    o.h = -chip * 0.0012 + (tool - 0.5) * 0.0006 + m * 0.0015
    o.r[:] = 0.85
    o.shade = hs('#4a3a44')
    return o


@painter
def p_roof(c, **kw):
    """Glazed teal roof tiles: stepped overlap bands, glossy crown, dark eaves."""
    o = c.out()
    n = c.n(0.03, 3, 2)
    band = 0.5 + 0.5 * np.sin(c.z * 55.0)
    col = grad([(0, '#1c565e'), (0.5, '#2f8587'), (1, '#63bfae')], np.clip(0.35 + 0.5 * c.nz + (n - 0.5) * 0.4, 0, 1))
    col = col * (0.75 + 0.25 * band)[:, None]
    col = mixc(col, hs('#123a40'), c.cavity(50) * 0.55)
    col = mixc(col, hs('#a5e8d2'), c.convex(45) * 0.35)
    o.c = col
    o.h = (band - 0.5) * 0.002 + (n - 0.5) * 0.001
    o.r[:] = 0.45
    o.shade = hs('#123338')
    return o


@painter
def p_plank(c, tone='#96683c', dark='#54331b', weather=0.4, gx=None, **kw):
    """Weathered bridge plank: long grain along Y, grey sun-bleach patches, dark joints."""
    o = c.out()
    n1, n2 = c.n(0.09, 3, 1), c.n(0.02, 3, 2)
    grain = 0.5 + 0.5 * np.sin(c.x * 60.0 + (n1 - 0.5) * 9.0 + c.y * 3.0)
    col = grad([(0, dark), (0.55, tone), (1, '#bd8a55')], np.clip(0.5 + (n1 - 0.5) * 0.8 + (grain - 0.5) * 0.3, 0, 1))
    gray = sstep(0.55, 0.8, n2) * weather
    col = mixc(col, hs('#8a7a64'), gray * 0.5)
    groove = np.zeros(c.K, np.float32)
    if gx is not None:
        groove = sstep(0.095, 0.125, np.abs(c.x - gx))
        col = col * (1.0 - 0.38 * groove)[:, None]
    col = mixc(col, hs('#3f2618'), c.cavity(40) * 0.5)
    o.c = col
    o.h = (grain - 0.5) * 0.0012 - groove * 0.004
    o.r[:] = 0.7
    o.shade = hs('#3f2618')
    return o


@painter
def p_nail(c, **kw):
    """Dark forged nail with a rust bloom."""
    o = c.out()
    n = c.n(0.01, 2, 1)
    col = grad([(0, '#2e2d38'), (0.6, '#4a4a58'), (1, '#6a6a7c')], n)
    rust = sstep(0.6, 0.85, c.n(0.03, 2, 4))
    col = mixc(col, hs('#7a4a2a'), rust * 0.5)
    o.c = col
    o.h = (n - 0.5) * 0.0006
    o.r[:] = 0.45
    o.m[:] = 0.85
    o.shade = hs('#1a1a22')
    return o


@painter
def p_pod(c, **kw):
    """Glowing lobed pod: ribbed amber lantern fruit, hot at the crown."""
    o = c.out()
    th = np.arctan2(c.y - c.c0[1], c.x - c.c0[0])
    rib = 0.5 + 0.5 * np.cos(8 * th)
    t = np.clip((c.z - c.lo[2]) / max(1e-3, c.hi[2] - c.lo[2]), 0, 1)
    n = c.n(0.03, 3, 2)
    col = grad([(0, '#e07a20'), (0.45, '#ffab3c'), (0.8, '#ffd878'), (1, '#fff0b8')], np.clip(t + (n - 0.5) * 0.2, 0, 1))
    col = col * (0.88 + 0.2 * rib)[:, None]
    o.c = col
    o.h = (rib - 0.5) * 0.002
    o.r[:] = 0.3
    o.e = col * (0.55 + 0.4 * t)[:, None]
    o.shade = hs('#8a3a10')
    return o


@painter
def p_orbshell(c, inner=False, **kw):
    """Translucent seed shell: mint glass with pale swirl veins (alpha does the translucency)."""
    o = c.out()
    t = np.clip((c.z + 0.30) / 0.65, 0, 1)
    n = c.n(0.05, 3, 2)
    swirl = 0.5 + 0.5 * np.sin(np.arctan2(c.y, c.x) * 3 + c.z * 9 + (n - 0.5) * 5)
    base = grad([(0, '#5ecfa4'), (0.5, '#a5ecd2'), (1, '#e2fff2')], t) if not inner else grad([(0, '#2fae82'), (0.6, '#6fdcb2'), (1, '#c8f8e2')], t)
    col = base * (0.92 + 0.14 * swirl)[:, None]
    col = mixc(col, hs('#ffffff'), sstep(0.72, 0.95, swirl) * 0.5)
    o.c = col
    o.h = (swirl - 0.5) * 0.0008
    o.r[:] = 0.15
    o.a[:] = 0.42 if inner else 0.5
    o.e = base * 0.35
    o.shade = hs('#2a7a62')
    return o


@painter
def p_orbcore(c, **kw):
    """Bright mint seed core: deep green root, glowing pale crown, inner swirl."""
    o = c.out()
    t = np.clip((c.z + 0.23) / 0.5, 0, 1)
    n1, n2 = c.n(0.06, 3, 1), c.n(0.02, 3, 2)
    swirl = 0.5 + 0.5 * np.sin(c.z * 30 + (n1 - 0.5) * 10)
    col = grad([(0, '#17a064'), (0.5, '#3fd693'), (1, '#a8f4d0')], np.clip(t + (swirl - 0.5) * 0.25, 0, 1))
    col = col * (0.9 + 0.2 * n2)[:, None]
    o.c = col
    o.h = (swirl - 0.5) * 0.001
    o.r[:] = 0.25
    o.e = col * (0.85 + 0.25 * t)[:, None]
    o.shade = hs('#0a6a44')
    return o


@painter
def p_sprout(c, leaf=False, **kw):
    """Young sprout: waxy green stem, veined seedling leaves with a faint inner glow."""
    o = c.out()
    n = c.n(0.02, 3, 2)
    if leaf:
        t = np.clip((c.x - c.lo[0]) / max(1e-3, c.hi[0] - c.lo[0]), 0, 1)
        col = grad([(0, '#2f8f4a'), (0.6, '#55bd58'), (1, '#a5e872')], np.clip(t + (n - 0.5) * 0.3, 0, 1))
        o.r[:] = 0.5
    else:
        col = grad([(0, '#2a7a44'), (1, '#6fce62')], np.clip((c.z + 0.1) / 0.3 + (n - 0.5) * 0.3, 0, 1))
        o.r[:] = 0.55
    o.c = col * (0.92 + 0.14 * n)[:, None]
    o.h = (n - 0.5) * 0.001
    o.e = col * 0.25
    o.shade = hs('#1f4a3a')
    return o


@painter
def p_mote(c, **kw):
    """Seed mote: small diamond crystal, pale mint, bright emissive."""
    o = c.out()
    n = c.n(0.02, 2, 1)
    col = grad([(0, '#7df0c0'), (1, '#e8fff5')], np.clip(0.5 + c.nz * 0.5, 0, 1)) * (0.92 + 0.14 * n)[:, None]
    o.c = col
    o.h = (n - 0.5) * 0.0005
    o.r[:] = 0.3
    o.e = col * 0.85
    o.shade = hs('#2a9a74')
    return o


@painter
def p_cloth(c, base='#86ab88', border='#58806a', cx=0.66, top=2.19, length=1.12, half=0.44, **kw):
    """Hanging banner: dyed weave, darker woven border hems, sun-struck top fading to a dusty foot."""
    o = c.out()
    v = np.clip((top - c.z) / length, 0, 1)
    u = np.abs(c.x - cx) / half
    n = c.n(0.02, 3, 2)
    weave = 0.5 + 0.5 * np.sin(c.x * 220.0) * np.sin(c.z * 220.0)
    b = np.tile(hs(base), (c.K, 1))
    d = np.tile(hs(border), (c.K, 1))
    shade = (1.06 - 0.28 * v) * (0.94 + 0.12 * n) * (0.97 + 0.06 * weave)
    col = b * shade[..., None]
    edge = np.maximum(sstep(0.72, 0.97, u), np.maximum(sstep(0.86, 0.99, v), sstep(0.10, 0.0, v) * 0.8))
    col = mixc(col, d * shade[..., None], np.clip(edge, 0, 1))
    o.c = col
    o.h = (weave - 0.5) * 0.0012
    o.r[:] = 0.85
    o.shade = hs('#3a4a44')
    return o


@painter
def p_emblem(c, deep='#c88a26', mid='#ffd978', light='#fff6d8', **kw):
    """Banner emblem: burnished gold star, bright rim, warm shadow."""
    o = c.out()
    n = c.n(0.015, 2, 1)
    t = np.clip(0.5 + c.nz * 0.5 + (n - 0.5) * 0.3, 0, 1)
    col = grad([(0, deep), (0.5, mid), (1, light)], t) * (0.9 + 0.18 * n)[:, None]
    o.c = col
    o.h = (n - 0.5) * 0.0005
    o.r[:] = 0.35
    o.e = col * 0.7
    o.shade = hs('#7a3a10')
    return o


@painter
def p_portalwood(c, **kw):
    """Dark carved frame wood with a gilded scroll relief on the camera face."""
    o = c.out()
    n1, n2 = c.n(0.08, 3, 1), c.n(0.02, 3, 2)
    base = grad([(0, '#2a1a16'), (0.5, '#4a2f26'), (1, '#5f3d2c')], np.clip(n1 * 0.7 + n2 * 0.3, 0, 1))
    front = sstep(-0.15, -0.45, c.N[:, 1])
    s1 = np.sin(c.x * 9.0 + np.sin(c.z * 5.0) * 2.0)
    s2 = np.sin(c.z * 11.0 + np.sin(c.x * 6.0) * 1.5)
    scroll = sstep(0.55, 0.85, s1 * s2) * front
    gold = grad([(0, '#8a5a1c'), (0.6, '#e0a233'), (1, '#ffe58f')], np.clip(0.4 + 0.5 * c.nz + (n2 - 0.5) * 0.3, 0, 1))
    col = mixc(base, gold, np.clip(scroll, 0, 1) * 0.9)
    col = mixc(col, hs('#1a0f0c'), c.cavity(45) * 0.5)
    o.c = col
    o.h = scroll * 0.0016 + (n2 - 0.5) * 0.0008
    o.r = np.where(scroll > 0.5, 0.35, 0.7).astype(np.float32)
    o.shade = hs('#2a140f')
    return o


@painter
def p_archstone(c, light='#f2e4c2', mid='#d6c096', dark='#9a8468', **kw):
    """Sunlit gate stone: carved chevrons on the ring, tooling lines, moss in the joints."""
    o = c.out()
    n1, n2 = c.n(0.08, 3, 1), c.n(0.025, 3, 2)
    col = grad([(0, dark), (0.55, mid), (1, light)], np.clip(n1 * 0.6 + n2 * 0.4, 0, 1))
    face = 1.0 - np.abs(c.N[:, 1])
    tool = 0.5 + 0.5 * np.sin(c.z * 70.0 + (n1 - 0.5) * 5.0)
    col = col * (1.0 - face * (tool - 0.5) * 0.1)[:, None]
    rr = np.hypot(c.x, c.z - 2.1)
    chev = np.abs(((c.x + (c.z - 2.1) * 0.7) * 6.0) % 2.0 - 1.0)
    carve = sstep(0.25, 0.05, chev) * face * sstep(0.5, 1.5, rr - 1.4) * sstep(3.2, 2.4, rr - 1.4)
    col = mixc(col, col * 0.82, np.clip(carve, 0, 1) * 0.8)
    m = np.clip(c.cavity(50) * 0.8 + sstep(0.4, 0.75, 0.5 * c.nz + 0.5 + (n1 - 0.5) * 0.7) * 0.35, 0, 1)
    col = mixc(col, grad([(0, '#3f7a44'), (1, '#7cc65a')], n2), m * 0.7)
    o.c = col
    o.h = -carve * 0.0016 + (tool - 0.5) * 0.0006 + m * 0.0012
    o.r[:] = 0.8
    o.shade = hs('#4a3a44')
    return o


@painter
def p_keygem(c, **kw):
    """Keystone gem: faceted gold-orange jewel, hot core."""
    o = c.out()
    n = c.n(0.03, 3, 2)
    t = np.clip(0.5 + c.nz * 0.5 + (n - 0.5) * 0.3, 0, 1)
    col = grad([(0, '#c8781c'), (0.5, '#ffb838'), (1, '#fff4c0')], t)
    o.c = col
    o.h = (c.n(0.02, 2, 5) - 0.5) * 0.0006
    o.r[:] = 0.2
    o.e = col * (0.6 + 0.4 * t)[:, None]
    o.shade = hs('#7a3a10')
    return o


@painter
def p_tassel(c, cord='#b98a52', deep='#7a4e2e', **kw):
    """Hanging tassel: twisted skirt strands, pale hem, gilt bead cap."""
    o = c.out()
    th = np.arctan2(c.y - c.c0[1], c.x - c.c0[0])
    strand = 0.5 + 0.5 * np.sin(th * 14.0)
    t = np.clip((c.z - c.lo[2]) / max(1e-3, c.hi[2] - c.lo[2]), 0, 1)
    col = grad([(0, deep), (0.4, cord), (1, '#f1dfae')], np.clip(0.35 + 0.5 * t + (strand - 0.5) * 0.35, 0, 1))
    o.c = col
    o.h = (strand - 0.5) * 0.002
    o.r[:] = 0.85
    o.shade = hs('#4a2c1a')
    return o


# ===================================================================================================== MEMORY ORB
SEED = [(0, -0.30), (0.075, -0.292), (0.15, -0.262), (0.205, -0.205), (0.232, -0.12), (0.236, -0.03), (0.215, 0.07), (0.17, 0.16),
        (0.118, 0.235), (0.062, 0.29), (0.02, 0.325), (0, 0.345)]


def seed_profile(k=1.0, n=3):
    pts = catmull([(r * k, z * k) for r, z in SEED], n)
    pts[0] = (0.0, pts[0][1])
    pts[-1] = (0.0, pts[-1][1])
    return pts


def seed_lean(z):
    return (0.99 * max(0.0, z - 0.12) ** 2 * 1.1, 0.0)


@builder('MemoryOrb')
def build_orb():
    P = Prop('MemoryOrb', 'B', ao_dist=0.12, ao_gain=0.7)
    prof = seed_profile(1.0, 2)
    P.part('outer', lathe('outer', prof, 28, lean=seed_lean), 'orbshell', mat='shell', group='MemoryOrb_Shell', density=1.3, ao=False)
    P.part('inner', lathe('inner', seed_profile(0.8, 2), 20, lean=lambda z: (seed_lean(z / 0.8)[0] * 0.8, 0.0)),
           'orbshell', mat='shell', group='MemoryOrb_Shell', density=1.0, ao=False, inner=True)
    rp = [(r + 0.006, z) for r, z in prof[1:-1:2]]
    rp = [(seed_lean(z)[0], -r, z) for r, z in [(0.0, prof[0][1])] + rp + [(0.0, prof[-1][1])]]
    P.part('ridge', tube('ridge', rp, 0.009, res=6, n=1, cap=False), 'gold', mat='ridge', group='MemoryOrb_Shell', density=0.8)
    P.part('core', lathe('core', seed_profile(0.62, 2), 18, lean=lambda z: (seed_lean(z / 0.62)[0] * 0.62, 0.0)),
           'orbcore', mat='glow', group='MemoryOrb_Core', density=1.1, ao=False)
    # sprout curled inside the core: a spiral stem plus two seedling leaves
    spiral = [(0.05 * math.cos(a), 0.05 * math.sin(a), -0.10 + 0.055 * k) for k, a in enumerate([i * 0.9 for i in range(7)])]
    P.part('sprout', tube('sprout', spiral, lambda t: 0.014 * (1 - t * 0.5), res=6, n=2), 'sprout', group='MemoryOrb_Core', density=0.8, ao=False)
    for k, (lz, la, lr) in enumerate([(0.08, 0.5, 0.0), (0.14, 2.6, 0.5)]):
        lf = leaf_blade('sleaf', 0.20, 0.085, curl=0.25, cols=3, rows=5)
        transform_verts(lf, Matrix.Translation((seed_lean(lz)[0] + 0.03, 0.0, lz)) @ Matrix.Rotation(la, 4, 'Z') @ Matrix.Rotation(lr - 0.5, 4, 'Y'))
        P.part(f'sleaf{k}', lf, 'sprout', mat='leaf', group='MemoryOrb_Core', density=0.7, ao=False, leaf=True)
    rnd = random.Random(7)
    for k in range(3):
        mote = lathe('mote', [(0.0, -0.05), (0.035, -0.012), (0.045, 0.008), (0.02, 0.038), (0.0, 0.055)], 6, phase=rnd.random() * TAU)
        P.part(f'Mote{k + 1}', mote, 'mote', mat='glow', group=f'MemoryOrb_Mote{k + 1}', density=0.7, ao=False, bevel=(0.003, 1, 25))

    def hook():
        root = empty('MemoryOrb')
        pulse = empty('MemoryOrb_Pulse', parent=root)
        shell = P.join('MemoryOrb_Shell', 'MemoryOrb_Shell')
        core = P.join('MemoryOrb_Core', 'MemoryOrb_Core')
        for o in (shell, core):
            o.parent = pulse
        KEYS = (0, 11, 22, 34, 45, 56, 67, 79, 90)
        obj_action(pulse, 'Orbit', {f: {'scale': (1 + sinus(f, 45, 0.055),) * 3} for f in KEYS}, loop=False)
        objs = [root, pulse, shell, core]
        tilts = [(0.35, 0.0, 0.0), (-0.9, 0.0, 0.8), (1.25, 0.0, -0.6)]
        radii = [0.43, 0.5, 0.46]
        phases = [0.0, 2.1, 4.2]
        heights = [0.03, -0.05, 0.08]
        dirs = [1, -1, 1]
        for k in range(3):
            tilt = empty(f'MemoryOrb_Tilt{k + 1}', parent=root)
            tilt.rotation_euler = tilts[k]
            spin = empty(f'MemoryOrb_Orbit{k + 1}', parent=tilt)
            mote = P.objs(f'MemoryOrb_Mote{k + 1}')[0]
            mote.parent = spin
            mote.location = (radii[k] * math.cos(phases[k]), radii[k] * math.sin(phases[k]), heights[k])
            obj_action(spin, 'Orbit', {0: {'rot': (0, 0, 0)}, 90: {'rot': (0, 0, dirs[k] * TAU)}}, loop=False, interp='LINEAR')
            obj_action(mote, 'Orbit', {f: {'scale': (1 + sinus(f, 45, 0.28, phases[k]),) * 3, 'loc': tuple(mote.location)} for f in KEYS}, loop=False)
            objs += [tilt, spin, mote]
        register('MemoryOrb', root, objs, ['Orbit'], 'centre of the seed (z = 0 is the middle of the 0.65 m body)',
                 'motes orbit out to ~0.5 m radius; width/height/depth below are the seed body only', size_objs=[shell, core])
    P.hooks.append(hook)


# ===================================================================================================== CHECKPOINT
CP_X, CP_TOP, CP_LEN, CP_HALF = 0.66, 2.19, 1.12, 0.44
CP_BONES = 5
CP_SEG = CP_LEN / CP_BONES
CP_LX = -0.62


def banner_mesh(name, cx, top, length, half):
    cols, rows = 10, 14
    verts, faces = [], []
    notch = 0.27
    for r in range(rows + 1):
        for c_ in range(cols + 1):
            u = (c_ / cols) * 2 - 1
            h = length - notch * (1 - abs(u)) ** 1.3
            verts.append((cx + u * half, 0.0, top - h * r / rows))
    for r in range(rows):
        for c_ in range(cols):
            a = r * (cols + 1) + c_
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    obj = mk(name, verts, faces)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def emblem_mesh(name, cx, cz):
    verts = [(cx, -0.006, cz)]
    for k in range(16):
        a = TAU * k / 16 + PI / 16
        rr = 0.15 if k % 2 == 0 else 0.062
        verts.append((cx + rr * math.cos(a), -0.006, cz + rr * math.sin(a)))
    faces = [(0, 1 + k, 1 + (k + 1) % 16) for k in range(16)]
    obj = mk(name, verts, faces)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def chain_weights(obj, arm, prefix):
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    obj.parent = arm
    groups = [obj.vertex_groups.new(name=f'{prefix}{i + 1}') for i in range(CP_BONES)]
    for v in obj.data.vertices:
        s = (CP_TOP - v.co.z) / CP_SEG - 0.5
        if s <= 0:
            groups[0].add([v.index], 1.0, 'REPLACE')
        elif s >= CP_BONES - 1:
            groups[-1].add([v.index], 1.0, 'REPLACE')
        else:
            i0 = int(math.floor(s))
            f = s - i0
            groups[i0].add([v.index], 1.0 - f, 'REPLACE')
            groups[i0 + 1].add([v.index], f, 'REPLACE')


@builder('Checkpoint')
def build_checkpoint():
    P = Prop('Checkpoint', 'A', ao_dist=0.3, ao_gain=1.0)
    P.part('plinth', block('plinth', (0, 0, 0.10), (0.95, 0.95, 0.20)), 'stone', group='Checkpoint_Post', density=0.9, bevel=(0.045, 2, 30))
    P.part('step', block('step', (0, 0, 0.26), (0.70, 0.70, 0.12)), 'stone', group='Checkpoint_Post', density=0.9, bevel=(0.035, 2, 30))
    P.part('post', block('post', (0, 0, 1.31), (0.44, 0.44, 2.04)), 'wood', group='Checkpoint_Post', density=1.1, bevel=(0.05, 2, 30))
    P.part('capital', block('capital', (0, 0, 2.27), (0.58, 0.58, 0.13)), 'wood', group='Checkpoint_Post', density=0.9, bevel=(0.04, 2, 30))
    for z in (0.62, 1.78):
        P.part(f'band{z}', block(f'band{z}', (0, 0, z), (0.50, 0.50, 0.06)), 'gold', group='Checkpoint_Post', density=0.8, bevel=(0.016, 2, 30))
    for z in (0.95, 1.22, 1.97):
        P.part(f'dia{z}', block(f'dia{z}', (0, -0.228, z), (0.16, 0.035, 0.16), rot=(0, PI / 4, 0)), 'gold', group='Checkpoint_Post', density=0.7, bevel=(0.008, 1, 30))
    P.part('bezel', torus_ring('bezel', (0, -0.23, 1.5), 0.10, 0.02, axis='Y', segs=14, minor_segs=6), 'gold', group='Checkpoint_Post', density=0.7)
    P.part('socket', ellipsoid('socket', (0, -0.225, 1.5), (0.09, 0.035, 0.11), 10, 6), 'stone', group='Checkpoint_Post', density=0.6, dark='#3a4a48', mid='#5a6a62', light='#7a8a80', moss=0.2)
    roof_prof = [(r * 1.15, z) for r, z in [(0.0, 2.335), (0.7, 2.34), (0.785, 2.37), (0.72, 2.41), (0.66, 2.415), (0.745, 2.44), (0.62, 2.5),
                                            (0.52, 2.5), (0.6, 2.53), (0.42, 2.6), (0.32, 2.6), (0.38, 2.63), (0.18, 2.7), (0.0, 2.745)]]
    P.part('roof', lathe('roof', roof_prof, 4, phase=PI / 4), 'roof', group='Checkpoint_Post', density=1.1, bevel=(0.012, 1, 35))
    P.part('finial', ellipsoid('finial', (0, 0, 2.745), (0.05, 0.05, 0.06), 10, 6), 'gold', group='Checkpoint_Post', density=0.6)
    for sgn, x1 in ((1, 1.14), (-1, CP_LX)):
        P.part(f'arm{sgn}', tube(f'arm{sgn}', [(sgn * 0.16, 0, 2.2), (sgn * 0.32, 0, 2.2), (x1, 0, 2.2)], 0.028, res=6, n=2), 'wood',
               group='Checkpoint_Post', density=0.8, base='#6f4630', dark='#4a2c1e', light='#9a6844')
        P.part(f'knob{sgn}', ellipsoid(f'knob{sgn}', (x1, 0, 2.2), (0.05, 0.05, 0.05), 8, 5), 'gold', group='Checkpoint_Post', density=0.6)
        P.part(f'brace{sgn}', tube(f'brace{sgn}', [(sgn * 0.18, 0, 2.0), (sgn * 0.38, 0, 2.12), (sgn * 0.62, 0, 2.2)], 0.02, res=5, n=2), 'wood',
               group='Checkpoint_Post', density=0.7, base='#5e3b29', dark='#3f2518', light='#8a5a3a')
    P.part('dim', banner_mesh('dim', CP_X, CP_TOP, CP_LEN, CP_HALF), 'cloth', mat='cloth', group='Checkpoint_BannerDim', density=1.2, wn=False, ao=False, occ=False,
           base='#86ab88', border='#58806a', cx=CP_X, top=CP_TOP, length=CP_LEN, half=CP_HALF)
    P.part('dimemb', emblem_mesh('dimemb', CP_X, CP_TOP - 0.62), 'emblem', mat='ridge', group='Checkpoint_BannerDim', density=0.8, wn=False, ao=False, occ=False,
           deep='#4a7a5a', mid='#a5d6a8', light='#e8f6e0')
    P.part('lit', banner_mesh('lit', CP_X, CP_TOP, CP_LEN, CP_HALF), 'cloth', mat='clothlit', group='Checkpoint_BannerLit', density=1.2, wn=False, ao=False, occ=False,
           base='#ffc83c', border='#e68a22', cx=CP_X, top=CP_TOP, length=CP_LEN, half=CP_HALF)
    P.part('litemb', emblem_mesh('litemb', CP_X, CP_TOP - 0.62), 'emblem', mat='ridge', group='Checkpoint_BannerLit', density=0.8, wn=False, ao=False, occ=False)
    lantern_parts(P, 'cp', origin=(CP_LX, 0, 2.16), scale=1.0, group='Checkpoint_LanMesh', glow_group='Checkpoint_FlameMesh', lit=True, detail=0.5)
    P.part('gem', ellipsoid('gem', (0, -0.238, 1.5), (0.06, 0.032, 0.08), 10, 6), 'keygem', mat='glow', group='Checkpoint_GemMesh', density=0.7, ao=False)

    def hook():
        post_m = P.join('Checkpoint_Post', 'Checkpoint_Post')
        dim = P.join('Checkpoint_BannerDim', 'Checkpoint_BannerDim')
        lit = P.join('Checkpoint_BannerLit', 'Checkpoint_BannerLit')
        lamp_m = P.join('Checkpoint_LanMesh', 'Checkpoint_LanternMesh')
        flame_m = P.join('Checkpoint_FlameMesh', 'Checkpoint_FlameMesh')
        gem = P.join('Checkpoint_GemMesh', 'Checkpoint_GemMesh')
        bones = [('Checkpoint_Root', (0, 0, 0), (0, 0, 0.3), None)]
        for tag in ('Dim', 'Lit'):
            for i in range(CP_BONES):
                bones.append((f'Checkpoint_{tag}Banner{i + 1}', (CP_X, 0, CP_TOP - CP_SEG * i), (CP_X, 0, CP_TOP - CP_SEG * (i + 1)),
                              'Checkpoint_Root' if i == 0 else f'Checkpoint_{tag}Banner{i}'))
        bones.append(('Checkpoint_Lantern', (CP_LX, 0, 2.16), (CP_LX, 0, 1.96), 'Checkpoint_Root'))
        bones.append(('Checkpoint_Flame', (CP_LX, 0, 1.84), (CP_LX, 0, 1.72), 'Checkpoint_Lantern'))
        bones.append(('Checkpoint_Gem', (0, -0.238, 1.5), (0, -0.238, 1.58), 'Checkpoint_Root'))
        arm = kit.rig('Checkpoint', bones)
        for o in (post_m,):
            o.parent = arm
        chain_weights(dim, arm, 'Checkpoint_DimBanner')
        chain_weights(lit, arm, 'Checkpoint_LitBanner')
        kit.bind_rigid(lamp_m, arm, 'Checkpoint_Lantern')
        kit.bind_rigid(flame_m, arm, 'Checkpoint_Flame')
        kit.bind_rigid(gem, arm, 'Checkpoint_Gem')
        bpy.context.view_layer.update()
        M3 = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}

        def rot(bone, wx=0.0, wy=0.0, wz=0.0):
            v = M3[bone].inverted() @ Vector((wx, wy, wz))
            ang = v.length
            if ang < 1e-9:
                return (0.0, 0.0, 0.0)
            return tuple(Quaternion(v / ang, ang).to_euler('XYZ'))
        HIDE = (0.001, 0.001, 0.001)

        def banner_pose(tag, f, period, amp, wind):
            pose = {}
            for i in range(CP_BONES):
                ph = TAU * f / period - 0.95 * i
                k = (0.35 + 0.2 * i)
                wy = -wind * (0.55 + 0.1 * i) - amp * 0.09 * (0.6 + 0.25 * i) * math.sin(ph)
                wz = amp * 0.42 * k * math.sin(ph + 1.1)
                wx = amp * 0.13 * k * math.sin(ph + 0.5)
                pose[f'Checkpoint_{tag}Banner{i + 1}'] = {'rot': rot(f'Checkpoint_{tag}Banner{i + 1}', wx, wy, wz)}
            return pose
        dim_frames, lit_frames = {}, {}
        for f in range(0, 91, 6):
            fr = f if f < 90 else 90
            p = banner_pose('Dim', fr, 90, 0.16, 0.045)
            p['Checkpoint_LitBanner1'] = {'scale': HIDE}
            p['Checkpoint_Flame'] = {'scale': HIDE}
            p['Checkpoint_Gem'] = {'scale': HIDE}
            p['Checkpoint_Lantern'] = {'rot': rot('Checkpoint_Lantern', 0.0, 0.05 * math.sin(TAU * fr / 90 + 0.7), 0.0)}
            dim_frames[fr] = p
        for f in range(0, 61, 4):
            p = banner_pose('Lit', f, 60, 1.0, 0.1)
            p['Checkpoint_DimBanner1'] = {'scale': HIDE}
            fl = math.sin(TAU * f / 20)
            p['Checkpoint_Flame'] = {'scale': (1 - 0.07 * fl, 1 + 0.14 * fl, 1 - 0.07 * fl)}
            p['Checkpoint_Gem'] = {'scale': tuple([1 + 0.1 * math.sin(TAU * f / 60)] * 3)}
            p['Checkpoint_Lantern'] = {'rot': rot('Checkpoint_Lantern', 0.0, 0.1 * math.sin(TAU * f / 60 + 0.7), 0.0)}
            lit_frames[f] = p
        kit.action(arm, 'Dim', dim_frames, loop=False)
        kit.action(arm, 'Lit', lit_frames, loop=False)
        register('Checkpoint', arm, [arm, post_m, dim, lit, lamp_m, flame_m, gem], ['Dim', 'Lit'],
                 'foot of the post at ground centre (stone plinth bottom at y = 0)',
                 'ONE node with both states: play Dim or Lit (always play one; the bind pose shows both banners overlapped). Banner hangs to +X (the travel direction)',
                 extra={'toggles': 'clips hide the unused banner chain / flame / gem by scaling its first bone to 0.001'})
    P.hooks.append(hook)



# ===================================================================================================== ARCH
@builder('Arch')
def build_arch():
    P = Prop('Arch', 'A', ao_dist=0.5, ao_gain=1.0)
    C = (0.0, 0.0, 2.1)
    gold = 'gold'
    for s in (-1, 1):
        xc = 1.9 * s
        sk = 'L' if s < 0 else 'R'
        P.part(f'plinth{sk}', block(f'plinth{sk}', (xc, 0, 0.17), (1.08, 1.14, 0.34)), 'archstone', group='Arch', density=1.0, bevel=(0.055, 2, 30))
        P.part(f'shaft{sk}', block(f'shaft{sk}', (xc, 0, 1.08), (0.8, 0.96, 1.5)), 'archstone', group='Arch', density=1.1, bevel=(0.05, 2, 30))
        P.part(f'capital{sk}', block(f'capital{sk}', (xc, 0, 1.97), (1.0, 1.12, 0.26)), 'archstone', group='Arch', density=0.9, bevel=(0.05, 2, 30))
        for z in (0.4, 1.78):
            P.part(f'band{sk}{z}', block(f'band{sk}{z}', (xc, 0, z), (0.87, 1.03, 0.07)), gold, group='Arch', density=0.8, bevel=(0.018, 2, 30))
        P.part(f'panel{sk}', block(f'panel{sk}', (xc, -0.485, 1.08), (0.52, 0.06, 1.1)), 'archstone', group='Arch', density=0.9, bevel=(0.022, 2, 30))
        for z in (0.72, 1.08, 1.44):
            P.part(f'dia{sk}{z}', block(f'dia{sk}{z}', (xc, -0.52, z), (0.21, 0.045, 0.21), rot=(0, PI / 4, 0)), gold, group='Arch', density=0.7, bevel=(0.009, 1, 30))
        # ivy climbing the outer pillar faces
        rnd = random.Random(90 + (1 if s > 0 else 2))
        for k in range(6):
            side = 1 if (k % 2 == 0) else -1
            lz = 0.35 + k * 0.27 + rnd.random() * 0.12
            lf = leaf_blade('ivy', 0.38, 0.15, curl=0.15, droop=0.3, cols=4, rows=7)
            ix = xc + side * (0.30 + 0.20 * rnd.random())
            transform_verts(lf, Matrix.Translation((ix, -0.55, lz)) @ Matrix.Rotation(rnd.random() * TAU, 4, 'Z') @ Matrix.Rotation(-0.35 - rnd.random() * 0.3, 4, 'Y'))
            P.part(f'ivy{sk}{k}', lf, 'leaf', mat='leaf', group='Arch', density=0.8, ao=False, o0=(ix, -0.55, lz), ang=rnd.random() * TAU)
    key_w = math.radians(23)
    side = (PI - key_w) / 2
    n_side = 4
    edges = [side * k / n_side for k in range(n_side + 1)]
    ang = [(a0, a1) for a0, a1 in zip(edges[:-1], edges[1:])] + [(side, side + key_w)]
    base = side + key_w
    for k in range(n_side):
        ang.append((base + side * k / n_side, base + side * (k + 1) / n_side))
    for k, (a0, a1) in enumerate(ang):
        key = abs((a1 - a0) - key_w) < 1e-6 and a0 > side - 1e-6
        gap = math.radians(0.7)
        rr0, rr1 = (1.46, 2.3) if key else (1.5, 2.3 - (0.03 if k % 2 else 0.0))
        y0, y1 = (-0.61, 0.5) if key else (-0.5 - (0.035 if k % 2 == 0 else 0.0), 0.5)
        P.part(f'vous{k}', wedge(f'vous{k}', C, rr0, rr1, a0 + gap, a1 - gap, y0, y1, subs=(2, 3)), gold if key else 'archstone',
               group='Arch', density=1.0, bevel=(0.035, 2, 30))
        if not key:
            am = (a0 + a1) / 2
            P.part(f'stud{k}', ellipsoid(f'stud{k}', (1.9 * math.cos(am), y0 - 0.005, 2.1 + 1.9 * math.sin(am)), (0.055, 0.03, 0.055), 8, 4),
                   gold, group='Arch', density=0.6)
    for r0, r1 in ((1.5, 1.57), (2.23, 2.3)):
        P.part(f'arcband{r0}', arc_band(f'arcband{r0}', C, r0, r1, -0.545, -0.49, 0.0, PI, 28), gold, group='Arch', density=0.8, bevel=(0.008, 1, 30))
    P.part('keygem', ellipsoid('keygem', (0, -0.625, 3.95), (0.11, 0.05, 0.16), 10, 6), 'keygem', mat='glow', group='Arch_Flame', density=0.8, ao=False)
    P.part('keybezel', torus_ring('keybezel', (0, -0.63, 3.95), 0.15, 0.025, axis='Y', segs=14, minor_segs=5), gold, group='Arch', density=0.7)
    for s in (-1, 1):
        lantern_parts(P, f'arch{s}', origin=(0.95 * s, 0.0, 3.3), scale=1.0, group='Arch_Lan', glow_group='Arch_Flame', lit=True, detail=0.5)

    def hook():
        obj = P.join('Arch', 'Arch')
        flame = P.join('Arch_Flame', 'Arch_Flame')
        lan = P.join('Arch_Lan', 'Arch_Lanterns')
        lan.parent = obj
        flame.parent = obj
        register('Arch', obj, [obj, lan, flame], [], 'ground centre (x = 0, y = 0 depth centre); opening 3.0 m wide x 3.6 m tall (inner radius 1.5 above the 2.1 m springline); 4.4 m overall',
                 'depth 1.0 m (Y, front = -Y toward the camera); keystone gold with a glowing gem; two lanterns hang inside at x = +-0.95; ivy climbs the pillars; the opening is empty (shimmer plate = lead)',
                 extra={'opening': {'width': 3.0, 'height': 3.6, 'springlineHeight': 2.1}})
    P.hooks.append(hook)


# ===================================================================================================== PORTAL FRAME + PLANE
OPEN_W, OPEN_H = 4.5, 4.65


@builder('PortalFrame')
def build_portal():
    P = Prop('PortalFrame', 'A', ao_dist=0.3, ao_gain=1.0)
    hw, hh = OPEN_W / 2, OPEN_H / 2
    path = rect_path(hw, hh, 10, 10)
    prof_w = [(0.07, 0.10), (0.07, -0.07), (0.115, -0.105), (0.165, -0.105), (0.195, -0.07), (0.23, -0.05), (0.265, -0.085), (0.31, -0.135), (0.37, -0.145), (0.40, -0.11), (0.40, 0.10)]
    P.part('wood', sweep_loop('wood', path, prof_w), 'portalwood', group='PortalFrame', density=1.2, bevel=(0.012, 2, 30))
    prof_g = [(0.0, 0.075), (0.0, -0.095), (0.026, -0.128), (0.072, -0.1), (0.072, 0.075)]
    P.part('lip', sweep_loop('lip', path, prof_g), 'gold', group='PortalFrame', density=1.0, bevel=(0.008, 1, 30))
    # corner sunbursts: gold disc, twelve petals, bright stud
    for k, (cx, cz) in enumerate([(sx * (hw + 0.2), sz * (hh + 0.2)) for sx in (-1, 1) for sz in (-1, 1)]):
        P.part(f'ros{k}', block(f'ros{k}', (cx, -0.075, cz), (0.44, 0.27, 0.44)), 'portalwood', group='PortalFrame', density=0.8, bevel=(0.045, 2, 30))
        P.part(f'rosd{k}', ellipsoid(f'rosd{k}', (cx, -0.215, cz), (0.10, 0.05, 0.10), 12, 6), 'gold', group='PortalFrame', density=0.7)
        for j in range(12):
            a = TAU * j / 12 + PI / 12
            px, pz = cx + 0.175 * math.cos(a), cz + 0.175 * math.sin(a)
            petal = ellipsoid(f'rosp{k}_{j}', (0, 0, 0), (0.048, 0.028, 0.085), 8, 5)
            transform_verts(petal, Matrix.Translation((px, -0.215, pz)) @ Matrix.Rotation(-a, 4, 'Y'))
            P.part(f'rosp{k}_{j}', petal, 'gold', group='PortalFrame', density=0.5)
        P.part(f'rosring{k}', torus_ring(f'rosring{k}', (cx, -0.215, cz), 0.26, 0.018, axis='Y', segs=20, minor_segs=5), 'gold', group='PortalFrame', density=0.7)
        P.part(f'stud{k}', ellipsoid(f'stud{k}', (cx, -0.245, cz), (0.07, 0.045, 0.07), 10, 6), 'gold', group='PortalFrame', density=0.6)
    for j, (cx, cz) in enumerate(((0, hh + 0.3), (0, -hh - 0.3), (hw + 0.3, 0), (-hw - 0.3, 0))):
        P.part(f'mid{j}', ellipsoid(f'mid{j}', (cx, -0.15, cz), (0.05, 0.03, 0.05), 8, 4), 'gold', group='PortalFrame', density=0.5)
    # stepped crest instead of a hanging ring
    top = hh + 0.4
    P.part('crest0', block('crest0', (0, -0.02, top + 0.12), (0.72, 0.26, 0.30)), 'portalwood', group='PortalFrame', density=0.8, bevel=(0.03, 2, 30))
    P.part('crest1', block('crest1', (0, -0.02, top + 0.36), (0.46, 0.24, 0.20)), 'portalwood', group='PortalFrame', density=0.8, bevel=(0.025, 2, 30))
    P.part('crestgem', ellipsoid('crestgem', (0, -0.10, top + 0.38), (0.09, 0.04, 0.12), 10, 6), 'keygem', mat='glow', group='PortalFrame_Glow', density=0.7, ao=False)
    P.part('crestfin', ellipsoid('crestfin', (0, -0.02, top + 0.55), (0.07, 0.06, 0.09), 10, 6), 'gold', group='PortalFrame', density=0.6)
    # draped cords from the crest ending in tassels
    for sx in (-1, 1):
        a = (sx * 0.30, 0.0, top + 0.10)
        end = (sx * 1.45, 0.0, top - 0.42)
        mid = (sx * 0.95, 0.0, (a[2] + end[2]) / 2 + 0.10)
        P.part(f'cord{sx}', tube(f'cord{sx}', [a, mid, end], 0.03, res=6, n=4), 'rope', group='PortalFrame', density=0.8, axis=2)
        P.part(f'knot{sx}', ellipsoid(f'knot{sx}', a, (0.06, 0.05, 0.06), 8, 5), 'gold', group='PortalFrame', density=0.6)
        P.part(f'bead{sx}', ellipsoid(f'bead{sx}', end, (0.05, 0.045, 0.05), 8, 5), 'gold', group='PortalFrame', density=0.6)
        P.part(f'tassel{sx}', lathe(f'tassel{sx}', [(0.0, end[2]), (0.05, end[2] - 0.015), (0.058, end[2] - 0.06), (0.075, end[2] - 0.17), (0.055, end[2] - 0.185), (0.0, end[2] - 0.185)],
                                    12, center=(end[0], end[1], 0)), 'tassel', group='PortalFrame', density=0.8)

    def hook():
        obj = P.join('PortalFrame', 'PortalFrame')
        glow = P.join('PortalFrame_Glow', 'PortalFrame_Glow')
        glow.parent = obj
        hw_, hh_ = OPEN_W / 2, OPEN_H / 2
        quad = mk('PortalPlane', [(-hw_, 0.02, -hh_), (hw_, 0.02, -hh_), (hw_, 0.02, hh_), (-hw_, 0.02, hh_)], [(0, 1, 2, 3)])
        quad.data.uv_layers.new(name='UVMap')
        uv = quad.data.uv_layers['UVMap'].data
        for loop, vi in zip(quad.data.loops, (0, 1, 2, 3)):
            uv[loop.index].uv = [(0, 1), (1, 1), (1, 0), (0, 0)][vi]
        bm = bmesh.new()
        bm.from_mesh(quad.data)
        bm.faces.ensure_lookup_table()
        if bm.faces[0].normal.y > 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(quad.data)
        bm.free()
        quad.data.materials.clear()
        quad.data.materials.append(portal_cream())
        me = quad.data
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        register('PortalFrame', obj, [obj, glow], [], 'centre of the opening (x = 0, y = 0, z = 0); inner opening 4.5 m wide x 4.65 m tall, empty',
                 'frame sides 0.4 m + thin gold moulding; depth -0.145 (front, -Y) .. +0.10; corner sunbursts, stepped crest with a glowing gem, draped cords ending in tassels',
                 extra={'opening': {'width': OPEN_W, 'height': OPEN_H}, 'frameOuter': {'width': 5.3, 'height': 5.45}, 'crestHeight': round(top + 0.64, 2)})
        register('PortalPlane', quad, [quad], [], 'centre of the quad (same origin as PortalFrame); 4.5 x 4.65 m, y = +0.02 (just behind the gold lip)',
                 'UV 0..1 in the three.js PlaneGeometry convention (bottom-left uv (0,0), top-right (1,1)); cream "unlit-looking" material, replace it with the painting texture')
    P.hooks.append(hook)


# ===================================================================================================== PEDESTAL
@builder('Pedestal')
def build_pedestal():
    P = Prop('Pedestal', 'A', ao_dist=0.3, ao_gain=1.0)
    P.part('base', block('base', (0, 0, 0.11), (0.92, 0.92, 0.22)), 'stone', group='Pedestal', density=0.9, bevel=(0.045, 2, 30))
    P.part('step', block('step', (0, 0, 0.29), (0.70, 0.70, 0.14)), 'stone', group='Pedestal', density=0.9, bevel=(0.035, 2, 30))
    sh_pts = [(0.31, 0.36), (0.275, 0.44), (0.24, 0.65), (0.215, 0.9), (0.205, 0.98), (0.26, 1.03), (0.3, 1.06)]
    P.part('shaft', lathe('shaft', catmull(sh_pts, 2), 8, phase=PI / 8, wobble=lambda th, z: 1.0 + 0.030 * math.cos(8 * th) * (0.44 < z < 0.98)), 'stone',
           group='Pedestal', density=1.1, bevel=(0.012, 1, 35))
    P.part('dish', lathe('dish', [(0.2, 1.05), (0.34, 1.07), (0.385, 1.115), (0.37, 1.16), (0.3, 1.155), (0.0, 1.135)], 16), 'stone',
           group='Pedestal', density=1.0, bevel=(0.012, 1, 35))
    # carved leaf collar under the dish
    for k in range(8):
        th = PI / 8 + TAU * k / 8
        petal = ellipsoid('collar', (0, 0, 0), (0.055, 0.03, 0.09), 8, 5)
        transform_verts(petal, Matrix.Translation((0.30 * math.cos(th), 0.30 * math.sin(th), 1.06)) @ Matrix.Rotation(-th, 4, 'Z') @ Matrix.Rotation(0.5, 4, 'Y'))
        P.part(f'petal{k}', petal, 'sprout', mat='leaf', group='Pedestal', density=0.5, leaf=True)
    r_at = lambda z: next((r for (r, zz) in catmull(sh_pts, 8) if zz >= z), 0.2)
    for z in (0.5, 0.93):
        ring = torus_ring(f'ring{z}', (0, 0, z), r_at(z) + 0.005, 0.024, axis='Z', segs=8, minor_segs=6)
        transform_verts(ring, Matrix.Rotation(PI / 8, 4, 'Z'))
        P.part(f'ring{z}', ring, 'gold', group='Pedestal', density=0.7)
    for (c_, sz, rot) in (((0, -0.47, 0.11), (0.15, 0.03, 0.15), (0, PI / 4, 0)), ((0, -0.2, 0.72), (0.12, 0.03, 0.12), (0, PI / 4, 0))):
        P.part(f'inlay{c_[2]}', block(f'inlay{c_[2]}', c_, sz, rot=rot), 'gold', group='Pedestal', density=0.6, bevel=(0.008, 1, 30))
    P.part('collar', lathe('collar', [(0.13, 1.14), (0.165, 1.165), (0.15, 1.2), (0.12, 1.215)], 12), 'gold', group='Pedestal', density=0.7)
    P.part('pod', lathe('pod', [(0.0, 1.205), (0.1, 1.21), (0.172, 1.265), (0.195, 1.35), (0.165, 1.46), (0.1, 1.56), (0.05, 1.615), (0.0, 1.645)], 16,
                        wobble=lambda th, z: 1.0 + 0.09 * math.cos(8 * th)), 'pod', mat='glow', group='Pedestal_Pod', density=1.2, ao=False)
    for k in range(8):
        th = PI / 8 + TAU * k / 8
        rb = [((r * 0.91 + 0.006) * math.cos(th), (r * 0.91 + 0.006) * math.sin(th), z) for r, z in [(0.1, 1.212), (0.172, 1.265), (0.195, 1.35), (0.165, 1.46), (0.1, 1.56), (0.05, 1.615)]]
        P.part(f'rib{k}', tube(f'rib{k}', rb, 0.0075, res=5, n=2, cap=False), 'gold', group='Pedestal_Pod', density=0.6)
    P.part('fin', ellipsoid('fin', (0, 0, 1.655), (0.026, 0.026, 0.032), 8, 4), 'gold', group='Pedestal_Pod', density=0.5)

    def hook():
        obj = P.join('Pedestal', 'Pedestal')
        pod = P.join('Pedestal_Pod', 'Pedestal_Pod')
        pod.parent = obj
        register('Pedestal', obj, [obj, pod], [], 'ground centre', 'stepped plinth, fluted octagonal shaft, gold bands, carved leaf collar, lobed glowing pod lantern on top; pod top 1.69 m')
    P.hooks.append(hook)


# ===================================================================================================== PLANK WOOD
@builder('PlankWood')
def build_plank():
    P = Prop('PlankWood', 'A', ao_dist=0.25, ao_gain=1.0)
    depth = 2.0
    tones = ['#96683c', '#8a5f36', '#a17444', '#8f6538']
    tops = [0.0, -0.012, -0.005, -0.016]
    for k in range(4):
        x0 = -0.5 + 0.25 * k + 0.125
        P.part(f'plank{k}', block(f'plank{k}', (x0, 0, tops[k] - 0.1), (0.25, depth, 0.2)), 'plank', group='PlankWood', density=1.2,
               bevel=(0.014, 2, 30), tone=tones[k], gx=x0)
        for sy in (-1, 1):
            P.part(f'nail{k}_{sy}', ellipsoid(f'nail{k}_{sy}', (x0, sy * 0.82, tops[k] + 0.002), (0.026, 0.026, 0.014), 8, 4), 'nail',
                   group='PlankWood', density=0.5)
    for sy in (-1, 1):
        P.part(f'beam{sy}', block(f'beam{sy}', (0, sy * 0.72, -0.37), (1.0, 0.34, 0.34)), 'plank', group='PlankWood', density=1.0,
               bevel=(0.03, 2, 30), tone='#8a5a36', dark='#4a2c1c', weather=0.15)
    for dx in (-0.045, 0.0, 0.045):
        P.part(f'rope{dx}', torus_ring(f'rope{dx}', (dx, -0.72, -0.37), 0.2, 0.034, axis='X', segs=18, minor_segs=6), 'rope',
               group='PlankWood', density=0.7, axis=0)
    P.part('knot', ellipsoid('knot', (0.0, -0.935, -0.37), (0.06, 0.04, 0.055), 8, 5), 'rope', group='PlankWood', density=0.6, axis=0)
    for sx in (-1, 1):
        P.part(f'tail{sx}', tube(f'tail{sx}', [(sx * 0.02, -0.945, -0.4), (sx * 0.045, -0.95, -0.48), (sx * 0.07, -0.945, -0.56)], lambda t: 0.017 * (1 - t * 0.3), res=5, n=2),
               'rope', group='PlankWood', density=0.6, axis=1)

    def hook():
        obj = P.join('PlankWood', 'PlankWood')
        register('PlankWood', obj, [obj], [], 'top centre of the slab (y = 0 is the walking surface); X tiles every 1.0 m',
                 'four planks over two lashed stringers; flat left/right faces at x = +-0.5; depth 2.0 m (Y) can be scaled; thickness 0.6 m')
    P.hooks.append(hook)



# ===================================================================================================== export + manifest + main
def game_bounds(objs):
    """Rest-pose bounds of all meshes, in game axes (x, y = Blender z, z = -Blender y)."""
    bpy.context.view_layer.update()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != 'MESH':
            continue
        mw = o.matrix_world
        co = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        m = np.array(mw)
        w = co @ m[:3, :3].T + m[:3, 3]
        q = np.stack([w[:, 0], w[:, 2], -w[:, 1]], axis=1)
        lo = Vector(np.minimum(np.array(lo), q.min(0)))
        hi = Vector(np.maximum(np.array(hi), q.max(0)))
    return lo, hi


ORDER = ['Shard', 'MemoryOrb', 'Spring', 'Checkpoint', 'Arch', 'ThornsA', 'ThornsB', 'ThornsC', 'Lantern', 'PortalFrame', 'PortalPlane', 'Pedestal', 'PlankWood']


def export_all(only, out_name):
    names = [n for n in ORDER if n in BUILT and (only is None or n in only)]
    all_objs = []
    for n in names:
        all_objs += BUILT[n]['objs']
    scene = bpy.context.scene
    scene.frame_set(0)
    path = os.path.join(kit.OUT, out_name)
    os.makedirs(kit.OUT, exist_ok=True)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in all_objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_yup=True, export_cameras=False,
        export_lights=False, export_extras=True, export_vertex_color='NONE', export_materials='EXPORT',
        export_image_format='WEBP', export_image_quality=int(os.environ.get('PROPS_WEBP', '86')),
        export_texcoords=True, export_normals=True, export_skins=True, export_force_sampling=True,
        export_optimize_animation_size=False, export_rest_position_armature=True)
    size = os.path.getsize(path)
    manifest = {}
    total = 0
    for n in names:
        p = BUILT[n]
        lo, hi = game_bounds(p['size_objs'] or p['objs'])
        tris = stats(p['objs'])
        total += tris
        manifest[n] = {'width': round(hi.x - lo.x, 3), 'height': round(hi.y - lo.y, 3), 'depth': round(hi.z - lo.z, 3),
                       'bounds': {'min': [round(float(c), 3) for c in lo], 'max': [round(float(c), 3) for c in hi]},
                       'pivot': p['pivot'], 'clips': p['clips'], 'tris': tris}
        if p['notes']:
            manifest[n]['notes'] = p['notes']
        manifest[n].update(p['extra'])
        kids = [o.name for o in p['objs'] if o is not p['root'] and o.type != 'ARMATURE']
        if kids:
            manifest[n]['nodes'] = kids
        if p['root'].type == 'ARMATURE':
            manifest[n]['bones'] = [b.name for b in p['root'].data.bones]
    print('EXPORTED', path, size, 'bytes, tris', total)
    for n, m in manifest.items():
        print(' ', n, m['width'], m['height'], m['depth'], 'tris', m['tris'], m['clips'])
    if only is None:
        manifest['_file'] = {'tris': total, 'bytes': size, 'atlases': {a: {'size': ATLAS, 'maps': ['baseColor(+alpha)', 'normal', 'ORM(half)', 'emissive(half)']} for a in IMGS}}
        with open(os.path.join(kit.OUT, 'props.json'), 'w') as fh:
            json.dump(manifest, fh, indent=1)
            fh.write('\n')
    return path


def main():
    kit.reset()
    only = BUILD_ARGS.get('only')
    only = set(only.split(',')) if only else None
    if only and 'PortalFrame' in only:
        only.add('PortalPlane')
    for name in ORDER:
        if (only is None or name in only) and name in BUILDERS:
            BUILDERS[name]()
    tick('geometry built: %d parts' % len(PARTS))
    for p in PARTS:
        finish_part(p)
    tick('parts finished')
    atlases = sorted({p.atlas for p in PARTS})
    for a in atlases:
        unwrap_atlas(a)
    if DO_AO:
        for prop in PROPS.values():
            ao_bake_prop(prop)
        tick('AO baked')
    for a in atlases:
        compose_atlas(a)
        make_images(a)
    assign_materials()
    bpy.context.scene.render.engine = 'BLENDER_EEVEE_NEXT'
    for prop in PROPS.values():
        for hook in prop.hooks:
            hook()
    tick('assembled')
    export_all(only, BUILD_ARGS.get('out', 'props.glb'))
    tick('done')
main()
