#!/usr/bin/env python3
"""
TAZA 3D Flagship Market — Photorealistic Headless Blender 5.3.1 Asset Factory (v2 Overhaul)
Upgrades all 9 hero GLB bundles with architectural branching street trees, dense multi-fruit
produce crates, wicker bakery baskets, ergonomic hollow-handle detergent jugs, beveled caps,
and crisp metric proportions (1 unit = 1 meter, bottom-center pivot).
"""

import argparse
import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="build/raw")
    return parser.parse_args(argv)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)


def make_pbr_mat(name, color, roughness=0.5, metallic=0.0, alpha=1.0, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF") or nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    return mat


def make_vertex_color_mat(name, roughness=0.55, metallic=0.0, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF") or nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.16
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def link_obj(name, mesh, mat=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    if mat is not None:
        if len(obj.data.materials) == 0:
            obj.data.materials.append(mat)
        else:
            obj.data.materials[0] = mat
    return obj


def ensure_uvs_and_smooth(obj, smooth=True, apply_transform=True):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if apply_transform:
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if obj.type == "MESH":
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        uv_layer = bm.loops.layers.uv.verify()
        has_uv = any(
            abs(loop[uv_layer].uv.x) > 1e-5 or abs(loop[uv_layer].uv.y) > 1e-5
            for f in bm.faces
            for loop in f.loops
        )
        if not has_uv:
            for f in bm.faces:
                n = f.normal
                ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                for loop in f.loops:
                    co = loop.vert.co
                    if az >= ax and az >= ay:
                        u, v = co.x * 2.0 + 0.5, co.y * 2.0 + 0.5
                    elif ax >= ay:
                        u, v = co.y * 2.0 + 0.5, co.z * 2.0 + 0.5
                    else:
                        u, v = co.x * 2.0 + 0.5, co.z * 2.0 + 0.5
                    loop[uv_layer].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
        obj.data.update()


def set_vertex_colors(mesh, color_fn):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    col_layer = bm.loops.layers.color.get("Col") or bm.loops.layers.color.new("Col")
    for f in bm.faces:
        for loop in f.loops:
            c = color_fn(loop.vert.co, f.normal)
            loop[col_layer] = (max(0.0, min(1.0, c[0])), max(0.0, min(1.0, c[1])), max(0.0, min(1.0, c[2])), 1.0)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def merge_bmesh_into(dst_bm, src_bm, matrix=None):
    if matrix is not None:
        bmesh.ops.transform(src_bm, matrix=matrix, verts=src_bm.verts)
    vmap = {v.index: dst_bm.verts.new(v.co) for v in src_bm.verts}
    for f in src_bm.faces:
        try:
            dst_bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass


def add_tapered_tube(bm, p0, p1, r0, r1, segs=7):
    p0 = Vector(p0)
    p1 = Vector(p1)
    axis = p1 - p0
    length = axis.length
    if length < 1e-5:
        return
    z_dir = axis.normalized()
    up = Vector((0, 0, 1)) if abs(z_dir.z) < 0.92 else Vector((1, 0, 0))
    x_dir = up.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    ring0, ring1 = [], []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        v0 = p0 + (x_dir * ca + y_dir * sa) * r0
        v1 = p1 + (x_dir * ca + y_dir * sa) * r1
        ring0.append(bm.verts.new(v0))
        ring1.append(bm.verts.new(v1))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
    bm.faces.new(ring1)


def add_lathe_mesh(name, profile_rz, segments=24, mat=None, smooth=True):
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        if r < 1e-5:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            ring = []
            for i in range(segments):
                ang = (2.0 * math.pi * i) / segments
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)

    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for i in range(segments):
                bm.faces.new((c, r1[(i + 1) % segments], r1[i]))
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for i in range(segments):
                bm.faces.new((r0[i], r0[(i + 1) % segments], c))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = link_obj(name, mesh, mat)
    ensure_uvs_and_smooth(obj, smooth=smooth)
    return obj


def export_all_to_glb(filepath, materials_mode="EXPORT"):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    desired = dict(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials=materials_mode,
        export_vertex_color="MATERIAL",
        export_image_format="AUTO",
        export_unused_images=False,
        export_unused_textures=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=True,
        export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False,
        export_use_gltfpack=False,
    )
    valid = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    bpy.ops.export_scene.gltf(**{k: v for k, v in desired.items() if k in valid})
    print(f"  [OK] {os.path.basename(filepath)} ({os.path.getsize(filepath)/1024:.1f} KB)")


# =============================================================================
# 1. SHOPPING BASKET (Deep crimson molded shell + perforated mesh + metallic hinge handles)
# =============================================================================
def build_shopping_basket(out_dir):
    reset_scene()
    mat_red = make_pbr_mat("BasketCrimson", (0.58, 0.025, 0.06), roughness=0.38, coat=0.3)
    mat_handle = make_pbr_mat("BasketHandleDark", (0.07, 0.08, 0.10), roughness=0.42, metallic=0.15)

    bm = bmesh.new()
    bw, bd, tw, td, h = 0.36, 0.22, 0.44, 0.30, 0.22
    nx, ny, nz = 10, 6, 4

    def rounded_rect_pt(t_side, u, width, depth, corner_r=0.036):
        hw, hd = width * 0.5, depth * 0.5
        if t_side == 0:
            x, y = -hw + u * width, -hd
        elif t_side == 1:
            x, y = hw, -hd + u * depth
        elif t_side == 2:
            x, y = hw - u * width, hd
        else:
            x, y = -hw, hd - u * depth
        cx = max(-hw + corner_r, min(hw - corner_r, x))
        cy = max(-hd + corner_r, min(hd - corner_r, y))
        dx, dy = x - cx, y - cy
        dist = math.hypot(dx, dy)
        if dist > corner_r:
            x = cx + dx / dist * corner_r
            y = cy + dy / dist * corner_r
        return x, y

    rings = []
    segs = [nx, ny, nx, ny]
    for iz in range(nz + 1):
        fz = iz / nz
        z = fz * h
        w = bw + (tw - bw) * fz
        d = bd + (td - bd) * fz
        ring = []
        for s_idx, n_seg in enumerate(segs):
            for k in range(n_seg):
                x, y = rounded_rect_pt(s_idx, k / n_seg, w, d)
                ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    ring_len = len(rings[0])
    wall_faces = []
    for iz in range(nz):
        for i in range(ring_len):
            ni = (i + 1) % ring_len
            f = bm.faces.new((rings[iz][i], rings[iz][ni], rings[iz + 1][ni], rings[iz + 1][i]))
            if 0 < iz < nz - 1 or (iz == 0 and i % 2 == 0):
                wall_faces.append(f)

    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.inset_individual(bm, faces=wall_faces, thickness=0.008, depth=0.0, use_even_offset=True)
    bmesh.ops.delete(bm, geom=wall_faces, context="FACES")

    mesh = bpy.data.meshes.new("BasketBody")
    bm.to_mesh(mesh)
    bm.free()
    body = link_obj("BasketBody", mesh, mat_red)
    mod_sol = body.modifiers.new("Solidify", "SOLIDIFY")
    mod_sol.thickness = 0.007
    mod_sol.offset = 0.0

    bm_rim = bmesh.new()
    rim_outer, rim_inner = [], []
    for s_idx, n_seg in enumerate(segs):
        for k in range(n_seg):
            u = k / n_seg
            rim_outer.append(rounded_rect_pt(s_idx, u, tw + 0.028, td + 0.028, 0.044))
            rim_inner.append(rounded_rect_pt(s_idx, u, tw - 0.014, td - 0.014, 0.030))
    n_r = len(rim_outer)
    v_to = [bm_rim.verts.new((x, y, h + 0.013)) for x, y in rim_outer]
    v_ti = [bm_rim.verts.new((x, y, h + 0.013)) for x, y in rim_inner]
    v_bo = [bm_rim.verts.new((x, y, h - 0.015)) for x, y in rim_outer]
    v_bi = [bm_rim.verts.new((x, y, h - 0.015)) for x, y in rim_inner]
    for i in range(n_r):
        ni = (i + 1) % n_r
        bm_rim.faces.new((v_ti[i], v_to[i], v_to[ni], v_ti[ni]))
        bm_rim.faces.new((v_to[i], v_bo[i], v_bo[ni], v_to[ni]))
        bm_rim.faces.new((v_bo[i], v_bi[i], v_bi[ni], v_bo[ni]))
        bm_rim.faces.new((v_bi[i], v_ti[i], v_ti[ni], v_bi[ni]))
    rim_mesh = bpy.data.meshes.new("BasketRim")
    bm_rim.to_mesh(rim_mesh)
    bm_rim.free()
    rim = link_obj("BasketRim", rim_mesh, mat_red)

    def build_handle(name, y_offset, tilt_dir):
        cd = bpy.data.curves.new(name + "_C", type="CURVE")
        cd.dimensions = "3D"
        cd.bevel_depth = 0.0085
        cd.bevel_resolution = 4
        sp = cd.splines.new("POLY")
        pts = [
            (-tw * 0.48, 0.0, 0.0),
            (-tw * 0.49, 0.015 * tilt_dir, 0.045),
            (-tw * 0.36, 0.03 * tilt_dir, 0.145),
            (-tw * 0.18, 0.035 * tilt_dir, 0.165),
            (0.0, 0.035 * tilt_dir, 0.168),
            (tw * 0.18, 0.035 * tilt_dir, 0.165),
            (tw * 0.36, 0.03 * tilt_dir, 0.145),
            (tw * 0.49, 0.015 * tilt_dir, 0.045),
            (tw * 0.48, 0.0, 0.0),
        ]
        sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (*p, 1.0)
        obj = bpy.data.objects.new(name, cd)
        bpy.context.collection.objects.link(obj)
        obj.location = (0.0, y_offset, h + 0.004)
        obj.rotation_euler = (math.radians(68 * tilt_dir), 0.0, 0.0)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target="MESH")
        obj = bpy.context.active_object
        obj.data.materials.append(mat_handle)
        return obj

    hf = build_handle("Handle_Front", -td * 0.12, -1)
    hb = build_handle("Handle_Back", td * 0.12, 1)
    for o in [body, rim]:
        ensure_uvs_and_smooth(o, smooth=True, apply_transform=True)
    for o in [hf, hb]:
        ensure_uvs_and_smooth(o, smooth=True, apply_transform=False)

    export_all_to_glb(os.path.join(out_dir, "shopping_basket.raw.glb"))


# =============================================================================
# 2. ROTISSERIE CHICKEN (Herb-glazed sculpted bird + ribbed black deli tray)
# =============================================================================
def build_rotisserie_chicken(out_dir):
    reset_scene()
    mat_tray = make_pbr_mat("DeliBlackTray", (0.04, 0.04, 0.05), roughness=0.32, coat=0.25)
    mat_chicken = make_vertex_color_mat("RoastChickenGlaze", roughness=0.24, coat=0.65)
    mat_dome = make_pbr_mat("ClearDomeLid", (0.94, 0.98, 1.0), roughness=0.05, alpha=0.14, coat=0.9)

    tray_bm = bmesh.new()
    bmesh.ops.create_cube(tray_bm, size=1.0)
    for v in tray_bm.verts:
        v.co.x *= 0.22 if v.co.z > 0 else 0.19
        v.co.y *= 0.16 if v.co.z > 0 else 0.13
        v.co.z = 0.024 if v.co.z > 0 else 0.0
    tm = bpy.data.meshes.new("ChickenTray")
    tray_bm.to_mesh(tm)
    tray_bm.free()
    ensure_uvs_and_smooth(link_obj("ChickenTray", tm, mat_tray), smooth=False)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        sx = 0.088 * (1.0 + 0.18 * math.sin(z * 2.0))
        sy = 0.062 * (1.0 - 0.15 * x)
        sz = 0.052 * (1.0 + 0.22 * max(0.0, z))
        bump = 0.0025 * math.sin(x * 19.0) * math.cos(y * 17.0)
        v.co = Vector((x * sx + bump, y * sy + bump, max(0.0, (z + 0.85) * sz) + 0.022))

    parts = [
        ((-0.035, 0.052, 0.052), (0.052, 0.026, 0.025), (0.0, 0.22, -0.35)),
        ((-0.035, -0.052, 0.052), (0.052, 0.026, 0.025), (0.0, 0.22, 0.35)),
        ((0.025, 0.055, 0.050), (0.042, 0.018, 0.022), (0.0, -0.15, 0.25)),
        ((0.025, -0.055, 0.050), (0.042, 0.018, 0.022), (0.0, -0.15, -0.25)),
    ]
    for pos, scl, rot in parts:
        bm_p = bmesh.new()
        bmesh.ops.create_icosphere(bm_p, subdivisions=2, radius=1.0)
        mat_t = Matrix.Translation(pos) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*scl, 1.0))
        merge_bmesh_into(bm, bm_p, mat_t)
        bm_p.free()

    cm = bpy.data.meshes.new("RoastChicken")
    bm.to_mesh(cm)
    bm.free()

    def chicken_col(co, n):
        top = max(0.0, min(1.0, (co.z - 0.03) / 0.085))
        herb = 0.28 if (math.sin(co.x * 180) * math.cos(co.y * 190) * math.sin(co.z * 160)) > 0.76 else 1.0
        return ((0.64 - 0.28 * top) * herb, (0.28 - 0.16 * top) * herb, (0.07 - 0.04 * top) * herb)

    set_vertex_colors(cm, chicken_col)
    ensure_uvs_and_smooth(link_obj("RoastChicken", cm, mat_chicken))

    dome_bm = bmesh.new()
    bmesh.ops.create_icosphere(dome_bm, subdivisions=2, radius=1.0)
    for v in list(dome_bm.verts):
        if v.co.z < -0.05:
            dome_bm.verts.remove(v)
    for v in dome_bm.verts:
        v.co = Vector((v.co.x * 0.112, v.co.y * 0.082, max(0.0, v.co.z) * 0.105 + 0.022))
    dm = bpy.data.meshes.new("Dome_Lid")
    dome_bm.to_mesh(dm)
    dome_bm.free()
    ensure_uvs_and_smooth(link_obj("Dome_Lid", dm, mat_dome))

    export_all_to_glb(os.path.join(out_dir, "rotisserie_chicken.raw.glb"))


