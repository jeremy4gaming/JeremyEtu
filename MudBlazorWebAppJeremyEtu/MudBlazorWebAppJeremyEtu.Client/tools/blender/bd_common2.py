"""bd_common2 - shared toolbox of bd_marees.py / bd_orage.py (Journey Next "Echos" BACKDROP LAYERS, Blender as OFFLINE RENDERER).

Pipeline of one layer (see `Layer`):
  1. a real lit 3D scene is built (high-poly numpy meshes + modifiers, procedural shader nodes, sun/rim lights, volumes) and seen
     by an ORTHOGRAPHIC camera; props are instanced at x-P, x, x+P so the strip wraps, sky/mist/water noise is periodic by
     construction (cylinder mapped), the render covers [-margin, P+margin];
  2. every GROUP of the layer (e.g. objects / water / glow) is rendered to a float buffer; numpy then blurs them (depth of field,
     FFT gaussian), adds depth haze / height mist / water reflections / foam, composites them back to front;
  3. the Blender COMPOSITOR runs the anisotropic Kuwahara painterly filter (+ blend with the sharp image to keep detail),
     bloom and the colour grade; numpy crops the margins and writes the straight-alpha WebP.
Conventions (author in game-world metres): +X forward, +Z (Blender) = game up, Blender +Y = AWAY from the camera, camera at y=-150
looking along +Y.  World y of the game = Blender z.  A layer's image bottom row is world y = yBottom.
No external images: all textures are procedural nodes or numpy.
"""
import math
import os
import sys
import time
import json
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, Quaternion

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
IMG_ROOT = os.path.join(ROOT, 'wwwroot', 'img', 'journey-next')
TMP = '/private/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/bdB'
TAU = math.tau
CAM_Y = -150.0


# ======================================================================================================================
# small utilities
# ======================================================================================================================
def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def hexs(h):
    """'#rrggbb' -> sRGB floats."""
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def hexc(h, a=1.0):
    """'#rrggbb' -> linear rgba tuple for shader inputs."""
    r, g, b = hexs(h)
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), a)


def lerp(a, b, t):
    return a + (b - a) * t


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Rng:
    def __init__(self, seed):
        self.g = np.random.default_rng(seed)

    def f(self):
        return float(self.g.random())

    def r(self, a, b):
        return a + (b - a) * float(self.g.random())

    def i(self, a, b):
        return int(self.g.integers(a, b))

    def pick(self, seq):
        return seq[int(self.g.integers(0, len(seq)))]

    def arr(self, n):
        return self.g.random(n)

    def normal(self, n=None):
        return float(self.g.normal()) if n is None else self.g.normal(size=n)


# ----------------------------------------------------------------------------------------------------------------------
# numpy value noise (deterministic, vectorised, optional period along x in lattice units)
# ----------------------------------------------------------------------------------------------------------------------
def _hash3(ix, iy, iz, seed):
    ix, iy, iz = (a.astype(np.uint64) & np.uint64(0xFFFFFFFF) for a in (ix, iy, iz))
    n = (ix * np.uint64(73856093)) ^ (iy * np.uint64(19349663)) ^ (iz * np.uint64(83492791)) ^ np.uint64((seed * 2654435761) & 0xFFFFFFFF)
    n &= np.uint64(0xFFFFFFFF)
    n = ((n >> np.uint64(13)) ^ n) & np.uint64(0xFFFFFFFF)
    n = (n * ((n * n * np.uint64(15731) + np.uint64(789221)) & np.uint64(0xFFFFFFFF)) + np.uint64(1376312589)) & np.uint64(0xFFFFFFFF)
    return (n & np.uint64(0xFFFFFF)).astype(np.float64) / 16777215.0


def vnoise(x, y=None, z=None, seed=0, px=0):
    x = np.asarray(x, dtype=np.float64)
    y = np.zeros_like(x) if y is None else np.asarray(y, dtype=np.float64)
    z = np.zeros_like(x) if z is None else np.asarray(z, dtype=np.float64)
    x0, y0, z0 = np.floor(x), np.floor(y), np.floor(z)
    fx, fy, fz = x - x0, y - y0, z - z0
    sx, sy, sz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    x0i, y0i, z0i = x0.astype(np.int64), y0.astype(np.int64), z0.astype(np.int64)

    def h(di, dj, dk):
        i = x0i + di
        if px:
            i = i % px
        return _hash3(i, y0i + dj, z0i + dk, seed)

    c00 = h(0, 0, 0) * (1 - sx) + h(1, 0, 0) * sx
    c10 = h(0, 1, 0) * (1 - sx) + h(1, 1, 0) * sx
    c01 = h(0, 0, 1) * (1 - sx) + h(1, 0, 1) * sx
    c11 = h(0, 1, 1) * (1 - sx) + h(1, 1, 1) * sx
    c0 = c00 * (1 - sy) + c10 * sy
    c1 = c01 * (1 - sy) + c11 * sy
    return c0 * (1 - sz) + c1 * sz


def fbm(x, y=None, z=None, seed=0, octaves=4, px=0, lac=2.03, gain=0.5):
    """Fractal value noise.  With px > 0 the noise is exactly periodic in x with `px` lattice units (lacunarity forced to 2)."""
    x = np.asarray(x, dtype=np.float64)
    tot, amp, norm = 0.0, 1.0, 0.0
    y = np.zeros_like(x) if y is None else np.asarray(y, dtype=np.float64)
    z = np.zeros_like(x) if z is None else np.asarray(z, dtype=np.float64)
    if px:
        lac = 2.0
    for o in range(octaves):
        tot = tot + vnoise(x, y, z, seed + o * 31, px * (2 ** o) if px else 0) * amp
        norm += amp
        x, y, z = x * lac, y * lac, z * lac
        amp *= gain
    return tot / norm


# ======================================================================================================================
# mesh building (numpy accumulators)
# ======================================================================================================================
class MB:
    """Mesh accumulator: add vertex/face blocks (vectorised) + per-vertex float attributes, then `obj()` once."""

    def __init__(self, name):
        self.name = name
        self.v = []
        self.f = []
        self.a = {}
        self.n = 0

    def add(self, verts, faces, **attrs):
        """verts (n,3); faces (m,k) int array (all same k) or list of such arrays; attrs: name -> (n,) or scalar."""
        verts = np.asarray(verts, dtype=np.float32).reshape(-1, 3)
        nv = len(verts)
        fl = faces if isinstance(faces, (list, tuple)) else [faces]
        for fa in fl:
            fa = np.asarray(fa, dtype=np.int64)
            self.f.append(fa + self.n)
        for k in set(list(self.a.keys()) + list(attrs.keys())):
            if k not in self.a:
                self.a[k] = [np.zeros(self.n, dtype=np.float32)]
            val = attrs.get(k, 0.0)
            val = np.broadcast_to(np.asarray(val, dtype=np.float32), (nv,)).copy()
            self.a[k].append(val)
        self.v.append(verts)
        self.n += nv

    def hexa(self, corners, **attrs):
        """Add n hexahedra from corners (n,8,3) ordered (-,-,-),(+,-,-),(+,+,-),(-,+,-),(-,-,+),(+,-,+),(+,+,+),(-,+,+); attrs (n,)."""
        c = np.asarray(corners, dtype=np.float32)
        n = len(c)
        verts = c.reshape(-1, 3)
        base = (np.arange(n) * 8)[:, None, None]
        quad = np.array([[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5]])
        faces = (base + quad[None]).reshape(-1, 4)
        at = {k: np.repeat(np.broadcast_to(np.asarray(v, dtype=np.float32), (n,)), 8) for k, v in attrs.items()}
        self.add(verts, faces, **at)

    def obj(self, mat=None, smooth=True, recalc=True, loc=(0, 0, 0), collection=None, uv_fn=None):
        if not self.v:
            return None
        verts = np.concatenate(self.v)
        mesh = bpy.data.meshes.new(self.name)
        groups = {}
        for fa in self.f:
            groups.setdefault(fa.shape[1], []).append(fa)
        allf = []
        for k, lst in groups.items():
            allf.append(np.concatenate(lst))
        mesh.vertices.add(len(verts))
        mesh.vertices.foreach_set('co', verts.ravel())
        loops_v, loop_start, loop_total = [], [], []
        off = 0
        for fa in allf:
            k = fa.shape[1]
            loops_v.append(fa.ravel())
            loop_start.append(off + np.arange(0, fa.size, k))
            loop_total.append(np.full(len(fa), k))
            off += fa.size
        lv = np.concatenate(loops_v).astype(np.int32)
        ls = np.concatenate(loop_start).astype(np.int32)
        lt = np.concatenate(loop_total).astype(np.int32)
        mesh.loops.add(len(lv))
        mesh.loops.foreach_set('vertex_index', lv)
        mesh.polygons.add(len(ls))
        mesh.polygons.foreach_set('loop_start', ls)
        mesh.polygons.foreach_set('loop_total', lt)
        mesh.update()
        mesh.validate()
        for k, lst in self.a.items():
            arr = np.concatenate(lst)
            if len(arr) < len(verts):
                arr = np.concatenate([arr, np.zeros(len(verts) - len(arr), dtype=np.float32)])
            att = mesh.attributes.new(k, 'FLOAT', 'POINT')
            att.data.foreach_set('value', arr[:len(verts)])
        if recalc:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()
        if smooth:
            mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=bool))
        ob = bpy.data.objects.new(self.name, mesh)
        ob.location = loc
        (collection or bpy.context.scene.collection).objects.link(ob)
        if mat is not None:
            if isinstance(mat, (list, tuple)):
                for m in mat:
                    ob.data.materials.append(m)
            else:
                ob.data.materials.append(mat)
        return ob


def grid_faces(nu, nv, wrap_u=False, wrap_v=False):
    """Quad faces of an (nu x nv) vertex grid (index = i*nv + j)."""
    i = np.arange(nu - (0 if wrap_u else 1))[:, None]
    j = np.arange(nv - (0 if wrap_v else 1))[None, :]
    i1 = (i + 1) % nu
    j1 = (j + 1) % nv
    a = i * nv + j
    b = i1 * nv + j
    c = i1 * nv + j1
    d = i * nv + j1
    return np.stack([a, b, c, d], axis=-1).reshape(-1, 4)


