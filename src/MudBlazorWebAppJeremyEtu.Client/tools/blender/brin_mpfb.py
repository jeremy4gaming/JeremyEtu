"""Brin sur une base anatomique MPFB (MakeHuman pour Blender), stylisée par code.

Pourquoi : la première maquette (brin_maquette.py, primitives assemblées) plafonnait au niveau « jouet » (pas d'épaules,
yeux et chapeau mal posés). Ici le corps vient de MPFB : anatomie juste, cou, épaules, mains à cinq doigts, squelette
complet, géométries d'aide déjà ajustées (globes oculaires, cils, collant, jupe, calotte de cheveux). On le stylise
(âge d'environ dix ans, yeux agrandis, oreilles pointues), on l'habille avec des pièces taillées dans son propre corps
(elles épousent les épaules et les bras) et on le pose.

Prérequis : extension MPFB installée dans Blender (blender --online-mode --command extension install mpfb --enable).
Lancer :  tools/blender/run.sh tools/blender/brin_mpfb.py     (BRIN_SAMPLES=48 BRIN_SHOT=brin-face pour un essai)
Sorties : docs/echo/personnage/brin/v2/*.png
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Euler, Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import brin_maquette as K  # noqa: E402  (matières, studio, lumières, caméra)

from bl_ext.blender_org.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.blender_org.mpfb.services.targetservice import TargetService  # noqa: E402

V = Vector
rad = math.radians
MPFB = os.path.join(os.path.expanduser('~'), 'Library', 'Application Support', 'Blender', '4.5', 'extensions',
                    'blender_org', 'mpfb', 'data')
OUT = os.path.join(K.REPO, 'docs', 'echo', 'personnage', 'brin', 'v2')
STAGE = os.environ.get('BRIN_STAGE', 'full')  # 'body' : corps nu seulement

MACRO = {'gender': 0.85, 'age': 0.13, 'muscle': 0.45, 'weight': 0.42, 'proportions': 0.75, 'height': 0.55,
         'cupsize': 0.5, 'firmness': 0.5, 'race': {'asian': 0.2, 'caucasian': 0.6, 'african': 0.2}}
# Stylisation : grands yeux, oreilles pointues un peu couchées, visage rond, menton doux.
TARGETS = {
    'l-eye-scale-incr': 1.7, 'r-eye-scale-incr': 1.7,
    'head-scale-vert-incr': 1.0, 'head-scale-horiz-incr': 1.0, 'head-scale-depth-incr': 0.8,
    'l-ear-shape-pointed': 1.0, 'r-ear-shape-pointed': 1.0,
    'l-ear-scale-incr': 0.45, 'r-ear-scale-incr': 0.45,
    'l-ear-rot-backward': 0.5, 'r-ear-rot-backward': 0.5,
    'head-round': 0.35,
}


# --------------------------------------------------------------------------------------------------------------
# Lecture du corps posé
# --------------------------------------------------------------------------------------------------------------
class Body:
    """Le corps évalué (pose, morphologies) avec ses aides, et les poids d'os de chaque sommet."""

    def __init__(self, obj):
        self.obj = obj
        # Seul le squelette déforme : masque et subdivision sont coupés le temps de la lecture (indices identiques).
        muted = [m for m in obj.modifiers if m.type != 'ARMATURE' and m.show_viewport]
        for m in muted:
            m.show_viewport = False
        dg = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        self.co = [obj.matrix_world @ v.co for v in me.vertices]
        self.normal = [(obj.matrix_world.to_3x3() @ v.normal).normalized() for v in me.vertices]
        self.faces = [tuple(p.vertices) for p in me.polygons]
        ev.to_mesh_clear()
        for m in muted:
            m.show_viewport = True
        names = {g.index: g.name for g in obj.vertex_groups}
        self.weights = [{names[g.group]: g.weight for g in v.groups} for v in obj.data.vertices]

    def group(self, name):
        return [i for i, w in enumerate(self.weights) if w.get(name, 0) > 0.5]

    def centre(self, name):
        idx = self.group(name)
        return sum((self.co[i] for i in idx), V()) / max(1, len(idx))

    def bone_weight(self, i, names):
        return sum(w for n, w in self.weights[i].items() if any(n.startswith(p) for p in names))