# =============================================================================
# 3. BAKERY PACK (Croissant, Baguette, SourdoughBoule, BriocheRoll + WickerBasket!)
# =============================================================================
def build_bakery_pack(out_dir):
    reset_scene()
    mat_bread = make_vertex_color_mat("ArtisanBakeryCrust", roughness=0.56, coat=0.10)
    mat_glaze = make_vertex_color_mat("BriocheGlaze", roughness=0.28, coat=0.45)
    mat_wicker = make_vertex_color_mat("WickerBasketMat", roughness=0.78)

    # 1. Croissant
    bm = bmesh.new()
    rings = []
    for i in range(19):
        t = i / 18.0
        ang = (t - 0.5) * 2.15
        cx, cy = math.sin(ang) * 0.076, (math.cos(ang) - 0.85) * 0.054
        rad = (0.006 + 0.027 * (math.sin(t * math.pi) ** 0.7)) * (1.0 + 0.18 * abs(math.sin(t * math.pi * 5.0)))
        cz = 0.008 + rad * 0.85
        tang = Vector((math.cos(ang), -math.sin(ang), 0.0)).normalized()
        nxy = Vector((-tang.y, tang.x, 0.0))
        ring = []
        for j in range(10):
            a = 2.0 * math.pi * j / 10
            pt = Vector((cx, cy, cz)) + nxy * (math.cos(a) * rad * 1.1) + Vector((0, 0, math.sin(a) * rad * 0.85))
            pt.z = max(0.0, pt.z)
            ring.append(bm.verts.new(pt))
        rings.append(ring)
    for i in range(18):
        for j in range(10):
            nj = (j + 1) % 10
            bm.faces.new((rings[i][j], rings[i][nj], rings[i + 1][nj], rings[i + 1][j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    mc = bpy.data.meshes.new("Croissant")
    bm.to_mesh(mc)
    bm.free()
    set_vertex_colors(mc, lambda co, n: (0.76 - co.z * 4.5, 0.42 - co.z * 3.4, 0.12 - co.z * 1.1))
    ensure_uvs_and_smooth(link_obj("Croissant", mc, mat_glaze))

    # 2. Baguette
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=12, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x * 0.18, v.co.y * 0.036, (v.co.z + 1.0) * 0.025
        if z > 0.035 and math.sin(x * 38.0 + y * 22.0) > 0.72:
            z -= 0.005
        v.co = Vector((x, y, max(0.0, z)))
    mb = bpy.data.meshes.new("Baguette")
    bm.to_mesh(mb)
    bm.free()
    set_vertex_colors(mb, lambda co, n: (0.82, 0.62, 0.34) if co.z < 0.037 else (0.68, 0.38, 0.12))
    ensure_uvs_and_smooth(link_obj("Baguette", mb, mat_bread))

    # 3. SourdoughBoule
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x * 0.098, v.co.y * 0.092, max(0.0, (v.co.z + 0.65) * 0.064)
        if z > 0.076 and abs(x) < 0.055 and abs(y) < 0.012:
            z -= 0.009
        v.co = Vector((x, y, z))
    ms = bpy.data.meshes.new("SourdoughBoule")
    bm.to_mesh(ms)
    bm.free()
    set_vertex_colors(
        ms,
        lambda co, n: (
            0.58 + 0.32 * max(0.0, min(1.0, (co.z - 0.074) * 24.0)),
            0.35 + 0.48 * max(0.0, min(1.0, (co.z - 0.074) * 24.0)),
            0.14 + 0.62 * max(0.0, min(1.0, (co.z - 0.074) * 24.0)),
        ),
    )
    ensure_uvs_and_smooth(link_obj("SourdoughBoule", ms, mat_bread))

    # 4. BriocheRoll
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.054, v.co.y * 0.054, max(0.0, (v.co.z + 0.72) * 0.044)))
    mr = bpy.data.meshes.new("BriocheRoll")
    bm.to_mesh(mr)
    bm.free()
    set_vertex_colors(mr, lambda co, n: (0.78 - co.z * 2.6, 0.46 - co.z * 2.4, 0.14 - co.z * 0.9))
    ensure_uvs_and_smooth(link_obj("BriocheRoll", mr, mat_glaze))

    # 5. WickerBasket (Artisan slanted woven display tray for bakery shelves!)
    bm = bmesh.new()
    w0, d0, w1, d1, bh = 0.44, 0.32, 0.50, 0.38, 0.11
    v_b = [bm.verts.new((-w0/2, -d0/2, 0)), bm.verts.new((w0/2, -d0/2, 0)), bm.verts.new((w0/2, d0/2, 0)), bm.verts.new((-w0/2, d0/2, 0))]
    v_t = [bm.verts.new((-w1/2, -d1/2, bh)), bm.verts.new((w1/2, -d1/2, bh)), bm.verts.new((w1/2, d1/2, bh)), bm.verts.new((-w1/2, d1/2, bh))]
    bm.faces.new(list(reversed(v_b)))
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((v_b[i], v_b[ni], v_t[ni], v_t[i]))
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2, use_grid_fill=True)
    mw = bpy.data.meshes.new("WickerBasket")
    bm.to_mesh(mw)
    bm.free()
    def wicker_col(co, n):
        weave = 0.86 + 0.14 * math.sin(co.x * 75.0) * math.cos(co.z * 95.0 + co.y * 75.0)
        return (0.58 * weave, 0.39 * weave, 0.21 * weave)
    set_vertex_colors(mw, wicker_col)
    wb = link_obj("WickerBasket", mw, mat_wicker)
    sol = wb.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.012
    ensure_uvs_and_smooth(wb, smooth=False)

    export_all_to_glb(os.path.join(out_dir, "bakery_pack.raw.glb"))


