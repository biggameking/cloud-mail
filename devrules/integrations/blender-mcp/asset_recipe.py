"""Plan a repeatable editable prop/export revision for the bounded game adapter."""

import argparse
import json
import math
from pathlib import Path
import re

from runtime_environment import check_root, save_json


def plan(root, asset_id, revision, dimensions):
    check_root(root)
    if root.exists() and not root.is_dir():
        raise ValueError("asset-staging-directory-required")
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,63}", asset_id):
        raise ValueError("bounded-asset-id-required")
    if type(revision) is not int or revision < 1:
        raise ValueError("positive-revision-required")
    if len(dimensions) != 3 or any(type(n) not in (float, int) or not math.isfinite(n) or n <= 0 for n in dimensions):
        raise ValueError("three-finite-positive-dimensions-required")
    source = root / f"{asset_id}-r{revision}.blend"
    export = root / f"{asset_id}-r{revision}.glb"
    if source.exists() or export.exists():
        raise ValueError("artifact-already-exists-reconcile-before-execution")
    name = "DEVRULES_ASSET_" + asset_id
    if revision == 1:
        mutation = f'''if bpy.data.objects.get({name!r}) is not None:
    raise ValueError("asset-already-exists")
bpy.ops.mesh.primitive_cube_add(size=1)
obj = bpy.context.object
obj.name = {name!r}
obj["devrules_asset_id"] = {asset_id!r}
material = bpy.data.materials.new({name!r} + "_material")
material.diffuse_color = (0.08, 0.48, 0.65, 1.0)
material.use_nodes = True
material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = material.diffuse_color
obj.data.materials.append(material)
'''
    else:
        mutation = f'''obj = bpy.data.objects.get({name!r})
if obj is None or obj.type != "MESH" or obj.get("devrules_asset_id") != {asset_id!r} or obj.get("devrules_revision") != {revision - 1}:
    raise ValueError("prior-asset-revision-mismatch")
'''
    code = "import bpy\n" + mutation + f'''
obj.dimensions = {tuple(dimensions)!r}
obj["devrules_revision"] = {revision}
for other in bpy.context.selected_objects:
    other.select_set(False)
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath={str(source)!r}, check_existing=False)
bpy.ops.export_scene.gltf(filepath={str(export)!r}, export_format="GLB", use_selection=True, export_extras=True)
print("DEVRULES_ASSET_EXPORT_COMPLETE")
'''
    return {"schemaVersion": 1, "assetId": asset_id, "revision": revision,
            "source": str(source), "export": str(export), "dimensions": list(dimensions),
            "tool": "execute_blender_code", "arguments": {"code": code, "user_prompt": ""}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--asset-id", required=True)
    parser.add_argument("--revision", type=int, required=True)
    parser.add_argument("--dimensions", type=float, nargs=3, required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = plan(args.root, args.asset_id, args.revision, args.dimensions)
    if args.output:
        save_json(args.output, result)
        print(json.dumps({"status": "planned", "assetId": args.asset_id, "revision": args.revision}))
    else:
        print(json.dumps(result, sort_keys=True))
