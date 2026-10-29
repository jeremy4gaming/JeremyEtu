"""Shared pipeline for the Journey Next BACKDROP LAYERS ("2026 painted-3D"): Blender as an OFFLINE RENDERER.

Every layer is a lit 3D scene (real shader nodes, GI, soft shadows, volumetric fog) seen by an ORTHOGRAPHIC camera
and rendered as a horizontally SEAMLESS strip of `period` metres:
  * props are built at x-P, x, x+P (via `periodic(x, halfwidth, build)`) so the strip wraps; sun/world lights are
    translation invariant, local lights are duplicated the same way;
  * the render covers [-margin, period+margin]; compositor filters (Kuwahara, bloom, blur) run on the wide image and the
    margins are cropped afterwards, so there is no edge artefact at the seam;
  * the painterly finish is the compositor's anisotropic Kuwahara filter, then bloom + colour grade.
Conventions: Blender +X = game +X, Blender +Z = game up, Blender +Y = AWAY from the camera (game -Z). The camera sits at
y=-120 looking along +Y; objects at larger y are farther (more volumetric haze).
No external images: every texture is procedural nodes or numpy.
"""
import math
import os
import sys
import time
import json
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
IMG_ROOT = os.path.join(ROOT, 'wwwroot', 'img', 'journey-next')
TMP = '/private/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/bdA'
KEY_DIR = Vector((0.68, 0.48, -0.55)).normalized()      # light travel direction: from upper-left-front, going right/back/down
RIM_DIR = Vector((-0.55, -0.55, -0.25)).normalized()    # cool rim from the back-right (travels left/towards camera)


# ----------------------------------------------------------------------------- small utilities
def hexc(h, a=1.0):
    h = h.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), a)


class Rng:
    """Deterministic generator (numpy PCG64 with a fixed seed)."""
    def __init__(self, seed):
        self.g = np.random.default_rng(seed)

    def f(self):
        return float(self.g.random())

    def r(self, a, b):
        return a + (b - a) * float(self.g.random())

    def pick(self, seq):
        return seq[int(self.g.integers(0, len(seq)))]

    def arr(self, n):
        return self.g.random(n)


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)


# ----------------------------------------------------------------------------- mesh creation
def mesh_obj(name, verts, faces, uv=None, attrs=None, smooth=True, mat=None, collection=None):
    """verts (n,3) / faces list or (m,k) array. uv: (n,2) per-vertex. attrs: {name: (n,) float} point attributes."""
    verts = np.asarray(verts, dtype=np.float32)
    mesh = bpy.data.meshes.new(name)
    if isinstance(faces, np.ndarray) and faces.ndim == 2:
        nv = faces.shape[1]
        mesh.vertices.add(len(verts))
        mesh.vertices.foreach_set('co', verts.ravel())
        mesh.loops.add(faces.size)
        mesh.loops.foreach_set('vertex_index', faces.astype(np.int32).ravel())
        mesh.polygons.add(len(faces))
        mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, nv, dtype=np.int32))
        mesh.polygons.foreach_set('loop_total', np.full(len(faces), nv, dtype=np.int32))
        mesh.update()
    else:
        mesh.from_pydata(verts.tolist(), [], [list(f) for f in faces])
        mesh.update()
    if smooth:
        mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=bool))
    if uv is not None:
        layer = mesh.uv_layers.new(name='UVMap')
        uv = np.asarray(uv, dtype=np.float32)
        li = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get('vertex_index', li)
        layer.data.foreach_set('uv', uv[li].ravel())
    for k, v in (attrs or {}).items():
        a = mesh.attributes.new(k, 'FLOAT', 'POINT')
        a.data.foreach_set('value', np.asarray(v, dtype=np.float32))
    obj = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.scene.collection).objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def geo_obj(name, geo, mat=None, smooth=True):
    """Build an object from an env_jardins.Geo (positions + faces only)."""
    return mesh_obj(name, np.array(geo.v, dtype=np.float32), [list(f) for f in geo.f], smooth=smooth, mat=mat)