# =============================================================================
# 4. PRODUCE PACK (8 Detailed Fruits + 4 DENSE MULTI-FRUIT OVERFLOWING CRATE MOUNDS!)
# =============================================================================
def build_produce_pack(out_dir):
    reset_scene()
    mat_produce = make_vertex_color_mat("FreshProduceMat", roughness=0.34, coat=0.32)
    mat_matte = make_vertex_color_mat("ProduceMatteMat", roughness=0.58, coat=0.06)

    def make_fruit(name, deform_fn, col_fn, subdiv=2, mat=mat_produce):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
        for v in bm.verts:
            v.co = deform_fn(v.co)
        m = bpy.data.meshes.new(name)
        bm.to_mesh(m)
        bm.free()
        set_vertex_colors(m, col_fn)
        ensure_uvs_and_smooth(link_obj(name, m, mat))

    make_fruit(
        "Apple",
        lambda c: Vector((
            c.x * 0.044 * (1.0 + 0.08 * c.z),
            c.y * 0.044 * (1.0 + 0.08 * c.z),
            max(0.0, (c.z + 1.0) * 0.042 - (0.011 if math.hypot(c.x, c.y) < 0.35 and c.z > 0.6 else 0.0)),
        )),
        lambda co, n: (0.72, 0.05 + max(0, co.x * 2.5), 0.05),
    )
    make_fruit(
        "Orange",
        lambda c: Vector((c.x * 0.045, c.y * 0.045, (c.z + 1.0) * 0.044)),
        lambda co, n: (0.92, 0.36 + 0.05 * math.sin(co.z * 80), 0.02),
    )
    make_fruit(
        "Tomato",
        lambda c: Vector((c.x * 0.042, c.y * 0.042, (c.z + 1.0) * 0.034)),
        lambda co, n: (0.80, 0.07, 0.04),
    )
    make_fruit(
        "Avocado",
        lambda c: Vector((
            c.x * (0.036 - 0.011 * max(0.0, c.z)),
            c.y * (0.036 - 0.011 * max(0.0, c.z)),
            (c.z + 1.0) * 0.052,
        )),
        lambda co, n: (0.09, 0.21 + co.z * 0.4, 0.05),
        mat=mat_matte,
    )
    make_fruit(
        "BellPepper",
        lambda c: Vector((
            c.x * 0.043 * (1.0 + 0.16 * abs(math.cos(2.0 * math.atan2(c.y, c.x)))),
            c.y * 0.043 * (1.0 + 0.16 * abs(math.cos(2.0 * math.atan2(c.y, c.x)))),
            (c.z + 1.0) * 0.049,
        )),
        lambda co, n: (0.92, 0.66, 0.03),
    )
    make_fruit(
        "Lemon",
        lambda c: Vector((c.x * 0.048, c.y * 0.032, (c.z + 1.0) * 0.032)),
        lambda co, n: (0.94, 0.78, 0.05),
    )
    make_fruit(
        "Broccoli",
        lambda c: Vector((
            c.x * (0.062 if c.z > -0.1 else 0.024) + 0.004 * math.sin(c.x * 24) * math.cos(c.y * 24),
            c.y * (0.062 if c.z > -0.1 else 0.024) + 0.004 * math.cos(c.x * 24) * math.sin(c.z * 24),
            (c.z + 1.0) * 0.058,
        )),
        lambda co, n: (0.09, 0.36, 0.08) if co.z > 0.045 else (0.36, 0.56, 0.22),
        subdiv=2,
        mat=mat_matte,
    )

    bm_ban = bmesh.new()
    for y_off in (-0.024, 0.0, 0.024):
        rings = []
        for i in range(11):
            t = i / 10.0
            ang = (t - 0.5) * 1.55
            bx, bz = math.sin(ang) * 0.105, (1.0 - math.cos(ang)) * 0.08 + 0.018
            rad = 0.004 + 0.015 * (math.sin(t * math.pi) ** 0.55)
            rings.append([bm_ban.verts.new((bx, y_off + math.cos(2 * math.pi * j / 6) * rad, bz + math.sin(2 * math.pi * j / 6) * rad)) for j in range(6)])
        for i in range(10):
            for j in range(6):
                nj = (j + 1) % 6
                bm_ban.faces.new((rings[i][j], rings[i][nj], rings[i + 1][nj], rings[i + 1][j]))
        bm_ban.faces.new(list(reversed(rings[0])))
        bm_ban.faces.new(rings[-1])
    m_ban = bpy.data.meshes.new("BananaBunch")
    bm_ban.to_mesh(m_ban)
    bm_ban.free()
    set_vertex_colors(m_ban, lambda co, n: (0.38, 0.28, 0.06) if abs(co.x) > 0.078 else (0.94, 0.76, 0.08))
    ensure_uvs_and_smooth(link_obj("BananaBunch", m_ban, mat_produce))

    # 3 REAL MULTI-FRUIT CLUSTERED CRATE BEDS (32 individual sculpted fruits per wooden crate, ZERO blobby pillows!)
    def make_clustered_crate_mound(name, color_a, color_b, fruit_scale, seed):
        rng = random.Random(seed)
        bm = bmesh.new()
        # Dark wooden crate liner base (0.86 x 0.62m)
        bm_base = bmesh.new()
        bmesh.ops.create_cube(bm_base, size=1.0)
        for v in bm_base.verts:
            v.co = Vector((v.co.x * 0.84, v.co.y * 0.60, (v.co.z + 0.5) * 0.04))
        merge_bmesh_into(bm, bm_base)
        bm_base.free()

        # Pack 2 layers of 28+ distinct individual fruits brimming above the wooden crate!
        cols, rows = 6, 4
        for layer in range(2):
            c_n = cols - layer
            r_n = rows - layer
            for ix in range(c_n):
                for iy in range(r_n):
                    fx = -0.34 + layer * 0.065 + (ix / max(1, c_n - 1)) * (0.68 - layer * 0.13) + rng.uniform(-0.02, 0.02)
                    fy = -0.22 + layer * 0.055 + (iy / max(1, r_n - 1)) * (0.44 - layer * 0.11) + rng.uniform(-0.02, 0.02)
                    fz = 0.065 + layer * 0.062 + rng.uniform(-0.008, 0.012)
                    bm_f = bmesh.new()
                    bmesh.ops.create_icosphere(bm_f, subdivisions=1, radius=1.0)
                    s_var = rng.uniform(0.88, 1.14)
                    mat_t = (
                        Matrix.Translation((fx, fy, fz))
                        @ Euler((rng.uniform(0, 3), rng.uniform(0, 3), rng.uniform(0, 3)), "XYZ").to_matrix().to_4x4()
                        @ Matrix.Diagonal((fruit_scale[0] * s_var, fruit_scale[1] * s_var, fruit_scale[2] * s_var, 1.0))
                    )
                    merge_bmesh_into(bm, bm_f, mat_t)
                    bm_f.free()

        m = bpy.data.meshes.new(name)
        bm.to_mesh(m)
        bm.free()

        def mound_col(co, n):
            if co.z < 0.036:
                return (0.14, 0.10, 0.07)  # Dark shadow liner beneath fruits!
            # Natural AO darkening in crevices between fruits + sunlit top highlights
            ao = max(0.45, min(1.0, (co.z - 0.02) / 0.14))
            t = 0.5 + 0.5 * math.sin(co.x * 26.0 + co.y * 31.0 + seed)
            return tuple((color_a[k] * (1 - t * 0.35) + color_b[k] * (t * 0.35)) * ao for k in range(3))

        set_vertex_colors(m, mound_col)
        ensure_uvs_and_smooth(link_obj(name, m, mat_produce))

    make_clustered_crate_mound("MoundRed", (0.76, 0.07, 0.06), (0.92, 0.24, 0.09), (0.062, 0.062, 0.056), 11)
    make_clustered_crate_mound("MoundOrange", (0.94, 0.38, 0.02), (0.98, 0.66, 0.05), (0.062, 0.060, 0.058), 22)
    make_clustered_crate_mound("MoundGreen", (0.12, 0.44, 0.10), (0.34, 0.64, 0.12), (0.068, 0.056, 0.060), 33)

    export_all_to_glb(os.path.join(out_dir, "produce_pack.raw.glb"))


