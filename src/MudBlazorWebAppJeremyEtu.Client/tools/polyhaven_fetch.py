"""Télécharge les ressources CC0 de Poly Haven utilisées par le Bois des Sources (Echo v2).

Lancer :  python3 -I tools/polyhaven_fetch.py
Sortie :  wwwroot/assets/echo2/polyhaven/{hdri,textures,models}/ ; liste et licence dans SOURCE.md.
Licence : CC0 (domaine public), https://polyhaven.com/license.
"""

import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'wwwroot', 'assets', 'echo2', 'polyhaven')
API = 'https://api.polyhaven.com/files/'
AGENT = {'User-Agent': 'echo2-asset-fetch/1.0'}

HDRI = ('kloofendal_48d_partly_cloudy_puresky', '2k')
TEXTURES = ['leafy_grass', 'forest_ground_04', 'brown_mud_rocks_01', 'cliff_side', 'mossy_rock', 'bark_brown_02']
MODELS = [
    'rock_moss_set_01',
    'rock_moss_set_02',
    'fern_02',
    'tree_stump_01',
    'shrub_03',
    'nettle_plant',
    'weed_plant_02',
    'shrub_sorrel_01',
    'dry_branches_medium_01',
    'rock_07',
    'rock_face_01',
]
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'Rough': 'rough'}


def get_json(asset):
    with urllib.request.urlopen(urllib.request.Request(API + asset, headers=AGENT)) as r:
        return json.load(r)


def download(url, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        return os.path.getsize(path)
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT)) as r, open(path, 'wb') as f:
        f.write(r.read())
    return os.path.getsize(path)


def main():
    total = 0
    name, res = HDRI
    files = get_json(name)
    total += download(files['hdri'][res]['hdr']['url'], os.path.join(OUT, 'hdri', f'{name}_{res}.hdr'))
    for t in TEXTURES:
        files = get_json(t)
        for key, short in MAPS.items():
            entry = files[key]['1k']['jpg']
            total += download(entry['url'], os.path.join(OUT, 'textures', t, f'{short}.jpg'))
    for m in MODELS:
        gltf = get_json(m)['gltf']['1k']['gltf']
        folder = os.path.join(OUT, 'models', m)
        total += download(gltf['url'], os.path.join(folder, f'{m}.gltf'))
        for rel, entry in gltf['include'].items():
            total += download(entry['url'], os.path.join(folder, rel))
    with open(os.path.join(OUT, 'SOURCE.md'), 'w', encoding='utf-8') as f:
        f.write('# Ressources Poly Haven (CC0)\n\n')
        f.write('Toutes ces ressources viennent de https://polyhaven.com, sous licence CC0 (domaine public).\n')
        f.write('Récupérées par `tools/polyhaven_fetch.py`.\n\n')
        f.write(f'- Ciel : {name} ({res})\n')
        f.writelines(f'- Texture : {t} (1k : couleur, normales OpenGL, rugosité)\n' for t in TEXTURES)
        f.writelines(f'- Modèle : {m} (glTF, textures 1k)\n' for m in MODELS)
    print(f'{total / 1e6:.1f} Mo dans {os.path.normpath(OUT)}')


if __name__ == '__main__':
    sys.exit(main())
