"""Build an original two-bedroom apartment, in metres with Blender +Y north."""
import argparse
import json
import sys
from functools import cache
from math import cos, pi, sin
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

parser = argparse.ArgumentParser()
parser.add_argument("--out", required=True, type=Path)
out = parser.parse_args(sys.argv[sys.argv.index("--") + 1:]).out.resolve()
config = Path(__file__).parent / "config"
home = json.loads((config / "home.json").read_text(encoding="utf-8"))
bpy.ops.wm.read_factory_settings(use_empty=True)


@cache
def material(hex_color):
    m = bpy.data.materials.new(hex_color)
    if m.node_tree is None:
        m.use_nodes = True
    color = [((int(hex_color[i:i+2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4)]
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = .68
    if hex_color == glass:
        shader.inputs["Alpha"].default_value = .27
        m.surface_render_method = 'BLENDED'
    return m


@cache
def geometry(size, bevel, color, shape):
    bm = bmesh.new()
    if shape == 'box':
        bmesh.ops.create_cube(bm, size=1)
    elif shape == 'round':
        bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=.5, radius2=.5, depth=1)
    else:
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=.5)
    bm.transform(Matrix.Diagonal((*size, 1)))
    if bevel:
        bm.normal_update()
        edges = [e for e in bm.edges if e.calc_face_angle() > .5]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, profile=.5, segments=3, affect='EDGES', clamp_overlap=True)
    bm.normal_update()
    for face in bm.faces:
        face.smooth = shape == 'oval' or (shape == 'round' and len(face.verts) == 4) or max(map(abs, face.normal)) < .999
    mesh = bpy.data.meshes.new(shape)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material(color))
    return mesh


def box(name, x, y, z, w, d, h, color, bevel=0, rotation=(0, 0, 0), shape='box'):
    obj = bpy.data.objects.new(name, geometry((w, d, h), bevel, color, shape))
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (x, y, z)
    obj.rotation_euler = rotation
    return obj


def disc(name, x, y, z, width, h, color, bevel=0, rotation=(0, 0, 0)):
    return box(name, x, y, z, width, width, h, color, bevel, rotation, 'round')


def plant(x, y, z=0, scale=1):
    s = scale
    disc("Pot", x, y, z + .145*s, .30*s, .29*s, cream, .025*s)
    disc("Soil", x, y, z + .29*s, .25*s, .01*s, dark)
    for i in range(13):
        a = 2.4*i
        length = (.34 + .038*i)*s
        tilt = 1.32 - i*.085
        r = length*sin(tilt)/2
        box("Foliage", x + r*cos(a), y + r*sin(a), z + .28*s + length*cos(tilt)/2,
            .065*s, .19*s, length, (pine, sage, moss)[i%3], 0, (0, tilt, a), 'oval')


dark, walnut, oak, birch = '35363a', '80563f', 'c49261', 'e6c8a5'
ivory, cream, stone, glass = 'f7f4ec', 'eee2cd', 'b8bbb5', '9ac4cc'
pine, sage, moss = '235851', '8aa99b', '60855d'
clay, gold, ink, denim = 'c26642', 'db9e4b', '253945', '597a95'

# A backing slab and matching floor are used for room picking and ceiling generation.
for room, tag in zip(["客餐厅", "主卧", "次卧", "厨房", "卫生间"], ["Living", "Main", "Guest", "Kitchen", "Bath"]):
    left, right, bottom, top = home["areas"][room]
    x, y = (left + right)/2, (top + bottom)/2
    w, d = right - left, top - bottom
    box(tag + "_Floor_shadow", x, y, -.158, w, d, .176, walnut)
    box(tag + "_Floor", x, y, -.043, w, d, .054, 'b9ab96')
    wet = tag in ("Kitchen", "Bath")
    palette = ('d5d5ca', 'dadacf', 'd0d2cb') if wet else ('e1c4a0', 'dec09b', 'e6c9a8')
    width, depth = (.575, .575) if wet else (1.5, .18)
    for i in range(int(d/depth) + 1):
        a = left if wet else left - (i%3)*.5
        b = bottom + i*depth
        while a < right:
            head, tail = max(left, a), min(right, a + width)
            if tail - head > .01 and top - b > .01:
                length = min(depth, top - b)
                box("Tile" if wet else "Board", (head+tail)/2, b+length/2, -.008,
                    tail-head-.003, length-.003, .016, palette[(i + round(a))%3])
            a += width


