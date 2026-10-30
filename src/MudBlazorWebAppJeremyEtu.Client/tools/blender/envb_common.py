"""Shared toolbox of env_marees.py / env_orage.py (Journey Next "Echos" environment kits).

Everything here is deterministic (hash noise + seeded random.Random), uses no external file and does not touch kit.py
(kit.py stays the shared pipeline: srgb/reset/stats).  This module adds what an environment kit needs on top of it:

  * Build   - a bmesh accumulator: one Blender mesh object per glTF node, per-vertex sRGB painting through colour functions
              `col(p, n) -> (r, g, b[, a])`, material slots, smooth/flat parts, heightfield patches, lofts, crystals,
              lumpy blobs, tubes, leaf blades, spheres, cones, boxes.
  * noise   - value noise / fbm with an optional X period (so modular pieces tile seamlessly).
  * AO      - vertex ambient occlusion that can see shifted copies of the piece (the neighbours of a tileable module),
              then seam matching of colours + normals so that a row of modules shows no seam at all.
  * export  - NLA based glTF export (one clip name can drive several nodes), manifest JSON with exact bounding boxes.
Blender axes: +X = game +X, +Z = game up, -Y = game +Z (toward the camera).
"""
import math
import os
import sys
import json
import random

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, Quaternion
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

V = Vector
TAU = math.tau


# ----------------------------------------------------------------------------------------------------------------------
# colour helpers (everything is authored in sRGB 0..1 triples, written to the mesh as linear)
# ----------------------------------------------------------------------------------------------------------------------
def hx(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def lin(c):
    f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (f(c[0]), f(c[1]), f(c[2]))


def mixc(a, b, t):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def shade(c, k):
    return (max(0.0, min(1.0, c[0] * k)), max(0.0, min(1.0, c[1] * k)), max(0.0, min(1.0, c[2] * k)))


def tintc(c, t, k=1.0):
    """Multiply c by colour t (blend amount k)."""
    return mixc(c, (c[0] * t[0], c[1] * t[1], c[2] * t[2]), k)


def ramp(stops, t):
    """stops: [(t0, c0), (t1, c1), ...] sorted by t."""
    if t <= stops[0][0]:
        return stops[0][1]
    for (t0, c0), (t1, c1) in zip(stops[:-1], stops[1:]):
        if t <= t1:
            return mixc(c0, c1, (t - t0) / max(1e-9, t1 - t0))
    return stops[-1][1]


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a) if b != a else 0.0))
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------------------------------------------------
# noise
# ----------------------------------------------------------------------------------------------------------------------
def _hash(i, j, k, seed):
    n = ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ (seed * 2654435761)) & 0xFFFFFFFF
    n = ((n >> 13) ^ n) & 0xFFFFFFFF
    n = (n * ((n * n * 15731 + 789221) & 0xFFFFFFFF) + 1376312589) & 0xFFFFFFFF
    return n / 4294967295.0


def vnoise(x, y=0.0, z=0.0, seed=0, px=0):
    """Smooth value noise in 0..1.  px > 0: periodic along x with that integer period (lattice units)."""
    x0, y0, z0 = math.floor(x), math.floor(y), math.floor(z)
    fx, fy, fz = x - x0, y - y0, z - z0
    sx, sy, sz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)

    def h(i, j, k):
        if px:
            i %= px
        return _hash(i, j, k, seed)

    c = 0.0
    for di, wx in ((0, 1 - sx), (1, sx)):
        for dj, wy in ((0, 1 - sy), (1, sy)):
            for dk, wz in ((0, 1 - sz), (1, sz)):
                c += h(x0 + di, y0 + dj, z0 + dk) * wx * wy * wz
    return c


def fbm(x, y=0.0, z=0.0, seed=0, octaves=3, px=0):
    total, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        total += vnoise(x, y, z, seed + o * 17, px * (2 ** o) if px else 0) * amp
        norm += amp
        x, y, z = x * 2.03, y * 2.03, z * 2.03
        amp *= 0.5
    return total / norm


# ----------------------------------------------------------------------------------------------------------------------
# materials
# ----------------------------------------------------------------------------------------------------------------------
def mat_std(name, rough=0.75, metal=0.0, emissive=None, strength=0.0, alpha=False, culling=False, tint=None):
    """Principled material multiplying the vertex attribute 'Col' (exported as COLOR_0).
    alpha=True routes the vertex alpha to the material alpha (glTF alphaMode BLEND).  emissive is a constant colour."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    if tint:
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs['B'].default_value = kit.srgb('#%02x%02x%02x' % tuple(int(round(v * 255)) for v in tint))
        links.new(attr.outputs['Color'], mix.inputs['A'])
        links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
    else:
        links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    if emissive:
        bsdf.inputs['Emission Color'].default_value = kit.srgb('#%02x%02x%02x' % tuple(int(round(v * 255)) for v in emissive))
        bsdf.inputs['Emission Strength'].default_value = strength
    if alpha:
        links.new(attr.outputs['Alpha'], bsdf.inputs['Alpha'])
        mat.blend_method = 'BLEND'
    mat.use_backface_culling = culling
    return mat


def mat_unlit(name):
    """Unlit (KHR_materials_unlit) vertex-colour material with vertex alpha: skies, mist, aurora, water."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(vc.outputs['Alpha'], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(vc.outputs['Color'], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    mat.blend_method = 'BLEND'
    mat.use_backface_culling = False
    return mat


