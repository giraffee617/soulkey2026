# Converts the "Realistic violin" Blender model (uploads_files_2252524_realistic-violin.blend)
# into public/models/violin.glb, with one node per part id from PLAN.md.
# The bow is kept from an existing GLB (its stick, hair, frog, screw and tip nodes).
#
# Usage (Blender 4.2 or newer, from the project folder):
#   blender -b -P scripts/model/convert-blend-violin.py -- <realistic-violin.blend> [<glb with the bow>]
# The bow GLB defaults to public/models/violin.glb, so running it again keeps the same bow.
#
# The source file is not committed (third-party asset); only the converted GLB is.
# The model names its pieces by object (VIOLIN, VIOLIN.005, Peg.001...), so this script maps
# them to part ids, splits the few objects that hold more than one part, and adds the parts
# the model doesn't have (nut, saddle, soundpost, bass bar) as simple shapes. F-holes and
# purfling are part of the top, so the site points them at the top (see violin-model.js).
import math
import os
import sys

import bpy  # before bmesh and mathutils, which come with it
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUTPUT = os.path.join(ROOT, "public", "models", "violin.glb")
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else os.environ.get("SOULKEY_MODEL_ARGS", "").split("|")
if not args or not args[0]:
    sys.exit("Usage: blender -b -P scripts/model/convert-blend-violin.py -- <realistic-violin.blend> [<glb with the bow>]")
BLEND = os.path.abspath(args[0])
BOW_GLB = os.path.abspath(args[1]) if len(args) > 1 and args[1] else OUTPUT

VIOLIN_LENGTH_CM = 59  # end button to scroll, like a real 4/4 violin and the previous model
BOW_PARTS = ["stick", "hair", "frog", "screw", "tip"]
TEXTURE_MAX_PX = 1024  # the source textures are 4K; 1K is plenty on a phone

# Most source objects are one part each. Objects holding several parts are split below.
OBJECT_PARTS = {
    "VIOLIN": "top",
    "VIOLIN.010": "back",
    "VIOLIN.009": "ribs",
    "VIOLIN.005": "neck",
    "VIOLIN.006": "fingerboard",
    "VIOLIN.007": "bridge",
    "Cube": "tailpiece",
    "Cube.001": "fine-tuners",
    "Cylinder.001": "fine-tuners",
    "VIOLIN.004": "chinrest",  # the chinrest's metal clamp
    "Peg.001": "pegs",
    "Peg.002": "pegs",
    "Peg.003": "pegs",
    "Peg.004": "pegs",
    "G-String": "string-g",
    "D-String": "string-d",
    "A-String": "string-a",
    "E-String": "string-e",
}
SPLIT_OBJECTS = ["VIOLIN.003", "VIOLIN.008"]  # chinrest + end button + tailgut; pegbox + scroll
# Heavy parts are simplified to about this many faces (the violin has about 79,000 in all).
FACE_BUDGET = {"back": 4000, "top": 5000, "bridge": 1200, "pegs": 2000, "chinrest": 2000, "tailpiece": 1500}
SMALL_PIECE = 50  # stray vertices left by the source's modifiers


# ---- Source pieces ----

def evaluated_mesh(obj):
    """The object's mesh with its modifiers applied, in world space."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
    mesh.transform(obj.matrix_world)
    return mesh


def face_pieces(bm):
    """Index of the connected piece of every face."""
    parent = list(range(len(bm.verts)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for edge in bm.edges:
        a, b = find(edge.verts[0].index), find(edge.verts[1].index)
        if a != b:
            parent[a] = b
    return [find(face.verts[0].index) for face in bm.faces]


def sub_mesh(mesh, keep, name):
    """A copy of `mesh` with only the faces whose index is in `keep`."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[face for face in bm.faces if face.index not in keep], context="FACES")
    bmesh.ops.delete(bm, geom=[vert for vert in bm.verts if not vert.link_faces], context="VERTS")
    result = bpy.data.meshes.new(name)
    bm.to_mesh(result)
    bm.free()
    for material in mesh.materials:
        result.materials.append(material)
    return result


