"""Echos mechanism kit: the pieces that used to be boxes and cones in the game code.

    tools/blender/run.sh tools/blender/mechs.py            -> wwwroot/models/echo/mechs.glb
    tools/blender/run.sh tools/blender/mechs.py -- preview -> also renders tools/blender/_preview/mechs_*.png

Nodes (origin on the ground at the centre of the piece, game axes: +X right, +Y up, +Z toward the camera):
  BrambleGate   6 m tall arena gate of thorny vines (children: _Body, _Seal = the glowing seal, toggled by the game)
  BrambleWall   4 m tall slice of the chase wall of the gardens: thorns point to +X, ember tips (_Tips)
  WaveWall      4 m tall slice of the chase wall of the tides: a wall of water with curling foam fingers (_Foam)
  StormWall     4 m tall slice of the chase wall of the storm: violet thunderhead with lightning veins (_Bolt)
  ForgeNozzle   copper forge nozzle with a pressure gauge, 1.2 m wide
  StormRod      crystal lightning rod on a stone plinth, 1.2 m wide
  ClimbMark     a small glowing rune that marks a wall that can be run up
  PipeTile      2 m of copper pipe, walking surface at z = 0 (a low tunnel roof of the tides)
  GlassTile     2 m of glass slab in a metal frame, walking surface at z = 0 (a low roof of the storm)
Everything is deterministic (fixed seeds), stylised with vertex colours and baked ambient occlusion, no textures.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import bpy, Vector  # noqa: F401

rad = math.radians
OBJECTS = []


# Low-poly defaults: the walls are repeated up the screen, so every slice has a small budget.
def sphere(name, **kw):
    kw.setdefault('subdiv', 0)
    kw.setdefault('segments', 14)
    kw.setdefault('rings', 10)
    return kit.sphere(name, **kw)


def tube(name, points, **kw):
    kw['resolution'] = min(kw.get('resolution', 4), 4)
    kw.setdefault('curve_res', 4)
    return kit.tube(name, points, **kw)


def cylinder(name, **kw):
    kw.setdefault('subdiv', 0)
    kw.setdefault('vertices', 20)
    return kit.cylinder(name, **kw)


def cone(name, **kw):
    kw.setdefault('subdiv', 0)
    return kit.cone(name, **kw)


def box(name, **kw):
    kw.setdefault('subdiv', 0)
    return kit.box(name, **kw)


def mats():
    return {
        'vine': kit.material('mech_vine', rough=0.85, vertex_colors=True),
        'copper': kit.material('mech_copper', rough=0.38, metal=0.75, vertex_colors=True),
        'stone': kit.material('mech_stone', rough=0.9, vertex_colors=True),
        'water': kit.material('mech_water', rough=0.25, vertex_colors=True),
        'foam': kit.material('mech_foam', rough=0.5, vertex_colors=True, emissive='#9fe9f0', emissive_strength=0.25),
        'cloud': kit.material('mech_cloud', rough=0.95, vertex_colors=True),
        'glow_gold': kit.material('mech_glow_gold', '#ffd678', rough=0.4, emissive='#ffb43c', emissive_strength=3.0),
        'glow_ember': kit.material('mech_glow_ember', '#ff9a4a', rough=0.4, emissive='#ff6a28', emissive_strength=3.5),
        'glow_bolt': kit.material('mech_glow_bolt', '#bff3ff', rough=0.3, emissive='#7fd8ff', emissive_strength=5.0),
        'glow_crystal': kit.material('mech_glow_crystal', '#8ff0ff', rough=0.2, emissive='#4fd0ff', emissive_strength=2.5),
    }


def empty(name):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    return obj


def adopt(parent, objs, name):
    """Join the parts of one material into one mesh and hang it under the prop's empty."""
    obj = kit.join(objs, name) if len(objs) > 1 else kit.apply_modifiers(objs[0])
    obj.name = name
    obj.parent = parent
    OBJECTS.append(obj)
    return obj


def ao(objs, **kw):
    kit.bake_ao(objs, rays=kw.pop('rays', 24), distance=kw.pop('distance', 0.4), strength=kw.pop('strength', 0.55), **kw)


