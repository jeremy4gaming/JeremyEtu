"""Journey Next / Echos - ENVIRONMENT KIT for the theme `jardins` (jade forest, amber light).

    ~/Applications/BlenderLTS/Blender.app/Contents/MacOS/Blender --background --python tools/blender/env_jardins.py
    -> wwwroot/models/journey-next/env_jardins.glb + env_jardins.json   (deterministic: fixed seeds, no randomness)

Design notes (all original):
  * TERRAIN KIT - modular, tileable pieces along X, exactly 1.0 m wide (ends 0.6 m), walking surface FLAT at Z=0,
    origin at the top centre of the BACK face (the piece spans Blender Y -2..0 -> game z 0..+2 in front of the
    camera). A grass roll rolls over the front edge and overhangs a shadowed groove; below it a strata cliff
    (shelves, embedded mossy stones, moss drips) fades from warm amber earth to a cold dark teal base, with roots
    hanging off the bottom. Every variant (A/B/C) shares the same canonical cross-section and the same seam
    colours at x = +-0.5, so any sequence of pieces tiles without a visible joint (displacement is faded out near
    the seams). The ends are the same sweep closed by a rounded dome cap.
  * BACKDROP PROPS - authored at final world scale, painted vertex colours (light-to-dark gradients, warm
    highlights, cool shadows) + deterministic baked ambient occlusion (fixed sample directions).
  * Shared helpers (Geo, noise, colour ramps, lofts, blades, AO, terrain grid builder, manifest) live in the first
    half of this file; env_galerie.py imports them (the `__main__` guard keeps the import side-effect free).
"""
import math
import os
import sys
import json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import kit

OUT = kit.OUT
EPS = 1e-3