def classify(mesh, rule):
    """Splits a mesh by rule(piece_box, piece_size, face_center) -> part id (or None to drop)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    pieces = face_pieces(bm)
    boxes = {}
    for face, piece in zip(bm.faces, pieces):
        for vert in face.verts:
            low, high = boxes.setdefault(piece, (Vector(vert.co), Vector(vert.co)))
            boxes[piece] = (Vector(map(min, low, vert.co)), Vector(map(max, high, vert.co)))
    sizes = {piece: sum(1 for p in pieces if p == piece) for piece in boxes}
    chosen = {}
    for face, piece in zip(bm.faces, pieces):
        part = rule(boxes[piece], sizes[piece], face.calc_center_median())
        if part:
            chosen.setdefault(part, set()).add(face.index)
    bm.free()
    return {part: sub_mesh(mesh, faces, part) for part, faces in chosen.items()}


bpy.ops.wm.open_mainfile(filepath=BLEND, load_ui=False, use_scripts=False)
objects = bpy.data.objects
parts = {}  # part id -> [mesh]


def add(part, mesh):
    parts.setdefault(part, []).append(mesh)


for name, part in OBJECT_PARTS.items():
    mesh = evaluated_mesh(objects[name])
    # Drop the few stray bits the top's and fingerboard's modifiers leave behind.
    for kept, piece_mesh in classify(mesh, lambda box, size, center, part=part: part if size >= SMALL_PIECE else None).items():
        add(kept, piece_mesh)

# The chinrest object also holds the end button (the small piece at the very bottom, in the middle)
# and the tailgut that loops from the tailpiece to it.
chinrest_mesh = evaluated_mesh(objects["VIOLIN.003"])


def chinrest_rule(box, size, center):
    if size > 2000:
        return "chinrest"
    if size > 300:
        return "end-button"
    return "tailpiece"


for part, mesh in classify(chinrest_mesh, chinrest_rule).items():
    add(part, mesh)

# The scroll object is the pegbox and the scroll in one piece: the pegbox holds the pegs,
# the scroll starts just above the highest peg. Its small second piece is a peg axle in the pegbox.
peg_top = max((objects[f"Peg.00{i}"].matrix_world @ Vector(corner)).y for i in range(1, 5) for corner in objects[f"Peg.00{i}"].bound_box)
SCROLL_STARTS = peg_top + 0.004
for part, mesh in classify(evaluated_mesh(objects["VIOLIN.008"]), lambda box, size, center: "scroll" if center.y > SCROLL_STARTS else "pegbox").items():
    add(part, mesh)


# ---- One object per part ----

scene = bpy.context.scene
collection = bpy.data.collections.new("soulkey")
scene.collection.children.link(collection)


def join(part, meshes):
    pieces = []
    for mesh in meshes:
        obj = bpy.data.objects.new(part, mesh)
        collection.objects.link(obj)
        pieces.append(obj)
    target = pieces[0]
    if len(pieces) > 1:
        with bpy.context.temp_override(active_object=target, object=target, selected_objects=pieces, selected_editable_objects=pieces):
            bpy.ops.object.join()
    target.name = part
    target.data.name = part
    return target


def simplify(obj, faces):
    if len(obj.data.polygons) <= faces:
        return
    modifier = obj.modifiers.new("simplify", "DECIMATE")
    modifier.ratio = faces / len(obj.data.polygons)
    modifier.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
    obj.modifiers.remove(modifier)
    obj.data = mesh
    mesh.name = obj.name
    mesh.validate()


def thread(obj, step):
    """Adds rings along a string, so Play mode finds its vertices at the bridge and the nut."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    long_edges = [edge for edge in bm.edges if edge.calc_length() > step]
    for edge in long_edges:
        if edge.is_valid:
            bmesh.ops.subdivide_edges(bm, edges=[edge], cuts=int(edge.calc_length() / step))
    bm.to_mesh(obj.data)
    bm.free()


violin = {part: join(part, meshes) for part, meshes in parts.items()}
for part, faces in FACE_BUDGET.items():
    simplify(violin[part], faces)


def box_of(objs):
    low = Vector((math.inf,) * 3)
    high = Vector((-math.inf,) * 3)
    for obj in objs:
        for vert in obj.data.vertices:
            co = obj.matrix_world @ vert.co
            low = Vector(map(min, low, co))
            high = Vector(map(max, high, co))
    return low, high


# ---- Into the site's frame: centimetres, scroll up, front towards the viewer ----
# Source: length along +Y (scroll at +Y), front at +Z. Blender exports +Z as glTF up and -Y as
# glTF front, so the violin turns 90 degrees about X. Then it takes the old violin's place, so the
# kept bow still lies beside it.

bpy.ops.import_scene.gltf(filepath=BOW_GLB)
imported = [obj for obj in bpy.context.selected_objects if obj.type == "MESH"]
old_violin = [obj for obj in imported if obj.name not in BOW_PARTS]
bow = [obj for obj in imported if obj.name in BOW_PARTS]
if len(bow) != len(BOW_PARTS):
    sys.exit(f"{BOW_GLB} has no full bow (found {[obj.name for obj in bow]})")
