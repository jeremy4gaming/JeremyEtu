"""Level props for Journey Next "Echos": ONE glTF with thirteen top-level prop nodes + a JSON manifest.

Run (Client project root):
    ~/Applications/BlenderLTS/Blender.app/Contents/MacOS/Blender --background --python tools/blender/props.py
    ... --python tools/blender/props.py -- --only Spring,Arch --out props_test.glb     (subset, scratch file)

Output: wwwroot/models/journey-next/props.glb and props.json (name -> size / pivot / clips / meshes).

ORIGINAL DESIGN NOTES (everything below is invented for this game, nothing is copied from another franchise):
  * Shard        faceted amber gem split at the waist by a glowing "core belt" (two halves + emissive hex disc).
  * MemoryOrb    a plump pointed seed (ogive profile, one raised seam ridge): glassy translucent shell around a
                 stronger mint core, three tiny motes on tilted orbits (empties), pulse + orbit clip.
  * Spring       mushroom-shaped trampoline sitting on a wooden stump wrapped in a gold coil spring, leaf petals
                 at the foot, coral cap with cream spots and creamy rolled rim, ochre gills underneath.
  * Checkpoint   carved totem post on a stone plinth, teal hip roof, gold bands, left arm with a hanging lantern,
                 right rod with a swallow-tail banner on a 5-bone cloth chain. ONE node holds BOTH states: two
                 banners (sage / gold) and the glow parts (flame, gem) are toggled by bone scale in the clips
                 `Dim` / `Lit` (the unused chain collapses to a point on the rod).
  * Arch         goal gate: nine voussoirs (gold keystone with a glowing gem), carved pillars with gold inlays,
                 gold arc bands, two hanging lanterns. Opening 3.0 wide x 3.6 tall, 4.4 m overall.
  * Thorns A/B/C three coral crystal thorn clusters, leaning outward over a dark crust, glowing tips.
  * Lantern      cord + gold caps + bowed cage + two-layer flame (also reused by Arch and Checkpoint).
  * PortalFrame  carved dark wood frame swept (mitred) from a stepped profile + gold lip, corner rosettes with
                 gold studs, V cords and a gold hanging ring.  PortalPlane = UV quad (three.js PlaneGeometry
                 convention: bottom-left uv (0,0), top-right (1,1)).
  * Pedestal     stepped plinth, octagonal shaft with gold bands, dish and a lobed glowing pod lantern.
  * PlankWood    tileable (flat left/right faces) 1 m slab of four planks over two lashed stringers.

Pipeline per prop: geometry (bmesh/primitives + bevel) -> flat/auto-smooth -> painted vertex colours (Col) ->
baked ambient occlusion (kit.bake_ao) -> object-level animation or armature -> shared materials -> one GLB.
Deterministic: fixed seeds, no external files.
"""
import sys
import os
import math
import json
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, Quaternion
import kit
from kit import srgb, bake_ao, apply_modifiers, stats

PI = math.pi
TAU = 2 * math.pi
FPS = 30
BUILD_ARGS = {}
if '--' in sys.argv:
    a = sys.argv[sys.argv.index('--') + 1:]
    i = 0
    while i < len(a):
        if a[i].startswith('--'):
            BUILD_ARGS[a[i][2:]] = a[i + 1] if i + 1 < len(a) and not a[i + 1].startswith('--') else True
            i += 2 if (i + 1 < len(a) and not a[i + 1].startswith('--')) else 1
        else:
            i += 1

# --------------------------------------------------------------------------------------------------------------
# Colour helpers (all authored in sRGB, converted to linear when written)
# --------------------------------------------------------------------------------------------------------------


