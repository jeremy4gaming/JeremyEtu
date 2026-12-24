"""Build original, self-contained glTF 2.0 assets for Journey (stdlib only).

Run from anywhere: python3 tools/build_journey_assets.py [--sky-only | --scenery-only | --rider-only]
The meshes and PNG material maps (except the texture-free sky) are authored here;
no third-party downloads.
"""
import argparse
import json
import math
import random
import struct
import zlib
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / 'Scripts/journey/models'


def png_texture(kind, size=1024):
    rng = random.Random(1729 if kind == 'cloth' else 916)
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)  # PNG filter: none
        for x in range(size):
            noise = rng.randrange(-17, 18)
            if kind == 'cloth':
                weave = (12 if x % 12 < 6 else -12) + (9 if y % 12 < 6 else -9)
                c = max(0, min(255, 192 + weave + noise))
                pixels.extend((c, c - 8, c - 5, 255))
            else:
                grain = (math.sin(y * .024 + math.sin(x * .011) * 1.2) * 9
                         + math.sin(y * .085 + x * .015) * 4)
                c = max(0, min(255, int(175 + grain + noise * .55)))
                pixels.extend((c, int(c * .81), int(c * .67), 255))

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))

    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(bytes(pixels), 7)) + chunk(b'IEND', b''))


def detail_texture(kind, channel, size=512):
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            # Seamless woven threads or worn horizontal sandstone strata.
            if kind == 'cloth':
                dx = math.cos(x * math.tau / 12) * .27
                dy = math.cos(y * math.tau / 12) * .27
            else:
                dx = math.cos(x * math.tau / size * 9) * .12
                dy = math.cos(y * math.tau / size * 20 + math.sin(x * math.tau / size * 4)) * .35
            if channel == 'normal':
                nx, ny, nz = -dx, -dy, 1
                magnitude = math.sqrt(nx * nx + ny * ny + nz * nz)
                pixels.extend(tuple(round((v / magnitude * .5 + .5) * 255) for v in (nx, ny, nz)) + (255,))
            else:
                roughness = round(215 + (dx + dy) * 18)
                pixels.extend((0, roughness, 0, 255))
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(bytes(pixels), 7)) + chunk(b'IEND', b''))


def landscape_texture(kind, size=1024):
    rng = random.Random(415 if kind == 'sand' else 819)
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            bands = math.sin(y * .085 + 2 * math.sin(x * .013)) * 8
            detail = rng.randrange(-12, 13)
            value = max(0, min(255, round(195 + bands + detail)))
            pixels.extend((value, round(value * (.86 if kind == 'sand' else .92)),
                           round(value * (.7 if kind == 'sand' else .83)), 255))
    return pack_png(pixels, size)


def pack_png(pixels, size):
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(bytes(pixels), 7)) + chunk(b'IEND', b''))


