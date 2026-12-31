"""Build original, self-contained glTF 2.0 assets for Journey (stdlib only).

Run from anywhere: python3 tools/build_journey_assets.py [--sky-only | --scenery-only | --rider-only]
The meshes are authored here, no third-party downloads. A material only names its
surface: Scripts/journey/model-surfaces.ts computes it in the browser. The landscape has
none, because the game gives it materials of its own.
"""
import argparse
import json
import math
import random
import struct
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / 'Scripts/journey/models'


class Asset:
    def __init__(self, name, surface=None, grids=(8192, 1024, 4096)):
        """`grids` is how finely a unit is cut, for the positions, the normals and the textures."""
        self.name = name
        self.surface = surface
        self.grids = grids
        self.binary = bytearray()
        self.doc = {'asset': {'version': '2.0', 'generator': 'Journey original asset builder'},
                    'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [],
                    'materials': [], 'buffers': [], 'bufferViews': [], 'accessors': []}
        self.pending = {}

    def view(self, data, target=None):
        while len(self.binary) % 4:
            self.binary.append(0)
        offset = len(self.binary)
        self.binary.extend(data)
        entry = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(data)}
        if target:
            entry['target'] = target
        self.doc['bufferViews'].append(entry)
        return len(self.doc['bufferViews']) - 1

    def accessor(self, values, components, grid):
        """Numbers on a fine grid end with zeros, which the compression of the server likes."""
        values = [round(v * grid) / grid for v in values]
        accessor = {'bufferView': self.view(struct.pack(f'<{len(values)}f', *values), 34962), 'componentType': 5126,
                    'count': len(values) // components, 'type': {2: 'VEC2', 3: 'VEC3'}[components]}
        if components == 3:
            accessor['min'] = [min(values[i::3]) for i in range(3)]
            accessor['max'] = [max(values[i::3]) for i in range(3)]
        self.doc['accessors'].append(accessor)
        return len(self.doc['accessors']) - 1

    def indices(self, values):
        code, component_type = ('H', 5123) if max(values) < 65535 else ('I', 5125)
        self.doc['accessors'].append({'bufferView': self.view(struct.pack(f'<{len(values)}{code}', *values), 34963),
                                      'componentType': component_type, 'count': len(values), 'type': 'SCALAR'})
        return len(self.doc['accessors']) - 1

    def material(self, name, color, textured=False, metallic=0, roughness=.86):
        pbr = {'baseColorFactor': [*color, 1], 'metallicFactor': metallic, 'roughnessFactor': roughness}
        material = {'name': name, 'pbrMetallicRoughness': pbr, 'doubleSided': True}
        if textured:
            material['extras'] = {'surface': self.surface}
        self.doc['materials'].append(material)
        return len(self.doc['materials']) - 1

    def node(self, name, parent=None):
        node = {'name': name, 'children': []}
        self.doc['nodes'].append(node)
        index = len(self.doc['nodes']) - 1
        (self.doc['scenes'][0]['nodes'] if parent is None else self.doc['nodes'][parent]['children']).append(index)
        return index

    def mesh(self, name, vertices, uvs, faces, material, parent):
        key = (parent, material, name if self.name == 'landscape' else None)
        if key not in self.pending:
            self.pending[key] = [name, [], [], []]
        entry = self.pending[key]
        offset = len(entry[1])
        entry[1].extend(vertices)
        entry[2].extend(uvs)
        entry[3].extend(tuple(index + offset for index in face) for face in faces)

    def emit_mesh(self, name, vertices, uvs, faces, material, parent):
        normals = [[0., 0., 0.] for _ in vertices]
        for a, b, c in faces:
            p, q, r = vertices[a], vertices[b], vertices[c]
            e = [q[i] - p[i] for i in range(3)]
            f = [r[i] - p[i] for i in range(3)]
            n = (e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0])
            for index in (a, b, c):
                for axis in range(3):
                    normals[index][axis] += n[axis]
        normals = [[v / (math.sqrt(sum(t * t for t in n)) or 1) for v in n] for n in normals]
        flat = lambda items: [value for item in items for value in item]
        primitive = {'attributes': {'POSITION': self.accessor(flat(vertices), 3, self.grids[0]),
                                    'NORMAL': self.accessor(flat(normals), 3, self.grids[1]),
                                    'TEXCOORD_0': self.accessor(flat(uvs), 2, self.grids[2])},
                     'indices': self.indices(flat(faces)), 'material': material}
        self.doc['meshes'].append({'name': name, 'primitives': [primitive]})
        child = self.node(name, parent)
        self.doc['nodes'][child]['mesh'] = len(self.doc['meshes']) - 1

    def save(self):
        for (parent, material, _), (name, vertices, uvs, faces) in self.pending.items():
            self.emit_mesh(name, vertices, uvs, faces, material, parent)
        self.pending.clear()
        for node in self.doc['nodes']:
            if not node['children']:
                del node['children']
        while len(self.binary) % 4:
            self.binary.append(0)
        self.doc['buffers'] = [{'byteLength': len(self.binary)}]
        data = json.dumps(self.doc, separators=(',', ':')).encode()
        data += b' ' * (-len(data) % 4)
        total = 12 + 8 + len(data) + 8 + len(self.binary)
        output = struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(data), b'JSON') + data
        output += struct.pack('<I4s', len(self.binary), b'BIN\x00') + self.binary
        OUTPUT.mkdir(parents=True, exist_ok=True)
        (OUTPUT / f'{self.name}.glb').write_bytes(output)
        print(f'{self.name}.glb: {len(output) // 1024} KB, {len(self.doc["meshes"])} meshes')


def loft(asset, name, rings, material, parent, sides=24, seed=0):
    """Sculpt a closed organic shell from (x, y, z, radius-x, radius-z) cross sections."""
    vertices, uv, faces = [], [], []
    for row, (cx, cy, cz, rx, rz) in enumerate(rings):
        for col in range(sides + 1):
            angle = 2 * math.pi * col / sides
            variation = 1 + .045 * math.sin(angle * 5 + row * 1.7 + seed)
            vertices.append((cx + rx * math.cos(angle) * variation, cy,
                             cz + rz * math.sin(angle) * variation))
            uv.append((col / sides * 2, row / (len(rings) - 1) * 2))
    for row in range(len(rings) - 1):
        for col in range(sides):
            a = row * (sides + 1) + col
            b = a + sides + 1
            faces.extend(((a, b, a + 1), (a + 1, b, b + 1)))
    asset.mesh(name, vertices, uv, faces, material, parent)


def ribbon(asset, name, left, right, material, parent):
    vertices, uv, faces = [], [], []
    for i, (a, b) in enumerate(zip(left, right)):
        vertices.extend((a, b))
        uv.extend(((0, i / (len(left) - 1)), (1, i / (len(left) - 1))))
        if i:
            j = i * 2
            faces.extend(((j - 2, j, j - 1), (j - 1, j, j + 1)))
    asset.mesh(name, vertices, uv, faces, material, parent)