def surface(fn, nu, nv, wrap_u=False, wrap_v=False):
    """Parametric surface: fn(u (nu,nv), v (nu,nv)) -> (nu,nv,3); u,v in 0..1 (wrap excludes the last sample)."""
    ue = nu if wrap_u else nu - 1
    ve = nv if wrap_v else nv - 1
    u = (np.arange(nu) / ue)[:, None] * np.ones((1, nv))
    v = (np.arange(nv) / ve)[None, :] * np.ones((nu, 1))
    p = fn(u, v)
    return p.reshape(-1, 3), grid_faces(nu, nv, wrap_u, wrap_v), u.reshape(-1), v.reshape(-1)


def lathe(profile, seg, y_axis_up=True):
    """Revolve profile [(r, z), ...] around Z.  Returns verts, faces, (angle, along) parameters."""
    prof = np.asarray(profile, dtype=np.float64)
    nv = len(prof)
    ang = np.arange(seg) / seg * TAU
    X = prof[None, :, 0] * np.cos(ang)[:, None]
    Y = prof[None, :, 0] * np.sin(ang)[:, None]
    Z = np.broadcast_to(prof[None, :, 1], (seg, nv))
    v = np.stack([X, Y, Z], axis=-1).reshape(-1, 3)
    return v, grid_faces(seg, nv, wrap_u=True), np.repeat(ang, nv), np.tile(np.arange(nv) / max(1, nv - 1), seg)


def add_mod(ob, kind, **kw):
    m = ob.modifiers.new(kind.title().replace('_', ''), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    return m


def bevel(ob, width=0.03, seg=2, angle=40.0, limit='ANGLE'):
    return add_mod(ob, 'BEVEL', width=width, segments=seg, limit_method=limit, angle_limit=math.radians(angle))


def subsurf(ob, levels=2, render=None, simple=False):
    m = add_mod(ob, 'SUBSURF', levels=levels, render_levels=levels if render is None else render)
    if simple:
        m.subdivision_type = 'SIMPLE'
    return m


def displace(ob, strength, scale=1.0, depth=3, mid=0.5, seed=0, coords='OBJECT', basis='ORIGINAL_PERLIN', name='disp', vgroup=None):
    tex = bpy.data.textures.new('%s_%s' % (ob.name, name), 'CLOUDS')
    tex.noise_scale = scale
    tex.noise_depth = depth
    tex.noise_basis = basis
    m = add_mod(ob, 'DISPLACE', texture=tex, texture_coords=coords, strength=strength, mid_level=mid)
    return m


def weld_normals(ob):
    """Smooth shading with an angle-limited auto smooth equivalent (4.1+: set sharp edges by angle)."""
    pass


def smooth_shade(ob, angle=None):
    me = ob.data
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), dtype=bool))
    me.update()


def link_dup(ob, dx=0.0, dy=0.0, dz=0.0, collection=None):
    """Linked duplicate (shares mesh+materials -> identical object-space textures) shifted by (dx,dy,dz)."""
    c = ob.copy()
    c.location = (ob.location.x + dx, ob.location.y + dy, ob.location.z + dz)
    (collection or ob.users_collection[0]).objects.link(c)
    return c


# ======================================================================================================================
# shader node builder
# ======================================================================================================================
class NB:
    """Terse node-graph builder.  Inputs go as kwargs (spaces -> '_'), node properties as p_xxx; links by passing a socket/node."""

    def __init__(self, mat, clear=True):
        self.mat = mat
        mat.use_nodes = True
        self.nt = mat.node_tree
        if clear:
            self.nt.nodes.clear()
        self.nodes, self.links = self.nt.nodes, self.nt.links
        self.y = 0

    def n(self, kind, **kw):
        node = self.nodes.new(kind)
        for k, v in kw.items():
            if k.startswith('p_'):
                setattr(node, k[2:], v)
            else:
                self.setin(node, k.replace('_', ' '), v)
        return node

    def setin(self, node, name, v):
        sock = node.inputs[name] if isinstance(name, str) else node.inputs[name]
        if isinstance(v, bpy.types.NodeSocket):
            self.links.new(v, sock)
        elif isinstance(v, bpy.types.Node):
            self.links.new(v.outputs[0], sock)
        elif isinstance(v, str) and v.startswith('#'):
            sock.default_value = hexc(v)
        else:
            try:
                sock.default_value = v
            except TypeError:
                sock.default_value = (v, v, v, 1.0) if len(sock.default_value) == 4 else (v, v, v)

    def o(self, node, name=0):
        return node.outputs[name]

    # ---- value helpers: all return a socket
    def val(self, x):
        nd = self.n('ShaderNodeValue')
        nd.outputs[0].default_value = x
        return nd.outputs[0]

    def rgb(self, h):
        nd = self.n('ShaderNodeRGB')
        nd.outputs[0].default_value = hexc(h) if isinstance(h, str) else h
        return nd.outputs[0]

    def math(self, op, a, b=None, c=None, clamp=False):
        nd = self.nodes.new('ShaderNodeMath')
        nd.operation = op
        nd.use_clamp = clamp
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.links.new(v, nd.inputs[i])
            else:
                nd.inputs[i].default_value = v
        return nd.outputs[0]

    def add(self, a, b):
        return self.math('ADD', a, b)

    def sub(self, a, b):
        return self.math('SUBTRACT', a, b)

    def mul(self, a, b):
        return self.math('MULTIPLY', a, b)

    def div(self, a, b):
        return self.math('DIVIDE', a, b)

    def pw(self, a, b):
        return self.math('POWER', a, b)

    def clamp01(self, a):
        return self.math('ADD', a, 0.0, clamp=True)

    def vmath(self, op, a, b=None, c=None, scale=None):
        nd = self.nodes.new('ShaderNodeVectorMath')
        nd.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.links.new(v, nd.inputs[i])
            else:
                nd.inputs[i].default_value = v if hasattr(v, '__len__') else (v, v, v)
        if scale is not None:
            nd.inputs['Scale'].default_value = scale
        return nd.outputs['Vector'] if 'Vector' in nd.outputs else nd.outputs[0]

    def cscale(self, col, k):
        """colour * scalar (k float or socket)."""
        nd = self.nodes.new('ShaderNodeVectorMath')
        nd.operation = 'SCALE'
        if isinstance(col, str):
            col = self.rgb(col)
        self.links.new(col, nd.inputs[0])
        if isinstance(k, bpy.types.NodeSocket):
            self.links.new(k, nd.inputs['Scale'])
        else:
            nd.inputs['Scale'].default_value = k
        return nd.outputs['Vector']

    def cadd(self, a, b):
        nd = self.nodes.new('ShaderNodeVectorMath')
        nd.operation = 'ADD'
        for i, v in enumerate((a, b)):
            if isinstance(v, str):
                v = self.rgb(v)
            self.links.new(v, nd.inputs[i])
        return nd.outputs['Vector']

    def cmul(self, a, b):
        return self.mixc(a, b, 1.0, blend='MULTIPLY')

    def mixc(self, a, b, fac, blend='MIX'):
        nd = self.nodes.new('ShaderNodeMix')
        nd.data_type = 'RGBA'
        nd.blend_type = blend
        nd.clamp_factor = True
        self.setin(nd, 'Factor', fac)
        for idx, v in ((6, a), (7, b)):
            if isinstance(v, str):
                v = self.rgb(v)
            if isinstance(v, bpy.types.NodeSocket):
                self.links.new(v, nd.inputs[idx])
            elif isinstance(v, bpy.types.Node):
                self.links.new(v.outputs[0], nd.inputs[idx])
            else:
                nd.inputs[idx].default_value = v
        return nd.outputs[2]

    def mixf(self, a, b, fac):
        nd = self.nodes.new('ShaderNodeMix')
        nd.data_type = 'FLOAT'
        self.setin(nd, 'Factor', fac)
        for idx, v in ((2, a), (3, b)):
            if isinstance(v, bpy.types.NodeSocket):
                self.links.new(v, nd.inputs[idx])
            else:
                nd.inputs[idx].default_value = v
        return nd.outputs[0]

    def ramp(self, fac, stops, interp='LINEAR'):
        """stops [(pos, '#hex' | rgba | float)] -> colour socket."""
        nd = self.nodes.new('ShaderNodeValToRGB')
        nd.color_ramp.interpolation = interp
        el = nd.color_ramp.elements
        while len(el) < len(stops):
            el.new(0.5)
        for e, (pos, c) in zip(el, stops):
            e.position = pos
            if isinstance(c, str):
                e.color = hexc(c)
            elif isinstance(c, (int, float)):
                e.color = (c, c, c, 1)
            else:
                e.color = c if len(c) == 4 else (c[0], c[1], c[2], 1)
        self.setin(nd, 'Fac', fac)
        return nd.outputs['Color']

    def mapfloat(self, x, a0, a1, b0=0.0, b1=1.0, clamp=True):
        nd = self.nodes.new('ShaderNodeMapRange')
        nd.clamp = clamp
        self.setin(nd, 'Value', x)
        nd.inputs['From Min'].default_value = a0
        nd.inputs['From Max'].default_value = a1
        nd.inputs['To Min'].default_value = b0
        nd.inputs['To Max'].default_value = b1
        return nd.outputs['Result']

    def smooth(self, x, a, b):
        """smoothstep via map range."""
        nd = self.nodes.new('ShaderNodeMapRange')
        nd.interpolation_type = 'SMOOTHSTEP'
        nd.clamp = True
        self.setin(nd, 'Value', x)
        nd.inputs['From Min'].default_value = a
        nd.inputs['From Max'].default_value = b
        return nd.outputs['Result']

    def sep(self, vec):
        nd = self.nodes.new('ShaderNodeSeparateXYZ')
        self.links.new(vec, nd.inputs[0])
        return nd.outputs['X'], nd.outputs['Y'], nd.outputs['Z']

    def comb(self, x, y, z):
        nd = self.nodes.new('ShaderNodeCombineXYZ')
        for name, v in (('X', x), ('Y', y), ('Z', z)):
            self.setin(nd, name, v)
        return nd.outputs[0]

    def coord(self, kind='Object'):
        return self.n('ShaderNodeTexCoord').outputs[kind]

    def geo(self, kind='Position'):
        return self.n('ShaderNodeNewGeometry').outputs[kind]

    def attr(self, name, kind='GEOMETRY'):
        nd = self.n('ShaderNodeAttribute', p_attribute_name=name, p_attribute_type=kind)
        return nd.outputs['Fac']

    def mapping(self, vec, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
        nd = self.n('ShaderNodeMapping')
        self.links.new(vec, nd.inputs['Vector'])
        nd.inputs['Location'].default_value = loc
        nd.inputs['Rotation'].default_value = rot
        nd.inputs['Scale'].default_value = scale
        return nd.outputs[0]

    def noise(self, vec, scale=5.0, detail=4.0, rough=0.5, lac=2.0, distort=0.0, w=None, fourd=False):
        nd = self.n('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough, Lacunarity=lac, Distortion=distort,
                    p_noise_dimensions='4D' if fourd else '3D', p_normalize=True)
        self.links.new(vec, nd.inputs['Vector'])
        if w is not None:
            nd.inputs['W'].default_value = w
        return nd.outputs['Fac']

    def voronoi(self, vec, scale=5.0, kind='F1', rand=1.0, out='Distance', smooth=0.0):
        nd = self.n('ShaderNodeTexVoronoi', Scale=scale, Randomness=rand, p_feature=kind)
        self.links.new(vec, nd.inputs['Vector'])
        return nd.outputs[out]

    def bump(self, height, strength=0.3, dist=0.1, normal=None):
        nd = self.n('ShaderNodeBump', Strength=strength, Distance=dist)
        self.links.new(height, nd.inputs['Height'])
        if normal is not None:
            self.links.new(normal, nd.inputs['Normal'])
        return nd.outputs['Normal']

    def periodic(self, period, freq=1.0, zscale=1.0, space='WORLD', yscale=0.0, zexpr=None):
        """Periodic-in-x coordinates: a cylinder of circumference `period`; vec=(R cos t, R sin t, z) so noise tiles exactly.
        `freq` multiplies the *angular* frequency by an integer (so the period holds)."""
        pos = self.geo('Position') if space == 'WORLD' else self.coord('Object')
        x, y, z = self.sep(pos)
        t = self.mul(x, TAU / period * freq)
        R = period * freq / TAU
        cx = self.mul(self.math('COSINE', t), R)
        cy = self.mul(self.math('SINE', t), R)
        zz = self.mul(z, zscale) if zexpr is None else zexpr
        if yscale:
            zz = self.add(zz, self.mul(y, yscale))
        return self.comb(cx, cy, zz)

    def finish(self, surface=None, volume=None, displacement=None):
        out = self.n('ShaderNodeOutputMaterial')
        if surface is not None:
            self.links.new(surface if isinstance(surface, bpy.types.NodeSocket) else surface.outputs[0], out.inputs['Surface'])
        if volume is not None:
            self.links.new(volume if isinstance(volume, bpy.types.NodeSocket) else volume.outputs[0], out.inputs['Volume'])
        return out

    def principled(self, **kw):
        return self.n('ShaderNodeBsdfPrincipled', **kw)


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m


def emission_mat(name, color, strength=2.0, alpha=None):
    m = new_mat(name)
    nb = NB(m)
    em = nb.n('ShaderNodeEmission', Color=color, Strength=strength)
    nb.finish(em)
    return m


def soft_sprite_mat(name, color_attr=None, strength=3.0, falloff=2.0, ring=0.0, base=None, additive_alpha=True):
    """Camera-facing sprite material.  Needs UV (quad uv 0..1): radial soft disc; vertex attrs: 'rand' -> intensity variance,
    'tint' -> 0..1 colour mix between base[0] and base[1]."""
    m = new_mat(name)
    nb = NB(m)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    x, y, z = nb.sep(nb.vmath('SUBTRACT', uv, (0.5, 0.5, 0.0)))
    r = nb.mul(nb.math('SQRT', nb.add(nb.mul(x, x), nb.mul(y, y))), 2.0)
    soft = nb.pw(nb.math('SUBTRACT', 1.0, r, clamp=True), falloff) if not ring else None
    if ring:
        core = nb.pw(nb.math('SUBTRACT', 1.0, r, clamp=True), falloff)
        edge = nb.math('SUBTRACT', 1.0, nb.mul(nb.math('ABSOLUTE', nb.sub(r, 0.82)), 9.0), clamp=True)
        soft = nb.add(nb.mul(core, 0.25), nb.mul(nb.pw(edge, 1.5), ring))
    rnd = nb.attr('rand')
    tint = nb.attr('tint')
    c0, c1 = base or ('#ffffff', '#ffffff')
    col = nb.mixc(nb.rgb(c0), nb.rgb(c1), tint)
    em = nb.n('ShaderNodeEmission', Strength=strength)
    nb.links.new(col, em.inputs['Color'])
    strength_sock = nb.mul(nb.add(nb.mul(rnd, 1.2), 0.25), strength)
    nb.links.new(strength_sock, em.inputs['Strength'])
    tr = nb.n('ShaderNodeBsdfTransparent')
    mix = nb.n('ShaderNodeMixShader')
    nb.links.new(nb.clamp01(soft), mix.inputs[0])
    nb.links.new(tr.outputs[0], mix.inputs[1])
    nb.links.new(em.outputs[0], mix.inputs[2])
    nb.finish(mix)
    return m


def sprite_quads(name, centers, sizes, rand=None, tint=None, rot=None, mat=None, aspect=None, collection=None):
    """Camera facing (XZ plane) quads with uv. centers (n,3), sizes (n,) full width."""
    c = np.asarray(centers, dtype=np.float64).reshape(-1, 3)
    n = len(c)
    s = np.broadcast_to(np.asarray(sizes, dtype=np.float64), (n,)) * 0.5
    asp = np.ones(n) if aspect is None else np.broadcast_to(np.asarray(aspect, dtype=np.float64), (n,))
    ang = np.zeros(n) if rot is None else np.broadcast_to(np.asarray(rot, dtype=np.float64), (n,))
    cs, sn = np.cos(ang), np.sin(ang)
    corners = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]], dtype=np.float64)
    ux = corners[None, :, 0] * s[:, None] * asp[:, None]
    uz = corners[None, :, 1] * s[:, None]
    X = ux * cs[:, None] - uz * sn[:, None]
    Z = ux * sn[:, None] + uz * cs[:, None]
    verts = np.stack([c[:, None, 0] + X, np.broadcast_to(c[:, None, 1], X.shape), c[:, None, 2] + Z], axis=-1).reshape(-1, 3)
    faces = (np.arange(n)[:, None] * 4 + np.array([[0, 1, 2, 3]])).reshape(-1, 4)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], faces.tolist())
    uvl = mesh.uv_layers.new(name='UVMap')
    uvs = np.tile(np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=np.float32), (n, 1))
    uvl.data.foreach_set('uv', uvs.ravel())
    for k, v in (('rand', rand), ('tint', tint)):
        a = mesh.attributes.new(k, 'FLOAT', 'POINT')
        arr = np.zeros(n) if v is None else np.asarray(v)
        a.data.foreach_set('value', np.repeat(arr, 4).astype(np.float32))
    ob = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.scene.collection).objects.link(ob)
    if mat is not None:
        ob.data.materials.append(mat)
    return ob