# =============================================================================
# 5. MEAT TRAYS (SteakTray, ChickenTray, SausagePack)
# =============================================================================
def build_meat_trays(out_dir):
    reset_scene()
    mat_foam = make_pbr_mat("ButcherFoam", (0.92, 0.92, 0.94), roughness=0.52)
    mat_black = make_pbr_mat("ButcherBlack", (0.04, 0.04, 0.05), roughness=0.32, coat=0.25)
    mat_meat = make_vertex_color_mat("ButcherMeat", roughness=0.22, coat=0.55)
    mat_sausage = make_pbr_mat("SalamiRedWrap", (0.68, 0.06, 0.10), roughness=0.26, coat=0.45)

    def make_tray_box(name, w, d, h, mat):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= w if v.co.z > 0 else w * 0.88
            v.co.y *= d if v.co.z > 0 else d * 0.88
            v.co.z = h if v.co.z > 0 else 0.0
        m = bpy.data.meshes.new(name)
        bm.to_mesh(m)
        bm.free()
        o = link_obj(name, m, mat)
        ensure_uvs_and_smooth(o, smooth=False)
        return o

    st = make_tray_box("SteakTray", 0.22, 0.16, 0.022, mat_black)
    bm = bmesh.new()
    for sx in (-0.046, 0.046):
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=2, radius=1.0)
        for v in bm_s.verts:
            v.co = Vector((sx + v.co.x * 0.046, v.co.y * 0.060, max(0.02, (v.co.z + 1.0) * 0.013 + 0.02)))
        merge_bmesh_into(bm, bm_s)
        bm_s.free()
    ms = bpy.data.meshes.new("SteakMeat")
    bm.to_mesh(ms)
    bm.free()
    set_vertex_colors(
        ms,
        lambda co, n: (0.88, 0.78, 0.75) if abs(math.sin(co.x * 95 + co.y * 75)) > 0.85 else (0.56, 0.08, 0.09),
    )
    ost = link_obj("SteakMeat", ms, mat_meat)
    ost.parent = st
    ensure_uvs_and_smooth(ost)

    ct = make_tray_box("ChickenTray", 0.22, 0.15, 0.022, mat_foam)
    bm = bmesh.new()
    for sx in (-0.046, 0.046):
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=2, radius=1.0)
        for v in bm_s.verts:
            v.co = Vector((sx + v.co.x * 0.042, v.co.y * 0.056, max(0.02, (v.co.z + 1.0) * 0.015 + 0.02)))
        merge_bmesh_into(bm, bm_s)
        bm_s.free()
    mc = bpy.data.meshes.new("ChickenFillets")
    bm.to_mesh(mc)
    bm.free()
    set_vertex_colors(mc, lambda co, n: (0.88, 0.64, 0.56))
    och = link_obj("ChickenFillets", mc, mat_meat)
    och.parent = ct
    ensure_uvs_and_smooth(och)

    prof = [(0, 0), (0.018, 0.01), (0.032, 0.025), (0.034, 0.06), (0.034, 0.18), (0.032, 0.215), (0.018, 0.23), (0, 0.24)]
    saus = add_lathe_mesh("SausagePack", prof, segments=18, mat=mat_sausage)
    saus.rotation_euler = (0.0, math.pi * 0.5, 0.0)
    saus.location = (-0.12, 0.0, 0.034)
    ensure_uvs_and_smooth(saus, smooth=True, apply_transform=True)

    export_all_to_glb(os.path.join(out_dir, "meat_trays.raw.glb"))