def oriented(vertices, faces, triangle, outward):
    """Append a triangle wound so its geometric normal agrees with `outward`."""
    i, j, k = triangle
    p, q, r = vertices[i], vertices[j], vertices[k]
    e = [q[n] - p[n] for n in range(3)]
    f = [r[n] - p[n] for n in range(3)]
    normal = (e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0])
    faces.append((i, k, j) if sum(normal[n] * outward[n] for n in range(3)) < 0 else (i, j, k))


def polygon(vertices, uvs, faces, points, uv_points, outward):
    """Hard-edged convex face: own vertices (flat normal), fan triangulated."""
    base = len(vertices)
    vertices.extend(points)
    uvs.extend(uv_points)
    for index in range(1, len(points) - 1):
        oriented(vertices, faces, (base, base + index, base + index + 1), outward)


def box(vertices, uvs, faces, center, half):
    """Axis-aligned block without a bottom face (it always rests on something)."""
    cx, cy, cz = center
    hx, hy, hz = half
    x0, x1, y0, y1, z0, z1 = cx - hx, cx + hx, cy - hy, cy + hy, cz - hz, cz + hz
    for points, outward in (
            (((x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)), (0, 1, 0)),
            (((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), (0, 0, 1)),
            (((x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)), (0, 0, -1)),
            (((x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)), (1, 0, 0)),
            (((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)), (-1, 0, 0))):
        # Planar projection per face: top uses XZ, front/back XY, sides ZY.
        u_axis, v_axis = (0, 2) if outward[1] else (0, 1) if outward[2] else (2, 1)
        polygon(vertices, uvs, faces, points, [(p[u_axis] * .5, p[v_axis] * .5) for p in points], outward)


def faceted_lathe(asset, name, profile, material, parent, sides=8, v_scale=1.):
    """Hard-edged prism turned from a (y, circumradius) profile, flats facing +/-X and +/-Z.

    Each band owns its vertices so the octagonal facets stay crisp; the top is capped and
    the bottom left open because the prop always stands in the ground.
    """
    vertices, uvs, faces = [], [], []
    corners = [math.pi / sides + math.tau * k / sides for k in range(sides + 1)]
    for (y0, r0), (y1, r1) in zip(profile, profile[1:]):
        for k in range(sides):
            a0, a1 = corners[k], corners[k + 1]
            mid = (a0 + a1) / 2
            base = len(vertices)
            vertices.extend(((r0 * math.cos(a0), y0, r0 * math.sin(a0)), (r0 * math.cos(a1), y0, r0 * math.sin(a1)),
                             (r1 * math.cos(a0), y1, r1 * math.sin(a0)), (r1 * math.cos(a1), y1, r1 * math.sin(a1))))
            u0, u1 = k / sides * 2, (k + 1) / sides * 2
            uvs.extend(((u0, y0 * v_scale), (u1, y0 * v_scale), (u0, y1 * v_scale), (u1, y1 * v_scale)))
            outward = (math.cos(mid), max(0., r0 - r1) / max(y1 - y0, 1e-6), math.sin(mid))
            oriented(vertices, faces, (base, base + 1, base + 2), outward)
            oriented(vertices, faces, (base + 1, base + 3, base + 2), outward)
    top_y, top_r = profile[-1]
    polygon(vertices, uvs, faces, [(top_r * math.cos(a), top_y, top_r * math.sin(a)) for a in corners[:-1]],
            [(.5 + .5 * math.cos(a), .5 + .5 * math.sin(a)) for a in corners[:-1]], (0, 1, 0))
    asset.mesh(name, vertices, uvs, faces, material, parent)


def voussoir(vertices, uvs, faces, center, start, end, inner, outer, half_depth, segments=3, transform=None):
    """Wedge-shaped arch stone: smooth intrados/extrados, flat faces and joints."""
    cx, cy = center
    move = transform or (lambda point: point)
    angles = [start + (end - start) * s / segments for s in range(segments + 1)]
    ring = lambda radius, angle, z: move((cx + radius * math.cos(angle), cy + radius * math.sin(angle), z))
    radial = lambda angle, sign: tuple(move((cx + sign * math.cos(angle), cy + sign * math.sin(angle), 0))[n]
                                       - move((cx, cy, 0))[n] for n in range(3))
    for radius, sign in ((outer, 1), (inner, -1)):
        base = len(vertices)
        for index, angle in enumerate(angles):
            vertices.extend((ring(radius, angle, half_depth), ring(radius, angle, -half_depth)))
            uvs.extend(((radius * (angle - start), 0), (radius * (angle - start), half_depth * 2)))
        for index in range(segments):
            a, b = base + index * 2, base + index * 2 + 2
            outward = radial((angles[index] + angles[index + 1]) / 2, sign)
            oriented(vertices, faces, (a, b, a + 1), outward)
            oriented(vertices, faces, (a + 1, b, b + 1), outward)
    for z in (half_depth, -half_depth):
        points = [ring(outer, angle, z) for angle in angles] + [ring(inner, angle, z) for angle in reversed(angles)]
        normal = tuple(move((0, 0, z))[n] - move((0, 0, 0))[n] for n in range(3))
        base = len(vertices)
        vertices.extend(points)
        uvs.extend(((cx + r * math.cos(angle)) * .5, (cy + r * math.sin(angle)) * .5)
                   for r, angle in [(outer, angle) for angle in angles] + [(inner, angle) for angle in reversed(angles)])
        count = segments + 1
        for index in range(segments):
            oriented(vertices, faces, (base + index, base + index + 1, base + 2 * count - 2 - index), normal)
            oriented(vertices, faces, (base + index, base + 2 * count - 2 - index, base + 2 * count - 1 - index), normal)
    for angle, sign in ((start, -1), (end, 1)):
        tangent = (-math.sin(angle) * sign, math.cos(angle) * sign, 0)
        outward = tuple(move(tangent)[n] - move((0, 0, 0))[n] for n in range(3))
        polygon(vertices, uvs, faces, [ring(inner, angle, half_depth), ring(outer, angle, half_depth),
                                       ring(outer, angle, -half_depth), ring(inner, angle, -half_depth)],
                [(0, 0), (outer - inner, 0), (outer - inner, half_depth), (0, half_depth)], outward)


def cross(p, q):
    return p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]


def unit(p):
    length = math.sqrt(sum(v * v for v in p)) or 1
    return tuple(v / length for v in p)


def smoothed(rows, steps):
    """A Catmull-Rom curve through rows of numbers, whatever they measure."""
    result = []
    for i in range(len(rows) - 1):
        p, q, r, t = (rows[min(max(j, 0), len(rows) - 1)] for j in range(i - 1, i + 3))
        for step in range(steps):
            u = step / steps
            result.append(tuple(.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u
                                      + (3 * b - a - 3 * c + d) * u ** 3) for a, b, c, d in zip(p, q, r, t)))
    return [*result, tuple(rows[-1])]