old_low, old_high = box_of(old_violin)
for obj in old_violin:
    bpy.data.objects.remove(obj)

low, high = box_of(violin.values())
scale = VIOLIN_LENGTH_CM / (high.y - low.y)
turn = Matrix.Rotation(math.radians(90), 4, "X")
place = Matrix.Translation((old_low + old_high) / 2) @ Matrix.Scale(scale, 4) @ turn @ Matrix.Translation(-(low + high) / 2)
for obj in violin.values():
    obj.data.transform(place)
    obj.data.update()

for part in ["string-g", "string-d", "string-a", "string-e"]:
    thread(violin[part], 0.5)


# ---- Parts the model doesn't have, as simple shapes (in centimetres) ----

def material(name, color, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


EBONY = material("ebony", (0.004, 0.004, 0.004), 0.4)
MAPLE = material("maple", (0.4, 0.18, 0.06), 0.7)


# ---- A dark inside, so the f-holes read as openings ----
# The model's back and ribs are single sheets: seen through the f-holes they show the same
# wood as the outside. A copy of each sheet, a little inside it and seen only from inside,
# gets a dark material. It is joined into the back or the ribs (one node per part), so picking,
# the glow and Assemble mode treat it as that part.
INSIDE = material("inside", (0.018, 0.01, 0.006), 0.9)
INSIDE.use_backface_culling = True  # exported single sided: invisible from outside
LINING_GAP = 0.08  # cm inside the sheet
FRONT = Vector((0, -1, 0))  # Blender -Y is glTF +Z, towards the viewer


def add_lining(part, inward, faces=None):
    """Joins into the part a dark copy of its faces, facing inward(point)."""
    lining = bpy.data.objects.new(f"{part}-lining", violin[part].data.copy())
    collection.objects.link(lining)
    if faces:
        simplify(lining, faces)
    bm = bmesh.new()
    bm.from_mesh(lining.data)
    for face in bm.faces:
        face.material_index = 0
        if face.normal.dot(inward(face.calc_center_median())) < 0:
            face.normal_flip()
    bm.normal_update()
    for vert in bm.verts:
        vert.co += vert.normal * LINING_GAP
    bm.to_mesh(lining.data)
    bm.free()
    lining.data.materials.clear()
    lining.data.materials.append(INSIDE)
    target = violin[part]
    with bpy.context.temp_override(active_object=target, object=target, selected_objects=[target, lining], selected_editable_objects=[target, lining]):
        bpy.ops.object.join()


rib_low, rib_high = box_of([violin["ribs"]])
middle = (rib_low + rib_high) / 2

add_lining("back", lambda point: FRONT, faces=3000)
add_lining("ribs", lambda point: Vector((middle.x - point.x, 0, middle.z - point.z)).normalized())


def shape(part, kind, size, location, mat, axis="Z"):
    bm = bmesh.new()
    if kind == "box":
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    else:
        bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=size[0], radius2=size[0], depth=size[1])
        if axis == "Y":
            bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(location), verts=bm.verts)
    mesh = bpy.data.meshes.new(part)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(part, mesh)
    collection.objects.link(obj)
    violin[part] = obj


def verts_of(part):
    return [violin[part].matrix_world @ vert.co for vert in violin[part].data.vertices]


def near(points, x, z, radius):
    return [p for p in points if abs(p.x - x) < radius and abs(p.z - z) < radius]


center_x = sum(p.x for p in verts_of("bridge")) / len(verts_of("bridge"))
bridge_z = sum(p.z for p in verts_of("bridge")) / len(verts_of("bridge"))
string_x = lambda part: sum(p.x for p in verts_of(part)) / len(verts_of(part))
e_side = 1 if string_x("string-e") > string_x("string-g") else -1

# Nut: at the scroll end of the fingerboard, a little proud of its surface (front is -Y).
board = verts_of("fingerboard")
board_end = max(p.z for p in board)
board_tip = [p for p in board if p.z > board_end - 0.5]
board_width = max(p.x for p in board_tip) - min(p.x for p in board_tip)
board_face = min(p.y for p in board_tip)
board_back = max(p.y for p in board_tip)
shape("nut", "box", (board_width, 0.8, 0.5), (center_x, (board_face + board_back) / 2 - 0.1, board_end + 0.25), EBONY)

# Saddle: on the edge of the top at the tailpiece end, where the tailgut goes over.
top = verts_of("top")
top_end = min(p.z for p in top)
edge = [p for p in top if p.z < top_end + 0.6 and abs(p.x - center_x) < 1.8]
shape("saddle", "box", (3.4, 0.5, 0.7), (center_x, min(p.y for p in edge) - 0.15, top_end + 0.35), EBONY)

