"""Brin - maquette du héros d'Echo v2 (étape 1 de docs/echo/roadmap-v2.md).

Personnage original : petit être des bois, grosse tête, feuille-chapeau nervurée, écharpe de feuilles d'automne,
tunique de feutre terre cuite (pas de vert : il doit ressortir en forêt), jambières et bottes d'écorce, sacoche à gland.
Tout est construit par code (géométrie lissée + matières procédurales), rendu en Cycles avec un éclairage de studio.

Sorties : docs/echo/personnage/brin/{brin-course,brin-face,brin-profil,brin-trois-quarts}.png
Lancer :  tools/blender/run.sh tools/blender/brin_maquette.py        (BRIN_SAMPLES=64 pour un essai rapide)
"""
import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
OUT = os.path.join(REPO, 'docs', 'echo', 'personnage', 'brin')
SAMPLES = int(os.environ.get('BRIN_SAMPLES', '160'))
RES = (1600, 1200)
V = Vector
rad = math.radians


# --------------------------------------------------------------------------------------------------------------
# Matières
# --------------------------------------------------------------------------------------------------------------
def rgb(hexstr, a=1.0):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (a,)


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    return m, nt, out


def principled(nt, base, rough=0.5, **kw):
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    p.inputs['Base Color'].default_value = base if len(base) == 4 else base + (1,)
    p.inputs['Roughness'].default_value = rough
    for key, value in kw.items():
        p.inputs[key].default_value = value
    return p


def bump(nt, height_socket, strength=0.2, distance=0.02):
    b = nt.nodes.new('ShaderNodeBump')
    b.inputs['Strength'].default_value = strength
    b.inputs['Distance'].default_value = distance
    nt.links.new(height_socket, b.inputs['Height'])
    return b


def noise(nt, scale, detail=6, rough=0.55, coord=None):
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    if coord is not None:
        nt.links.new(coord, n.inputs['Vector'])
    return n


def ramp(nt, fac_socket, stops):
    r = nt.nodes.new('ShaderNodeValToRGB')
    els = r.color_ramp.elements
    els[0].position, els[0].color = stops[0][0], stops[0][1]
    els[1].position, els[1].color = stops[-1][0], stops[-1][1]
    for pos, col in stops[1:-1]:
        e = els.new(pos)
        e.color = col
    nt.links.new(fac_socket, r.inputs['Fac'])
    return r


def math_node(nt, op, a=None, b=None, clamp=False):
    m = nt.nodes.new('ShaderNodeMath')
    m.operation = op
    m.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            m.inputs[i].default_value = v
        else:
            nt.links.new(v, m.inputs[i])
    return m.outputs[0]


