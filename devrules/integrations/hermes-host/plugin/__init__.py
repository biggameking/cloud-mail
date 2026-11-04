"""Native Hermes entry. No model, tool, memory or scheduler replacement."""
from pathlib import Path

from .runtime import Adapter


def register(ctx):
    adapter = Adapter(Path(__file__).parent, ctx)
    required = ("register_system_prompt_section", "register_hook", "register_skill", "register_command")
    if any(not callable(getattr(ctx, name, None)) for name in required):
        raise RuntimeError("Hermes lacks a required DevRules plugin surface; upgrade or use the canonical CLI.")
    ctx.register_system_prompt_section(
        "devrules.entry", adapter.entry_context, max_chars=1800,
    )
    ctx.register_skill("entry", Path(__file__).parent / "skills" / "entry" / "SKILL.md",
                       description="Enter the canonical DevRules work system.")
    ctx.register_hook("pre_llm_call", adapter.before_turn)
    ctx.register_command("devrules", adapter.command,
                         description="Read DevRules host status or route a task.",
                         args_hint="status | route <task>")