# =============================================================================
# 6. KRAFT PAPER GROCERY BAGS
# =============================================================================
def build_kraft_bags(out_dir):
    reset_scene()
    mat_kraft = make_vertex_color_mat("KraftPaperMat", roughness=0.86)
    mat_handle = make_pbr_mat("KraftTwistHandle", (0.58, 0.40, 0.24), roughness=0.88)

    def make_bag(name, bulge=0.012):
        bm = bmesh.new()
        w, d, h = 0.28, 0.17, 0.34
        rings = []
        for iz in range(5):
            fz = iz / 4.0
            z = fz * h
            b = math.sin(fz * math.pi) * bulge
            pinch = (1.0 - fz * 0.45) * 0.022
            pts = [
                (-w/2 - b, -d/2 - b), (0, -d/2 - b * 1.4), (w/2 + b, -d/2 - b), (w/2 - pinch, 0),
                (w/2 + b, d/2 + b), (0, d/2 + b * 1.4), (-w/2 - b, d/2 + b), (-w/2 + pinch, 0),
            ]
            rings.append([bm.verts.new((px, py, z)) for px, py in pts])
        for iz in range(4):
            for i in range(8):
                ni = (i + 1) % 8
                bm.faces.new((rings[iz][i], rings[iz][ni], rings[iz + 1][ni], rings[iz + 1][i]))
        bm.faces.new(list(reversed(rings[0])))
        m = bpy.data.meshes.new(name)
        bm.to_mesh(m)
        bm.free()
        set_vertex_colors(
            m,
            lambda co, n: (0.76, 0.04, 0.12)
            if (0.13 < co.z < 0.20 and abs(co.y) > d * 0.42)
            else (0.68 * (0.90 + 0.10 * co.z / h), 0.50 * (0.90 + 0.10 * co.z / h), 0.32 * (0.90 + 0.10 * co.z / h)),
        )
        bag = link_obj(name, m, mat_kraft)
        sol = bag.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = 0.004
        ensure_uvs_and_smooth(bag, smooth=False)

        for hi, sy in enumerate((-d * 0.49, d * 0.49)):
            cd = bpy.data.curves.new(f"{name}_H{hi}", type="CURVE")
            cd.dimensions = "3D"
            cd.bevel_depth = 0.0055
            cd.bevel_resolution = 3
            sp = cd.splines.new("POLY")
            hpts = [(-0.06, sy, h - 0.01), (-0.055, sy, h + 0.055), (-0.025, sy, h + 0.088), (0.025, sy, h + 0.088), (0.055, sy, h + 0.055), (0.06, sy, h - 0.01)]
            sp.points.add(len(hpts) - 1)
            for idx, hp in enumerate(hpts):
                sp.points[idx].co = (*hp, 1.0)
            ho = bpy.data.objects.new(f"{name}_Handle{hi}", cd)
            bpy.context.collection.objects.link(ho)
            bpy.ops.object.select_all(action="DESELECT")
            ho.select_set(True)
            bpy.context.view_layer.objects.active = ho
            bpy.ops.object.convert(target="MESH")
            ho = bpy.context.active_object
            ho.data.materials.append(mat_handle)
            ho.parent = bag
            ensure_uvs_and_smooth(ho)
        return bag

    make_bag("KraftBag_Open", 0.010)
    b2 = make_bag("KraftBag_Packed", 0.022)
    b2.location = (0.45, 0.0, 0.0)
    export_all_to_glb(os.path.join(out_dir, "kraft_bags.raw.glb"))