def mat_skin():
    m, nt, out = new_mat('peau')
    tex = nt.nodes.new('ShaderNodeTexCoord')
    n = noise(nt, 60, 4, 0.5, tex.outputs['Object'])
    col = ramp(nt, n.outputs['Fac'], [(0.3, rgb('#e2a983')), (0.7, rgb('#ecbf98'))])
    p = principled(nt, rgb('#f4d9bd'), 0.42, **{'Subsurface Weight': 0.35, 'Subsurface Scale': 0.04,
                                                  'Coat Weight': 0.08, 'Sheen Weight': 0.15})
    p.inputs['Subsurface Radius'].default_value = (1.0, 0.45, 0.28)
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    fine = noise(nt, 420, 2, 0.5, tex.outputs['Object'])
    nt.links.new(bump(nt, fine.outputs['Fac'], 0.04).outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_blush():
    m, nt, out = new_mat('joues')
    m.blend_method = 'BLEND'
    tex = nt.nodes.new('ShaderNodeTexCoord')
    length = nt.nodes.new('ShaderNodeVectorMath')
    length.operation = 'LENGTH'
    nt.links.new(tex.outputs['Object'], length.inputs[0])
    fade = math_node(nt, 'SUBTRACT', 1.0, length.outputs['Value'], clamp=True)
    alpha = math_node(nt, 'POWER', fade, 1.6)
    alpha = math_node(nt, 'MULTIPLY', alpha, 0.55)
    p = principled(nt, rgb('#ee8a74'), 0.5)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(alpha, mix.inputs['Fac'])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(p.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m


def mat_simple(name, hexcol, rough=0.5, **kw):
    m, nt, out = new_mat(name)
    p = principled(nt, rgb(hexcol), rough, **kw)
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_iris():
    m, nt, out = new_mat('iris')
    tex = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tex.outputs['Object'], sep.inputs[0])
    r2 = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', sep.outputs['X'], sep.outputs['X']),
                   math_node(nt, 'MULTIPLY', sep.outputs['Y'], sep.outputs['Y']))
    r = math_node(nt, 'SQRT', r2)
    angle = math_node(nt, 'ARCTAN2', sep.outputs['Y'], sep.outputs['X'])
    streak = noise(nt, 1.0, 3, 0.6)
    comb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(math_node(nt, 'MULTIPLY', angle, 6.0), comb.inputs['X'])
    nt.links.new(math_node(nt, 'MULTIPLY', r, 3.0), comb.inputs['Y'])
    nt.links.new(comb.outputs[0], streak.inputs['Vector'])
    rr = math_node(nt, 'ADD', r, math_node(nt, 'MULTIPLY', streak.outputs['Fac'], 0.08))
    col = ramp(nt, rr, [(0.0, rgb('#0b0604')), (0.36, rgb('#0b0604')), (0.40, rgb('#f2b347')),
                        (0.70, rgb('#c46a16')), (0.90, rgb('#6a3208')), (0.97, rgb('#24110a'))])
    p = principled(nt, rgb('#c46a16'), 0.2, **{'Coat Weight': 1.0, 'Coat Roughness': 0.03})
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_leaf(name, light, mid, dark, vein, translucent=0.3):
    """Feuille : dégradé de la base à la pointe, nervure centrale et nervures latérales, bords plus sombres, translucide."""
    m, nt, out = new_mat(name)
    uv = nt.nodes.new('ShaderNodeUVMap')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(uv.outputs['UV'], sep.inputs[0])
    u, v = sep.outputs['X'], sep.outputs['Y']
    across = math_node(nt, 'ABSOLUTE', math_node(nt, 'SUBTRACT', v, 0.5))  # 0 au centre, 0.5 au bord
    mid_rib = math_node(nt, 'SUBTRACT', 1.0, math_node(nt, 'DIVIDE', across, 0.018), clamp=True)
    phase = math_node(nt, 'SUBTRACT', math_node(nt, 'MULTIPLY', u, 11.0), math_node(nt, 'MULTIPLY', across, 7.0))
    wave = math_node(nt, 'ABSOLUTE', math_node(nt, 'SINE', math_node(nt, 'MULTIPLY', phase, math.pi)))
    side = math_node(nt, 'SUBTRACT', 1.0, math_node(nt, 'DIVIDE', wave, 0.07), clamp=True)
    side = math_node(nt, 'MULTIPLY', side, math_node(nt, 'SUBTRACT', 1.0, math_node(nt, 'MULTIPLY', across, 2.2), clamp=True))
    veins = math_node(nt, 'MAXIMUM', mid_rib, math_node(nt, 'MULTIPLY', side, 0.8))
    grad = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', u, 0.6), math_node(nt, 'MULTIPLY', across, 0.9))
    n = noise(nt, 14, 5, 0.6)
    nt.links.new(uv.outputs['UV'], n.inputs['Vector'])
    grad = math_node(nt, 'ADD', grad, math_node(nt, 'MULTIPLY', n.outputs['Fac'], 0.25))
    body = ramp(nt, grad, [(0.15, rgb(light)), (0.55, rgb(mid)), (0.95, rgb(dark))])
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    nt.links.new(veins, mix.inputs['Factor'])
    nt.links.new(body.outputs['Color'], mix.inputs['A'])
    mix.inputs['B'].default_value = rgb(vein)
    p = principled(nt, rgb(mid), 0.38, **{'Sheen Weight': 0.2, 'Coat Weight': 0.25, 'Coat Roughness': 0.25})
    nt.links.new(mix.outputs['Result'], p.inputs['Base Color'])
    height = math_node(nt, 'SUBTRACT', 0.0, veins)
    nt.links.new(bump(nt, height, 0.35, 0.01).outputs['Normal'], p.inputs['Normal'])
    t = nt.nodes.new('ShaderNodeBsdfTranslucent')
    nt.links.new(body.outputs['Color'], t.inputs['Color'])
    ms = nt.nodes.new('ShaderNodeMixShader')
    ms.inputs['Fac'].default_value = translucent
    nt.links.new(p.outputs[0], ms.inputs[1])
    nt.links.new(t.outputs[0], ms.inputs[2])
    nt.links.new(ms.outputs[0], out.inputs[0])
    return m


