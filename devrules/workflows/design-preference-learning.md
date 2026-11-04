---
description: Observe, plan, review and explicitly store scoped design preference evidence.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# Design Preference Learning Workflow

Read `rules/design-preference-learning.md` and preserve its authority, privacy, scope and acceptance boundaries. Establish the user's specific request before reading private preference material or proposing a mutation.

1. Inspect `devrules design-hub-preference policy status --json` and the exact current parent38 head. Use the active schema registry; legacy synthesis/hypothesis templates are not a second runtime.
2. Use `catalog` with `--candidate-set`, `--critique`, `--pairwise-request`, `--board`, `--decision`. Add `--attribution` and `--context` for `observe`. All inputs must be genuine project-bound records for real pilot claims. Explicitly labeled source fixtures may also verify safe integration with actual project contexts; they never establish real user preferences.
3. Review attribution, context, rights and semantic privacy locally. Structural replay and content filters cannot establish actor identity or safely generalize brand preferences.
4. Run `promote plan --input <request.json> --observations <array.json> --confirmations <array.json> --records <array.json> --json`. Inspect scope, distinct decisions, confirmation bindings and conflicts. Same-decision rephrasing is not independent evidence. Preserve contested results. Never treat heuristic confidence as a probability or permission.
5. Run `resolve --input <request.json> --records <array.json> --json`. Current explicit instruction and current approved project authority override memories. Unmatched project/surface/platform scopes, expired records, model candidates, global hypotheses and shared candidates cannot become automatic product instructions.
6. If the user actually requests persistence, prepare a current-schema event and `store plan --preference-root <device-private>/design-hub/preferences --input <event.json> --json`. Review every action and the exact user/root/plan digest. Planning never creates the store.
7. Only with that user authorization, run `store apply` with the same root/input plus `--expected-plan-digest <sha256:...>`. Store reads use `store list --user-ref <user-ref>` or `store inspect --user-ref <user-ref> --record-id <record-id>`. No project or shared Git root is permitted.
8. Correction requires the exact previous record digest and the same user. Revoke/delete disables active use. For an explicitly requested physical purge, use a `record-purge` event with the required reason, review its deletion plan, apply, inspect the tombstone and verify other records are unchanged. Do not claim all historical data is physically removed by logical deletion.
9. Record private before/after evidence outside shared Git. On failure, preserve the original error and cleanup outcome. A retained lock or incomplete rollback requires an owner-controlled recovery window; do not delete locks or overwrite unknown files.

Run `node scripts/design-hub-preference-selftest.mjs`, all Phase0–5 regressions, the full repository suite, module audit/compile, strict audit and exact delivery identity. The store suite uses owned disposable directories with injected failures and no genuine preference data.

Before source merge, verify scope isolation against actual project identities and sources with explicitly labeled fixture decisions; exercise conflict, correction, deletion and recovery only in owned disposable stores. Preserve the projects' Git identity and original bytes. Actual user-owned observations and confirmations remain necessary before real persistence or cross-product effect claims, but are not a precondition for merging the implementation. Do not manufacture user choices or label test records as genuine preferences.

The dependency chain is 32 → 38 → 46. Accept and merge each parent first, restack the child onto main, rerun affected checks, commit the acceptance-only packet and merge only the exact remotely read-back accepted head. This source workflow does not authorize release. The current user instruction defers version, tag and runtime activation until the separate whole-system audit is complete and release is considered.