# ------------------------------------------------------------------------------------------------ gate
def bramble_gate(m):
    rnd = random.Random(11)
    root = empty('BrambleGate')
    parts, thorns = [], []
    for i in range(7):
        x0 = -0.42 + i * 0.14
        phase = rnd.random() * 6.28
        pts = [(x0 + math.sin(phase + z * 1.1) * 0.07, -0.05 + math.cos(phase + z * 0.9) * 0.05, z) for z in (0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0)]
        vine = tube('gv%d' % i, pts, radius=0.055 + rnd.random() * 0.02, taper=(1.25, 0.8), mat=m['vine'], resolution=5)
        kit.paint(vine, base='#3a2c24', top='#4d5a2c', bottom='#241a1c', axis=2)
        parts.append(vine)
        for k in range(10):
            z = 0.25 + k * 0.58 + rnd.random() * 0.2
            side = -1 if (k + i) % 2 else 1
            px = x0 + math.sin(phase + z * 1.1) * 0.07
            th = cone('gt', loc=(px + side * 0.09, -0.05 + (rnd.random() - 0.5) * 0.16, z), r1=0.045, r2=0.0, depth=0.26 + rnd.random() * 0.14,
                          mat=m['vine'], subdiv=0, vertices=6, rot=(rad(rnd.choice((-35, 0, 35))), rad(90 * side), 0))
            kit.paint(th, base='#2a2024', top='#6b4a30')
            thorns.append(th)
    for z in (0.45, 3.0, 5.55):
        pts = [(-0.55 + j * 0.275, -0.05 + math.sin(j * 1.7 + z) * 0.09, z + math.cos(j * 2.1) * 0.08) for j in range(5)]
        band = tube('gb', pts, radius=0.075, mat=m['vine'], resolution=5)
        kit.paint(band, base='#33261f', top='#4a3a2c')
        parts.append(band)
    body = adopt(root, parts + thorns, 'BrambleGate_Body')
    ao([body])
    seal = sphere('seal', loc=(0, -0.2, 3.0), scale=(0.2, 0.1, 0.3), mat=m['glow_gold'], subdiv=1)
    ring = tube('ring', [(math.cos(a) * 0.3, -0.18, 3.0 + math.sin(a) * 0.42) for a in [i * 0.9 for i in range(8)]] + [(0.3, -0.18, 3.0)], radius=0.03, mat=m['glow_gold'], resolution=4)
    adopt(root, [seal, ring], 'BrambleGate_Seal')
    return root


# ------------------------------------------------------------------------------------------------ chase walls
def bramble_wall(m):
    rnd = random.Random(23)
    root = empty('BrambleWall')
    vines, tips = [], []
    for i in range(11):
        x0 = -2.4 + (i % 4) * 0.7 + rnd.random() * 0.2
        y0 = -0.6 + (i % 3) * 0.55
        phase = rnd.random() * 6.28
        pts = [(x0 + math.sin(phase + z * 1.3) * 0.25, y0 + math.cos(phase + z) * 0.2, z) for z in (-0.2, 1.0, 2.0, 3.0, 4.2)]
        v = tube('wv%d' % i, pts, radius=0.17 + rnd.random() * 0.07, taper=(1.0, 1.0), mat=m['vine'], resolution=6)
        kit.paint(v, base='#241a2c', top='#34243a', bottom='#150f1c', axis=0)
        vines.append(v)
    for row in range(14):
        z = 0.1 + row * 0.29
        for k in range(2):
            ln = 0.9 + rnd.random() * 0.7
            x = -0.5 + k * 0.45 + rnd.random() * 0.2
            y = -0.55 + rnd.random() * 0.9
            sp = cone('ws', loc=(x + ln * 0.5, y, z), r1=0.17, r2=0.0, depth=ln, mat=m['vine'], subdiv=0, vertices=7,
                          rot=(0, rad(90), rad((rnd.random() - 0.5) * 20)))
            kit.paint(sp, base='#1d1626', top='#2c2038', axis=0)
            vines.append(sp)
            tip = cone('wt', loc=(x + ln + 0.05, y, z), r1=0.07, r2=0.0, depth=0.28, mat=m['glow_ember'], subdiv=0, vertices=6, rot=(0, rad(90), 0))
            tips.append(tip)
    body = adopt(root, vines, 'BrambleWall_Body')
    ao([body], distance=0.5)
    adopt(root, tips, 'BrambleWall_Tips')
    return root