def wall(side, axis, a, b, low=0, high=2.65):
    """Keep a low base visible when the near wall is cut away."""
    def part(name, z0, z1):
        along = side in "NS"
        c = (a+b)/2
        box(name, c if along else axis, axis if along else c, (z0+z1)/2,
            b-a if along else .12, .12 if along else b-a, z1-z0, ivory)
    if low == 0:
        low = .98 if abs(axis) < 2 else .17
        part("WallBase", 0, low)
    # Retain the two sections behind the bath mirror and the air conditioner.
    if axis == -1.5 or (axis == 1.1 and a == -4.68):
        part("Wall", low, high)
    else:
        part(f"Cut_{side}_Wall", low, high)


def partition(side, axis, left, right, opening, end):
    wall(side, axis, left, opening)
    wall(side, axis, end, right)
    wall(side, axis, opening, end, 2.14)
    for edge in (opening, end):
        box(f"Cut_{side}_Frame", edge if side == "S" else axis, axis if side == "S" else edge,
            1.07, .055 if side == "S" else .155, .155 if side == "S" else .055, 2.14, oak)


wall("W", -4.74, -3.58, 3.58)
wall("E", 4.74, -3.58, 3.58)
partition("S", 1.1, -4.68, -1.5, -3.33, -1.8)
partition("S", 1.1, -1.5, .8, -.78, .12)
wall("E", -1.5, 1.16, 3.58)
partition("E", .8, -3.58, .1, -1.33, -.4)
partition("E", .8, .1, 3.58, .2, 1.04)
wall("S", .1, .86, 4.68)
partition("S", -3.64, -.95, .8, -.51, .55)
box("Cut_S_Entry", .02, -3.64, 1.07, 1.03, .07, 2.14, walnut, .012)
box("Cut_S_Handle", .36, -3.58, .97, .18, .055, .04, gold, .01)
windows = json.loads((config / "solar-site.json").read_text(encoding="utf-8"))["windows"]
for face, left, right in [("N", -4.8, 4.8), ("S", -4.8, -.95), ("S", .8, 4.8)]:
    y = 3.64 if face == "N" else -3.64
    for _, side, a, b, _, low, high in sorted(windows, key=lambda w: w[2]):
        if side != face or a < left or b > right:
            continue
        wall(face, y, left, a)
        wall(face, y, a, b, 0, low)
        wall(face, y, a, b, high)
        for z in (low, high):
            box(f"Cut_{face}_Sill", (a+b)/2, y, z, b-a, .145, .046, birch)
        for x in (a, (a+b)/2, b):
            box(f"Cut_{face}_Mullion", x, y, (low+high)/2, .045, .07, high-low, ink)
        box(f"Cut_{face}_Pane", (a+b)/2, y, (low+high)/2, b-a, .012, high-low, glass)
        left = b
    if left < right:
        wall(face, y, left, right)

# The blind's moving pieces have separate origins for lift and tilt.
box("Track", -2.45, -3.5, 2.47, 3.08, .11, .08, walnut)
for x in (-3.96, -.94):
    box("BlindPost", x, -3.55, 1.25, .043, .059, 2.49, walnut)
for i in range(24):
    box(f"Cover_Blind_Slat_{i+1:02}", -2.45, -3.5, 2.42 - i*.085, 3, .043, .018, birch)
for side, x in [("Left", -3.74), ("Right", -1.16)]:
    box("Cover_Blind_Cord_" + side, x, -3.5, 1.42, .008, .008, 2.02, walnut)
box("Cover_Blind_Rail", -2.45, -3.5, .42, 3.01, .063, .035, oak)

