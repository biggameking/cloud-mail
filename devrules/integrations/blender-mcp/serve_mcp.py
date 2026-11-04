"""Private stdio entry, called with the launcher's literal-only environment."""

from local_network import install

install()

from blender_mcp.server import main

main()