def piece(body, name, keep, mat, offset=0.0, thickness=0.0, subsurf=1, smooth=True):
    """Taille une pièce dans le corps : les faces dont tous les sommets vérifient `keep`, décalées selon la normale."""
    bm = bmesh.new()
    remap = {}
    for f in body.faces:
        if not all(keep(i) for i in f):
            continue
        verts = []
        for i in f:
            if i not in remap:
                remap[i] = bm.verts.new(body.co[i] + body.normal[i] * offset)
            verts.append(remap[i])
        try:
            bm.faces.new(verts)
        except ValueError:
            pass
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    K.link(obj, None, mat, smooth=smooth)
    if thickness:
        sol = obj.modifiers.new('epaisseur', 'SOLIDIFY')
        sol.thickness = thickness
        sol.offset = 1.0
    if subsurf:
        sub = obj.modifiers.new('lisse', 'SUBSURF')
        sub.levels = sub.render_levels = subsurf
    return obj


# --------------------------------------------------------------------------------------------------------------
# Matières propres à cette version
# --------------------------------------------------------------------------------------------------------------
def mat_skin_mpfb():
    """Peau : diffusion sous la surface, lèvres et paupières teintées par les masques UV de MPFB."""
    m, nt, out = K.new_mat('peau_mpfb')
    tex = nt.nodes.new('ShaderNodeTexCoord')
    n = K.noise(nt, 40, 4, 0.5, tex.outputs['Object'])
    base = K.ramp(nt, n.outputs['Fac'], [(0.3, K.rgb('#e3ab86')), (0.7, K.rgb('#efc4a0'))])
    colour = base.outputs['Color']
    for mask_file, tint, amount in (('mpfb_lips.jpg', '#c9615a', 0.75), ('mpfb_eyelids.jpg', '#c98f78', 0.35),
                                    ('mpfb_ears.jpg', '#e59a84', 0.35)):
        img = nt.nodes.new('ShaderNodeTexImage')
        img.image = bpy.data.images.load(os.path.join(MPFB, 'textures', mask_file), check_existing=True)
        img.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(tex.outputs['UV'], img.inputs['Vector'])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        fac = K.math_node(nt, 'MULTIPLY', img.outputs['Color'], amount)
        nt.links.new(fac, mix.inputs['Factor'])
        nt.links.new(colour, mix.inputs['A'])
        mix.inputs['B'].default_value = K.rgb(tint)
        colour = mix.outputs['Result']
    p = K.principled(nt, K.rgb('#e8b893'), 0.45, **{'Subsurface Weight': 0.4, 'Subsurface Scale': 0.012,
                                                      'Coat Weight': 0.05, 'Sheen Weight': 0.2})
    p.inputs['Subsurface Radius'].default_value = (1.0, 0.42, 0.25)
    nt.links.new(colour, p.inputs['Base Color'])
    fine = K.noise(nt, 900, 3, 0.5, tex.outputs['Object'])
    nt.links.new(K.bump(nt, fine.outputs['Fac'], 0.05, 0.001).outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_cornea():
    return K.mat_simple('cornee', '#ffffff', 0.0, **{'Transmission Weight': 1.0, 'IOR': 1.38})


def mat_moss():
    """Mousse : cheveux courts et denses, verts, très bosselés."""
    m, nt, out = K.new_mat('mousse_cheveux')
    tex = nt.nodes.new('ShaderNodeTexCoord')
    n = K.noise(nt, 160, 8, 0.7, tex.outputs['Object'])
    col = K.ramp(nt, n.outputs['Fac'], [(0.3, K.rgb('#2f5d1c')), (0.55, K.rgb('#5e9a2c')), (0.8, K.rgb('#a8d65a'))])
    p = K.principled(nt, K.rgb('#5e9a2c'), 0.8, **{'Sheen Weight': 0.8, 'Sheen Roughness': 0.3})
    nt.links.new(col.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(K.bump(nt, n.outputs['Fac'], 0.9, 0.01).outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


# --------------------------------------------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------------------------------------------
POSES = {
    # Rotations en repère monde (axe, degrés), appliquées dans l'ordre, du tronc vers les extrémités.
    # Le personnage regarde vers -Y : l'axe Y fait baisser ou lever les bras, l'axe X les avance ou les recule.
    'stand': [
        ('upperarm01.L', 'Y', 22), ('upperarm01.R', 'Y', -22),
        ('lowerarm01.L', 'X', -12), ('lowerarm01.R', 'X', -12),
        ('head', 'X', -4),
    ],
}


def make_body():
    body = HumanService.create_human(macro_detail_dict=MACRO, scale=0.1)
    TargetService.bulk_load_targets(body, [{'target': k, 'value': min(1.0, v)} for k, v in TARGETS.items()])
    # Au-delà de 1, une morphologie s'extrapole : c'est ce qui donne les grands yeux d'un personnage de jeu.
    keys = body.data.shape_keys.key_blocks
    for name, value in TARGETS.items():
        key = keys.get(name)
        if key is not None and value > 1.0:
            key.slider_max = max(key.slider_max, value)
            key.value = value
    rig = HumanService.add_builtin_rig(body, 'default')
    return body, rig


def pose(rig, name):
    axes = {'X': V((1, 0, 0)), 'Y': V((0, 1, 0)), 'Z': V((0, 0, 1))}
    for bone, axis, angle in POSES.get(name, []):
        pb = rig.pose.bones.get(bone)
        if pb is None:
            print('os absent', bone)
            continue
        bpy.context.view_layer.update()
        world = rig.matrix_world @ pb.matrix
        turn = Quaternion(axes[axis], rad(angle))
        head = world.translation.copy()
        rotated = turn.to_matrix().to_4x4() @ world
        rotated.translation = head
        pb.matrix = rig.matrix_world.inverted() @ rotated
    bpy.context.view_layer.update()


def make_eyes(body, M):
    for side in ('l', 'r'):
        idx = body.group(f'helper-{side}-eye')
        centre = sum((body.co[i] for i in idx), V()) / len(idx)
        radius = sum((body.co[i] - centre).length for i in idx) / len(idx)
        target = body.centre(f'joint-{side}-eye-target')
        gaze = (target - centre).normalized() if (target - centre).length > 1e-4 else V((0, -1, 0))
        K.ellipsoid(f'globe_{side}', centre, (radius, radius, radius), M['white'], segs=64, rings=48)
        K.ellipsoid(f'iris_{side}', centre + gaze * radius * 0.87, (radius * 0.74, radius * 0.74, radius * 0.18),
                    M['iris'], rot=K.facing(gaze))
    # Les aides « cils » de MPFB attendent une texture à transparence : sans elle ce sont des bandes noires. On s'en passe.


def ring(body, centre, normal_axis, radius, name, mat, thickness, segs=48):
    """Anneau (col, ceinture) : un tube fermé autour de `centre`, dans le plan perpendiculaire à Z."""
    pts = [centre + V((radius[0] * math.cos(2 * math.pi * k / segs), radius[1] * math.sin(2 * math.pi * k / segs), 0))
           for k in range(segs)]
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = thickness
    cu.bevel_resolution = 6
    sp = cu.splines.new('NURBS')
    sp.points.add(len(pts) - 1)
    for p, co in zip(sp.points, pts):
        p.co = (co.x, co.y, co.z, 1)
    sp.use_cyclic_u = True
    obj = bpy.data.objects.new(name, cu)
    return K.link(obj, None, mat, smooth=False)


def section(body, z, names, slab=0.006):
    """Centre et demi-axes de la coupe horizontale du corps à la hauteur z, sur les sommets de ces os."""
    pts = [body.co[i] for i in range(len(body.co)) if abs(body.co[i].z - z) < slab and
           body.weights[i].get('body', 0) > 0.5 and body.bone_weight(i, names) > 0.4]
    c = sum(pts, V()) / max(1, len(pts))
    return c, (max(abs(p.x - c.x) for p in pts), max(abs(p.y - c.y) for p in pts))


def dress(b, M):
    skin = lambda i: b.weights[i].get('body', 0) > 0.5
    torso = ('spine', 'clavicle', 'shoulder01', 'upperarm', 'breast', 'neck01')
    # Tunique : torse, épaules et manches jusqu'au coude, taillées dans le corps et gonflées de 1,3 cm.
    piece(b, 'tunique', lambda i: skin(i) and b.bone_weight(i, torso) > 0.5 and b.weights[i].get('neck01', 0) < 0.35,
          M['felt'], 0.013, 0.006, subsurf=1)
    # Revers : l'avant-bras jusqu'au poignet, un peu plus épais, ocre.
    piece(b, 'revers', lambda i: skin(i) and b.bone_weight(i, ('lowerarm01',)) > 0.6, M['ochre'], 0.016, 0.006, subsurf=1)
    # Jupe de la tunique : l'aide « jupe » de MPFB, raccourcie à mi-cuisse.
    skirt = set(b.group('helper-skirt'))
    zs = [b.co[i].z for i in skirt]
    cut = max(zs) - (max(zs) - min(zs)) * 0.32
    piece(b, 'basque', lambda i: i in skirt and b.co[i].z > cut, M['felt'], 0.004, 0.006, subsurf=2)
    # Jambières d'écorce : l'aide « collant ».
    tights = set(b.group('helper-tights'))
    legs = ('upperleg', 'lowerleg', 'pelvis')
    piece(b, 'jambieres', lambda i: i in tights and b.bone_weight(i, legs) > 0.5, M['bark'], 0.002, 0.004, subsurf=1)
    # Bottes : pieds et chevilles gonflés.
    piece(b, 'bottes', lambda i: skin(i) and b.bone_weight(i, ('foot', 'toe', 'lowerleg02')) > 0.5, M['root'], 0.022, 0.0,
          subsurf=2)
    # Cheveux de mousse : la calotte d'aide « cheveux ».
    # Cheveux de mousse : une calotte taillée dans le haut du crâne (au-dessus des sourcils et des oreilles).
    eye_z = b.centre('helper-l-eye').z
    face_y = min(b.co[i].y for i in b.group('helper-l-eye'))
    def scalp(i):
        p = b.co[i]
        if not skin(i) or b.bone_weight(i, ('head',)) < 0.5:
            return False
        front = p.y < face_y + 0.03  # le visage : on n'y met de la mousse qu'au-dessus du front
        return p.z > eye_z + (0.055 if front else 0.0)
    hair = [i for i in range(len(b.co)) if scalp(i)]
    piece(b, 'mousse', scalp, M['moss'], 0.006, 0.012, subsurf=2)
    # Ceinture à la taille, col-écharpe au bas du cou.
    waist_z = min(b.co[i].z for i in range(len(b.co)) if skin(i) and b.bone_weight(i, ('spine01',)) > 0.6) + 0.04
    c, r = section(b, waist_z, ('spine', 'pelvis'))
    ring(b, c, None, (r[0] + 0.024, r[1] + 0.024), 'ceinture', M['leather'], 0.012)
    K.ellipsoid('boucle', c + V((0, -(r[1] + 0.036), 0)), (0.02, 0.006, 0.016), M['brass'])
    neck = b.centre('joint-neck')
    nc, nr = section(b, neck.z - 0.01, ('neck',), slab=0.01)
    ring(b, nc, None, (nr[0] + 0.016, nr[1] + 0.016), 'echarpe', M['scarf'], 0.017)
    tail = [nc + V((0.04, nr[1] + 0.03, -0.01)), nc + V((0.06, nr[1] + 0.06, -0.12)), nc + V((0.05, nr[1] + 0.05, -0.26)),
            nc + V((0.07, nr[1] + 0.07, -0.38))]
    K.tube('echarpe_pan', tail, [0.026, 0.024, 0.022, 0.018], M['scarf'])
    for k, p in enumerate(tail[1:]):
        lf = K.leaf(f'feuille_echarpe{k}', 0.09, 0.032, M['scarf_leaf'], None, cup=0.4, curl=0.2, thickness=0.003)
        lf.location = p + V((0.02 * (-1) ** k, 0.02, 0))
        lf.rotation_euler = (rad(90), rad(-60 + 30 * k), rad(70 + 40 * k))
    # Sacoche sur la hanche droite, un gland accroché.
    hip = b.centre('joint-r-upper-leg')
    K.ellipsoid('sacoche', hip + V((-0.11, -0.01, 0.03)), (0.03, 0.07, 0.06), M['leather'])
    K.ellipsoid('gland', hip + V((-0.12, -0.05, -0.04)), (0.018, 0.018, 0.022), M['nut'])
    K.ellipsoid('cupule', hip + V((-0.12, -0.05, -0.022)), (0.02, 0.02, 0.01), M['cap'])
    # Feuille-chapeau : posée sur la calotte, pétiole à l'arrière, pointe relevée au-dessus du front.
    top = max(b.co[i].z for i in hair) + 0.02
    head_c = b.centre('joint-head-2')
    hat = K.leaf('chapeau', 0.5, 0.19, M['hat'], None, cup=-0.6, curl=0.05, nu=56, nv=24, thickness=0.006)
    hat.location = (head_c.x, head_c.y + 0.24, top - 0.03)
    hat.rotation_euler = (rad(14), 0, rad(-90))
    K.tube('petiole', [V((head_c.x, head_c.y + 0.2, top - 0.035)), V((head_c.x, head_c.y + 0.25, top - 0.03)),
                       V((head_c.x, head_c.y + 0.27, top + 0.0)), V((head_c.x, head_c.y + 0.245, top + 0.02))],
           [0.008, 0.007, 0.006, 0.004], M['moss_leaf'])


def build(pose_name='stand'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    K.setup_render()
    K.studio()
    M = {'skin': mat_skin_mpfb(), 'white': K.mat_simple('blanc', '#f4efe6', 0.25), 'iris': K.mat_iris(),
         'cornea': mat_cornea(), 'brow': K.mat_simple('cils', '#3a2414', 0.6), 'moss': mat_moss(),
         'felt': K.mat_felt('feutre', '#c45c2e', '#8c3a1c'), 'ochre': K.mat_felt('ocre', '#d9a043', '#9c6a22'),
         'scarf': K.mat_felt('echarpe', '#e57a2c', '#a8461a'), 'bark': K.mat_bark(),
         'root': K.mat_bark('racine', '#7a5232', '#2e1a0c'), 'leather': K.mat_leather('cuir', '#7a4420'),
         'brass': K.mat_simple('laiton', '#c9963a', 0.3, **{'Metallic': 1.0}),
         'nut': K.mat_leather('gland', '#c48a4a'), 'cap': K.mat_bark('cupule', '#8a6038', '#4a2e16'),
         'hat': K.mat_leaf('feuille', '#d6ef7c', '#79b83a', '#2f6b1e', '#e9f7b0', 0.3),
         'scarf_leaf': K.mat_leaf('feuille_automne', '#ffd06a', '#ef7f24', '#a8361a', '#ffe0a0', 0.25),
         'moss_leaf': K.mat_leaf('tige', '#c6e872', '#6fae32', '#3a7a20', '#d9f29a', 0.15)}
    body, rig = make_body()
    pose(rig, pose_name)
    body.data.materials.clear()
    body.data.materials.append(M['skin'])
    for poly in body.data.polygons:
        poly.use_smooth = True
    sub = body.modifiers.new('lisse', 'SUBSURF')
    sub.levels = sub.render_levels = 1
    b = Body(body)
    make_eyes(b, M)
    if STAGE != 'body':
        dress(b, M)
    return b, M


SHOTS = [
    ('brin-face', (0.0, -3.2, 0.78), (0.0, 0.0, 0.72), 50),
    ('brin-trois-quarts', (-1.9, -2.6, 0.82), (0.0, 0.0, 0.72), 50),
    ('brin-portrait', (-0.45, -1.15, 1.13), (0.0, 0.0, 1.1), 70),
    ('brin-profil', (-3.2, 0.0, 0.78), (0.0, 0.0, 0.72), 50),
]


def render(name, cam, target, lens):
    K.light('cle', (-2.2, -2.4, 2.6), (0, 0, 0.9), 260, 2.0, (1.0, 0.93, 0.84))
    K.light('debouchage', (2.2, -2.6, 1.2), (0, 0, 0.9), 80, 3.0, (0.8, 0.88, 1.0))
    K.light('contre', (1.6, 2.4, 2.2), (0, 0, 1.0), 380, 1.4, (1.0, 0.9, 0.78))
    K.camera(cam, target, lens)
    os.makedirs(OUT, exist_ok=True)
    bpy.context.scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendu', name, flush=True)


if __name__ == '__main__':
    only = os.environ.get('BRIN_SHOT')
    for shot in SHOTS:
        if only and shot[0] != only:
            continue
        build()
        render(*shot)