def mat_felt(name, hexcol, hexdark):
    m, nt, out = new_mat(name)
    tex = nt.nodes.new('ShaderNodeTexCoord')
    n = noise(nt, 9, 6, 0.6, tex.outputs['Object'])
    col = ramp(nt, n.outputs['Fac'], [(0.3, rgb(hexdark)), (0.7, rgb(hexcol))])
    p = principled(nt, rgb(hexcol), 0.88, **{'Sheen Weight': 0.7, 'Sheen Roughness': 0.4})
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    fuzz = noise(nt, 380, 8, 0.75, tex.outputs['Object'])
    weave = nt.nodes.new('ShaderNodeTexWave')
    weave.inputs['Scale'].default_value = 140
    weave.inputs['Distortion'].default_value = 3
    nt.links.new(tex.outputs['Object'], weave.inputs['Vector'])
    h = math_node(nt, 'ADD', fuzz.outputs['Fac'], math_node(nt, 'MULTIPLY', weave.outputs['Fac'], 0.3))
    nt.links.new(bump(nt, h, 0.25, 0.004).outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_bark(name='ecorce', light='#8a5a30', dark='#3b2412'):
    m, nt, out = new_mat(name)
    tex = nt.nodes.new('ShaderNodeTexCoord')
    mapping = nt.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (10, 10, 2.2)
    nt.links.new(tex.outputs['Object'], mapping.inputs['Vector'])
    vor = nt.nodes.new('ShaderNodeTexVoronoi')
    vor.feature = 'DISTANCE_TO_EDGE'
    vor.inputs['Scale'].default_value = 3.2
    nt.links.new(mapping.outputs[0], vor.inputs['Vector'])
    n = noise(nt, 18, 8, 0.65, mapping.outputs[0])
    h = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', vor.outputs['Distance'], 2.2), math_node(nt, 'MULTIPLY', n.outputs['Fac'], 0.6))
    col = ramp(nt, h, [(0.15, rgb(dark)), (0.6, rgb(light)), (0.95, rgb('#a87444'))])
    p = principled(nt, rgb(light), 0.82)
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(bump(nt, h, 0.7, 0.02).outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_leather(name, hexcol):
    m, nt, out = new_mat(name)
    tex = nt.nodes.new('ShaderNodeTexCoord')
    vor = nt.nodes.new('ShaderNodeTexVoronoi')
    vor.inputs['Scale'].default_value = 160
    nt.links.new(tex.outputs['Object'], vor.inputs['Vector'])
    n = noise(nt, 6, 4, 0.5, tex.outputs['Object'])
    col = ramp(nt, n.outputs['Fac'], [(0.3, rgb('#4a2410')), (0.7, rgb(hexcol))])
    p = principled(nt, rgb(hexcol), 0.55, **{'Coat Weight': 0.15})
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(bump(nt, vor.outputs['Distance'], 0.15, 0.003).outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_backdrop():
    m, nt, out = new_mat('fond')
    tex = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tex.outputs['Object'], sep.inputs[0])
    col = ramp(nt, math_node(nt, 'DIVIDE', sep.outputs['Z'], 4.0), [(0.0, rgb('#e6e1d9')), (1.0, rgb('#a9b2b8'))])
    p = principled(nt, rgb('#d9d4cc'), 0.9)
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


# --------------------------------------------------------------------------------------------------------------
# Géométrie
# --------------------------------------------------------------------------------------------------------------
def link(obj, parent=None, mat=None, smooth=True, subsurf=0):
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    if smooth and obj.type == 'MESH':
        for poly in obj.data.polygons:
            poly.use_smooth = True
    if subsurf:
        mod = obj.modifiers.new('lisse', 'SUBSURF')
        mod.levels = subsurf
        mod.render_levels = subsurf
    return obj


def ellipsoid(name, center, radii, mat, parent=None, rot=None, segs=48, rings=32):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.location = center
    obj.scale = radii
    if rot is not None:
        obj.rotation_mode = 'QUATERNION'
        obj.rotation_quaternion = rot
    return link(obj, parent, mat)


def facing(direction):
    """Quaternion qui oriente l'axe Z local selon `direction` (pour aplatir un disque face à la caméra)."""
    return V(direction).normalized().to_track_quat('Z', 'Y')


def tube(name, points, radii, mat, parent=None, caps=True, res=6):
    """Membre ou cordon : une courbe NURBS à section ronde, rayon variable point par point."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1.0
    cu.bevel_resolution = res
    cu.resolution_u = 16
    cu.use_fill_caps = caps
    sp = cu.splines.new('NURBS')
    sp.points.add(len(points) - 1)
    for p, co, r in zip(sp.points, points, radii):
        p.co = (co[0], co[1], co[2], 1.0)
        p.radius = r
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(points))
    obj = bpy.data.objects.new(name, cu)
    return link(obj, parent, mat, smooth=False)


def lathe(name, profile, mat, parent=None, segs=64, flat_y=1.0, scallop=0.0):
    """Révolution autour de Z : profile = [(z, rayon)], du bas vers le haut. `scallop` festonne l'ourlet."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for i, (z, r) in enumerate(profile):
        ring = []
        for k in range(segs):
            a = 2 * math.pi * k / segs
            rr = r * (1 + (scallop * math.cos(7 * a) if i == 0 else 0))
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a) * flat_y, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    return link(obj, parent, mat, subsurf=2)


def leaf(name, length, width, mat, parent=None, cup=0.35, curl=0.25, twist=0.0, nu=36, nv=14, thickness=0.006):
    """Feuille pointue : axe +X de la base à la pointe, largeur selon Y, creusée (cup) et recourbée (curl)."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    grid = []
    for i in range(nu + 1):
        u = i / nu
        w = width * (math.sin(math.pi * min(1.0, u * 1.08)) ** 0.75) * (1 - 0.25 * u) + 0.002
        row = []
        for j in range(nv + 1):
            v = j / nv * 2 - 1
            x = u * length
            y = v * w
            z = cup * width * v * v + curl * length * u * u
            c, s = math.cos(twist * u), math.sin(twist * u)
            row.append((bm.verts.new((x, y * c - z * s, y * s + z * c)), (u, (v + 1) / 2)))
        grid.append(row)
    for i in range(nu):
        for j in range(nv):
            quad = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
            f = bm.faces.new([q[0] for q in quad])
            for loop, q in zip(f.loops, quad):
                loop[uv_layer].uv = q[1]
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    link(obj, parent, mat)
    sol = obj.modifiers.new('epaisseur', 'SOLIDIFY')
    sol.thickness = thickness
    sol.offset = 0
    return obj


def place(obj, location, rotation_deg=(0, 0, 0), scale=1.0):
    obj.location = location
    obj.rotation_euler = Euler([rad(a) for a in rotation_deg], 'XYZ')
    obj.scale = (scale, scale, scale)
    return obj


# --------------------------------------------------------------------------------------------------------------
# Le personnage
# --------------------------------------------------------------------------------------------------------------
POSES = {
    # Bras et jambes : points (épaule, coude, poignet) et (hanche, genou, cheville) dans le repère du corps.
    'run': {
        'lift': 0.05, 'lean': 16, 'head_tilt': -6,
        'arm_near': [(0.0, -0.20, 0.90), (-0.14, -0.26, 0.76), (-0.27, -0.25, 0.70)],
        'arm_far': [(0.0, 0.20, 0.90), (0.15, 0.26, 0.80), (0.27, 0.2, 0.9)],
        'leg_near': [(0.02, -0.09, 0.55), (0.21, -0.11, 0.43), (0.17, -0.11, 0.18)],
        'leg_far': [(-0.02, 0.09, 0.55), (-0.13, 0.10, 0.33), (-0.32, 0.10, 0.26)],
        'foot_near': 5, 'foot_far': -48,
        'scarf': [(-0.10, 0.0, 1.00), (-0.32, 0.06, 1.06), (-0.55, -0.03, 0.99), (-0.78, 0.05, 1.07), (-0.98, -0.02, 1.02)],
        'mouth_open': True,
    },
    'stand': {
        'lift': 0.0, 'lean': 0, 'head_tilt': 4,
        'arm_near': [(0.0, -0.20, 0.90), (0.02, -0.27, 0.73), (0.05, -0.28, 0.59)],
        'arm_far': [(0.0, 0.20, 0.90), (0.02, 0.27, 0.73), (0.05, 0.28, 0.59)],
        'leg_near': [(0.0, -0.10, 0.55), (0.02, -0.10, 0.33), (0.0, -0.10, 0.13)],
        'leg_far': [(0.0, 0.10, 0.55), (0.02, 0.10, 0.33), (0.0, 0.10, 0.13)],
        'foot_near': 0, 'foot_far': 0,
        'scarf': [(-0.11, 0.02, 1.00), (-0.19, 0.06, 0.86), (-0.22, 0.02, 0.70), (-0.20, 0.06, 0.56)],
        'mouth_open': False,
    },
}


def build_character(pose_name):
    P = POSES[pose_name]
    M = {
        'skin': mat_skin(), 'blush': mat_blush(), 'iris': mat_iris(),
        'white': mat_simple('blanc', '#f6f2ea', 0.12, **{'Coat Weight': 1.0, 'Coat Roughness': 0.02}),
        'spark': mat_simple('reflet', '#ffffff', 0.0, **{'Emission Color': (1, 1, 1, 1), 'Emission Strength': 6.0}),
        'mouth': mat_simple('bouche', '#5a1712', 0.6), 'tongue': mat_simple('langue', '#d5605a', 0.35),
        'brow': mat_simple('sourcils', '#5a3418', 0.7),
        'hat': mat_leaf('feuille', '#d6ef7c', '#79b83a', '#2f6b1e', '#e9f7b0', 0.3),
        'scarf_leaf': mat_leaf('feuille_automne', '#ffd06a', '#ef7f24', '#a8361a', '#ffe0a0', 0.25),
        'moss': mat_leaf('mousse', '#c6e872', '#6fae32', '#3a7a20', '#d9f29a', 0.15),
        'felt': mat_felt('feutre', '#c45c2e', '#8c3a1c'), 'ochre': mat_felt('ocre', '#d9a043', '#9c6a22'),
        'scarf': mat_felt('echarpe', '#e57a2c', '#a8461a'),
        'bark': mat_bark(), 'root': mat_bark('racine', '#7a5232', '#2e1a0c'),
        'leather': mat_leather('cuir', '#7a4420'),
        'wood': mat_simple('bois', '#8a5a2e', 0.45, **{'Coat Weight': 0.4}),
        'brass': mat_simple('laiton', '#c9963a', 0.3, **{'Metallic': 1.0}),
        'nut': mat_leather('gland', '#c48a4a'), 'cap': mat_bark('cupule', '#8a6038', '#4a2e16'),
    }
    rig = bpy.data.objects.new('brin', None)
    bpy.context.collection.objects.link(rig)
    rig.location = (0, 0, P['lift'])
    # Tout le haut du corps pivote autour de la hanche : c'est l'inclinaison de la course.
    upper = bpy.data.objects.new('haut', None)
    bpy.context.collection.objects.link(upper)
    upper.parent = rig
    upper.location = (0, 0, 0.55)
    upper.rotation_euler = (0, rad(P['lean']), 0)
    U = lambda p: V((p[0], p[1], p[2] - 0.55))  # point du repère corps -> repère du haut du corps

    # --- Tunique de feutre, ourlet festonné, capuche roulée, ceinture et boutons ---
    tunic = lathe('tunique', [(0.44, 0.30), (0.50, 0.27), (0.62, 0.215), (0.74, 0.225), (0.84, 0.215), (0.92, 0.17),
                              (0.97, 0.11), (0.99, 0.06)], M['felt'], upper, flat_y=0.86, scallop=0.05)
    tunic.location = (0, 0, -0.55)
    hem = lathe('ourlet', [(0.43, 0.305), (0.455, 0.312), (0.48, 0.29)], M['ochre'], upper, flat_y=0.86, scallop=0.05)
    hem.location = (0, 0, -0.55)
    belt = lathe('ceinture', [(0.585, 0.228), (0.6, 0.232), (0.645, 0.228)], M['leather'], upper, flat_y=0.86)
    belt.location = (0, 0, -0.55)
    ellipsoid('boucle', U((0.225, -0.02, 0.615)), (0.012, 0.035, 0.03), M['brass'], upper)
    for i, z in enumerate((0.70, 0.78, 0.86)):
        ellipsoid(f'bouton{i}', U((0.205 - (z - 0.7) * 0.15, 0.0, z)), (0.016, 0.034, 0.012), M['wood'], upper)
        tube(f'attache{i}', [U((0.205 - (z - 0.7) * 0.15, -0.045, z)), U((0.212 - (z - 0.7) * 0.15, 0.0, z + 0.004)),
                             U((0.205 - (z - 0.7) * 0.15, 0.045, z))], [0.006, 0.007, 0.006], M['leather'], upper)
    hood = ellipsoid('capuche', U((-0.12, 0.0, 0.99)), (0.12, 0.2, 0.08), M['felt'], upper,
                     rot=Euler((0, rad(-25), 0)).to_quaternion())
    hood.modifiers.new('lisse', 'SUBSURF').levels = 1

    # --- Sacoche de cuir et sa bandoulière, un gland accroché ---
    tube('bandouliere', [U((0.17, 0.12, 0.93)), U((0.22, 0.0, 0.8)), U((0.2, -0.14, 0.66)), U((0.08, -0.25, 0.56))],
         [0.012, 0.013, 0.013, 0.012], M['leather'], upper)
    bag = ellipsoid('sacoche', U((0.02, -0.27, 0.53)), (0.1, 0.05, 0.085), M['leather'], upper)
    bag.modifiers.new('lisse', 'SUBSURF').levels = 1
    ellipsoid('rabat', U((0.03, -0.30, 0.575)), (0.09, 0.03, 0.045), M['leather'], upper)
    ellipsoid('gland', U((0.1, -0.31, 0.47)), (0.03, 0.03, 0.038), M['nut'], upper)
    ellipsoid('cupule', U((0.1, -0.31, 0.5)), (0.034, 0.034, 0.018), M['cap'], upper)

    # --- Bras : manches de feutre, revers ocre, moufles ---
    for side, key in ((-1, 'arm_near'), (1, 'arm_far')):
        sh, el, wr = [U(p) for p in P[key]]
        cuff = wr + (wr - el).normalized() * -0.02
        tube(f'manche{side}', [sh, sh.lerp(el, 0.5), el, el.lerp(cuff, 0.5), cuff], [0.07, 0.066, 0.06, 0.058, 0.06],
             M['felt'], upper)
        tube(f'revers{side}', [cuff + (wr - el).normalized() * -0.02, cuff + (wr - el).normalized() * 0.02],
             [0.068, 0.068], M['ochre'], upper)
        hand = wr + (wr - el).normalized() * 0.055
        ellipsoid(f'main{side}', hand, (0.05, 0.045, 0.055), M['skin'], upper)
        ellipsoid(f'pouce{side}', hand + V((0.025, -0.03 * side, 0.02)), (0.02, 0.018, 0.024), M['skin'], upper)

    # --- Jambes d'écorce et bottes ---
    for key, foot_key in (('leg_near', 'foot_near'), ('leg_far', 'foot_far')):
        hip, knee, ankle = [V(p) for p in P[key]]
        tube(f'jambe{key}', [hip, hip.lerp(knee, 0.5), knee, knee.lerp(ankle, 0.5), ankle],
             [0.075, 0.07, 0.062, 0.058, 0.06], M['bark'], rig)
        pitch = P[foot_key]
        boot = bpy.data.objects.new(f'botte{key}', None)
        bpy.context.collection.objects.link(boot)
        boot.parent = rig
        boot.location = ankle
        boot.rotation_euler = (0, rad(-pitch), 0)
        ellipsoid(f'tige{key}', (0.0, 0, -0.01), (0.075, 0.072, 0.07), M['root'], boot)
        ellipsoid(f'pied{key}', (0.06, 0, -0.07), (0.12, 0.075, 0.06), M['root'], boot)
        ellipsoid(f'semelle{key}', (0.06, 0, -0.115), (0.125, 0.078, 0.02), M['leather'], boot)
        ellipsoid(f'bout{key}', (0.17, 0, -0.06), (0.04, 0.05, 0.04), M['root'], boot)
        for k in range(3):
            a = rad(120 * k + 30)
            tube(f'radicelle{key}{k}', [V((0.0, 0.07 * math.cos(a), 0.06)), V((-0.02, 0.09 * math.cos(a), 0.02 + 0.02 * k)),
                                        V((-0.03, 0.085 * math.cos(a), -0.04))], [0.012, 0.009, 0.004], M['root'], boot)

    # --- Tête : un repère propre, inclinable ---
    head = bpy.data.objects.new('tete', None)
    bpy.context.collection.objects.link(head)
    head.parent = upper
    head.location = U((0.03, 0, 1.25))
    head.rotation_euler = (0, rad(P['head_tilt']), 0)
    R = 0.36
    ellipsoid('crane', (0, 0, 0), (R, R * 0.96, R * 0.97), M['skin'], head)
    ellipsoid('cou', (-0.02, 0, -0.33), (0.08, 0.08, 0.08), M['skin'], head)

    def on_head(az, el, out=0.0):
        d = V((math.cos(rad(el)) * math.cos(rad(az)), math.cos(rad(el)) * math.sin(rad(az)), math.sin(rad(el))))
        return d * (R + out), d

    # Yeux : globe, iris peint, paupière haute, reflet.
    for side in (-1, 1):
        pos, d = on_head(27 * side, 0, -0.075)
        ellipsoid(f'oeil{side}', pos, (0.11, 0.1, 0.13), M['white'], head, rot=facing(d))
        # L'iris est posé au sommet du globe, légèrement tourné vers l'axe du visage : un regard droit devant.
        gaze = (d + V((0.35, 0, 0))).normalized()
        ipos = pos + gaze * 0.128  # à fleur du globe (rayon 0,13 selon son axe)
        ellipsoid(f'iris{side}', ipos, (0.068, 0.078, 0.012), M['iris'], head, rot=facing(gaze))
        spos = ipos + gaze * 0.012 + V((0, -0.025, 0.03))
        ellipsoid(f'reflet{side}', spos, (0.018, 0.018, 0.006), M['spark'], head, rot=facing(d))
        lpos, _ = on_head(27 * side, 11, -0.04)
        lid = ellipsoid(f'paupiere{side}', lpos, (0.1, 0.09, 0.05), M['skin'], head, rot=facing(d))
        lid.scale = (0.12, 0.11, 0.06)
        bpos, _ = on_head(27 * side, 25, 0.012)
        bpos, _ = on_head(27 * side, 29, 0.014)
        b0, _ = on_head(27 * side - 12 * side, 25, 0.01)
        b1, _ = on_head(27 * side + 12 * side, 24, 0.004)
        tube(f'sourcil{side}', [b0, bpos, b1], [0.012, 0.016, 0.008], M['brow'], head)
        cpos, cd = on_head(40 * side, -16, 0.004)
        ellipsoid(f'joue{side}', cpos, (0.075, 0.075, 0.01), M['blush'], head, rot=facing(cd))
        epos, ed = on_head(95 * side, -2, -0.03)
        ear = leaf(f'oreille{side}', 0.16, 0.06, M['skin'], head, cup=0.35, curl=0.2, thickness=0.02)
        ear.location = epos
        ear.rotation_euler = (rad(-15 * side), rad(-25), rad(150 * side + 25 * side))
    npos, nd = on_head(0, -10, 0.008)
    ellipsoid('nez', npos, (0.04, 0.046, 0.034), M['skin'], head, rot=facing(nd))
    mpos, md = on_head(0, -27, -0.018)
    if P['mouth_open']:
        ellipsoid('bouche', mpos, (0.08, 0.055, 0.03), M['mouth'], head, rot=facing(md))
        tpos, _ = on_head(0, -30, -0.012)
        ellipsoid('langue', tpos, (0.048, 0.03, 0.026), M['tongue'], head, rot=facing(md))
    else:
        m0, _ = on_head(-17, -22, 0.003)
        m1, _ = on_head(-7, -29, 0.006)
        m2, _ = on_head(7, -29, 0.006)
        m3, _ = on_head(17, -22, 0.003)
        tube('sourire', [m0, m1, m2, m3], [0.007, 0.012, 0.012, 0.007], M['mouth'], head)

    # Mèches de mousse qui dépassent de la feuille : front, tempes, nuque.
    for k, (az, el) in enumerate(((-12, 46), (8, 48), (24, 44), (-62, 30), (62, 30), (-95, 34), (95, 34), (180, 30), (150, 36), (-150, 36))):
        p0, d0 = on_head(az, el, -0.02)
        tip = p0 + d0 * 0.08 + V((0.07 if abs(az) < 90 else -0.06, 0.03 * (1 if az > 0 else -1), -0.05))
        tube(f'meche{k}', [p0, p0 + d0 * 0.06 + V((0.03, 0, 0.02)), tip], [0.022, 0.016, 0.003], M['moss'], head)

    # Feuille-chapeau : posée sur le crâne, nervurée, recourbée vers l'avant, pétiole enroulé à l'arrière.
    # Le limbe épouse le crâne (bords rabattus), la pointe se relève au-dessus du front.
    hat = leaf('chapeau', 1.0, 0.44, M['hat'], head, cup=-0.42, curl=-0.1, twist=0.12, nu=56, nv=24, thickness=0.014)
    hat.location = (-0.5, 0.0, 0.27)
    hat.rotation_euler = (rad(-6), rad(-16), rad(-8))
    tube('petiole', [V((-0.43, 0, 0.27)), V((-0.5, 0, 0.27)), V((-0.56, 0.0, 0.33)), V((-0.52, 0.0, 0.39)),
                     V((-0.46, 0, 0.37))], [0.022, 0.02, 0.016, 0.012, 0.008], M['moss'], head)

    # Écharpe de feutre autour du cou, qui flotte derrière, garnie de feuilles d'automne.
    collar = lathe('col', [(0.94, 0.15), (0.97, 0.17), (1.02, 0.15)], M['scarf'], upper, flat_y=0.9)
    collar.location = (0, 0, -0.55)
    path = [U(p) for p in P['scarf']]
    tube('echarpe', path, [0.05] + [0.042] * (len(path) - 2) + [0.03], M['scarf'], upper)
    for i in range(len(path) - 1):
        for k in range(2):
            t = (k + 0.5) / 2
            p = path[i].lerp(path[i + 1], t)
            direction = (path[i + 1] - path[i]).normalized()
            lf = leaf(f'feuille_echarpe{i}{k}', 0.17, 0.06, M['scarf_leaf'], upper, cup=0.4, curl=0.2, thickness=0.004)
            lf.location = p + V((0, 0.03 * (1 if k else -1), 0.02))
            yaw = math.degrees(math.atan2(direction.y, direction.x))
            lf.rotation_euler = (rad(40 * (1 if k else -1)), rad(-20 + 25 * k), rad(yaw + 150 + 40 * k))
    return rig


# --------------------------------------------------------------------------------------------------------------
# Studio, lumière, caméras, rendu
# --------------------------------------------------------------------------------------------------------------
def studio():
    """Cyclorama en bol : sol plat qui se relève en paroi courbe tout autour, sans horizon visible sous aucun angle."""
    me = bpy.data.meshes.new('cyclo')
    bm = bmesh.new()
    segs = 96
    profile = [(0.0, 0.0)] + [(3.0 * i / 6, 0.0) for i in range(1, 7)]
    for i in range(1, 13):
        a = (i / 12) * math.pi / 2
        profile.append((3.0 + 3.0 * math.sin(a), 3.0 * (1 - math.cos(a))))
    profile.append((6.0, 9.0))
    centre = bm.verts.new((0, 0, 0))
    rings = []
    for r, z in profile[1:]:
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z))
                      for k in range(segs)])
    for k in range(segs):
        bm.faces.new((centre, rings[0][k], rings[0][(k + 1) % segs]))
    for ra, rb in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((ra[k], ra[(k + 1) % segs], rb[(k + 1) % segs], rb[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    floor = bpy.data.objects.new('cyclo', me)
    link(floor, None, mat_backdrop())
    world = bpy.data.worlds.new('monde')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = rgb('#cfd6dc')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.18
    bpy.context.scene.world = world


def light(name, location, target, power, size, color):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = power
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = (V(target) - V(location)).to_track_quat('-Z', 'Y')
    return obj


def camera(location, target, lens):
    data = bpy.data.cameras.new('camera')
    data.lens = lens
    data.dof.use_dof = True
    data.dof.aperture_fstop = 5.6
    obj = bpy.data.objects.new('camera', data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = (V(target) - V(location)).to_track_quat('-Z', 'Y')
    data.dof.focus_distance = (V(target) - V(location)).length
    bpy.context.scene.camera = obj
    return obj


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        sc.cycles.device = 'GPU'
    except Exception:
        sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Punchy'
    sc.render.image_settings.file_format = 'PNG'


SHOTS = [
    # (fichier, pose, position caméra, cible, focale)
    ('brin-course', 'run', (3.4, -1.9, 1.15), (0.0, -0.05, 0.86), 52),
    ('brin-trois-quarts', 'stand', (3.6, -1.9, 1.05), (0.0, 0.0, 0.86), 45),
    ('brin-face', 'stand', (4.0, 0.0, 0.95), (0.0, 0.0, 0.86), 45),
    ('brin-profil', 'stand', (0.0, -4.0, 0.95), (0.0, 0.0, 0.86), 45),
]


def render_shot(name, pose, cam, target, lens):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_render()
    studio()
    build_character(pose)
    light('cle', (2.8, -1.6, 2.8), (0, 0, 0.9), 260, 2.0, (1.0, 0.93, 0.84))
    light('debouchage', (1.2, -3.2, 1.2), (0, 0, 0.9), 70, 3.0, (0.8, 0.88, 1.0))
    light('contre', (-2.4, 1.6, 2.4), (0, 0, 1.0), 380, 1.4, (1.0, 0.9, 0.78))
    camera(cam, target, lens)
    os.makedirs(OUT, exist_ok=True)
    bpy.context.scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendu', name, flush=True)


if __name__ == '__main__':
    only = os.environ.get('BRIN_SHOT')
    for shot in SHOTS:
        if only and shot[0] != only:
            continue
        render_shot(*shot)