def sheet(asset, name, rows, material, parent, tiles=(2, 2)):
    """Rows of as many points each, sewn into one smooth cloth."""
    width = len(rows[0])
    vertices = [point for row in rows for point in row]
    uvs = [(col / (width - 1) * tiles[0], row / (len(rows) - 1) * tiles[1])
           for row in range(len(rows)) for col in range(width)]
    faces = [face for row in range(len(rows) - 1) for a in range(row * width, row * width + width - 1)
             for face in ((a, a + width, a + 1), (a + 1, a + width, a + width + 1))]
    asset.mesh(name, vertices, uvs, faces, material, parent)


def sewn(asset, name, rings, material, parent, sides=24, steps=2, folds=(0, 0), shape=None):
    """A smooth shell from (x, y, z, radius-x, radius-z, fold) rings, closed behind the rider, where nobody sees the seam.
    `folds` is how many pleats turn around it, and their phase. The last number of a ring says how deep they are there."""
    count, phase = folds
    rows = []
    for cx, cy, cz, rx, rz, depth in smoothed(rings, steps):
        row = []
        for col in range(sides + 1):
            angle = math.tau * col / sides - math.pi / 2
            fold = 1 + depth * math.sin(angle * count + phase)
            point = (cx + rx * math.cos(angle) * fold, cy, cz + rz * math.sin(angle) * fold)
            row.append(shape(point) if shape else point)
        rows.append(row)
    sheet(asset, name, rows, material, parent)


def limb(asset, name, joints, material, parent, sides=10, steps=3):
    """A round sleeve along (x, y, z, radius) joints, bent as an elbow is."""
    path = smoothed(joints, steps)
    # Two directions across the limb, from the axis that it follows the least.
    spread = [max(point[i] for point in path) - min(point[i] for point in path) for i in range(3)]
    axis = (0, 0, 1) if spread[1] > spread[2] else (0, 1, 0)
    rows = []
    for index, (*center, radius) in enumerate(path):
        before, after = path[max(0, index - 1)], path[min(len(path) - 1, index + 1)]
        along = unit([after[i] - before[i] for i in range(3)])
        u = unit(cross(axis, along))
        w = cross(along, u)
        rows.append([tuple(center[i] + radius * (u[i] * math.cos(t) + w[i] * math.sin(t)) for i in range(3))
                     for t in (math.tau * col / sides - math.pi / 2 for col in range(sides + 1))])
    sheet(asset, name, rows, material, parent, (1, 2))


def rider():
    """Ysé, seen from +Z and riding towards +X: a hooded coat, a scarf in the wind, and the bell of her grandmother."""
    a = Asset('rider', 'cloth', (1024, 128, 256))
    cloth = a.material('woven coat', (.03, .13, .4), True)
    trim = a.material('embroidered hem', (.95, .74, .42), True)
    wool = a.material('windblown scarf', (.84, .055, .03), True)
    leather = a.material('weathered leather', (.3, .16, .11), True)
    skin = a.material('face', (.72, .44, .3), roughness=.78)
    metal = a.material('brass', (.8, .56, .22), metallic=.72, roughness=.29)
    glass = a.material('goggle glass', (.1, .38, .42), metallic=.28, roughness=.17)
    deck = a.material('carved sandboard', (.72, .48, .25), True, roughness=.48)
    root = a.node('Traveler')
    board = a.node('Board', root)
    sandboard(a, deck, trim, leather, board)

    legs = a.node('Legs', root)
    for side in (-1, 1):
        limb(a, 'Tailored trouser', [(side * .07, .3, 0, .09), (side * .13, .16, .02, .105), (side * .26, -.03, .07, .095),
                                     (side * .33, -.19, .045, .078), (side * .33, -.28, .03, .072)], cloth, legs)
        limb(a, 'Boot', [(side * .33, -.13, .055, .05), (side * .33, -.14, .055, .108), (side * .33, -.2, .04, .102),
                         (side * .335, -.3, .035, .09), (side * .34, -.36, .06, .085), (side * .34, -.4, .06, .001)],
             leather, board)
        limb(a, 'Boot', [(side * .34, -.345, -.07, .001), (side * .34, -.345, -.04, .06), (side * .345, -.34, .08, .08),
                         (side * .35, -.35, .17, .072), (side * .35, -.355, .225, .045), (side * .35, -.355, .245, .001)], leather, board)
        limb(a, 'Boot cuff', [(side * .33, -.115, .06, .095), (side * .33, -.14, .055, .118),
                              (side * .33, -.165, .05, .1)], trim, board, steps=2)

    torso = a.node('Torso', root)
    # The wind of the ride pushes the skirt of the coat back.
    skirt = lambda y, out=0: (-.3 * (.42 - y) ** 1.5, y, 0, .185 + (.38 - y) * .5 + out, .165 + (.38 - y) * .4 + out,
                              .01 + (.38 - y) * .2)
    sewn(a, 'Fitted travel coat', [(.01, .97, 0, .07, .07, 0), (0, .9, 0, .15, .13, 0), (0, .8, 0, .2, .16, 0),
                                   (0, .64, 0, .2, .165, 0), (0, .49, 0, .172, .15, 0), skirt(.36),
                                   skirt(.2), skirt(.04), skirt(-.1)],
         cloth, torso, 36, folds=(9, .4))
    sewn(a, 'Coat border', [skirt(-.03, .002), skirt(-.035, .012), skirt(-.105, .012), skirt(-.11, -.03)],
         trim, torso, 36, 1, (9, .4))
    sewn(a, 'Belt', [(0, .475, 0, .165, .145, 0), (0, .47, 0, .19, .168, 0), (0, .41, 0, .194, .172, 0),
                     (0, .405, 0, .17, .15, 0)], leather, torso, 24, 1)
    # A cape over the shoulders, which hides where the arms start.
    sewn(a, 'Fitted travel coat', [(0, 1., 0, .1, .1, 0), (-.005, .94, 0, .19, .165, 0),
                                   (-.025, .83, 0, .285, .225, .015), (-.06, .66, 0, .36, .285, .05)],
         cloth, torso, 32, folds=(7, 1))
    sewn(a, 'Coat border', [(-.054, .69, 0, .352, .279, .045), (-.06, .665, 0, .372, .296, .05),
                            (-.062, .645, 0, .372, .296, .052), (-.062, .65, 0, .335, .26, .052)],
         trim, torso, 32, 1, (7, 1))
    bell(a, metal, leather, torso)
    head(a, cloth, trim, skin, metal, glass, torso)

    arms = {}
    for label, side in (('LeftArm', -1), ('RightArm', 1)):
        # The node turns at the shoulder, and its glove is at GRIP: the poses of pose.ts count on both.
        arm = arms[label] = a.node(label, root)
        a.doc['nodes'][arm]['translation'] = [side * SHOULDER_X, SHOULDER_Y, 0]
        x, y, z = GRIP
        limb(a, 'Coat sleeve', [(-.05 * side, .05, 0, .03), (-.03 * side, .035, 0, .075), (.03 * side, -.05, -.01, .09),
                                (.1 * side, -.27, -.04, .07), (.12 * side, -.42, .02, .078), (.125 * side, -.5, .05, .1),
                                (.125 * side, -.505, .05, .05)], cloth, arm)
        limb(a, 'Sleeve border', [(.126 * side, -.465, .04, .09), (.126 * side, -.485, .045, .108),
                                  (.125 * side, -.512, .053, .107), (.125 * side, -.515, .055, .07)], trim, arm, steps=2)
        limb(a, 'Glove', [(.125 * side, -.47, .04, .045), (.125 * side, -.53, .06, .056), (x * side, y, z, .068),
                          (x * side * .95, y - .06, z + .01, .05), (x * side * .93, y - .09, z + .01, .015)], leather, arm)
        limb(a, 'Glove', [(x * side * .8, y + .03, z + .04, .02), (x * side * .55, y - .01, z + .07, .032),
                          (x * side * .45, y - .05, z + .075, .012)], leather, arm, 8, 3)

    scarf = a.node('Scarf', root)
    # Two straight ends, along SCARF_KNOT and SCARF_RISE: rider/scarf.ts bends them in the wind.
    for reach, depth, width in ((1.75, .13, .21), (1.15, .05, .17)):
        rows = []
        for step in range(25):
            t = step / 24
            half = width / 2 * (.55 + .6 * math.sin(math.pi * min(1, t * 1.1)) ** .8 - .2 * t)
            x, y = SCARF_KNOT[0] - reach * t, SCARF_KNOT[1] + SCARF_RISE * reach * t
            rows.append([(x, y + half * k, depth + .03 * math.sin(t * 9 + k * 1.4) * t) for k in (-1, 0, 1)])
        sheet(a, 'Windblown scarf', rows, wool, scarf, (.5, 3))
    neck = a.node('Neck', scarf)
    for lift, radius in ((.975, .15), (1.05, .15)):
        limb(a, 'Neck wrap', [(.02 + radius * math.cos(t), lift + .025 * math.cos(t), .02 + radius * .95 * math.sin(t), .062)
                              for t in (math.tau * k / 12 - math.pi / 2 for k in range(14))], wool, neck, 8, 2)
    hand_wing(a, arms['RightArm'], cloth, leather, metal)
    a.save()