# ----------------------------------------------------------------------------------------------------------------------
# geometry accumulator
# ----------------------------------------------------------------------------------------------------------------------
def newell(pts):
    n = Vector((0, 0, 0))
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


class Build:
    """One future mesh object. mats: list of Blender materials (face material index = slot)."""

    def __init__(self, name, mats):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new('Col')
        self.flag = self.bm.verts.layers.int.new('done')
        self.mats = list(mats)

    # -- low level ---------------------------------------------------------------------------------------------------
    def _paint(self, start, col):
        """Paint every vertex created since the last paint call (tracked with an int layer, robust to bmesh op reordering)."""
        bm = self.bm
        bm.normal_update()
        for v in bm.verts:
            if v[self.flag]:
                continue
            c = col(v.co.copy(), v.normal.copy()) if callable(col) else col
            a = c[3] if len(c) > 3 else 1.0
            r, g, b = lin(c[:3])
            v[self.col] = (r, g, b, a)
            v[self.flag] = 1

    def _mark(self):
        return 0

    def _style_new(self, mat, smooth):
        for f in self.bm.faces:
            if all(v[self.flag] == 0 for v in f.verts):
                f.smooth = smooth
                f.material_index = mat

    def _face(self, verts, mat, smooth, hint=None):
        vs = list(verts)
        if hint is not None:
            n = newell([v.co for v in vs])
            if n.dot(hint) < 0:
                vs.reverse()
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return None
        f.material_index = mat
        f.smooth = smooth
        return f

    def _v(self, co):
        return self.bm.verts.new(Vector(co))

    # -- generic surfaces --------------------------------------------------------------------------------------------
    def poly(self, pts, col, mat=0, smooth=False, hint=None):
        """A single n-gon with its own vertices."""
        s = self._mark()
        vs = [self._v(p) for p in pts]
        self._face(vs, mat, smooth, hint)
        self._paint(s, col)

    def grid(self, rows, col, mat=0, smooth=True, hint=None, closed_u=False):
        """rows: list of lists of points (same length).  Quads between consecutive rows; closed_u wraps the columns."""
        s = self._mark()
        vr = [[self._v(p) for p in row] for row in rows]
        for i in range(len(vr) - 1):
            n = len(vr[i])
            for j in range(n if closed_u else n - 1):
                j2 = (j + 1) % n
                a, b, c, d = vr[i][j], vr[i][j2], vr[i + 1][j2], vr[i + 1][j]
                h = hint((a.co + b.co + c.co + d.co) / 4) if callable(hint) else hint
                if (a.co - b.co).length < 1e-7:
                    self._face([a, c, d], mat, smooth, h)
                elif (c.co - d.co).length < 1e-7:
                    self._face([a, b, c], mat, smooth, h)
                else:
                    self._face([a, b, c, d], mat, smooth, h)
        self._paint(s, col)
        return vr

    def heightfield(self, xs, zs, yfun, col, mat=0, smooth=True, hint=(0, -1, 0)):
        """Patch over the XZ plane: y = yfun(x, z).  Front facing -Y by default."""
        rows = [[(x, yfun(x, z), z) for x in xs] for z in zs]
        return self.grid(rows, col, mat, smooth, Vector(hint))

    def loft(self, rings, col, mat=0, smooth=True, closed=True, cap0=False, cap1=False, flip=False):
        """Skin through rings (lists of points).  A ring of a single point is a tip.  Outward = away from ring centroids."""
        s = self._mark()
        vr = []
        cents = []
        for ring in rings:
            vr.append([self._v(p) for p in ring])
            cents.append(sum((Vector(p) for p in ring), Vector()) / len(ring))
        for i in range(len(vr) - 1):
            a_r, b_r = vr[i], vr[i + 1]
            ca, cb = cents[i], cents[i + 1]
            mid = (ca + cb) / 2
            na, nb = len(a_r), len(b_r)
            n = max(na, nb)
            rng = range(n) if closed else range(n - 1)
            for j in rng:
                j2 = (j + 1) % n
                ps = []
                if na == 1:
                    ps = [a_r[0], b_r[j], b_r[j2]]
                elif nb == 1:
                    ps = [a_r[j], a_r[j2], b_r[0]]
                else:
                    ps = [a_r[j], a_r[j2], b_r[j2], b_r[j]]
                    if (a_r[j].co - a_r[j2].co).length < 1e-7:
                        ps = [a_r[j], b_r[j2], b_r[j]]
                    elif (b_r[j].co - b_r[j2].co).length < 1e-7:
                        ps = [a_r[j], a_r[j2], b_r[j2]]
                fc = sum((v.co for v in ps), Vector()) / len(ps)
                hint = fc - mid
                if flip:
                    hint = -hint
                self._face(ps, mat, smooth, hint)
        for ring_idx, cap in ((0, cap0), (len(vr) - 1, cap1)):
            if cap and len(vr[ring_idx]) > 2:
                other = 1 if ring_idx == 0 else len(vr) - 2
                hint = cents[ring_idx] - cents[other]
                self._face(vr[ring_idx], mat, False, hint)
        self._paint(s, col)
        return vr

    # -- primitives --------------------------------------------------------------------------------------------------
    def ngon_ring(self, center, ax_u, ax_v, radius, n, rot=0.0, scale_u=1.0, scale_v=1.0):
        c = Vector(center)
        out = []
        for k in range(n):
            a = rot + TAU * k / n
            out.append(c + ax_u * (math.cos(a) * radius * scale_u) + ax_v * (math.sin(a) * radius * scale_v))
        return out

    def crystal(self, base, direction, radius, length, col, mat=0, sides=6, tip=0.22, taper=0.85, twist=0.0, mid=0.62,
                squash=1.0, rot=0.0, facet_jitter=0.0, seed=0, smooth=False, cap_base=True):
        """Faceted prism crystal: base polygon -> shoulder -> tip point.  direction: unit axis.  tip: fraction of length for the point."""
        d = Vector(direction).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        base = Vector(base)
        r = random.Random(seed)
        jit = [1.0 + (r.random() - 0.5) * facet_jitter for _ in range(sides)]

        def ring(t, rad):
            c = base + d * (length * t)
            pts = []
            for k in range(sides):
                a = rot + twist * t + TAU * k / sides
                rr = rad * jit[k]
                pts.append(c + u * (math.cos(a) * rr) + w * (math.sin(a) * rr * squash))
            return pts

        rings = [ring(0.0, radius), ring(mid * (1 - tip), radius * taper), ring(1 - tip, radius * taper * 0.92),
                 [base + d * length]]
        return self.loft(rings, col, mat, smooth=smooth, closed=True, cap0=cap_base)

    def cone(self, base, direction, r0, r1, length, col, mat=0, sides=12, smooth=True, cap0=True, cap1=True, bulge=0.0,
             segs=1, rot=0.0):
        d = Vector(direction).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        rings = []
        for i in range(segs + 1):
            t = i / segs
            rad = r0 + (r1 - r0) * t + bulge * math.sin(math.pi * t)
            rings.append(self.ngon_ring(Vector(base) + d * (length * t), u, w, max(rad, 1e-4), sides, rot))
        return self.loft(rings, col, mat, smooth=smooth, closed=True, cap0=cap0, cap1=cap1)

    def lathe(self, profile, col, mat=0, sides=16, smooth=True, axis=Vector((0, 0, 1)), center=Vector((0, 0, 0)), cap0=False,
              cap1=False, ellipse=1.0, rot=0.0):
        """profile: [(radius, height)] around the Z axis through `center`."""
        rings = []
        for rad, h in profile:
            if rad <= 1e-6:
                rings.append([center + Vector((0, 0, h))])
            else:
                rings.append(self.ngon_ring(center + Vector((0, 0, h)), Vector((1, 0, 0)), Vector((0, 1, 0)), rad, sides, rot, 1.0, ellipse))
        return self.loft(rings, col, mat, smooth=smooth, closed=True, cap0=cap0, cap1=cap1)

    def box(self, center, size, col, mat=0, smooth=False, rot=(0, 0, 0), bevel=0.0):
        """Box (optional rotation).  bevel>0 makes a chamfered, softly shaded box.  Built face by face (no bmesh.ops, so the
        element order is identical on every run)."""
        s = self._mark()
        m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4()
        half = (size[0] / 2, size[1] / 2, size[2] / 2)
        c = min(bevel, min(half) * 0.9)
        signs = [(sx, sy, sz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        outward = lambda d: (m.to_3x3() @ Vector(d)).normalized()
        if c <= 1e-6:
            vs = {sg: self._v(m @ Vector((sg[0] * half[0], sg[1] * half[1], sg[2] * half[2]))) for sg in signs}
            for ax in range(3):
                for sgn in (-1, 1):
                    quad = [vs[sg] for sg in signs if sg[ax] == sgn]
                    d = [0, 0, 0]
                    d[ax] = sgn
                    self._face(quad, mat, smooth, outward(d))
        else:
            V = {}
            for sg in signs:
                for ax in range(3):
                    co = [sg[k] * (half[k] if k == ax else half[k] - c) for k in range(3)]
                    V[(sg, ax)] = self._v(m @ Vector(co))
            for ax in range(3):
                for sgn in (-1, 1):
                    quad = [V[(sg, ax)] for sg in signs if sg[ax] == sgn]
                    d = [0, 0, 0]
                    d[ax] = sgn
                    self._face(quad, mat, smooth, outward(d))
            for a_, b_ in ((0, 1), (0, 2), (1, 2)):
                for sa in (-1, 1):
                    for sb in (-1, 1):
                        c_ax = 3 - a_ - b_
                        ends = []
                        for sc in (-1, 1):
                            sg = [0, 0, 0]
                            sg[a_], sg[b_], sg[c_ax] = sa, sb, sc
                            ends.append(tuple(sg))
                        quad = [V[(ends[0], a_)], V[(ends[0], b_)], V[(ends[1], b_)], V[(ends[1], a_)]]
                        d = [0, 0, 0]
                        d[a_], d[b_] = sa, sb
                        self._face(quad, mat, smooth, outward(d))
            for sg in signs:
                self._face([V[(sg, 0)], V[(sg, 1)], V[(sg, 2)]], mat, smooth, outward(sg))
        self._paint(s, col)

    def sphere(self, center, radii, col, mat=0, smooth=True, seg=14, rings=9, rot=(0, 0, 0)):
        s = self._mark()
        m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
        top = self._v(m @ Vector((0, 0, 1)))
        bot = self._v(m @ Vector((0, 0, -1)))
        grid = []
        for j in range(1, rings):
            phi = math.pi * j / rings
            grid.append([self._v(m @ Vector((math.sin(phi) * math.cos(TAU * i / seg), math.sin(phi) * math.sin(TAU * i / seg), math.cos(phi)))) for i in range(seg)])
        ctr = m @ Vector((0, 0, 0))
        for i in range(seg):
            j = (i + 1) % seg
            self._face([top, grid[0][i], grid[0][j]], mat, smooth, grid[0][i].co - ctr)
            self._face([bot, grid[-1][j], grid[-1][i]], mat, smooth, grid[-1][i].co - ctr)
            for r in range(len(grid) - 1):
                self._face([grid[r][i], grid[r + 1][i], grid[r + 1][j], grid[r][j]], mat, smooth, grid[r][i].co - ctr)
        self._paint(s, col)

    def blob(self, center, radii, col, mat=0, seed=1, amp=0.25, freq=1.6, subdiv=2, smooth=False, floor=None, rot=0.0,
             sharp=0.0):
        """Lumpy rock: icosphere (own deterministic generator, subdiv=1 is the 20-face icosahedron) displaced by noise.
        floor: flatten everything below this z."""
        s = self._mark()
        t = (1 + 5 ** 0.5) / 2
        base = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
        pts = [Vector(p).normalized() for p in base]
        tri = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
               (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
        for _ in range(max(0, subdiv - 1)):
            cache = {}

            def mid(i, j):
                k = (min(i, j), max(i, j))
                if k not in cache:
                    pts.append(((pts[i] + pts[j]) / 2).normalized())
                    cache[k] = len(pts) - 1
                return cache[k]
            nt = []
            for a_, b_, c_ in tri:
                ab, bc, ca = mid(a_, b_), mid(b_, c_), mid(c_, a_)
                nt += [(a_, ab, ca), (b_, bc, ab), (c_, ca, bc), (ab, bc, ca)]
            tri = nt
        cr, sr = math.cos(rot), math.sin(rot)
        center = Vector(center)
        verts = []
        for d in pts:
            n = fbm(d.x * freq + 11, d.y * freq + 5, d.z * freq + 3, seed, 3) - 0.5
            k = 1.0 + amp * 2 * n
            if sharp:
                k *= 1.0 - sharp * abs(vnoise(d.x * freq * 2.3, d.y * freq * 2.3, d.z * freq * 2.3, seed + 5) - 0.5)
            p = Vector((d.x * radii[0] * k, d.y * radii[1] * k, d.z * radii[2] * k))
            p = Vector((p.x * cr - p.y * sr, p.x * sr + p.y * cr, p.z))
            p += center
            if floor is not None and p.z < floor:
                p.z = floor + (p.z - floor) * 0.12
            verts.append(self._v(p))
        for a_, b_, c_ in tri:
            self._face([verts[a_], verts[b_], verts[c_]], mat, smooth, ((verts[a_].co + verts[b_].co + verts[c_].co) / 3) - center)
        self._paint(s, col)

    def tube(self, pts, radii, col, mat=0, sides=8, smooth=True, cap0=True, cap1=True, segs_per=3):
        """Smooth tube through points with per-point radii (Catmull-Rom)."""
        path, rad = catmull(pts, radii, segs_per)
        rings = ring_frames(path, rad, sides)
        return self.loft(rings, col, mat, smooth=smooth, closed=True, cap0=cap0, cap1=cap1)

    def blade(self, pts, widths, col, mat=0, fold=0.15, segs_per=3, smooth=True, normal=Vector((0, -1, 0)), ts=False, thick=0.0):
        """Leaf/reed blade: ribbon along a Catmull-Rom path, width per point, centre fold.  Faces +normal side.
        ts=True: col(p, n, t, s) gets t along the blade 0..1 and s across -1 (left edge), 0 (midrib), 1 (right edge)."""
        path, wid = catmull(pts, widths, segs_per)
        rows = []
        n = len(path)
        for i, p in enumerate(path):
            t = path[min(n - 1, i + 1)] - path[max(0, i - 1)]
            t.normalize()
            side = t.cross(normal)
            if side.length < 1e-4:
                side = Vector((1, 0, 0))
            side.normalize()
            nn = side.cross(t).normalized()
            w = wid[i]
            rows.append([p - side * w + nn * (w * fold), p - nn * (w * fold * 0.25), p + side * w + nn * (w * fold)])
        if not ts:
            return self.grid(rows, col, mat, smooth, hint=normal)
        vr = [[self._v(p) for p in row] for row in rows]
        meta = {}
        for i, row in enumerate(vr):
            for j, v in enumerate(row):
                meta[v] = (i / max(1, n - 1), j - 1)
        for i in range(n - 1):
            for j in range(2):
                a, b, c, d = vr[i][j], vr[i][j + 1], vr[i + 1][j + 1], vr[i + 1][j]
                if (a.co - b.co).length < 1e-6 and (c.co - d.co).length < 1e-6:
                    continue
                if (c.co - d.co).length < 1e-6:
                    self._face([a, b, c], mat, smooth, normal)
                elif (a.co - b.co).length < 1e-6:
                    self._face([a, c, d], mat, smooth, normal)
                else:
                    self._face([a, b, c, d], mat, smooth, normal)
        self.bm.normal_update()
        for v, (t, s_) in meta.items():
            c = col(v.co.copy(), v.normal.copy(), t, s_)
            r, g, b2 = lin(c[:3])
            v[self.col] = (r, g, b2, c[3] if len(c) > 3 else 1.0)
            v[self.flag] = 1
        return vr

    # -- more shapes -------------------------------------------------------------------------------------------------
    def prism(self, poly, y0, y1, col, mat=0, smooth=False, caps=True):
        """Extrude a 2D polygon given as (x, z) points (counter-clockwise or not) along Y from y0 to y1 (y0 = front side)."""
        s = self._mark()
        f = [self._v((x, y0, z)) for x, z in poly]
        k = [self._v((x, y1, z)) for x, z in poly]
        n = len(poly)
        cen = sum((Vector((x, 0, z)) for x, z in poly), Vector()) / n
        if caps:
            self._face(f, mat, smooth, Vector((0, -1, 0)))
            self._face(k, mat, smooth, Vector((0, 1, 0)))
        for i in range(n):
            j = (i + 1) % n
            mid = (f[i].co + f[j].co) / 2
            out = Vector((mid.x - cen.x, 0, mid.z - cen.z))
            self._face([f[i], f[j], k[j], k[i]], mat, smooth, out)
        self._paint(s, col)

    def annulus(self, ro, ri, y0, y1, a0, a1, n, col, mat=0, smooth=True, cx=0.0, cz=0.0):
        """Ring sector in the XZ plane (axis along Y) between angles a0..a1, outer radius ro, inner radius ri, from y0 (front) to y1."""
        ang = [a0 + (a1 - a0) * i / n for i in range(n + 1)]
        P = lambda r, a, y: (cx + r * math.cos(a), y, cz + r * math.sin(a))
        out = lambda c: Vector((c.x - cx, 0, c.z - cz))
        inn = lambda c: Vector((cx - c.x, 0, cz - c.z))
        self.grid([[P(ro, a, y0) for a in ang], [P(ro, a, y1) for a in ang]], col, mat, smooth, out)
        if ri > 0:
            self.grid([[P(ri, a, y0) for a in ang], [P(ri, a, y1) for a in ang]], col, mat, smooth, inn)
        self.grid([[P(ri, a, y0) for a in ang], [P(ro, a, y0) for a in ang]], col, mat, False, Vector((0, -1, 0)))
        self.grid([[P(ri, a, y1) for a in ang], [P(ro, a, y1) for a in ang]], col, mat, False, Vector((0, 1, 0)))

    def lumpy_lathe(self, profile, col, mat=0, sides=14, amp=0.15, freq=1.4, seed=1, smooth=False, ellipse=1.0, center=(0, 0, 0), cap0=False,
                    cap1=False, rot=0.0, squash_z=1.0):
        """Rock-like lathe: profile [(radius, height)] around Z; each vertex displaced by noise (faceted when smooth=False)."""
        c = Vector(center)
        rings = []
        for i, (rad, h) in enumerate(profile):
            if rad <= 1e-6:
                rings.append([c + Vector((0, 0, h))])
                continue
            ring = []
            for k in range(sides):
                a = rot + TAU * k / sides
                nn = fbm(math.cos(a) * freq + 7, math.sin(a) * freq + 3, h * freq * 0.5, seed, 3) - 0.5
                rr = rad * (1 + amp * 2 * nn)
                ring.append(c + Vector((math.cos(a) * rr, math.sin(a) * rr * ellipse, h + amp * (nn) * rad * 0.5)))
            rings.append(ring)
        return self.loft(rings, col, mat, smooth=smooth, closed=True, cap0=cap0, cap1=cap1)

    # -- output ------------------------------------------------------------------------------------------------------
    def to_object(self, name=None, parent=None, location=(0, 0, 0), recenter=None):
        mesh = bpy.data.meshes.new(name or self.name)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        if 'done' in mesh.attributes:
            mesh.attributes.remove(mesh.attributes['done'])
        obj = bpy.data.objects.new(name or self.name, mesh)
        bpy.context.collection.objects.link(obj)
        for m in self.mats:
            mesh.materials.append(m)
        obj.location = location
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = parent.matrix_world.inverted()
        return obj


# ----------------------------------------------------------------------------------------------------------------------
# curves helpers
# ----------------------------------------------------------------------------------------------------------------------
def catmull(pts, vals, segs_per=3):
    pts = [Vector(p) for p in pts]
    out_p, out_v = [], []
    n = len(pts)
    for i in range(n - 1):
        p0 = pts[max(0, i - 1)]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[min(n - 1, i + 2)]
        for s in range(segs_per):
            t = s / segs_per
            t2, t3 = t * t, t * t * t
            p = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out_p.append(p)
            out_v.append(vals[i] + (vals[i + 1] - vals[i]) * t)
    out_p.append(pts[-1])
    out_v.append(vals[-1])
    return out_p, out_v


def ring_frames(path, radii, sides, rot=0.0):
    rings = []
    n = len(path)
    t0 = (path[1] - path[0]).normalized()
    up = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    u = t0.cross(up).normalized()
    for i in range(n):
        t = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        u = (u - t * u.dot(t)).normalized()
        w = t.cross(u).normalized()
        rings.append([path[i] + u * (math.cos(rot + TAU * k / sides) * radii[i]) + w * (math.sin(rot + TAU * k / sides) * radii[i])
                      for k in range(sides)])
    return rings


# ----------------------------------------------------------------------------------------------------------------------
# AO + seams
# ----------------------------------------------------------------------------------------------------------------------
def bake_ao(objs, shifts=(), rays=24, distance=0.5, strength=0.65, bias=0.01, smooth=1, seed=7, floor=0.0, extra=()):
    """Vertex AO (multiplies the 'Col' attribute).  shifts: world offsets of extra copies of the objects that act as occluders
    only (the neighbours of a modular piece), so the AO continues across the seams.  extra: [(object, offset)] occluders."""
    bpy.context.view_layer.update()
    verts, tris = [], []
    for o in objs:
        mesh = o.data
        mesh.calc_loop_triangles()
        mw = o.matrix_world
        for sh in ((0, 0, 0),) + tuple(shifts):
            base = len(verts)
            off = Vector(sh)
            verts.extend(mw @ v.co + off for v in mesh.vertices)
            tris.extend(tuple(base + i for i in t.vertices) for t in mesh.loop_triangles)
    for o, sh in extra:
        o.data.calc_loop_triangles()
        base = len(verts)
        verts.extend(o.matrix_world @ v.co + Vector(sh) for v in o.data.vertices)
        tris.extend(tuple(base + i for i in t.vertices) for t in o.data.loop_triangles)
    tree = BVHTree.FromPolygons(verts, tris)
    rnd = random.Random(seed)
    for o in objs:
        mesh = o.data
        attr = mesh.color_attributes['Col']
        mw = o.matrix_world
        nmat = mw.to_3x3().inverted().transposed()
        for i, v in enumerate(mesh.vertices):
            p = mw @ v.co
            n = (nmat @ v.normal).normalized()
            up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
            t = n.cross(up).normalized()
            bt = n.cross(t)
            hit = 0.0
            for _ in range(rays):
                u1, u2 = rnd.random(), rnd.random()
                r = math.sqrt(u1)
                phi = TAU * u2
                d = (t * (r * math.cos(phi)) + bt * (r * math.sin(phi)) + n * math.sqrt(max(0.0, 1 - u1))).normalized()
                loc, nrm, idx, dist = tree.ray_cast(p + n * bias, d, distance)
                if loc is not None:
                    hit += 1.0 - 0.5 * (dist / distance)
            occ = max(floor, 1.0 - strength * (hit / rays))
            r, g, b, a = attr.data[i].color
            attr.data[i].color = (r * occ, g * occ, b * occ, a)
    for o in objs:
        if smooth:
            kit.smooth_colors(o, smooth)


def match_seams(obj, x0, x1, eps=1e-4):
    """Average the vertex colours of the vertices at x0 with their partners (same y, z) at x1 so a row of modules shows no seam."""
    mesh = obj.data
    attr = mesh.color_attributes['Col']
    left, right = {}, {}
    key = lambda co: (round(co.y / 0.004), round(co.z / 0.004))
    for i, v in enumerate(mesh.vertices):
        if abs(v.co.x - x0) < eps:
            left.setdefault(key(v.co), []).append(i)
        elif abs(v.co.x - x1) < eps:
            right.setdefault(key(v.co), []).append(i)
    for k, li in left.items():
        ri = right.get(k)
        if not ri:
            continue
        cols = [attr.data[i].color for i in li + ri]
        avg = tuple(sum(c[j] for c in cols) / len(cols) for j in range(4))
        for i in li + ri:
            attr.data[i].color = avg


def seam_normals(obj, x0, x1, eps=1e-4):
    """Custom normals: at the module seams the x component is removed (mirror symmetry across the seam), so smooth shading
    matches the neighbour module."""
    mesh = obj.data
    mesh.update()
    normals = [Vector(n.vector) for n in mesh.corner_normals]
    changed = False
    for li, loop in enumerate(mesh.loops):
        co = mesh.vertices[loop.vertex_index].co
        if abs(co.x - x0) < eps or abs(co.x - x1) < eps:
            n = normals[li]
            n.x = 0.0
            if n.length < 1e-5:
                n = Vector((0, -1, 0))
            normals[li] = n.normalized()
            changed = True
    if changed:
        mesh.normals_split_custom_set([tuple(n) for n in normals])


# ----------------------------------------------------------------------------------------------------------------------
# chamfered / puffy blocks (heightfield patches)
# ----------------------------------------------------------------------------------------------------------------------
def edge_profile(c, rounded):
    if rounded:
        return [(c * (1 - math.cos(a)), math.sin(a)) for a in (0, 0.45, 0.9, math.pi / 2)]
    return [(0.0, 0.0), (c, 1.0)]


def prof_k(d, prof):
    if d <= 0:
        return prof[0][1]
    for (d0, k0), (d1, k1) in zip(prof[:-1], prof[1:]):
        if d <= d1:
            return k0 + (k1 - k0) * (d - d0) / max(1e-9, d1 - d0)
    return 1.0


def pad(b, x0, x1, z0, z1, ylo, yface, col, mat=0, c=0.04, open_l=False, open_r=False, round_l=False, round_r=False, full=None,
        puff=0.0, wobble=0.0, seed=0, round_c=0.1):
    """Chamfered/puffy block (heightfield patch).  z0 top, z1 bottom.  full=(a,b): whole block extent for the puff curve."""
    prof = edge_profile(c, False)
    profl = edge_profile(round_c, True) if round_l else prof
    profr = edge_profile(round_c, True) if round_r else prof
    xs = []
    xs += [x0] if open_l else [x0 + d for d, k in profl]
    fa, fb = full if full else (x0, x1)
    if (x1 - x0) > 0.7:
        xs.append((x0 + x1) / 2)
    xs += [x1] if open_r else [x1 - d for d, k in reversed(profr)]
    xs = sorted(set(round(x, 5) for x in xs))
    zs = sorted(set(round(z, 5) for z in [z0 - d for d, k in prof] + [z1 + d for d, k in prof]), reverse=True)
    hh = yface - ylo

    def yfun(x, z):
        kx = 1.0
        if not open_l:
            kx = min(kx, prof_k(x - x0, profl))
        if not open_r:
            kx = min(kx, prof_k(x1 - x, profr))
        kz = min(prof_k(z0 - z, prof), prof_k(z - z1, prof))
        k = min(kx, kz)
        u = (x - fa) / max(1e-6, fb - fa)
        v = (z - z1) / max(1e-6, z0 - z1)
        bump = math.sin(math.pi * max(0.0, min(1.0, u))) ** 0.7 * math.sin(math.pi * max(0.0, min(1.0, v))) ** 0.7
        w = wobble * (vnoise((x - fa) * 9, z * 9, 0, seed) - 0.5)
        return ylo + hh * k - puff * bump * k + w * k

    b.heightfield(xs, zs, yfun, col, mat, smooth=True)


# ----------------------------------------------------------------------------------------------------------------------
# modular terrain frame
# ----------------------------------------------------------------------------------------------------------------------
class Frame:
    """Where a terrain piece sits on the infinite 1 m "Mid" grid.  Local x of a piece = Mid-local x + offset.
    mid: [-0.5, 0.5] with two seams; endL: [-0.3, 0.3], seam at +0.3 (offset +0.8), free side at -0.3; endR mirrored."""

    def __init__(self, kind):
        self.kind = kind
        if kind == 'mid':
            self.lo, self.hi, self.offset = -0.5, 0.5, 0.0
            self.seam_lo = self.seam_hi = True
            self.free_lo = self.free_hi = False
        elif kind == 'endL':
            self.lo, self.hi, self.offset = -0.3, 0.3, 0.8
            self.seam_lo, self.seam_hi, self.free_lo, self.free_hi = False, True, True, False
        else:
            self.lo, self.hi, self.offset = -0.3, 0.3, -0.8
            self.seam_lo, self.seam_hi, self.free_lo, self.free_hi = True, False, False, True

    @property
    def seams(self):
        return ([self.lo] if self.seam_lo else []) + ([self.hi] if self.seam_hi else [])

    def seam_window(self, x, width=0.16):
        w = 1.0
        for sx in self.seams:
            w *= smoothstep(0.0, width, abs(x - sx))
        return w


def finish_tile(obj, fr, occluders=(), rays=16, distance=0.45, strength=0.75, smooth=1, floor=0.0):
    """AO that sees the neighbours, then seam matching of colours and normals."""
    shifts = ((-1, 0, 0), (1, 0, 0)) if fr.kind == 'mid' else ()
    bake_ao([obj], shifts=shifts, extra=occluders, rays=rays, distance=distance, strength=strength, smooth=smooth, floor=floor)
    if fr.kind == 'mid':
        match_seams(obj, -0.5, 0.5)
        seam_normals(obj, -0.5, 0.5)
    elif fr.kind == 'endL':
        seam_normals(obj, 0.3, 0.3)
    else:
        seam_normals(obj, -0.3, -0.3)


def unify_seams(items, eps=1e-4):
    """items: [(obj, [x of the seam planes])].  Colours of seam vertices are averaged over every piece that has a vertex at the same
    (y, z) on a seam plane, so neighbouring modules (A|B|C, ends) show exactly the same colour on both sides of the joint."""
    table = {}
    key = lambda co: (round(co.y / 0.004), round(co.z / 0.004))
    for obj, xs in items:
        att = obj.data.color_attributes['Col']
        for i, v in enumerate(obj.data.vertices):
            if any(abs(v.co.x - x) < eps for x in xs):
                table.setdefault(key(v.co), []).append(tuple(att.data[i].color))
    avg = {k: tuple(sum(c[j] for c in cs) / len(cs) for j in range(4)) for k, cs in table.items()}
    for obj, xs in items:
        att = obj.data.color_attributes['Col']
        for i, v in enumerate(obj.data.vertices):
            if any(abs(v.co.x - x) < eps for x in xs):
                att.data[i].color = avg[key(v.co)]


def set_seam_colors(obj, xs, fn, eps=1e-4, zmax=-0.4):
    """Overwrite seam-plane vertex colours below zmax with fn(co) -> sRGB triple (a colour that does not depend on the piece)."""
    att = obj.data.color_attributes['Col']
    for i, v in enumerate(obj.data.vertices):
        if v.co.z < zmax and any(abs(v.co.x - x) < eps for x in xs):
            r, g, b = lin(fn(v.co))
            att.data[i].color = (r, g, b, 1.0)


def seam_items(named):
    """named: dict name -> (obj, kind) -> [(obj, [seam x])] for unify_seams."""
    out = []
    for name, (obj, kind) in named.items():
        out.append((obj, {'mid': [-0.5, 0.5], 'endL': [0.3], 'endR': [-0.3]}[kind]))
    return out


# ----------------------------------------------------------------------------------------------------------------------
# scene / animation / export helpers
# ----------------------------------------------------------------------------------------------------------------------
def empty(name, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return o


def adopt(child, parent):
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()


def animate(obj, clip, keys, linear=True):
    """keys: {frame: (rx, ry, rz) radians}  -> object rotation keys stashed on an NLA track named `clip`
    (every node with a track of the same name ends up in ONE glTF animation of that name)."""
    obj.rotation_mode = 'XYZ'
    obj.animation_data_create()
    act = bpy.data.actions.new('%s_%s' % (clip, obj.name))
    obj.animation_data.action = act
    for f in sorted(keys):
        obj.rotation_euler = keys[f]
        obj.keyframe_insert('rotation_euler', frame=f)
    if linear:
        try:
            for fc in act.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = 'LINEAR'
        except Exception:
            pass
    track = obj.animation_data.nla_tracks.new()
    track.name = clip
    track.strips.new(clip, int(min(keys)), act)
    obj.animation_data.action = None
    act.use_fake_user = True


def descendants(obj):
    out = [obj]
    for c in obj.children:
        out.extend(descendants(c))
    return out


def world_bbox(roots):
    bpy.context.view_layer.update()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    tris = 0
    for r in roots:
        for o in descendants(r):
            if o.type != 'MESH':
                continue
            mw = o.matrix_world
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
            for v in o.data.vertices:
                p = mw @ v.co
                for k in range(3):
                    lo[k] = min(lo[k], p[k])
                    hi[k] = max(hi[k], p[k])
    return lo, hi, tris


def manifest_entry(obj, pivot, note):
    lo, hi, tris = world_bbox([obj])
    # game axes: x = x, y = z (up), z = -y (toward the camera)
    return {
        'width': round(hi.x - lo.x, 3), 'height': round(hi.z - lo.z, 3), 'depth': round(hi.y - lo.y, 3),
        'pivot': pivot, 'note': note,
        'bbox': {'min': [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)], 'max': [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)]},
        'tris': tris,
    }


def export(filename, top_nodes, manifest, animations=True):
    os.makedirs(kit.OUT, exist_ok=True)
    path = os.path.join(kit.OUT, filename)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    count = 0
    for r in top_nodes:
        for o in descendants(r):
            o.select_set(True)
            count += 1
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=animations, export_animation_mode='NLA_TRACKS' if animations else 'ACTIONS',
        export_yup=True, export_cameras=False, export_lights=False, export_extras=False,
        export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=False,
        export_image_format='AUTO', export_texcoords=False, export_normals=True,
        export_skins=False, export_force_sampling=True, export_optimize_animation_size=False,
    )
    print('EXPORTED', path, os.path.getsize(path), 'bytes', count, 'objects')
    jpath = os.path.splitext(path)[0] + '.json'
    with open(jpath, 'w') as fh:
        json.dump(manifest, fh, indent=1, sort_keys=False)
    print('MANIFEST', jpath)
    return path