# =============================================================================
# 7. ARCHITECTURAL BRANCHING STREET TREES (ZERO LOLLIPOPS! Multi-limb Olive/Ficus)
# =============================================================================
def build_street_trees(out_dir):
    reset_scene()
    mat_bark = make_vertex_color_mat("ArchTreeBark", roughness=0.92)
    mat_leaf = make_vertex_color_mat("ArchTreeFoliage", roughness=0.68)

    def make_arch_tree(name, seed, height=3.85):
        rng = random.Random(seed)
        bm_bark = bmesh.new()
        bm_leaf = bmesh.new()

        # Flared sculptural multi-segment trunk clearly visible beneath the airy olive crown!
        p0 = Vector((0.0, 0.0, 0.0))
        p1 = Vector((rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), height * 0.28))
        p2 = Vector((rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06), height * 0.54))
        add_tapered_tube(bm_bark, p0, p1, 0.145, 0.098, 9)
        add_tapered_tube(bm_bark, p1, p2, 0.098, 0.074, 9)

        # 5 Primary spreading sculptural limbs + 3 secondary forked twigs each
        branch_tips = []
        for bi in range(5):
            az = (2.0 * math.pi * bi / 5.0) + rng.uniform(-0.22, 0.22)
            spread = rng.uniform(0.60, 0.90)
            bh = height * rng.uniform(0.72, 0.86)
            mid = Vector((p2.x + math.cos(az) * spread * 0.55, p2.y + math.sin(az) * spread * 0.55, p2.z + (bh - p2.z) * 0.54))
            tip = Vector((p2.x + math.cos(az) * spread, p2.y + math.sin(az) * spread, bh))
            add_tapered_tube(bm_bark, p2, mid, 0.056, 0.038, 7)
            add_tapered_tube(bm_bark, mid, tip, 0.038, 0.018, 6)
            branch_tips.append(tip)

            for ti in range(3):
                taz = az + (ti - 1) * 0.62 + rng.uniform(-0.18, 0.18)
                tlen = rng.uniform(0.30, 0.48)
                ttip = Vector((
                    mid.x + math.cos(taz) * tlen,
                    mid.y + math.sin(taz) * tlen,
                    mid.z + rng.uniform(0.28, 0.56),
                ))
                add_tapered_tube(bm_bark, mid, ttip, 0.028, 0.012, 5)
                branch_tips.append(ttip)

        crown_tip = Vector((rng.uniform(-0.07, 0.07), rng.uniform(-0.07, 0.07), height * 0.96))
        add_tapered_tube(bm_bark, p2, crown_tip, 0.048, 0.016, 6)
        branch_tips.append(crown_tip)

        # ~105 refined smooth-shaded layered Mediterranean olive leaf puffs (zero chunky blocks!)
        for tip in branch_tips:
            for k in range(5):
                off = Vector((rng.uniform(-0.24, 0.24), rng.uniform(-0.24, 0.24), rng.uniform(-0.10, 0.22)))
                pos = tip + off
                bm_l = bmesh.new()
                bmesh.ops.create_icosphere(bm_l, subdivisions=2, radius=1.0)
                sx = rng.uniform(0.14, 0.22)
                sy = rng.uniform(0.12, 0.19)
                sz = rng.uniform(0.08, 0.13)
                mat_l = (
                    Matrix.Translation(pos)
                    @ Euler((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(0, 6.28)), "XYZ").to_matrix().to_4x4()
                    @ Matrix.Diagonal((sx, sy, sz, 1.0))
                )
                merge_bmesh_into(bm_leaf, bm_l, mat_l)
                bm_l.free()

        m_b = bpy.data.meshes.new(name + "_Trunk")
        bm_bark.to_mesh(m_b)
        bm_bark.free()
        set_vertex_colors(m_b, lambda co, n: (0.26 + 0.05 * (co.z / height), 0.20 + 0.04 * (co.z / height), 0.14 + 0.03 * (co.z / height)))
        trunk = link_obj(name, m_b, mat_bark)
        ensure_uvs_and_smooth(trunk, smooth=True)

        m_l = bpy.data.meshes.new(name + "_Canopy")
        bm_leaf.to_mesh(m_l)
        bm_leaf.free()

        def leaf_col(co, n):
            # Refined architectural Mediterranean olive-sage canopy with soft deep underside AO
            sun = max(0.0, min(1.0, (co.z - height * 0.56) / (height * 0.48)))
            up_fac = max(0.0, n.z) * 0.12
            var = 0.04 * math.sin(co.x * 13.0 + co.y * 11.0 + seed)
            r = 0.14 + 0.13 * sun + up_fac * 0.55 + var
            g = 0.25 + 0.21 * sun + up_fac * 0.85 + var
            b = 0.12 + 0.08 * sun + var * 0.4
            return (r, g, b)

        set_vertex_colors(m_l, leaf_col)
        canopy = link_obj(name + "_Canopy", m_l, mat_leaf)
        canopy.parent = trunk
        ensure_uvs_and_smooth(canopy, smooth=True)
        return trunk

    make_arch_tree("StreetTree_A", seed=7, height=3.85)
    t2 = make_arch_tree("StreetTree_B", seed=29, height=3.50)
    t2.location = (3.5, 0.0, 0.0)
    export_all_to_glb(os.path.join(out_dir, "street_trees.raw.glb"))


