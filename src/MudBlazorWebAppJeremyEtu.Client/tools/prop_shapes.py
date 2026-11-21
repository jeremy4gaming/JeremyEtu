"""Écrit Scripts/echo2/PropShapeTable.ts : la boîte (min, max) de chaque pièce des modèles Poly Haven du décor.

Lancer :  python3 -I tools/prop_shapes.py   (après `node tools/echo2_assets.ts models --core`, qui met les sources
glTF en cache dans .cache/echo2-assets/models/<id>/1k/ ; la bibliothèque garde le même ordre de pièces dans ses LOD)
Les pièces sont dans l'ordre où GLTFLoader les rencontre (nœuds de la scène en profondeur, puis primitives) : c'est
l'ordre de `loadPieces` dans Props.ts. La collision du décor (Woodland.ts) lit cette table sans Three.js.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, '..', '.cache', 'echo2-assets', 'models')
# Les modèles semés dans le Bois des Sources (`core` dans Scripts/echo2/AssetCatalog.ts).
CORE = ['dry_branches_medium_01', 'fern_02', 'nettle_plant', 'rock_07', 'rock_face_01', 'rock_moss_set_01',
        'rock_moss_set_02', 'shrub_03', 'shrub_sorrel_01', 'weed_plant_02']
OUT = os.path.join(HERE, '..', 'Scripts', 'echo2', 'PropShapeTable.ts')


def pieces(path):
    with open(path, encoding='utf-8') as f:
        g = json.load(f)
    out = []

    def visit(i):
        node = g['nodes'][i]
        if 'mesh' in node:
            for p in g['meshes'][node['mesh']]['primitives']:
                acc = g['accessors'][p['attributes']['POSITION']]
                out.append([round(v, 3) for v in acc['min'] + acc['max']])
        for c in node.get('children', []):
            visit(c)

    for i in g['scenes'][g.get('scene', 0)]['nodes']:
        visit(i)
    return out


def main():
    names = sorted(CORE)
    lines = [
        '// Écrit par tools/prop_shapes.py : ne pas modifier à la main.',
        '// Boîte de chaque pièce des modèles Poly Haven du décor : [xmin, ymin, zmin, xmax, ymax, zmax], unités du modèle.',
        '',
        'export const PROP_SHAPES: Record<string, readonly (readonly number[])[]> = {',
    ]
    for n in names:
        lines.append(f'    {n}: [')
        lines.extend(f'        [{", ".join(str(v) for v in b)}],' for b in pieces(os.path.join(MODELS, n, '1k', f'{n}.gltf')))
        lines.append('    ],')
    lines.append('};')
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    print(f'{len(names)} modèles dans {os.path.normpath(OUT)}')


if __name__ == '__main__':
    sys.exit(main())
