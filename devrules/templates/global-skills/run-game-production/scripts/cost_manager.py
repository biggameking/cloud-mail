#!/usr/bin/env python3
"""Append-only production cost ledger and budget reporting."""
from __future__ import annotations

from collections import defaultdict
from pathlib import Path
from typing import Any
import csv
import hashlib
import json
import math

from agp_core import AGPError, RuntimeStore, utc_now

LEGACY_FIELDS = ["schema_version", "entry_id", "project_id", "milestone_id", "task_id", "asset_id", "category",
                 "description", "quantity", "unit", "unit_cost", "currency", "total_cost", "recorded_at", "source", "notes"]
FIELDS = LEGACY_FIELDS + [
    "expected_bytes", "observed_bytes", "duration_seconds", "attempts", "retention_class", "dedup_key",
    "raw_evidence_policy", "reproduction_recipe", "product_delta_id", "outcome_class",
    "risk_reduction", "artifact_maturity_observation",
]
RETENTION_CLASSES = {"hot", "cold", "archive", "ephemeral"}
OUTCOME_CLASSES = {"player_visible", "enabling", "risk_reduction", "maintenance", "unknown"}


def _number(value: Any, *, integer: bool = False, minimum: float = 0.0) -> int | float | None:
    if isinstance(value, bool):
        return None
    try:
        converted = int(value) if integer else float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(float(converted)) or converted < minimum:
        return None
    return converted


def _json_cell(value: Any) -> str:
    if value is None or value == "":
        return ""
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _read_header(path: Path) -> list[str]:
    if not path.exists() or path.stat().st_size == 0:
        return list(FIELDS)
    with path.open("r", encoding="utf-8", newline="") as handle:
        header = next(csv.reader(handle), [])
    # Preserve an older append-only ledger shape.  New observations are still
    # written to the legacy columns and remain readable by old runtimes.
    return header if header else list(FIELDS)


def ledger_path(store: RuntimeStore) -> Path:
    return store.path("cost-ledger.csv")


def add_cost(store: RuntimeStore, *, actor: str, category: str, description: str, quantity: float,
             unit: str, unit_cost: float, currency: str, milestone_id: str = "", task_id: str = "",
             asset_id: str = "", source: str = "manual", notes: str = "",
             expected_bytes: int | float | None = None, observed_bytes: int | float | None = None,
             duration_seconds: int | float | None = None, attempts: int | None = None,
             retention_class: str = "hot", dedup_key: str = "",
             raw_evidence_policy: str = "minimal-proof", reproduction_recipe: Any = None,
             product_delta_id: str = "", outcome_class: str = "unknown", risk_reduction: Any = None,
             artifact_maturity_observation: str = "") -> dict[str, Any]:
    path = ledger_path(store)
    path.parent.mkdir(parents=True, exist_ok=True)
    exists = path.exists()
    if retention_class not in RETENTION_CLASSES:
        raise AGPError(f"retention_class must be one of {sorted(RETENTION_CLASSES)}")
    if outcome_class not in OUTCOME_CLASSES:
        raise AGPError(f"outcome_class must be one of {sorted(OUTCOME_CLASSES)}")
    if not str(raw_evidence_policy or "").strip():
        raise AGPError("raw_evidence_policy must be a non-empty policy identifier")
    fingerprint = hashlib.sha256(f"{description}\0{quantity}\0{unit}\0{unit_cost}\0{currency}".encode("utf-8")).hexdigest()[:8]
    entry_id = f"COST-{utc_now().replace(':', '').replace('-', '')}-{fingerprint}"
    config = store.read("runtime-config.json")
    expected_value = _number(expected_bytes, integer=True)
    observed_value = _number(observed_bytes, integer=True)
    duration_value = _number(duration_seconds)
    attempts_value = _number(attempts if attempts is not None else 1, integer=True, minimum=1) or 1
    row = {
        "schema_version": "2.0.0", "entry_id": entry_id,
        "project_id": config.get("project", {}).get("id", "unknown"), "milestone_id": milestone_id,
        "task_id": task_id, "asset_id": asset_id, "category": category, "description": description,
        "quantity": quantity, "unit": unit, "unit_cost": unit_cost, "currency": currency,
        "total_cost": quantity * unit_cost, "recorded_at": utc_now(), "source": source, "notes": notes,
        "expected_bytes": expected_value, "observed_bytes": observed_value,
        "duration_seconds": duration_value, "attempts": attempts_value,
        "retention_class": retention_class, "dedup_key": dedup_key,
        "raw_evidence_policy": raw_evidence_policy,
        "reproduction_recipe": _json_cell(reproduction_recipe),
        "product_delta_id": product_delta_id, "outcome_class": outcome_class,
        "risk_reduction": _json_cell(risk_reduction),
        "artifact_maturity_observation": artifact_maturity_observation,
    }
    header = _read_header(path)
    with path.open("a", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=header, extrasaction="ignore")
        if not exists:
            writer.writeheader()
        writer.writerow(row)
    store.record_event("cost.recorded", actor, entity_type="cost-entry", entity_id=entry_id,
                       after={"category": category, "total_cost": row["total_cost"], "currency": currency})
    return row