# ----------------------------------------------------------------------------- colour (sRGB floats 0..1)
def hx(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def clamp01(v):
    return 0.0 if v < 0.0 else 1.0 if v > 1.0 else v


def mixc(a, b, t):
    t = clamp01(t)
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def mulc(c, k):
    return (clamp01(c[0] * k), clamp01(c[1] * k), clamp01(c[2] * k))


def tintc(c, t, amount):
    """Blend towards a tint colour (e.g. a warm highlight or a cool shadow)."""
    return mixc(c, t, amount)


def ramp(stops, t):
    """stops: [(pos, '#hex' | tuple)], sorted by pos. Linear in sRGB (perceptual, easy to art-direct)."""
    cols = [(p, hx(c) if isinstance(c, str) else c) for p, c in stops]
    if t <= cols[0][0]:
        return cols[0][1]
    for (p0, c0), (p1, c1) in zip(cols[:-1], cols[1:]):
        if t <= p1:
            return mixc(c0, c1, (t - p0) / max(1e-9, p1 - p0))
    return cols[-1][1]


def lin(c):
    f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (f(c[0]), f(c[1]), f(c[2]))


# ----------------------------------------------------------------------------- deterministic noise
def sstep(a, b, x):
    if b == a:
        return 0.0 if x < a else 1.0
    t = clamp01((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def _h(i, j, seed):
    n = (i * 374761393 + j * 668265263 + seed * 2147483629 + 1013904223) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n ^= n >> 16
    return n / 4294967295.0


def vnoise(x, y, seed=0, px=0):
    """Value noise in 0..1. px>0 makes the pattern repeat every `px` lattice cells along x (tileable)."""
    xi, yi = math.floor(x), math.floor(y)
    fx, fy = x - xi, y - yi
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    def at(i, j):
        return _h(i % px if px else i, j, seed)
    a, b = at(xi, yi), at(xi + 1, yi)
    c, d = at(xi, yi + 1), at(xi + 1, yi + 1)
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy


def fbm(x, y, seed=0, octaves=3, px=0):
    total, amp, norm, f = 0.0, 1.0, 0.0, 1
    for o in range(octaves):
        total += amp * vnoise(x * f, y * f, seed + o * 17, px * f if px else 0)
        norm += amp
        amp *= 0.5
        f *= 2
    return total / norm


class Rng:
    """Tiny deterministic generator (xorshift) so scripts never depend on Python's hash/random state."""
    def __init__(self, seed):
        self.s = int(_h(seed, seed * 7 + 3, 977) * 4294967295.0) | 1
        for _ in range(8):
            self.f()

    def f(self):
        s = self.s
        s ^= (s << 13) & 0xFFFFFFFF
        s ^= s >> 17
        s ^= (s << 5) & 0xFFFFFFFF
        self.s = s
        return s / 4294967296.0

    def r(self, a, b):
        return a + (b - a) * self.f()

    def pick(self, seq):
        return seq[int(self.f() * len(seq)) % len(seq)]


# ----------------------------------------------------------------------------- geometry container
class Geo:
    """Plain mesh lists (positions, sRGB colours, optional normals, faces, material slot per face)."""
    def __init__(self):
        self.v, self.c, self.n, self.a, self.f, self.m = [], [], [], [], [], []

    def vert(self, p, c=(1, 1, 1), n=None, a=1.0):
        self.v.append((p[0], p[1], p[2]))
        self.c.append(c)
        self.n.append(None if n is None else (n[0], n[1], n[2]))
        self.a.append(a)
        return len(self.v) - 1

    def face(self, *idx, m=0):
        self.f.append(tuple(idx))
        self.m.append(m)

    def add(self, other):
        base = len(self.v)
        self.v += other.v
        self.c += other.c
        self.n += other.n
        self.a += other.a
        self.f += [tuple(i + base for i in f) for f in other.f]
        self.m += other.m
        return self

    def xf(self, matrix):
        rot = matrix.to_3x3()
        self.v = [tuple(matrix @ Vector(p)) for p in self.v]
        self.n = [None if n is None else tuple((rot @ Vector(n)).normalized()) for n in self.n]
        return self

    def translate(self, d):
        return self.xf(Matrix.Translation(d))

    def mirror_x(self):
        self.v = [(-p[0], p[1], p[2]) for p in self.v]
        self.n = [None if n is None else (-n[0], n[1], n[2]) for n in self.n]
        self.f = [tuple(reversed(f)) for f in self.f]
        return self

    def tris(self):
        return sum(1 if len(f) == 3 else 2 for f in self.f)

    def fill_normals(self):
        acc = [Vector((0, 0, 0)) for _ in self.v]
        for f in self.f:
            pts = [Vector(self.v[i]) for i in f]
            nrm = Vector((0, 0, 0))
            for k in range(len(pts)):
                a, b = pts[k], pts[(k + 1) % len(pts)]
                nrm.x += (a.y - b.y) * (a.z + b.z)
                nrm.y += (a.z - b.z) * (a.x + b.x)
                nrm.z += (a.x - b.x) * (a.y + b.y)
            for i in f:
                acc[i] += nrm
        for i, n in enumerate(self.n):
            if n is None:
                acc[i].normalize() if acc[i].length > 1e-12 else None
                self.n[i] = tuple(acc[i]) if acc[i].length > 1e-12 else (0, 0, 1)
        return self

    def bounds(self):
        xs = [p[0] for p in self.v]
        ys = [p[1] for p in self.v]
        zs = [p[2] for p in self.v]
        return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))

    def paint(self, fn):
        """fn(position Vector, normal Vector, old sRGB colour) -> new sRGB colour."""
        self.c = [fn(Vector(p), Vector(n) if n else Vector((0, 0, 1)), c) for p, n, c in zip(self.v, self.n, self.c)]
        return self


# ----------------------------------------------------------------------------- shape builders
def icosphere(center, radii, seed=0, rough=0.0, freq=1.6, subdiv=1, colorfn=None, flat_bottom=0.0, squash_top=0.0):
    """Noise-displaced squashed sphere (a lump: boulder, leaf core, cap...). Returns a Geo with smooth normals."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    g = Geo()
    mapping = {}
    for v in bm.verts:
        d = v.co.normalized()
        k = 1.0 + rough * (fbm(d.x * freq + 5.3, d.y * freq + d.z * 0.7 + seed, seed, 3) - 0.5) * 2.0
        p = Vector((d.x * radii[0] * k, d.y * radii[1] * k, d.z * radii[2] * k))
        if flat_bottom and p.z < 0:
            p.z *= (1.0 - flat_bottom)
        if squash_top and p.z > 0:
            p.z *= (1.0 - squash_top)
        p = p + Vector(center)
        mapping[v.index] = g.vert(p, (1, 1, 1))
    for f in bm.faces:
        g.face(*[mapping[v.index] for v in f.verts])
    bm.free()
    g.fill_normals()
    if colorfn:
        g.paint(colorfn)
    return g


def blade(g, base, direction, length, width, droop=0.0, side=None, c0=(0.2, 0.4, 0.2), c1=(0.7, 0.9, 0.3), segs=2,
          normal=None, taper=0.85):
    """A grass blade / strand ribbon: tapered to a point, bending towards -Z by `droop`. Cheap (segs*2+1 tris)."""
    d = Vector(direction).normalized()
    if side is None:
        side = d.cross(Vector((0, -1, 0)))
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
    side = Vector(side).normalized()
    rows = []
    for k in range(segs + 1):
        t = k / segs
        centre = Vector(base) + d * (length * t) + Vector((0, 0, -1)) * (droop * length * t * t)
        w = width * (1 - t ** taper) * 0.5 if k < segs else 0.0
        c = mixc(c0, c1, t ** 0.8)
        if k < segs:
            rows.append((g.vert(centre - side * w, c, normal), g.vert(centre + side * w, c, normal)))
        else:
            rows.append((g.vert(centre, c, normal),))
    for k in range(segs):
        a, b = rows[k], rows[k + 1]
        if len(b) == 2:
            g.face(a[0], a[1], b[1], b[0])
        else:
            g.face(a[0], a[1], b[0])
    return g


def leaf_card(g, base, direction, up, length, width, c_base, c_tip, c_edge=None, lift=0.25, fold=0.18, normal=None,
              curl=0.0):
    """Folded kite leaf, 5 verts / 4 tris: base, two shoulders, a lifted midrib vertex and the tip."""
    d = Vector(direction).normalized()
    u = Vector(up).normalized()
    s = d.cross(u)
    if s.length < 1e-4:
        s = d.cross(Vector((0, 1, 0)))
    s.normalize()
    u = s.cross(d).normalized()
    b = Vector(base)
    mid = b + d * (length * 0.48)
    tip = b + d * length + u * (curl * length)
    mrib = mid + u * (length * fold)
    cl = c_edge or mixc(c_base, c_tip, 0.45)
    vb = g.vert(b, c_base, normal)
    vl = g.vert(mid - s * (width * 0.5) + u * (length * lift * 0.2), cl, normal)
    vr = g.vert(mid + s * (width * 0.5) + u * (length * lift * 0.2), cl, normal)
    vm = g.vert(mrib, mixc(c_base, c_tip, 0.55), normal)
    vt = g.vert(tip, c_tip, normal)
    g.face(vb, vm, vl)
    g.face(vb, vr, vm)
    g.face(vl, vm, vt)
    g.face(vm, vr, vt)
    return g


def tube(g, pts, r0, r1, sides=4, c0=(0.4, 0.3, 0.2), c1=(0.2, 0.15, 0.1), cap=True, wobble=0.0, seed=0):
    """Tapered swept tube through points (parallel-transport frames). Tip closed with a fan."""
    pts = [Vector(p) for p in pts]
    rings = []
    ref = Vector((0, 1, 0))
    prev_n = None
    for i, p in enumerate(pts):
        t = i / max(1, len(pts) - 1)
        tan = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_n is None:
            n = tan.cross(ref)
            if n.length < 1e-3:
                n = tan.cross(Vector((1, 0, 0)))
        else:
            n = prev_n - tan * prev_n.dot(tan)
            if n.length < 1e-4:
                n = tan.cross(Vector((1, 0, 0)))
        n.normalize()
        prev_n = n
        b = tan.cross(n)
        r = r0 + (r1 - r0) * t
        col = mixc(c0, c1, t)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            off = (n * math.cos(a) + b * math.sin(a))
            rr = r * (1 + wobble * (_h(k, i, seed) - 0.5))
            ring.append(g.vert(p + off * rr, col, off))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            a, b2 = rings[i], rings[i + 1]
            g.face(a[k], b2[k], b2[(k + 1) % sides], a[(k + 1) % sides])
    if cap:
        tipv = g.vert(pts[-1] + (pts[-1] - pts[-2]).normalized() * r1 * 0.8, c1)
        for k in range(sides):
            g.face(rings[-1][k], tipv, rings[-1][(k + 1) % sides])
    return g


def loft(g, rings, closed=True, flip=False, m=0):
    """Connect rings (lists of vertex indices of equal length) with quads."""
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        n = len(a)
        for k in range(n if closed else n - 1):
            k2 = (k + 1) % n
            f = (a[k], a[k2], b[k2], b[k])
            g.face(*(tuple(reversed(f)) if flip else f), m=m)
    return g


def lathe(profile, segments, colorfn=None, radial=None, center=(0, 0), close_top=True, close_bottom=True, m=0,
          smooth_normals=True):
    """Surface of revolution around Z. profile: [(r, z)] bottom -> top. radial(angle, z, r) can modulate r (flutes...).
    colorfn(Vector pos, Vector normal, ring index) -> sRGB colour."""
    g = Geo()
    rings = []
    for i, (r, z) in enumerate(profile):
        ring = []
        for k in range(segments):
            a = 2 * math.pi * k / segments
            rr = radial(a, z, r) if radial else r
            p = Vector((center[0] + rr * math.cos(a), center[1] + rr * math.sin(a), z))
            ring.append(g.vert(p, (1, 1, 1)))
        rings.append(ring)
    loft(g, rings, closed=True, flip=True, m=m)
    if close_bottom and profile[0][0] > 1e-6:
        c = g.vert((center[0], center[1], profile[0][1]), (1, 1, 1), (0, 0, -1))
        for k in range(segments):
            g.face(rings[0][k], rings[0][(k + 1) % segments], c, m=m)
    if close_top and profile[-1][0] > 1e-6:
        c = g.vert((center[0], center[1], profile[-1][1]), (1, 1, 1), (0, 0, 1))
        for k in range(segments):
            g.face(rings[-1][(k + 1) % segments], rings[-1][k], c, m=m)
    g.fill_normals()
    if colorfn:
        for ri, ring in enumerate(rings):
            for idx in ring:
                g.c[idx] = colorfn(Vector(g.v[idx]), Vector(g.n[idx]), ri)
    return g


def box_geo(center, size, color=(0.5, 0.5, 0.5), bevel=0.0, m=0):
    """Axis-aligned box (flat shaded, 12 tris) with an optional chamfer implemented as a second inset ring."""
    cx, cy, cz = center
    hx_, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    g = Geo()
    corners = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
    quads = [((0, 3, 2, 1), (0, 0, -1)), ((4, 5, 6, 7), (0, 0, 1)), ((0, 1, 5, 4), (0, -1, 0)),
             ((2, 3, 7, 6), (0, 1, 0)), ((1, 2, 6, 5), (1, 0, 0)), ((3, 0, 4, 7), (-1, 0, 0))]
    for idxs, n in quads:
        ids = [g.vert((cx + corners[i][0] * hx_, cy + corners[i][1] * hy, cz + corners[i][2] * hz), color, n) for i in idxs]
        g.face(*ids, m=m)
    return g


# ----------------------------------------------------------------------------- ambient occlusion (deterministic)
def _fib_dirs(n):
    out = []
    for k in range(n):
        u = (k + 0.5) / n
        r = math.sqrt(u)
        phi = k * 2.399963229728653
        out.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1.0 - u))))
    return out


def bake_ao(geos, occluders=(), rays=20, dist=0.5, strength=0.65, bias=0.012, only=None):
    """Multiply linear-ish AO into every Geo's sRGB colours (kept in sRGB: occ applied as a luminance factor).
    geos: list of Geo; occluders: list of (Geo, Vector offset) that only occlude. Fixed ray directions => seams match."""
    verts, tris = [], []
    def feed(g, off):
        base = len(verts)
        verts.extend((p[0] + off.x, p[1] + off.y, p[2] + off.z) for p in g.v)
        for f in g.f:
            for k in range(1, len(f) - 1):
                tris.append((base + f[0], base + f[k], base + f[k + 1]))
    for g in geos:
        feed(g, Vector((0, 0, 0)))
    for g, off in occluders:
        feed(g, Vector(off))
    tree = BVHTree.FromPolygons(verts, tris)
    dirs = _fib_dirs(rays)
    for gi, g in enumerate(geos):
        if only is not None and gi not in only:
            continue
        g.fill_normals()
        for i, p in enumerate(g.v):
            n = Vector(g.n[i])
            up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
            t = n.cross(up).normalized()
            bt = n.cross(t)
            origin = Vector(p) + n * bias
            hit = 0.0
            for dx, dy, dz in dirs:
                d = t * dx + bt * dy + n * dz
                loc, nor, idx, dd = tree.ray_cast(origin, d, dist)
                if loc is not None:
                    hit += 1.0 - 0.45 * (dd / dist)
            occ = 1.0 - strength * (hit / rays)
            c = g.c[i]
            g.c[i] = (c[0] * occ, c[1] * occ, c[2] * occ)


# ----------------------------------------------------------------------------- Blender object creation
_MATS = {}


def mat(name, color='#ffffff', rough=0.8, metal=0.0, emissive=None, strength=0.0, vc=True, double=False, blend=False):
    if name in _MATS:
        return _MATS[name]
    m = kit.material(name, color, rough, metal, emissive, strength, vertex_colors=vc)
    if double:
        m.use_backface_culling = False
    if blend:
        # vertex alpha drives transparency; the exporter writes alphaMode BLEND
        nodes, links = m.node_tree.nodes, m.node_tree.links
        bsdf = nodes['Principled BSDF']
        for node in nodes:
            if node.bl_idname == 'ShaderNodeVertexColor':
                links.new(node.outputs['Alpha'], bsdf.inputs['Alpha'])
        m.blend_method = 'BLEND'
        m.surface_render_method = 'BLENDED'
        m.use_backface_culling = False
        m.show_transparent_back = False
    _MATS[name] = m
    return m


def to_object(name, geo, materials, smooth=True, custom_normals=True):
    geo.fill_normals()
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(geo.v, [], geo.f)
    mesh.update()
    for m in materials:
        mesh.materials.append(m)
    if len(materials) > 1 or any(geo.m):
        mesh.polygons.foreach_set('material_index', geo.m)
    if smooth:
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    attr = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    flat = []
    for c, a in zip(geo.c, geo.a):
        l = lin(c)
        flat += [l[0], l[1], l[2], a]
    attr.data.foreach_set('color', flat)
    if custom_normals:
        mesh.normals_split_custom_set_from_vertices([tuple(n) for n in geo.n])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


# ----------------------------------------------------------------------------- manifest
MANIFEST = {}


def describe(name, geo_or_obj, pivot, note, extra=None):
    if isinstance(geo_or_obj, Geo):
        lo, hi = geo_or_obj.bounds()
        tris = geo_or_obj.tris()
    else:
        vs = [tuple(v.co) for v in geo_or_obj.data.vertices]
        lo = tuple(min(v[i] for v in vs) for i in range(3))
        hi = tuple(max(v[i] for v in vs) for i in range(3))
        geo_or_obj.data.calc_loop_triangles()
        tris = len(geo_or_obj.data.loop_triangles)
    # Blender (x, y, z) -> game (x, z, -y)
    gmin = [lo[0], lo[2], -hi[1]]
    gmax = [hi[0], hi[2], -lo[1]]
    entry = {
        'width': round(hi[0] - lo[0], 3), 'height': round(hi[2] - lo[2], 3), 'depth': round(hi[1] - lo[1], 3),
        'pivot': pivot, 'note': note, 'tris': tris,
        'min': [round(v, 3) for v in gmin], 'max': [round(v, 3) for v in gmax],
    }
    if extra:
        entry.update(extra)
    MANIFEST[name] = entry


def write_manifest(filename):
    path = os.path.join(OUT, filename)
    os.makedirs(OUT, exist_ok=True)
    with open(path, 'w') as fh:
        json.dump(MANIFEST, fh, indent=1, sort_keys=False)
    print('MANIFEST', path)


# ----------------------------------------------------------------------------- terrain framework
def tn(x, y, seed, px):
    """Tileable noise along x (period 1 m): px lattice cells per metre."""
    return vnoise(x * px, y, seed, px)


def tfbm(x, y, seed, px, octaves=3):
    return fbm(x * px, y, seed, octaves, px)


def contour_normals(rows):
    for i, r in enumerate(rows):
        a, b = rows[max(0, i - 1)], rows[min(len(rows) - 1, i + 1)]
        ty, tz = b['y'] - a['y'], b['z'] - a['z']
        ln = math.hypot(ty, tz) or 1.0
        r['ny'], r['nz'] = tz / ln, -ty / ln
    return rows


def cap_warp(xc, radius, anchor_y, anchor_z):
    """Rounded end cap for x < xc: scales the cross-section about (anchor_y, anchor_z) by cos(theta) while x keeps its
    value (columns are spaced at xc - R sin(theta)), i.e. a quarter-ellipsoid dome. The top plane stays at z=0."""
    def warp(p):
        t = (xc - p.x) / radius
        if t <= 0.0:
            return p
        c = math.sqrt(max(0.0, 1.0 - min(t, 1.0) ** 2))
        return Vector((p.x, anchor_y + (p.y - anchor_y) * c, anchor_z + (p.z - anchor_z) * c))
    return warp


def cap_columns(xc, radius, thetas=(86, 75, 60, 42, 22)):
    return [xc - radius * math.sin(math.radians(t)) for t in thetas]


def build_surface(theme, kind, variant, xs, warp=None, tip=None, side_seed=0):
    """Quad grid over xs x rows. Positions come from theme.offset(), normals by finite differences of the same
    analytic function (so seam vertices of neighbouring pieces get identical normals). Returns (Geo, grid indices)."""
    rows = theme.rows(kind)
    contour_normals(rows)
    n_rows = len(rows)
    def pos(x, i):
        r = rows[i]
        dy, dz = theme.offset(kind, variant, x, r, i)
        p = Vector((x, r['y'] + dy, r['z'] + dz))
        return warp(p) if warp else p
    g = Geo()
    grid = []
    for x in xs:
        col = []
        for i in range(n_rows):
            p = pos(x, i)
            dx = pos(x + EPS, i) - pos(x - EPS, i)
            i0, i1 = max(0, i - 1), min(n_rows - 1, i + 1)
            dr = pos(x, i1) - pos(x, i0)
            nrm = dr.cross(dx)
            if nrm.length < 1e-9:
                nrm = Vector((0, -1, 0))
            nrm.normalize()
            col.append(g.vert(p, theme.color(kind, variant, x, rows[i], p, nrm), nrm))
        grid.append(col)
    for j in range(len(xs) - 1):
        for i in range(n_rows - 1):
            g.face(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])
    if tip is not None:
        # close the dome at the tip with a fan
        first = grid[0]
        tv = g.vert(tip, theme.color(kind, variant, tip[0], rows[n_rows // 2], Vector(tip), Vector((-1, 0, 0))), (-1, 0, 0))
        for i in range(n_rows - 1):
            g.face(first[i + 1], first[i], tv)
    return g, grid


def build_piece(theme, kind, variant, seam_cache):
    """kind: ground_mid | ground_end | ledge_mid | ledge_end. Returns (Geo, extra dict)."""
    is_end = kind.endswith('_end')
    family = kind.split('_')[0]
    if is_end:
        width, radius = 0.6, 0.6
        xc = 0.3                      # the whole 0.6 m is the rounded cap; x=+0.3 is the canonical seam (no warp there)
        xs = sorted(cap_columns(xc, radius, (86, 78, 68, 57, 46, 35, 24, 12)) + [xc])
        anchor = (-1.0, 0.0) if family == 'ground' else (-1.0, -0.4)
        warp = cap_warp(xc, radius, anchor[0], anchor[1])
        tip = (xc - radius, anchor[0], anchor[1])
        grid_geo, grid = build_surface(theme, kind, variant, xs, warp, tip)
        mid_geo, _ = build_surface(theme, family + '_mid', 0, [-0.5 + k * 0.125 for k in range(9)])
        occluders = [(mid_geo, Vector((0.8, 0, 0)))]
        x_lo, x_hi = -0.3, 0.3
    else:
        xs = theme.columns(kind)
        grid_geo, grid = build_surface(theme, kind, variant, xs)
        occluders = [(grid_geo, Vector((-1, 0, 0))), (grid_geo, Vector((1, 0, 0)))]
        x_lo, x_hi = -0.5, 0.5
    decor = theme.decor(kind, variant, x_lo, x_hi)
    if is_end:
        decor.v = [tuple(warp(Vector(p))) for p in decor.v]
    bake_ao([grid_geo, decor], occluders, rays=theme.ao_rays, dist=theme.ao_dist, strength=theme.ao_strength)
    # seam colours: identical canonical values at x = +-0.5 (and the joined edge of the ends)
    key = family
    if not is_end:
        n_rows = len(grid[0])
        canon = []
        for i in range(n_rows):
            a, b = grid_geo.c[grid[0][i]], grid_geo.c[grid[-1][i]]
            canon.append(mixc(a, b, 0.5))
        if key not in seam_cache:
            seam_cache[key] = canon
        canon = seam_cache[key]
        for i in range(n_rows):
            grid_geo.c[grid[0][i]] = canon[i]
            grid_geo.c[grid[-1][i]] = canon[i]
    else:
        canon = seam_cache.get(key)
        if canon:
            for i in range(len(grid[-1])):
                grid_geo.c[grid[-1][i]] = canon[i]
    g = Geo()
    g.add(grid_geo)
    g.add(decor)
    return g


class TerrainTheme:
    """Base class: rows (rest cross-section), offset (displacement), color, decor. Subclassed by each theme."""
    name = 'base'
    ao_rays, ao_dist, ao_strength = 20, 0.5, 0.7

    def window(self, kind, x, edge=0.2):
        """0 at the tile seams, 1 inside: displacement and wobble are faded out so pieces join seamlessly."""
        if kind.endswith('_end'):
            return sstep(0.0, edge, 0.3 - x)
        return sstep(0.0, edge, 0.5 - abs(x))

    def columns(self, kind):
        return [-0.5 + k * 0.125 for k in range(9)]


def roll_rows(rows, yc, zc, ry, rz, phis):
    for phi in phis:
        a = math.radians(phi)
        rows.append(dict(y=yc - ry * math.sin(a), z=zc + rz * math.cos(a), tag='roll', phi=phi))


def roll_point(yc, zc, ry, rz, phi):
    a = math.radians(phi)
    return yc - ry * math.sin(a), zc + rz * math.cos(a)


GROUND_STRATA = (-1.45, -2.5, -3.45, -4.35, -5.2)


class JardinsTheme(TerrainTheme):
    name = 'jardins'
    ao_rays, ao_dist, ao_strength = 22, 0.55, 0.78
    ROLL = dict(yc=-1.70, zc=-0.23, ry=0.30, rz=0.23)
    LROLL = dict(yc=-1.74, zc=-0.15, ry=0.25, rz=0.15)

    # --- rest cross-sections (identical for every variant so the seams agree)
    def rows(self, kind):
        fam = kind.split('_')[0]
        rows = []
        add = lambda y, z, tag, **kw: rows.append(dict(y=y, z=z, tag=tag, **kw))
        add(0.0, 0.0, 'top'); add(-0.9, 0.0, 'top'); add(-1.45, 0.0, 'top')
        if fam == 'ground':
            roll_rows(rows, phis=[0, 28, 56, 84, 112, 140, 168], **self.ROLL)
            add(-1.60, -0.53, 'under')
            zs = [-0.74 - 0.27 * k for k in range(20) if -0.74 - 0.27 * k > -5.72]
            keep = [z for z in zs if all(abs(z - b) > 0.13 for b in GROUND_STRATA)]
            for b in GROUND_STRATA:
                keep += [b + 0.022, b - 0.022]
            tops = (-0.6,) + GROUND_STRATA
            bots = GROUND_STRATA + (-5.9,)
            for z in sorted(keep, reverse=True):
                idx = sum(1 for bb in GROUND_STRATA if bb > z)
                t = clamp01((tops[idx] - z) / (tops[idx] - bots[idx]))
                add(-1.84 + 0.045 * math.sin(z * 1.3) + 0.06 * t, z, 'face', strata_t=t)
            add(-1.80, -5.95, 'bottom', bf=0.1)
            add(-1.66, -6.2, 'bottom', bf=0.45)
            add(-1.35, -6.42, 'bottom', bf=0.85)
            add(-0.8, -6.5, 'bottom', bf=1.0)
            add(0.0, -6.5, 'bottom', bf=1.0)
        else:
            roll_rows(rows, phis=[0, 30, 60, 90, 120, 150, 172], **self.LROLL)
            add(-1.63, -0.37, 'under')
            add(-1.80, -0.52, 'lface')
            add(-1.80, -0.66, 'belly', bf=0.25)
            add(-1.68, -0.80, 'belly', bf=0.6)
            add(-1.45, -0.92, 'belly', bf=0.9)
            add(-1.05, -0.99, 'belly', bf=1.0)
            add(-0.55, -0.9, 'belly', bf=0.9)
            add(0.0, -0.6, 'belly', bf=0.5)
        return rows

    def offset(self, kind, variant, x, r, i):
        w = self.window(kind, x)
        s = variant * 13 + 3
        tag = r['tag']
        fam = kind.split('_')[0]
        ny, nz = r['ny'], r['nz']
        dy = dz = 0.0
        if tag == 'roll':
            amt = 0.06 * (tfbm(x, r['phi'] * 0.01, s, 3, 2) - 0.5) * 2 * w * math.sin(math.radians(r['phi']))
            dy, dz = ny * amt, nz * amt
        elif tag in ('face', 'under', 'lface'):
            amt = 0.05 * (tfbm(x, r['z'] * 1.3, s + 4, 3, 3) - 0.5) * 2 * w
            dy, dz = ny * amt, nz * amt
            # strata lines wobble up and down (zero at the seams and at the lip)
            if tag == 'face':
                wob = 0.075 * (tn(x, math.floor(r['z'] * 0.9 + 0.5) + variant, s + 9, 2) - 0.5) * 2 * w
                dz += wob * sstep(0.7, 1.5, -r['z'])
        elif tag == 'bottom':
            scallop = (0.55 * tn(x, 3.1, s + 21, 3) + 0.25 * tn(x, 7.2, s + 5, 5)) * w
            dz = -scallop * r['bf']
            dy = -0.12 * (tn(x, 1.3, s + 31, 2) - 0.5) * w * r['bf']
        elif tag == 'belly':
            bump = (0.35 + 0.65 * tn(x, 5.0, s + 41, 2)) * w
            dz = r['z'] * 0.5 * bump * r['bf']
            dy = ny * 0.03 * (tn(x, r['z'], s + 3, 4) - 0.5) * w
        return dy, dz

    # --- painting
    def color(self, kind, variant, x, r, p, n, ):
        tag = r['tag']
        s = variant * 13 + 3
        fam = kind.split('_')[0]
        grain = tn(x, p.z * 3.0, s + 2, 6)
        if tag == 'top':
            return ramp([(0, '#7cb64a'), (1, '#a9d95a')], n.z)
        if tag == 'roll':
            phi = r['phi']
            c = ramp([(0, '#d6ee76'), (40, '#b3dc55'), (85, '#86c24a'), (130, '#47934a'), (172, '#21593d')], phi)
            c = mixc(c, hx('#f1f59a'), 0.30 * clamp01(1.4 * (tn(x, phi * 0.02, s, 5) - 0.45)) * (1 - phi / 180))
            c = mixc(c, hx('#2f7e4b'), 0.25 * (tn(x, 4.0 + phi * 0.01, s + 8, 4)))
            return c
        if tag == 'under':
            return mixc(hx('#26402c'), hx('#1c3228'), grain)
        if fam == 'ground':
            d = -p.z
            if tag == 'bottom':
                c = ramp([(5.8, '#2f4850'), (6.5, '#1f3840')], d)
                return mixc(c, hx('#3a4b4a'), 0.2 * grain)
            earth = ramp([(0.5, '#54412c'), (0.9, '#a9784a'), (2.0, '#93694a'), (3.2, '#7a5b50'), (4.5, '#5b5256'),
                          (5.6, '#3e4d58'), (6.4, '#274350')], d)
            band = int(sum(1 for b in GROUND_STRATA if p.z < b))
            tone = [1.0, 1.1, 0.92, 1.06, 0.9, 0.98][band % 6]
            earth = mulc(earth, tone)
            # hue shift per band: warm ochre ... cold slate
            earth = mixc(earth, hx('#cf9a55'), 0.14 * (band % 2) * (1 - sstep(1.0, 5.0, d)))
            earth = mixc(earth, hx('#2c5a62'), 0.16 * sstep(2.0, 6.0, d))
            # shelf light line / shadow line
            near = min((abs(p.z - b) for b in GROUND_STRATA), default=9)
            for b in GROUND_STRATA:
                if abs(p.z - b) < 0.05:
                    earth = mixc(earth, hx('#e0b56e') if p.z > b else hx('#1f1a18'), 0.45 if d < 4.5 else 0.25)
            earth = mulc(earth, 0.88 + 0.16 * grain + 0.14 * (tn(x, p.z * 0.25, s + 11, 9) - 0.5))
            moss = clamp01(1.8 * (tfbm(x, p.z * 1.1, s + 6, 4, 2) - 0.46)) * (1 - sstep(0.7, 2.6, d))
            moss = max(moss, 0.55 * (1 - sstep(0.62, 1.1, d)))
            earth = mixc(earth, ramp([(0, '#4d8a43'), (1, '#8fbf4f')], 1 - d / 2.2), moss * 0.9)
            return earth
        # ledge body
        if tag == 'lface':
            c = mixc(hx('#8a5c36'), hx('#a97545'), grain)
            return mixc(c, hx('#5b9a45'), 0.32 * clamp01(1.6 * (tn(x, 2.2, s + 6, 4) - 0.5)))
        c = ramp([(-0.5, '#92683c'), (-0.78, '#664a38'), (-1.0, '#34474b')], p.z)
        c = mulc(c, 0.9 + 0.2 * tn(x, p.z * 6, s + 12, 3))
        return mixc(c, hx('#4f8a47'), 0.3 * clamp01(1.6 * (tn(x, p.z * 2, s + 3, 5) - 0.5)))

    # --- decor: embedded stones, grass tufts, hanging fringe, roots, vines with leaves, flowers
    def decor(self, kind, variant, x_lo, x_hi):
        rng = Rng(variant * 101 + (7 if kind.endswith('_end') else 3) + (50 if kind.startswith('ledge') else 0))
        fam = kind.split('_')[0]
        end = kind.endswith('_end')
        g = Geo()
        R = self.ROLL if fam == 'ground' else self.LROLL
        lo, hi = x_lo + (0.06 if not end else 0.0), x_hi - 0.08
        # ---- embedded stones (ground only): one big boulder + pebbles, deep ones darker and bluer
        if fam == 'ground':
            placed = []
            if not end:
                # hand-placed per variant so neighbouring tiles never repeat the same band
                plan = {0: [(-0.2, 1.7, 0.34, 0.2, 3), (0.26, 3.8, 0.11, 0.08, 2), (-0.3, 5.0, 0.12, 0.09, 2)],
                        1: [(0.15, 3.3, 0.38, 0.22, 3), (-0.27, 1.35, 0.1, 0.07, 2), (0.3, 4.7, 0.12, 0.08, 2)],
                        2: [(0.0, 4.6, 0.36, 0.2, 3), (-0.3, 2.3, 0.11, 0.08, 2), (0.28, 1.25, 0.09, 0.07, 2)]}[variant % 3]
                placed = list(plan)
            else:
                placed = [(rng.r(lo + 0.25, hi - 0.2), rng.r(1.6, 4.5), 0.24, 0.16, 3), (rng.r(lo + 0.25, hi - 0.2), rng.r(1.2, 5.0), 0.09, 0.07, 2)]
            for sx, sd, rx, rz, sub in placed:
                cz = -sd
                yf = -1.84 + 0.045 * math.sin(cz * 1.3) + 0.03
                deep = sstep(1.5, 6.0, sd)
                seed = int(sx * 100) + int(sd * 10)
                def stone_color(p, n, c, cz=cz, rz=rz, deep=deep, seed=seed):
                    h = clamp01((p.z - cz) / rz * 0.5 + 0.5)
                    base = ramp([(0, '#44595c'), (0.5, '#86a09a'), (1, '#bccdb6')], h)
                    base = mixc(base, hx('#30505a'), 0.5 * deep)
                    moss = clamp01((n.z - 0.1) * 2.2) * clamp01(1.6 * (vnoise(p.x * 9, p.z * 9, seed, 0) - 0.25))
                    base = mixc(base, ramp([(0, '#4f8a42'), (1, '#a3d05a')], h), moss * (0.9 - 0.5 * deep))
                    return base
                g.add(icosphere((sx, yf - rx * 0.12, cz), (rx, 0.1 + rx * 0.35, rz), seed=seed, rough=0.16, subdiv=sub,
                                colorfn=stone_color, flat_bottom=0.1, freq=1.8))
        # ---- top tufts standing on the roll (blades)
        n_tufts = 9 if not end else 6
        tint_tips = ['#d0ea6a', '#b9e05d', '#e2f08a', '#9fd45a']
        for k in range(n_tufts):
            tx = lo + (hi - lo) * ((k + rng.r(0.15, 0.85)) / n_tufts)
            phi = rng.r(4, 58)
            ty, tz = roll_point(R['yc'], R['zc'], R['ry'], R['rz'], phi)
            for b in range(3):
                lean = rng.r(-0.55, 0.55)
                length = rng.r(0.13, 0.3) * (1.0 if b else 1.2)
                blade(g, (tx + rng.r(-0.025, 0.025), ty, tz - 0.03), (lean, rng.r(-0.25, 0.1), 1.0), length, rng.r(0.055, 0.085),
                      droop=rng.r(0.0, 0.35), side=(1, 0.0, 0.0), c0=hx('#2f7338'), c1=hx(rng.pick(tint_tips)), segs=2,
                      normal=(lean * 0.3, -0.35, 0.9))
        # ---- hanging fringe under the front of the roll
        n_fr = 13 if not end else 7
        for k in range(n_fr):
            fx = lo + (hi - lo) * ((k + rng.r(0.1, 0.9)) / n_fr)
            phi = rng.r(105, 160)
            fy, fz = roll_point(R['yc'], R['zc'], R['ry'], R['rz'], phi)
            blade(g, (fx, fy - 0.01, fz + 0.02), (rng.r(-0.3, 0.3), -0.35, -1.0), rng.r(0.16, 0.36) if fam == 'ground' else rng.r(0.12, 0.26),
                  rng.r(0.06, 0.1), droop=-0.2, side=(1, 0, 0), c0=hx('#2f6d3b'), c1=hx(rng.pick(['#9fd45a', '#c4e56a', '#7fbf4c'])),
                  segs=2, normal=(0, -0.85, 0.2))
        # ---- hanging roots
        if fam == 'ground':
            n_roots = 3 if not end else 3
            for k in range(n_roots):
                rx0 = lo + (hi - lo) * ((k + rng.r(0.2, 0.8)) / n_roots)
                ln = rng.r(0.7, 1.9)
                a = rng.r(-0.25, 0.25)
                pts = [(rx0, -1.5, -6.25), (rx0 + a * 0.3, -1.55, -6.25 - ln * 0.33), (rx0 - a * 0.4, -1.6, -6.25 - ln * 0.66),
                       (rx0 + a, -1.65, -6.25 - ln)]
                tube(g, pts, 0.07, 0.012, sides=4, c0=hx('#5d4430'), c1=hx('#b98e5c'), wobble=0.25, seed=k)
            # vine hanging down the face from under the lip, with leaves
            n_v = [1, 0, 1][variant % 3] if not end else 2
            for k in range(n_v):
                vx = lo + (hi - lo) * ((k + rng.r(0.25, 0.75)) / n_v)
                ln = rng.r(1.4, 2.6)
                sw = rng.r(0.15, 0.3) * rng.pick((-1, 1))
                pts = [(vx, -1.74, -0.46)]
                for j in range(1, 6):
                    t = j / 5
                    pts.append((vx + sw * math.sin(t * 3.2), -1.9 - 0.02 * j, -0.46 - ln * t))
                tube(g, pts, 0.032, 0.012, sides=4, c0=hx('#3d6b3a'), c1=hx('#5f9a45'), cap=True)
                for j in range(1, 6):
                    pj = Vector(pts[j])
                    sgn = 1 if j % 2 else -1
                    leaf_card(g, pj, (sgn * 0.8, -0.35, -0.55), (0, -1, 0.3), rng.r(0.2, 0.3), rng.r(0.13, 0.19),
                              hx('#2f7338'), hx(rng.pick(['#a7d95c', '#c0e468', '#8cc84f'])), normal=(sgn * 0.3, -0.7, 0.3))
        else:
            n_roots = 3
            for k in range(n_roots):
                rx0 = lo + (hi - lo) * ((k + rng.r(0.2, 0.8)) / n_roots)
                ln = rng.r(0.45, 1.2)
                a = rng.r(-0.2, 0.2)
                z0 = -0.85
                pts = [(rx0, -1.4, z0), (rx0 + a * 0.3, -1.45, z0 - ln * 0.33), (rx0 - a * 0.4, -1.5, z0 - ln * 0.66), (rx0 + a, -1.55, z0 - ln)]
                tube(g, pts, 0.05, 0.01, sides=4, c0=hx('#4d3a2a'), c1=hx('#b98e5c'), wobble=0.25, seed=k)
            # a hanging leaf spray
            lx = rng.r(lo + 0.15, hi - 0.15)
            for j in range(4):
                sgn = 1 if j % 2 else -1
                leaf_card(g, (lx, -1.7, -0.3 - j * 0.12), (sgn * 0.7, -0.4, -0.7), (0, -1, 0.4), rng.r(0.2, 0.32), rng.r(0.12, 0.18),
                          hx('#2f7338'), hx(rng.pick(['#a7d95c', '#c0e468', '#8cc84f'])), normal=(sgn * 0.3, -0.7, 0.3))
        # ---- flowers on the lip (variant dependent)
        n_fl = {0: 0, 1: 2, 2: 1}[variant % 3] if not end else 1
        for k in range(n_fl):
            fx = rng.r(lo + 0.15, hi - 0.1)
            ty, tz = roll_point(R['yc'], R['zc'], R['ry'], R['rz'], rng.r(14, 40))
            petal = rng.pick(['#fff0c8', '#f59aa8', '#ffc65a', '#e98a6a'])
            h = rng.r(0.16, 0.26)
            tube(g, [(fx, ty, tz - 0.02), (fx + 0.015, ty, tz + h * 0.5), (fx + 0.03, ty - 0.01, tz + h)], 0.012, 0.008, sides=3,
                 c0=hx('#356b36'), c1=hx('#5f9a45'), cap=False)
            ctr = Vector((fx + 0.03, ty - 0.02, tz + h))
            for q in range(5):
                a = q * 2 * math.pi / 5 + 0.3
                leaf_card(g, ctr, (math.cos(a), -0.35, math.sin(a)), (0, -1, 0), 0.075, 0.06, hx('#ffe9a0'), hx(petal), fold=0.05, normal=(0, -1, 0.1))
        # ---- leafy sprigs standing on the lip
        for k in range(2 if not end else 1):
            sx = rng.r(lo + 0.12, hi - 0.1)
            phi = rng.r(8, 40)
            sy, sz = roll_point(R['yc'], R['zc'], R['ry'], R['rz'], phi)
            for j in range(4):
                a = rng.r(-0.8, 0.8)
                leaf_card(g, (sx, sy, sz - 0.03), (math.sin(a) * 0.9, -0.1 - 0.2 * rng.f(), 1.0), (0, -1, 0.15), rng.r(0.2, 0.34), rng.r(0.1, 0.15),
                          hx('#2a6d39'), hx(rng.pick(['#b3e060', '#9ad456', '#cdea72'])), fold=0.12, normal=(math.sin(a) * 0.4, -0.5, 0.8))
        # keep every decor vertex inside the tile (exact 1.0 m / 0.6 m widths)
        g.v = [(min(x_hi - 0.004, max(x_lo + 0.004, p[0])), p[1], p[2]) for p in g.v]
        return g


# ============================================================================= JARDINS BUILD
def build_terrain(theme, seam_cache, material=None):
    parts = []
    terrain_mat = material or jmat()
    specs = [('GroundMid_A', 'ground_mid', 0), ('GroundMid_B', 'ground_mid', 1), ('GroundMid_C', 'ground_mid', 2),
             ('GroundEndL', 'ground_end', 0), ('GroundEndR', 'ground_end', 1),
             ('LedgeMid_A', 'ledge_mid', 0), ('LedgeMid_B', 'ledge_mid', 1),
             ('LedgeEndL', 'ledge_end', 0), ('LedgeEndR', 'ledge_end', 1)]
    for name, kind, variant in specs:
        g = build_piece(theme, kind, variant, seam_cache)
        if name.endswith('EndR'):
            g.mirror_x()
        obj = to_object(name, g, [terrain_mat])
        parts.append(obj)
        fam = 'ground' if kind.startswith('ground') else 'ledge'
        note = {
            'GroundMid': 'tileable 1 m, top flat at y=0, front lip at z~+2.0 (spans z 0..2), body 6.5 m deep; any A/B/C order tiles',
            'GroundEnd': '0.6 m rounded cliff end, joins a GroundMid on its inner side; ' + ('left end (cap at -x)' if name.endswith('L') else 'right end (cap at +x)'),
            'LedgeMid': 'tileable 1 m one-way ledge, 0.38 m slab + organic belly down to ~0.9 m, top flat at y=0',
            'LedgeEnd': '0.6 m rounded ledge end, ' + ('left end (cap at -x)' if name.endswith('L') else 'right end (cap at +x)'),
        }[name[:-2] if name[-1] in 'ABC' else name[:-1]]
        describe(name, obj, 'top-centre of the back face (x centre, y=0 back, z=0 top surface)', note)
    return parts



# ============================================================================= BACKDROP PROPS (shared helpers)
LDIR = Vector((-0.45, -0.55, 0.70)).normalized()   # key light from the upper-left-front (game x-, y+, z+)


def lit(n):
    return max(0.0, n.dot(LDIR))


def set_mat(g, idx):
    g.m = [idx] * len(g.f)
    return g


def fib_sphere(k, n):
    z = 1 - 2 * (k + 0.5) / n
    r = math.sqrt(max(0.0, 1 - z * z))
    a = k * 2.399963229728653
    return Vector((r * math.cos(a), r * math.sin(a), z))


def prop(name, geos, mats, pivot, note, ao=(16, 0.6, 0.6), extra=None):
    g = Geo()
    for x in geos:
        g.add(x)
    if ao:
        bake_ao([g], rays=ao[0], dist=ao[1], strength=ao[2])
    obj = to_object(name, g, mats)
    describe(name, obj, pivot, note, extra)
    return obj


def leaf_ramp(t):
    return ramp([(0, '#1b4a45'), (0.28, '#28704c'), (0.5, '#44984b'), (0.7, '#80c352'), (0.88, '#c3e468'), (1.0, '#f2f8a2')],
                clamp01(t))


def jmat():
    return mat('Env_Jardins', '#ffffff', rough=0.82, vc=True, double=True)


# ----------------------------------------------------------------------------- giant trunks
def build_trunk(name, seed, r_mid, fins, knots, lean, height=26.0):
    SEG = 56
    hs = [-0.6, 0.0, 0.3, 0.6, 1.0, 1.5, 2.1, 2.8, 3.6, 4.6, 5.8, 7.2, 8.8, 10.5, 12.3, 14.2, 16.2, 18.2, 20.2, 22.2, 24.2, height]
    rng = Rng(seed)
    def radius(phi, h):
        hh = max(h, 0.0)
        base = r_mid * (1.06 - 0.16 * min(1.0, hh / height))
        flare = 0.30 * r_mid * math.exp(-hh / 2.4)
        extra = 0.0
        for phk, lk, hk, wk in fins:
            if hh < hk:
                d = (phi - phk + math.pi) % (2 * math.pi) - math.pi
                u = d / wk
                if abs(u) < 1:
                    extra += lk * ((1 - hh / hk) ** 2.2) * (1 - u * u) ** 2
        warp = 3.2 * (fbm(hh * 0.09 + seed, phi * 1.3 + 7, seed, 2) - 0.5)
        s = math.sin(phi * 13 + warp + 0.25 * hh * 0.1)
        s2 = math.sin(phi * 31 + 2.0 * warp + 1.3)
        ridge = 0.5 + 0.5 * s
        bark = -0.22 * (1 - ridge) ** 3 + 0.08 * ridge + 0.035 * s2 + 0.14 * (fbm(phi * 2.0 + 3, hh * 0.18, seed + 2, 3) - 0.5)
        return base + flare + extra + bark, ridge
    def point(phi, h):
        r, ridge = radius(phi, h)
        sy = math.sin(phi) * r
        sy *= 1.0 - 0.52 * sstep(-0.15, 0.55, math.sin(phi))
        cx = lean * math.sin(max(h, 0.0) / height * math.pi * 0.9)
        return Vector((cx + math.cos(phi) * r, sy, h)), ridge
    g = Geo()
    meta, rings = [], []
    for h in hs:
        ring = []
        for k in range(SEG):
            phi = -math.pi + 2 * math.pi * k / SEG
            p, ridge = point(phi, h)
            ring.append(g.vert(p))
            meta.append((phi, h, ridge))
        rings.append(ring)
    loft(g, rings, closed=True, flip=True)
    cap = g.vert((lean * math.sin(0.9 * math.pi), 0, height + 0.2), hx('#2a2420'))
    meta.append((0, height, 0.5))
    for k in range(SEG):
        g.face(rings[-1][(k + 1) % SEG], rings[-1][k], cap)
    g.fill_normals()
    for i in range(len(g.v)):
        phi, h, ridge = meta[i]
        n = Vector(g.n[i])
        L = lit(n)
        crack = clamp01(1.0 - 9.0 * abs(fbm(phi * 5.0, h * 1.1, seed + 9, 2) - 0.5))
        tone = 0.12 + 0.42 * L + 0.46 * ridge - 0.22 * crack
        tone *= 0.82 + 0.18 * sstep(0.0, 8.0, h)
        c = ramp([(0, '#1a1618'), (0.3, '#43332e'), (0.55, '#74583f'), (0.8, '#b08555'), (1.0, '#e8bd78')], tone)
        c = mixc(c, hx('#244850'), 0.34 * (1 - L) * (1 - ridge))
        m = clamp01(3.0 * (fbm(phi * 2.0 + seed, h * 0.3, seed, 3) - 0.47)) + 0.9 * (1 - sstep(0.6, 7.5, h)) * (0.45 + 0.55 * fbm(phi * 3, h * 0.5, seed + 4, 2))
        m = clamp01(m) + 0.6 * clamp01(n.z * 1.6)
        m = clamp01(m) * (0.45 + 0.55 * ridge)
        c = mixc(c, ramp([(0, '#2f6a3e'), (0.5, '#68a848'), (1, '#b7dc62')], 0.2 + 0.8 * L), m * 0.9)
        g.c[i] = c
    # knot holes: a bark lip, a dark ring and a sunken black pit
    for knot in knots:
        phk, hk, size = knot[:3]
        hollow = len(knot) > 3
        p, _ = point(phk, hk)
        out = Vector((math.cos(phk), math.sin(phk) * (0.5 if math.sin(phk) > 0 else 1.0), 0)).normalized()
        side = out.cross(Vector((0, 0, 1))).normalized()
        up = Vector((0, 0, 1))
        rings_k = [(0.95, 0.03, '#6a503c', 1.3), (0.72, 0.1, '#a07a4e', 1.3), (0.54, 0.07, '#2b1e18' if not hollow else '#6a3a1c', 1.3)]
        if hollow:
            rings_k = [(1.0, 0.03, '#6a503c', 1.7), (0.8, 0.12, '#a07a4e', 1.7), (0.6, 0.08, '#4a2a18', 1.7)]
        prev = None
        kr = []
        for rr, off, col, vs in rings_k:
            ring = []
            for q in range(12):
                a = 2 * math.pi * q / 12
                pos = p + side * (math.cos(a) * rr * size) + up * (math.sin(a) * rr * size * vs) + out * off
                ring.append(g.vert(pos, hx(col), out))
            kr.append(ring)
        centre = g.vert(p + out * 0.05, hx('#0b0706' if not hollow else '#ffb255'), out)
        loft(g, kr, closed=True, flip=True)
        for q in range(12):
            g.face(kr[-1][(q + 1) % 12], kr[-1][q], centre)
    return g


# ----------------------------------------------------------------------------- leaf clumps + canopy
def plate(g, c, r, rng, tone, lobes=8, notch=0.84, dome=0.22, tilt=(0.0, 0.0), roll=None, squash=1.0, back=False, spread=0.12):
    """Scalloped leaf plate: a domed disc facing the camera (-Y) whose rim is a ring of rounded leaf lobes. Layer many of
    them for lush, readable foliage with lit tops (centre vertex offset + dome normals give a soft 3D bulge)."""
    n = lobes * 2
    roll = rng.r(0, 6.28) if roll is None else roll
    rot = Matrix.Rotation(tilt[1], 3, 'Y') @ Matrix.Rotation(tilt[0], 3, 'X')
    def put(u, v, off, col, nrm):
        loc = Vector((u * r, off * r, v * r * squash))
        p = rot @ loc + Vector(c)
        nn = rot @ Vector(nrm)
        return g.vert(p, col, nn)
    ctr = put(0, 0, -dome, leaf_ramp(tone + 0.02), (0, -1, 0))
    ring = []
    for k in range(n):
        a = roll + 2 * math.pi * k / n
        tip = (k % 2 == 0)
        rr = (1.0 if tip else notch) * rng.r(0.92, 1.08)
        u, v = math.cos(a) * rr, math.sin(a) * rr
        nrm = (u * 0.55, -0.82, v * 0.55)
        col = leaf_ramp(tone + (0.11 if tip else -0.03) + 0.10 * v - 0.04 * (-u))
        ring.append(put(u, v, -dome * 0.12 * (0.4 if tip else 1.0) + rng.r(-spread, spread) * 0.2, col, nrm))
    for k in range(n):
        g.face(ctr, ring[(k + 1) % n], ring[k])
    return g


def build_canopy(name, seed, W, H, n_plates, rmin=0.7, rmax=1.45):
    """Hangs from the top of the frame: origin at the top centre, the lit mass spans z in [-H, +0.6]."""
    rng = Rng(seed)
    g = Geo()
    def zb(x):
        u = abs(2 * x / W)
        return -H * max(0.0, 1 - u ** 2.3) ** 0.55
    # dark back masses fill the gaps (flat plates far behind, kept inside the silhouette)
    for k in range(5):
        x = -W * 0.3 + W * 0.6 * k / 4 + rng.r(-0.3, 0.3)
        z = max(zb(x) + 2.3, -H * 0.62) + rng.r(0.0, 0.8)
        plate(g, (x, 2.2, z), rng.r(1.9, 2.5), rng, 0.2, lobes=9, notch=0.82, dome=0.1, squash=0.85)
    plates = []
    for k in range(n_plates):
        x = rng.r(-W / 2, W / 2)
        r = rng.r(rmin, rmax) * (1.0 if abs(x) < W * 0.32 else 0.85)
        low = zb(x) + r * 0.55
        z = low + (rng.f() ** 1.5) * max(0.3, (0.5 - low))
        y = rng.r(-1.2, 1.4)
        plates.append((y, x, z, r))
    plates.sort(reverse=True)               # back to front
    for y, x, z, r in plates:
        front = 1.0 - clamp01((y + 1.2) / 2.6)
        top = clamp01((z - zb(x)) / max(1.0, H * 0.75))
        tone = 0.16 + 0.42 * top + 0.22 * front + rng.r(-0.07, 0.07)
        plate(g, (x, y, z), r, rng, tone, lobes=rng.pick([7, 8, 9]), tilt=(rng.r(-0.45, 0.45), rng.r(-0.3, 0.3)), squash=rng.r(0.78, 1.0))
    # pointed 3D leaves hanging off the lower rim catch the light
    for k in range(26):
        x = rng.r(-W * 0.45, W * 0.45)
        z = zb(x) + rng.r(0.0, 0.9)
        ln = rng.r(0.9, 1.5)
        tone = 0.5 + rng.r(-0.1, 0.18)
        leaf_card(g, (x, -1.35 + rng.r(-0.1, 0.1), z), (rng.r(-0.35, 0.35), -0.15, -1.0), (0, -1, 0.1), ln, ln * 0.55, leaf_ramp(tone - 0.2),
                  leaf_ramp(tone + 0.18), leaf_ramp(tone), lift=0.2, fold=0.12, normal=(0, -0.8, 0.3), curl=0.05)
    # trailing strands of leaves under the bottom edge
    for k in range(5):
        x = rng.r(-W * 0.38, W * 0.38)
        z0 = zb(x) + 0.6
        ln = rng.r(1.4, 3.0)
        sw = rng.r(-0.25, 0.25)
        pts = [(x, -0.9, z0)]
        for j in range(1, 5):
            t = j / 4
            pts.append((x + sw * math.sin(t * 2.6), -0.95, z0 - ln * t))
        tube(g, pts, 0.035, 0.012, sides=3, c0=hx('#27573a'), c1=hx('#4f8a45'))
        for j in range(1, 5):
            sg = 1 if j % 2 else -1
            leaf_card(g, pts[j], (sg * 0.8, -0.3, -0.55), (0, -1, 0.3), rng.r(0.4, 0.6), rng.r(0.22, 0.3), leaf_ramp(0.35), leaf_ramp(0.72 + 0.1 * rng.f()),
                      normal=(sg * 0.3, -0.7, 0.4))
    return g


# ----------------------------------------------------------------------------- skinned sway helpers
def sway_axis(arm, bone):
    """Which Euler axis of `bone` moves its tail sideways along Blender X, and with which sign (checked, not assumed)."""
    pb = arm.pose.bones[bone]
    pb.rotation_mode = 'XYZ'
    best = None
    for axis in (0, 2):
        pb.rotation_euler = (0, 0, 0)
        bpy.context.view_layer.update()
        t0 = (arm.matrix_world @ pb.tail).x
        e = [0, 0, 0]
        e[axis] = 0.1
        pb.rotation_euler = tuple(e)
        bpy.context.view_layer.update()
        dx = (arm.matrix_world @ pb.tail).x - t0
        if best is None or abs(dx) > abs(best[1]):
            best = (axis, dx)
    pb.rotation_euler = (0, 0, 0)
    return best[0], (1.0 if best[1] > 0 else -1.0)


def skin_by_height(obj, arm, names, z_top, z_bottom):
    n = len(names)
    for nm in names:
        obj.vertex_groups.new(name=nm)
    for v in obj.data.vertices:
        t = (z_top - v.co.z) / (z_top - z_bottom) * n
        u = min(n - 1.0, max(0.0, t - 0.5))
        i = int(math.floor(u))
        f = u - i
        obj.vertex_groups[names[i]].add([v.index], 1.0 - f, 'REPLACE')
        if i + 1 < n and f > 1e-4:
            obj.vertex_groups[names[i + 1]].add([v.index], f, 'REPLACE')
    obj.parent = arm
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm


def make_chain(armname, prefix, z_top, z_bottom, n, x=0.0, y=0.0):
    """Vertical bone chain hanging from z_top. Returns (armature, [bone names])."""
    seg = (z_top - z_bottom) / n
    bones, names = [], []
    for i in range(n):
        nm = '%s_b%d' % (prefix, i)
        bones.append((nm, (x, y, z_top - i * seg), (x, y, z_top - (i + 1) * seg), names[-1] if names else None))
        names.append(nm)
    arm = kit.rig(armname, bones)
    return arm, names


def sway_clip(arm, names, amp=0.05, phase=0.55, frames=90, step=6, second=0.25, base_phase=0.0, name='Sway', top_amp=0.45):
    """Looping 90-frame sway: every bone swings about the camera axis, each lagging the one above (follow-through)."""
    axes = {nm: sway_axis(arm, nm) for nm in names}
    keys = {}
    n = len(names)
    for f in range(1, frames + 1, step):
        t = 2 * math.pi * (f - 1) / frames
        pose = {}
        for i, nm in enumerate(names):
            a = amp * (top_amp + (1 - top_amp) * (i + (1 if top_amp else 0)) / n)
            ang = a * (math.sin(t - i * phase + base_phase) + second * math.sin(2 * t - i * phase * 1.7 + 1.1 + base_phase))
            axis, sign = axes[nm]
            rot = [0.0, 0.0, 0.0]
            rot[axis] = ang * sign
            pose[nm] = {'rot': tuple(rot)}
        keys[f] = pose
    kit.action(arm, name, keys, loop=True)
    kit.action(arm, name + '_' + arm.name, keys, loop=True)         # same motion, own-node clip (no missing-track warnings)


# ----------------------------------------------------------------------------- hanging vines (skinned, `Sway`)
def build_vine(name, seed, length=10.0, amp=0.5, leaf_size=0.55, n_leaves=18):
    rng = Rng(seed)
    g = Geo()
    n = 36
    pts = []
    for i in range(n + 1):
        t = i / n
        z = -length * t
        x = amp * math.sin(t * 5.2 + seed) * (0.25 + 0.75 * t) + 0.12 * math.sin(t * 17)
        pts.append((x, -0.05 * math.sin(t * 7), z))
    tube(g, pts, 0.075, 0.028, sides=5, c0=hx('#4f7a3b'), c1=hx('#3f6a3a'), wobble=0.12, seed=seed)
    # a thinner tendril twisting around the main stem
    tp = []
    for i in range(n // 2 + 1):
        t = i / (n // 2) * 0.6
        j = int(t * n)
        px = pts[min(n, j)]
        tp.append((px[0] + 0.14 * math.sin(t * 40), px[1] - 0.08 * math.cos(t * 40), px[2]))
    tube(g, tp, 0.022, 0.008, sides=3, c0=hx('#7ba84a'), c1=hx('#b5d86a'))
    for k in range(n_leaves):
        t = (k + 0.7) / (n_leaves + 0.5)
        j = min(n, int(t * n))
        p = Vector(pts[j])
        sg = 1 if k % 2 else -1
        ls = leaf_size * (0.6 + 0.6 * math.sin(math.pi * min(1.0, t * 1.15)) ) * rng.r(0.85, 1.15)
        tone = 0.5 + 0.28 * (1 - t) + rng.r(-0.08, 0.08)
        leaf_card(g, p, (sg * 0.85, -0.45, -0.35 - 0.4 * rng.f()), (0, -0.4, 1), ls, ls * 0.62, leaf_ramp(tone - 0.2), leaf_ramp(tone + 0.15),
                  leaf_ramp(tone), lift=0.2, fold=0.14, normal=(sg * 0.35, -0.7, 0.45))
    # tiny flower buds on the tips of a few branches
    for k in (4, 9, 13):
        t = (k + 0.4) / n_leaves
        p = Vector(pts[min(n, int(t * n))]) + Vector((0.18 * (1 if k % 2 else -1), -0.12, -0.12))
        g.add(icosphere(p, (0.07, 0.07, 0.09), seed=k, rough=0.0, subdiv=1, colorfn=lambda q, nn, c: ramp([(0, '#f08a6a'), (1, '#ffd48a')], 0.3 + 0.6 * lit(nn))))
    return g, length


def make_vine_object(name, seed, **kw):
    g, length = build_vine(name, seed, **kw)
    bake_ao([g], rays=12, dist=0.35, strength=0.5)
    obj = to_object(name + '_Mesh', g, [jmat()])
    arm, names = make_chain(name, name.replace('_', ''), 0.0, -length, 8)
    skin_by_height(obj, arm, names, 0.0, -length)
    describe(name, obj, 'top-centre (attachment point); hangs down -10 m', 'skinned bone chain, clip "Sway" (90 f loop); bones %s' % ','.join(names),
             {'clip': 'Sway', 'bones': names})
    return arm, obj, names



# ----------------------------------------------------------------------------- understory: ferns, bushes, rocks, grass
def build_fern(seed, n_fronds, L, arch, ylen=0.55, leaflets=9, upright=0.0):
    rng = Rng(seed)
    g = Geo()
    for f in range(n_fronds):
        yaw = 2 * math.pi * (f + 0.5) / n_fronds + rng.r(-0.18, 0.18)
        dv = Vector((math.cos(yaw), math.sin(yaw) * ylen, 0))
        Lf = L * rng.r(0.78, 1.1)
        tone = 0.3 + 0.18 * rng.f()
        def pos(t, dv=dv, Lf=Lf):
            return Vector((dv.x * Lf * t * 0.85, dv.y * Lf * t * 0.85 - 0.1, Lf * arch * (1.7 * t - 1.35 * t * t) + upright * Lf * t))
        pts = [pos(i / 6) for i in range(7)]
        for i in range(6):
            a_, b_ = pts[i], pts[i + 1]
            blade(g, a_, (b_ - a_), (b_ - a_).length * 1.05, 0.06 * L, segs=1, c0=leaf_ramp(0.3), c1=leaf_ramp(0.55), side=(0, 1, 0), normal=(0, -0.4, 0.9))
        for i in range(leaflets):
            t = 0.1 + 0.88 * i / (leaflets - 1)
            P = pos(t)
            T = (pos(min(1.0, t + 0.03)) - pos(max(0.0, t - 0.03))).normalized()
            Sx = Vector((0, 1, 0)).cross(T)
            Sx = Sx.normalized() if Sx.length > 0.2 else Vector((1, 0, 0))
            if Sx.z < 0:
                Sx = -Sx
            for sg in (-1, 1):
                S = Sx * sg
                D = (S * 1.0 + T * 0.55 + Vector((0, -0.18, -0.18))).normalized()
                ln = Lf * (0.36 - 0.22 * t) * rng.r(0.9, 1.1)
                lt = tone + 0.26 * t + 0.2 * max(0.0, D.z + 0.2) + 0.1 * (-dv.x)
                blade(g, P, D, ln, ln * 0.5, droop=0.22, side=T, c0=leaf_ramp(lt - 0.1), c1=leaf_ramp(lt + 0.2), segs=2, normal=(0, -0.7, 0.7), taper=0.9)
    return g


def build_bush(seed, W, H, n_plates, flowers=None, depth=1.3):
    rng = Rng(seed)
    g = Geo()
    g.add(icosphere((0, 0.2, H * 0.34), (W * 0.46, depth * 0.45, H * 0.52), seed=seed, rough=0.1, subdiv=3, flat_bottom=0.6,
                    colorfn=lambda p, n, c: leaf_ramp(0.16 + 0.2 * lit(n) + 0.12 * clamp01(p.z / H))))
    items = []
    for k in range(n_plates):
        a = rng.r(0, math.pi)
        u = rng.f() ** 0.6
        x = math.cos(a) * W / 2 * (0.2 + 0.8 * u)
        z = math.sin(a) * H * (0.15 + 0.85 * u) * 0.95 + 0.15
        y = rng.r(-depth * 0.5, depth * 0.5)
        items.append((y, x, z, rng.r(0.4, 0.75) * (1.0 + 0.2 * (1 - u))))
    items.sort(reverse=True)
    for y, x, z, r in items:
        top = clamp01(z / H)
        front = 1 - clamp01((y + depth * 0.5) / depth)
        plate(g, (x, y, z), r, rng, 0.32 + 0.44 * top + 0.2 * front + rng.r(-0.04, 0.04), lobes=rng.pick([6, 7, 8]),
              tilt=(rng.r(-0.3, 0.3), rng.r(-0.25, 0.25)), squash=rng.r(0.78, 1.0))
    for k in range(10):
        x = rng.r(-W * 0.45, W * 0.45)
        ln = rng.r(0.5, 0.85)
        tone = 0.5 + rng.r(-0.08, 0.15)
        leaf_card(g, (x, -depth * 0.55, rng.r(0.05, 0.3)), (rng.r(-0.7, 0.7), -0.3, 0.9), (0, -1, 0.3), ln, ln * 0.55, leaf_ramp(tone - 0.2),
                  leaf_ramp(tone + 0.18), leaf_ramp(tone), normal=(0, -0.6, 0.7), curl=0.1)
    if flowers:
        for k in range(flowers[0]):
            a = rng.r(0.15, math.pi - 0.15)
            u = rng.r(0.3, 0.95)
            c = Vector((math.cos(a) * W / 2 * u, -depth * 0.5 - 0.05, math.sin(a) * H * u * 0.9 + 0.3))
            for q in range(5):
                ang = q * 2 * math.pi / 5 + k
                leaf_card(g, c, (math.cos(ang), -0.4, math.sin(ang)), (0, -1, 0), 0.17, 0.12, hx('#ffd98a'), hx(flowers[1]), fold=0.05, normal=(0, -1, 0.1))
    return g


def rock_color(seed, deep=0.0, moss_amt=1.0, warm=0.0):
    def fn(p, n, c):
        L = lit(n)
        h = clamp01(0.25 + 0.55 * L + 0.2 * clamp01(p.z / 2.0))
        base = ramp([(0, '#3a5558'), (0.4, '#66847f'), (0.7, '#93aca3'), (1, '#c4d4c4')], h)
        base = mixc(base, hx('#e8c58a'), warm * 0.35 * L)
        m = clamp01((n.z - 0.12) * 1.8) * clamp01(1.8 * (vnoise(p.x * 2.2, p.y * 2.2 + p.z, seed, 0) + 0.25 * vnoise(p.x * 7, p.z * 7, seed + 3, 0) - 0.45))
        base = mixc(base, ramp([(0, '#2d6a40'), (0.5, '#4f9a48'), (1, '#9ccf58')], 0.15 + 0.7 * L), clamp01(m * 1.2) * 0.9 * moss_amt)
        return base
    return fn


def build_rock(variant):
    g = Geo()
    rng = Rng(70 + variant)
    if variant == 0:
        g.add(icosphere((0, 0, 0.55), (1.65, 1.05, 1.1), seed=3, rough=0.28, freq=1.3, subdiv=4, colorfn=rock_color(3), flat_bottom=0.55))
        g.add(icosphere((1.55, -0.3, 0.3), (0.65, 0.5, 0.5), seed=9, rough=0.22, freq=1.5, subdiv=3, colorfn=rock_color(9), flat_bottom=0.5))
    elif variant == 1:
        g.add(icosphere((-0.4, 0, 0.7), (1.4, 0.95, 1.2), seed=5, rough=0.3, freq=1.2, subdiv=4, colorfn=rock_color(5, warm=0.5), flat_bottom=0.55))
        g.add(icosphere((1.15, -0.15, 0.55), (0.95, 0.75, 0.8), seed=12, rough=0.26, freq=1.4, subdiv=3, colorfn=rock_color(12, warm=0.5), flat_bottom=0.5))
        g.add(icosphere((2.1, -0.6, 0.2), (0.35, 0.3, 0.26), seed=14, rough=0.2, subdiv=2, colorfn=rock_color(14), flat_bottom=0.4))
    else:
        g.add(icosphere((0, 0, 0.3), (1.35, 0.85, 0.5), seed=7, rough=0.22, freq=1.6, subdiv=4, colorfn=rock_color(7, moss_amt=1.2), flat_bottom=0.6))
    # grass on the mossy crown
    for k in range(7):
        x = rng.r(-0.9, 0.9) * (1.0 if variant != 1 else 1.1)
        top = 0.95 if variant == 0 else 1.25 if variant == 1 else 0.6
        blade(g, (x, rng.r(-0.3, 0.2), top * (1 - 0.5 * (abs(x) / 1.5) ** 2) - 0.05), (rng.r(-0.5, 0.5), -0.15, 1.0), rng.r(0.25, 0.5), 0.09, droop=0.3,
              side=(1, 0, 0), c0=hx('#356b3e'), c1=hx('#bfe266'), segs=2, normal=(0, -0.3, 0.9))
    return g


# ----------------------------------------------------------------------------- mushrooms (glowing accents), flowers, tuft, lilypad
GLOW_WARM = ('Env_GlowWarm', '#ffd9a0', 2.4)
GLOW_CYAN = ('Env_GlowCyan', '#8ffff0', 2.2)


def mushroom(g_solid, g_glow, base, R, H, stalk_h, cap_cols, stalk_cols, spots=7, seed=0, cone=0.0, lean=0.0):
    rng = Rng(seed)
    bx, by, bz = base
    prof = [(R * 0.30, 0.0), (R * 0.2, stalk_h * 0.25), (R * 0.17, stalk_h * 0.6), (R * 0.2, stalk_h * 0.9), (R * 0.26, stalk_h)]
    st = lathe([(r, z) for r, z in prof], 12, close_top=False, close_bottom=False,
               colorfn=lambda p, n, i: mixc(hx(stalk_cols[0]), hx(stalk_cols[1]), i / 4.0))
    st.translate((bx, by, bz))
    g_solid.add(st)
    cap_prof = [(R * 0.18, stalk_h - 0.02)]
    cap_prof += [(R * 0.7, stalk_h - R * 0.04), (R * 1.0, stalk_h + 0.0)]
    for k in range(1, 7):
        t = k / 6 * math.pi / 2
        cap_prof.append((R * math.cos(t) * (1 - 0.18 * cone * math.sin(t)) , stalk_h + H * math.sin(t) ** 0.85))
    cap_prof[-1] = (0.0001, cap_prof[-1][1])
    ncap = len(cap_prof)
    def cap_col(p, n, i):
        L = lit(n)
        t = clamp01(0.3 + 0.55 * L + 0.15 * i / ncap)
        return ramp([(0, cap_cols[0]), (0.55, cap_cols[1]), (1, cap_cols[2])], t)
    cap = lathe(cap_prof, 16, colorfn=cap_col, close_bottom=False, close_top=False)
    cap.translate((bx, by, bz))
    g_solid.add(cap)
    # glowing spots on the cap + a thin glowing rim (the accent the lead's bloom picks up)
    for k in range(spots):
        a = rng.r(0, 2 * math.pi)
        t = rng.r(0.35, 1.2)
        rr = R * math.cos(t) * 0.98
        zz = stalk_h + H * math.sin(t) ** 0.85 + 0.01
        if -0.3 < math.sin(a) and rng.f() < 0.5:
            a = a + math.pi
        center = Vector((bx + rr * math.cos(a), by + rr * math.sin(a) - 0.02, bz + zz))
        n = Vector((math.cos(a) * math.cos(t), math.sin(a) * math.cos(t), math.sin(t)))
        rs = R * rng.r(0.08, 0.15)
        u = n.cross(Vector((0, 0, 1)))
        u = u.normalized() if u.length > 0.01 else Vector((1, 0, 0))
        v = n.cross(u)
        ring = []
        c0 = g_glow.vert(center + n * 0.01, (1, 1, 1), n)
        for q in range(8):
            aa = 2 * math.pi * q / 8
            ring.append(g_glow.vert(center + n * 0.005 + u * (math.cos(aa) * rs) + v * (math.sin(aa) * rs * 0.8), (1, 1, 1), n))
        for q in range(8):
            g_glow.face(c0, ring[q], ring[(q + 1) % 8])


def build_mushrooms(variant):
    gs, gg = Geo(), Geo()
    if variant == 0:
        mushroom(gs, gg, (0, 0, 0), 0.55, 0.34, 0.85, ('#b8452e', '#f0794e', '#ffb07a'), ('#9c8a6a', '#f1e2bc'), 8, 1)
        mushroom(gs, gg, (0.85, -0.2, 0), 0.36, 0.24, 0.55, ('#b8452e', '#f0794e', '#ffb07a'), ('#9c8a6a', '#f1e2bc'), 6, 2)
        mushroom(gs, gg, (-0.65, 0.2, 0), 0.26, 0.2, 0.4, ('#a8402e', '#e86d4e', '#ffa874'), ('#9c8a6a', '#f1e2bc'), 5, 3)
        mushroom(gs, gg, (0.35, -0.55, 0), 0.18, 0.15, 0.28, ('#a8402e', '#e86d4e', '#ffa874'), ('#9c8a6a', '#f1e2bc'), 4, 4)
    else:
        for k, (x, y, R, H, sh) in enumerate([(0, 0, 0.3, 0.34, 1.35), (0.55, -0.15, 0.22, 0.26, 0.95), (-0.5, 0.1, 0.2, 0.24, 0.8), (0.95, 0.05, 0.14, 0.18, 0.5), (-0.95, -0.1, 0.13, 0.16, 0.42)]):
            mushroom(gs, gg, (x, y, 0), R, H, sh, ('#2a6e8c', '#58c9c2', '#b8fff0'), ('#5f7f84', '#d8f2e6'), 5, 10 + k, cone=1.0)
    return gs, gg


def build_flower(variant):
    rng = Rng(40 + variant)
    g = Geo()
    if variant == 0:
        pts = [(0, 0, 0), (0.05, 0, 0.5), (-0.03, 0, 1.0), (0.04, 0, 1.55)]
        tube(g, pts, 0.03, 0.022, sides=4, c0=hx('#2f6d3b'), c1=hx('#5f9a45'), cap=False)
        top = Vector(pts[-1])
        for q in range(10):
            a = 2 * math.pi * q / 10
            blade(g, top + Vector((0, -0.04, 0)), (math.cos(a), -0.35, math.sin(a)), 0.38, 0.27, droop=0.0, side=(-math.sin(a), 0, math.cos(a)),
                  c0=hx('#fff0c8'), c1=hx('#ff8f9a' if q % 2 else '#ffb09a'), segs=2, normal=(0, -1, 0.15), taper=2.2)
        g.add(icosphere(top + Vector((0, -0.08, 0)), (0.13, 0.08, 0.13), seed=1, rough=0.0, subdiv=1,
                        colorfn=lambda p, n, c: ramp([(0, '#d98a1e'), (1, '#ffe27a')], 0.3 + 0.7 * lit(n))))
        for q in range(5):
            sg = 1 if q % 2 else -1
            leaf_card(g, (0.02 * sg, 0, 0.05 + 0.08 * q), (sg * 0.9, -0.2, 0.4), (0, -1, 0.4), rng.r(0.5, 0.7), rng.r(0.2, 0.28), leaf_ramp(0.25), leaf_ramp(0.6), normal=(0, -0.6, 0.6))
    else:
        for k, (x, hh, lean) in enumerate([(0, 1.4, 0.35), (0.38, 1.05, -0.3), (-0.34, 0.8, 0.25)]):
            pts = [(x, 0, 0), (x + lean * 0.25, 0, hh * 0.45), (x + lean * 0.6, 0, hh * 0.85), (x + lean, 0, hh)]
            tube(g, pts, 0.026, 0.016, sides=4, c0=hx('#2f6d3b'), c1=hx('#5f9a45'), cap=False)
            top = Vector(pts[-1])
            bell = lathe([(0.02, 0.0), (0.09, -0.08), (0.17, -0.2), (0.2, -0.3), (0.15, -0.36)], 10, close_top=True, close_bottom=False,
                         colorfn=lambda p, n, i: ramp([(0, '#ffcf6a'), (0.6, '#ff9d5c'), (1, '#e8605a')], i / 4.0 * 0.9 + 0.1 * lit(n)))
            bell.translate(top)
            g.add(bell)
            for q in range(3):
                sg = 1 if q % 2 else -1
                leaf_card(g, (x * 0.2, 0, 0.05 + 0.1 * q), (sg * 0.9, -0.2, 0.5), (0, -1, 0.4), rng.r(0.4, 0.6), rng.r(0.16, 0.22), leaf_ramp(0.25), leaf_ramp(0.6), normal=(0, -0.6, 0.6))
    return g


def build_tuft():
    rng = Rng(77)
    g = Geo()
    for k in range(18):
        a = -0.95 + 1.9 * k / 17 + rng.r(-0.08, 0.08)
        ln = rng.r(0.5, 1.1) * (1 - 0.35 * abs(a))
        blade(g, (a * 0.12, rng.r(-0.06, 0.06), 0.0), (a * 0.85, -0.12, 1.0), ln, 0.09, droop=rng.r(0.15, 0.5), side=(1, 0, 0),
              c0=hx('#2b6a38'), c1=hx(rng.pick(['#b9e060', '#d6ee7c', '#9bd25a'])), segs=3, normal=(a * 0.3, -0.4, 0.85))
    return g


def build_lilypad():
    rng = Rng(5)
    g = Geo()
    n = 26
    ctr = g.vert((0, 0, 0.02), hx('#5ca64a'), (0, 0, 1))
    ring = []
    for k in range(n):
        a = 2 * math.pi * k / n
        if abs(math.atan2(math.sin(a - 0.5), math.cos(a - 0.5))) < 0.12:
            r = 0.15
        else:
            r = 0.78
        ring.append(g.vert((math.cos(a) * r, math.sin(a) * r * 0.9, 0.07 + 0.05 * (r > 0.5)), mixc(hx('#3b8a45'), hx('#9ad45a'), 0.5 + 0.5 * math.cos(a - 2.2)), (0, 0, 1)))
    for k in range(n):
        g.face(ctr, ring[k], ring[(k + 1) % n])
        g.m[-1] = 0
    # a small blossom
    c = Vector((0.12, 0.05, 0.1))
    for q in range(9):
        a = 2 * math.pi * q / 9
        blade(g, c, (math.cos(a) * 0.8, math.sin(a) * 0.8, 0.55), 0.26, 0.11, droop=0.0, side=(-math.sin(a), math.cos(a), 0), c0=hx('#fff0f0'), c1=hx('#ff9db0'), segs=2, normal=(0, 0, 1), taper=1.3)
    g.add(icosphere(c + Vector((0, 0, 0.06)), (0.06, 0.06, 0.05), seed=2, rough=0, subdiv=2, colorfn=lambda p, n, c: hx('#ffd45a')))
    g.xf(Matrix.Rotation(0.5, 4, 'X'))
    g.n = [None] * len(g.n)
    return g


def build_godray(width_top, width_bot, height, shear, strength=0.55):
    """Tapered slanted shaft: vertex alpha fades across the width and along the length. Use with additive blending."""
    g = Geo()
    cols, rows = 7, 6
    grid = []
    for j in range(cols):
        u = j / (cols - 1)
        col = []
        for i in range(rows):
            v = i / (rows - 1)                    # 0 = bottom (ground), 1 = top (source)
            w = width_bot + (width_top - width_bot) * v
            x = (u - 0.5) * w + shear * v
            edge = (1 - abs(2 * u - 1)) ** 1.6
            along = sstep(0.0, 0.18, v) * (1 - 0.55 * sstep(0.45, 1.0, v)) * (0.65 + 0.35 * (1 - v)) 
            a = strength * edge * (0.25 + 0.75 * along) * (1 - 0.8 * sstep(0.9, 1.0, v))
            c = mixc(hx('#ffe9a8'), hx('#fff8de'), edge)
            col.append(g.vert((x, 0.0, v * height), c, (0, -1, 0), a))
        grid.append(col)
    for j in range(cols - 1):
        for i in range(rows - 1):
            g.face(grid[j][i], grid[j + 1][i], grid[j + 1][i + 1], grid[j][i + 1])
    return g


def broad_leaf(g, base, length, width, side, theta0, bend, tone, rows=10, curl=0.0):
    """Big foreground leaf: V-folded blade whose midrib arcs inside the picture plane (broad face towards the camera).
    side=+1 grows to +x, -1 to -x; theta0 = initial elevation (rad), bend = how much it droops. Dark core, bright midrib."""
    pos = Vector((0, 0, 0))
    seg = length / rows
    rowsv = []
    for i in range(rows + 1):
        t = i / rows
        th = theta0 - bend * t * 1.4
        T = Vector((math.cos(th) * side, 0, math.sin(th)))
        S = Vector((-T.z * side, 0, T.x * side)) if side > 0 else Vector((T.z, 0, -T.x))
        S = Vector((-T.z, 0, T.x))
        U = S.cross(T).normalized()
        w = width * (math.sin(math.pi * min(1.0, t ** 0.8)) ** 0.75) * (1 - 0.15 * t) + (0.04 if i == 0 else 0.0)
        row = []
        for f in (-1.0, -0.5, 0.0, 0.5, 1.0):
            lift = 0.16 * width * (1 - abs(f)) - 0.12 * width * abs(f) ** 1.5 + curl * f * w
            p = pos + S * (f * w) + U * lift + Vector(base)
            edge = abs(f)
            c = leaf_ramp(tone - 0.08 + 0.17 * edge ** 1.4 + 0.07 * (1 - t) - 0.04 + 0.05 * f * -side)
            if f == 0.0:
                c = mixc(c, hx('#9fd85a'), 0.5)
            row.append(g.vert(p, c, (0, -0.8, 0.5)))
        rowsv.append(row)
        pos = pos + T * seg
    for i in range(rows):
        for q in range(4):
            g.face(rowsv[i][q], rowsv[i + 1][q], rowsv[i + 1][q + 1], rowsv[i][q + 1])
    return g


def build_leaf_fg(variant):
    g = Geo()
    if variant == 0:
        broad_leaf(g, (0, 0.0, 0), 4.6, 1.15, 1, 1.15, 1.0, 0.13, rows=11, curl=0.15)
        broad_leaf(g, (0, 0.2, 0), 3.7, 0.95, -1, 1.05, 0.9, 0.1, rows=9)
        broad_leaf(g, (0, -0.2, 0), 3.0, 0.8, 1, 1.45, 1.1, 0.17, rows=8)
    else:
        for k, (sd, L, W, th, bd, tn_) in enumerate([(1, 5.2, 1.3, 0.95, 0.9, 0.12), (-1, 4.4, 1.15, 1.0, 0.85, 0.1), (1, 3.4, 0.9, 1.3, 1.0, 0.17), (-1, 3.0, 0.85, 1.4, 1.0, 0.15)]):
            broad_leaf(g, (0, 0.15 * (k % 2) - 0.1, 0), L, W, sd, th, bd, tn_, rows=10, curl=0.1)
    return g


# ============================================================================= JARDINS BUILD (props)
TRUNKS = {
    'Trunk_A': dict(seed=11, r_mid=1.35, lean=0.6,
                    fins=[(-1.9, 2.6, 6.0, 0.42), (-0.9, 1.9, 4.5, 0.34), (0.3, 2.4, 5.2, 0.40), (1.6, 1.6, 3.4, 0.30), (2.8, 1.8, 3.8, 0.34), (-2.7, 2.0, 4.4, 0.36)],
                    knots=[(-1.55, 3.4, 0.5), (-1.2, 10.0, 0.4), (-2.0, 15.0, 0.45)]),
    'Trunk_B': dict(seed=23, r_mid=1.7, lean=-0.7,
                    fins=[(-2.2, 2.8, 6.5, 0.40), (-1.2, 2.0, 4.8, 0.32), (-0.2, 2.6, 5.6, 0.38), (1.0, 2.2, 4.4, 0.34), (2.2, 2.4, 5.2, 0.36), (3.0, 1.6, 3.6, 0.30)],
                    knots=[(-1.35, 6.0, 0.55), (-0.9, 12.5, 0.42)]),
    'Trunk_C': dict(seed=37, r_mid=1.95, lean=0.4,
                    fins=[(-1.6, 3.0, 7.0, 0.46), (-0.6, 2.2, 5.0, 0.34), (0.5, 2.8, 6.0, 0.40), (1.7, 2.4, 4.6, 0.36), (-2.6, 2.4, 5.2, 0.38), (2.8, 1.8, 3.8, 0.32)],
                    knots=[(-1.57, 2.6, 0.85, 'hollow'), (-1.95, 11.0, 0.5), (-1.2, 16.0, 0.4)]),
}
CANOPIES = {'Canopy_A': (5, 10.0, 6.5, 120), 'Canopy_B': (9, 13.0, 7.5, 165), 'Canopy_C': (14, 8.5, 5.5, 92)}


def build_props():
    J = jmat()
    glow_w = mat(GLOW_WARM[0], '#ffffff', rough=0.5, emissive=GLOW_WARM[1], strength=GLOW_WARM[2], vc=True)
    glow_c = mat(GLOW_CYAN[0], '#ffffff', rough=0.5, emissive=GLOW_CYAN[1], strength=GLOW_CYAN[2], vc=True)
    ray = mat('Env_Ray', '#ffffff', rough=1.0, vc=True, blend=True)
    objs = []
    BASE = 'base centre (z=0 ground contact, x/y centred)'
    for name, kw in TRUNKS.items():
        g = build_trunk(name, **kw)
        objs.append(prop(name, [g], [J], BASE, 'giant trunk, flat-ish back (y>0 side compressed) for layering; buttress roots reach ~%.1f m each side at the base' % (kw['r_mid'] + 3.0),
                         ao=(14, 0.8, 0.6)))
    for name, (seed, W, H, n) in CANOPIES.items():
        g = build_canopy(name, seed, W, H, n)
        objs.append(prop(name, [g], [J], 'top-centre: place y=0 at the top of the frame, mass hangs down %.1f m (leaf strands to ~%.1f m)' % (H, H + 2.5),
                         'layered leaf plates, lit tops, dark underside; hang from the frame top and parallax', ao=(12, 0.9, 0.6)))
    for name, kw in (('Fern_A', dict(seed=1, n_fronds=11, L=1.5, arch=1.0)), ('Fern_B', dict(seed=2, n_fronds=9, L=1.9, arch=0.65)),
                     ('Fern_C', dict(seed=3, n_fronds=14, L=1.1, arch=1.3, upright=0.25))):
        objs.append(prop(name, [build_fern(**kw)], [J], BASE, 'fern fan, ground plant', ao=(10, 0.4, 0.45)))
    objs.append(prop('Bush_A', [build_bush(21, 2.8, 1.5, 44)], [J], BASE, 'rounded leafy bush', ao=(12, 0.6, 0.55)))
    objs.append(prop('Bush_B', [build_bush(22, 2.1, 1.25, 34, flowers=(9, '#ff8a76'))], [J], BASE, 'flowering bush (coral blossoms)', ao=(12, 0.6, 0.55)))
    for i, name in enumerate(('Rock_A', 'Rock_B', 'Rock_C')):
        objs.append(prop(name, [build_rock(i)], [J], BASE, 'mossy boulder, buried base', ao=(14, 0.6, 0.45)))
    for i, name in enumerate(('Mushroom_A', 'Mushroom_B')):
        gs, gg = build_mushrooms(i)
        set_mat(gs, 0)
        set_mat(gg, 1)
        objs.append(prop(name, [gs, gg], [J, glow_w if i == 0 else glow_c], BASE,
                         'cluster; glowing spots/rim use material %s (emissive %.1f, bloom)' % ((GLOW_WARM if i == 0 else GLOW_CYAN)[0], (GLOW_WARM if i == 0 else GLOW_CYAN)[2]), ao=(10, 0.4, 0.5)))
    objs.append(prop('Flower_A', [build_flower(0)], [J], BASE, 'tall daisy-like flower', ao=(8, 0.3, 0.4)))
    objs.append(prop('Flower_B', [build_flower(1)], [J], BASE, 'three nodding lantern bells', ao=(8, 0.3, 0.4)))
    objs.append(prop('GrassTuft', [build_tuft()], [J], BASE, 'fan of long blades', ao=(8, 0.3, 0.45)))
    objs.append(prop('Lilypad', [build_lilypad()], [J], BASE, 'water lily pad with a blossom, tilted 29 deg toward the camera so the side-on view sees it (base centre at z=0)', ao=None))
    objs.append(prop('GodRay', [set_mat(build_godray(1.6, 4.4, 20.0, -3.5, strength=0.4), 0)], [ray], 'bottom centre of the shaft (ground contact), source is up-left',
                     'additive-looking light shaft: material is alpha-blended (vertex alpha); set blending=AdditiveBlending + depthWrite=false in game', ao=None))
    objs.append(prop('Leaf_Fg_A', [build_leaf_fg(0)], [J], 'stem base centre', 'big dark foreground leaves (3 blades), double-sided', ao=(8, 0.5, 0.35)))
    objs.append(prop('Leaf_Fg_B', [build_leaf_fg(1)], [J], 'stem base centre', 'big dark foreground leaves (4 blades), double-sided', ao=(8, 0.5, 0.35)))
    return objs


TERRAIN_NODES = ['GroundMid_A', 'GroundMid_B', 'GroundMid_C', 'GroundEndL', 'GroundEndR', 'LedgeMid_A', 'LedgeMid_B', 'LedgeEndL', 'LedgeEndR']
JARDINS_NODES = TERRAIN_NODES + ['Trunk_A', 'Trunk_B', 'Trunk_C', 'Canopy_A', 'Canopy_B', 'Canopy_C', 'Vine_A', 'Vine_B', 'Fern_A', 'Fern_B', 'Fern_C',
                                 'Bush_A', 'Bush_B', 'Rock_A', 'Rock_B', 'Rock_C', 'Mushroom_A', 'Mushroom_B', 'Flower_A', 'Flower_B', 'GrassTuft',
                                 'Lilypad', 'GodRay', 'Leaf_Fg_A', 'Leaf_Fg_B']


def check_kit(expected, file_budget=40000):
    """Build-time self test: exact node names, tile widths, flat tops, triangle budgets. Raises on any violation."""
    problems = []
    for name in expected:
        if name not in MANIFEST:
            problems.append('missing node ' + name)
    total = 0
    for name, e in MANIFEST.items():
        total += e['tris']
        if name in TERRAIN_NODES:
            want = 1.0 if 'Mid' in name else 0.6
            if abs(e['width'] - want) > 0.005:
                problems.append('%s width %.3f != %.1f' % (name, e['width'], want))
            if e['tris'] > 1500:
                problems.append('%s %d tris > 1500' % (name, e['tris']))
            if e['min'][2] < -0.03 or e['max'][2] > 2.2:
                problems.append('%s depth range %s' % (name, (e['min'][2], e['max'][2])))
            if e['max'][1] > 0.35:
                problems.append('%s rises %.2f above the walking surface' % (name, e['max'][1]))
        elif e['tris'] > 5000:
            problems.append('%s %d tris > 5000' % (name, e['tris']))
    if total > file_budget:
        problems.append('file %d tris > %d' % (total, file_budget))
    if problems:
        raise SystemExit('KIT CHECK FAILED: ' + '; '.join(problems))
    print('KIT CHECK OK: %d nodes, %d tris' % (len(MANIFEST), total))


if __name__ == '__main__':
    import time
    t0 = time.time()
    kit.reset()
    theme = JardinsTheme()
    objs = build_terrain(theme, {})
    objs += build_props()
    arms = []
    for nm, seed, kw, amp in (('Vine_A', 3, dict(amp=0.5, leaf_size=0.55, n_leaves=18), 0.07), ('Vine_B', 8, dict(amp=0.7, leaf_size=0.7, n_leaves=14), 0.09)):
        arm, vo, names = make_vine_object(nm, seed, **kw)
        sway_clip(arm, names, amp=amp, base_phase=seed)
        arms += [arm, vo]
    total = 0
    for o in objs + arms:
        if o.type == 'MESH':
            total += kit.stats([o])
            print('%-14s %5d tris' % (o.name, kit.stats([o])))
    print('TOTAL TRIS', total)
    check_kit(JARDINS_NODES)
    kit.export_glb('env_jardins.glb', objs + arms, animations=True)
    write_manifest('env_jardins.json')
    print('SECONDS', round(time.time() - t0, 1))