def wave_wall(m):
    rnd = random.Random(31)
    root = empty('WaveWall')
    water, foam = [], []
    for i, z in enumerate((0.5, 1.45, 2.4, 3.35)):
        blob = sphere('wb%d' % i, loc=(-1.7, -0.1 + (i % 2) * 0.15, z), scale=(2.2, 1.1, 0.78), mat=m['water'])
        kit.paint(blob, base='#1d8aa0', top='#43cfd0', bottom='#0e5a70', axis=0)
        water.append(blob)
    for i in range(4):
        z = 0.15 + i * 1.0
        swell = sphere('ws%d' % i, loc=(-0.2, -0.05, z + 0.55), scale=(0.9, 0.7, 0.55), mat=m['water'])
        kit.paint(swell, base='#35bcc9', top='#7fe6e0', bottom='#1d8aa0', axis=2)
        water.append(swell)
    for i in range(11):
        z = 0.2 + i * 0.35 + rnd.random() * 0.1
        ln = 0.55 + rnd.random() * 0.5
        finger = sphere('wf%d' % i, loc=(0.35 + ln * 0.4, -0.1 + (rnd.random() - 0.5) * 0.4, z), scale=(ln, 0.2 + rnd.random() * 0.08, 0.17), mat=m['foam'], segments=10, rings=6,
                            rot=(0, 0, rad((rnd.random() - 0.5) * 24)))
        kit.paint(finger, base='#eefcff', top='#ffffff', bottom='#bfeaf2', axis=0)
        foam.append(finger)
    for i in range(18):
        b = sphere('wbub%d' % i, loc=(-1.9 + rnd.random() * 2.1, -1.0 - rnd.random() * 0.25, 0.1 + rnd.random() * 3.8), scale=(0.07 + rnd.random() * 0.09,) * 3, mat=m['foam'], segments=8, rings=6)
        kit.paint(b, base='#f3fdff')
        foam.append(b)
    body = adopt(root, water, 'WaveWall_Body')
    ao([body], distance=0.5)
    adopt(root, foam, 'WaveWall_Foam')
    return root