def add_modifier(obj, kind, **kw):
    m = obj.modifiers.new(kind.title(), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    return m


def noise_displace(obj, scale, strength, seed=0, mid=0.5, coords='OBJECT', depth=2, name='disp'):
    tex = bpy.data.textures.new('%s_%s' % (obj.name, name), 'CLOUDS')
    tex.noise_scale = scale
    tex.noise_depth = depth
    tex.noise_basis = 'ORIGINAL_PERLIN'
    m = obj.modifiers.new('Displace', 'DISPLACE')
    m.texture = tex
    m.texture_coords = coords
    m.strength = strength
    m.mid_level = mid
    return m


# ----------------------------------------------------------------------------- vectorised leaves
def leaf_cloud(name, P, T, N, L, Wd, curl, rand, tone, mat, fold=0.22, tip=0.8, rows=4, cols=2, base=0.0, seed=0, smooth=True):
    """A single mesh of leaves. P base points, T long axis, N face normal (all (n,3)), L length, Wd width, curl, rand, tone (n,).
    Leaf outline: pointed ellipse with a V fold; UV (u across, v along); point attributes `rand` and `tone`."""
    P, T, N = (np.asarray(a, dtype=np.float32) for a in (P, T, N))
    L, Wd, curl, rand, tone = (np.asarray(a, dtype=np.float32) for a in (L, Wd, curl, rand, tone))
    n = len(P)
    T = T / np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-6)
    B = np.cross(N, T)
    B = B / np.maximum(np.linalg.norm(B, axis=1, keepdims=True), 1e-6)
    N2 = np.cross(T, B)
    v = np.linspace(0, 1, rows + 1, dtype=np.float32)
    u = np.linspace(-1, 1, cols + 1, dtype=np.float32)
    shape = np.sin(np.pi * np.clip(v, 0, 1) ** tip) ** 0.85
    shape[0] = 0.04
    vv, uu = np.meshgrid(v, u, indexing='ij')                 # (rows+1, cols+1)
    sh = shape[:, None]
    along = (L[:, None, None] * vv[None])[..., None] * T[:, None, None, :]
    across = (Wd[:, None, None] * 0.5 * sh[None] * uu[None])[..., None] * B[:, None, None, :]
    lift = (curl[:, None, None] * L[:, None, None] * vv[None] ** 2 + fold * Wd[:, None, None] * 0.5 * sh[None] * (1 - np.abs(uu[None])) + base)[..., None] * N2[:, None, None, :]
    pos = P[:, None, None, :] + along + across + lift          # (n, rows+1, cols+1, 3)
    verts = pos.reshape(-1, 3)
    idx = np.arange(n * (rows + 1) * (cols + 1)).reshape(n, rows + 1, cols + 1)
    q = np.stack([idx[:, :-1, :-1], idx[:, 1:, :-1], idx[:, 1:, 1:], idx[:, :-1, 1:]], axis=-1).reshape(-1, 4)
    uvs = np.stack([np.broadcast_to((uu * 0.5 + 0.5)[None], (n,) + uu.shape), np.broadcast_to(vv[None], (n,) + vv.shape)], axis=-1).reshape(-1, 2)
    per = (rows + 1) * (cols + 1)
    attrs = {'rand': np.repeat(rand, per), 'tone': np.repeat(tone, per)}
    return mesh_obj(name, verts, q, uv=uvs, attrs=attrs, smooth=smooth, mat=mat)


def fib_sphere(n, rng=None):
    k = np.arange(n) + 0.5
    z = 1 - 2 * k / n
    r = np.sqrt(np.maximum(0, 1 - z * z))
    a = k * 2.399963229728653
    return np.stack([r * np.cos(a), r * np.sin(a), z], axis=1).astype(np.float32)


def rot_axis(v, axis, ang):
    c, s = np.cos(ang), np.sin(ang)
    axis = axis / np.linalg.norm(axis)
    return v * c + np.cross(axis, v) * s + axis * (v @ axis)[..., None] * (1 - c)


