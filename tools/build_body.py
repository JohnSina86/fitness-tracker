#!/usr/bin/env python3
"""Run: blender --background --python build_body.py -- --out ./models

Vector-inspired athletic silhouettes and faceted planes, without materials.
Visual reference: [Vector by Nekki](https://vector.game/).
"""

SEX = {
    "male": dict(height=1.75, shoulder_width=0.460, hip_width=0.330,
                 chest_depth=0.245, limb_thickness=1.00, waist_ratio=0.67,
                 pelvis_depth=0.205, chest_fullness=0.009, thigh_factor=1.00,
                 torso_exponent=2.50, head_exponent=2.30),
    "female": dict(height=1.65, shoulder_width=0.390, hip_width=0.355,
                   chest_depth=0.215, limb_thickness=0.88, waist_ratio=0.66,
                   pelvis_depth=0.220, chest_fullness=0.024, thigh_factor=1.12,
                   torso_exponent=2.50, head_exponent=2.30),
}

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import struct
import sys

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BILATERAL = (
    "chest", "delts_front", "delts_side", "delts_rear", "biceps", "triceps",
    "forearms", "obliques", "traps", "lats", "glutes", "quads", "hamstrings",
    "adductors", "calves",
)
MUSCLES = tuple(f"{name}_{side}" for name in BILATERAL for side in ("L", "R")) + (
    "abs", "lower_back",
)
# The requested list contains 32 MUSCLES, hence 33 objects including body_shell.
EXPECTED = {"body_shell", *MUSCLES}
TRIANGLE_LIMIT = 30_000
INNER_LIFT = 0.00135
OUTER_LIFT = 0.00265