class Asset:
    def __init__(self, name, kind, color_texture=None, include_textures=True):
        self.name = name
        self.binary = bytearray()
        self.doc = {'asset': {'version': '2.0', 'generator': 'Journey original asset builder'},
                    'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [],
                    'materials': [], 'buffers': [], 'bufferViews': [], 'accessors': [],
                    'images': [], 'textures': [], 'samplers': ([{'wrapS': 10497, 'wrapT': 10497,
                                                                'magFilter': 9729, 'minFilter': 9987}]
                                                               if include_textures else [])}
        self.pending = {}
        if include_textures:
            for source in (color_texture or png_texture(kind), detail_texture(kind, 'normal'), detail_texture(kind, 'roughness')):
                view = self.view(source)
                self.doc['images'].append({'bufferView': view, 'mimeType': 'image/png'})
                self.doc['textures'].append({'sampler': 0, 'source': len(self.doc['images']) - 1})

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

    def accessor(self, values, components, component_type=5126, target=34962):
        fmt = 'f' if component_type == 5126 else 'I'
        raw = struct.pack('<' + fmt * len(values), *values)
        accessor = {'bufferView': self.view(raw, target), 'componentType': component_type,
                    'count': len(values) // components, 'type': {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3'}[components]}
        if components == 3 and component_type == 5126:
            accessor['min'] = [min(values[i::3]) for i in range(3)]
            accessor['max'] = [max(values[i::3]) for i in range(3)]
        self.doc['accessors'].append(accessor)
        return len(self.doc['accessors']) - 1

    def material(self, name, color, textured=False, metallic=0, roughness=.86):
        pbr = {'baseColorFactor': [*color, 1], 'metallicFactor': metallic, 'roughnessFactor': roughness}
        if textured:
            pbr['baseColorTexture'] = {'index': 0}
            pbr['metallicRoughnessTexture'] = {'index': 2}
        material = {'name': name, 'pbrMetallicRoughness': pbr, 'doubleSided': True}
        if textured:
            material['normalTexture'] = {'index': 1, 'scale': .45}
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
        primitive = {'attributes': {'POSITION': self.accessor(flat(vertices), 3),
                                    'NORMAL': self.accessor(flat(normals), 3),
                                    'TEXCOORD_0': self.accessor(flat(uvs), 2)},
                     'indices': self.accessor(flat(faces), 1, 5125, 34963), 'material': material}
        self.doc['meshes'].append({'name': name, 'primitives': [primitive]})
        child = self.node(name, parent)
        self.doc['nodes'][child]['mesh'] = len(self.doc['meshes']) - 1

    def save(self):
        for (parent, material, _), (name, vertices, uvs, faces) in self.pending.items():
            self.emit_mesh(name, vertices, uvs, faces, material, parent)
        self.pending.clear()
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


def rider():
    a = Asset('rider', 'cloth')
    cloth = a.material('woven coat', (.18, .26, .32), True)
    trim = a.material('embroidered hem', (.7, .43, .22), True)
    leather = a.material('weathered leather', (.35, .21, .16), True)
    skin = a.material('face', (.83, .57, .42), roughness=.78)
    metal = a.material('brass', (.69, .49, .21), metallic=.72, roughness=.29)
    glass = a.material('goggle glass', (.18, .49, .5), metallic=.28, roughness=.17)
    deck = a.material('carved sandboard', (.72, .48, .25), True, roughness=.48)
    root = a.node('Traveler')
    board = a.node('Board', root)
    loft(a, 'Sandboard', [(-.04, -.52, 0, .02, .05), (0, -.48, 0, .82, .27),
                          (0, -.43, 0, .88, .29), (0, -.38, 0, .8, .26), (0, -.35, 0, .02, .05)], deck, board, 32)
    ribbon(a, 'Sandboard upper deck', [(-.94, -.23, .31), (-.65, -.3, .34),
                                       (0, -.31, .34), (.65, -.3, .34), (.94, -.23, .31)],
           [(-.94, -.23, .79), (-.65, -.3, .82), (0, -.31, .82),
            (.65, -.3, .82), (.94, -.23, .79)], deck, board)
    for x in (-.48, .48):
        loft(a, 'Board inlay', [(x, -.35, .16, .08, .02), (x, -.33, .16, .11, .035),
                                (x, -.31, .16, .08, .02)], metal, board, 16)
    legs = a.node('Legs', root)
    for x, dx in ((-.18, -.06), (.18, .07)):
        loft(a, 'Tailored trouser', [(x + dx, -.34, 0, .105, .12), (x, -.16, 0, .13, .14),
                                    (x, .15, -.02, .16, .15), (x, .25, -.02, .11, .11)], cloth, legs)
        loft(a, 'Boot', [(x + dx + .05, -.46, .1, .13, .12), (x + dx + .06, -.39, .1, .24, .15),
                         (x + dx, -.3, .07, .16, .13), (x + dx, -.25, .05, .09, .09)], leather, legs)
    torso = a.node('Torso', root)
    loft(a, 'Fitted travel coat', [(0, .05, 0, .32, .23), (0, .12, 0, .37, .26),
                                  (.015, .36, 0, .29, .23), (0, .66, 0, .26, .22),
                                  (0, .91, 0, .22, .18), (0, .96, 0, .08, .08)], cloth, torso, 40)
    loft(a, 'Coat border', [(0, .06, 0, .34, .245), (0, .1, 0, .36, .26),
                            (0, .14, 0, .35, .25)], trim, torso, 40)
    loft(a, 'Leather satchel', [(-.18, .24, -.2, .12, .07), (-.18, .5, -.25, .24, .14),
                                (-.18, .73, -.22, .19, .13), (-.18, .79, -.21, .04, .04)], leather, torso)
    loft(a, 'Neck wrap', [(0, .84, .02, .22, .2), (0, .96, .02, .25, .21),
                          (0, 1.02, .02, .21, .18)], trim, torso, 32)
    loft(a, 'Face', [(.07, 1.02, .07, .09, .12), (.07, 1.13, .07, .19, .19),
                      (.07, 1.3, .06, .2, .19), (.07, 1.39, .04, .12, .12),
                      (.07, 1.41, .04, .015, .015)], skin, torso, 32)
    loft(a, 'Hood', [(.03, 1.07, -.04, .22, .19), (.04, 1.23, -.05, .27, .23),
                      (.05, 1.38, -.05, .25, .22), (.06, 1.48, -.04, .13, .13),
                      (.06, 1.5, -.04, .01, .01)], cloth, torso, 32)
    for x in (-.055, .17):
        loft(a, 'Goggle rim', [(x, 1.26, .219, .09, .015), (x, 1.26, .235, .105, .02),
                              (x, 1.26, .25, .09, .012)], metal, torso, 24)
        loft(a, 'Goggle lens', [(x, 1.25, .251, .075, .012), (x, 1.27, .255, .075, .012)], glass, torso, 24)
    arms = {}
    for label, x in (('LeftArm', -.35), ('RightArm', .35)):
        # Pivot at the shoulder (GAME R2 grab/wing poses): the node carries the
        # shoulder translation and the sleeve/glove are authored relative to it,
        # so the rest silhouette is unchanged while rotation.z now swings the arm.
        arm = arms[label] = a.node(label, root)
        a.doc['nodes'][arm]['translation'] = [x, SHOULDER_Y, 0]
        local = lambda rings: [(px - x, py - SHOULDER_Y, pz, rx, rz) for px, py, pz, rx, rz in rings]
        loft(a, 'Coat sleeve', local([(x * 1.35, .16, .08, .085, .09), (x * 1.3, .35, .06, .11, .12),
                                      (x, .67, 0, .14, .14), (x, .8, 0, .12, .12)]), cloth, arm)
        loft(a, 'Glove', local([(x * 1.35, .08, .1, .03, .03), (x * 1.35, .16, .08, .105, .105),
                                (x * 1.35, .25, .07, .09, .09)]), leather, arm)
    scarf = a.node('Scarf', root)
    ribbon(a, 'Windblown scarf', [(-.08, .91, .2), (-.35, .92, .23), (-.8, 1.02, .23), (-1.3, 1.11, .24)],
           [(-.08, .75, .2), (-.35, .77, .23), (-.8, .86, .23), (-1.3, .98, .24)], trim, scarf)
    hand_wing(a, arms['RightArm'], cloth, leather, metal)
    a.save()


# Shoulder pivot height and the glove centre relative to the RightArm pivot
# (mirror x for LeftArm). Rider.js keeps matching constants for the poses.
SHOULDER_Y = .76
GRIP = (.1225, -.6, .08)
WING_SPAN = 1.43  # grip-to-grip distance with both arms raised (Rider.js WING_RAISE)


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
    a = Asset('sandstone', 'rock')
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
    a = Asset('landscape', 'rock', landscape_texture('sand'))
    sand = a.material('Wind carved sand', (.92, .74, .58), True)
    cliff = a.material('Buried sandstone', (.68, .52, .46), True)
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
        for col in range(65):
            x = 48 * col / 64
            phase = x * math.tau / 48
            crest = (math.sin(phase + layer * 1.9) * .38 +
                     max(0, math.cos(phase * 2 + layer * 1.3)) ** 5) * height
            for row in range(6):
                vertices.append((x, crest + 1.2 - row * 9, depth - row * .2))
                uvs.append((x / 30, row / 5))
        for col in range(64):
            for row in range(5):
                i = col * 6 + row
                faces.extend(((i, i + 6, i + 1), (i + 6, i + 7, i + 1)))
        a.mesh(f'Distant ridge {layer}', vertices, uvs, faces, cliff, root)
    a.save()


def scenery():
    a = Asset('scenery', 'rock', landscape_texture('rock'))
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
    loft(a, 'Sail balloon', [(0, 1.5, 0, .08, .08), (0, 2.2, 0, .72, .67),
        (0, 3.25, 0, .86, .82), (0, 4.15, 0, .28, .28), (0, 4.3, 0, .01, .01)], glow, balloon, 20)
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
    # Environment.js borrows only Sky_gradient.geometry and supplies its own
    # procedural MeshBasicNodeMaterial; embedding PNG maps wastes download/parse time.
    a = Asset('sky', 'rock', include_textures=False)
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
