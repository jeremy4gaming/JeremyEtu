"""Brin, adapté du voleur KayKit (CC0) : un personnage de jeu stylisé, riggé et animé, recoloré et accessoirisé.

Source : tools/blender/sources/kaykit/Rogue.glb (Kay Lousberg, CC0, voir SOURCE.md).
Adaptation :
  - texture-palette recolorée case par case en gardant ses dégradés : tunique terre cuite, col/cape/revers orange
    d'automne (l'écharpe et la cape de feuilles de Brin) ; cheveux brun chocolat, pour que la feuille-chapeau ressorte ;
  - armes retirées ;
  - feuille-chapeau et collerette de feuilles, accrochées aux os (tête, poitrine) : elles suivent les animations.
Rendus : docs/echo/personnage/brin/v3/*.png, dans des poses tirées des animations du pack (repos, course, saut, victoire).

Lancer :  tools/blender/run.sh tools/blender/brin_kaykit.py     (BRIN_SAMPLES=48 BRIN_SHOT=brin-course pour un essai)
"""
import bpy
import bmesh
import math
import os
import sys
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import brin_maquette as K  # noqa: E402  (studio, lumières, caméra, feuille, utilitaires de matières)

V = Vector
rad = math.radians
SOURCE = os.path.join(HERE, 'sources', 'kaykit', 'Rogue.glb')
OUT = os.environ.get('BRIN_OUT') or os.path.join(K.REPO, 'docs', 'echo', 'personnage', 'brin', 'v3')

# Cases de la texture-palette (colonne, ligne depuis le haut ; 8 × 4 cases) -> (clair, sombre).
RECOLOR = {
    (0, 1): ('#d77042', '#7a2e16'),  # tunique et manches : feutre terre cuite
    (1, 1): ('#f6b04a', '#b44a18'),  # col, cape, revers : orange d'automne
    (5, 2): ('#7a4a2c', '#2e1a0e'),  # gants : cuir brun foncé
    (3, 2): ('#6e4428', '#2a180c'),  # bottes : racine brun foncé
    (7, 1): ('#7fa046', '#34501c'),  # culotte : vert mousse, rappel de la feuille
    (1, 0): ('#8a5634', '#3a2014'),  # cheveux : brun chocolat, qui sépare la tête du corps et fait ressortir la feuille
}
HAIR_CELL = (1, 0)
HAIR_CUT = (1.6, 1.22)
HAIR_SIDEBURN = 1.36
EARRING_CELL = (3, 0)  # métal sur la tête : les boucles d'oreilles (sur le corps, la même case est la boucle de ceinture)  # hauteur de coupe des cheveux devant, derrière (le crâne va de 1,22 à 2,19)
# Symétrie : la moitié gauche de Brin (+X) est reflétée sur la droite. Tête : la frange devient une raie au milieu
# (au lieu d'une raie sur le côté). Corps : ceinture nette, boucle au centre, une sacoche sur chaque hanche (au lieu
# d'une sacoche devant à droite). L'autre moitié donnait une coiffure en bol sans frange et deux sacoches devant.
MIRROR = {'Rogue_Head': '+', 'Rogue_Body': '+'}
DROP = ('1H_Crossbow', '2H_Crossbow', 'Icosphere', 'Knife', 'Knife_Offhand', 'Throwable')


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def recolor(image):
    w, h = image.size
    px = np.array(image.pixels[:], dtype=np.float32).reshape(h, w, 4)
    cw, ch = w // 8, h // 4
    for (cx, cy), (light, dark) in RECOLOR.items():
        rows = slice(h - (cy + 1) * ch, h - cy * ch)  # Blender range les lignes depuis le bas
        cols = slice(cx * cw, (cx + 1) * cw)
        cell = px[rows, cols, :3]
        lum = cell @ np.array([0.299, 0.587, 0.114])
        t = (lum - lum.min()) / max(1e-6, lum.max() - lum.min())
        px[rows, cols, :3] = hexrgb(dark) + (hexrgb(light) - hexrgb(dark)) * t[..., None]
    image.pixels[:] = px.ravel()
    image.update()
    image.pack()