# ======================================================================================================================
# scene / camera / lights / render
# ======================================================================================================================
class Cfg:
    theme = 'marees'
    P = 48.0
    quality = os.environ.get('BD_Q', 'prev')          # prev | final
    engine = os.environ.get('BD_ENGINE', 'EEVEE')     # EEVEE | CYCLES
    out = None


C = Cfg()


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = {'layers': None, 'q': C.quality, 'engine': C.engine, 'scale': None}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ('--layers', '-l'):
            opts['layers'] = argv[i + 1].split(',')
            i += 1
        elif a == '--q':
            opts['q'] = argv[i + 1]
            i += 1
        elif a == '--engine':
            opts['engine'] = argv[i + 1].upper()
            i += 1
        elif a == '--scale':
            opts['scale'] = float(argv[i + 1])
            i += 1
        i += 1
    return opts


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)
    for im in list(bpy.data.images):
        bpy.data.images.remove(im)
    return bpy.context.scene


def coll(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(c)
    return c


def sun_light(direction, strength, color=(1, 1, 1), angle_deg=1.5, name='sun'):
    """direction = direction the light TRAVELS."""
    d = Vector(direction).normalized()
    ld = bpy.data.lights.new(name, 'SUN')
    ld.energy = strength
    ld.color = color
    ld.angle = math.radians(angle_deg)
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return ob


def area_light(loc, direction, size, strength, color=(1, 1, 1), name='area', shape='DISK'):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.shape = shape
    ld.size = size
    ld.energy = strength
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler = Vector(direction).normalized().to_track_quat('-Z', 'Y').to_euler()
    return ob


def point_light(loc, power, color=(1, 1, 1), radius=0.2, name='pt'):
    ld = bpy.data.lights.new(name, 'POINT')
    ld.energy = power
    ld.color = color
    ld.shadow_soft_size = radius
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    bpy.context.scene.collection.objects.link(ob)
    return ob


def setup_world(stops, strength=1.0, sun_dir=None, sun_col='#ffe0b0', sun_size=0.35, sun_int=6.0):
    """Gradient world lighting from the elevation of the ray direction (-1..1 mapped to 0..1) with an optional soft sun glow
    (sun_dir = direction TO the sun)."""
    sc = bpy.context.scene
    w = bpy.data.worlds.new('world')
    sc.world = w
    nb = NB(w)
    dirv = nb.vmath('NORMALIZE', nb.n('ShaderNodeTexCoord').outputs['Generated'])
    x, y, z = nb.sep(dirv)
    elev = nb.mapfloat(z, -1.0, 1.0, 0.0, 1.0)
    col = nb.ramp(elev, [(p, c) for p, c in stops])
    if sun_dir is not None:
        sd = Vector(sun_dir).normalized()
        dot = nb.n('ShaderNodeVectorMath', p_operation='DOT_PRODUCT')
        nb.links.new(dirv, dot.inputs[0])
        dot.inputs[1].default_value = tuple(sd)
        glow = nb.pw(nb.math('MAXIMUM', dot.outputs['Value'], 0.0), 6.0 / max(1e-3, sun_size))
        col = nb.mixc(col, nb.rgb(sun_col), nb.clamp01(nb.mul(glow, sun_int * 0.25)))
    bg = nb.n('ShaderNodeBackground', Strength=strength)
    nb.links.new(col, bg.inputs['Color'])
    nb.finish(bg)
    return w


def engine_setup(sc, kind, samples=None, w=None, h=None):
    sc.render.film_transparent = True
    sc.render.resolution_percentage = 100
    if kind == 'CYCLES':
        bpy.ops.preferences.addon_enable(module='cycles')
        sc.render.engine = 'CYCLES'
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        sc.cycles.device = 'GPU'
        sc.cycles.samples = samples or 96
        sc.cycles.use_adaptive_sampling = True
        sc.cycles.adaptive_threshold = 0.01
        sc.cycles.use_denoising = True
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
        sc.cycles.max_bounces = 5
        sc.cycles.diffuse_bounces = 3
        sc.cycles.glossy_bounces = 3
        sc.cycles.transmission_bounces = 6
        sc.cycles.transparent_max_bounces = 8
        sc.cycles.volume_bounces = 1
        sc.cycles.volume_step_rate = 1.5
        sc.cycles.use_light_tree = True
        sc.cycles.sample_clamp_indirect = 8.0
        sc.cycles.film_exposure = 1.0
    else:
        sc.render.engine = 'BLENDER_EEVEE_NEXT'
        e = sc.eevee
        e.taa_render_samples = samples or 48
        e.use_raytracing = True
        e.ray_tracing_method = 'SCREEN'
        e.ray_tracing_options.resolution_scale = '1'
        e.use_shadows = True
        e.shadow_ray_count = 3
        e.shadow_step_count = 8
        e.volumetric_samples = 64
        e.volumetric_tile_size = '2'
        e.volumetric_start = 5.0
        e.volumetric_end = 400.0
        e.use_volumetric_shadows = True
        e.volumetric_shadow_samples = 32
        e.use_gtao = True
        e.gtao_distance = 2.0
        e.fast_gi_method = 'GLOBAL_ILLUMINATION' if hasattr(e, 'fast_gi_method') else None
        e.use_fast_gi = False if hasattr(e, 'use_fast_gi') else None
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.display_settings.display_device = 'sRGB'


class Layer:
    """Geometry of one layer: the window rendered is x in [-margin, P+margin], world y in [yb, yb+H]."""

    def __init__(self, name, ppm, H, yb, P=48.0, margin=6.0, scale=1.0, opaque=False):
        self.name, self.P, self.H, self.yb, self.margin, self.opaque = name, P, H, yb, margin, opaque
        self.ppm = ppm
        self.scale = scale
        self.ppm_r = ppm * scale
        self.W = P + 2 * margin
        self.w_px = int(round(self.W * self.ppm_r / 2.0)) * 2
        self.h_px = int(round(H * self.ppm_r / 2.0)) * 2
        self.out_w = int(round(P * ppm))
        self.out_h = int(round(H * ppm))

    def setup_camera(self, sc):
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        sc.collection.objects.link(cam)
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = self.W
        cam.data.sensor_fit = 'HORIZONTAL'
        cam.data.clip_start = 1.0
        cam.data.clip_end = 600.0
        cam.location = (self.P / 2, CAM_Y, self.yb + self.H / 2)
        cam.rotation_euler = (math.pi / 2, 0, 0)
        sc.camera = cam
        sc.render.resolution_x = self.w_px
        sc.render.resolution_y = self.h_px
        return cam

    def periodic(self, ob, lo, hi):
        """Instance ob (located at x0) at x0 +- k*P so that its geometry extent [x0+lo, x0+hi] covers the render window."""
        out = [ob]
        x = ob.location.x
        for k in (-2, -1, 1, 2):
            xx = x + k * self.P
            if xx + hi > -self.margin - 0.5 and xx + lo < self.P + self.margin + 0.5:
                out.append(link_dup(ob, dx=k * self.P))
        return out


def render_to(sc, path):
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.image_settings.color_depth = '16'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.exr_codec = 'ZIP'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def load_pixels(path, colorspace=None):
    """Load an image file into a float32 (h,w,4) array, rows bottom-up as Blender stores them."""
    im = bpy.data.images.load(path, check_existing=False)
    if colorspace:
        im.colorspace_settings.name = colorspace
    w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)