# Inside the body, between the top and the back: the soundpost under the E string foot of the bridge,
# the bass bar under the G string side, along the inside of the arch.
back = verts_of("back")
post_x = center_x + e_side * 1.0
post_z = bridge_z - 0.8
post_top = max(p.y for p in near(top, post_x, post_z, 1.5)) + 0.05
post_bottom = min(p.y for p in near(back, post_x, post_z, 1.5)) - 0.05
shape("soundpost", "cylinder", (0.3, post_bottom - post_top), (post_x, (post_top + post_bottom) / 2, post_z), MAPLE, axis="Y")

bar_x = center_x - e_side * 1.1
bar_z = bridge_z + 2
bar_length = 20
under_top = max(max(p.y for p in near(top, bar_x, bar_z + f * bar_length, 1.5)) for f in (-0.5, -0.25, 0, 0.25, 0.5))
shape("bass-bar", "box", (0.5, 0.6, bar_length), (bar_x, under_top + 0.35, bar_z), MAPLE)


# ---- Materials and textures for the web ----
# A texture placed with a Mapping node (the bridge's repeated grain, the top's grain turned 90
# degrees) has that placement baked into the UVs, so the GLB needs no texture-transform extension.

def mapping_of(mat):
    if not mat or not mat.node_tree:
        return None
    return next((node for node in mat.node_tree.nodes if node.type == "MAPPING" and node.vector_type == "POINT"), None)


mapped = {}
for obj in violin.values():
    mesh = obj.data
    if not mesh.uv_layers:
        continue
    uv = mesh.uv_layers.active.data
    for index, mat in enumerate(mesh.materials):
        mapping = mapping_of(mat)
        if not mapping:
            continue
        mapped[mat.name] = mat
        location = Vector(mapping.inputs["Location"].default_value)
        turn = Euler(mapping.inputs["Rotation"].default_value).to_matrix()
        scale = Vector(mapping.inputs["Scale"].default_value)
        for poly in mesh.polygons:
            if poly.material_index != index:
                continue
            for loop in poly.loop_indices:
                u, v = uv[loop].uv
                point = turn @ Vector((u * scale.x, v * scale.y, 0)) + location
                uv[loop].uv = (point.x, point.y)
for mat in mapped.values():
    mat.node_tree.nodes.remove(mapping_of(mat))  # the image now reads the UVs directly

# Wood keeps its colour texture (made 1K); the roughness and normal maps are dropped to keep the
# file small, and the varnish gets a clear coat instead. The strings lose their cloth sheen (it
# would need one more glTF extension for a few pixels).

for obj in violin.values():
    for mat in obj.data.materials:
        if not mat or not mat.node_tree:
            continue
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        bsdf = next((node for node in nodes if node.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        bsdf.inputs["Sheen Weight"].default_value = 0
        for socket in ("Roughness", "Normal"):
            for link in list(bsdf.inputs[socket].links):
                links.remove(link)
        for node in [node for node in nodes if node.type == "TEX_IMAGE" and not node.outputs["Color"].is_linked]:
            nodes.remove(node)
        for node in nodes:
            if node.type == "TEX_IMAGE" and node.image:
                image = node.image
                width, height = image.size
                if max(width, height) > TEXTURE_MAX_PX:
                    factor = TEXTURE_MAX_PX / max(width, height)
                    image.scale(max(1, round(width * factor)), max(1, round(height * factor)))

for part in ["top", "back", "ribs", "neck", "pegbox", "scroll"]:
    for poly in violin[part].data.polygons:
        poly.use_smooth = True

# ---- Export: only the part objects, one node each ----

for obj in bpy.data.objects:
    obj.select_set(False)
keep = list(violin.values()) + bow
for obj in keep:
    if obj.name not in bpy.context.view_layer.objects:
        collection.objects.link(obj)
    obj.select_set(True)

missing = [part for part in ["top", "back", "ribs", "end-button", "neck", "scroll", "pegbox", "pegs", "nut", "fingerboard",
                             "bridge", "tailpiece", "fine-tuners", "chinrest", "saddle", "string-g", "string-d", "string-a",
                             "string-e", "soundpost", "bass-bar", *BOW_PARTS] if part not in [obj.name for obj in keep]]
if missing:
    sys.exit(f"No mesh for: {', '.join(missing)}")

os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUTPUT,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_cameras=False,
    export_lights=False,
    export_image_format="JPEG",
    export_jpeg_quality=85,
)
print(f"Wrote {OUTPUT}")
for obj in sorted(keep, key=lambda o: o.name):
    print(f"  {obj.name}: {len(obj.data.polygons)} faces")