def sandboard(a, deck, trim, leather, parent):
    """A plank with its two ends raised, a painted line along it, and two straps."""
    length, half, thick = 1., .24, .055
    width = lambda u: half * math.sqrt(max(0., 1 - abs(u) ** 5)) * (1 - .1 * (1 - u * u))
    height = lambda u: -.4 + .26 * max(0., abs(u) - .5) ** 1.8 * 2
    # Closer near the ends, which are round.
    along = [math.sin(math.pi / 2 * k / 11) for k in range(-11, 12)]
    ring = [(-1, 0), (-.97, .35), (-.8, .5), (0, .5), (.8, .5), (.97, .35), (1, 0), (.97, -.35), (.8, -.5), (0, -.5),
            (-.8, -.5), (-.97, -.35), (-1, 0)]
    sheet(a, 'Sandboard', [[(u * length, height(u) + thick * (v - .5), .02 + width(u) * w) for w, v in ring]
                           for u in along], deck, parent, (1, 4))
    for z in (-.075, .075):
        line = [u * .86 for u in along]
        sheet(a, 'Board inlay', [[(u, height(u) + .003, .02 + z + s * .014) for s in (-1, 1)] for u in line], trim, parent)
    for x in (-.345, .345):
        rows = [[(x + s * .05, -.4 + .13 * math.sin(t), .1 - .115 * math.cos(t)) for s in (-1, 1)]
                for t in (math.pi * k / 6 for k in range(7))]
        sheet(a, 'Board strap', rows, leather, parent)


def bell(a, metal, leather, parent):
    """Hung from the belt, where the player sees it."""
    x, y, z = .08, .24, .25
    limb(a, 'Bell cord', [(x, .43, .165, .012), (x + .01, .36, .22, .012), (x, y + .07, z, .012)], leather, parent, 6, 2)
    sewn(a, 'Bell', [(x, y + .075, z, .008, .008, 0), (x, y + .07, z, .03, .03, 0), (x, y + .03, z, .046, .046, 0),
                     (x, y - .02, z, .056, .056, 0), (x, y - .045, z, .078, .078, 0), (x, y - .05, z, .062, .062, 0)],
         metal, parent, 14, 1)
    sewn(a, 'Bell', [(x, y - .035, z, .005, .005, 0), (x, y - .055, z, .02, .02, 0), (x, y - .075, z, .004, .004, 0)],
         metal, parent, 8, 1)


def head(a, cloth, trim, skin, metal, glass, parent):
    """Turned towards the road, three quarters from the player. Built facing +Z, then turned."""
    turn, center, big = math.radians(12), (.03, 1.29, .02), 1.16
    c, s = math.cos(turn) * big, math.sin(turn) * big
    place = lambda x, y, z: (center[0] + x * c + z * s, center[1] + y * big, center[2] - x * s + z * c)
    # `sewn` stacks its rings upwards: here they go from the back of the head to its front.
    forward = lambda point: place(point[0], point[2], point[1])
    sewn(a, 'Hood', [(0, -.5, .015, .005, .005, 0), (0, -.42, .03, .035, .03, 0), (0, -.3, .035, .1, .09, 0),
                     (0, -.17, .02, .185, .185, 0), (0, -.03, .01, .222, .235, 0), (0, .09, .01, .21, .232, 0),
                     (0, .165, .012, .178, .205, 0), (0, .15, .01, .158, .182, 0), (0, .02, 0, .155, .175, 0)],
         cloth, parent, 24, shape=forward)
    sewn(a, 'Hood border', [(0, .13, .012, .196, .22, 0), (0, .165, .012, .19, .216, 0), (0, .182, .012, .174, .2, 0),
                            (0, .165, .012, .158, .182, 0)], trim, parent, 24, 1, shape=forward)

    def patch(name, material, radius, azimuth, low, high, depth, columns=12, lines=6):
        """A piece of the round of the face."""
        rows = []
        for line in range(lines + 1):
            up = low + (high - low) * line / lines
            # Rounded corners.
            narrow = azimuth * math.sqrt(1 - .75 * abs(2 * line / lines - 1) ** 4)
            rows.append([place(radius * math.cos(up) * math.sin(t), radius * 1.12 * math.sin(up),
                               depth + radius * math.cos(up) * math.cos(t))
                         for t in (narrow * (2 * col / columns - 1) for col in range(columns + 1))])
        sheet(a, name, rows, material, parent)

    patch('Face', skin, .148, math.radians(100), math.radians(-80), math.radians(80), 0, 16, 10)
    sewn(a, 'Face', [(0, .13, -.03, .024, .03, 0), (0, .155, -.034, .02, .022, 0), (0, .17, -.04, .006, .008, 0)],
         skin, parent, 8, shape=forward)
    patch('Goggle rim', metal, .156, math.radians(66), math.radians(0), math.radians(37), .002)
    patch('Goggle lens', glass, .161, math.radians(59), math.radians(5), math.radians(32), .003)


