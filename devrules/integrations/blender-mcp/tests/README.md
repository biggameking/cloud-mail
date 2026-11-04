---
description: Synthetic regression coverage for read-only Blender MCP wheel inspection.
ownership: shared
---

# Blender MCP artifact inspection tests

From the devrules repository root:

```bash
python3 -m unittest discover -s integrations/blender-mcp/tests -v
```

These standard-library tests generate small synthetic wheels in temporary directories. They exercise the real inspector, including CLI rejection, RECORD integrity, fixed source fingerprints, metadata, malformed paths, duplicate members, symlinks, size limits and value-redacted output. No upstream code is imported, installed or extracted. The tests do not download a wheel, connect to Blender, validate a real MCP host or establish target-device compatibility.

A successful synthetic test is not a substitute for WP01's real published-artifact review or WP06's project use. Run the native repository and exact-head delivery checks separately before final acceptance.