def require(condition, message):
    # Unlike Python assert, these checks also run under python -O.
    if not condition:
        raise RuntimeError(message)


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply(obj, modifier):
    activate(obj)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def mesh_object(name, vertices, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def outward(obj, triangulate=False):
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        if triangulate:
            bmesh.ops.triangulate(bm, faces=list(bm.faces))
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        if bm.calc_volume(signed=True) < 0:
            bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        bm.normal_update()
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()


def clear_scene():
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.unit_settings.length_unit = "METERS"
    scene.cursor.location = (0, 0, 0)


def anatomy(p):
    h, k, t = p["height"], p["height"] / 1.75, p["limb_thickness"]
    sh = p["shoulder_width"] / 2 - 0.050 * t
    hip = p["hip_width"] * 0.29
    return dict(h=h, k=k, t=t, hip=hip,
                shoulder=Vector((sh, 0, 0.807 * h)),
                elbow=Vector((sh + 0.125 * k, 0, 0.636 * h)),
                wrist=Vector((sh + 0.230 * k, -0.006 * k, 0.493 * h)))


def make_shell(p, budget):
    a = anatomy(p)
    h, k, t, hip = (a[key] for key in ("h", "k", "t", "hip"))
    vertices, faces = [], []

    def loft(rows, radial=20, aligned=False, sculpt=None, exponent=2.0):
        """Closed anatomical cross-section loft, not a sphere primitive."""
        start = len(vertices)
        for j, (x, y, z, rx, ry) in enumerate(rows):
            center = Vector((x, y, z))
            u, v = Vector((1, 0, 0)), Vector((0, 1, 0))
            if aligned:
                before = Vector(rows[max(0, j - 1)][:3])
                after = Vector(rows[min(len(rows) - 1, j + 1)][:3])
                tangent = (after - before).normalized()
                u = Vector((tangent.z, 0, -tangent.x)).normalized()
            for i in range(radial):
                angle = 2 * math.pi * i / radial
                co, si = math.cos(angle), math.sin(angle)
                co = math.copysign(abs(co) ** (2 / exponent), co)
                si = math.copysign(abs(si) ** (2 / exponent), si)
                point = center + u * (rx * co) + v * (ry * si)
                if sculpt:
                    point = sculpt(point, si)
                vertices.append(tuple(point))
        for j in range(len(rows) - 1):
            for i in range(radial):
                q = start + j * radial + i
                nxt = start + j * radial + (i + 1) % radial
                faces.append((q, nxt, nxt + radial, q + radial))
        faces.append(tuple(start + i for i in reversed(range(radial))))
        end = start + (len(rows) - 1) * radial
        faces.append(tuple(end + i for i in range(radial)))

    def torso_sculpt(point, si):
        x, y, z = point
        if si < 0:
            pectoral = math.exp(-((abs(x) - 0.090 * k) / (0.074 * k)) ** 2
                               - ((z / h - 0.751) / 0.043) ** 2)
            point.y -= p["chest_fullness"] * pectoral * (-si) ** 3
        return point

    sw, hw, cd, pd = (p[key] for key in (
        "shoulder_width", "hip_width", "chest_depth", "pelvis_depth"))
    # z/height, half-width, half-depth, sagittal center.
    torso = [
        (0.475, hw * .23, pd * .28, .010 * k),
        (0.500, hw * .40, pd * .45, .015 * k),
        (0.545, hw * .50, pd * .52, .017 * k),
        (0.585, hw * .47, pd * .49, .008 * k),
        (0.632, sw * p["waist_ratio"] / 2, cd * .39, 0),
        (0.682, sw * .37, cd * .43, 0),
        (0.737, sw * .43, cd * .50, 0),
        (0.783, sw * .44, cd * .48, 0),
        (0.807, sw * .42, cd * .42, 0),
        (0.830, sw * .29, cd * .31, 0),
        (0.848, .047 * k, .046 * k, 0),
    ]
    loft([(0, y, z * h, rx, ry) for z, rx, ry, y in torso],
         radial=32, sculpt=torso_sculpt, exponent=p["torso_exponent"])
    loft([(0, .008 * k, z * h, rx * k, ry * k) for z, rx, ry in (
        (.811, .056, .049), (.841, .049, .046),
        (.878, .043, .042), (.896, .049, .047))])
    # Featureless head: chin, jaw, cranium, crown. No facial geometry.
    loft([(0, y * k, z * h, rx * k, ry * k) for z, rx, ry, y in (
        (.868, .023, .033, -.016), (.886, .053, .062, -.010),
        (.918, .071, .082, 0), (.952, .077, .089, .006),
        (.979, .067, .079, .009), (.994, .042, .051, .008),
        (1.002, .009, .012, .007))], radial=20, exponent=p["head_exponent"])

    for side in (-1, 1):
        def mirror(v):
            return Vector((side * v.x, v.y, v.z))

        shoulder, elbow, wrist = (a[key] for key in ("shoulder", "elbow", "wrist"))
        upper = elbow - shoulder
        hand_end = wrist + Vector((.053 * k, -.004 * k, -.092 * h))
        arm_rows = []
        for center, rx, ry in (
            (shoulder - upper * .19, .025, .030),
            (shoulder - upper * .02, .062, .063),
            (shoulder + upper * .20, .068, .065),
            (shoulder + upper * .46, .056, .058),
            (shoulder + upper * .76, .044, .045),
            (elbow, .035, .035),
            (elbow.lerp(wrist, .23), .042, .043),
            (elbow.lerp(wrist, .53), .036, .035),
            (elbow.lerp(wrist, .84), .025, .025),
            (wrist, .022, .023),
            (wrist.lerp(hand_end, .24), .033, .021),
            (wrist.lerp(hand_end, .53), .035, .019),
            (wrist.lerp(hand_end, .87), .027, .015),
            (hand_end, .010, .009),
        ):
            arm_rows.append((*mirror(center), rx * t, ry * t))
        loft(arm_rows, aligned=True)
        # Short, integrated thumb; the other fingers form a stylised hand blade.
        palm = wrist.lerp(hand_end, .40)
        inward = Vector((-.91, 0, -.41))
        thumb_start = palm + inward * (.018 * t)
        thumb_end = palm + inward * (.058 * t) + Vector((0, -.008, -.017))
        loft([(*mirror(c), rx * t, ry * t) for c, rx, ry in (
            (thumb_start, .018, .019), (thumb_start.lerp(thumb_end, .6), .014, .015),
            (thumb_end, .007, .009))], radial=12, aligned=True)

        leg_rows = []
        for z, x_factor, y, rx, ry in (
            (.565, .88, .010, .064, .070),
            (.515, 1.00, .013, .088, .091),
            (.468, 1.05, .007, .086, .085),
            (.410, 1.10, -.002, .075, .074),
            (.347, 1.14, -.010, .058, .059),
            (.291, 1.17, -.014, .044, .048),
            (.264, 1.18, -.008, .044, .045),
            (.222, 1.19, .006, .055, .061),
            (.184, 1.20, .011, .052, .061),
            (.131, 1.21, .006, .036, .043),
            (.082, 1.22, 0, .027, .030),
            (.057, 1.22, 0, .029, .032),
        ):
            thigh = p["thigh_factor"] if z > .30 else 1.0
            leg_rows.append((side * hip * x_factor, y * k, z * h,
                             rx * t * thigh, ry * t * thigh))
        loft(leg_rows, radial=24)
        # Broad forefoot, heel, instep and ankle; toes point Blender -Y.
        loft([(side * hip * 1.22, y * k, z * k, rx * t, ry * k)
              for z, y, rx, ry in (
                  (.006, -.052, .038, .100), (.017, -.058, .047, .117),
                  (.044, -.060, .050, .126), (.068, -.050, .047, .114),
                  (.091, -.016, .035, .067), (.127, .000, .027, .030))],
             radial=24, exponent=2.6)

    obj = mesh_object("body_shell", vertices, faces)
    outward(obj)
    sub = obj.modifiers.new("Sculpted loft smoothing", "SUBSURF")
    sub.levels = 1
    apply(obj, sub)
    remesh = obj.modifiers.new("Anatomical volume union", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = .007 * k
    remesh.use_remove_disconnected = False
    remesh.adaptivity = 0
    apply(obj, remesh)
    smooth = obj.modifiers.new("Relax union seams", "SMOOTH")
    smooth.factor = .65
    smooth.iterations = 6
    apply(obj, smooth)
    obj.data.calc_loop_triangles()
    dec = obj.modifiers.new("Triangle budget", "DECIMATE")
    dec.ratio = min(1.0, budget / max(1, len(obj.data.loop_triangles)))
    dec.use_collapse_triangulate = True
    dec.use_symmetry = False
    apply(obj, dec)
    outward(obj, triangulate=True)
    floor = min(v.co.z for v in obj.data.vertices)
    top = max(v.co.z for v in obj.data.vertices)
    z_scale = h / (top - floor)
    for vertex in obj.data.vertices:
        vertex.co.z = (vertex.co.z - floor) * z_scale
    obj.data.update()
    # Transport landmark heights through the same normalization as the shell.
    a["floor"], a["z_scale"] = floor, z_scale
    return obj, a


def regions(p, a):
    h, k, t, hip = (a[key] for key in ("h", "k", "t", "hip"))
    result = {}

    def add(name, center, radii, direction, axis=(0, 0, 1), gate=.25):
        c, d, w = Vector(center), Vector(direction).normalized(), Vector(axis).normalized()
        c.z = (c.z - a["floor"]) * a["z_scale"]
        # u/w span the limb's coronal plane; v is front/back.
        u = Vector((w.z, 0, -w.x)).normalized()
        result[name] = (c, radii, u, Vector((0, 1, 0)), w, d, gate)

    for side, sign in (("L", 1), ("R", -1)):
        def put(name, c, r, d, axis=(0, 0, 1), gate=.25):
            add(f"{name}_{side}", (sign * c[0], c[1], c[2]), r,
                (sign * d[0], d[1], d[2]), (sign * axis[0], axis[1], axis[2]), gate)

        cd, pd, hw = p["chest_depth"], p["pelvis_depth"], p["hip_width"]
        put("chest", (.092 * k, -cd * .49, .754 * h),
            (.089 * k, .095, .058 * h), (0, -1, 0), gate=.42)
        put("obliques", (p["shoulder_width"] * .30, -cd * .30, .644 * h),
            (.058 * k, .093, .083 * h), (.65, -.76, 0), gate=.5)
        put("traps", (.064 * k, cd * .39, .796 * h),
            (.082 * k, .095, .057 * h), (0, 1, .25), gate=.40)
        put("lats", (.106 * k, cd * .41, .710 * h),
            (.086 * k, .093, .080 * h), (.30, 1, 0), gate=.40)
        put("glutes", (hw * .25, pd * .50 + .012 * k, .533 * h),
            (hw * .245, .100, .060 * h), (0, 1, 0), gate=.40)
        put("quads", (hip * 1.09, -.064 * t, .411 * h),
            (.085 * t * p["thigh_factor"], .092, .109 * h), (.16, -1, 0), gate=.34)
        put("hamstrings", (hip * 1.08, .063 * t, .408 * h),
            (.080 * t * p["thigh_factor"], .092, .101 * h), (0, 1, 0), gate=.40)
        put("adductors", (hip * 1.06 - .067 * t, 0, .427 * h),
            (.058 * t, .066 * t, .079 * h), (-1, 0, 0), gate=.55)
        put("calves", (hip * 1.195, .052 * t, .199 * h),
            (.064 * t, .075, .078 * h), (0, 1, 0), gate=.35)
        shoulder, elbow, wrist = (a[key] for key in ("shoulder", "elbow", "wrist"))
        up_axis = (shoulder - elbow).normalized()
        out = Vector((up_axis.z, 0, -up_axis.x))
        for name, pos, r, direction in (
            ("delts_front", shoulder.lerp(elbow, .12) + Vector((0, -.050 * t, 0)),
             (.063 * t, .064 * t, .076 * k), (0, -1, 0)),
            ("delts_rear", shoulder.lerp(elbow, .12) + Vector((0, .050 * t, 0)),
             (.063 * t, .064 * t, .076 * k), (0, 1, 0)),
            ("delts_side", shoulder.lerp(elbow, .10) + out * (.058 * t),
             (.043 * t, .043 * t, .080 * k), out),
            ("biceps", shoulder.lerp(elbow, .53) + Vector((0, -.046 * t, 0)),
             (.052 * t, .063 * t, .111 * k), (0, -1, 0)),
            ("triceps", shoulder.lerp(elbow, .53) + Vector((0, .046 * t, 0)),
             (.056 * t, .063 * t, .116 * k), (0, 1, 0)),
        ):
            put(name, pos, r, direction, up_axis, gate=.35)
        put("forearms", elbow.lerp(wrist, .43) + Vector((0, -.028 * t, 0)),
            (.048 * t, .065 * t, .120 * k), (.15, -1, 0),
            (elbow - wrist).normalized(), gate=.15)
    add("abs", (0, -p["chest_depth"] * .41, .651 * h),
        (.073 * k, .11, .096 * h), (0, -1, 0), gate=.60)
    add("lower_back", (0, p["pelvis_depth"] * .46, .627 * h),
        (.078 * k, .10, .059 * h), (0, 1, 0), gate=.60)
    return result


def largest_component(face_ids, neighbours):
    pending, best = set(face_ids), set()
    while pending:
        component, stack = set(), [min(pending)]
        pending.remove(stack[0])
        while stack:
            f = stack.pop()
            component.add(f)
            for other in neighbours[f]:
                if other in pending:
                    pending.remove(other)
                    stack.append(other)
        if len(component) > len(best):
            best = component
    return best


def select_patches(shell, fields):
    mesh = shell.data
    shell_tree = world_bvh(shell)

    def safe_to_raise(face):
        # Leave deep creases uncovered rather than pushing a patch through the
        # opposite side of the armpit, groin, or another concave shell surface.
        for lift in (INNER_LIFT, OUTER_LIFT):
            points = [mesh.vertices[i].co + mesh.vertices[i].normal * lift
                      for i in face.vertices]
            a, b, c = points
            samples = points + [(a + b + c) / 3, (a + b) / 2,
                               (b + c) / 2, (c + a) / 2]
            for point in samples:
                nearest, normal, _, distance = shell_tree.find_nearest(point)
                if not (.00105 <= distance <= .00295 and
                        (point - nearest).dot(normal) > 0):
                    return False
        return True

    labels = []
    for vertex in mesh.vertices:
        best, label = 1.0, None
        for name, (c, r, u, v, w, direction, gate) in fields.items():
            if vertex.normal.dot(direction) < gate:
                continue
            q = vertex.co - c
            score = (q.dot(u) / r[0]) ** 2 + (q.dot(v) / r[1]) ** 2 + (q.dot(w) / r[2]) ** 2
            if score < best:
                best, label = score, name
        labels.append(label)
    edge_faces, vertex_faces = defaultdict(list), defaultdict(set)
    candidates = {name: set() for name in MUSCLES}
    for f in mesh.polygons:
        for edge in f.edge_keys:
            edge_faces[tuple(sorted(edge))].append(f.index)
        for index in f.vertices:
            vertex_faces[index].add(f.index)
        names = {labels[i] for i in f.vertices}
        if len(names) == 1 and None not in names and safe_to_raise(f):
            candidates[next(iter(names))].add(f.index)
    neighbours = [set() for _ in mesh.polygons]
    for pair in edge_faces.values():
        require(len(pair) == 2, "Shell is not a closed two-manifold")
        x, y = pair
        neighbours[x].add(y)
        neighbours[y].add(x)
    patches = {}
    for name, selected in candidates.items():
        selected = largest_component(selected, neighbours)
        # Remove point-touching boundary fans before solidifying the patch.
        while selected:
            boundary_degree = Counter()
            for edge, linked in edge_faces.items():
                if sum(f in selected for f in linked) == 1:
                    boundary_degree.update(edge)
            bad = {v for v, degree in boundary_degree.items() if degree != 2}
            if not bad:
                break
            remove = set().union(*(vertex_faces[v] for v in bad))
            selected = largest_component(selected - remove, neighbours)
        require(len(selected) >= 4, f"Missing/degenerate anatomical patch: {name}")
        patches[name] = selected
    # Different muscles cannot share even one source vertex: there is always a gap.
    owners = {}
    for name, selected in patches.items():
        for f in selected:
            for v in mesh.polygons[f].vertices:
                require(v not in owners or owners[v] == name, "Muscle patches overlap")
                owners[v] = name
    return patches


def duplicate_and_solidify(shell, name, selected):
    """Copy shell faces; solidify OUTWARD along the original shell normals."""
    source = shell.data
    ids = sorted({v for f in selected for v in source.polygons[f].vertices})
    remap = {v: i for i, v in enumerate(ids)}
    n = len(ids)
    vertices = [source.vertices[i].co + source.vertices[i].normal * lift
                for lift in (INNER_LIFT, OUTER_LIFT) for i in ids]
    faces, edges = [], defaultdict(list)
    for f in sorted(selected):
        tri = tuple(remap[i] for i in source.polygons[f].vertices)
        faces.append(tuple(reversed(tri)))
        faces.append(tuple(i + n for i in tri))
        for x, y in zip(tri, tri[1:] + tri[:1]):
            edges[tuple(sorted((x, y)))].append((x, y))
    for occurrences in edges.values():
        if len(occurrences) == 1:
            x, y = occurrences[0]
            faces.extend(((x, y, y + n), (x, y + n, x + n)))
    center = Vector(tuple((min(v[i] for v in vertices) + max(v[i] for v in vertices)) / 2
                          for i in range(3)))
    obj = mesh_object(name, [v - center for v in vertices], faces)
    obj.location = center
    outward(obj)
    return obj


def check_closed_mesh(obj):
    require(not obj.modifiers, f"Unapplied modifiers: {obj.name}")
    require(not obj.data.materials, f"Unexpected material: {obj.name}")
    require(all(len(f.vertices) == 3 for f in obj.data.polygons), f"Nontriangle: {obj.name}")
    incidence = Counter(tuple(sorted(e)) for f in obj.data.polygons for e in f.edge_keys)
    require(all(n == 2 for n in incidence.values()), f"Nonmanifold incidence: {obj.name}")
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        require(all(e.is_manifold and e.is_contiguous for e in bm.edges),
                f"Nonmanifold edge/inconsistent normals: {obj.name}")
        require(all(v.is_manifold for v in bm.verts), f"Nonmanifold vertex: {obj.name}")
        require(all(f.calc_area() > 1e-12 for f in bm.faces), f"Degenerate face: {obj.name}")
        require(bm.calc_volume(signed=True) > 1e-10, f"Inward/zero volume: {obj.name}")
        unseen = set(bm.verts)
        require(bool(unseen), f"Empty mesh: {obj.name}")
        stack = [unseen.pop()]
        while stack:
            for e in stack.pop().link_edges:
                for v in e.verts:
                    if v in unseen:
                        unseen.remove(v)
                        stack.append(v)
        require(not unseen, f"Disconnected mesh: {obj.name}")
    finally:
        bm.free()


def world_bvh(obj):
    return BVHTree.FromPolygons([obj.matrix_world @ v.co for v in obj.data.vertices],
                               [tuple(f.vertices) for f in obj.data.polygons],
                               all_triangles=True, epsilon=0.0)


def self_check(height):
    bpy.context.view_layer.update()
    objects = list(bpy.context.scene.objects)
    counts = Counter(o.name for o in objects)
    require(len(MUSCLES) == 32 and set(counts) == EXPECTED and
            all(n == 1 for n in counts.values()), f"Incorrect object names: {counts}")
    require(all(o.type == "MESH" for o in objects), "Scene contains non-mesh objects")
    total = sum(len(o.data.polygons) for o in objects)
    require(total < TRIANGLE_LIMIT, f"Triangle budget exceeded: {total}")
    for obj in objects:
        check_closed_mesh(obj)
    shell = bpy.data.objects["body_shell"]
    require(shell.location.length < 1e-8, "Shell origin is not at the world origin")
    zs = [v.co.z for v in shell.data.vertices]
    require(abs(min(zs)) < 1e-6 and abs(max(zs) - height) < 1e-5, "Height/floor mismatch")
    shell_tree = world_bvh(shell)
    muscle_trees = {}
    for name in MUSCLES:
        obj = bpy.data.objects[name]
        coordinates = [obj.matrix_world @ v.co for v in obj.data.vertices]
        samples = list(coordinates)
        for face in obj.data.polygons:
            a, b, c = (coordinates[i] for i in face.vertices)
            samples.extend(((a + b + c) / 3, (a + b) / 2, (b + c) / 2, (c + a) / 2))
        for point in samples:
            nearest, normal, _, distance = shell_tree.find_nearest(point)
            require(nearest is not None and .001 - 1e-6 <= distance <= .003 + 1e-6
                    and (point - nearest).dot(normal) > 0,
                    f"{name}: surface offset outside 1-3 mm ({distance})")
        center = Vector(tuple((min(v[i] for v in coordinates) + max(v[i] for v in coordinates)) / 2
                              for i in range(3)))
        require((obj.location - center).length < 1e-6, f"Off-center pivot: {name}")
        muscle_trees[name] = world_bvh(obj)
        require(not muscle_trees[name].overlap(shell_tree), f"{name} intersects shell")
    for i, name in enumerate(MUSCLES):
        for other in MUSCLES[i + 1:]:
            require(not muscle_trees[name].overlap(muscle_trees[other]),
                    f"Intersecting muscle meshes: {name}, {other}")
    return total


def verify_glb(path, expected_triangles):
    with path.open("rb") as f:
        magic, version, length = struct.unpack("<4sII", f.read(12))
        chunk_length, chunk_type = struct.unpack("<II", f.read(8))
        require(magic == b"glTF" and version == 2 and chunk_type == 0x4E4F534A,
                "Invalid GLB header")
        document = json.loads(f.read(chunk_length))
    require(length == path.stat().st_size, "Truncated GLB")
    require(not any(document.get(key) for key in (
        "materials", "textures", "images", "skins", "animations", "cameras")),
        "Unexpected GLB payload")
    nodes = [node for node in document.get("nodes", []) if "mesh" in node]
    require(Counter(node.get("name") for node in nodes) == Counter(EXPECTED),
            "GLB object names changed")
    total = 0
    for node in nodes:
        for primitive in document["meshes"][node["mesh"]]["primitives"]:
            require(primitive.get("mode", 4) == 4, "GLB has nontriangle primitives")
            require("material" not in primitive, "GLB contains a material assignment")
            total += document["accessors"][primitive["indices"]]["count"] // 3
    require(total == expected_triangles and total < TRIANGLE_LIMIT, "GLB triangle mismatch")


def build_and_export(sex, p, out):
    # Reduce only the shell BEFORE copying its faces, so overlays always match it.
    for budget in (14500, 12500, 11000, 9500):
        clear_scene()
        shell, landmarks = make_shell(p, budget)
        patches = select_patches(shell, regions(p, landmarks))
        for name in MUSCLES:
            duplicate_and_solidify(shell, name, patches[name])
        total = sum(len(o.data.polygons) for o in bpy.context.scene.objects)
        if total < TRIANGLE_LIMIT:
            break
    total = self_check(p["height"])
    path = out / f"{sex}.glb"
    # Blender (x,y,z) -> glTF (x,z,-y): build facing -Y, export facing +Z.
    # The figure's own left is +X, so its left-hand regions have the _L suffix.
    result = bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", export_apply=True,
        export_yup=True, use_selection=False, export_materials="NONE",
        export_animations=False, export_skins=False, export_morph=False,
        export_cameras=False, export_lights=False, export_texcoords=False,
        export_attributes=False, export_extras=False,
    )
    require("FINISHED" in result and path.is_file(), f"Export failed: {path}")
    verify_glb(path, total)
    print(f"PASS {path.name}: height={p['height']:.2f}m objects=33 muscles=32 "
          f"triangles={total} manifold=yes offset=1-3mm Y-up +Z-forward", flush=True)


def main():
    require(bpy.app.version >= (5, 0, 0), "Blender 5.x or newer is required")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("./models"))
    args = parser.parse_args(argv)
    out = args.out.expanduser().resolve()
    out.mkdir(parents=True, exist_ok=True)
    for sex, parameters in SEX.items():
        require(all(parameters[key] > 0 for key in (
            "height", "shoulder_width", "hip_width", "chest_depth", "limb_thickness")),
            f"Invalid proportions for {sex}")
        build_and_export(sex, parameters, out)


if __name__ == "__main__":
    main()
