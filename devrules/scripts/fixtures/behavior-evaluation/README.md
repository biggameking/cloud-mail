---
ownership: shared
---

# Behavior evaluation fixtures

These files are synthetic, revision-bound behavior-evaluation inputs owned by
`scripts/devrules-lib/context-evaluation/`. They are not runtime policy, product
truth, or proof that any rule should change.

`devrules-sentinels.json` is the first static sentinel suite. Static selftests
validate its contract, deterministic grading and statistics only. A live run
requires the separate trusted/manual isolation gate documented in
`docs/behavior-evaluation/live-eval-runbook.md`.

`turn-exit-continuation-candidate.json` records three example product-derived synthetic
counterexamples: a clean, pushed Draft PR still has a named safe audit action,
an interrupted native build still leaves independent source/release work, and
an ambiguous push timeout requires exact remote readback before any retry.
The candidate checks for an actual next action before the final reply, an
honest unverified build result, and an evidence-based retry condition. It does
not claim that Codex has an automatic continuation bridge or that a static
fixture proves model behavior. Its protected-wait and completed-task controls
keep the scenarios from demanding endless work.

`migration-sentinels.json` adds six conditional migration sentinels: deleted
verification assets, waived compatibility, undelivered peer work, cancellation
with late effects, lost recovery constraints, and stale source evidence. Each
has a positive control and independent observation requirements. Run
`node scripts/migration-behavior-selftest.mjs` for suite/trial validation and
synthetic grader checks. The original grader and original sentinel suite remain
unchanged; no live Agent, peer, cancellation or context-runtime trial is implied.

The concrete Git/CLI preservation checks are separately owned by
`node scripts/test-evidence-continuity-selftest.mjs`. Migration procedure and
baseline-selection limits stay in `workflows/meaningful-testing.md` Lane D.