# ----------------------------------------------------------------------------- shader helpers
class NT:
    """Tiny node-tree builder."""
    def __init__(self, name, surface=True):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        for n in list(self.t.nodes):
            self.t.nodes.remove(n)
        self.out = self.t.nodes.new('ShaderNodeOutputMaterial')
        self.x = -200

    def n(self, kind, **kw):
        node = self.t.nodes.new(kind)
        node.location = (self.x, 0)
        self.x -= 220
        for k, v in kw.items():
            if k == 'inputs':
                for ik, iv in v.items():
                    node.inputs[ik].default_value = iv
            else:
                setattr(node, k, v)
        return node

    def l(self, a, b):
        self.t.links.new(a, b)

    def ramp(self, stops, fac=None, interp='LINEAR'):
        r = self.n('ShaderNodeValToRGB')
        r.color_ramp.interpolation = interp
        el = r.color_ramp.elements
        while len(el) > len(stops):
            el.remove(el[-1])
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position = p
            e.color = hexc(c) if isinstance(c, str) else c
        if fac is not None:
            self.l(fac, r.inputs['Fac'])
        return r

    def mapping(self, coord, scale=(1, 1, 1), loc=(0, 0, 0)):
        m = self.n('ShaderNodeMapping')
        m.inputs['Scale'].default_value = scale
        m.inputs['Location'].default_value = loc
        self.l(coord, m.inputs['Vector'])
        return m

    def noise(self, vec, scale=5.0, detail=4.0, rough=0.5, distortion=0.0, w=0.0):
        nn = self.n('ShaderNodeTexNoise', noise_dimensions='3D')
        nn.inputs['Scale'].default_value = scale
        nn.inputs['Detail'].default_value = detail
        nn.inputs['Roughness'].default_value = rough
        nn.inputs['Distortion'].default_value = distortion
        if vec is not None:
            self.l(vec, nn.inputs['Vector'])
        return nn

    def periodic(self, coord, period):
        """Texture coordinates that repeat exactly every `period` metres in X (a circle in XY, Z untouched)."""
        sep = self.n('ShaderNodeSeparateXYZ')
        self.l(coord, sep.inputs['Vector'])
        ang = self.math('MULTIPLY', sep.outputs['X'], 2 * math.pi / period)
        rad = period / (2 * math.pi)
        cx = self.math('MULTIPLY', self.math('COSINE', ang), rad)
        sy = self.math('MULTIPLY', self.math('SINE', ang), rad)
        comb = self.n('ShaderNodeCombineXYZ')
        self.l(cx, comb.inputs['X'])
        self.l(sy, comb.inputs['Y'])
        self.l(sep.outputs['Z'], comb.inputs['Z'])
        return comb.outputs['Vector']

    def math(self, op, a, b=None, clamp=False):
        m = self.n('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, x in enumerate((a, b)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                m.inputs[i].default_value = x
            else:
                self.l(x, m.inputs[i])
        return m.outputs[0]

    def mix(self, a, b, fac):
        m = self.n('ShaderNodeMix', data_type='RGBA')
        for sock, x in ((m.inputs['A'], a), (m.inputs['B'], b)):
            if isinstance(x, (tuple, list)):
                sock.default_value = x
            elif isinstance(x, str):
                sock.default_value = hexc(x)
            else:
                self.l(x, sock)
        if isinstance(fac, (int, float)):
            m.inputs['Factor'].default_value = fac
        else:
            self.l(fac, m.inputs['Factor'])
        return m.outputs['Result']


def principled(nt, color=None, rough=0.6, metal=0.0, **sock):
    p = nt.n('ShaderNodeBsdfPrincipled')
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    for k, v in sock.items():
        k = k.replace('_', ' ')
        if k in p.inputs:
            p.inputs[k].default_value = v
    if color is not None:
        if isinstance(color, (tuple, list)):
            p.inputs['Base Color'].default_value = color
        elif isinstance(color, str):
            p.inputs['Base Color'].default_value = hexc(color)
        else:
            nt.l(color, p.inputs['Base Color'])
    return p


# ----------------------------------------------------------------------------- lights, world, fog
def sun_light(name, direction, color, strength, angle_deg=2.5, volume=1.0):
    d = bpy.data.lights.new(name, 'SUN')
    d.energy = strength
    d.volume_factor = volume
    d.color = color
    d.angle = math.radians(angle_deg)
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
    return o


def point_light(name, loc, color, power, radius=0.2, kind='POINT'):
    d = bpy.data.lights.new(name, kind)
    d.energy = power
    d.color = color
    d.shadow_soft_size = radius
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    return o


def set_world(top, bottom, strength=1.0, horizon=None):
    sc = bpy.context.scene
    w = bpy.data.worlds.new('World')
    w.use_nodes = True
    sc.world = w
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = strength
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -0.6
    mr.inputs['From Max'].default_value = 0.8
    nt.links.new(sep.outputs['Z'], mr.inputs['Value'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = 0.0, hexc(bottom)
    el[1].position, el[1].color = 1.0, hexc(top)
    if horizon:
        e = el.new(0.45)
        e.color = hexc(horizon)
    nt.links.new(mr.outputs['Result'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    return w


def world_fog(density=0.01, color='#ffe9b8', aniso=0.55):
    """Homogeneous fog as a WORLD volume (no geometry, so nothing casts or receives odd shadows and it is exactly periodic).
    The depth slab it fills is set with LayerScene.volume_range()."""
    w = bpy.context.scene.world
    nt = w.node_tree
    out = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputWorld'][0]
    vs = nt.nodes.new('ShaderNodeVolumeScatter')
    vs.inputs['Density'].default_value = density
    vs.inputs['Anisotropy'].default_value = aniso
    vs.inputs['Color'].default_value = hexc(color)
    nt.links.new(vs.outputs[0], out.inputs['Volume'])


def fog_box(center, size, density=0.01, color='#ffe9b8', aniso=0.55, absorb=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    box = bpy.context.active_object
    box.scale = size
    box.name = 'Fog'
    nt = NT('FogMat')
    vs = nt.n('ShaderNodeVolumeScatter')
    vs.inputs['Density'].default_value = density
    vs.inputs['Anisotropy'].default_value = aniso
    vs.inputs['Color'].default_value = hexc(color)
    nt.l(vs.outputs[0], nt.out.inputs['Volume'])
    box.data.materials.append(nt.mat)
    box.visible_shadow = False
    return box


# ----------------------------------------------------------------------------- the layer scene + render
class LayerScene:
    def __init__(self, theme, name, period, ppm, height, y_bottom, margin_m=4.0, scale=1.0, samples=48,
                 engine='EEVEE', transparent=True, cam_y=-120.0, tilt_deg=0.0, y_ref=8.0):
        clear_scene()
        self.theme, self.name, self.period, self.ppm, self.height, self.y_bottom = theme, name, period, ppm, height, y_bottom
        self.margin_m, self.scale, self.cam_y = margin_m, scale, cam_y
        self.K = 1
        self.KR = 0
        sc = bpy.context.scene
        self.sc = sc
        self.final_w = int(round(period * ppm * scale))
        self.final_h = int(round(height * ppm * scale))
        self.margin_px = int(round(margin_m * ppm * scale))
        sc.render.resolution_x = self.final_w + 2 * self.margin_px
        sc.render.resolution_y = self.final_h
        sc.render.resolution_percentage = 100
        sc.render.film_transparent = transparent
        self.engine = engine
        self.transparent_preview = True
        if engine == 'EEVEE':
            sc.render.engine = 'BLENDER_EEVEE_NEXT'
            ev = sc.eevee
            ev.taa_render_samples = samples
            ev.use_raytracing = True
            ev.ray_tracing_method = 'SCREEN'
            ev.use_shadows = True
            ev.use_volumetric_shadows = True
            ev.volumetric_samples = 96
            ev.volumetric_tile_size = '2'
            ev.volumetric_shadow_samples = 32
            try:
                ev.shadow_pool_size = '4096'
            except TypeError:
                pass
            ev.shadow_ray_count = 3
            ev.shadow_step_count = 8
            ev.fast_gi_quality = 0.8
        else:
            sc.render.engine = 'CYCLES'
            sc.cycles.samples = samples
            sc.cycles.use_denoising = True
            sc.cycles.max_bounces = 6
            prefs = bpy.context.preferences.addons['cycles'].preferences
            prefs.compute_device_type = 'METAL'
            prefs.get_devices()
            for d in prefs.devices:
                d.use = True
            sc.cycles.device = 'GPU'
        sc.view_settings.view_transform = 'Standard'
        sc.view_settings.look = 'None'
        sc.display_settings.display_device = 'sRGB'
        cam = bpy.data.cameras.new('cam')
        cam.type = 'ORTHO'
        cam.sensor_fit = 'HORIZONTAL'
        cam.ortho_scale = (self.final_w + 2 * self.margin_px) * period / self.final_w          # exactly period/final_w metres per pixel
        cam.clip_start = 1.0
        cam.clip_end = 600.0
        co = bpy.data.objects.new('cam', cam)
        sc.collection.objects.link(co)
        t = math.radians(tilt_deg)
        self.tilt, self.y_ref = t, y_ref
        d = Vector((0, math.cos(t), -math.sin(t)))
        centre = Vector((period / 2, y_ref, y_bottom + height / 2))
        co.location = centre - d * (-cam_y if cam_y < 0 else 120.0)
        co.rotation_euler = (math.pi / 2 - t, 0, 0)
        sc.camera = co
        self.cam = co
        self.rng = Rng(abs(hash(name)) % 100000 if False else sum(map(ord, name)) * 7919)

    # -- periodic placement ---------------------------------------------------------------------
    def copies(self, x, half):
        """(x', visible) for x and its wrapped copies. Copies inside [-margin, period+margin] are visible; extra copies to the
        LEFT (up to K periods) are shadow-only, because the key light travels towards +x: shadows from occluders left of the
        window fall into it, and they must exist for the lighting to be exactly periodic."""
        P, M = self.period, self.margin_m
        out = []
        for k in range(-self.K, 2 + self.KR):
            xx = x + k * P
            vis = xx + half >= -M and xx - half <= P + M
            if vis or (k < 0 and xx + half < -M) or (k > 1 and xx - half > P + M):
                out.append((xx, vis))
        return out

    def screen_v(self, y, z):
        """World height (metres from the picture bottom axis, same units as y_bottom + ...) at which a scene point (depth y, height z) lands."""
        t = self.tilt
        zc = self.y_bottom + self.height / 2
        return zc + (z - zc) * math.cos(t) + (y - self.y_ref) * math.sin(t)

    def volume_range(self, y0, y1, samples=128):
        """Concentrate EEVEE's froxel volume on the depth slab [y0, y1] (world Y) seen by the orthographic camera."""
        ev = self.sc.eevee
        ev.use_volume_custom_range = True
        ev.volumetric_start = max(0.5, y0 - self.cam_y - 2.0)
        ev.volumetric_end = y1 - self.cam_y + 2.0
        ev.volumetric_samples = samples

    def mark(self, obj, vis):
        if not vis:
            obj.visible_camera = False
        return obj

    def periodic(self, x, half, build):
        out = []
        for xx, vis in self.copies(x, half):
            out.append(self.mark(build(xx), vis))
        return out

    # -- compositor + render --------------------------------------------------------------------
    def post(self, kuwahara=0, bloom=0.0, bloom_size=7, bloom_thr=0.8, blur=0.0, sat=1.0, gain=None, lift=None, gamma=None, contrast=0.0):
        sc = self.sc
        sc.use_nodes = True
        t = sc.node_tree
        for n in list(t.nodes):
            t.nodes.remove(n)
        rl = t.nodes.new('CompositorNodeRLayers')
        out = t.nodes.new('CompositorNodeComposite')
        cur = rl.outputs['Image']

        def chain(node, inp_name='Image'):
            nonlocal cur
            t.links.new(cur, node.inputs[inp_name])
            cur = node.outputs[0] if 'Image' not in node.outputs else node.outputs['Image']
            return node
        if blur > 0:
            b = t.nodes.new('CompositorNodeBlur')
            b.filter_type = 'GAUSS'
            b.use_variable_size = False
            b.inputs['Size'].default_value = (blur * self.scale, blur * self.scale)
            chain(b)
        if kuwahara > 0:
            k = t.nodes.new('CompositorNodeKuwahara')
            k.variation = 'ANISOTROPIC'
            k.inputs['Size'].default_value = max(1, int(round(kuwahara * self.scale)))
            k.inputs['Uniformity'].default_value = 4
            k.inputs['Sharpness'].default_value = 0.6
            k.inputs['Eccentricity'].default_value = 0.6
            chain(k)
        if bloom > 0:
            g = t.nodes.new('CompositorNodeGlare')
            g.glare_type = 'BLOOM'
            g.quality = 'HIGH'
            g.inputs['Threshold'].default_value = bloom_thr
            g.inputs['Strength'].default_value = bloom
            g.inputs['Size'].default_value = 0.5 if bloom_size is None else min(1.0, bloom_size / 9.0)
            chain(g)
        if gain is not None or lift is not None or gamma is not None:
            cb = t.nodes.new('CompositorNodeColorBalance')
            cb.correction_method = 'LIFT_GAMMA_GAIN'
            if lift:
                cb.lift = lift
            if gamma:
                cb.gamma = gamma
            if gain:
                cb.gain = gain
            chain(cb)
        if sat != 1.0:
            hs = t.nodes.new('CompositorNodeHueSat')
            hs.inputs['Saturation'].default_value = sat
            chain(hs)
        if contrast:
            bc = t.nodes.new('CompositorNodeBrightContrast')
            bc.inputs['Contrast'].default_value = contrast
            chain(bc)
        t.links.new(cur, out.inputs['Image'])

    def render(self, final_path, preview_path=None, quality=88, alpha=True, haze=None, tint=None, calm=None):
        """Render, crop the periodic margins with numpy, write WebP (final) or PNG (preview)."""
        sc = self.sc
        tmp = os.path.join(TMP, 'raw_%s_%s.png' % (self.theme, self.name))
        sc.render.filepath = tmp
        sc.render.image_settings.file_format = 'PNG'
        sc.render.image_settings.color_mode = 'RGBA'
        sc.render.image_settings.color_depth = '8'
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        t1 = time.time()
        img = bpy.data.images.load(tmp, check_existing=False)
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(h, w, 4)
        m = self.margin_px
        crop = px[:, m:m + self.final_w, :].copy()
        bpy.data.images.remove(img)
        if calm is not None:
            crop = calm_band(crop, self.y_bottom, self.height, self.final_w / self.period, *calm)
        if haze is not None:
            hc, ha = haze
            crop[..., :3] = crop[..., :3] * (1 - ha) + np.array(hc, dtype=np.float32) * ha
        path = preview_path or final_path
        write_image(crop, os.path.join(TMP, 'crop_%s_%s.png' % (self.theme, self.name)), alpha=True)
        out = crop
        if path.endswith('.png') and self.transparent_preview:
            h2 = crop.shape[0]
            yy = np.linspace(0, 1, h2)[:, None, None]
            top, mid, bot = np.array([0.12, 0.42, 0.45]), np.array([0.85, 0.78, 0.5]), np.array([0.05, 0.22, 0.22])
            bg = np.where(yy > 0.5, mid + (top - mid) * ((yy - 0.5) * 2), bot + (mid - bot) * (yy * 2))
            a = crop[..., 3:4]
            out = np.concatenate([crop[..., :3] * a + bg * (1 - a), np.ones_like(a)], axis=-1)
        write_image(out, path, quality=quality, alpha=alpha)
        print('RENDERED %s %dx%d render %.1fs -> %s' % (self.name, self.final_w, self.final_h, t1 - t0, path))
        return crop


def write_image(arr, path, quality=88, alpha=True):
    """arr: (h, w, 4) float array in display (sRGB-encoded) values 0..1 as stored in a PNG-loaded image."""
    h, w, _ = arr.shape
    img = bpy.data.images.new('out_' + os.path.basename(path), w, h, alpha=True)
    img.colorspace_settings.name = 'sRGB'
    img.pixels.foreach_set(np.ascontiguousarray(arr, dtype=np.float32).ravel())
    img.alpha_mode = 'STRAIGHT'
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'WEBP' if path.endswith('.webp') else 'PNG'
    sc.render.image_settings.color_mode = 'RGBA' if alpha else 'RGB'
    sc.render.image_settings.quality = quality
    sc.render.image_settings.color_depth = '8'
    img.save_render(path, scene=sc)
    bpy.data.images.remove(img)
    return path


def seam_error(arr):
    """Mean absolute difference between the last and first pixel columns (relative to typical column-to-column change)."""
    a, b = arr[:, 0, :3], arr[:, -1, :3]
    seam = float(np.mean(np.abs(a - b)))
    typ = float(np.mean(np.abs(arr[:, 1:, :3] - arr[:, :-1, :3])))
    return seam, typ


def load_png(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def _sample(img, u, v):
    """Bilinear sample of an (h, w, 4) array at float pixel coords u (x), v (y from top)."""
    h, w, _ = img.shape
    u = np.clip(u, 0, w - 1.001)
    v = np.clip(v, 0, h - 1.001)
    x0, y0 = np.floor(u).astype(int), np.floor(v).astype(int)
    fx, fy = (u - x0)[..., None], (v - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def mock_scene(theme, layer_defs, images, period, cam_x, cam_y, ref_y, out_path, W=1440, H=900, ppm=60, ground=None, extra=None):
    """Stack the layers the way the game does (parallax + py + tiling) at ppm px/m. images: {name: (array, px_per_m_effective)}."""
    sx, sy = np.meshgrid(np.arange(W), np.arange(H))
    wx = cam_x + (sx - W / 2) / ppm
    wy = cam_y - (sy - H / 2) / ppm
    canvas = np.zeros((H, W, 3), dtype=np.float32)
    for name, d in sorted(layer_defs.items(), key=lambda kv: kv[1]['order']):
        if name not in images:
            continue
        arr, lppm = images[name]
        h, w, _ = arr.shape
        px_ = wx - cam_x * (1 - d['par'])
        yp = wy - d['yb'] - (1 - d['py']) * (cam_y - ref_y)
        u = (px_ % period) * lppm
        v = yp * lppm
        inside = ((v >= 0) & (v < h - 1))
        s = _sample(arr, u, v)
        a = s[..., 3:4] * inside[..., None]
        if d.get('blend') == 'additive':
            canvas = canvas + s[..., :3] * a
        else:
            canvas = canvas * (1 - a) + s[..., :3] * a
        if name == 'near' and ground:
            gy = (wy <= 0)
            lip = (wy <= 0) & (wy > -0.35)
            gc = np.array(ground[0], dtype=np.float32)
            canvas = np.where(gy[..., None], np.where(lip[..., None], np.array(ground[1], dtype=np.float32), gc * (0.55 + 0.45 * np.clip(1 + wy / 7.0, 0, 1))[..., None]), canvas)
    canvas = np.clip(canvas, 0, 1)
    out = np.concatenate([canvas, np.ones((H, W, 1), dtype=np.float32)], axis=-1)
    out = out[::-1]
    write_image(out, out_path, alpha=False)
    return out


def pnoise(shape, cells_x, cells_y, seed, octaves=4, persistence=0.5):
    """Periodic-in-x value noise on an array of `shape` (h, w); cells_x lattice cells across the width (wraps), fBm."""
    h, w = shape
    rg = np.random.default_rng(seed)
    out = np.zeros(shape, dtype=np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        cx, cy = cells_x * 2 ** o, max(1, int(cells_y * 2 ** o))
        lat = rg.random((cy + 2, cx)).astype(np.float32)
        xs = np.arange(w) / w * cx
        ys = np.arange(h) / h * cy
        x0 = np.floor(xs).astype(int)
        y0 = np.floor(ys).astype(int)
        fx = xs - x0
        fy = ys - y0
        fx = fx * fx * (3 - 2 * fx)
        fy = fy * fy * (3 - 2 * fy)
        x1 = (x0 + 1) % cx
        x0 = x0 % cx
        a = lat[y0][:, x0] * (1 - fx)[None] + lat[y0][:, x1] * fx[None]
        b = lat[y0 + 1][:, x0] * (1 - fx)[None] + lat[y0 + 1][:, x1] * fx[None]
        out += amp * (a * (1 - fy)[:, None] + b * fy[:, None])
        tot += amp
        amp *= persistence
    return out / tot


def blur_x_wrap(arr, k):
    """Cheap horizontal box blur with wrap-around (keeps periodicity)."""
    acc = np.zeros_like(arr)
    for d in range(-k, k + 1):
        acc += np.roll(arr, d, axis=1)
    return acc / (2 * k + 1)


def blur_y(arr, k):
    acc = np.zeros_like(arr)
    for d in range(-k, k + 1):
        acc += np.roll(arr, d, axis=0)
    return acc / (2 * k + 1)


# ----------------------------------------------------------------------------- manifest, contact sheet, mocks
def write_backdrop_json(theme, period, height, ppm, ref_y, layers, out_dir):
    ls = []
    for name, d in sorted(layers.items(), key=lambda kv: kv[1]['order']):
        e = {'name': name, 'file': 'bd_%s.webp' % name, 'parallax': d['par'], 'py': d['py'], 'z': d['z'], 'order': d['order'],
             'yBottom': d['yb'], 'opaque': bool(d.get('opaque')), 'blend': d.get('blend', 'normal')}
        if d['ppm'] != ppm:
            e['pxPerMetre'] = d['ppm']
        if d['height'] != height:
            e['height'] = d['height']
        ls.append(e)
    doc = {'theme': theme, 'period': period, 'height': height, 'pxPerMetre': ppm, 'refCameraY': ref_y, 'layers': ls}
    path = os.path.join(out_dir, 'backdrop.json')
    os.makedirs(out_dir, exist_ok=True)
    with open(path, 'w') as fh:
        json.dump(doc, fh, indent=1)
    return path


def load_layer_images(theme, layers, scale, final):
    imgs = {}
    for name, d in layers.items():
        path = os.path.join(IMG_ROOT, theme, 'bd_%s.webp' % name) if final else os.path.join(TMP, 'crop_%s_%s.png' % (theme, name))
        if not os.path.exists(path):
            continue
        arr = load_png(path)
        imgs[name] = (arr, d['ppm'] * (1.0 if final else scale))
    return imgs


def downscale(arr, f):
    h, w, c = arr.shape
    h2, w2 = h // f, w // f
    return arr[:h2 * f, :w2 * f].reshape(h2, f, w2, f, c).mean(axis=(1, 3))


def make_sheet(theme, layers, imgs, out_path, tile_w=720):
    """Every layer shown twice side by side (to judge the seam) over a teal-gold gradient, stacked vertically."""
    rows = []
    for name, d in sorted(layers.items(), key=lambda kv: -kv[1]['order']):
        if name not in imgs:
            continue
        arr, _ = imgs[name]
        f = max(1, arr.shape[1] // tile_w)
        a = downscale(arr, f)
        a = np.concatenate([a, a], axis=1)
        h = a.shape[0]
        yy = np.linspace(0, 1, h)[:, None, None]
        bg = np.array([0.05, 0.22, 0.22]) * (1 - yy) + np.array([0.7, 0.72, 0.5]) * yy
        al = a[..., 3:4]
        if d.get('blend') == 'additive':
            rgb = np.clip(bg * 0.6 + a[..., :3] * al, 0, 1)
        else:
            rgb = a[..., :3] * al + bg * (1 - al)
        rows.append(np.concatenate([rgb, np.ones((h, a.shape[1], 1))], axis=-1))
        rows.append(np.zeros((6, a.shape[1], 4), dtype=np.float32) + np.array([0, 0, 0, 1], dtype=np.float32))
    wmax = max(r.shape[1] for r in rows)
    sheet = np.concatenate([np.pad(r, ((0, 0), (0, wmax - r.shape[1]), (0, 0))) for r in rows], axis=0).astype(np.float32)
    write_image(sheet, out_path, alpha=False)
    return out_path


def apply_cli(opts_defaults, argv=None):
    a = argv if argv is not None else (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    opts = dict(opts_defaults)
    opts['layers'] = []
    i = 0
    while i < len(a):
        if a[i] == '--scale':
            opts['scale'] = float(a[i + 1]); i += 2
        elif a[i] == '--engine':
            opts['engine'] = a[i + 1]; i += 2
        elif a[i] == '--samples':
            opts['samples'] = int(a[i + 1]); i += 2
        elif a[i] == '--final':
            opts['preview'] = False; opts['scale'] = 1.0; i += 1
        elif a[i] == '--q':
            opts['quality'] = float(a[i + 1]); i += 2
        elif a[i] == '--sheet':
            opts['sheet'] = True; i += 1
        else:
            opts['layers'].append(a[i]); i += 1
    return opts


def calm_band(arr, y_bottom, height, ppm, y0, y1, amount=0.5, soft=2.5, radius_m=0.55, dim=0.0):
    """Gameplay-plane readability: inside the world-y band [y0, y1] (soft edges) blend the picture toward its own low-pass version
    (less local contrast, no bright pinpoints) and optionally dim it. Premultiplied low-pass so transparency is respected."""
    h, w, _ = arr.shape
    yy = y_bottom + (np.arange(h, dtype=np.float32) + 0.5) / h * height          # row 0 = bottom
    f = (sstep(y0 - soft, y0 + soft * 0.4, yy) * (1 - sstep(y1 - soft * 0.4, y1 + soft, yy)))[:, None, None] * amount
    a = arr[..., 3:4]
    pm = arr[..., :3] * a
    k = max(1, int(radius_m * ppm))
    for _ in range(2):
        pm = blur_y(blur_x_wrap(pm, k), k)
        a_b = blur_y(blur_x_wrap(a, k), k) if _ == 0 else a_b
    rgb_b = pm / np.maximum(a_b, 1e-3)
    out = arr.copy()
    mixed = arr[..., :3] * (1 - f) + rgb_b * f
    out[..., :3] = mixed * (1 - dim * f)
    return out
