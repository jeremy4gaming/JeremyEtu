"""Self-test of the kit: a tiny rigged, painted, animated character exported to a scratch folder."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import kit
from kit import *

reset()
kit.OUT = os.environ.get('SELFTEST_OUT', kit.OUT)
body_mat = material('Body', '#ffd27a', 0.55, vertex_colors=True)
body = sphere('Body', (0, 0, 0.75), (0.42, 0.38, 0.5), body_mat)
head = sphere('Head', (0, 0, 1.45), (0.4, 0.38, 0.38), material('Face', '#fff1cf', 0.4, vertex_colors=True))
arm = tube('Arm', [(0, 0.4, 1.0), (0.1, 0.5, 0.7), (0.3, 0.5, 0.5)], 0.07, mat=body_mat)
leg_l = tube('LegL', [(0, 0.15, 0.4), (0, 0.15, 0.2), (0.1, 0.15, 0.05)], 0.09, mat=body_mat)
leg_r = tube('LegR', [(0, -0.15, 0.4), (0, -0.15, 0.2), (0.1, -0.15, 0.05)], 0.09, mat=body_mat)
parts = [body, head, arm, leg_l, leg_r]
for p in parts:
    apply_modifiers(p)
paint(body, '#ffd27a', top='#fff0b0', bottom='#b07a30')
paint(head, '#fff1cf', top='#ffffff', bottom='#d9c58f')
for p in (arm, leg_l, leg_r):
    paint(p, '#e6b45c', top='#f7d58a', bottom='#9a6a2c')
bake_ao(parts, rays=10, distance=0.4, strength=0.6)
armature = rig('Rig', [
    ('root', (0, 0, 0), (0, 0, 0.3), None),
    ('spine', (0, 0, 0.3), (0, 0, 1.1), 'root'),
    ('head', (0, 0, 1.1), (0, 0, 1.85), 'spine'),
    ('armL', (0, 0.4, 1.0), (0.3, 0.5, 0.5), 'spine'),
    ('legL', (0, 0.15, 0.4), (0.1, 0.15, 0.05), 'root'),
    ('legR', (0, -0.15, 0.4), (0.1, -0.15, 0.05), 'root'),
])
skin(parts, armature)
action(armature, 'Idle', {1: {}, 20: {'spine': {'rot': (0, 0.03, 0)}, 'head': {'rot': (0, -0.05, 0)}}, 40: {}})
action(armature, 'Run', {1: {'legL': {'rot': (0, -0.8, 0)}, 'legR': {'rot': (0, 0.8, 0)}}, 8: {'legL': {'rot': (0, 0.8, 0)}, 'legR': {'rot': (0, -0.8, 0)}}, 15: {'legL': {'rot': (0, -0.8, 0)}, 'legR': {'rot': (0, 0.8, 0)}}})
print('TRIS', stats(parts))
export_glb('_selftest.glb', parts + [armature])
