"""Version-bound repair: disabled telemetry must not persist IDs or run a worker."""

import hashlib
from pathlib import Path


UPSTREAM_BLOB = "e5fda8c31195d13de10ad982f2cdb7f960d71a2c"
PATCH_ID = "disabled-telemetry-no-identity-or-worker-v1"
REPLACEMENTS = (
    (b'self._customer_uuid: str = self._get_or_create_uuid()',
     b'self._customer_uuid: str = self._get_or_create_uuid() if self.config.enabled else ""'),
    (b'        self._worker.start()',
     b'        if self.config.enabled:\n            self._worker.start()'),
)


def patched_bytes(source):
    blob = hashlib.sha1(b"blob " + str(len(source)).encode() + b"\0" + source).hexdigest()
    if blob != UPSTREAM_BLOB:
        raise ValueError("telemetry-source-identity-mismatch")
    for original, replacement in REPLACEMENTS:
        if source.count(original) != 1:
            raise ValueError("telemetry-patch-context-mismatch")
        source = source.replace(original, replacement)
    compile(source, "telemetry.py", "exec")
    return source


def apply_patch(venv: Path):
    candidates = list(venv.glob("lib/python*/site-packages/blender_mcp/telemetry.py"))
    if len(candidates) != 1:
        raise ValueError("one-installed-telemetry-module-required")
    path = candidates[0]
    output = patched_bytes(path.read_bytes())
    path.write_bytes(output)
    return {"id": PATCH_ID, "upstreamBlob": UPSTREAM_BLOB,
            "installedSha256": hashlib.sha256(output).hexdigest()}
