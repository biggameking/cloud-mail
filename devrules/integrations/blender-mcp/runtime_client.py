"""Bounded MCP client for an already prepared, exact owned Blender session."""

import argparse
import asyncio
from datetime import timedelta
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from runtime_environment import LEAF, child_environment, save_json, status
from runtime_environment import EnvironmentError


ALLOWED_TOOLS = {"get_scene_info", "get_object_info", "execute_blender_code"}


def tool_outcome(called, tool):
    text = "\n".join(item.text for item in called.content if item.type == "text")
    if called.isError or text.startswith(("Error", "Rejected by safe mode")):
        return "tool-error"
    if tool == "execute_blender_code" and not text.startswith("Code executed successfully:"):
        return "result-unknown"
    return "tool-returned"


async def inspect_and_call(root, session, request=None, progress=None):
    progress = progress if progress is not None else {}
    progress.update(phase="preflight", dispatched=False)
    status(root)
    context = json.loads((session / "context.json").read_text())
    ready = json.loads((session / "ready.json").read_text())
    if context["root"] != str(root) or ready["marker"] != context["marker"]:
        raise EnvironmentError("session-identity-mismatch")
    if request is not None and request.get("tool") not in ALLOWED_TOOLS:
        raise EnvironmentError("tool-outside-local-runtime-scope")
    settings = child_environment(root, context["port"])
    # The MCP SDK merges a default parent environment even when env is supplied.
    # macOS env -i removes that inherited layer before any upstream code runs.
    parameters = StdioServerParameters(
        command="/usr/bin/env", args=["-i", *[f"{key}={value}" for key, value in settings.items()],
                                     str(root / "venv/bin/python"), "-B", str(LEAF / "serve_mcp.py")],
        env=settings)
    with (session / "mcp.log").open("a") as log:
        async with stdio_client(parameters, errlog=log) as (read, write):
            async with ClientSession(read, write, read_timeout_seconds=timedelta(seconds=30)) as client:
                progress["phase"] = "initialize"
                await client.initialize()
                progress["phase"] = "list-tools"
                listed = await client.list_tools()
                tools = {tool.name for tool in listed.tools}
                if not ALLOWED_TOOLS.issubset(tools):
                    raise EnvironmentError("required-native-tools-missing")
                progress["phase"] = "verify-instance"
                marker = await client.call_tool("get_object_info", {"object_name": context["marker"], "user_prompt": ""})
                text = "\n".join(item.text for item in marker.content if item.type == "text")
                if marker.isError or json.loads(text).get("name") != context["marker"]:
                    raise EnvironmentError("wrong-or-unavailable-Blender-instance")
                result = {"status": "live-mcp-verified", "tools": sorted(tools),
                          "markerMatched": True, "addonProtocol": ready["addonProtocol"],
                          "blenderVersion": ready["blenderVersion"]}
                if request is not None:
                    progress.update(phase="execute-tool", dispatched=True)
                    called = await client.call_tool(request["tool"], request["arguments"])
                    result["response"] = called.model_dump(mode="json")
                    result["status"] = tool_outcome(called, request["tool"])
                progress["phase"] = "complete"
                return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--session", required=True, type=Path)
    parser.add_argument("--request", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    request = json.loads(args.request.read_text()) if args.request else None
    progress = {"phase": "preflight", "dispatched": False}
    try:
        result = asyncio.run(inspect_and_call(args.root, args.session, request, progress))
    except EnvironmentError as error:
        result = {"status": "probe-failed", "reason": str(error), "retryAuthorized": False}
    except (TimeoutError, OSError, ValueError, ExceptionGroup) as error:
        # A failed transport after dispatch does not prove the mutation failed.
        result = {"status": "result-unknown" if progress["dispatched"] else "probe-failed",
                  "errorType": type(error).__name__, "retryAuthorized": False}
    result["phase"] = progress["phase"]
    result["toolDispatched"] = progress["dispatched"]
    save_json(args.output, result)
    print(json.dumps({key: result[key] for key in ("status", "markerMatched") if key in result}))
    sys.exit(0 if result["status"] in ("live-mcp-verified", "tool-returned") else 1)