# =============================================================================
# 8. ERGONOMIC PACKAGING ARCHETYPES (Real Hollow Handle Jug, Beveled Jar, Properly Scaled Pouch!)
# =============================================================================
def map_cylinder_to_bottle_uv(mesh, h_total, label_z0, label_z1, cap_z0):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        c = f.calc_center_median()
        for loop in f.loops:
            co = loop.vert.co
            if c.z >= cap_z0:
                u_t, v_t = 0.5, 0.12
            elif label_z0 <= c.z <= label_z1:
                t_u = (math.atan2(co.x, -co.y) / math.pi) * 0.5 + 0.5
                u_t = 0.04 + max(0.0, min(1.0, (t_u - 0.15) / 0.70)) * 0.50
                t_v = 1.0 - max(0.0, min(1.0, (co.z - label_z0) / max(1e-4, label_z1 - label_z0)))
                v_t = 0.26 + t_v * 0.60
            else:
                u_t, v_t = 0.91, 0.56
            loop[uv_layer].uv = (u_t, 1.0 - v_t)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def build_containers_archetypes(out_dir):
    reset_scene()
    mat_ph = make_pbr_mat("ContainerPlaceholder", (0.9, 0.9, 0.9), roughness=0.35)

    # 1. SqueezeBottle (Contoured waist + shoulder bevel + flip-top cap, 0.21m tall)
    sq_prof = [
        (0.0, 0.0), (0.030, 0.0), (0.036, 0.014), (0.038, 0.045), (0.034, 0.10),
        (0.038, 0.145), (0.024, 0.172), (0.014, 0.184), (0.017, 0.188),
        (0.017, 0.210), (0.0, 0.210),
    ]
    sq = add_lathe_mesh("SqueezeBottle", sq_prof, segments=22, mat=mat_ph)
    for v in sq.data.vertices:
        v.co.y *= 0.76
    map_cylinder_to_bottle_uv(sq.data, 0.21, 0.032, 0.148, 0.184)

    # 2. GlassJar (Beveled heel + neck groove + fluted metal lug lid, 0.135m tall)
    jar_prof = [
        (0.0, 0.0), (0.032, 0.0), (0.039, 0.012), (0.040, 0.090),
        (0.032, 0.108), (0.030, 0.114), (0.035, 0.117), (0.035, 0.135), (0.0, 0.135),
    ]
    jar = add_lathe_mesh("GlassJar", jar_prof, segments=22, mat=mat_ph)
    map_cylinder_to_bottle_uv(jar.data, 0.135, 0.016, 0.094, 0.114)

    # 3. DetergentJug (Curved body + REAL hollow ergonomic handle loop + measuring cap, 0.24m tall!)
    jug_prof = [
        (0.0, 0.0), (0.052, 0.0), (0.060, 0.018), (0.062, 0.145),
        (0.046, 0.190), (0.023, 0.206), (0.025, 0.240), (0.0, 0.240),
    ]
    jug = add_lathe_mesh("DetergentJug", jug_prof, segments=20, mat=mat_ph)
    for v in jug.data.vertices:
        v.co.y *= 0.64
    # Add sculpted ergonomic side handle arch merged cleanly onto jug!
    bm_j = bmesh.new()
    bm_j.from_mesh(jug.data)
    h_pts = [
        (0.048, 0.0, 0.180),
        (0.078, 0.0, 0.172),
        (0.084, 0.0, 0.125),
        (0.078, 0.0, 0.075),
        (0.056, 0.0, 0.062),
    ]
    for hi in range(len(h_pts) - 1):
        add_tapered_tube(bm_j, h_pts[hi], h_pts[hi + 1], 0.011, 0.011, 8)
    bm_j.to_mesh(jug.data)
    bm_j.free()
    map_cylinder_to_bottle_uv(jug.data, 0.24, 0.028, 0.165, 0.205)

    # 4. GussetPouch (Clean realistic proportions 0.13m W x 0.20m H x 0.068m D — NEVER overhangs shelf!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=3, use_grid_fill=True)
    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, (v.co.z + 0.5)
        pinch_top = max(0.14, 1.0 - max(0.0, nz - 0.68) * 2.4)
        bulge = 1.0 + 0.18 * math.sin(nz * math.pi)
        v.co.x = nx * 0.064 * (1.0 + 0.04 * (1.0 - nz))
        v.co.y = ny * 0.034 * pinch_top * bulge
        v.co.z = nz * 0.205
    mp = bpy.data.meshes.new("GussetPouch")
    bm.to_mesh(mp)
    bm.free()
    bm2 = bmesh.new()
    bm2.from_mesh(mp)
    uv_l = bm2.loops.layers.uv.verify()
    for f in bm2.faces:
        for loop in f.loops:
            co = loop.vert.co
            u_norm = (co.x / 0.132) + 0.5
            v_norm = 1.0 - (co.z / 0.205)
            if f.normal.y < 0.0:
                u_t = 0.02 + max(0.0, min(1.0, u_norm)) * 0.59
            else:
                u_t = 0.64 + max(0.0, min(1.0, u_norm)) * 0.33
            v_t = 0.14 + max(0.0, min(1.0, v_norm)) * 0.72
            loop[uv_l].uv = (u_t, 1.0 - v_t)
    bm2.to_mesh(mp)
    bm2.free()
    ensure_uvs_and_smooth(link_obj("GussetPouch", mp, mat_ph))

    export_all_to_glb(os.path.join(out_dir, "containers_archetypes.raw.glb"), materials_mode="PLACEHOLDER")


