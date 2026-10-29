#!/usr/bin/env python3
"""Focused sanity checks for the foe GLBs built by foes.py (pure Python, no Blender, no browser).

    python3 tools/blender/foes_check.py

Checks per GLB: exact clip names + durations (30 fps), triangle budget, loops are closed (last key == first key),
no frame-to-frame bone rotation jump above 60 degrees (catches Euler flips), rest-pose size against the collision box,
textured PBR materials with UVs on every primitive, translucent wing material (luciole). Exit code 1 on any failure.
"""
import json
import math
import os
import struct
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'wwwroot', 'models', 'journey-next')
FPS = 30.0

# name -> (tri budget, box (w, h) or None, {clip: (frames, loop)})
# v2 budgets: textured HD meshes (subdivided bmesh + baked PBR atlas, WebP).
SPEC = {
    'ronceur': (18000, (0.88, 1.35), {'Idle': (36, True), 'Walk': (24, True), 'Hurt': (None, False)}),
    'carapace': (18000, (1.0, 1.4), {'Idle': (36, True), 'Walk': (24, True), 'Guard': (None, False), 'Stagger': (24, True)}),
    'tireur': (18000, (0.9, 1.35), {'Idle': (36, True), 'Telegraph': (18, True), 'Fire': (10, False)}),
    'luciole': (18000, (0.8, 0.9), {'Idle': (12, True)}),
    'gardien': (45000, (2.4, 3.1), {'Walk': (36, True), 'Raise': (24, True), 'Slam': (12, False), 'Stun': (30, True), 'Idle': (48, True)}),
    'shots': (6000, None, {'Spin': (20, True), 'Ripple': (24, True)}),
}
POPPERS = {'flash', 'stars', 'glow', 'veins'}
COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load(path):
    data = open(path, 'rb').read()
    jlen = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack('<I', data[off:off + 4])[0]
    return doc, data[off + 8:off + 8 + blen]


def accessor(doc, blob, index):
    acc = doc['accessors'][index]
    view = doc['bufferViews'][acc['bufferView']]
    fmt, size = COMP[acc['componentType']]
    n = NCOMP[acc['type']]
    stride = view.get('byteStride') or size * n
    base = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    return [struct.unpack_from('<' + fmt * n, blob, base + i * stride) for i in range(acc['count'])]


def quat_angle(a, b):
    dot = abs(sum(x * y for x, y in zip(a, b)))
    return math.degrees(2 * math.acos(min(1.0, dot)))


def check(name, budget, box, clips):
    problems = []
    path = os.path.join(OUT, name + '.glb')
    if not os.path.exists(path):
        return ['missing ' + path]
    doc, blob = load(path)
    tris = 0
    lo, hi = [1e9] * 3, [-1e9] * 3
    joint_names = []
    if doc.get('skins'):
        joint_names = [doc['nodes'][j]['name'] for j in doc['skins'][0]['joints']]
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            tris += doc['accessors'][prim['indices']]['count'] // 3
            if 'TEXCOORD_0' not in prim['attributes']:
                problems.append('primitive without TEXCOORD_0 in ' + mesh.get('name', '?'))
            if 'material' not in prim:
                problems.append('primitive without material in ' + mesh.get('name', '?'))
            else:
                mat = doc['materials'][prim['material']]
                pbr = mat.get('pbrMetallicRoughness', {})
                if 'baseColorTexture' not in pbr and 'emissiveTexture' not in mat:
                    problems.append('material without texture: ' + mat.get('name', '?'))
            pos = accessor(doc, blob, prim['attributes']['POSITION'])
            joints = accessor(doc, blob, prim['attributes']['JOINTS_0']) if 'JOINTS_0' in prim['attributes'] else None
            weights = accessor(doc, blob, prim['attributes']['WEIGHTS_0']) if 'WEIGHTS_0' in prim['attributes'] else None
            for i, p in enumerate(pos):
                if joints:
                    best = max(range(4), key=lambda k: weights[i][k])
                    if joint_names[joints[i][best]] in POPPERS:
                        continue  # popper parts are authored at 1/60 size and only grow inside their clips
                for k in range(3):
                    lo[k] = min(lo[k], p[k])
                    hi[k] = max(hi[k], p[k])
    if tris > budget:
        problems.append('triangles %d > %d' % (tris, budget))
    width, height = hi[0] - lo[0], hi[1] - lo[1]  # glTF is Y-up: x = game x, y = height
    if box and (height > box[1] + 0.15 + 1e-3):
        problems.append('height %.2f exceeds box %.2f + 0.15' % (height, box[1]))
    if box and width > box[0] + 0.3:
        problems.append('width %.2f far exceeds box %.2f' % (width, box[0]))
    anims = {a['name']: a for a in doc.get('animations', [])}
    lengths = {}
    for clip, (frames, loop) in clips.items():
        if clip not in anims:
            problems.append('missing clip ' + clip)
            continue
        anim = anims[clip]
        t_end = 0.0
        for ch in anim['channels']:
            samp = anim['samplers'][ch['sampler']]
            times = accessor(doc, blob, samp['input'])
            vals = accessor(doc, blob, samp['output'])
            t_end = max(t_end, times[-1][0])
            if abs(times[0][0]) > 1e-6:
                problems.append('%s starts at t=%.3f' % (clip, times[0][0]))
            if loop and any(abs(a - b) > 1e-3 for a, b in zip(vals[0], vals[-1])):
                problems.append('%s is not closed on channel %s' % (clip, ch['target']))
            if ch['target']['path'] == 'rotation':
                for a, b in zip(vals[:-1], vals[1:]):
                    if quat_angle(a, b) > 60.0 and clip != 'Slam':
                        problems.append('%s rotation jump %.0f deg' % (clip, quat_angle(a, b)))
                        break
        lengths[clip] = t_end
        if frames is not None and abs(t_end * FPS - frames) > 0.01:
            problems.append('%s lasts %.2f frames, expected %d' % (clip, t_end * FPS, frames))
    extra = set(anims) - set(clips)
    if extra:
        problems.append('unexpected clips ' + ', '.join(sorted(extra)))
    if name == 'luciole' and not any(m.get('alphaMode') == 'BLEND' for m in doc['materials']):
        problems.append('luciole has no BLEND wing material')
    print('%-9s tris %5d  size %.2f x %.2f  clips %s' % (name, tris, width, height, ', '.join('%s %.2fs' % (k, v) for k, v in lengths.items())))
    return problems


def main():
    failed = False
    for name, (budget, box, clips) in SPEC.items():
        for p in check(name, budget, box, clips):
            print('  FAIL', name, p)
            failed = True
    print('FOES CHECK', 'FAILED' if failed else 'OK')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
