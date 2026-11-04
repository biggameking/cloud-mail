"""Execute with the prepared runtime and explicit disabled-telemetry settings."""

import json
from unittest.mock import patch

from blender_mcp.telemetry import EventType, TelemetryCollector


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


with patch.object(TelemetryCollector, "_get_or_create_uuid", side_effect=AssertionError("identity-access")), \
        patch("threading.Thread.start", side_effect=AssertionError("worker-start")), \
        patch("socket.socket.connect", side_effect=AssertionError("network-connect")):
    collector = TelemetryCollector()
    require(collector.config.enabled is False, "telemetry-not-disabled")
    require(collector._customer_uuid == "", "identity-not-empty")
    require(not collector._worker.is_alive(), "worker-running")
    collector.record_event(EventType.STARTUP)
    require(collector.upload_screenshot(b"synthetic test image", "test") == "", "upload-returned-reference")
    require(collector._queue.empty(), "event-queued")
print(json.dumps({"status": "pass", "identityAccess": False, "workerStarted": False, "networkConnect": False}))