def gauss_blur(a, sigma_px, axis_sigma=None):
    """Gaussian blur of (h,w,c) via FFT (periodic in x, edge padded in y). axis_sigma=(sx, sy)."""
    sx, sy = axis_sigma if axis_sigma else (sigma_px, sigma_px)
    if sx < 0.3 and sy < 0.3:
        return a
    h, w, c = a.shape
    pad = int(min(h // 2, max(2, 3.2 * sy)))
    ap = np.pad(a, ((pad, pad), (0, 0), (0, 0)), mode='edge')
    H = ap.shape[0]
    fy = np.fft.fftfreq(H)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    k = np.exp(-2 * (np.pi ** 2) * ((sx * fx) ** 2 + (sy * fy) ** 2)).astype(np.float32)
    out = np.empty_like(ap)
    for ch in range(c):
        out[..., ch] = np.fft.irfft2(np.fft.rfft2(ap[..., ch]) * k, s=(H, w))
    return out[pad:pad + h]


def to_image(arr, name, float_buffer=True, alpha_mode='PREMUL', colorspace='Linear Rec.709'):
    h, w, _ = arr.shape
    im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=float_buffer)
    im.colorspace_settings.name = colorspace
    im.alpha_mode = alpha_mode
    im.pixels.foreach_set(np.ascontiguousarray(arr, dtype=np.float32).ravel())
    im.update()
    return im


def save_webp(arr_srgb_straight, path, quality=88, lossless=False):
    """arr (h,w,4) straight alpha, sRGB-encoded 0..1 (rows bottom-up). Written untouched (Raw view)."""
    h, w, _ = arr_srgb_straight.shape
    sc = reset_scene() if False else bpy.context.scene
    im = bpy.data.images.new('out', w, h, alpha=True, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color'
    im.alpha_mode = 'STRAIGHT'
    im.pixels.foreach_set(np.ascontiguousarray(arr_srgb_straight, dtype=np.float32).ravel())
    s = sc.render.image_settings
    s.file_format = 'WEBP'
    s.color_mode = 'RGBA'
    s.quality = quality
    vs = sc.view_settings
    old = (vs.view_transform, vs.look)
    vs.view_transform = 'Raw'
    vs.look = 'None'
    im.save_render(path, scene=sc)
    vs.view_transform, vs.look = old
    bpy.data.images.remove(im)
    return os.path.getsize(path)


def save_png(arr_srgb_straight, path):
    h, w, _ = arr_srgb_straight.shape
    sc = bpy.context.scene
    im = bpy.data.images.new('outp', w, h, alpha=True, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color'
    im.alpha_mode = 'STRAIGHT'
    im.pixels.foreach_set(np.ascontiguousarray(arr_srgb_straight, dtype=np.float32).ravel())
    s = sc.render.image_settings
    s.file_format = 'PNG'
    s.color_mode = 'RGBA'
    s.color_depth = '8'
    vs = sc.view_settings
    old = (vs.view_transform, vs.look)
    vs.view_transform = 'Raw'
    vs.look = 'None'
    im.save_render(path, scene=sc)
    vs.view_transform, vs.look = old
    bpy.data.images.remove(im)


# ======================================================================================================================
# compositor finishing (Kuwahara painterly + bloom) and numpy grade
# ======================================================================================================================
def comp_finish(arr, kuwahara=3.0, detail_keep=0.3, bloom=0.0, bloom_thr=1.0, bloom_size=0.5, sharp=0.0):
    """arr (h,w,4) premultiplied scene-linear -> same layout after the compositor (Kuwahara, blend with sharp, sharpen, bloom)."""
    h, w, _ = arr.shape
    sc = reset_scene()
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.use_nodes = True
    nt = sc.node_tree
    nt.nodes.clear()
    im = to_image(arr, 'src')
    src = nt.nodes.new('CompositorNodeImage')
    src.image = im
    cur = src.outputs['Image']

    def link(a, b):
        nt.links.new(a, b)

    if kuwahara > 0.4:
        k = nt.nodes.new('CompositorNodeKuwahara')
        k.variation = 'ANISOTROPIC'
        k.use_high_precision = True
        k.inputs['Size'].default_value = float(kuwahara)
        k.inputs['Uniformity'].default_value = 3
        k.inputs['Sharpness'].default_value = 0.85
        k.inputs['Eccentricity'].default_value = 1.0
        link(cur, k.inputs['Image'])
        painted = k.outputs['Image']
        if detail_keep > 0:
            mx = nt.nodes.new('CompositorNodeMixRGB')
            mx.blend_type = 'MIX'
            mx.inputs['Fac'].default_value = detail_keep
            mx.use_alpha = False
            link(painted, mx.inputs[1])
            link(cur, mx.inputs[2])
            painted = mx.outputs['Image']
        cur = painted
    if sharp > 0:
        fl = nt.nodes.new('CompositorNodeFilter')
        fl.filter_type = 'SHARPEN'
        fl.inputs['Fac'].default_value = sharp
        link(cur, fl.inputs['Image'])
        cur = fl.outputs['Image']
    if bloom > 0:
        g = nt.nodes.new('CompositorNodeGlare')
        g.glare_type = 'BLOOM'
        g.inputs['Threshold'].default_value = bloom_thr
        g.inputs['Smoothness'].default_value = 0.5
        g.inputs['Strength'].default_value = bloom
        g.inputs['Size'].default_value = bloom_size
        link(cur, g.inputs['Image'])
        cur = g.outputs['Image']
    out = nt.nodes.new('CompositorNodeComposite')
    link(cur, out.inputs['Image'])
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '32'
    path = os.path.join(TMP, '_comp_out.exr')
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return load_pixels(path)


def grade(arr, exposure=0.0, saturation=1.0, contrast=1.0, lift=(0, 0, 0), gain=(1, 1, 1), shoulder=0.85, gamma=1.0, vibrance=0.0,
          alpha_glow=0.0):
    """Premultiplied scene-linear (h,w,4) -> STRAIGHT alpha sRGB 0..1.  Filmic-like soft shoulder keeps saturated highlights.
    alpha_glow: bright premultiplied energy that has no coverage (bloom on transparent pixels) is turned into alpha."""
    a = arr[..., 3:4].astype(np.float32)
    rgb = arr[..., :3].astype(np.float32)
    if alpha_glow > 0:
        energy = np.max(rgb, axis=-1, keepdims=True)
        a = np.maximum(a, np.clip(energy * alpha_glow, 0, 1))
    a = np.clip(a, 0.0, 1.0)
    straight = np.where(a > 1e-4, rgb / np.maximum(a, 1e-4), 0.0)
    straight = straight * (2.0 ** exposure)
    straight = np.maximum(straight, 0.0)
    straight = straight * np.array(gain, dtype=np.float32) + np.array(lift, dtype=np.float32) * (1 - np.minimum(straight, 1.0))
    lum = (straight * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(-1, keepdims=True)
    if vibrance:
        sat_now = np.max(straight, -1, keepdims=True) - np.min(straight, -1, keepdims=True)
        sat = saturation * (1 + vibrance * (1 - np.clip(sat_now, 0, 1)))
    else:
        sat = saturation
    straight = lum + (straight - lum) * sat
    straight = np.maximum(straight, 0.0)
    # soft shoulder (per channel) then contrast around mid grey
    s = shoulder
    straight = np.where(straight < s, straight, s + (1 - s) * (1 - np.exp(-(straight - s) / (1 - s))))
    if gamma != 1.0:
        straight = straight ** (1.0 / gamma)
    if contrast != 1.0:
        straight = np.clip(0.5 + (straight - 0.5) * contrast, 0, None)
        straight = np.where(straight > 1.0, 1.0, straight)
    straight = np.clip(straight, 0, 1)
    enc = np.where(straight <= 0.0031308, straight * 12.92, 1.055 * np.power(straight, 1 / 2.4) - 0.055)
    out = np.concatenate([enc, a], axis=-1)
    return out.astype(np.float32)


def crop_period(arr, layer):
    """Crop margins (x) -> exactly out_w x out_h (works on any scale)."""
    h, w, _ = arr.shape
    x0 = int(round(layer.margin * layer.ppm_r))
    pw = w - 2 * x0
    return arr[:, x0:x0 + pw]


def resize(arr, w, h):
    """Box/bilinear resize (numpy)."""
    ih, iw, c = arr.shape
    if (iw, ih) == (w, h):
        return arr
    sc = bpy.context.scene
    im = to_image(arr, 'rs')
    im.scale(w, h)
    out = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(out)
    bpy.data.images.remove(im)
    return out.reshape(h, w, 4)


# ======================================================================================================================
# layer runner
# ======================================================================================================================
def out_dir(theme, q):
    d = os.path.join(IMG_ROOT, theme) if q == 'final' else os.path.join(TMP, 'prev', theme)
    os.makedirs(d, exist_ok=True)
    return d


def write_manifest(theme, q, period, height, layers_meta, ppm_default=80, ref_y=2.2):
    """Merge the given layer entries into backdrop.json (keeps entries of layers not rendered in this run)."""
    d = out_dir(theme, q)
    path = os.path.join(d, 'backdrop.json')
    cur = {'theme': theme, 'period': period, 'height': height, 'pxPerMetre': ppm_default, 'refCameraY': ref_y, 'layers': []}
    if os.path.exists(path):
        try:
            cur = json.load(open(path))
        except Exception:
            pass
    by = {l['name']: l for l in cur.get('layers', [])}
    for m in layers_meta:
        by[m['name']] = m
    cur['layers'] = sorted(by.values(), key=lambda l: l['order'])
    cur.update({'theme': theme, 'period': period, 'height': height, 'refCameraY': ref_y})
    json.dump(cur, open(path, 'w'), indent=1)


def render_groups(L, sc, groups, tag, samples=None):
    """groups: names of collections to render one by one (each alone). Returns dict name -> premultiplied linear array."""
    res = {}
    for g in groups:
        for c in bpy.data.collections:
            if c.name in groups:
                c.hide_render = (c.name != g)
        path = os.path.join(TMP, '%s_%s.exr' % (tag, g))
        t = time.time()
        render_to(sc, path)
        res[g] = load_pixels(path)
        print('   group %-8s %dx%d  %.1fs' % (g, L.w_px, L.h_px, time.time() - t), flush=True)
    for c in bpy.data.collections:
        c.hide_render = False
    return res


# ======================================================================================================================
# more geometry helpers
# ======================================================================================================================
_ICO = {}


def ico_data(sub=2):
    """Unit icosphere (verts (n,3), faces (m,3))."""
    if sub not in _ICO:
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
        v = np.array([vv.co[:] for vv in bm.verts], dtype=np.float64)
        f = np.array([[l.vert.index for l in fc.loops] for fc in bm.faces], dtype=np.int64)
        bm.free()
        _ICO[sub] = (v, f)
    return _ICO[sub]


def add_spheres(mb, centers, radii, sub=2, squash=None, **attrs):
    """Add many icospheres to a MB (vectorised): centers (n,3), radii (n,) ; attrs per-sphere scalars."""
    v, f = ico_data(sub)
    c = np.asarray(centers, dtype=np.float64).reshape(-1, 3)
    n = len(c)
    r = np.broadcast_to(np.asarray(radii, dtype=np.float64), (n,))
    sq = np.ones(3) if squash is None else np.asarray(squash, dtype=np.float64)
    verts = (v[None] * (r[:, None, None] * sq[None, None, :]) + c[:, None, :]).reshape(-1, 3)
    faces = (f[None] + (np.arange(n) * len(v))[:, None, None]).reshape(-1, 3)
    at = {k: np.repeat(np.broadcast_to(np.asarray(a, dtype=np.float32), (n,)), len(v)) for k, a in attrs.items()}
    mb.add(verts, faces, **at)


def rect_corners(x0, x1, y0, y1, z0, z1):
    """Axis aligned box corners (n,8,3) from arrays/scalars."""
    x0, x1, y0, y1, z0, z1 = np.broadcast_arrays(*(np.asarray(a, dtype=np.float64) for a in (x0, x1, y0, y1, z0, z1)))
    x0, x1, y0, y1, z0, z1 = (np.atleast_1d(a) for a in (x0, x1, y0, y1, z0, z1))
    n = len(x0)
    c = np.zeros((n, 8, 3))
    xs = [x0, x1, x1, x0, x0, x1, x1, x0]
    ys = [y0, y0, y1, y1, y0, y0, y1, y1]
    zs = [z0, z0, z0, z0, z1, z1, z1, z1]
    for i in range(8):
        c[:, i, 0], c[:, i, 1], c[:, i, 2] = xs[i], ys[i], zs[i]
    return c


def shrink(corners, gap):
    """Pull the corners of each hexahedron towards its centre by `gap` metres (x/z only) -> mortar joints."""
    c = corners.copy()
    m = c.mean(axis=1, keepdims=True)
    d = c - m
    ln = np.sqrt(d[..., 0] ** 2 + d[..., 2] ** 2)
    k = np.where(ln > 1e-6, np.maximum(0, ln - gap) / np.maximum(ln, 1e-6), 1.0)
    c[..., 0] = m[..., 0] + d[..., 0] * k
    c[..., 2] = m[..., 2] + d[..., 2] * k
    return c


def bar_corners(p0, p1, w, d, y):
    """Rectangular bar in the XZ plane from p0 to p1 ((n,2) arrays), width w across, depth d along y centred at y."""
    p0 = np.atleast_2d(np.asarray(p0, dtype=np.float64))
    p1 = np.atleast_2d(np.asarray(p1, dtype=np.float64))
    n = len(p0)
    t = p1 - p0
    ln = np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    t = t / ln
    nrm = np.stack([-t[:, 1], t[:, 0]], axis=1)
    w = np.broadcast_to(np.asarray(w, dtype=np.float64), (n,))[:, None] * 0.5
    d = np.broadcast_to(np.asarray(d, dtype=np.float64), (n,)) * 0.5
    y = np.broadcast_to(np.asarray(y, dtype=np.float64), (n,))
    c = np.zeros((n, 8, 3))
    # local (-,-,-)=(start,-w,y-d) ... cube axes: x along bar, y depth, z across
    for idx, (sx, sy, sz) in enumerate([(0, -1, -1), (1, -1, -1), (1, 1, -1), (0, 1, -1), (0, -1, 1), (1, -1, 1), (1, 1, 1), (0, 1, 1)]):
        pt = (p0 if sx == 0 else p1) + nrm * w * sz
        c[:, idx, 0] = pt[:, 0]
        c[:, idx, 2] = pt[:, 1]
        c[:, idx, 1] = y + d * sy
    return c


def blades(rng, xs, zs, ys, hmin, hmax, wmin, wmax, lean=0.35, seg=7, curl=0.5, stiff=1.0, tone_jit=0.15):
    """Vectorised grass/reed blades (camera-facing cards that bend): returns verts, faces, attrs dict.
    xs, zs, ys base positions (n,)."""
    n = len(xs)
    h = hmin + (hmax - hmin) * rng.arr(n)
    w = wmin + (wmax - wmin) * rng.arr(n)
    ln = (rng.arr(n) * 2 - 1) * lean
    ph = rng.arr(n) * TAU
    yaw = (rng.arr(n) - 0.5) * 0.9           # around z: card not perfectly facing the camera
    t = (np.arange(seg + 1) / seg)[None, :]
    # centre line: bends in x with curvature, rises in z
    bend = ln[:, None] * (t ** 1.6) * h[:, None] + curl * np.sin(ph)[:, None] * (t ** 2.2) * h[:, None] * 0.35
    cx = xs[:, None] + bend
    cz = zs[:, None] + h[:, None] * t * (1 - 0.25 * (ln[:, None] ** 2)) - (t ** 3) * h[:, None] * 0.08 * np.abs(ln)[:, None]
    cy = ys[:, None] + t * 0.0
    taper = np.where(t < 0.6, 1.0 - 0.15 * t, 1.0 - 0.15 * 0.6 - (t - 0.6) / 0.4 * 0.82)
    half = (w[:, None] * 0.5) * taper
    ca, sa = np.cos(yaw)[:, None], np.sin(yaw)[:, None]
    L = np.stack([cx - half * ca, cy - half * sa, cz], axis=-1)
    R = np.stack([cx + half * ca, cy + half * sa, cz], axis=-1)
    verts = np.stack([L, R], axis=2).reshape(-1, 3)          # (n, seg+1, 2, 3)
    idx = (np.arange(n)[:, None, None] * (seg + 1) * 2 + np.arange(seg)[None, :, None] * 2)
    quad = np.concatenate([idx + 0, idx + 1, idx + 3, idx + 2], axis=2).reshape(-1, 4)
    tt = np.broadcast_to(t, (n, seg + 1))
    attrs = dict(t=np.repeat(tt.reshape(-1), 2), rand=np.repeat(rng.arr(n), (seg + 1) * 2))
    return verts, quad, attrs


# ======================================================================================================================
# numpy compositing helpers (premultiplied scene-linear arrays, rows bottom-up)
# ======================================================================================================================
def over(fg, bg):
    return fg + bg * (1.0 - fg[..., 3:4])


def row_z(L, h=None):
    """World y of each image row (bottom-up), shape (h,1,1)."""
    h = h or L.h_px
    return (L.yb + (np.arange(h) + 0.5) / L.ppm_r)[:, None, None].astype(np.float32)


def col_x(L, w=None):
    """World x of each image column, shape (1,w,1)."""
    w = w or L.w_px
    return (-L.margin + (np.arange(w) + 0.5) / L.ppm_r)[None, :, None].astype(np.float32)


def haze(arr, L, col_lo, col_hi, amount, z_lo, z_hi, mist=None, desat=0.0, contrast=1.0):
    """Depth haze on premultiplied arr: colours are sRGB hex; the haze colour changes with world height z_lo..z_hi; amount may be a
    scalar; mist=(z0, z1, extra) adds extra haze that fades out between z0 (full) and z1 (none)."""
    z = row_z(L, arr.shape[0])
    u = np.clip((z - z_lo) / (z_hi - z_lo), 0, 1)
    c_lo = np.array(hexc(col_lo)[:3], dtype=np.float32)
    c_hi = np.array(hexc(col_hi)[:3], dtype=np.float32)
    col = c_lo + (c_hi - c_lo) * u
    a = amount * np.ones_like(z)
    if mist:
        z0, z1, ex = mist
        a = a + ex * (1 - sstep(z0, z1, z))
    a = np.clip(a, 0, 0.97).astype(np.float32)
    rgb = arr[..., :3]
    al = arr[..., 3:4]
    if desat:
        lum = (rgb * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(-1, keepdims=True)
        rgb = lum + (rgb - lum) * (1 - desat)
    if contrast != 1.0:
        rgb = al * 0.18 + (rgb - al * 0.18) * contrast
    out = arr.copy()
    out[..., :3] = rgb * (1 - a) + col * a * al
    return out


def mul_alpha(arr, k):
    """Scale coverage (premultiplied: scales all channels)."""
    return arr * k


def row_mask(L, fn):
    z = row_z(L)
    return fn(z).astype(np.float32)


# ======================================================================================================================
# painterly finishing helpers (numpy, premultiplied linear arrays)
# ======================================================================================================================
def rim_light(arr, L, toward=(-0.6, 0.8), col='#ffb36b', strength=1.2, width_m=0.09, soft_m=0.05):
    """Backlit edge glow: pixels whose neighbour on the light side is empty receive a warm glow (clipped by their own coverage)."""
    a = arr[..., 3]
    k = max(1, int(round(width_m * L.ppm_r)))
    dx, dz = toward
    n = math.hypot(dx, dz)
    sx, sz = int(round(dx / n * k)), int(round(dz / n * k))
    sh = np.roll(np.roll(a, -sz, axis=0), sx, axis=1)
    rim = np.clip(a - sh, 0, 1)
    rim = gauss_blur(rim[..., None], 0, (max(0.6, soft_m * L.ppm_r), max(0.6, soft_m * L.ppm_r)))[..., 0]
    rim = np.minimum(rim, a)
    c = np.array(hexc(col)[:3], dtype=np.float32)
    out = arr.copy()
    out[..., :3] += c * (rim * strength)[..., None]
    return out


def grain(arr, amount=0.04, size_px=1.6, seed=5):
    """Subtle canvas grain (multiplicative luminance noise) on premultiplied rgb."""
    rng = np.random.default_rng(seed)
    h, w, _ = arr.shape
    n = rng.standard_normal((h, w, 1)).astype(np.float32)
    n = gauss_blur(n, size_px)
    n = n / (np.std(n) + 1e-6)
    out = arr.copy()
    out[..., :3] *= (1.0 + amount * n)
    return out


def tone_mask(L, arr, fn):
    """Multiply premultiplied rgb by a per-pixel factor fn(x_world, z_world) (shape broadcast)."""
    return arr


def calm(arr, L, z0, z1, k=0.6, sigma_m=0.06, fog_col=None, fog_k=0.0, sat=1.0, dim=1.0, feather_m=1.5, cap=0.0):
    """Lower the contrast of the playable zone (world y z0..z1): blend towards a softened copy, optional fog colour / dimming /
    desaturation.  k = strength at full effect; feathers in/out by feather_m."""
    z = row_z(L, arr.shape[0])
    wgt = (sstep(z0 - feather_m, z0, z) * (1 - sstep(z1, z1 + feather_m, z))).astype(np.float32)
    soft = gauss_blur(arr, 0, (sigma_m * L.ppm_r, sigma_m * L.ppm_r))
    out = arr * (1 - wgt * k) + soft * (wgt * k)
    rgb = out[..., :3]
    al = out[..., 3:4]
    if sat != 1.0:
        lum = (rgb * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(-1, keepdims=True)
        rgb = lum + (rgb - lum) * (1 - wgt * (1 - sat))
    if dim != 1.0:
        rgb = rgb * (1 - wgt * (1 - dim))
    if fog_col and fog_k:
        fc = np.array(hexc(fog_col)[:3], dtype=np.float32)
        rgb = rgb * (1 - wgt * fog_k) + fc * al * (wgt * fog_k)
    if cap:
        capped = cap * (1 - np.exp(-rgb / cap))
        rgb = rgb * (1 - wgt) + capped * wgt
    out = out.copy()
    out[..., :3] = rgb
    return out


def calm2(arr, L, z0, z1, k=0.55, sigma_m=0.35, detail_sigma_m=0.03, fog_col=None, fog_k=0.0, dim=1.0, knee=0.0, feather_m=1.5, sat=1.0):
    """Playable-zone calming that keeps colour: compress local contrast (original -> local mean) in world y z0..z1 + soft knee
    on brightness + optional gentle haze."""
    z = row_z(L, arr.shape[0])
    wgt = (sstep(z0 - feather_m, z0, z) * (1 - sstep(z1, z1 + feather_m, z))).astype(np.float32)
    al = arr[..., 3:4]
    mean = gauss_blur(arr, 0, (sigma_m * L.ppm_r, sigma_m * L.ppm_r))
    ma = np.maximum(mean[..., 3:4], 1e-3)
    mean_c = mean[..., :3] / ma * al                      # local mean colour, masked by own coverage
    fine = gauss_blur(arr, 0, (detail_sigma_m * L.ppm_r, detail_sigma_m * L.ppm_r))
    base = fine[..., :3]
    rgb = base + (mean_c - base) * (wgt * k)
    if sat != 1.0:
        lum = (rgb * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(-1, keepdims=True)
        rgb = lum + (rgb - lum) * (1 - wgt * (1 - sat))
    if knee:
        cp = knee * (1 - np.exp(-rgb / knee))
        rgb = rgb * (1 - wgt) + cp * wgt
    if dim != 1.0:
        rgb = rgb * (1 - wgt * (1 - dim))
    if fog_col and fog_k:
        fc = np.array(hexc(fog_col)[:3], dtype=np.float32)
        rgb = rgb * (1 - wgt * fog_k) + fc * al * (wgt * fog_k)
    out = arr.copy()
    out[..., :3] = rgb
    return out


# ======================================================================================================================
# painted cumulus (numpy SDF clouds, lit by a 2D sun) -- premultiplied linear RGBA aligned to a Layer window
# ======================================================================================================================
def _smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1 - h) + a * h - k * h * (1 - h)


def cumulus_rgba(L, clouds, sun, seed=3, pal=None, detail=0.35, light_k=1.0, under_glow=0.5, edge_m=0.09):
    """clouds: list of dict(x, z, w, h, n, seed) -> an SDF union of puffs on a flat-bottomed ellipse (big base puffs + small top
    puffs).  Periodic in x (the copies at x+-P are rendered too).  sun = (x, z) of the light source in layer metres.
    Returns premultiplied linear RGBA aligned with the layer window."""
    P = L.P
    pal = pal or dict(lit='#fff0dc', mid='#f7c1a8', shade='#b98aa8', rim='#fffbe8', under='#ff9c78')
    H, W = L.h_px, L.w_px
    x = col_x(L, W)[0, :, 0]
    z = row_z(L, H)[:, 0, 0]
    X, Z = np.meshgrid(x, z)
    sd = np.full((H, W), 50.0, dtype=np.float32)
    ppm = L.ppm_r
    for c in clouds:
        r2 = Rng(int(c.get('seed', 0)) * 7 + 11)
        n = c['n']
        u = np.sort(r2.arr(n) * 2 - 1)
        rad = (0.7 + 0.5 * r2.arr(n)) * c['h'] * (1.0 - 0.5 * np.abs(u) ** 1.4)
        lift = 0.25 + 0.3 * r2.arr(n)
        nt = max(3, int(n * 0.55))
        ut = r2.arr(nt) * 1.5 - 0.75
        rt = (0.4 + 0.3 * r2.arr(nt)) * c['h'] * (1.0 - 0.6 * np.abs(ut) ** 1.5)
        pz_all = np.concatenate([c['z'] + rad * lift, c['z'] + (0.8 + 0.6 * r2.arr(nt)) * c['h'] * (1.0 - 0.5 * np.abs(ut) ** 1.5) * 0.85])
        for k in (-1, 0, 1):
            cx = c['x'] + k * P
            if cx + c['w'] * 0.7 < -L.margin or cx - c['w'] * 0.7 > P + L.margin:
                continue
            px = np.concatenate([cx + u * c['w'] * 0.5, cx + ut * c['w'] * 0.5])
            rr = np.concatenate([rad, rt])
            pz = pz_all
            x0 = int(max(0, (px.min() - rr.max() - 2.0 + L.margin) * ppm))
            x1 = int(min(W, (px.max() + rr.max() + 2.0 + L.margin) * ppm))
            z0 = int(max(0, (c['z'] - 1.0 - L.yb) * ppm))
            z1 = int(min(H, (c['z'] + c['h'] * 4.0 - L.yb) * ppm))
            if x1 <= x0 or z1 <= z0:
                continue
            Xs, Zs = X[z0:z1, x0:x1], Z[z0:z1, x0:x1]
            loc = np.full(Xs.shape, 50.0, dtype=np.float32)
            for i in range(len(px)):
                d = np.sqrt((Xs - px[i]) ** 2 + (Zs - pz[i]) ** 2) - rr[i]
                loc = _smin(loc, d, c['h'] * 0.34)
            loc = np.maximum(loc, (c['z'] - Zs) * 0.8)
            sd[z0:z1, x0:x1] = np.minimum(sd[z0:z1, x0:x1], loc)
    ang = TAU * X / P
    Rr = 1.5 * P / TAU
    nzz = fbm(Rr * np.cos(ang) + 50.0, Rr * np.sin(ang) + 50.0, Z * 1.5, seed=seed, octaves=3)
    sd = sd + (nzz - 0.5) * detail * 1.2
    sds = gauss_blur(sd[..., None], 0, (0.05 * ppm, 0.05 * ppm))[..., 0]
    soft = max(0.6 / ppm, edge_m)
    alpha = 1.0 - sstep(-soft, soft, sd)
    # pseudo volume: height = sqrt of the depth inside the outline, smoothed -> normals that read as a lit puff
    depth = np.clip(-sds, 0, None)
    hgt = np.sqrt(depth + 0.02) * 1.15
    hgt = gauss_blur(hgt[..., None], 0, (0.16 * ppm, 0.16 * ppm))[..., 0]
    gx = np.gradient(hgt, axis=1) * ppm
    gz = np.gradient(hgt, axis=0) * ppm
    nrm = np.sqrt(gx ** 2 + gz ** 2 + 1.0)
    nx, nz_, ny = -gx / nrm, -gz / nrm, 1.0 / nrm
    lx = np.sin(TAU * (sun[0] - X) / P) * 0.9               # periodic (and continuous) light bearing towards the sun
    lz = np.clip((sun[1] - Z) / 10.0, -0.5, 0.9)
    ly = 0.5
    lnn = np.sqrt(lx ** 2 + lz ** 2 + ly ** 2)
    ndl = (nx * lx + nz_ * lz + ny * ly) / lnn
    inner = np.clip(depth / 2.2, 0, 1)
    s = np.clip(0.18 + 0.95 * ndl * light_k, 0, 1) * (1.0 - 0.35 * inner ** 1.5)
    c_sh, c_mid, c_lit, c_rim, c_un = (np.array(lin(np.array(hexs(pal[k]))), dtype=np.float32) for k in ('shade', 'mid', 'lit', 'rim', 'under'))
    t1 = sstep(0.1, 0.5, s)[..., None]
    t2 = sstep(0.5, 0.95, s)[..., None]
    rgb = c_sh * (1 - t1) + c_mid * t1
    rgb = rgb * (1 - t2) + c_lit * t2
    down = np.clip(-nz_ * 1.4, 0, 1) * np.clip(1.0 - inner * 1.6, 0, 1)
    rgb = rgb * (1 - down[..., None] * under_glow) + c_un * (down[..., None] * under_glow)
    rim = np.exp(-((sds + soft * 2.0) / (soft * 5.0)) ** 2) * np.clip(ndl, 0, 1) ** 1.2
    rgb = rgb + c_rim * rim[..., None] * 0.45
    a = alpha.astype(np.float32)[..., None]
    return np.concatenate([rgb * a, a], axis=-1).astype(np.float32)


def seam_score(out):
    """Ratio of the colour jump across the wrap seam to the typical jump between neighbouring columns (1.0 = invisible).
    out: straight-alpha (h,w,4)."""
    a = out[..., 3:4]
    pm = out[..., :3] * a
    cat = np.concatenate([pm, a], axis=-1)
    seam = np.abs(cat[:, 0] - cat[:, -1]).mean()
    inner = np.abs(cat[:, 1:] - cat[:, :-1]).mean()
    mx = np.abs(cat[:, 0] - cat[:, -1]).max(axis=-1)
    return seam / max(inner, 1e-6), float(mx.max())


def periodic_error(out, L, band_m=3.0):
    """True periodicity test on the wide render: the strips x in [a, a+band] and x+P must be identical.  Returns (mean, p99.9, max)
    of the premultiplied difference, using the strip centred on x=0 versus x=P (inside the margins, away from window borders)."""
    r = L.ppm_r
    m = int(round(L.margin * r))
    P = int(round(L.P * r))
    b = int(round(band_m * r))
    w = out.shape[1]
    x0 = m - b // 2 - int(1.0 * r)
    A = out[:, x0:x0 + b]
    B = out[:, x0 + P:x0 + P + b]
    pa = np.concatenate([A[..., :3] * A[..., 3:4], A[..., 3:4]], -1)
    pb = np.concatenate([B[..., :3] * B[..., 3:4], B[..., 3:4]], -1)
    d = np.abs(pa - pb).max(-1)
    if os.environ.get('BD_PDBG'):
        dd = np.clip(d * 4, 0, 1)
        img = np.stack([dd, dd, dd, np.ones_like(dd)], -1).astype(np.float32)
        save_png(img, os.path.join(TMP, 'perr_%s.png' % L.name))
    return float(d.mean()), float(np.percentile(d, 99.9)), float(d.max())


# ======================================================================================================================
# shared helpers moved here (used by both themes) + the layer runner
# ======================================================================================================================
def rough(ob, strength=0.05, scale=0.5, depth=3, seed=0):
    """Pit / chip the surface with a displace modifier (after subdivision): breaks perfect silhouettes."""
    return displace(ob, strength, scale=scale, depth=depth, mid=0.5, coords='OBJECT', name='rough')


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


def leaf_cards(mb, cx, cz, cy, length, width, ang, tint, rand, bend=0.12):
    """Diamond leaf cards in the XZ plane (base (cx,cz), direction ang) with a slight bend in depth."""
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


class Group:
    """Collects objects authored at scale 1 around a base height, applies a uniform scale about (0, *, base) and instances at +-P."""

    def __init__(self, L, base, S):
        self.L, self.base, self.S = L, base, S
        self.items = []

    def add(self, objs, lo, hi):
        self.items.append(([o for o in objs if o is not None], lo, hi))

    def finish(self):
        S, base = self.S, self.base
        for objs, lo, hi in self.items:
            for o in objs:
                o.scale = (S, S, S)
                o.location = (S * o.location.x, S * o.location.y, base + S * (o.location.z - base))
            for o in objs:
                self.L.periodic(o, S * lo, S * hi)


def run_layers(theme, P, HEIGHT, LAYERS, OPTS, SCALE, skip=('lab',)):
    Q = OPTS['q']
    sel = OPTS['layers']
    metas = []
    for spec in LAYERS:
        if (sel and spec['name'] not in sel) or (not sel and spec['name'] in skip):
            continue
        t0 = time.time()
        print('== layer %s (q=%s scale=%.2f engine=%s)' % (spec['name'], Q, SCALE, OPTS['engine']), flush=True)
        L = Layer(spec['name'], spec['ppm'], spec['H'], spec['yb'], P=P, margin=spec.get('margin', 6.0), scale=SCALE if Q != 'final' else 1.0,
                  opaque=spec.get('opaque', False))
        sc = reset_scene()
        eng = spec.get('engine', OPTS['engine']) if OPTS['engine'] == 'AUTO' else OPTS['engine']
        if eng == 'AUTO':
            eng = 'EEVEE'
        engine_setup(sc, eng, samples=spec.get('samples_final') if Q == 'final' else spec.get('samples_prev'))
        L.setup_camera(sc)
        groups = spec['build'](L, sc)
        res = render_groups(L, sc, groups, '%s_%s' % (theme, spec['name']))
        arr = spec['post'](L, res)
        if spec.get('blur_m'):
            arr = gauss_blur(arr, 0, (spec['blur_m'] * L.ppm_r, spec['blur_m'] * L.ppm_r))
        arr = comp_finish(arr, kuwahara=spec.get('kuw', 3.0) * (L.ppm_r / 80.0) ** 0.5 * (1.0 if Q == 'final' else 0.7),
                          detail_keep=spec.get('keep', 0.3), bloom=spec.get('bloom', 0.0), bloom_thr=spec.get('bloom_thr', 1.0),
                          bloom_size=spec.get('bloom_size', 0.5), sharp=spec.get('sharp', 0.0))
        out = grade(arr, **spec.get('grade', {}))
        if spec.get('opaque'):
            out[..., 3] = 1.0
        pe = periodic_error(out, L)
        out = crop_period(out, L)
        d = out_dir(theme, Q)
        if Q == 'final':
            path = os.path.join(d, 'bd_%s.webp' % spec['name'])
            sz = save_webp(out, path, quality=spec.get('quality', 88))
        else:
            path = os.path.join(d, 'bd_%s.png' % spec['name'])
            save_png(out, path)
            sz = os.path.getsize(path)
        ss = seam_score(out)
        print('   -> %s  %dx%d  %.2f MB  %.0fs  seam=%.2f  periodic err mean %.4f p99.9 %.3f max %.3f' % (
            os.path.basename(path), out.shape[1], out.shape[0], sz / 1e6, time.time() - t0, ss[0], pe[0], pe[1], pe[2]), flush=True)
        meta = dict(name=spec['name'], file=os.path.basename(path), parallax=spec['parallax'], py=spec['py'], z=spec['z'],
                    order=spec['order'], yBottom=spec['yb'], opaque=bool(spec.get('opaque', False)), blend=spec.get('blend', 'normal'))
        if spec['ppm'] != 80:
            meta['pxPerMetre'] = spec['ppm']
        if spec['H'] != HEIGHT:
            meta['height'] = spec['H']
        metas.append(meta)
    write_manifest(theme, Q, P, HEIGHT, metas)


# ======================================================================================================================
# numpy atmosphere: mist banks, stars, aurora (premultiplied linear RGBA aligned to a Layer window)
# ======================================================================================================================
def cyl_xy(L, X, scale, ox=0.0):
    """Cylinder coordinates for x so that noise sampled on them is periodic with the layer period."""
    ang = TAU * X / L.P
    R = scale * L.P / TAU
    return R * np.cos(ang) + ox, R * np.sin(ang) + ox


def mist_bank(L, z_base, z_top, col_lo, col_hi, density=1.0, seed=1, scale=0.9, wisps=1.0, top_rim=None, rim_k=0.5, flow=0.0):
    """Layered fog: opaque-ish below z_base fading up to z_top with a billowy noisy top edge.  Returns premultiplied linear RGBA.
    col_lo/col_hi sRGB hex (lower = deeper shade, upper = lit by the sky).  top_rim = lit rim colour on the top edge."""
    H, W = L.h_px, L.w_px
    x = col_x(L, W)[0, :, 0]
    z = row_z(L, H)[:, 0, 0]
    X, Z = np.meshgrid(x, z)
    cx, cy = cyl_xy(L, X, scale)
    n1 = fbm(cx, cy, Z * scale * 0.55, seed=seed, octaves=5)
    n2 = fbm(cx * 2.1 + 7, cy * 2.1 + 7, Z * scale * 1.3, seed=seed + 5, octaves=4)
    top = z_top + (n1 - 0.5) * (z_top - z_base) * 0.9 * wisps
    t = (top - Z) / max(1e-3, (z_top - z_base))
    a = sstep(0.0, 1.0, t) ** 0.8 * density
    a = np.clip(a * (0.75 + 0.5 * n2), 0, 1).astype(np.float32)
    lo = np.array(hexc(col_lo)[:3], dtype=np.float32)
    hi = np.array(hexc(col_hi)[:3], dtype=np.float32)
    k = np.clip(1.0 - t, 0, 1)[..., None] * 0.9 + (n2[..., None] - 0.5) * 0.35
    rgb = lo + (hi - lo) * np.clip(k, 0, 1)
    if top_rim:
        rc = np.array(hexc(top_rim)[:3], dtype=np.float32)
        edge = np.exp(-(np.clip(t, 0, 3) / 0.22) ** 2) * (1 - a * 0.4)
        rgb = rgb + rc * (edge * rim_k)[..., None]
    a3 = a[..., None]
    return np.concatenate([rgb * a3, a3], axis=-1).astype(np.float32)


def stamp_add(canvas, xs, ys, sig, rgb, amp, wrap=True):
    """Add Gaussian blobs (pixel coordinates, sig in px, rgb (n,3), amp (n,)) to a float canvas (h,w,3) in place."""
    h, w, _ = canvas.shape
    for i in range(len(xs)):
        s = max(0.35, float(sig[i]))
        rad = int(math.ceil(s * 3.2)) + 1
        x0, y0 = int(round(xs[i])), int(round(ys[i]))
        if y0 + rad < 0 or y0 - rad >= h:
            continue
        gx = np.arange(x0 - rad, x0 + rad + 1)
        gy = np.arange(max(0, y0 - rad), min(h, y0 + rad + 1))
        if len(gy) == 0:
            continue
        kx = np.exp(-((gx - xs[i]) ** 2) / (2 * s * s))
        ky = np.exp(-((gy - ys[i]) ** 2) / (2 * s * s))
        blob = ky[:, None] * kx[None, :] * amp[i]
        gxm = gx % w if wrap else gx
        if not wrap:
            ok = (gx >= 0) & (gx < w)
            gxm, blob = gxm[ok], blob[:, ok]
        canvas[gy[0]:gy[-1] + 1][:, gxm] += blob[..., None] * rgb[i]


def starfield(L, seed=7, n_small=3200, n_mid=420, n_big=46, n_cross=7, milky=None, pal=None, gain=1.0):
    """Dense periodic star field -> additive linear RGB canvas (h,w,3).  milky = (z_center, amplitude, width, slope) concentrates stars
    along a band."""
    H, W = L.h_px, L.w_px
    P = L.P
    rng = Rng(seed)
    ppm = L.ppm_r
    canvas = np.zeros((H, W, 3), dtype=np.float32)
    pal = pal or [(0.55, '#cfe0ff'), (0.25, '#ffffff'), (0.12, '#ffe2b8'), (0.08, '#ffc6e0')]
    cols = [np.array(hexc(h)[:3], dtype=np.float32) for _, h in pal]
    wts = np.array([w for w, _ in pal])
    wts = wts / wts.sum()

    def pick(n):
        idx = rng.g.choice(len(cols), n, p=wts)
        return np.stack([cols[i] for i in idx])

    def place(n, sig_rng, amp_rng, band_k=0.0):
        xs, zs = [], []
        while len(xs) < n:
            x = rng.r(0, P)
            z = L.yb + rng.r(0, L.H)
            if milky and band_k:
                zc, amp, wd, slope = milky
                zc = zc + amp * math.sin(TAU * x / P)
                dens = 0.35 + band_k * math.exp(-((z - zc) / wd) ** 2)
                if rng.f() > dens:
                    continue
            xs.append(x)
            zs.append(z)
        xs, zs = np.array(xs), np.array(zs)
        sig = sig_rng[0] + (sig_rng[1] - sig_rng[0]) * rng.arr(n) ** 2.5
        amp = (amp_rng[0] + (amp_rng[1] - amp_rng[0]) * rng.arr(n) ** 3.0) * gain
        return xs, zs, sig, amp

    for (n, sr, ar, bk, nm) in ((n_small, (0.45, 0.8), (0.12, 0.7), 1.6, 'small'), (n_mid, (0.7, 1.15), (0.5, 1.5), 1.0, 'mid'),
                                (n_big, (1.0, 1.6), (1.6, 4.0), 0.5, 'big')):
        xs, zs, sig, amp = place(n, sr, ar, bk)
        c = pick(n)
        for k in (-1, 0, 1):
            px = (xs + k * P + L.margin) * ppm
            py = (zs - L.yb) * ppm
            stamp_add(canvas, px, py, sig * (ppm / 40.0) ** 0.5 * 1.0, c, amp, wrap=False)
        if nm == 'big':
            # soft halo of the brightest
            for k in (-1, 0, 1):
                px = (xs + k * P + L.margin) * ppm
                py = (zs - L.yb) * ppm
                stamp_add(canvas, px, py, sig * 5.5 * (ppm / 40.0) ** 0.5, c, amp * 0.06, wrap=False)
    # diffraction crosses on a few
    xs, zs, sig, amp = place(n_cross, (1.2, 1.6), (3.0, 5.0), 0.0)
    c = pick(n_cross)
    for i in range(n_cross):
        for k in (-1, 0, 1):
            px = (xs[i] + k * P + L.margin) * ppm
            py = (zs[i] - L.yb) * ppm
            ln = (0.7 + 0.5 * rng.f()) * ppm
            for (dx, dy) in ((1, 0), (0, 1)):
                m = int(ln * 3)
                for s_ in range(-m, m + 1):
                    f = math.exp(-abs(s_) / (ln * 0.5)) * 0.9
                    stamp_add(canvas, np.array([px + dx * s_]), np.array([py + dy * s_]), np.array([0.5 * (ppm / 40.0) ** 0.5]), c[i:i + 1],
                              np.array([amp[i] * f * 0.12]), wrap=False)
    return canvas


def aurora_rgba(L, ribbons, seed=3, gain=1.0):
    """Aurora curtains.  ribbons: list of dict(z, amp, k (integer cycles), phase, height, width_k (ray freq), gain, cols (3 hex low/mid/high)).
    Returns additive-style premultiplied RGBA (alpha ~ luminance so it can be composited with 'over' on the sky)."""
    H, W = L.h_px, L.w_px
    P = L.P
    x = col_x(L, W)[0, :, 0]
    z = row_z(L, H)[:, 0, 0]
    X, Z = np.meshgrid(x, z)
    out = np.zeros((H, W, 3), dtype=np.float32)
    for ri, r in enumerate(ribbons):
        base = (r['z'] + r['amp'] * np.sin(TAU * r['k'] * x / P + r['phase']) + 0.45 * r['amp'] * np.sin(TAU * (r['k'] * 2 + 1) * x / P + r['phase'] * 1.7))
        base = base[None, :]
        t = (Z - base) / r['height']
        # curtain: sharp lower edge, long soft decay upward
        env = sstep(-0.03, 0.06, t) * np.exp(-np.clip(t, 0, None) * 2.4) * (t < 2.2)
        env = env * np.clip(1.0 - np.clip(t - 0.85, 0, None) * 1.6, 0, 1)
        # vertical rays: periodic noise on the cylinder, stretched vertically
        nr = max(2, int(round(P * r['width_k'])))              # integer number of ray cells per period -> exactly periodic
        rays = vnoise(x * nr / P, seed=seed + ri * 13, px=nr)[None, :]
        rays2 = vnoise(x * (nr * 3) / P + 0.5, seed=seed + ri * 29, px=nr * 3)[None, :]
        rv = 0.35 + 1.05 * sstep(0.25, 0.85, rays * 0.65 + rays2 * 0.35)
        fold = vnoise(x * 3 / P + 0.37 * ri, seed=seed + 100 + ri, px=3)[None, :]
        bright = 0.35 + 0.9 * sstep(0.2, 0.8, fold)
        stria = 1.0 + 0.2 * (vnoise(X * 6 / P, Z * 3.0, seed=seed + 7 + ri, px=6) - 0.5)
        inten = env * rv * bright * stria * r['gain'] * gain
        c0, c1, c2 = (np.array(hexc(h)[:3], dtype=np.float32) for h in r['cols'])
        u = np.clip(t, 0, 1.6)[..., None]
        col = np.where(u < 0.35, c0 + (c1 - c0) * (u / 0.35), c1 + (c2 - c1) * np.clip((u - 0.35) / 0.9, 0, 1))
        out += col * inten[..., None]
    out = gauss_blur(out, 0, (0.045 * L.ppm_r, 0.04 * L.ppm_r))
    lum = out.max(axis=-1, keepdims=True)
    a = np.clip(lum * 0.9, 0, 1)
    return np.concatenate([out, a], axis=-1).astype(np.float32)
