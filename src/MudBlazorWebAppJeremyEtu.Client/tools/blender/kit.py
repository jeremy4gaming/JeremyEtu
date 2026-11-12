"""Shared helpers for the Journey Next / Echos Blender pipeline.

Run a model script headless:
    ~/Applications/BlenderLTS/Blender.app/Contents/MacOS/Blender --background --python tools/blender/<script>.py

Conventions (do not change, the game relies on them):
  * Blender is Z-up. The glTF exporter converts to Y-up: Blender +X -> game +X, Blender +Z -> game +Y,
    Blender -Y -> game +Z (toward the camera). Characters FACE +X, feet at Z=0, origin at the feet.
  * Colours are authored as sRGB hex strings and written as linear vertex colours (COLOR_0).
  * Models are built from smooth primitives + modifiers, then the modifiers are APPLIED so the exported
    mesh is final. Ambient occlusion is baked into the vertex colours (stylised, no textures needed).
  * One armature per character; every action is exported as a glTF animation clip (name = action name).
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'wwwroot', 'models', 'echo')


def srgb(hex_color, alpha=1.0):
    """'#rrggbb' -> linear RGBA tuple."""
    h = hex_color.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), alpha)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.render.fps = 30


def material(name, color='#ffffff', rough=0.6, metal=0.0, emissive=None, emissive_strength=0.0, vertex_colors=False, alpha=1.0):
    """Principled material. vertex_colors=True multiplies the base colour by the 'Col' attribute (exported as COLOR_0)."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = srgb(color)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emissive:
        bsdf.inputs['Emission Color'].default_value = srgb(emissive)
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
        mat.blend_method = 'BLEND'
    if vertex_colors:
        attr = nodes.new('ShaderNodeVertexColor')
        attr.layer_name = 'Col'
        if color.lower() != '#ffffff':
            mix = nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            mix.inputs['B'].default_value = srgb(color)
            links.new(attr.outputs['Color'], mix.inputs['A'])
            links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
        else:
            links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def _finish(obj, mat, subdiv, smooth=True):
    if mat is not None:
        obj.data.materials.append(mat)
    if smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    if subdiv:
        mod = obj.modifiers.new('Subsurf', 'SUBSURF')
        mod.levels = subdiv
        mod.render_levels = subdiv
    return obj