def storm_wall(m):
    rnd = random.Random(43)
    root = empty('StormWall')
    cloud, bolts = [], []
    for i in range(13):
        z = 0.2 + (i % 5) * 0.8 + rnd.random() * 0.3
        x = -2.2 + (i // 5) * 0.9 + rnd.random() * 0.4
        lump = sphere('sc%d' % i, loc=(x, -0.3 + rnd.random() * 0.6, z), scale=(1.0 + rnd.random() * 0.5, 0.8 + rnd.random() * 0.3, 0.7 + rnd.random() * 0.3), mat=m['cloud'])
        kit.paint(lump, base='#2a1a52', top='#6a46b4', bottom='#150c30', axis=0)
        cloud.append(lump)
    for i in range(5):
        z0 = 0.4 + i * 0.85
        pts = [(-1.2 + rnd.random() * 0.3, -1.05, z0), (-0.7, -1.1, z0 + 0.25), (-0.95, -1.1, z0 + 0.5), (-0.3, -1.1, z0 + 0.7)]
        bolt = tube('sb%d' % i, pts, radius=0.035, mat=m['glow_bolt'], resolution=4)
        bolts.append(bolt)
    body = adopt(root, cloud, 'StormWall_Body')
    ao([body], distance=0.6)
    adopt(root, bolts, 'StormWall_Bolt')
    return root


# ------------------------------------------------------------------------------------------------ jets and marks
def forge_nozzle(m):
    root = empty('ForgeNozzle')
    parts = []
    base = cylinder('fn_base', loc=(0, 0, 0.09), r=0.56, depth=0.18, mat=m['copper'], vertices=24)
    kit.paint(base, base='#9a6232', top='#c98a52', bottom='#6e4220')
    neck = cylinder('fn_neck', loc=(0, 0, 0.3), r=0.3, depth=0.3, mat=m['copper'], vertices=24)
    kit.paint(neck, base='#b87333', top='#e0a068', bottom='#8a5a33')
    rim = cylinder('fn_rim', loc=(0, 0, 0.47), r=0.36, depth=0.07, mat=m['copper'], vertices=24)
    kit.paint(rim, base='#d99a5c', top='#f0bc84')
    parts += [base, neck, rim]
    for a in range(8):
        r = sphere('fn_rivet', loc=(math.cos(a * 0.785) * 0.46, math.sin(a * 0.785) * 0.46, 0.185), scale=(0.035, 0.035, 0.03), mat=m['copper'], subdiv=1, segments=8, rings=6)
        kit.paint(r, base='#f0c890')
        parts.append(r)
    pipe = tube('fn_pipe', [(0, 0.28, 0.2), (0, 0.55, 0.25), (0, 0.8, 0.6)], radius=0.1, mat=m['copper'], resolution=8)
    kit.paint(pipe, base='#8a5a33', top='#b87333')
    gauge = cylinder('fn_gauge', loc=(0.25, -0.34, 0.27), r=0.13, depth=0.05, mat=m['copper'], vertices=20, rot=(rad(90), 0, 0))
    kit.paint(gauge, base='#f6ecd2')
    needle = box('fn_needle', loc=(0.25, -0.375, 0.29), size=(0.015, 0.01, 0.09), mat=m['copper'], bevel=0.003, subdiv=0, rot=(0, rad(24), 0))
    kit.paint(needle, base='#2a1a14')
    parts += [pipe, gauge, needle]
    body = adopt(root, parts, 'ForgeNozzle_Body')
    ao([body], distance=0.3)
    glow = cylinder('fn_glow', loc=(0, 0, 0.5), r=0.25, depth=0.03, mat=m['glow_ember'], vertices=20)
    adopt(root, [glow], 'ForgeNozzle_Glow')
    return root


def storm_rod(m):
    root = empty('StormRod')
    parts = []
    plinth = box('sr_plinth', loc=(0, 0, 0.12), size=(1.0, 0.7, 0.24), mat=m['stone'], bevel=0.05, subdiv=1)
    kit.paint(plinth, base='#2a3d6a', top='#4a6196', bottom='#162244')
    step = box('sr_step', loc=(0, 0, 0.3), size=(0.6, 0.45, 0.14), mat=m['stone'], bevel=0.04, subdiv=1)
    kit.paint(step, base='#344b7e', top='#5670aa')
    parts += [plinth, step]
    for side in (-1, 1):
        fin = cone('sr_fin', loc=(side * 0.2, 0, 0.55), r1=0.1, r2=0.0, depth=0.5, mat=m['stone'], subdiv=1, vertices=6, rot=(0, rad(side * 14), 0))
        kit.paint(fin, base='#3a5288', top='#7a98d0')
        parts.append(fin)
    body = adopt(root, parts, 'StormRod_Body')
    ao([body], distance=0.3)
    crystal = sphere('sr_crystal', loc=(0, 0, 0.98), scale=(0.15, 0.15, 0.4), mat=m['glow_crystal'], segments=6, rings=4)
    spire = cone('sr_spire', loc=(0, 0, 0.55), r1=0.1, r2=0.0, depth=0.3, mat=m['glow_crystal'], vertices=6)
    orb = sphere('sr_orb', loc=(0, 0, 0.98), scale=(0.07, 0.07, 0.07), mat=m['glow_bolt'], segments=8, rings=6)
    shards = [sphere('sr_shard%d' % i, loc=(math.cos(i * 2.1) * 0.32, 0.0, 0.85 + i * 0.1), scale=(0.05, 0.05, 0.13), mat=m['glow_crystal'], segments=5, rings=3) for i in range(3)]
    adopt(root, [crystal, spire, orb] + shards, 'StormRod_Crystal')
    return root


def climb_mark(m):
    root = empty('ClimbMark')
    disc = cylinder('cm_disc', loc=(0, 0, 0), r=0.24, depth=0.07, mat=m['stone'], vertices=6, rot=(rad(90), 0, 0))
    kit.paint(disc, base='#2a2438', top='#4a4060')
    ring = tube('cm_ring', [(math.cos(a) * 0.17, -0.05, math.sin(a) * 0.17) for a in [i * 0.7 for i in range(10)]], radius=0.025, mat=m['glow_gold'], resolution=4)
    dot = sphere('cm_dot', loc=(0, -0.06, 0), scale=(0.06, 0.04, 0.06), mat=m['glow_gold'], subdiv=1, segments=10, rings=6)
    adopt(root, [disc], 'ClimbMark_Body')
    adopt(root, [ring, dot], 'ClimbMark_Glow')
    return root


def pipe_tile(m):
    root = empty('PipeTile')
    parts = []
    barrel = cylinder('pt_barrel', loc=(0, 0, -0.3), r=0.3, depth=2.0, mat=m['copper'], vertices=20, rot=(0, rad(90), 0))
    kit.paint(barrel, base='#a86a38', top='#d9a068', bottom='#6e4220', axis=2)
    parts.append(barrel)
    for x in (-0.95, 0.95):
        flange = cylinder('pt_flange', loc=(x, 0, -0.3), r=0.37, depth=0.12, mat=m['copper'], vertices=20, rot=(0, rad(90), 0))
        kit.paint(flange, base='#c98a52', top='#f0bc84', bottom='#7a4c28', axis=2)
        parts.append(flange)
        for a in range(8):
            r = sphere('pt_bolt', loc=(x + (0.07 if x > 0 else -0.07), math.cos(a * 0.785) * 0.33, -0.3 + math.sin(a * 0.785) * 0.33), scale=(0.03, 0.03, 0.03), mat=m['copper'], segments=6, rings=4)
            kit.paint(r, base='#f0c890')
            parts.append(r)
    band = cylinder('pt_band', loc=(0, 0, -0.3), r=0.325, depth=0.16, mat=m['copper'], vertices=20, rot=(0, rad(90), 0))
    kit.paint(band, base='#4aa391', top='#7fd1b8', bottom='#2c6f62', axis=2)
    parts.append(band)
    body = adopt(root, parts, 'PipeTile_Body')
    ao([body], distance=0.25)
    return root


def glass_tile(m):
    root = empty('GlassTile')
    frame = []
    for x in (-0.95, 0.0, 0.95):
        bar = box('gt_bar', loc=(x, 0, -0.3), size=(0.1, 0.62, 0.6), mat=m['stone'], bevel=0.03)
        kit.paint(bar, base='#2a3d6a', top='#5670aa', bottom='#162244', axis=2)
        frame.append(bar)
    for z in (-0.04, -0.56):
        rail = box('gt_rail', loc=(0, 0, z), size=(2.0, 0.62, 0.1), mat=m['stone'], bevel=0.03)
        kit.paint(rail, base='#344b7e', top='#6a86c0')
        frame.append(rail)
    body = adopt(root, frame, 'GlassTile_Frame')
    ao([body], distance=0.25)
    panes = []
    for x in (-0.47, 0.47):
        pane = box('gt_pane', loc=(x, 0, -0.3), size=(0.82, 0.5, 0.42), mat=m['glow_crystal'], bevel=0.04)
        panes.append(pane)
    adopt(root, panes, 'GlassTile_Glass')
    return root


def main():
    kit.reset()
    m = mats()
    roots = [bramble_gate(m), bramble_wall(m), wave_wall(m), storm_wall(m), forge_nozzle(m), storm_rod(m), climb_mark(m), pipe_tile(m), glass_tile(m)]
    for root in roots:
        print('TRIS', root.name, kit.stats(list(root.children)))
    print('TRIS total', kit.stats(OBJECTS))
    kit.export_glb('mechs.glb', roots + OBJECTS, animations=False)
    if 'preview' in sys.argv:
        render_previews(roots)


def render_previews(roots):
    """One angle per prop, flat EEVEE preview for a quick look (not used by the game)."""
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '_preview')
    os.makedirs(out, exist_ok=True)
    scene = bpy.context.scene
    engines = [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in engines else 'BLENDER_EEVEE'
    scene.render.resolution_x, scene.render.resolution_y = 520, 520
    scene.world = bpy.data.worlds.new('w')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.08, 0.1, 0.16, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.rotation_euler = (rad(55), 0, rad(-35))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    dims = {'BrambleGate': (7.0, 3.0), 'BrambleWall': (5.5, 2.0), 'WaveWall': (5.5, 2.0), 'StormWall': (5.5, 2.0), 'ForgeNozzle': (1.8, 0.4), 'StormRod': (1.8, 0.7), 'ClimbMark': (0.8, 0.0), 'PipeTile': (2.4, -0.3), 'GlassTile': (2.4, -0.3)}
    for root in roots:
        size, zc = dims[root.name]
        cam.data.ortho_scale = size
        cam.location = (0, -10, zc)
        cam.rotation_euler = (rad(90), 0, 0)
        for r in roots:
            for child in [r] + list(r.children):
                child.hide_render = r is not root
        scene.render.filepath = os.path.join(out, 'mechs_%s.png' % root.name)
        bpy.ops.render.render(write_still=True)
        print('PREVIEW', scene.render.filepath)


main()