for tag, _, _, x, y, z, *_ in home["fixtures"]:
    if tag == "Dining":
        disc("Pendant", x, y, 2.25, .015, .80, dark)
        disc("Shade", x, y, 1.88, .46, .15, clay, .048)
        disc("Light_Dining", x, y, z, .34, .072, ivory, .031)
    else:
        width = .34 if tag in ("Kitchen", "Bath") else .52
        disc("CeilingSpot_" + tag, x, y, 2.624, width+.04, .05, oak, .012)
        disc("Light_" + tag, x, y, z, width, .056, ivory, .021)
box("HVAC_Living", -3.96, .915, 2.33, 1.12, .24, .33, ivory, .047)
box("HVAC_Living_Outlet", -3.96, .794, 2.24, .96, .018, .068, dark, .006)
box("HVAC_Living_Return", -3.96, .934, 2.495, .92, .125, .012, stone)

# Living area, with a low sectional and a contrasting media wall.
box("Rug", -2.62, -1.98, .016, 2.91, 2.38, .032, cream, .015)
for x in (-3.76, -1.49):
    for i in range(3):
        box("Weave", x + .054*i, -1.98, .033, .021, 2.34, .002, sage)
box("Sofa", -3.91, -1.91, .20, .94, 2.42, .32, pine, .075)
box("Backrest", -4.29, -1.91, .54, .24, 2.38, .76, pine, .09)
for i in range(3):
    y = -2.62 + .71*i
    box("Seat", -3.77, y, .385, .83, .697, .205, sage, .074)
    box("Back", -4.09, y, .707, .218, .69, .483, sage, .085, (0, -.17, 0))
for y in (-3.06, -.76):
    box("Arm", -3.88, y, .416, .99, .17, .48, pine, .067)
for i, y in enumerate([-2.78, -1.44, -1.1]):
    box("Cushion", -3.88, y, .66, .2, .4, .4, (gold, cream, clay)[i], .085, (.2, -.29, i*.15))
plant(-4.18, -.24, scale=1.31)
# Three abstract prints on the wall behind the sofa.
for y, color, dz in [(-2.56, clay, .105), (-1.91, pine, -.085), (-1.26, gold, .055)]:
    box("Cut_W_Frame", -4.659, y, 1.57, .041, .537, .768, walnut)
    box("Cut_W_Print", -4.634, y, 1.57, .013, .491, .725, cream)
    disc("Cut_W_Disc", -4.624, y, 1.57+dz, .334, .008, color, 0, (0, pi/2, 0))
    box("Cut_W_Band", -4.615, y, 1.456, .01, .336, .056, ink)
for x, y, width, z, color in [(-2.56, -2.17, .89, .36, oak), (-2.21, -1.59, .526, .478, cream)]:
    disc("Base", x, y, z/2, .37, z, walnut, .014)
    disc("CoffeeTable", x, y, z, width, .06, color, .012)
plant(-2.23, -1.56, .508, .31)
for i, color in enumerate([ink, ivory]):
    box("Book", -2.64, -2.16, .41 + .04*i, .21, .294, .04, color, .006, (0, 0, -.22 + .28*i))
disc("Ottoman", -1.49, -2.78, .221, .575, .432, clay, .076)
box("Console", .475, -2.52, .282, .477, 1.99, .403, oak, .021)
for y in [-3.16, -2.52, -1.88]:
    box("Drawer", .23, y, .282, .037, .63, .345, birch, .009)
for i in range(21):
    box("Slat", .69, -3.46 + i*.09, .95, .05, .052, 1.9, oak, .008)
box("Living_Screen", .613, -2.54, 1.125, .067, 1.579, .912, ink, .02)
plant(.42, -3.29, .484, .43)
box("Living_Air", .017, -1.54, .342, .321, .317, .68, ivory, .048)
disc("Living_Vent", .017, -1.54, .685, .255, .017, dark)
for i in range(5):
    disc("Filter", .017, -1.54, .696 + .001*i, .212 - .036*i, .002, stone if i%2 else ink)