def hx(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def mixc(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def ramp(stops, t):
    """stops: [(t, '#hex'), ...] ascending t -> sRGB tuple."""
    if t <= stops[0][0]:
        return hx(stops[0][1])
    for (t0, c0), (t1, c1) in zip(stops[:-1], stops[1:]):
        if t <= t1:
            return mixc(hx(c0), hx(c1), (t - t0) / max(1e-9, t1 - t0))
    return hx(stops[-1][1])


def scale_c(c, k):
    return tuple(min(1.0, max(0.0, x * k)) for x in c)


def lin(c):
    f = lambda x: x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    return (f(c[0]), f(c[1]), f(c[2]), 1.0)


def hash01(*vals):
    """Tiny deterministic hash -> [0,1)."""
    h = 2166136261
    for v in vals:
        h = ((h ^ (int(v * 1000) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    h ^= h >> 15
    h = (h * 2246822519) & 0xFFFFFFFF
    h ^= h >> 13
    return (h & 0xFFFF) / 65536.0


def vnoise(x, seed=0):
    """1D smooth value noise in [0,1]."""
    i = math.floor(x)
    f = x - i
    f = f * f * (3 - 2 * f)
    return hash01(i, seed) * (1 - f) + hash01(i + 1, seed) * f


# --------------------------------------------------------------------------------------------------------------
# Materials (shared across the whole file)
# --------------------------------------------------------------------------------------------------------------
_MATS = {}


def M(name):
    """Named shared material. vertex colours multiply the base colour (COLOR_0)."""
    if name in _MATS:
        return _MATS[name]
    spec = {
        'Matte': dict(rough=0.82),
        'Satin': dict(rough=0.55),
        'Gloss': dict(rough=0.28),
        'Cloth': dict(rough=0.9, double=True),
        'ClothLit': dict(rough=0.8, double=True, emissive='#ffb43a', strength=0.55),
        'GemAmber': dict(rough=0.16, emissive='#ff8a10', strength=0.55),
        'GlowCore': dict(rough=0.4, emissive='#ffa820', strength=1.6),
        'GlowMint': dict(rough=0.3, emissive='#3dffa6', strength=2.3),
        'OrbShell': dict(rough=0.1, emissive='#a6ffd8', strength=1.5, alpha=0.42, double=True),
        'OrbRidge': dict(rough=0.25, emissive='#e8fff2', strength=1.4),
        'GlowFlame': dict(rough=0.5, emissive='#ffb347', strength=3.0),
        'GlowFlameCore': dict(rough=0.5, emissive='#fff0b8', strength=4.0),
        'GlowCoral': dict(rough=0.3, emissive='#ff6040', strength=2.2),
        'GlowGold': dict(rough=0.25, emissive='#ffc84a', strength=1.5),
        'GlowPod': dict(rough=0.3, emissive='#ffab40', strength=1.7),
        'PortalCream': dict(rough=1.0, color='#fff1d0', emissive='#fff1d0', strength=0.9, vc=False, double=True),
    }[name]
    mat = kit.material(name, spec.get('color', '#ffffff'), spec['rough'], 0.0, spec.get('emissive'),
                       spec.get('strength', 0.0), vertex_colors=spec.get('vc', True))
    if 'alpha' in spec:
        mat.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = spec['alpha']
        mat.blend_method = 'BLEND'
        try:
            mat.surface_render_method = 'BLENDED'
        except Exception:
            pass
    mat.use_backface_culling = not spec.get('double', False)
    _MATS[name] = mat
    return mat


# --------------------------------------------------------------------------------------------------------------
# Geometry helpers
# --------------------------------------------------------------------------------------------------------------


def link(obj):
    if obj.name not in bpy.context.collection.objects:
        bpy.context.collection.objects.link(obj)
    return obj


def mk(name, verts, faces, mat=None, matidx=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    link(obj)
    if mat is not None:
        mats = mat if isinstance(mat, (list, tuple)) else [mat]
        for m in mats:
            obj.data.materials.append(m)
    if matidx is not None:
        for p, mi in zip(obj.data.polygons, matidx):
            p.material_index = mi
    return obj


def fix_normals(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def shade(obj, angle=None):
    """angle None -> flat; otherwise smooth with sharp edges above `angle` degrees."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    lim = math.radians(angle) if angle is not None else None
    for e in bm.edges:
        e.smooth = True
        if lim is None:
            e.smooth = False
        elif len(e.link_faces) == 2 and e.calc_face_angle(0.0) > lim:
            e.smooth = False
    for f in bm.faces:
        f.smooth = angle is not None
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def bevel(obj, width=0.02, seg=2, angle=35, shade_angle=40):
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = seg
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(angle)
    apply_modifiers(obj)
    return shade(obj, shade_angle) if shade_angle is not None else obj


def subsurf(obj, level=1, shade_angle=60):
    mod = obj.modifiers.new('Subsurf', 'SUBSURF')
    mod.levels = level
    mod.render_levels = level
    apply_modifiers(obj)
    return shade(obj, shade_angle)


def transform_verts(obj, matrix):
    obj.data.transform(matrix)
    obj.data.update()
    return obj


def block(name, c, size, mat, bw=0.03, seg=2, rot=(0, 0, 0), shade_angle=40):
    """Bevelled box centred at c (world coords, identity object transform)."""
    hx_, hy_, hz_ = size[0] / 2, size[1] / 2, size[2] / 2
    v = [(-hx_, -hy_, -hz_), (hx_, -hy_, -hz_), (hx_, hy_, -hz_), (-hx_, hy_, -hz_),
         (-hx_, -hy_, hz_), (hx_, -hy_, hz_), (hx_, hy_, hz_), (-hx_, hy_, hz_)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    obj = mk(name, v, f, mat)
    fix_normals(obj)
    m = Matrix.Translation(c) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    transform_verts(obj, m)
    if bw:
        bevel(obj, bw, seg, shade_angle=shade_angle)
    else:
        shade(obj, shade_angle)
    return obj


def catmull(pts, n=4):
    """Catmull-Rom through 2D/3D points (list of tuples), n samples per segment, endpoints kept."""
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


def lathe(name, profile, segs, mat, phase=0.0, wobble=None, cap_bottom=False, cap_top=False, shade_angle=None,
          matidx_fn=None, center=(0, 0, 0), lean=None):
    """Surface of revolution around Z. profile: [(r, z)] bottom->top. wobble(theta, z) multiplies r.
    lean(z) -> (dx, dy) offsets the axis (bent seeds / thorns). matidx_fn(i_ring) -> material index of the band."""
    verts, faces, mi = [], [], []
    rings = []
    profile = list(profile)
    # Orientation: the profile polygon closed against the axis must run counter-clockwise in (r, z) for outward normals.
    poly = profile + [(0.0, profile[-1][1]), (0.0, profile[0][1])]
    area = sum(poly[k][0] * poly[(k + 1) % len(poly)][1] - poly[(k + 1) % len(poly)][0] * poly[k][1] for k in range(len(poly)))
    if area < -1e-9:
        profile.reverse()
        if matidx_fn:
            n_b = len(profile) - 1
            _fn = matidx_fn
            matidx_fn = lambda i: _fn(n_b - 1 - i)
    for i, (r, z) in enumerate(profile):
        ox, oy = lean(z) if lean else (0.0, 0.0)
        if r < 1e-7:
            verts.append((center[0] + ox, center[1] + oy, center[2] + z))
            rings.append([len(verts) - 1])
        else:
            ring = []
            for j in range(segs):
                th = phase + TAU * j / segs
                rr = r * (wobble(th, z) if wobble else 1.0)
                verts.append((center[0] + ox + rr * math.cos(th), center[1] + oy + rr * math.sin(th), center[2] + z))
                ring.append(len(verts) - 1)
            rings.append(ring)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        m = matidx_fn(i) if matidx_fn else 0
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
            mi.append(m)
    if cap_bottom and len(rings[0]) > 1:
        faces.append(tuple(reversed(rings[0])))
        mi.append(0)
    if cap_top and len(rings[-1]) > 1:
        faces.append(tuple(rings[-1]))
        mi.append(0)
    obj = mk(name, verts, faces, mat, mi)
    shade(obj, shade_angle)
    return obj


def ellipsoid(name, c, radii, mat, segs=14, rings=8, rot=None, shade_angle=80):
    prof = [(math.sin(PI * k / rings), -math.cos(PI * k / rings)) for k in range(rings + 1)]
    prof[0] = (0.0, -1.0)
    prof[-1] = (0.0, 1.0)
    obj = lathe(name, prof, segs, mat, shade_angle=shade_angle)
    m = Matrix.Translation(c)
    if rot is not None:
        m = m @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    m = m @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    transform_verts(obj, m)
    return obj


def tube(name, pts, radius, mat, taper=None, res=6, cap=True, shade_angle=60, n=3):
    """Round tube along a Catmull-Rom path (parallel-transport frames). radius: float or f(t); taper=(a, b) scales it."""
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
    obj = mk(name, verts, faces, mat)
    return shade(obj, shade_angle)


def torus_ring(name, c, major, minor, mat, axis='Z', segs=24, minor_segs=8, scale=(1, 1, 1)):
    prof = []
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
    obj = mk(name, verts, faces, mat)
    fix_normals(obj)
    rot = {'Z': Matrix.Identity(4), 'X': Matrix.Rotation(PI / 2, 4, 'Y'), 'Y': Matrix.Rotation(PI / 2, 4, 'X')}[axis]
    transform_verts(obj, Matrix.Translation(c) @ rot)
    return shade(obj, 60)


def arc_band(name, c, r0, r1, y0, y1, a0, a1, steps, mat, bw=0.012):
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
        # index in a step: (r0,y0)=0 (r0,y1)=1 (r1,y0)=2 (r1,y1)=3
        faces += [(b + 0, n + 0, n + 1, b + 1), (b + 2, b + 3, n + 3, n + 2), (b + 0, b + 2, n + 2, n + 0), (b + 1, n + 1, n + 3, b + 3)]
    faces.append((0, 1, 3, 2))
    e = steps * 4
    faces.append((e + 0, e + 2, e + 3, e + 1))
    obj = mk(name, verts, faces, mat)
    fix_normals(obj)
    return bevel(obj, bw, 1, angle=50, shade_angle=45) if bw else shade(obj, 45)


def wedge(name, c, r0, r1, a0, a1, y0, y1, mat, bw=0.04, seg=2):
    """Arch stone: annular sector in XZ plane, thickness y0..y1. Flat chord faces, bevelled."""
    v = []
    for y in (y0, y1):
        for r, a in ((r0, a0), (r1, a0), (r1, a1), (r0, a1)):
            v.append((c[0] + r * math.cos(a), y, c[2] + r * math.sin(a)))
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    obj = mk(name, v, f, mat)
    fix_normals(obj)
    return bevel(obj, bw, seg, shade_angle=40)


def sweep_loop(name, path, profile, mat, y_scale=1.0):
    """Sweep a closed profile [(offset, y)] along a closed CCW path [(x, z)] with exact mitres.
    Vertex index = j * N + i (j: profile point, i: path point). Returns obj and (N, M)."""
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
            verts.append((P[i].x + miter[i].x * off, y * y_scale, P[i].y + miter[i].y * off))
    for j in range(m):
        j2 = (j + 1) % m
        for i in range(n):
            i2 = (i + 1) % n
            faces.append((j * n + i, j * n + i2, j2 * n + i2, j2 * n + i))
    obj = mk(name, verts, faces, mat)
    fix_normals(obj)
    return obj, (n, m)


def rect_path(hw, hh, nx, nz):
    """CCW rectangle path in (x, z), corners included, nx/nz subdivisions per side."""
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


def empty(name, loc=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    link(obj)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.location = loc
    if parent is not None:
        obj.parent = parent
    return obj


def join(objs, name):
    for o in objs:
        if 'Col' not in o.data.color_attributes:
            paint_fn(o, lambda p, n, i: (0.8, 0.8, 0.8))
    obj = kit.join(list(objs), name)
    obj.name = name
    obj.data.name = name
    return obj


def set_pivot(obj, pivot):
    """Move the object origin to `pivot` (world) keeping the geometry where it is."""
    pivot = Vector(pivot)
    obj.data.transform(Matrix.Translation(-pivot))
    obj.data.update()
    obj.location = pivot
    return obj


def parent_to(obj, parent):
    """Parent keeping world transform (parent has identity or known world matrix)."""
    bpy.context.view_layer.update()
    mw = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_parent_inverse = parent.matrix_world.inverted()
    obj.matrix_world = mw
    return obj


# --------------------------------------------------------------------------------------------------------------
# Painting
# --------------------------------------------------------------------------------------------------------------


def paint_fn(obj, fn):
    """Write vertex colours: fn(world_pos, normal, index) -> sRGB tuple (0..1)."""
    mesh = obj.data
    attr = mesh.color_attributes.get('Col') or mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    mw = obj.matrix_world
    for i, v in enumerate(mesh.vertices):
        c = fn(mw @ v.co, v.normal.copy(), i)
        attr.data[i].color = lin(c)
    mesh.color_attributes.active_color = attr
    return obj


def paint_grad(obj, stops, axis=2, lo=None, hi=None):
    vals = [v.co[axis] for v in obj.data.vertices]
    lo = min(vals) if lo is None else lo
    hi = max(vals) if hi is None else hi
    return paint_fn(obj, lambda p, n, i: ramp(stops, (p[axis] - lo) / max(1e-6, hi - lo)))


def tweak(obj, fn):
    """Multiply/modify existing vertex colours: fn(world_pos, normal, index, linear_rgb) -> linear rgb."""
    mesh = obj.data
    attr = mesh.color_attributes['Col']
    mw = obj.matrix_world
    for i, v in enumerate(mesh.vertices):
        r, g, b, a = attr.data[i].color
        nr, ng, nb = fn(mw @ v.co, v.normal.copy(), i, (r, g, b))
        attr.data[i].color = (nr, ng, nb, 1.0)
    return obj


def ao(parts, rays=24, distance=0.5, strength=0.65, smooth=1):
    bpy.context.view_layer.update()
    for o in parts:
        if 'Col' not in o.data.color_attributes:
            paint_fn(o, lambda p, n, i: (0.8, 0.8, 0.8))
    bake_ao(parts, rays=rays, distance=distance, strength=strength, smooth=smooth)


# --------------------------------------------------------------------------------------------------------------
# Animation helpers (object-level clips; armature clips use kit.action)
# --------------------------------------------------------------------------------------------------------------


def obj_action(obj, name, frames, loop=True, interp='BEZIER', cyclic=True):
    """frames: {frame: {'loc':(x,y,z)?, 'rot':(x,y,z)?, 'scale':(x,y,z)?}}. Unspecified channels keep the rest value.
    Looping: first key duplicated one step after the last. Stashed on an NLA track so the exporter keeps it."""
    rest = {'loc': tuple(obj.location), 'rot': tuple(obj.rotation_euler), 'scale': tuple(obj.scale)}
    obj.rotation_mode = 'XYZ'
    # interp: one mode for all channels, or {'rotation_euler': 'LINEAR', ...}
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


# --------------------------------------------------------------------------------------------------------------
# Registry of built props
# --------------------------------------------------------------------------------------------------------------
PROPS = {}


def register(name, root, objs, clips=(), pivot='', notes='', size_objs=None, extra=None):
    PROPS[name] = dict(root=root, objs=list(objs), clips=list(clips), pivot=pivot, notes=notes, size_objs=list(size_objs) if size_objs else None, extra=extra or {})


def subtree(root):
    out = [root]
    for c in root.children_recursive:
        out.append(c)
    return out


# ==============================================================================================================
# 1. Shard
# ==============================================================================================================


def gem_half(name, sign, g, radii, zs, apex, mat):
    """Hexagonal gem half. radii=(r0, r1, r2) at heights zs=(z0, z1, z2) above the gap edge; sign=+1 crown, -1 pavilion."""
    ring = lambda r, z, off: [(r * math.cos(off + TAU * k / 6), r * math.sin(off + TAU * k / 6), sign * z) for k in range(6)]
    v = ring(radii[0], zs[0], 0) + ring(radii[1], zs[1], PI / 6) + ring(radii[2], zs[2], 0) + [(0, 0, sign * apex)]
    A = lambda i: i % 6
    B = lambda i: 6 + i % 6
    C = lambda i: 12 + i % 6
    f = [tuple(A(i) for i in range(6))]
    for i in range(6):
        f.append((A(i), A(i + 1), B(i)))
        f.append((B(i - 1), A(i), B(i)))
        f.append((B(i), B(i + 1), C(i + 1)))
        f.append((C(i), C(i + 1), B(i)))
        f.append((C(i), C(i + 1), 18))
    obj = mk(name, v, f, mat)
    fix_normals(obj)
    return obj


def build_shard():
    root = empty('Shard')
    g = 0.016
    mat, core_mat = M('GemAmber'), M('GlowCore')
    crown = gem_half('Shard_Crown', +1, g, (0.092, 0.118, 0.07), (g, g + 0.055, g + 0.118), 0.20, mat)
    pav = gem_half('Shard_Pavilion', -1, g, (0.092, 0.112, 0.066), (g, g + 0.06, g + 0.13), 0.20, mat)
    ang = lambda p: (math.atan2(p.y, p.x) % (PI / 3)) / (PI / 3)
    facet = lambda p: 1.0 + 0.13 * (1.0 - abs(ang(p) - 0.5) * 2.0)
    for o, sign in ((crown, 1), (pav, -1)):
        bevel(o, 0.0065, 1, angle=15, shade_angle=None)
        if sign > 0:
            paint_fn(o, lambda p, n, i: scale_c(ramp([(0.0, '#f18b17'), (0.4, '#ffb92f'), (0.75, '#ffd860'), (1.0, '#fff3b0')], (p.z - g) / (0.2 - g)), facet(p)))
        else:
            paint_fn(o, lambda p, n, i: scale_c(ramp([(0.0, '#bf4f15'), (0.45, '#ee8420'), (0.8, '#ffb73a'), (1.0, '#ffc54a')], (-p.z - g) / (0.2 - g) * -1 + 1), facet(p)))
    core = lathe('Shard_Core', [(0.1, -g - 0.002), (0.1, g + 0.002)], 6, core_mat, cap_bottom=True, cap_top=True, shade_angle=None)
    bevel(core, 0.004, 1, angle=30, shade_angle=None)
    paint_fn(core, lambda p, n, i: hx('#ffc247'))
    gem = join([crown, pav, core], 'Shard_Gem')
    gem.parent = root
    frames = {}
    for f in (0, 15, 30, 45, 60):
        frames[f] = {'rot': (0, 0, TAU * f / 60), 'loc': (0, 0, 0.012 * (math.cos(TAU * f / 60) - 1.0))}  # bob 0 .. -0.024, rest pose = frame 0
    obj_action(gem, 'Spin', frames, loop=False, interp={'rotation_euler': 'LINEAR', 'location': 'BEZIER', 'scale': 'LINEAR'})
    register('Shard', root, [root, gem], ['Spin'], 'centre of the gem (gap between crown and pavilion)')


# ==============================================================================================================
# 2. MemoryOrb
# ==============================================================================================================
SEED = [(0, -0.30), (0.075, -0.292), (0.15, -0.262), (0.205, -0.205), (0.232, -0.12), (0.236, -0.03), (0.215, 0.07), (0.17, 0.16),
        (0.118, 0.235), (0.062, 0.29), (0.02, 0.325), (0, 0.345)]


def seed_profile(k=1.0, n=3):
    pts = catmull([(r * k, z * k) for r, z in SEED], n)
    pts[0] = (0.0, pts[0][1])
    pts[-1] = (0.0, pts[-1][1])
    return pts


def seed_lean(z):
    return (0.9 * max(0.0, z - 0.12) ** 2 * 1.1, 0.0)


def build_orb():
    root = empty('MemoryOrb')
    pulse = empty('MemoryOrb_Pulse', parent=root)
    prof = seed_profile(1.0, 2)
    shell = lathe('MemoryOrb_Shell', prof, 22, M('OrbShell'), shade_angle=85, lean=seed_lean)
    core = lathe('MemoryOrb_Core', seed_profile(0.76, 2), 16, M('GlowMint'), shade_angle=85, lean=lambda z: seed_lean(z / 0.76 * 1.0))
    # raised seam ridge on the camera side (-Y)
    rp = [(0.0, prof[0][1])] + [(r + 0.006, z) for r, z in prof[1:-1:2]] + [(0.0, prof[-1][1])]
    rp = [(seed_lean(z)[0], -r, z) for r, z in rp]
    ridge = tube('MemoryOrb_Ridge', rp, 0.0085, M('OrbRidge'), res=5, n=1)
    shell = join([shell, ridge], 'MemoryOrb_Shell')
    paint_fn(core, lambda p, n, i: ramp([(0.0, '#28b878'), (0.5, '#4fd99d'), (1.0, '#8cf0c4')], (p.z + 0.23) / 0.5))
    # shell tinted from mint (bottom) to near white (top); ridge stays warm white
    def shell_col(p, n, i):
        return ramp([(0.0, '#7ee0b8'), (0.5, '#b9f6dc'), (1.0, '#e8fff5')], (p.z + 0.30) / 0.64)
    paint_fn(shell, shell_col)
    for o in (shell, core):
        o.parent = pulse
    KEYS = (0, 11, 22, 34, 45, 56, 67, 79, 90)
    pulse_frames = {f: {'scale': (1 + sinus(f, 45, 0.055),) * 3} for f in KEYS}
    obj_action(pulse, 'Orbit', pulse_frames, loop=False)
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
        mote = ellipsoid(f'MemoryOrb_Mote{k + 1}', (0, 0, 0), (0.04, 0.04, 0.04), M('GlowMint'), segs=10, rings=6)
        paint_fn(mote, lambda p, n, i: hx('#b8ffe2'))
        mote.parent = spin
        mote.location = (radii[k] * math.cos(phases[k]), radii[k] * math.sin(phases[k]), heights[k])
        frames = {0: {'rot': (0, 0, 0)}, 90: {'rot': (0, 0, dirs[k] * TAU)}}
        obj_action(spin, 'Orbit', frames, loop=False, interp='LINEAR')
        mf = {f: {'scale': (1 + sinus(f, 45, 0.28, phases[k]),) * 3, 'loc': tuple(mote.location)} for f in KEYS}
        obj_action(mote, 'Orbit', mf, loop=False)
        objs += [tilt, spin, mote]
    register('MemoryOrb', root, objs, ['Orbit'], 'centre of the seed (z = 0 is the middle of the 0.6 m body)', 'motes orbit out to ~0.5 m radius; width/height/depth below are the seed body only', size_objs=[shell, core])


# ==============================================================================================================
# 3. Lantern parts (shared by Lantern, Arch, Checkpoint) - built at the origin = top of the cord
# ==============================================================================================================
GOLD_STOPS = [(0.0, '#a86a22'), (0.45, '#e0a233'), (0.8, '#f6c850'), (1.0, '#ffe58f')]


def lantern_parts(tag, detail=1.0):
    """Returns (metal_parts, flame_parts). Local frame: cord top at the origin, hangs down to z = -0.5."""
    gold, flame_m, core_m = M('Gloss'), M('GlowFlame'), M('GlowFlameCore')
    metal, flame = [], []
    ring = torus_ring(f'{tag}_hook', (0, 0, -0.006), 0.026, 0.0065, gold, axis='Y', segs=14, minor_segs=5)
    paint_fn(ring, lambda p, n, i: hx('#f1c552'))
    cord = tube(f'{tag}_cord', [(0, 0, -0.02), (0, 0, -0.07), (0, 0, -0.125)], 0.0085, gold, res=5, n=1, cap=False)
    paint_fn(cord, lambda p, n, i: ramp([(0, '#b78d55'), (1, '#8d6a3d')], (0.0 - p.z) / 0.13))
    cap = lathe(f'{tag}_cap', [(0.0, -0.112), (0.04, -0.125), (0.098, -0.16), (0.126, -0.19), (0.132, -0.205), (0.102, -0.208), (0.0, -0.208)],
                8, gold, phase=PI / 8, shade_angle=None, cap_top=False)
    paint_fn(cap, lambda p, n, i: ramp(GOLD_STOPS, (p.z + 0.21) / 0.1))
    knob = ellipsoid(f'{tag}_knob', (0, 0, -0.118), (0.02, 0.02, 0.022), gold, segs=8, rings=4)
    paint_fn(knob, lambda p, n, i: hx('#ffe08a'))
    metal += [ring, cord, cap, knob]
    nb = 8 if detail >= 1 else 6
    for k in range(nb):
        th = PI / nb + TAU * k / nb
        c, s = math.cos(th), math.sin(th)
        bar = tube(f'{tag}_bar{k}', [(0.098 * c, 0.098 * s, -0.206), (0.112 * c, 0.112 * s, -0.305), (0.098 * c, 0.098 * s, -0.404)], 0.0078, gold, res=5 if detail >= 1 else 4, n=2, cap=False)
        paint_fn(bar, lambda p, n, i: ramp([(0, '#b97a2a'), (1, '#e9b246')], (p.z + 0.4) / 0.2))
        metal.append(bar)
    band = torus_ring(f'{tag}_band', (0, 0, -0.305), 0.113, 0.0075, gold, axis='Z', segs=16, minor_segs=5)
    paint_fn(band, lambda p, n, i: hx('#f4c34e'))
    base = lathe(f'{tag}_base', [(0.106, -0.402), (0.118, -0.416), (0.095, -0.44), (0.055, -0.468), (0.022, -0.49), (0.0, -0.5)], 8, gold,
                 phase=PI / 8, shade_angle=None, cap_bottom=False)
    paint_fn(base, lambda p, n, i: ramp([(0, '#9c6221'), (0.6, '#dc9d33'), (1, '#f7cb55')], (p.z + 0.5) / 0.1))
    metal += [band, base]
    cap_floor = lathe(f'{tag}_floor', [(0.106, -0.402), (0.0, -0.402)], 8, gold, phase=PI / 8, shade_angle=None)
    paint_fn(cap_floor, lambda p, n, i: hx('#8a5a22'))
    metal.append(cap_floor)
    fl = lathe(f'{tag}_flame', [(0.0, -0.392), (0.034, -0.372), (0.054, -0.335), (0.051, -0.3), (0.036, -0.262), (0.016, -0.228), (0.0, -0.2)], 8, flame_m, shade_angle=80)
    paint_fn(fl, lambda p, n, i: ramp([(0, '#ff8f2c'), (0.6, '#ffc861'), (1, '#fff1b0')], (p.z + 0.39) / 0.19))
    fc = lathe(f'{tag}_flamecore', [(0.0, -0.375), (0.02, -0.355), (0.03, -0.325), (0.024, -0.29), (0.01, -0.262), (0.0, -0.25)], 8, core_m, shade_angle=80)
    paint_fn(fc, lambda p, n, i: hx('#fffbe0'))
    flame += [fl, fc]
    return metal, flame


def place(objs, origin=(0, 0, 0), scale=1.0, rot_z=0.0):
    m = Matrix.Translation(origin) @ Matrix.Rotation(rot_z, 4, 'Z') @ Matrix.Diagonal((scale, scale, scale, 1.0))
    for o in objs:
        transform_verts(o, m)
    return objs


def build_lantern():
    metal, flame = lantern_parts('Lantern')
    ao(metal + flame, rays=16, distance=0.12, strength=0.5)
    obj = join(metal + flame, 'Lantern')
    register('Lantern', obj, [obj], [], 'top of the cord (hang point), body hangs down to -0.5 m', 'cord + gold caps + bowed cage + two-layer flame')


# ==============================================================================================================
# 4. Thorns A / B / C
# ==============================================================================================================


def thorn(name, c, h, r, lean, sides, phase, mats):
    prof = [(r, 0.0), (0.86 * r, 0.3 * h), (0.56 * r, 0.62 * h), (0.24 * r, 0.86 * h), (0.0, h)]
    lx, ly = lean
    leanf = lambda z: (lx * (z / h) ** 1.7, ly * (z / h) ** 1.7)
    o = lathe(name, prof, sides, mats, phase=phase, shade_angle=None, matidx_fn=lambda i: 0 if i < 2 else 1, center=c, lean=leanf)
    return o


THORN_SPECS = {
    # (x, y, height, radius, leanx, leany, sides)
    'A': (1.3, [(0.0, 0.0, 0.74, 0.16, 0.05, 0.0, 5), (-0.33, 0.1, 0.55, 0.12, -0.14, 0.0, 5), (0.34, -0.09, 0.6, 0.125, 0.15, 0.02, 5),
                (-0.56, -0.06, 0.36, 0.09, -0.16, 0.0, 5), (0.58, 0.07, 0.4, 0.095, 0.17, 0.0, 5), (0.13, 0.21, 0.42, 0.09, 0.02, 0.12, 5),
                (-0.14, -0.2, 0.36, 0.085, 0.0, -0.1, 5), (-0.62, 0.12, 0.2, 0.06, -0.08, 0.03, 4), (0.64, -0.1, 0.22, 0.06, 0.09, -0.02, 4)]),
    'B': (1.5, [(-0.3, 0.0, 0.62, 0.16, -0.16, 0.0, 6), (0.32, 0.05, 0.56, 0.15, 0.17, 0.04, 6), (0.0, -0.18, 0.34, 0.11, 0.0, -0.1, 5),
                (-0.66, 0.05, 0.4, 0.1, -0.26, 0.0, 5), (0.7, -0.05, 0.42, 0.105, 0.27, 0.0, 5), (0.02, 0.2, 0.46, 0.1, 0.0, 0.14, 5),
                (-0.46, -0.16, 0.26, 0.075, -0.14, -0.08, 4), (0.5, 0.18, 0.28, 0.08, 0.14, 0.09, 4), (-0.86, -0.02, 0.18, 0.06, -0.2, 0.0, 4), (0.88, 0.05, 0.2, 0.06, 0.22, 0.0, 4)]),
    'C': (1.6, [(0.0, 0.0, 0.76, 0.17, 0.02, 0.0, 6), (-0.38, 0.08, 0.6, 0.13, -0.12, 0.03, 6), (0.4, -0.06, 0.64, 0.135, 0.13, 0.0, 6),
                (-0.7, -0.04, 0.46, 0.105, -0.2, 0.0, 5), (0.72, 0.05, 0.5, 0.11, 0.21, 0.0, 5), (-0.15, -0.22, 0.4, 0.09, 0.0, -0.1, 5),
                (0.18, 0.22, 0.44, 0.095, 0.0, 0.11, 5), (-0.92, 0.06, 0.26, 0.07, -0.14, 0.0, 4), (0.94, -0.05, 0.28, 0.07, 0.15, 0.0, 4),
                (-0.5, 0.2, 0.3, 0.07, -0.05, 0.08, 4), (0.5, -0.22, 0.3, 0.07, 0.05, -0.08, 4)]),
}


def build_thorns(variant):
    width, specs = THORN_SPECS[variant]
    name = 'Thorns' + variant
    rnd = random.Random(40 + ord(variant))
    mats = [M('Gloss'), M('GlowCoral')]
    parts = []
    # dark rocky crust under the cluster (lumpy flattened lathe)
    crust = lathe(name + '_crust', [(0.0, 0.0), (0.5, 0.0), (0.54, 0.03), (0.47, 0.085), (0.3, 0.115), (0.0, 0.12)], 11, M('Matte'), shade_angle=50,
                  wobble=lambda th, z: 1.0 + 0.1 * math.sin(3 * th + 1.0) + 0.06 * math.sin(7 * th))
    transform_verts(crust, Matrix.Diagonal((width * 0.5 / 0.5 * 0.98, 0.78, 1.0, 1.0)))
    paint_fn(crust, lambda p, n, i: ramp([(0.0, '#34202f'), (0.6, '#5a3a49'), (1.0, '#7c5a62')], p.z / 0.12))
    parts.append(crust)
    for k, (x, y, h, r, lx, ly, sides) in enumerate(specs):
        t = thorn(f'{name}_t{k}', (x, y, 0.05), h, r, (lx, ly), sides, rnd.random() * TAU, mats)

        def col(p, n, i, h=h):
            tt = max(0.0, min(1.0, (p.z - 0.05) / h))
            c = ramp([(0.0, '#7d1a3e'), (0.3, '#d63c52'), (0.62, '#ff6b55'), (0.85, '#ff8f6c'), (1.0, '#ffb894')], tt)
            return scale_c(c, 0.93 + 0.14 * hash01(i, k))
        paint_fn(t, col)
        parts.append(t)
    ao(parts, rays=16, distance=0.22, strength=0.6)
    obj = join(parts, name)
    lo, hi = game_bounds([obj])
    sx = width / max(1e-6, hi.x - lo.x)
    obj.data.transform(Matrix.Diagonal((sx, 1.0, 1.0, 1.0)))
    obj.data.update()
    register(name, obj, [obj], [], 'ground centre (y = 0 is the base of the crust); width scales on X', f'coral crystal thorns, authored {width} m wide; the lead scales X to the hazard width')


# ==============================================================================================================
# 5. Spring (mushroom trampoline on a coiled wooden stump)
# ==============================================================================================================
SPRING_H = 0.40  # stem top / cap underside


def leaf_blade(name, length, width, curl, loc, rot_z, mat):
    o = kit.leaf(name, length=length, width=width, curl=curl, thickness=0.012, mat=mat, loc=(0, 0, 0), rot=(0, 0, 0), segments=5)
    if 'Subsurf' in o.modifiers:
        o.modifiers.remove(o.modifiers['Subsurf'])
    apply_modifiers(o)
    transform_verts(o, Matrix.Translation(loc) @ Matrix.Rotation(rot_z, 4, 'Z'))
    return shade(o, 70)


def build_spring():
    root = empty('Spring')
    matte, satin, gloss = M('Matte'), M('Satin'), M('Gloss')
    # --- base: grassy mound + leaf petals (static)
    mound = lathe('Spring_mound', [(0.66, 0.0), (0.64, 0.035), (0.54, 0.08), (0.4, 0.1), (0.3, 0.095), (0.0, 0.095)], 16, matte, shade_angle=70,
                  wobble=lambda th, z: 1.0 + 0.05 * math.sin(5 * th))
    paint_fn(mound, lambda p, n, i: ramp([(0.0, '#5a3f31'), (0.45, '#6c4d38'), (0.62, '#6cbb55'), (1.0, '#8bd763')], p.z / 0.095) if n.z < 0.6 or p.z < 0.07 else hx('#7ecb5c'))
    base_parts = [mound]
    rnd = random.Random(11)
    for k in range(7):
        th = TAU * k / 7 + 0.2
        ln = 0.46 + 0.1 * rnd.random()
        lf = leaf_blade(f'Spring_leaf{k}', ln, 0.17, 0.22, (0.3 * math.cos(th), 0.3 * math.sin(th), 0.07), th, matte)
        paint_fn(lf, lambda p, n, i: ramp([(0.0, '#2f7f4a'), (0.5, '#4fb05a'), (1.0, '#9be072')], (math.hypot(p.x, p.y) - 0.3) / 0.55))
        base_parts.append(lf)
    # --- stem (carved stump) + gold coil
    stem_pts = [(0.47, 0.0), (0.42, 0.04), (0.33, 0.085), (0.275, 0.14), (0.255, 0.18), (0.275, 0.21), (0.272, 0.255), (0.25, 0.28), (0.272, 0.305), (0.275, 0.35), (0.3, 0.395), (0.31, 0.41)]
    stem = lathe('Spring_stem', catmull(stem_pts, 2), 20, satin, shade_angle=60)
    paint_fn(stem, lambda p, n, i: scale_c(ramp([(0.0, '#4e3125'), (0.18, '#7b4e32'), (0.6, '#a87043'), (1.0, '#c99660')], p.z / 0.41),
                                           1.0 + 0.07 * math.sin(7 * math.atan2(p.y, p.x) + 5 * p.z) + 0.03 * math.sin(19 * math.atan2(p.y, p.x))))
    turns, per = 2.75, 9
    helix = [(0.305 * math.cos(TAU * k / per), 0.305 * math.sin(TAU * k / per), 0.135 + 0.235 * k / (turns * per)) for k in range(int(turns * per) + 1)]
    coil = tube('Spring_coil', helix, 0.036, gloss, res=6, n=1, cap=True, shade_angle=70)
    paint_fn(coil, lambda p, n, i: ramp(GOLD_STOPS, 0.15 + 0.7 * (0.5 + 0.5 * n.z) * 0.5 + 0.35 * hash01(i // 6, 3) * 0.3))
    # --- cap
    pts = [(0.0, 0.40), (0.3, 0.385), (0.62, 0.36), (0.76, 0.345), (0.815, 0.372), (0.8, 0.425), (0.74, 0.49), (0.62, 0.57), (0.44, 0.65), (0.22, 0.714), (0.0, 0.74)]
    prof = catmull(pts, 2)
    prof[0] = (0.0, prof[0][1])
    prof[-1] = (0.0, prof[-1][1])
    cap = lathe('Spring_capbody', prof, 32, gloss, shade_angle=70)

    def cap_col(p, n, i):
        r = math.hypot(p.x, p.y)
        th = math.atan2(p.y, p.x)
        if n.z < -0.2:
            stripe = 0.5 + 0.5 * math.sin(th * 16)
            c = mixc(hx('#efc98f'), hx('#bd7c4d'), stripe)
            return scale_c(c, 0.6 + 0.4 * min(1.0, r / 0.75))
        t = (p.z - 0.35) / 0.4
        c = ramp([(0.0, '#c22f45'), (0.3, '#e9444a'), (0.7, '#ff6a58'), (1.0, '#ff8d70')], t)
        rim = max(0.0, min(1.0, (r - 0.72) / 0.07)) * (1.0 if n.z < 0.55 else 0.0)
        return mixc(c, hx('#ffe6bd'), rim * 0.85)
    paint_fn(cap, cap_col)
    cap_parts = [cap]
    top = [(r, z) for r, z in prof if z >= 0.425 and r <= 0.8]  # top branch outer->inner (z increasing, r decreasing)
    top.sort(key=lambda rz: rz[1])
    spots = [(0.0, 0.0, 0.17), (0.36, 0.3, 0.11), (0.36, 2.2, 0.12), (0.4, 4.0, 0.105), (0.55, 1.2, 0.1), (0.57, 3.1, 0.115), (0.58, 5.2, 0.1), (0.7, 0.4, 0.07), (0.7, 2.5, 0.075), (0.7, 4.4, 0.07)]
    for k, (sr, sth, rad) in enumerate(spots):
        # surface point and normal from the profile
        pts_t = sorted(top, key=lambda rz: rz[0])
        z = pts_t[-1][1]
        for (r0, z0), (r1, z1) in zip(pts_t[:-1], pts_t[1:]):
            if r0 <= sr <= r1:
                z = z0 + (z1 - z0) * (sr - r0) / max(1e-6, r1 - r0)
                dr, dz = r1 - r0, z1 - z0
                break
        else:
            dr, dz = 1.0, 0.0
        # tangent along increasing r: (dr, dz) ; outward normal (up): (-dz, dr)
        nl = math.hypot(dz, dr)
        nr, nz = -dz / nl, dr / nl
        phi = math.atan2(nr, nz)
        sp = ellipsoid(f'Spring_spot{k}', (0, 0, 0), (rad, rad, 0.03), gloss, segs=10, rings=4)
        pos = Vector((sr * math.cos(sth), sr * math.sin(sth), z)) - Vector((nr * math.cos(sth), nr * math.sin(sth), nz)) * 0.008
        m = Matrix.Translation(pos) @ Matrix.Rotation(sth, 4, 'Z') @ Matrix.Rotation(phi, 4, 'Y')
        transform_verts(sp, m)
        paint_fn(sp, lambda p, n, i: ramp([(0.0, '#f2dcb6'), (1.0, '#fff7e2')], (n.z * 0.5 + 0.5)))
        cap_parts.append(sp)
    ao(base_parts + [stem, coil] + cap_parts, rays=16, distance=0.3, strength=0.6)
    base = join(base_parts, 'Spring_Base')
    stem_m = join([stem, coil], 'Spring_Stem')
    cap_m = join(cap_parts, 'Spring_Cap')
    set_pivot(cap_m, (0, 0, SPRING_H))
    for o in (base, stem_m, cap_m):
        o.parent = root
    # --- clips (0-based frames, 30 fps)
    idle = {}
    for f in (0, 15, 30, 45, 60):
        b = math.sin(TAU * f / 60)
        idle[f] = {'rot': (0.022 * b, 0.016 * math.sin(TAU * f / 60 + 1.3), 0.012 * math.sin(TAU * f / 60 + 0.4)),
                   'scale': (1 - 0.006 * b, 1 - 0.006 * b, 1 + 0.015 * b),
                   'loc': (0, 0, SPRING_H * (1 - 0.006 * b))}
    cap_idle = idle
    stem_idle = {f: {'scale': (1 + 0.004 * math.sin(TAU * f / 60), 1 + 0.004 * math.sin(TAU * f / 60), 1 - 0.012 * math.sin(TAU * f / 60))} for f in (0, 15, 30, 45, 60)}
    obj_action(cap_m, 'Idle', {f: dict(v, loc=(0, 0, SPRING_H * (1 - 0.012 * math.sin(TAU * f / 60)))) for f, v in cap_idle.items()}, loop=False)
    obj_action(stem_m, 'Idle', stem_idle, loop=False)
    # Squash (once, 10 frames): (stem sz, stem sxy, cap sz, cap sxy)
    sq = {0: (1, 1, 1, 1), 2: (0.30, 1.16, 0.60, 1.15), 4: (0.82, 1.02, 0.97, 1.0), 5: (1.18, 0.93, 1.14, 0.93), 7: (0.93, 1.04, 0.94, 1.03), 9: (1.03, 0.99, 1.02, 0.99), 10: (1, 1, 1, 1)}
    obj_action(stem_m, 'Squash', {f: {'scale': (v[1], v[1], v[0])} for f, v in sq.items()}, loop=False)
    obj_action(cap_m, 'Squash', {f: {'scale': (v[3], v[3], v[2]), 'loc': (0, 0, SPRING_H * v[0])} for f, v in sq.items()}, loop=False)
    register('Spring', root, [root, base, stem_m, cap_m], ['Idle', 'Squash'], 'ground centre; cap top 0.75 m at rest; cap width 1.63 m',
             'nodes Spring_Base (static), Spring_Stem (animated), Spring_Cap (animated, pivot at the cap underside z=0.40)',
             extra={'capWidth': 1.63, 'capTopAtRest': 0.75, 'squashTopHeight': 0.33})


# ==============================================================================================================
# 6. PlankWood (tileable bridge slab)
# ==============================================================================================================


def build_plank():
    wood, matte, gloss = M('Satin'), M('Matte'), M('Gloss')
    depth = 2.0
    parts = []
    tops = [0.0, -0.012, -0.005, -0.016]
    tones = ['#c98f55', '#b97f48', '#d49d62', '#c08650']
    for k in range(4):
        x0 = -0.5 + 0.25 * k + 0.125
        top = tops[k]
        pl = block(f'plank{k}', (x0, 0, top - 0.1), (0.25, depth, 0.2), wood, bw=0.014, seg=2)
        tone = tones[k]
        paint_fn(pl, lambda p, n, i, tone=tone, k=k: scale_c(ramp([(0.0, '#8f5c36'), (0.5, tone), (1.0, '#e2ad72')], (p.z - (-0.3)) / 0.3)
                                                             if n.y > -0.5 else mixc(hx(tone), hx('#5a3a24'), 0.55), 0.95 + 0.07 * math.sin(60 * p.x + 9 * k) + 0.04 * math.sin(11 * p.y + k)))
        parts.append(pl)
    # nails
    for k in range(4):
        for sy in (-1, 1):
            x0 = -0.5 + 0.25 * k + 0.125
            nail = ellipsoid(f'nail{k}_{sy}', (x0, sy * 0.82, tops[k] + 0.002), (0.026, 0.026, 0.014), gloss, segs=8, rings=4)
            paint_fn(nail, lambda p, n, i: hx('#3e3d4a'))
            parts.append(nail)
    # stringers (beams), flat left/right faces at x = +-0.5
    for sy in (-1, 1):
        beam = block(f'beam{sy}', (0, sy * 0.72, -0.37), (1.0, 0.34, 0.34), wood, bw=0.03, seg=2)
        paint_fn(beam, lambda p, n, i: scale_c(ramp([(0.0, '#5c3a26'), (0.6, '#8a5a36'), (1.0, '#a8703f')], (p.z + 0.55) / 0.36), 0.94 + 0.07 * math.sin(14 * p.x + 3 * p.y)))
        parts.append(beam)
    # lashing around the front beam
    rope_col = lambda p, n, i: scale_c(hx('#cfae75'), 0.82 + 0.18 * (0.5 + 0.5 * math.sin(60 * p.x + 22 * p.z)))
    for dx in (-0.045, 0.0, 0.045):
        loop = torus_ring(f'rope{dx}', (dx, -0.72, -0.37), 1.0, 0.17, matte, axis='X', segs=18, minor_segs=6, scale=(0.2, 0.2, 0.2))
        paint_fn(loop, rope_col)
        parts.append(loop)
    knot = ellipsoid('knot', (0.0, -0.935, -0.37), (0.06, 0.04, 0.055), matte, segs=8, rings=5)
    paint_fn(knot, rope_col)
    parts.append(knot)
    for sx in (-1, 1):
        tail = tube(f'tail{sx}', [(sx * 0.02, -0.945, -0.4), (sx * 0.045, -0.95, -0.48), (sx * 0.07, -0.945, -0.56)], 0.017, matte, res=5, n=2, taper=(1.0, 0.7))
        paint_fn(tail, rope_col)
        parts.append(tail)
    ao(parts, rays=16, distance=0.25, strength=0.6)
    obj = join(parts, 'PlankWood')
    register('PlankWood', obj, [obj], [], 'top centre of the slab (y = 0 is the walking surface); X tiles every 1.0 m',
             'four planks over two lashed stringers; flat left/right faces at x = +-0.5; depth 2.0 m (Y) can be scaled; thickness 0.6 m')


# ==============================================================================================================
# 7. Pedestal
# ==============================================================================================================


def build_pedestal():
    stone, gloss, pod_m = M('Matte'), M('Gloss'), M('GlowPod')
    stone_col = lambda p, n, i: scale_c(ramp([(0.0, '#8d7a78'), (0.2, '#b79f86'), (0.7, '#d8c6a3'), (1.0, '#ecdcb9')], p.z / 1.2), 0.97 + 0.06 * hash01(i, 5))
    parts = []
    base = block('ped_base', (0, 0, 0.11), (0.92, 0.92, 0.22), stone, bw=0.045)
    step = block('ped_step', (0, 0, 0.29), (0.7, 0.7, 0.14), stone, bw=0.035)
    paint_fn(base, stone_col)
    paint_fn(step, stone_col)
    sh_pts = [(0.31, 0.36), (0.275, 0.44), (0.24, 0.65), (0.215, 0.9), (0.205, 0.98), (0.26, 1.03), (0.3, 1.06)]
    shaft = lathe('ped_shaft', catmull(sh_pts, 2), 8, stone, phase=PI / 8, shade_angle=None)
    paint_fn(shaft, stone_col)
    dish = lathe('ped_dish', [(0.2, 1.05), (0.34, 1.07), (0.385, 1.115), (0.37, 1.16), (0.3, 1.155), (0.0, 1.135)], 16, stone, shade_angle=50)
    paint_fn(dish, stone_col)
    parts += [base, step, shaft, dish]
    r_at = lambda z: next((r for (r, zz) in catmull(sh_pts, 8) if zz >= z), 0.2)
    for z in (0.5, 0.93):
        ring = torus_ring(f'ped_ring{z}', (0, 0, z), r_at(z) + 0.005, 0.024, gloss, axis='Z', segs=8, minor_segs=6)
        ring.data.transform(Matrix.Rotation(PI / 8, 4, 'Z'))
        paint_fn(ring, lambda p, n, i: ramp(GOLD_STOPS, 0.55 + 0.4 * (n.z * 0.5 + 0.5)))
        parts.append(ring)
    for (c, sz, rot) in (((0, -0.47, 0.11), (0.15, 0.03, 0.15), (0, PI / 4, 0)), ((0, -0.2, 0.72), (0.12, 0.03, 0.12), (0, PI / 4, 0))):
        d = block('ped_inlay', c, sz, gloss, bw=0.008, seg=1, rot=rot)
        paint_fn(d, lambda p, n, i: ramp(GOLD_STOPS, 0.8))
        parts.append(d)
    collar = lathe('ped_collar', [(0.13, 1.14), (0.165, 1.165), (0.15, 1.2), (0.12, 1.215)], 12, gloss, shade_angle=60)
    paint_fn(collar, lambda p, n, i: ramp(GOLD_STOPS, (p.z - 1.14) / 0.08))
    pod = lathe('ped_pod', [(0.0, 1.205), (0.1, 1.21), (0.172, 1.265), (0.195, 1.35), (0.165, 1.46), (0.1, 1.56), (0.05, 1.615), (0.0, 1.645)], 16, pod_m, shade_angle=85,
                wobble=lambda th, z: 1.0 + 0.09 * math.cos(8 * th))
    paint_fn(pod, lambda p, n, i: ramp([(0.0, '#ff9f3a'), (0.5, '#ffbf59'), (1.0, '#ffd98a')], (p.z - 1.2) / 0.45))
    parts += [collar, pod]
    for k in range(8):
        th = PI / 8 + TAU * k / 8
        rb = [((r * 0.91 + 0.006) * math.cos(th), (r * 0.91 + 0.006) * math.sin(th), z) for r, z in [(0.1, 1.212), (0.172, 1.265), (0.195, 1.35), (0.165, 1.46), (0.1, 1.56), (0.05, 1.615)]]
        rib = tube(f'ped_rib{k}', rb, 0.0075, gloss, res=5, n=2, cap=False)
        paint_fn(rib, lambda p, n, i: hx('#e9b246'))
        parts.append(rib)
    fin = ellipsoid('ped_fin', (0, 0, 1.655), (0.026, 0.026, 0.032), gloss, segs=8, rings=4)
    paint_fn(fin, lambda p, n, i: hx('#f6c850'))
    parts.append(fin)
    ao(parts, rays=16, distance=0.3, strength=0.6)
    obj = join(parts, 'Pedestal')
    register('Pedestal', obj, [obj], [], 'ground centre', 'stepped plinth, octagonal shaft, gold bands, lobed glowing pod lantern on top; pod top 1.69 m')


# ==============================================================================================================
# 8. Arch (goal gate)
# ==============================================================================================================


def stone_tone(i, lo='#dcc7a0', hi='#f1e2bd'):
    return mixc(hx(lo), hx(hi), hash01(i, 21))


def build_arch():
    stone, gold, glow = M('Matte'), M('Gloss'), M('GlowGold')
    C = (0.0, 0.0, 2.1)
    parts = []
    gold_col = lambda p, n, i: ramp(GOLD_STOPS, 0.45 + 0.5 * (n.z * 0.5 + 0.5))
    for s in (-1, 1):
        xc = 1.9 * s
        sk = f'{"L" if s < 0 else "R"}'
        plinth = block(f'plinth{sk}', (xc, 0, 0.17), (1.08, 1.14, 0.34), stone, bw=0.055)
        shaft = block(f'shaft{sk}', (xc, 0, 1.08), (0.8, 0.96, 1.5), stone, bw=0.05)
        capit = block(f'capital{sk}', (xc, 0, 1.97), (1.0, 1.12, 0.26), stone, bw=0.05)
        for o, lo, hi in ((plinth, '#a8938a', '#dac8a6'), (shaft, '#c4ae94', '#eddcb6'), (capit, '#e0cfa8', '#f6e8c4')):
            zlo, zhi = min(v.co.z for v in o.data.vertices), max(v.co.z for v in o.data.vertices)
            paint_fn(o, lambda p, n, i, lo=lo, hi=hi, zlo=zlo, zhi=zhi: scale_c(ramp([(0, lo), (1, hi)], (p.z - zlo) / (zhi - zlo)), 0.97 + 0.06 * hash01(i, 3)))
            parts.append(o)
        for z in (0.4, 1.78):
            band = block(f'band{sk}{z}', (xc, 0, z), (0.87, 1.03, 0.07), gold, bw=0.018, seg=2)
            paint_fn(band, gold_col)
            parts.append(band)
        panel = block(f'panel{sk}', (xc, -0.485, 1.08), (0.52, 0.06, 1.1), stone, bw=0.022)
        paint_fn(panel, lambda p, n, i: scale_c(ramp([(0, '#a8947c'), (1, '#d8c5a0')], (p.z - 0.52) / 1.1), 1.0))
        parts.append(panel)
        for z in (0.72, 1.08, 1.44):
            d = block(f'dia{sk}{z}', (xc, -0.52, z), (0.21, 0.045, 0.21), gold, bw=0.009, seg=1, rot=(0, PI / 4, 0))
            paint_fn(d, gold_col)
            parts.append(d)
    # voussoirs (stone ring), keystone gold
    key_w = math.radians(23)
    side = (PI - key_w) / 2
    n_side = 4
    edges = [0.0 + side * k / n_side for k in range(n_side + 1)]
    ang = []
    for a0, a1 in zip(edges[:-1], edges[1:]):
        ang.append((a0, a1))
    ang.append((side, side + key_w))
    base = side + key_w
    for k in range(n_side):
        ang.append((base + side * k / n_side, base + side * (k + 1) / n_side))
    for k, (a0, a1) in enumerate(ang):
        key = (a0 > side - 1e-6 and a1 < side + key_w + 1e-6 and abs((a1 - a0) - key_w) < 1e-6)
        gap = math.radians(0.7)
        rr0, rr1 = (1.46, 2.3) if key else (1.5, 2.3 - (0.03 if k % 2 else 0.0))
        y0, y1 = (-0.61, 0.5) if key else (-0.5 - (0.035 if k % 2 == 0 else 0.0), 0.5)
        w = wedge(f'vous{k}', C, rr0, rr1, a0 + gap, a1 - gap, y0, y1, gold if key else stone, bw=0.05 if key else 0.045)
        if key:
            paint_fn(w, gold_col)
        else:
            tone = stone_tone(k)
            paint_fn(w, lambda p, n, i, tone=tone: scale_c(mixc(tone, hx('#f4e6c4'), max(0.0, (math.hypot(p.x, p.z - 2.1) - 1.5) / 0.8) * 0.5), 1.08 + 0.06 * hash01(i, 8)))
        parts.append(w)
        if not key:
            am = (a0 + a1) / 2
            r_st = 1.9
            stud = ellipsoid(f'stud{k}', (r_st * math.cos(am), y0 - 0.005, 2.1 + r_st * math.sin(am)), (0.055, 0.03, 0.055), gold, segs=8, rings=4)
            paint_fn(stud, gold_col)
            parts.append(stud)
    for r0, r1 in ((1.5, 1.57), (2.23, 2.3)):
        ab = arc_band(f'arcband{r0}', C, r0, r1, -0.545, -0.49, 0.0, PI, 28, gold, bw=0.01)
        paint_fn(ab, gold_col)
        parts.append(ab)
    gem = ellipsoid('keygem', (0, -0.625, 3.95), (0.11, 0.05, 0.16), glow, segs=10, rings=6)
    paint_fn(gem, lambda p, n, i: ramp([(0, '#ffb838'), (1, '#fff0b0')], (p.z - 3.8) / 0.32))
    parts.append(gem)
    bezel = torus_ring('keybezel', (0, -0.63, 3.95), 1.0, 0.1, gold, axis='Y', segs=14, minor_segs=5, scale=(0.15, 0.2, 0.025))
    paint_fn(bezel, gold_col)
    parts.append(bezel)
    for s in (-1, 1):
        metal, flame = lantern_parts(f'archlamp{s}', 0.5)
        place(metal + flame, (0.95 * s, 0.0, 3.3), 1.0)
        parts += metal + flame
    ao(parts, rays=14, distance=0.5, strength=0.5)
    obj = join(parts, 'Arch')
    register('Arch', obj, [obj], [], 'ground centre (x = 0, y = 0 depth centre); opening 3.0 m wide x 3.6 m tall (inner radius 1.5 above the 2.1 m springline); 4.4 m overall',
             'depth 1.0 m (Y, front = -Y toward the camera); keystone gold with a glowing gem; two lanterns hang inside at x = +-0.95; the opening is empty (shimmer plate = lead)',
             extra={'opening': {'width': 3.0, 'height': 3.6, 'springlineHeight': 2.1}})


# ==============================================================================================================
# 9. PortalFrame + PortalPlane
# ==============================================================================================================
OPEN_W, OPEN_H = 4.5, 4.65


def build_portal():
    wood, gold, matte = M('Satin'), M('Gloss'), M('Matte')
    hw, hh = OPEN_W / 2, OPEN_H / 2
    path = rect_path(hw, hh, 10, 10)
    # wood profile: (offset from the opening edge, y) closed loop, front = -Y
    prof_w = [(0.07, 0.10), (0.07, -0.07), (0.115, -0.105), (0.165, -0.105), (0.195, -0.07), (0.23, -0.05), (0.265, -0.085), (0.31, -0.135), (0.37, -0.145), (0.40, -0.11), (0.40, 0.10)]
    tones = ['#3b2520', '#5a392b', '#4a2f26', '#2d1c19', '#352220', '#3d2822', '#563626', '#7a4e33', '#7a4e33', '#4b3025', '#2a1b18']
    frame, (n, m) = sweep_loop('portal_wood', path, prof_w, wood)

    def wood_col(p, n_, i):
        j, k = divmod(i, n)
        base = hx(tones[j])
        s = (k / n)
        streak = 0.86 + 0.28 * vnoise(s * 24 + j * 3.1, 4) * 0.8 + 0.1 * vnoise(s * 90 + j * 7.7, 9)
        return scale_c(base, streak)
    paint_fn(frame, wood_col)
    prof_g = [(0.0, 0.075), (0.0, -0.095), (0.026, -0.128), (0.072, -0.1), (0.072, 0.075)]
    lip, (n2, m2) = sweep_loop('portal_gold', path, prof_g, gold)
    paint_fn(lip, lambda p, n_, i: ramp(GOLD_STOPS, 0.5 + 0.45 * (1 if (i // n2) in (2,) else 0.4) * (0.6 + 0.4 * vnoise((i % n2) / n2 * 30, 2))))
    parts = [frame, lip]
    corners = [(sx * (hw + 0.2), sz * (hh + 0.2)) for sx in (-1, 1) for sz in (-1, 1)]
    for k, (cx, cz) in enumerate(corners):
        blk = block(f'rosette{k}', (cx, -0.075, cz), (0.44, 0.27, 0.44), wood, bw=0.045)
        paint_fn(blk, lambda p, n_, i: scale_c(ramp([(0, '#3a2420'), (1, '#6a4330')], (p.z - 0) * 0.0 + 0.5 + 0.5 * n_.y * -1.0), 0.92 + 0.12 * hash01(i, 4)))
        ring = torus_ring(f'rosring{k}', (cx, -0.215, cz), 0.145, 0.02, gold, axis='Y', segs=14, minor_segs=5)
        paint_fn(ring, lambda p, n_, i: ramp(GOLD_STOPS, 0.7))
        stud = ellipsoid(f'stud{k}', (cx, -0.215, cz), (0.1, 0.06, 0.1), gold, segs=12, rings=6)
        paint_fn(stud, lambda p, n_, i: ramp(GOLD_STOPS, 0.45 + 0.5 * (n_.y * -0.5 + 0.5)))
        parts += [blk, ring, stud]
    for (cx, cz) in ((0, hh + 0.3), (0, -hh - 0.3), (hw + 0.3, 0), (-hw - 0.3, 0)):
        st = ellipsoid(f'midstud{cx}{cz}', (cx, -0.15, cz), (0.05, 0.03, 0.05), gold, segs=8, rings=4)
        paint_fn(st, lambda p, n_, i: ramp(GOLD_STOPS, 0.75))
        parts.append(st)
    top = hh + 0.4
    apex = (0.0, 0.0, top + 1.75)
    for sx in (-1, 1):
        a = (sx * 1.55, 0.0, top - 0.02)
        mid = (sx * 0.8, 0.0, (a[2] + apex[2]) / 2 - 0.04)
        cord = tube(f'cord{sx}', [a, mid, apex], 0.03, matte, res=6, n=4, cap=True, shade_angle=60)
        paint_fn(cord, lambda p, n_, i: scale_c(hx('#b98a52'), 0.8 + 0.25 * (0.5 + 0.5 * math.sin(i * 1.7))))
        knot = ellipsoid(f'knot{sx}', a, (0.06, 0.05, 0.06), matte, segs=8, rings=5)
        paint_fn(knot, lambda p, n_, i: hx('#c79a5c'))
        parts += [cord, knot]
    hook = torus_ring('hook', (0, 0, top + 1.86), 0.11, 0.028, gold, axis='Y', segs=16, minor_segs=6)
    paint_fn(hook, lambda p, n_, i: ramp(GOLD_STOPS, 0.5 + 0.45 * (0.5 + 0.5 * n_.z)))
    parts.append(hook)
    ao(parts, rays=14, distance=0.3, strength=0.6)
    obj = join(parts, 'PortalFrame')
    register('PortalFrame', obj, [obj], [], 'centre of the opening (x = 0, y = 0, z = 0); inner opening 4.5 m wide x 4.65 m tall, empty',
             'frame sides 0.4 m + thin gold moulding; depth -0.145 (front, -Y) .. +0.10; corner rosettes and V cords; the gold hook ring is at z = 4.61',
             extra={'opening': {'width': OPEN_W, 'height': OPEN_H}, 'frameOuter': {'width': 5.3, 'height': 5.45}, 'hookHeight': 4.61})
    # PortalPlane: UV quad (three.js PlaneGeometry convention after export)
    quad = mk('PortalPlane', [(-hw, 0.02, -hh), (hw, 0.02, -hh), (hw, 0.02, hh), (-hw, 0.02, hh)], [(0, 1, 2, 3)], M('PortalCream'))
    quad.data.uv_layers.new(name='UVMap')
    uv = quad.data.uv_layers['UVMap'].data
    # Blender UV v is flipped by the exporter: bottom-left must be (0, 1) here to arrive as (0, 0)... see manifest
    for loop, vi in zip(quad.data.loops, (0, 1, 2, 3)):
        uv[loop.index].uv = [(0, 1), (1, 1), (1, 0), (0, 0)][vi]
    # face towards -Y (the camera)
    bm = bmesh.new()
    bm.from_mesh(quad.data)
    bm.faces.ensure_lookup_table()
    if bm.faces[0].normal.y > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(quad.data)
    bm.free()
    register('PortalPlane', quad, [quad], [], 'centre of the quad (same origin as PortalFrame); 4.5 x 4.65 m, y = +0.02 (just behind the gold lip)',
             'UV 0..1 in the three.js PlaneGeometry convention (bottom-left uv (0,0), top-right (1,1)); cream "unlit-looking" material, replace it with the painting texture')


# ==============================================================================================================
# 10. Checkpoint (armature: banner cloth chains + lantern + glow parts)
# ==============================================================================================================
BN_X, BN_TOP, BN_LEN, BN_HALF = 0.56, 2.19, 1.12, 0.34
BN_BONES = 5
BN_SEG = BN_LEN / BN_BONES


def banner_mesh(name, mat, cloth, border, emblem, tag):
    cols, rows = 10, 14
    verts, faces = [], []
    notch = 0.27
    for r in range(rows + 1):
        for c in range(cols + 1):
            u = (c / cols) * 2 - 1
            h = BN_LEN - notch * (1 - abs(u)) ** 1.3
            z = BN_TOP - h * r / rows
            verts.append((BN_X + u * BN_HALF, 0.0, z))
    for r in range(rows):
        for c in range(cols):
            a = r * (cols + 1) + c
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    # emblem: 8-point star fan slightly in front of the cloth
    ec = (BN_X, -0.006, BN_TOP - 0.58)
    base = len(verts)
    verts.append(ec)
    for k in range(16):
        a = TAU * k / 16 + PI / 16
        rr = 0.14 if k % 2 == 0 else 0.058
        verts.append((ec[0] + rr * math.cos(a), ec[1], ec[2] + rr * math.sin(a)))
    ef = [(base, base + 1 + k, base + 1 + (k + 1) % 16) for k in range(16)]
    obj = mk(name, verts, faces + ef, mat)
    fix_normals_sheet(obj)
    n_cloth = (cols + 1) * (rows + 1)

    def col(p, n, i):
        if i >= n_cloth:
            return emblem
        r, c = divmod(i, cols + 1)
        u = abs((c / cols) * 2 - 1)
        v = r / rows
        base_c = mixc(cloth, scale_c(cloth, 1.12), 1 - v)
        edge = max(u - 0.78, 0) / 0.22
        hem = max(0.0, (v - 0.9) / 0.1)
        top = max(0.0, (0.1 - v) / 0.1)
        k = max(edge, hem, top * 0.7)
        w = 0.93 + 0.1 * math.sin(c * 1.9 + r * 0.7)
        return scale_c(mixc(base_c, border, min(1.0, k)), w)
    paint_fn(obj, col)
    return obj


def fix_normals_sheet(obj):
    """Open sheet: make every face point toward -Y (the camera)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    bm.to_mesh(obj.data)
    bm.free()


def chain_weights(obj, arm, prefix):
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    obj.parent = arm
    groups = [obj.vertex_groups.new(name=f'{prefix}{i + 1}') for i in range(BN_BONES)]
    for v in obj.data.vertices:
        s = (BN_TOP - v.co.z) / BN_SEG - 0.5
        if s <= 0:
            groups[0].add([v.index], 1.0, 'REPLACE')
        elif s >= BN_BONES - 1:
            groups[-1].add([v.index], 1.0, 'REPLACE')
        else:
            i0 = int(math.floor(s))
            f = s - i0
            groups[i0].add([v.index], 1.0 - f, 'REPLACE')
            groups[i0 + 1].add([v.index], f, 'REPLACE')


def build_checkpoint():
    stone, wood, gold, cloth_m, lit_m = M('Matte'), M('Satin'), M('Gloss'), M('Cloth'), M('ClothLit')
    LX = -0.52  # lantern hang point x
    # ---------------- static carved post (one mesh)
    st = []
    plinth = block('cp_plinth', (0, 0, 0.1), (0.8, 0.8, 0.2), stone, bw=0.045)
    step = block('cp_step', (0, 0, 0.25), (0.58, 0.58, 0.1), stone, bw=0.035)
    for o in (plinth, step):
        paint_fn(o, lambda p, n, i: scale_c(ramp([(0, '#8f7c78'), (0.5, '#bba58b'), (1, '#dccaa5')], p.z / 0.3), 0.97 + 0.06 * hash01(i, 6)))
    post = block('cp_post', (0, 0, 1.31), (0.32, 0.32, 2.04), wood, bw=0.05)
    paint_fn(post, lambda p, n, i: scale_c(ramp([(0, '#5c3b2b'), (0.5, '#8e5d3a'), (1, '#b57a47')], (p.z - 0.3) / 2.05), 0.92 + 0.14 * vnoise(p.z * 9 + p.x * 4 + 5 * p.y, 3)))
    capital = block('cp_capital', (0, 0, 2.27), (0.46, 0.46, 0.13), wood, bw=0.04)
    paint_fn(capital, lambda p, n, i: scale_c(ramp([(0, '#3f281f'), (1, '#6a4330')], (p.z - 2.2) / 0.14), 1.0))
    st += [plinth, step, post, capital]
    for z in (0.62, 1.78):
        b = block(f'cp_band{z}', (0, 0, z), (0.38, 0.38, 0.06), gold, bw=0.016)
        paint_fn(b, lambda p, n, i: ramp(GOLD_STOPS, 0.45 + 0.5 * (n.z * 0.5 + 0.5)))
        st.append(b)
    for z in (0.95, 1.22, 1.97):
        d = block(f'cp_dia{z}', (0, -0.168, z), (0.13, 0.03, 0.13), gold, bw=0.008, seg=1, rot=(0, PI / 4, 0))
        paint_fn(d, lambda p, n, i: ramp(GOLD_STOPS, 0.75))
        st.append(d)
    bezel = torus_ring('cp_bezel', (0, -0.17, 1.5), 0.085, 0.017, gold, axis='Y', segs=14, minor_segs=5)
    paint_fn(bezel, lambda p, n, i: ramp(GOLD_STOPS, 0.8))
    socket = ellipsoid('cp_socket', (0, -0.165, 1.5), (0.075, 0.03, 0.095), M('Gloss'), segs=10, rings=5)
    paint_fn(socket, lambda p, n, i: hx('#2e4a4c'))
    st += [bezel, socket]
    # roof: 4-sided stepped hip roof
    roof_prof = [(0.0, 2.335), (0.7, 2.34), (0.785, 2.37), (0.72, 2.41), (0.66, 2.415), (0.745, 2.44), (0.62, 2.5), (0.52, 2.5), (0.6, 2.53), (0.42, 2.6),
                 (0.32, 2.6), (0.38, 2.63), (0.18, 2.7), (0.0, 2.745)]
    roof = lathe('cp_roof', roof_prof, 4, M('Satin'), phase=PI / 4, shade_angle=None)
    paint_fn(roof, lambda p, n, i: ramp([(0, '#1f5f66'), (0.5, '#2f8587'), (1, '#58b3a5')], (p.z - 2.33) / 0.42) if n.z > -0.3 else hx('#3a2a26'))
    finial = ellipsoid('cp_finial', (0, 0, 2.745), (0.045, 0.045, 0.055), gold, segs=10, rings=5)
    paint_fn(finial, lambda p, n, i: ramp(GOLD_STOPS, 0.8))
    st += [roof, finial]
    for sgn, x1 in ((1, 1.0), (-1, -0.56)):
        arm_t = tube(f'cp_arm{sgn}', [(sgn * 0.12, 0, 2.2), (sgn * 0.2, 0, 2.2), (x1, 0, 2.2)], 0.024, wood, res=6, n=2)
        paint_fn(arm_t, lambda p, n, i: scale_c(hx('#6f4630'), 0.9 + 0.2 * (n.z * 0.5 + 0.5)))
        knob = ellipsoid(f'cp_knob{sgn}', (x1, 0, 2.2), (0.045, 0.045, 0.045), gold, segs=8, rings=5)
        paint_fn(knob, lambda p, n, i: ramp(GOLD_STOPS, 0.8))
        brace = tube(f'cp_brace{sgn}', [(sgn * 0.14, 0, 2.0), (sgn * 0.3, 0, 2.12), (sgn * 0.5, 0, 2.2)], 0.018, wood, res=5, n=2, cap=True)
        paint_fn(brace, lambda p, n, i: hx('#5e3b29'))
        st += [arm_t, knob, brace]
    # banner meshes (two states on identical bones)
    dim = banner_mesh('Checkpoint_BannerDim', cloth_m, hx('#86ab88'), hx('#58806a'), hx('#d4e6bd'), 'Dim')
    lit = banner_mesh('Checkpoint_BannerLit', lit_m, hx('#ffc83c'), hx('#e68a22'), hx('#fff3c6'), 'Lit')
    # lantern (hung on the left arm) and glow gem
    metal, flame = lantern_parts('cp_lamp', 0.5)
    place(metal + flame, (LX, 0, 2.16), 0.8)
    gem = ellipsoid('Checkpoint_GemMesh', (0, -0.178, 1.5), (0.052, 0.03, 0.07), M('GlowGold'), segs=10, rings=6)
    paint_fn(gem, lambda p, n, i: ramp([(0, '#ffb43a'), (1, '#fff0b0')], (p.z - 1.43) / 0.14))
    ao(st + [dim, lit] + metal + flame + [gem], rays=14, distance=0.3, strength=0.6)
    post_m = join(st, 'Checkpoint_Post')
    lamp_m = join(metal, 'Checkpoint_LanternMesh')
    flame_m = join(flame, 'Checkpoint_FlameMesh')
    # ---------------- armature
    bones = [('Checkpoint_Root', (0, 0, 0), (0, 0, 0.3), None)]
    for tag in ('Dim', 'Lit'):
        for i in range(BN_BONES):
            bones.append((f'Checkpoint_{tag}Banner{i + 1}', (BN_X, 0, BN_TOP - BN_SEG * i), (BN_X, 0, BN_TOP - BN_SEG * (i + 1)),
                          'Checkpoint_Root' if i == 0 else f'Checkpoint_{tag}Banner{i}'))
    bones.append(('Checkpoint_Lantern', (LX, 0, 2.16), (LX, 0, 1.96), 'Checkpoint_Root'))
    bones.append(('Checkpoint_Flame', (LX, 0, 1.84), (LX, 0, 1.72), 'Checkpoint_Lantern'))
    bones.append(('Checkpoint_Gem', (0, -0.178, 1.5), (0, -0.178, 1.58), 'Checkpoint_Root'))
    arm = kit.rig('Checkpoint', bones)
    for o in (post_m,):
        o.parent = arm
    chain_weights(dim, arm, 'Checkpoint_DimBanner')
    chain_weights(lit, arm, 'Checkpoint_LitBanner')
    kit.bind_rigid(lamp_m, arm, 'Checkpoint_Lantern')
    kit.bind_rigid(flame_m, arm, 'Checkpoint_Flame')
    kit.bind_rigid(gem, arm, 'Checkpoint_Gem')
    # ---------------- clips
    bpy.context.view_layer.update()
    M3 = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}

    def rot(bone, wx=0.0, wy=0.0, wz=0.0):
        """World-axis rotation vector (x, y, z in armature space) -> local Euler of the pose bone."""
        v = M3[bone].inverted() @ Vector((wx, wy, wz))
        ang = v.length
        if ang < 1e-9:
            return (0.0, 0.0, 0.0)
        return tuple(Quaternion(v / ang, ang).to_euler('XYZ'))
    HIDE = (0.001, 0.001, 0.001)

    def banner_pose(tag, f, period, amp, wind):
        pose = {}
        for i in range(BN_BONES):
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


# ==============================================================================================================
# Export + manifest
# ==============================================================================================================
BUILDERS = [('Shard', build_shard), ('MemoryOrb', build_orb), ('Spring', build_spring), ('Checkpoint', build_checkpoint), ('Arch', build_arch),
            ('ThornsA', lambda: build_thorns('A')), ('ThornsB', lambda: build_thorns('B')), ('ThornsC', lambda: build_thorns('C')),
            ('Lantern', build_lantern), ('PortalFrame', build_portal), ('PortalPlane', lambda: None), ('Pedestal', build_pedestal), ('PlankWood', build_plank)]


def game_bounds(objs):
    """Rest-pose bounds of all meshes, in game axes (x, y=Blender z, z=-Blender y)."""
    bpy.context.view_layer.update()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != 'MESH':
            continue
        for v in o.data.vertices:
            p = o.matrix_world @ v.co
            q = Vector((p.x, p.z, -p.y))
            lo = Vector(min(a, b) for a, b in zip(lo, q))
            hi = Vector(max(a, b) for a, b in zip(hi, q))
    return lo, hi


def export_all(only=None, out_name='props.glb'):
    names = [n for n, _ in BUILDERS if n in PROPS and (only is None or n in only)]
    all_objs = []
    for n in names:
        all_objs += PROPS[n]['objs']
    for o in all_objs:
        if o.type == 'MESH' and o.name != 'PortalPlane':
            while o.data.uv_layers:
                o.data.uv_layers.remove(o.data.uv_layers[0])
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
        export_lights=False, export_extras=False, export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=False, export_image_format='AUTO', export_texcoords=True,
        export_normals=True, export_skins=True, export_force_sampling=True, export_optimize_animation_size=False,
        export_rest_position_armature=True,
    )
    size = os.path.getsize(path)
    manifest = {}
    total = 0
    for n in names:
        p = PROPS[n]
        lo, hi = game_bounds(p['size_objs'] or p['objs'])
        tris = stats(p['objs'])
        total += tris
        manifest[n] = {
            'width': round(hi.x - lo.x, 3), 'height': round(hi.y - lo.y, 3), 'depth': round(hi.z - lo.z, 3),
            'bounds': {'min': [round(c, 3) for c in lo], 'max': [round(c, 3) for c in hi]},
            'pivot': p['pivot'], 'clips': p['clips'], 'tris': tris,
        }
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
    for name, fn in BUILDERS:
        if only is None or name in only:
            fn()
    export_all(only, BUILD_ARGS.get('out', 'props.glb'))


if __name__ == '__main__':
    main()