def sphere(name, loc=(0, 0, 0), scale=(1, 1, 1), mat=None, subdiv=2, segments=24, rings=16, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, location=loc, segments=segments, ring_count=rings, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    return _finish(obj, mat, subdiv)


def box(name, loc=(0, 0, 0), size=(1, 1, 1), mat=None, bevel=0.05, subdiv=1, rot=(0, 0, 0)):
    """Rounded box: a cube with a bevel modifier and light subdivision."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = bevel
    mod.segments = 3
    mod.limit_method = 'ANGLE'
    return _finish(obj, mat, subdiv)


def cone(name, loc=(0, 0, 0), r1=0.5, r2=0.0, depth=1.0, mat=None, subdiv=1, vertices=16, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return _finish(obj, mat, subdiv)


def cylinder(name, loc=(0, 0, 0), r=0.5, depth=1.0, mat=None, subdiv=1, vertices=20, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=r, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = min(0.08, r * 0.3)
    mod.segments = 3
    return _finish(obj, mat, subdiv)


def tube(name, points, radius=0.1, taper=None, mat=None, resolution=8, subdiv=0, cap=True, curve_res=12):
    """Smooth rounded tube through points (Bezier spline, auto handles). taper: optional (start_scale, end_scale)."""
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.resolution_u = curve_res
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, p in enumerate(points):
        bp = spline.bezier_points[i]
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
        if taper:
            bp.radius = taper[0] + (taper[1] - taper[0]) * i / max(1, len(points) - 1)
    curve.bevel_depth = radius
    curve.bevel_resolution = resolution
    curve.use_fill_caps = cap
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    obj = bpy.context.active_object
    return _finish(obj, mat, subdiv)


def leaf(name, length=1.0, width=0.4, curl=0.2, thickness=0.02, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), segments=10):
    """A pointed leaf blade lying along +X, curled upward at the tip (Z), with a centre fold. Solidified + subdivided."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rows = []
    for i in range(segments + 1):
        t = i / segments
        x = t * length
        w = width * math.sin(math.pi * min(1.0, t ** 0.8)) * (1.0 - 0.15 * t)
        z = curl * (t ** 2) * length
        fold = 0.12 * w
        rows.append((bm.verts.new((x, -w, z + fold)), bm.verts.new((x, 0, z - fold * 0.2)), bm.verts.new((x, w, z + fold))))
    for a, b in zip(rows[:-1], rows[1:]):
        for k in range(2):
            try:
                bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            except ValueError:
                pass
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    mod = obj.modifiers.new('Solid', 'SOLIDIFY')
    mod.thickness = thickness
    mod.offset = 0
    bpy.context.view_layer.objects.active = obj
    return _finish(obj, mat, 1)


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except RuntimeError:
            obj.modifiers.remove(mod)
    return obj


def join(objs, name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        apply_modifiers(o)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    return obj


def _color_attribute(obj):
    mesh = obj.data
    if 'Col' in mesh.color_attributes:
        return mesh.color_attributes['Col']
    return mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')


def paint(obj, base='#ffffff', top=None, bottom=None, axis=2, lo=None, hi=None, power=1.0):
    """Write vertex colours. base is the flat colour; top/bottom blend along an axis (world-ish local coords)."""
    attr = _color_attribute(obj)
    verts = obj.data.vertices
    values = [v.co[axis] for v in verts]
    lo = min(values) if lo is None else lo
    hi = max(values) if hi is None else hi
    span = max(1e-6, hi - lo)
    b, t = srgb(base), srgb(top or base)
    bo = srgb(bottom or base)
    for i, v in enumerate(verts):
        k = ((v.co[axis] - lo) / span) ** power
        k = max(0.0, min(1.0, k))
        mid = tuple(b[c] for c in range(3))
        if k >= 0.5:
            f = (k - 0.5) * 2.0
            col = tuple(mid[c] + (t[c] - mid[c]) * f for c in range(3))
        else:
            f = (0.5 - k) * 2.0
            col = tuple(mid[c] + (bo[c] - mid[c]) * f for c in range(3))
        attr.data[i].color = (col[0], col[1], col[2], 1.0)
    return obj


def tint(obj, color, amount=1.0):
    """Multiply the existing vertex colours by a colour (amount 0..1)."""
    attr = _color_attribute(obj)
    c = srgb(color)
    for d in attr.data:
        r, g, b, a = d.color
        d.color = (r + (r * c[0] - r) * amount, g + (g * c[1] - g) * amount, b + (b * c[2] - b) * amount, a)
    return obj


def bake_ao(objs, rays=32, distance=0.6, strength=0.7, bias=0.01, smooth=2):
    """Ambient occlusion into the vertex colours: darkens creases between parts. objs are all meshes of one model."""
    deps = bpy.context.evaluated_depsgraph_get()
    tris, verts = [], []
    for o in objs:
        mesh = o.data
        base = len(verts)
        verts.extend(o.matrix_world @ v.co for v in mesh.vertices)
        mesh.calc_loop_triangles()
        tris.extend(tuple(base + i for i in t.vertices) for t in mesh.loop_triangles)
    tree = BVHTree.FromPolygons(verts, tris)
    import random
    rnd = random.Random(7)
    for o in objs:
        attr = _color_attribute(o)
        mw = o.matrix_world
        nmat = mw.to_3x3().inverted().transposed()
        for i, v in enumerate(o.data.vertices):
            p = mw @ v.co
            n = (nmat @ v.normal).normalized()
            hit = 0
            up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
            t = n.cross(up).normalized()
            bt = n.cross(t)
            for _ in range(rays):
                u1, u2 = rnd.random(), rnd.random()
                r = math.sqrt(u1)
                phi = 2 * math.pi * u2
                d = (t * (r * math.cos(phi)) + bt * (r * math.sin(phi)) + n * math.sqrt(max(0.0, 1 - u1))).normalized()
                if tree.ray_cast(p + n * bias, d, distance)[0] is not None:
                    hit += 1
            occ = 1.0 - strength * (hit / rays)
            r, g, b, a = attr.data[i].color
            attr.data[i].color = (r * occ, g * occ, b * occ, a)
    # A few relaxation passes remove the sampling noise without softening real creases.
    for o in objs:
        smooth_colors(o, smooth)
    return objs


def smooth_colors(obj, iterations=2, keep=0.45):
    """Average vertex colours with their edge neighbours (removes bake noise)."""
    attr = _color_attribute(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    n = len(bm.verts)
    cur = [tuple(attr.data[i].color) for i in range(n)]
    for _ in range(iterations):
        nxt = []
        for v in bm.verts:
            nb = [cur[e.other_vert(v).index] for e in v.link_edges]
            if not nb:
                nxt.append(cur[v.index])
                continue
            avg = [sum(c[k] for c in nb) / len(nb) for k in range(4)]
            nxt.append(tuple(cur[v.index][k] * keep + avg[k] * (1 - keep) for k in range(4)))
        cur = nxt
    bm.free()
    for i in range(n):
        attr.data[i].color = cur[i]
    return obj


def rig(name, bones):
    """bones: list of (name, head, tail, parent_name|None, roll). Returns the armature object (rest pose)."""
    arm_data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    made = {}
    for bone_name, head, tail, parent, *rest in bones:
        b = arm_data.edit_bones.new(bone_name)
        b.head, b.tail = Vector(head), Vector(tail)
        if rest:
            b.roll = rest[0]
        if parent:
            b.parent = made[parent]
            b.use_connect = False
        made[bone_name] = b
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def skin(mesh_objs, arm):
    """Parent meshes to the armature with automatic weights."""
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in mesh_objs:
        o.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')


def bind_rigid(obj, arm, bone):
    """Weight a whole mesh 100% to one bone (for hard parts: eyes, plates, lantern)."""
    obj.parent = arm
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    group = obj.vertex_groups.new(name=bone)
    group.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')


def action(arm, name, frames, loop=True):
    """frames: {frame: {bone: {'rot': (x,y,z) radians, 'loc': (x,y,z), 'scale': (x,y,z)}}}.
    Interpolation is Bezier; the first key is duplicated at the end frame when loop=True and the last key differs."""
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    arm.animation_data_create()
    act = bpy.data.actions.new(name)
    arm.animation_data.action = act
    keys = sorted(frames)
    if loop and keys:
        last = keys[-1]
        first_pose = frames[keys[0]]
        if frames[last] != first_pose:
            frames = dict(frames)
            frames[last + max(1, (keys[1] - keys[0]) if len(keys) > 1 else 1)] = first_pose
            keys = sorted(frames)
    for f in keys:
        for pb in arm.pose.bones:
            pb.rotation_mode = 'XYZ'
            pb.rotation_euler = (0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
        for bone, t in frames[f].items():
            pb = arm.pose.bones[bone]
            if 'rot' in t:
                pb.rotation_euler = t['rot']
            if 'loc' in t:
                pb.location = t['loc']
            if 'scale' in t:
                pb.scale = t['scale']
        for pb in arm.pose.bones:
            pb.keyframe_insert('rotation_euler', frame=f)
            pb.keyframe_insert('location', frame=f)
            pb.keyframe_insert('scale', frame=f)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Stash on the NLA so the exporter keeps every clip.
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(keys[0]), act)
    arm.animation_data.action = None
    act.use_fake_user = True
    return act


def export_glb(filename, objs, animations=True):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, filename)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=animations, export_animation_mode='NLA_TRACKS' if animations else 'ACTIONS',
        export_yup=True, export_cameras=False, export_lights=False, export_extras=False,
        export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=False,
        export_image_format='AUTO', export_texcoords=False, export_normals=True,
        export_skins=True, export_force_sampling=True, export_optimize_animation_size=False,
    )
    print('EXPORTED', path, os.path.getsize(path), 'bytes')
    return path


def stats(objs):
    tris = 0
    for o in objs:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
    return tris