# Where the ends of the scarf leave the neck, and how much they rise for a unit of length (rider/scarf.ts has the same).
SCARF_KNOT = (-.08, 1.0)
SCARF_RISE = .12
# Shoulder pivot and the glove centre relative to the RightArm pivot
# (mirror x for LeftArm). Rider.js keeps matching constants for the poses.
SHOULDER_X = .225
SHOULDER_Y = .79
GRIP = (.1225, -.6, .08)
WING_SPAN = 1.18  # grip-to-grip distance with both arms raised (rider/rig.ts, WING_RAISE)


def tube(asset, name, path, radius, material, parent, sides=5):
    """Low-poly round rod along a polyline lying in (or near) the XY plane."""
    vertices, uvs, faces = [], [], []
    for index, point in enumerate(path):
        before, after = path[max(0, index - 1)], path[min(len(path) - 1, index + 1)]
        tx, ty = after[0] - before[0], after[1] - before[1]
        length = math.hypot(tx, ty) or 1
        nx, ny = -ty / length, tx / length
        for side in range(sides + 1):
            angle = math.tau * side / sides
            c, s = math.cos(angle) * radius, math.sin(angle) * radius
            vertices.append((point[0] + nx * c, point[1] + ny * c, point[2] + s))
            uvs.append((side / sides, index / (len(path) - 1)))
    for index in range(len(path) - 1):
        for side in range(sides):
            p = index * (sides + 1) + side
            q = p + sides + 1
            faces.extend(((p, q, p + 1), (p + 1, q, q + 1)))
    asset.mesh(name, vertices, uvs, faces, material, parent)


def hand_wing(a, right_arm, cloth, leather, metal):
    """Original handheld wing-sail (R2 'Souffles'): an arched brass frame held
    overhead by both gloves, a cloth crescent stretched above it, three brass
    battens and leather grips. Pivot = right glove; the left grip sits at
    (-WING_SPAN, 0, 0). Authored open, but the node ships folded (compressed
    along the span) so a plain viewer shows a furled bundle in the hand;
    Rider.js hides it until setWing() unfolds it."""
    wing = a.node('HandWing', right_arm)
    a.doc['nodes'][wing]['translation'] = list(GRIP)
    a.doc['nodes'][wing]['scale'] = [.14, .5, .6]
    cx, a_in, b_in, a_out, b_out = -WING_SPAN / 2, WING_SPAN / 2, .55, WING_SPAN / 2 + .23, .95
    inner = lambda phi: (cx + a_in * math.cos(phi), b_in * math.sin(phi), 0)
    def outer(phi):
        scallop = 1 - .06 * abs(math.sin(4 * phi))  # sag between battens
        return (cx + a_out * scallop * math.cos(phi), b_out * scallop * math.sin(phi), -.12 * math.sin(phi))
    arc = [math.pi * k / 16 for k in range(17)]
    tube(a, 'HandWingFrame', [inner(phi) for phi in arc[::2]], .022, metal, wing, 5)
    for phi in (math.pi / 4, math.pi / 2, 3 * math.pi / 4):
        tube(a, 'HandWingFrame', [inner(phi), outer(phi)], .012, metal, wing, 4)
    ribbon(a, 'HandWingCanopy', [inner(phi) for phi in arc], [outer(phi) for phi in arc], cloth, wing)
    for x in (0, -WING_SPAN):
        loft(a, 'HandWingGrip', [(x, -.11, 0, .026, .026), (x, -.02, 0, .034, .034),
                                 (x, .07, 0, .026, .026)], leather, wing, 8)


def rocks():
    a = Asset('sandstone', 'strata')
    sand = a.material('layered sandstone', (.77, .55, .43), True)
    dark = a.material('iron-rich strata', (.58, .34, .28), True)
    root = a.node('Sandstone formation')
    loft(a, 'Eroded pillar', [(0, -1, 0, .33, .25), (.04, -.68, 0, .72, .36),
                             (.06, -.25, 0, .65, .37), (-.03, .2, 0, .59, .4),
                             (-.08, .53, 0, .72, .4), (0, .9, 0, .78, .43),
                             (.02, 1.15, 0, .65, .34), (-.03, 1.29, 0, .14, .12)], sand, root, 32, 3)
    loft(a, 'Sedimentary seam', [(0, .2, 0, .61, .415), (-.07, .23, 0, .62, .42),
                                  (-.08, .28, 0, .65, .43)], dark, root, 32, 4)
    loft(a, 'Upper strata', [(0, .77, 0, .75, .44), (0, .81, 0, .76, .45),
                             (0, .87, 0, .75, .44)], dark, root, 32, 2)
    a.save()


def plane(asset, name, points, material, parent):
    asset.mesh(name, points, [(0, 0), (1, 0), (0, 1), (1, 1)], [(0, 1, 2), (2, 1, 3)], material, parent)


def landscape():
    a = Asset('landscape')
    sand = a.material('Wind carved sand', (.92, .74, .58))
    cliff = a.material('Buried sandstone', (.68, .52, .46))
    root = a.node('Landscape templates')
    for label, rows, material in (
        ('Track', [(0, 0), (-.12, -.55), (-.5, -1.4), (-1.5, -3.1), (-4, -5.9), (-8, -8.4)], sand),
        ('Foreground', [(0, 0), (.45, -.14), (1.2, -.5), (2.3, -1.5), (4, -4), (6, -10), (7, -22)], sand),
        ('Cliff fill', [(0, 0), (-1.5, -.6), (-1.7, -5), (-1.7, -40)], cliff)):
        vertices, uvs, faces = [], [], []
        for col in range(481):
            x = 48 * col / 480
            for row, (z, drop) in enumerate(rows):
                vertices.append((x, drop + .055 * math.sin(x * .95 + row), z - 2.8))
                uvs.append((x / 5, row / (len(rows) - 1) * 3))
        for col in range(480):
            for row in range(len(rows) - 1):
                i = col * len(rows) + row
                j = i + len(rows)
                faces.extend(((i, j, i + 1), (j, j + 1, i + 1)))
        a.mesh(label, vertices, uvs, faces, material, root)
    plane(a, 'Oasis water', [(0, 0, 0), (11, 0, 0), (0, .6, 0), (11, .6, 0)], sand, root)
    for layer, depth, height in ((0, -48, 5.4), (1, -32, 3.8), (2, -19, 2.9)):
        vertices, uvs, faces = [], [], []
        # Its crest is the skyline of the game: fine enough to stay a curve. Under it, nothing to see.
        columns = 192
        for col in range(columns + 1):
            x = 48 * col / columns
            phase = x * math.tau / 48
            crest = (math.sin(phase + layer * 1.9) * .38 +
                     max(0, math.cos(phase * 2 + layer * 1.3)) ** 5) * height
            for row in range(2):
                vertices.append((x, crest + 1.2 - row * 45, depth - row))
                uvs.append((x / 30, row))
        for i in range(0, 2 * columns, 2):
            faces.extend(((i, i + 1, i + 2), (i + 2, i + 1, i + 3)))
        a.mesh(f'Distant ridge {layer}', vertices, uvs, faces, cliff, root)
    a.save()


