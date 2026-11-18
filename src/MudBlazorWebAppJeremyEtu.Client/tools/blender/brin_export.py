"""Exporte Brin pour le jeu (Echo v2, étape 3) : le personnage validé à l'étape 1, avec toutes ses animations.

Reprend la construction de brin_kaykit.py (voleur KayKit CC0 recoloré, cheveux courts, sans boucles d'oreilles,
feuille-chapeau et collerette accrochées aux os), retire le studio, peint les matières procédurales des feuilles en
textures (le format glTF ne transporte pas les nœuds de Blender) et écrit un GLB avec les 76 animations du pack.

Lancer :  tools/blender/run.sh tools/blender/brin_export.py
Sortie :  wwwroot/models/echo2/brin.glb
"""
import bpy
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import brin_kaykit as B  # noqa: E402
import brin_maquette as K  # noqa: E402

OUT = os.path.join(K.REPO, 'src', 'MudBlazorWebAppJeremyEtu.Client', 'wwwroot', 'models', 'echo2', 'brin.glb')
SIZE = 256


def srgb(linear):
    linear = np.clip(linear, 0, 1)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - 0.055)


def ramp(x, stops):
    """Rampe de couleurs (linéaire), comme le nœud ColorRamp de Blender."""
    x = np.clip(x, stops[0][0], stops[-1][0])
    out = np.zeros(x.shape + (3,))
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        inside = (x >= p0) & (x <= p1)
        t = ((x - p0) / max(1e-6, p1 - p0))[..., None]
        out = np.where(inside[..., None], np.array(c0[:3]) * (1 - t) + np.array(c1[:3]) * t, out)
    return out


def leaf_texture(name, kind):
    """Peint la texture d'une feuille avec les formules de ses matières (brin_kaykit.mat_hat_leaf / mat_flat_leaf)."""
    v, u = np.meshgrid((np.arange(SIZE) + 0.5) / SIZE, (np.arange(SIZE) + 0.5) / SIZE, indexing='ij')
    if kind == 'chapeau':
        across = np.abs(v - 0.5) * 2
        rib = np.clip(1 - across / 0.05, 0, 1)
        f = np.mod((u - across * 0.32) * 6.5, 1.0)
        side = np.clip(1 - np.minimum(f, 1 - f) / 0.045, 0, 1) * np.clip(0.85 - across, 0, 1)
        veins = np.maximum(rib, side * 0.8)
        body = ramp(u * 0.35 + across * 0.55, [(0.05, K.rgb('#9fd456')), (0.55, K.rgb('#5fa83a')), (0.95, K.rgb('#2f6e24'))])
        vein, amount = np.array(K.rgb('#d9f29a')[:3]), veins * 0.75
    else:
        light, dark, vein_hex = {'feuille': ('#b9e36a', '#3f8a2a', '#e2f5a8'),
                                 'feuille_automne': ('#ffd06a', '#d0561c', '#ffe7b0')}[kind]
        across = np.abs(v - 0.5)
        amount = np.clip(1 - across / 0.035, 0, 1)
        body = ramp(u * 0.55 + across * 0.8, [(0.1, K.rgb(light)), (0.9, K.rgb(dark))])
        vein = np.array(K.rgb(vein_hex)[:3])
    colour = srgb(body * (1 - amount[..., None]) + vein * amount[..., None])
    image = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    pixels = np.concatenate([colour, np.ones(colour.shape[:2] + (1,))], axis=-1).astype(np.float32)
    image.pixels[:] = pixels.ravel()
    image.update()
    image.pack()
    return image


def simplify_leaf_material(material_name, kind):
    """Remplace la matière procédurale par une matière simple qui porte la texture peinte (exportable en glTF)."""
    mat = bpy.data.materials[material_name]
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    principled = nt.nodes.new('ShaderNodeBsdfPrincipled')
    principled.inputs['Roughness'].default_value = 0.55
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = leaf_texture(f'{material_name}_tex', kind)
    nt.links.new(tex.outputs['Color'], principled.inputs['Base Color'])
    nt.links.new(principled.outputs[0], out.inputs[0])
    mat.use_backface_culling = False


def main():
    B.build('Idle', 0)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    arm.data.pose_position = 'REST'
    arm.animation_data.action = None
    bpy.context.view_layer.update()

    # Les feuilles : textures peintes avec les formules de leurs matières.
    for material_name in ('feuille_chapeau', 'feuille_automne', 'feuille'):
        simplify_leaf_material(material_name, 'chapeau' if material_name == 'feuille_chapeau' else material_name)

    # Le studio (cyclorama, lumières, caméra) n'a rien à faire dans le jeu.
    for obj in list(bpy.data.objects):
        if obj.type in {'LIGHT', 'CAMERA'} or obj.name == 'cyclo':
            bpy.data.objects.remove(obj, do_unlink=True)

    arm.data.pose_position = 'POSE'
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_force_sampling=True,
        export_yup=True,
    )
    print('exporté', OUT, os.path.getsize(OUT) // 1024, 'Ko', flush=True)


if __name__ == '__main__':
    main()