# Round dining table and four chairs.
disc("Pedestal", -1.68, .07, .371, .283, .74, walnut, .02)
disc("DiningTable", -1.68, .07, .759, 1.085, .058, birch, .019)
plant(-1.68, .07, .789, .35)
for i in range(4):
    a = pi/4 + i*pi/2
    x, y = -1.68 + .732*cos(a), .07 + .732*sin(a)
    for xoff in (-.122, .122):
        for yoff in (-.122, .122):
            disc("Leg", x + xoff, y + yoff, .217, .033, .435, walnut)
    disc("Seat", x, y, .454, .425, .081, clay, .023)
    box("ChairBack", x+.188*cos(a), y+.188*sin(a), .65, .065, .38, .37, oak, .031, (0, .12, a))
    disc("Plate", -1.68 + .357*cos(a), .07 + .357*sin(a), .8, .232, .024, ivory, .011)

# Bedrooms share the same trim, with different bedding and storage.
def bed(x, y, width, color):
    box("Runner", x, y-.28, .016, width+.73, 2.31, .032, cream, .014)
    box("BedBack", x, y+1.055, .56, width+.17, .115, 1.109, walnut, .05)
    box("Frame", x, y, .214, width+.099, 2.08, .362, oak, .056)
    box("Mattress", x, y, .466, width, 2.01, .266, ivory, .09)
    box("Duvet", x, y-.304, .61, width+.05, 1.458, .216, color, .094)
    box("TurnDown", x, y+.35, .69, width+.083, .205, .126, cream, .045)
    box("Throw", x, y-.72, .692, width+.088, .397, .125, clay, .044)
    for i in (-1, 1):
        box("Pillow", x+i*width/4, y+.723, .68, width*.47, .45, .223, ivory, .094, (.143, 0, i*.034))
    for i in (-1, 1) if width > 1.5 else (-1,):
        bx = x+i*(width/2+.368)
        box("Bedside", bx, y+.756, .28, .473, .478, .54, oak, .028)
        disc("ReadingLamp", bx, y+.756, .703, .093, .31, gold, .014)
        disc("Shade", bx, y+.756, .863, .246, .182, cream, .018)


bed(3.18, -1.084, 1.73, sage)
bed(3.91, 2.45, 1.19, denim)
box("Wardrobe", 1.155, -2.475, 1.148, .577, 1.932, 2.29, birch, .02)
for i in range(4):
    y = -3.2 + .482*i
    box("Front", 1.443, y, 1.165, .039, .472, 2.2, cream)
    box("Handle", 1.48, y+(-1)**i*.149, 1.05, .035, .028, .456, walnut)
plant(4.26, -3.04, scale=1.33)
box("Cut_S_Canvas", 3.18, .017, 1.707, 1.427, .04, .792, cream)
disc("Cut_S_Sun", 3.48, -.013, 1.8, .326, .015, clay, 0, (pi/2, 0, 0))
for i, color in enumerate([pine, sage, oak]):
    box("Cut_S_Landscape", 3.18, -.026-.027*i, 1.426+i*.057, 1.367, .028, .062, color)
box("Desk", 2.05, 3.227, .77, 1.778, .637, .062, oak, .019)
for x in (1.31, 2.792):
    box("Trestle", x, 3.227, .377, .083, .57, .75, walnut)
box("Laptop", 2.08, 3.18, .816, .438, .286, .03, ink, .007)
box("Monitor", 2.08, 3.34, .954, .438, .023, .281, ink, .007, (-.144, 0, 0))
plant(1.42, 3.241, .801, .5)
disc("OfficeChair", 2.084, 2.59, .457, .484, .113, denim, .047)
disc("Stem", 2.084, 2.59, .217, .062, .416, dark)
disc("Foot", 2.084, 2.59, .033, .433, .059, dark)
box("SeatBack", 2.084, 2.366, .758, .478, .106, .557, denim, .042)
box("Bookcase", 2.34, .367, .597, 2.47, .396, 1.181, oak)
for z in (.26, .614, .96):
    box("Shelf", 2.34, .568, z, 2.362, .017, .289, walnut)
    for i in range(17):
        h = .175 + .018*(i%5)
        box("Book", 1.27+.089*i, .666, z-.143+h/2, .079, .204, h, (clay, sage, ink, gold, birch)[i%5])
