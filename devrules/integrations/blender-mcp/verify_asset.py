"""Verify a planned .blend/GLB pair in a separate factory-startup Blender."""

import hashlib
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True

import bpy


def dimensions_match(actual, expected):
    return all(abs(a - b) <= 0.00001 for a, b in zip(actual, expected))


def verify(plan):
    source, exported = Path(plan["source"]), Path(plan["export"])
    if not bpy.app.background or source.parent != exported.parent:
        raise ValueError("isolated-consumer-and-one-asset-root-required")
    for path in (source, exported):
        if not path.is_absolute() or path.is_symlink() or path.resolve() != path or not path.is_file():
            raise ValueError("exact-regular-artifact-required")
    name = "DEVRULES_ASSET_" + plan["assetId"]
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    obj = bpy.data.objects.get(name)
    if obj is None or obj.type != "MESH" or obj.get("devrules_revision") != plan["revision"]:
        raise ValueError("editable-source-identity-mismatch")
    source_dimensions = list(obj.dimensions)
    if not dimensions_match(source_dimensions, plan["dimensions"]):
        raise ValueError("editable-source-dimensions-mismatch")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(exported))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if len(meshes) != 1:
        raise ValueError("exported-mesh-count-mismatch")
    imported = meshes[0]
    if imported.name != name or imported.get("devrules_revision") != plan["revision"]:
        raise ValueError("exported-asset-identity-mismatch")
    if not dimensions_match(list(imported.dimensions), plan["dimensions"]) or not imported.data.vertices:
        raise ValueError("consumer-geometry-mismatch")
    return {"status": "pass", "assetId": plan["assetId"], "revision": plan["revision"],
            "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "exportSha256": hashlib.sha256(exported.read_bytes()).hexdigest(),
            "sourceDimensions": source_dimensions, "consumerDimensions": list(imported.dimensions),
            "consumerMeshCount": len(meshes), "consumerVertexCount": len(imported.data.vertices),
            "consumer": "Blender " + bpy.app.version_string,
            "projectIntegrationVerified": False}


arguments = sys.argv[sys.argv.index("--") + 1:]
plan = json.loads(Path(arguments[0]).read_text())
result = verify(plan)
Path(arguments[1]).write_text(json.dumps(result, indent=2) + "\n")
print("DEVRULES_ASSET_CONSUMER_PASS")
