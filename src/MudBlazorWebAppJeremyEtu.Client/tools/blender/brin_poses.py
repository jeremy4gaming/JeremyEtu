"""Planche de poses de Brin : une image par (animation, instant), pour choisir les poses de chaque action du jeu.

Lancer :  tools/blender/run.sh tools/blender/brin_poses.py
Sortie :  docs/echo/personnage/brin/poses.png (grille numérotée dans l'ordre de POSES)
"""
import bpy
import math
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import brin_kaykit as B  # noqa: E402
import brin_maquette as K  # noqa: E402

OUT = os.path.join(K.REPO, 'docs', 'echo', 'personnage', 'brin', 'poses.png')
TILE = 260
COLUMNS = 6
POSES = [
    ('Unarmed_Idle', 0.3), ('Walking_A', 0.25), ('Running_A', 0.25), ('Running_B', 0.25),
    ('Dodge_Backward', 0.5), ('Dodge_Forward', 0.5),
    ('PickUp', 0.3), ('PickUp', 0.45), ('Sit_Floor_Down', 0.4), ('Block', 0.5), ('Blocking', 0.5), ('Hit_A', 0.4),
    ('Jump_Start', 0.6), ('Jump_Idle', 0.5), ('Jump_Land', 0.3), ('Jump_Full_Long', 0.5), ('Spellcast_Raise', 0.9),
    ('Cheer', 0.25), ('Cheer', 0.5), ('Spellcasting', 0.5), ('Interact', 0.5), ('Throw', 0.4),
    ('Unarmed_Melee_Attack_Punch_A', 0.4), ('Unarmed_Melee_Attack_Kick', 0.45), ('Lie_Pose', 0.0), ('Lie_StandUp', 0.6),
    ('Death_B', 0.3), ('Use_Item', 0.5), ('Walking_C', 0.3), ('2H_Melee_Attack_Spin', 0.3),
]


def main():
    B.build('Idle', 0)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = scene.render.resolution_y = TILE
    scene.render.film_transparent = False
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    K.light('cle', (-2.4, -3.0, 3.2), (0, 0, 1.0), 900, 2.0, (1.0, 0.94, 0.86))
    K.light('debouchage', (2.6, -2.4, 1.4), (0, 0, 1.0), 300, 3.0, (0.8, 0.88, 1.0))
    a = math.radians(-35 - 90)
    K.camera((math.cos(a) * 4.6, math.sin(a) * 4.6, 1.5), (0, 0, 1.05), 40)  # dans le cyclorama (rayon 6)
    tmp = os.path.join(os.path.dirname(OUT), '_poses')
    os.makedirs(tmp, exist_ok=True)
    tiles = []
    for k, (action, t) in enumerate(POSES):
        act = bpy.data.actions[action]
        arm.animation_data.action = act
        start, end = act.frame_range
        scene.frame_set(int(round(start + (end - start) * t)))
        path = os.path.join(tmp, f'{k:02d}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        tiles.append(np.array(img.pixels[:], dtype=np.float32).reshape(TILE, TILE, 4))
        bpy.data.images.remove(img)
        os.remove(path)
        print('pose', k, action, t, flush=True)
    os.rmdir(tmp)
    rows = math.ceil(len(tiles) / COLUMNS)
    sheet = np.ones((rows * TILE, COLUMNS * TILE, 4), dtype=np.float32)
    for k, tile in enumerate(tiles):
        r, c = divmod(k, COLUMNS)
        y0 = (rows - 1 - r) * TILE  # Blender range les lignes depuis le bas
        sheet[y0:y0 + TILE, c * TILE:(c + 1) * TILE] = tile
    out = bpy.data.images.new('poses', COLUMNS * TILE, rows * TILE, alpha=True)
    out.pixels[:] = sheet.ravel()
    out.filepath_raw = OUT
    out.file_format = 'PNG'
    out.save()
    print('planche', OUT, flush=True)


if __name__ == '__main__':
    main()