plant(1.35, .365, 1.188, .57)

# L-shaped kitchen counter with inset appliances.
box("Counter", -3.11, 3.268, .449, 3.12, .6, .894, pine)
box("Counter", -4.37, 2.436, .449, .6, 1.065, .894, pine)
box("Stone", -3.11, 3.268, .925, 3.12, .637, .062, ivory, .016)
box("Stone", -4.37, 2.417, .925, .637, 1.054, .062, ivory, .016)
for i in range(5):
    box("Cabinet", -3.797+i*.496, 2.957, .48, .486, .034, .793, sage, .011)
box("Sink", -3.094, 3.231, .955, .715, .443, .022, ink, .01)
box("Basin", -3.094, 3.231, .965, .628, .363, .009, stone, .004)
disc("Tap", -3.094, 3.507, 1.093, .037, .299, dark)
box("Spout", -3.094, 3.417, 1.223, .039, .209, .044, dark, .012)
box("Hob", -4.36, 2.45, .957, .476, .771, .017, ink, .008)
for y in (2.254, 2.645):
    disc("Burner", -4.36, y, .97, .275, .012, stone)
    disc("Burner", -4.36, y, .979, .256, .012, dark)
for i in range(2):
    box("Cabinet", -4.061, 2.174+.521*i, .48, .034, .503, .793, sage, .011)
box("Cut_W_Hood", -4.434, 2.45, 1.714, .485, .903, .155, ink, .025)
box("Cut_W_Stack", -4.537, 2.45, 2.21, .283, .449, .87, dark, .019)
for i in range(3):
    disc("Jar", -4.36, 2.997+.174*i, 1.07, .144, .229, cream, .017)
    disc("Lid", -4.36, 2.997+.174*i, 1.199, .15, .031, oak, .009)
plant(-1.873, 3.274, .958, .5)
box("Kitchen_Fridge", -4.317, 1.537, .975, .672, .69, 1.95, stone, .044)
box("Seal", -3.971, 1.537, .69, .023, .665, .034, dark)
box("Pull", -3.95, 1.284, 1.18, .044, .045, .63, dark, .014)

# Shower glass, floating vanity, mirror and ceramic fixtures.
for i in range(8):
    for j in range(8):
        box("Cut_N_Tile", -1.28+i*.267, 3.571, .099+j*.199, .263, .016, .195,
            ('90ada4', '9ebbb2', '97b8b0')[(j+i*2)%3])
box("Tray", -.89, 3.029, .041, 1.068, 1.051, .078, ivory, .03)
box("ShowerGlass", -.91, 2.512, 1.083, 1.017, .022, 2.09, glass)
box("Cap", -.91, 2.512, 2.133, 1.031, .036, .031, ink, .006)
box("Valve", -1.318, 3.046, .948, .067, .288, .058, dark, .018)
disc("Riser", -1.35, 3.046, 1.213, .032, 1.903, dark)
box("Arm", -1.143, 3.046, 2.16, .448, .029, .031, dark)
disc("Shower", -.94, 3.046, 2.125, .271, .042, dark, .012)
box("Vanity", -1.19, 1.781, .579, .462, .971, .497, oak, .016)
box("Basin", -1.19, 1.781, .856, .478, .984, .093, ivory, .023)
box("Sink", -1.172, 1.781, .891, .346, .562, .039, stone, .017)
disc("Mixer", -1.352, 1.782, 1.015, .035, .258, ink)
box("Tap", -1.274, 1.782, 1.124, .179, .035, .038, ink, .009)
disc("Mirror", -1.409, 1.781, 1.559, .708, .036, '96b5bf', .013, (0, pi/2, 0))
box("Cistern", .36, 3.439, .411, .454, .219, .814, ivory, .054)
box("Toilet", .36, 3.091, .253, .428, .624, .463, ivory, .09)
box("Seat", .36, 3.091, .469, .445, .649, .079, cream, .034)
box("Mat", -.032, 1.88, .012, .675, .817, .022, sage, .009)

bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_yup=True)