def cost_report(store: RuntimeStore) -> dict[str, Any]:
    path = ledger_path(store)
    rows = []
    if path.exists():
        with path.open("r", encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))
    by_currency = defaultdict(float)
    by_category = defaultdict(float)
    by_milestone = defaultdict(float)
    expected_bytes = 0
    observed_bytes = 0
    duration_seconds = 0.0
    attempts = 0
    known_expected = 0
    known_observed = 0
    dedup_sizes: dict[str, int] = {}
    by_retention = defaultdict(lambda: {"entry_count": 0, "observed_bytes": 0, "duration_seconds": 0.0, "attempts": 0})
    by_outcome = defaultdict(lambda: {"entry_count": 0, "cost": defaultdict(float), "observed_bytes": 0, "duration_seconds": 0.0, "attempts": 0})
    by_product_delta = defaultdict(lambda: {"entry_count": 0, "cost": defaultdict(float), "observed_bytes": 0})
    risk_reduction_entries = 0
    for row in rows:
        try:
            total = float(row.get("total_cost", 0))
        except ValueError:
            total = 0.0
        currency = row.get("currency", "UNKNOWN")
        by_currency[currency] += total
        by_category[f"{currency}:{row.get('category', 'unknown')}"] += total
        by_milestone[f"{currency}:{row.get('milestone_id') or 'unassigned'}"] += total
        expected = _number(row.get("expected_bytes"), integer=True)
        observed = _number(row.get("observed_bytes"), integer=True)
        duration = _number(row.get("duration_seconds"))
        row_attempts = _number(row.get("attempts", 1), integer=True, minimum=1) or 1
        if expected is not None:
            expected_bytes += int(expected)
            known_expected += 1
        if observed is not None:
            observed_int = int(observed)
            observed_bytes += observed_int
            known_observed += 1
            dedup_key = str(row.get("dedup_key", "") or "")
            if dedup_key:
                dedup_sizes[dedup_key] = max(dedup_sizes.get(dedup_key, 0), observed_int)
        if duration is not None:
            duration_seconds += float(duration)
        attempts += int(row_attempts)
        retention = str(row.get("retention_class", "hot") or "hot")
        if retention not in RETENTION_CLASSES:
            retention = "hot"
        retention_row = by_retention[retention]
        retention_row["entry_count"] += 1
        retention_row["observed_bytes"] += int(observed or 0)
        retention_row["duration_seconds"] += float(duration or 0)
        retention_row["attempts"] += int(row_attempts)
        outcome = str(row.get("outcome_class", "unknown") or "unknown")
        if outcome not in OUTCOME_CLASSES:
            outcome = "unknown"
        outcome_row = by_outcome[outcome]
        outcome_row["entry_count"] += 1
        outcome_row["cost"][currency] += total
        outcome_row["observed_bytes"] += int(observed or 0)
        outcome_row["duration_seconds"] += float(duration or 0)
        outcome_row["attempts"] += int(row_attempts)
        delta_id = str(row.get("product_delta_id", "") or "")
        if delta_id:
            delta_row = by_product_delta[delta_id]
            delta_row["entry_count"] += 1
            delta_row["cost"][currency] += total
            delta_row["observed_bytes"] += int(observed or 0)
        if row.get("risk_reduction"):
            risk_reduction_entries += 1
    outcome_payload = {}
    for key in ("player_visible", "enabling", "risk_reduction", "maintenance", "unknown"):
        value = by_outcome.get(key, {"entry_count": 0, "cost": {}, "observed_bytes": 0, "duration_seconds": 0.0, "attempts": 0})
        outcome_payload[key] = {
            "entry_count": value["entry_count"],
            "cost": dict(sorted(dict(value["cost"]).items())) if isinstance(value["cost"], dict) else {},
            "observed_bytes": value["observed_bytes"],
            "duration_seconds": value["duration_seconds"],
            "attempts": value["attempts"],
        }
    deduplicated = sum(dedup_sizes.values())
    product_delta_payload = {
        key: {
            "entry_count": value["entry_count"],
            "cost": dict(sorted(dict(value["cost"]).items())),
            "observed_bytes": value["observed_bytes"],
        }
        for key, value in sorted(by_product_delta.items())
    }
    report = {
        "generated_at": utc_now(), "entry_count": len(rows),
        "by_currency": dict(sorted(by_currency.items())), "by_category": dict(sorted(by_category.items())),
        "by_milestone": dict(sorted(by_milestone.items())),
        "budget_currency": "", "money_limit": None, "spent": None,
        "remaining": None,
        "over_budget": None,
        "budget_note": "Budgets and spending authority remain plan/project-owned; this ledger records observations only.",
        "evidence_economics": {
            "expected_bytes": expected_bytes if known_expected else None,
            "expected_bytes_known_count": known_expected,
            "observed_bytes": observed_bytes,
            "observed_bytes_known_count": known_observed,
            "deduplicated_observed_bytes": deduplicated,
            "dedup_savings_bytes": observed_bytes - deduplicated,
            "duration_seconds": duration_seconds,
            "attempts": attempts,
            "by_retention_class": dict(sorted(by_retention.items())),
            "by_outcome_class": outcome_payload,
            "by_product_delta": product_delta_payload,
            "risk_reduction_entry_count": risk_reduction_entries,
            "no_player_progress_ratio": (
                sum(value["entry_count"] for key, value in by_outcome.items() if key != "player_visible") / len(rows)
                if rows else None
            ),
        },
    }
    return report