def mat_flat_leaf(name, light, dark, vein):
    """Feuille au rendu du pack : dégradé franc de la base à la pointe, nervure claire, aucun bruit."""
    m, nt, out = K.new_mat(name)
    uv = nt.nodes.new('ShaderNodeUVMap')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(uv.outputs['UV'], sep.inputs[0])
    across = K.math_node(nt, 'ABSOLUTE', K.math_node(nt, 'SUBTRACT', sep.outputs['Y'], 0.5))
    rib = K.math_node(nt, 'SUBTRACT', 1.0, K.math_node(nt, 'DIVIDE', across, 0.035), clamp=True)
    grad = K.math_node(nt, 'ADD', K.math_node(nt, 'MULTIPLY', sep.outputs['X'], 0.55), K.math_node(nt, 'MULTIPLY', across, 0.8))
    body = K.ramp(nt, grad, [(0.1, K.rgb(light)), (0.9, K.rgb(dark))])
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    nt.links.new(rib, mix.inputs['Factor'])
    nt.links.new(body.outputs['Color'], mix.inputs['A'])
    mix.inputs['B'].default_value = K.rgb(vein)
    p = K.principled(nt, K.rgb(light), 0.6)
    nt.links.new(mix.outputs['Result'], p.inputs['Base Color'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def mat_hat_leaf():
    """Feuille-chapeau : dégradé base → pointe, nervure centrale et nervures latérales claires en chevrons."""
    m, nt, out = K.new_mat('feuille_chapeau')
    uv = nt.nodes.new('ShaderNodeUVMap')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(uv.outputs['UV'], sep.inputs[0])
    u = sep.outputs['X']
    across = K.math_node(nt, 'MULTIPLY', K.math_node(nt, 'ABSOLUTE', K.math_node(nt, 'SUBTRACT', sep.outputs['Y'], 0.5)), 2)
    rib = K.math_node(nt, 'SUBTRACT', 1.0, K.math_node(nt, 'DIVIDE', across, 0.05), clamp=True)
    f = K.math_node(nt, 'FRACT', K.math_node(nt, 'MULTIPLY', K.math_node(nt, 'SUBTRACT', u, K.math_node(nt, 'MULTIPLY', across, 0.32)), 6.5))
    d = K.math_node(nt, 'MINIMUM', f, K.math_node(nt, 'SUBTRACT', 1.0, f))
    side = K.math_node(nt, 'SUBTRACT', 1.0, K.math_node(nt, 'DIVIDE', d, 0.045), clamp=True)
    side = K.math_node(nt, 'MULTIPLY', side, K.math_node(nt, 'SUBTRACT', 0.85, across, clamp=True))
    veins = K.math_node(nt, 'MAXIMUM', rib, K.math_node(nt, 'MULTIPLY', side, 0.8))
    grad = K.math_node(nt, 'ADD', K.math_node(nt, 'MULTIPLY', u, 0.35), K.math_node(nt, 'MULTIPLY', across, 0.55))
    body = K.ramp(nt, grad, [(0.05, K.rgb('#9fd456')), (0.55, K.rgb('#5fa83a')), (0.95, K.rgb('#2f6e24'))])
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    nt.links.new(K.math_node(nt, 'MULTIPLY', veins, 0.75), mix.inputs['Factor'])
    nt.links.new(body.outputs['Color'], mix.inputs['A'])
    mix.inputs['B'].default_value = K.rgb('#d9f29a')
    p = K.principled(nt, K.rgb('#5fa83a'), 0.5, **{'Sheen Weight': 0.3})
    nt.links.new(mix.outputs['Result'], p.inputs['Base Color'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.35
    nt.links.new(K.math_node(nt, 'SUBTRACT', 1.0, veins), bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], p.inputs['Normal'])
    nt.links.new(p.outputs[0], out.inputs[0])
    return m


def hat_leaf(name, length, width, top_width, mat, thickness):
    """Vraie feuille posée sur la tête : +X de la base (nuque) à la pointe (front), largeur selon Y.

    Contour ovale à pointe effilée (plus large au premier tiers), bord légèrement ondulé ; le centre reste plat
    sur le dessus du crâne (`top_width`), les côtés retombent souplement, la nervure centrale est un peu creusée,
    la base retombe sur la nuque et la pointe se relève au-dessus du front.
    """
    nu, nv = 40, 24
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    grid = []
    for i in range(nu + 1):
        u = i / nu
        shape = math.sin(math.pi * min(1.0, u ** 0.8)) ** 0.85 * (1 - 0.15 * u)
        wave = 1 + 0.035 * math.sin(u * math.pi * 9)
        w = width * shape * wave + 0.004
        x = u * length
        z_long = -0.16 * length * max(0.0, 1 - u / 0.22) ** 2 + 0.22 * length * max(0.0, (u - 0.72) / 0.28) ** 2.2
        row = []
        for j in range(nv + 1):
            v = j / nv * 2 - 1
            y = v * w
            out = max(0.0, abs(y) - top_width) / max(1e-4, width - top_width)
            z = z_long - 0.55 * width * out ** 1.6 - 0.02 * width * math.exp(-(v / 0.12) ** 2)
            row.append((bm.verts.new((x, y, z)), (u, (v + 1) / 2)))
        grid.append(row)
    for i in range(nu):
        for j in range(nv):
            quad = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
            f = bm.faces.new([q[0] for q in quad])
            for loop, q in zip(f.loops, quad):
                loop[uvl].uv = q[1]
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    K.link(obj, None, mat)
    sol = obj.modifiers.new('epaisseur', 'SOLIDIFY')
    sol.thickness = thickness
    sol.offset = 1.0
    sub = obj.modifiers.new('lisse', 'SUBSURF')
    sub.levels = sub.render_levels = 1
    return obj


def drop_cell(obj, cell):
    """Supprime d'un maillage les faces peintes dans une case de la palette (ici les boucles d'oreilles en métal)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uvl = bm.loops.layers.uv.active
    doomed = set()
    for f in bm.faces:
        u = sum(l[uvl].uv[0] for l in f.loops) / len(f.loops)
        v = sum(l[uvl].uv[1] for l in f.loops) / len(f.loops)
        if (int(u * 8), int((1 - v) * 4)) == cell:
            doomed.update(f.verts)
    bmesh.ops.delete(bm, geom=list(doomed), context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def short_hair(head):
    """Coupe courte : les sommets des cheveux (case (1, 0)) sous la ligne de coupe y sont remontés.

    La ligne passe à hauteur des yeux devant (la frange reste), sous l'oreille sur les côtés et au ras de la nuque
    derrière. Les cheveux ne partagent aucun sommet avec la peau : rien ne se déchire.
    """
    me = head.data
    uv = me.uv_layers.active.data
    hair, skin_faces = set(), []
    for poly in me.polygons:
        u = sum(uv[k].uv[0] for k in poly.loop_indices) / poly.loop_total
        v = sum(uv[k].uv[1] for k in poly.loop_indices) / poly.loop_total
        if (int(u * 8), int((1 - v) * 4)) == HAIR_CELL:
            hair.update(poly.vertices)
        else:
            skin_faces.append(tuple(poly.vertices))
    w, inv = head.matrix_world, head.matrix_world.inverted()
    skull = BVHTree.FromPolygons([w @ v.co for v in me.vertices], skin_faces)
    for i in hair:
        p = w @ me.vertices[i].co
        t = min(1.0, max(0.0, (p.y + 0.45) / 0.9))  # 0 devant (-Y), 1 derrière
        cut = HAIR_CUT[0] + (HAIR_CUT[1] - HAIR_CUT[0]) * t
        if abs(p.x) > 0.3 and p.y < 0.05:
            cut = HAIR_SIDEBURN  # pattes : le modèle n'a pas de peau entre la joue et l'oreille, sous ses mèches
        if p.z < cut:
            # Le bord coupé est plaqué sur le crâne (nuque dégradée) : on ne voit pas l'intérieur creux de la chevelure.
            p.z = cut
            hit, normal, _, _ = skull.find_nearest(p)
            if hit is not None:
                p = hit + normal * 0.012
            me.vertices[i].co = inv @ p
    me.update()


def mirror_half(obj, keep):
    """Rend le maillage symétrique : garde la moitié `keep` ('+' : X > 0, à gauche de Brin) et la reflète sur l'autre.

    Le modificateur Miroir coupe au plan X = 0 (le plan médian du squelette), soude la couture et échange les groupes
    de sommets gauche/droite (`.l` / `.r`) : la moitié reflétée suit les bons os. Appliqué avant le squelette.
    """
    mod = obj.modifiers.new('symetrie', 'MIRROR')
    mod.use_axis = (True, False, False)
    mod.use_bisect_axis = (True, False, False)
    mod.use_bisect_flip_axis = (keep == '-', False, False)
    mod.use_mirror_vertex_groups = True
    mod.use_clip = True
    mod.use_mirror_merge = True
    mod.merge_threshold = 0.002
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod.name)


def attach(obj, arm, bone_name):
    """Accroche `obj` (placé en coordonnées monde, squelette au repos) à un os, sans le déplacer."""
    bone = arm.data.bones[bone_name]
    tail = arm.matrix_world @ bone.matrix_local @ Matrix.Translation((0, bone.length, 0))
    obj.parent = arm
    obj.parent_type = 'BONE'
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = tail.inverted()


def bounds(objs):
    pts = [o.matrix_world @ V(c) for o in objs for c in o.bound_box]
    lo = V((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = V((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def build(action, frame):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    K.setup_render()
    K.studio()
    bpy.ops.import_scene.gltf(filepath=SOURCE)
    for name in DROP:
        obj = bpy.data.objects.get(name)
        if obj:
            bpy.data.objects.remove(obj, do_unlink=True)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    recolor(bpy.data.images['rogue_texture'])
    short_hair(bpy.data.objects['Rogue_Head'])
    drop_cell(bpy.data.objects['Rogue_Head'], EARRING_CELL)
    for name, keep in MIRROR.items():
        mirror_half(bpy.data.objects[name], keep)

    # Au repos pour placer les accessoires.
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    head_lo, head_hi = bounds([bpy.data.objects['Rogue_Head']])
    head_c = (head_lo + head_hi) / 2
    size = head_hi - head_lo
    leaf_mat = mat_flat_leaf('feuille', '#b9e36a', '#3f8a2a', '#e2f5a8')
    autumn = mat_flat_leaf('feuille_automne', '#ffd06a', '#d0561c', '#ffe7b0')

    # Feuille-chapeau : posée sur le haut du crâne, pétiole à l'arrière (+Y), pointe relevée au-dessus du front (-Y).
    # Le centre plat de la feuille passe juste au-dessus du sommet des cheveux (sinon le crâne la perce).
    hat = hat_leaf('chapeau', size.y * 1.45, size.x * 0.68, size.x * 0.34, mat_hat_leaf(), size.z * 0.025)
    hat.location = (head_c.x, head_hi.y + size.y * 0.08, head_hi.z + size.z * 0.012)
    hat.rotation_euler = (0, 0, rad(-90))  # symétrique : aucun roulis (une rotation en X la faisait pencher d’un côté)
    bpy.context.view_layer.update()
    attach(hat, arm, 'head')
    stem = K.tube('petiole', [V((0, 0, 0)), V((0, 0.06, 0.02)), V((0, 0.09, 0.08)), V((0, 0.06, 0.12))],
                  [0.03, 0.026, 0.02, 0.012], leaf_mat)
    stem.location = (head_c.x, head_hi.y + size.y * 0.08, head_hi.z + size.z * 0.012 - size.y * 1.45 * 0.16)
    stem.scale = (size.x, size.x, size.x)
    bpy.context.view_layer.update()
    attach(stem, arm, 'head')

    # Collerette de feuilles d'automne au bas du cou, rayonnant vers l'extérieur.
    neck_z = head_lo.z + size.z * 0.06
    for k in range(9):
        a = 2 * math.pi * k / 9
        lf = K.leaf(f'collerette{k}', size.x * 0.32, size.x * 0.11, autumn, None, cup=0.4, curl=-0.2, nu=12, nv=6,
                    thickness=0.01)
        lf.location = (head_c.x + math.cos(a) * size.x * 0.22, head_c.y + math.sin(a) * size.y * 0.22, neck_z)
        lf.rotation_euler = (0, rad(35), a)
        bpy.context.view_layer.update()
        attach(lf, arm, 'chest')

    # La pose : une image d'une animation du pack.
    arm.data.pose_position = 'POSE'
    arm.animation_data_create()
    arm.animation_data.action = bpy.data.actions[action]
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'cyclo']
    return bounds(meshes)


SHOTS = [
    # (fichier, animation, image, azimut de la caméra en degrés, hauteur relative, focale)
    ('brin-repos', 'Idle', 10, -32, 0.55, 55),
    ('brin-course', 'Running_A', 6, -40, 0.5, 50),
    ('brin-saut', 'Jump_Full_Short', 14, -25, 0.5, 50),
    ('brin-victoire', 'Cheer', 22, -15, 0.55, 55),
    ('brin-face', 'Idle', 0, 0, 0.55, 55),
    ('brin-profil', 'Idle', 0, -90, 0.55, 55),
    ('brin-dos', 'Idle', 0, 160, 0.55, 55),
]


def render(name, action, frame, azimuth, height, lens):
    lo, hi = build(action, frame)
    centre = (lo + hi) / 2
    tall = hi.z - lo.z
    # Distance fixe à l'intérieur du cyclorama (rayon 6) ; la focale cadre le personnage entier avec de l'air autour.
    distance = 4.6
    lens = lens * distance / (tall * 2.35)
    a = rad(azimuth - 90)  # 0° : face au personnage, qui regarde vers -Y
    cam = (centre.x + math.cos(a) * distance, centre.y + math.sin(a) * distance, lo.z + tall * height + tall * 0.1)
    K.light('cle', (centre.x - tall * 1.2, centre.y - tall * 1.4, tall * 1.6), centre, 320 * tall ** 2 / 4, tall,
            (1.0, 0.94, 0.86))
    K.light('debouchage', (centre.x + tall * 1.4, centre.y - tall * 1.2, tall * 0.7), centre, 110 * tall ** 2 / 4,
            tall * 1.5, (0.8, 0.88, 1.0))
    K.light('contre', (centre.x + tall * 0.6, centre.y + tall * 1.6, tall * 1.4), centre, 420 * tall ** 2 / 4,
            tall * 0.8, (1.0, 0.9, 0.78))
    K.camera(cam, (centre.x, centre.y, lo.z + tall * 0.5), lens)
    os.makedirs(OUT, exist_ok=True)
    bpy.context.scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendu', name, flush=True)


if __name__ == '__main__':
    only = os.environ.get('BRIN_SHOT')
    for shot in SHOTS:
        if only and shot[0] != only:
            continue
        render(*shot)
