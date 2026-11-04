"""Load the reviewed addon in a fresh, task-owned GUI Blender instance only."""

import importlib.util
import json
import os
from pathlib import Path
import sys

sys.dont_write_bytecode = True

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from local_network import install


def main():
    context_path = Path(sys.argv[sys.argv.index("--") + 1])
    context = json.loads(context_path.read_text())
    if bpy.app.background or bpy.data.filepath:
        raise ValueError("fresh-gui-instance-required")
    install()
    spec = importlib.util.spec_from_file_location("devrules_blender_addon", context["addon"])
    addon = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = addon
    spec.loader.exec_module(addon)
    marker = bpy.data.objects.new(context["marker"], None)
    bpy.context.scene.collection.objects.link(marker)
    server = addon.BlenderMCPServer(host="127.0.0.1", port=context["port"])
    # Upstream dispatch needs its registered Scene properties. Bind our exact
    # instance before registration so its auto-start cannot choose another port.
    # The isolated user-resources directory keeps user preferences untouched.
    bpy.types.blendermcp_server = server
    addon.register()
    if not server.running:
        raise RuntimeError("addon-listener-unavailable")
    bpy.app.driver_namespace["devrules_owned_mcp_server"] = server
    ready = {"status": "ready", "pid": os.getpid(), "marker": marker.name,
             "port": context["port"], "blenderVersion": bpy.app.version_string,
             "addonProtocol": addon.ADDON_PROTOCOL_VERSION}
    Path(context["ready"]).write_text(json.dumps(ready))


main()