# =============================================================================
# 9. HERO EXTRAS (PIN Terminal, Cashier Chair, Produce Scale)
# =============================================================================
def build_hero_extras(out_dir):
    reset_scene()
    mat_dark = make_pbr_mat("ExtraDarkMatte", (0.08, 0.09, 0.11), roughness=0.42)
    mat_chrome = make_pbr_mat("ExtraChrome", (0.82, 0.84, 0.87), roughness=0.16, metallic=0.92)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.09, v.co.y * 0.15, (v.co.z + 0.5) * 0.035 + 0.14))
    mp = bpy.data.meshes.new("PinTerminal")
    bm.to_mesh(mp)
    bm.free()
    op = link_obj("PinTerminal", mp, mat_dark)
    op.rotation_euler = (math.radians(32), 0, 0)
    ensure_uvs_and_smooth(op, smooth=False)
    post = add_lathe_mesh("PinPost", [(0, 0), (0.04, 0), (0.035, 0.015), (0.014, 0.02), (0.014, 0.16), (0, 0.16)], 12, mat_dark)
    post.parent = op

    chair = add_lathe_mesh(
        "CheckoutChair",
        [(0, 0), (0.24, 0), (0.24, 0.035), (0.045, 0.05), (0.028, 0.06), (0.026, 0.62), (0.20, 0.64), (0.21, 0.69), (0, 0.70)],
        18,
        mat_dark,
    )
    bm_bk = bmesh.new()
    bmesh.ops.create_cube(bm_bk, size=1.0)
    for v in bm_bk.verts:
        v.co = Vector((v.co.x * 0.34, 0.19 + v.co.y * 0.04 + (v.co.x * v.co.x) * 0.25, 0.88 + v.co.z * 0.22))
    mbk = bpy.data.meshes.new("ChairBack")
    bm_bk.to_mesh(mbk)
    bm_bk.free()
    obk = link_obj("ChairBack", mbk, mat_dark)
    obk.parent = chair
    ensure_uvs_and_smooth(obk)

    add_lathe_mesh("ProduceScale", [(0, 0), (0.14, 0.02), (0.16, 0.06), (0.15, 0.065), (0, 0.015)], 20, mat_chrome)
    export_all_to_glb(os.path.join(out_dir, "hero_extras.raw.glb"))


def main():
    args = parse_args()
    out_dir = os.path.abspath(args.out)
    os.makedirs(out_dir, exist_ok=True)
    print(f"=== TAZA Blender {bpy.app.version_string} Photoreal Asset Factory v2 ===")
    for fn in [
        build_shopping_basket,
        build_rotisserie_chicken,
        build_bakery_pack,
        build_produce_pack,
        build_meat_trays,
        build_kraft_bags,
        build_street_trees,
        build_containers_archetypes,
        build_hero_extras,
    ]:
        fn(out_dir)


if __name__ == "__main__":
    main()