def scenery():
    a = Asset('scenery', 'stone')
    stone = a.material('Sculpted stone', (.72, .55, .44), True)
    bark = a.material('Palm bark', (.43, .33, .23), True)
    foliage = a.material('Palm fronds', (.25, .52, .4), True)
    glow = a.material('Relic brass', (.88, .67, .32), metallic=.65, roughness=.26)
    root = a.node('Scenery')
    monolith = a.node('Monolith', root)
    loft(a, 'Weathered obelisk', [(0, -.5, 0, .72, .57), (0, .2, 0, .67, .52),
                                  (.08, 1.7, 0, .51, .44), (-.04, 2.2, 0, .64, .49),
                                  (0, 2.5, 0, .32, .28), (0, 2.55, 0, .03, .03)], stone, monolith, 24)
    palm = a.node('Palm', root)
    loft(a, 'Curved trunk', [(0, 0, 0, .19, .18), (.09, .7, 0, .15, .14),
                             (.23, 1.6, 0, .12, .11), (.4, 2.8, 0, .09, .09),
                             (.51, 3.2, 0, .11, .1)], bark, palm, 18)
    for i in range(9):
        angle = i * math.tau / 9
        direction = (math.cos(angle), math.sin(angle))
        left, right = [], []
        for j in range(7):
            t = j / 6
            cx, cy, cz = (.52 + direction[0] * t * 2.15, 3.22 + .3 * math.sin(t * math.pi) - t * t * 1.05,
                          direction[1] * t * 1.7)
            width = .35 * math.sin(t * math.pi)
            left.append((cx - direction[1] * width, cy - .08, cz + direction[0] * width))
            right.append((cx + direction[1] * width, cy + .08, cz - direction[0] * width))
        ribbon(a, 'Palm leaflet', left, right, foliage, palm)
    cactus = a.node('Cactus', root)
    loft(a, 'Cactus trunk', [(0, 0, 0, .17, .17), (0, .4, 0, .22, .2),
                             (0, 1.5, 0, .17, .17), (0, 2, 0, .07, .07)], foliage, cactus, 20)
    loft(a, 'Cactus arm', [(.1, .8, 0, .1, .1), (.4, .9, 0, .14, .13),
                           (.6, 1.2, 0, .13, .12), (.6, 1.45, 0, .03, .03)], foliage, cactus, 20)
    relic = a.node('Relic', root)
    loft(a, 'Glowing find', [(0, -.35, 0, .05, .05), (0, -.2, 0, .27, .1),
                             (0, .2, 0, .27, .1), (0, .35, 0, .05, .05)], glow, relic, 32)
    pebble = a.node('Pebble', root)
    loft(a, 'Sand pebble', [(0, -.13, 0, .02, .02), (0, -.05, 0, .18, .13),
                            (0, .07, 0, .14, .12), (0, .15, 0, .01, .01)], stone, pebble, 12)
    streak = a.node('WindStreak', root)
    ribbon(a, 'Wind stream', [(-2, 0, 0), (-1, .015, 0), (0, 0, 0), (1.5, -.015, 0)],
           [(-2, .006, 0), (-1, .035, 0), (0, .023, 0), (1.5, -.009, 0)], glow, streak)

    dunegrass = a.node('DuneGrass', root)
    for index in range(11):
        angle = index * 2.39996
        x, z = math.cos(angle) * .21, math.sin(angle) * .15
        height = .55 + .23 * math.sin(index * 3.7)
        ribbon(a, 'Dry grass blade', [(x, 0, z), (x, height * .6, z), (x + math.cos(angle) * .32, height, z)],
               [(x + .035, 0, z), (x + .025, height * .6, z),
                (x + math.cos(angle) * .32 + .01, height, z)], bark, dunegrass)
    arch = a.node('DesertArch', root)
    for x in (-1.05, 1.05):
        loft(a, 'Sandstone arch pier', [(x, 0, 0, .55, .44), (x, 1.2, 0, .45, .4),
                                       (x * .9, 2.3, 0, .58, .44)], stone, arch, 24)
    loft(a, 'Sandstone arch lintel', [(0, 2.23, 0, 1.8, .48), (0, 2.65, 0, 1.75, .45),
                                     (0, 2.95, 0, 1.5, .35)], stone, arch, 32)
    cairn = a.node('DesertCairn', root)
    for index in range(4):
        y = index * .38
        loft(a, 'Stacked sandstone', [(0, y, 0, .43 - index * .07, .34),
                                     (.06 * math.sin(index * 2), y + .17, 0, .53 - index * .07, .36),
                                     (0, y + .35, 0, .41 - index * .06, .3)], stone, cairn, 16, index)
    spire = a.node('CanyonSpire', root)
    loft(a, 'Canyon needle', [(0, 0, 0, .85, .65), (.17, 1, 0, .68, .5),
                             (-.1, 2.1, 0, .45, .42), (-.16, 3.4, 0, .32, .3),
                             (-.28, 4.5, 0, .04, .05)], stone, spire, 24)
    mesa = a.node('CanyonMesa', root)
    loft(a, 'Eroded mesa', [(0, 0, 0, 1.3, .65), (.1, 1.3, 0, 1.1, .6),
                            (.15, 2.15, 0, 1.65, .73), (.1, 2.5, 0, 1.6, .72)], stone, mesa, 32)
    rib = a.node('CanyonRib', root)
    for index in range(5):
        x = (index - 2) * .4
        loft(a, 'Exposed stone rib', [(x, 0, 0, .15, .12), (x, .36 + index % 3 * .13, 0, .14, .12),
                                      (x + .1, .74 + index % 3 * .16, 0, .08, .07)], stone, rib, 14)
    reeds = a.node('OasisReeds', root)
    for index in range(9):
        x = (index - 4) * .11
        loft(a, 'Reed stalk', [(x, 0, 0, .02, .02), (x + .03, .65, 0, .017, .017),
                               (x + .1, 1.3, 0, .013, .013)], foliage, reeds, 8)
        loft(a, 'Reed crown', [(x + .1, 1.13, 0, .05, .04), (x + .1, 1.37, 0, .065, .05),
                               (x + .1, 1.52, 0, .01, .01)], bark, reeds, 10)
    flower = a.node('OasisFlower', root)
    loft(a, 'Flower stem', [(0, 0, 0, .025, .025), (0, .5, 0, .018, .018)], foliage, flower, 10)
    for index in range(6):
        angle = index * math.tau / 6
        ribbon(a, 'Flower petal', [(0, .53, 0), (math.cos(angle) * .13, .64, math.sin(angle) * .13),
                                   (math.cos(angle) * .25, .7, math.sin(angle) * .25)],
               [(0, .53, 0), (math.cos(angle + .4) * .13, .64, math.sin(angle + .4) * .13),
                (math.cos(angle + .4) * .25, .7, math.sin(angle + .4) * .25)], glow, flower)
    oasis_stone = a.node('OasisStone', root)
    loft(a, 'Polished river stone', [(0, -.2, 0, .12, .1), (0, 0, 0, .64, .39),
                                    (0, .27, 0, .42, .28), (0, .32, 0, .05, .04)], stone, oasis_stone, 24)

    # Distinct authored silhouettes, not scaled copies of a single pillar.
    # Each family supplies 12 reproducible meshes for an effectively much larger
    # modular library once placement, rotation and combinations are considered.
    for variant in range(12):
        phase = variant * 1.37
        width = .65 + .22 * math.sin(phase)
        height = 1.6 + variant % 5 * .3
        node = a.node(f'DesertNeedle_{variant:02}', root)
        loft(a, 'Wind eroded needle', [(0, -.35, 0, width * 1.2, .54),
            (.16 * math.sin(phase), height * .42, 0, width, .45),
            (.26 * math.sin(phase + .6), height * .78, 0, width * .7, .38),
            (.22 * math.sin(phase + 1), height, 0, .04, .06)], stone, node, 16, variant)

        node = a.node(f'DesertShrine_{variant:02}', root)
        spread = .75 + .14 * (variant % 4)
        for side in (-1, 1):
            x = side * spread
            loft(a, 'Temple column', [(x, -.2, 0, .32, .32), (x, 1.35 + .1 * (variant % 3), 0, .25, .26),
                (x, 1.7, 0, .38, .35)], stone, node, 12, variant)
        loft(a, 'Broken lintel', [(0, 1.62, 0, spread + .45, .38),
            (.08 * math.sin(phase), 1.98, 0, spread + .53, .38),
            (.08 * math.sin(phase), 2.16 + variant % 3 * .1, 0, spread + .36, .32)], stone, node, 14, variant)

        node = a.node(f'DesertBush_{variant:02}', root)
        for twig in range(3 + variant % 3):
            x = (twig - 1.5) * .21
            loft(a, 'Dry branching shrub', [(x, 0, 0, .055, .05),
                (x + math.sin(phase + twig) * .16, .48, 0, .04, .04),
                (x + math.sin(phase + twig) * .26, .85 + .1 * (twig % 2), 0, .005, .008)], bark, node, 8)

        node = a.node(f'DesertBanner_{variant:02}', root)
        loft(a, 'Banner pole', [(0, 0, 0, .065, .065), (0, 2.6, 0, .045, .045)], bark, node, 10)
        ribbon(a, 'Wind torn cloth', [(0, 2.42, 0), (.45, 2.43, .08), (1.05, 2.38, .05),
                                     (1.4 + .06 * variant, 2.32, 0)],
            [(0, 1.82, 0), (.45, 1.79, .08), (1.05, 1.95, .05),
             (1.4 + .06 * variant, 2.15, 0)], glow, node)

        node = a.node(f'CanyonButte_{variant:02}', root)
        loft(a, 'Layered butte', [(0, -.3, 0, 1.15 + width, .75),
            (.12 * math.sin(phase), height * .52, 0, .78 + width * .5, .65),
            (.16 * math.cos(phase), height * .85, 0, 1.12 + width, .72),
            (.15 * math.cos(phase), height, 0, 1.02 + width, .7)], stone, node, 18, variant)

        node = a.node(f'CanyonColumn_{variant:02}', root)
        for column in range(2 + variant % 3):
            x = (column - 1) * .66
            h = 1.1 + ((variant * 3 + column * 7) % 5) * .44
            loft(a, 'Fractured basalt columns', [(x, -.3, 0, .28, .24),
                (x + .05 * math.sin(phase + column), h * .5, 0, .26, .23),
                (x + .07 * math.sin(phase + column), h, 0, .24, .23)], stone, node, 8, variant)

        node = a.node(f'CanyonArch_{variant:02}', root)
        radius = .82 + variant % 4 * .11
        for angle in range(7):
            theta = math.pi * angle / 6
            x, y = math.cos(theta) * radius, 1.25 + math.sin(theta) * (1.1 + .12 * (variant % 3))
            loft(a, 'Rock bridge voussoir', [(x, y - .18, 0, .24, .37),
                (x, y + .13, 0, .33, .42)], stone, node, 10, angle)
        for side in (-1, 1):
            x = side * radius
            loft(a, 'Rock bridge footing', [(x, -.3, 0, .38, .43), (x, 1.25, 0, .27, .39)], stone, node, 10)

        node = a.node(f'CanyonStela_{variant:02}', root)
        loft(a, 'Carved waystone', [(0, -.3, 0, .48, .33),
            (.09 * math.sin(phase), 1.4, 0, .35, .28),
            (.08 * math.sin(phase), 2.12 + variant % 4 * .12, 0, .26, .24)], stone, node, 12, variant)
        ribbon(a, 'Inscribed band', [(-.19, 1.08, .27), (0, 1.08, .29), (.19, 1.08, .27)],
            [(-.19, 1.2, .27), (0, 1.2, .29), (.19, 1.2, .27)], glow, node)

        node = a.node(f'OasisPalm_{variant:02}', root)
        lean = math.sin(phase) * .52
        h = 2.6 + (variant % 5) * .32
        loft(a, 'Living palm trunk', [(0, 0, 0, .19, .17), (lean * .4, h * .4, 0, .15, .13),
            (lean, h, 0, .12, .1)], bark, node, 12, variant)
        for leaf in range(5 + variant % 3):
            angle = leaf * math.tau / (5 + variant % 3)
            dx, dz = math.cos(angle), math.sin(angle)
            ribbon(a, 'Palm canopy', [(lean, h, 0), (lean + dx * .75, h + .4, dz * .5),
                (lean + dx * 1.8, h - .28, dz * 1.2)],
                [(lean, h, 0), (lean + dx * .75 - dz * .28, h + .27, dz * .5 + dx * .28),
                 (lean + dx * 1.8, h - .28, dz * 1.2)], foliage, node)

        node = a.node(f'OasisCanopy_{variant:02}', root)
        for trunk in (-.42, .48):
            loft(a, 'Oasis tree branch', [(trunk, 0, 0, .13, .12),
                (trunk * .85, 1.2, 0, .13, .11), (trunk * .42, 2.45, 0, .08, .09)], bark, node, 12)
        for leaf in range(3 + variant % 3):
            x = (leaf - 1.5) * .38
            loft(a, 'Oasis tree crown', [(x, 2, 0, .24, .23),
                (x, 2.5 + .1 * (leaf % 3), 0, .65, .4),
                (x, 3 + .09 * (leaf % 2), 0, .33, .26), (x, 3.14, 0, .01, .01)], foliage, node, 14, leaf)

        node = a.node(f'OasisLantern_{variant:02}', root)
        loft(a, 'Lantern standard', [(0, 0, 0, .06, .06), (0, 1.9 + .1 * (variant % 4), 0, .05, .05)], bark, node, 10)
        loft(a, 'Hanging light', [(.26, 1.15, 0, .04, .04), (.26, 1.45, 0, .22, .21),
            (.26, 1.77, 0, .18, .18), (.26, 1.83, 0, .05, .05)], glow, node, 12)
        ribbon(a, 'Lantern bracket', [(0, 1.85, 0), (.27, 1.85, 0)],
            [(0, 1.9, 0), (.27, 1.9, 0)], stone, node)

        node = a.node(f'OasisGarden_{variant:02}', root)
        for flower_index in range(4 + variant % 4):
            x = (flower_index - 2.5) * .18
            h = .38 + .07 * ((flower_index + variant) % 4)
            loft(a, 'Wildflower stems', [(x, 0, 0, .017, .016),
                (x + .05, h, 0, .013, .012)], foliage, node, 8)
            loft(a, 'Wildflower blooms', [(x + .05, h - .08, 0, .08, .065),
                (x + .05, h + .02, 0, .12, .08), (x + .05, h + .12, 0, .012, .01)], glow, node, 10)

    # Rare, immediately recognizable silhouettes for each stage of the journey.
    balloon = a.node('DesertBalloon', root)
    loft(a, 'Balloon basket', [(0, .3, 0, .33, .27), (0, .65, 0, .43, .33)], bark, balloon, 16)
    for x, z in ((-.36, -.2), (-.36, .2), (.36, -.2), (.36, .2)):
        limb(a, 'Balloon basket', [(x, .6, z, .014), (x * 1.25, 1.1, z * 1.2, .014), (x * 1.5, 1.62, z * 1.5, .014)],
             bark, balloon, 5, 1)
    # Its gores swell between the seams.
    sewn(a, 'Sail balloon', [(0, 1.5, 0, .3, .28, .02), (0, 1.75, 0, .5, .47, .04), (0, 2.3, 0, .93, .88, .05),
        (0, 2.95, 0, 1.16, 1.1, .05), (0, 3.55, 0, 1.06, 1., .05), (0, 4.05, 0, .66, .62, .04),
        (0, 4.26, 0, .28, .26, .02), (0, 4.3, 0, .01, .01, 0)], glow, balloon, 48, 3, (12, 0))
    gate = a.node('CanyonGate', root)
    for side in (-1, 1):
        loft(a, 'Canyon gate tower', [(side * 1.45, -.4, 0, .69, .55),
            (side * 1.28, 3.4, 0, .55, .45), (side * 1.28, 4.2, 0, .82, .6)], stone, gate, 20)
    loft(a, 'Canyon gate roof', [(0, 3.36, 0, 2.05, .48), (0, 3.78, 0, 2.1, .53)], stone, gate, 20)
    oasis_ruin = a.node('OasisSanctuary', root)
    loft(a, 'Sanctuary dome', [(0, 0, 0, 1.18, .85), (0, 1.4, 0, 1.22, .85),
        (0, 2.4, 0, 1.12, .83), (0, 3.25, 0, .72, .65), (0, 3.58, 0, .05, .05)], stone, oasis_ruin, 20)
    for side in (-1, 1):
        loft(a, 'Sanctuary side pillars', [(side * 1.15, -.3, 0, .22, .2),
            (side * 1.15, 2.25, 0, .2, .2)], glow, oasis_ruin, 12)

    # Moonlit ruins (GAME-026). Appended last so every earlier node, mesh and
    # buffer range keeps its index; both reuse the shared 'Sculpted stone'.
    # RuinsPier: unit height along +Y from its base (y = 0), meant to be scaled
    # on Y only and instanced along the aqueduct. Proportions read well for
    # Y scales of roughly 3-8.
    pier = a.node('RuinsPier', root)
    faceted_lathe(a, 'Aqueduct pier', [(0, .4), (.04, .4), (.1, .29), (.9, .26), (.95, .36), (1, .36)],
                  stone, pier, 8, 4)

    # RuinsMoonGate: a circular gate of wedge stones seated in two plinths.
    # One voussoir has fallen out of the upper-right quarter and lies at the
    # foot of the right plinth. Front faces look down +Z.
    moon_gate = a.node('RuinsMoonGate', root)
    center, inner, outer, depth, count, missing = (0, 2.55), 1.62, 2.18, .3, 16, 14
    step = math.tau / count
    joint = .02
    stones = [], [], []
    for index in range(count):
        middle = math.pi / 2 + index * step
        rustic = .16 if index == 0 else .05 * (index % 2)
        if index == missing:
            # Stand the stone up (extrados on top), then lay it over on its face at
            # the foot of the right plinth, half sunk into the sand.
            spin = math.pi / 2 - middle
            tilt, yaw = -1.25, .55

            def fallen(point, spin=spin, tilt=tilt, yaw=yaw, middle=middle):
                x, y, z = point[0] - center[0], point[1] - center[1], point[2]
                x, y = x * math.cos(spin) - y * math.sin(spin), x * math.sin(spin) + y * math.cos(spin)
                y -= (inner + outer) / 2
                y, z = y * math.cos(tilt) - z * math.sin(tilt), y * math.sin(tilt) + z * math.cos(tilt)
                x, z = x * math.cos(yaw) + z * math.sin(yaw), -x * math.sin(yaw) + z * math.cos(yaw)
                return (x + 2.95, y + .17, z + .15)
            voussoir(*stones, center, middle - step / 2 + joint, middle + step / 2 - joint,
                     inner, outer, depth, transform=fallen)
            continue
        voussoir(*stones, center, middle - step / 2 + joint, middle + step / 2 - joint,
                 inner - .03 * (index % 3 == 1), outer + rustic, depth + (.04 if index == 0 else 0))
    for side in (-1, 1):
        x = side * 1.78
        box(*stones, (x, .09, 0), (.56, .09, .52))      # footing step
        box(*stones, (x, .74, 0), (.46, .56, .42))      # plinth body
        box(*stones, (x, 1.375, 0), (.54, .075, .5))    # overhanging cap
    a.mesh('Moon gate masonry', *stones, stone, moon_gate)
    a.save()


def sky():
    # environment/ only borrows the geometry, and gives it a material of its own.
    a = Asset('sky')
    surface = a.material('Painted atmosphere', (1, 1, 1), roughness=1)
    a.doc['materials'][surface]['extensions'] = {'KHR_materials_unlit': {}}
    a.doc['extensionsUsed'] = ['KHR_materials_unlit']
    root = a.node('Sky')
    plane(a, 'Sky gradient', [(-1, -1, 0), (1, -1, 0), (-1, 1, 0), (1, 1, 0)], surface, root)
    a.save()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Build Journey GLB assets')
    parser.add_argument('--sky-only', action='store_true', help='Regenerate only sky.glb')
    parser.add_argument('--scenery-only', action='store_true', help='Regenerate only scenery.glb')
    parser.add_argument('--rider-only', action='store_true', help='Regenerate only rider.glb')
    args = parser.parse_args()
    if args.sky_only + args.scenery_only + args.rider_only > 1:
        parser.error('--sky-only, --scenery-only and --rider-only are mutually exclusive')
    if args.rider_only:
        rider()
    elif args.scenery_only:
        scenery()
    elif args.sky_only:
        sky()
    else:
        rider()
        rocks()
        landscape()
        scenery()
        sky()
