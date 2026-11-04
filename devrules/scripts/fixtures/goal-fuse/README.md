---
ownership: shared
---

# Goal fuse aggregate replay fixtures

244 turn features and 498 commit file-category counts supplied for DR-D002;
DR-D003 adds the timestamp-only v2 turn fixture (20,919 probe events).
No conversation text, product filenames, account identifiers or private paths
are present. `old-thread-turns-v2.jsonl` is the replay input, with observed
`probe_events: [[ISO timestamp, category], ...]`. The original
`old-thread-turns.jsonl` is retained for historical aggregate comparison;
`old-repo-commits.jsonl` aligns product change counts by commit timestamp.

Run `node scripts/goal-fuse-replay.mjs --json` or its corresponding selftest.
Replay requires v2, with no interpolation or silent fallback. Exact metadata
read exemptions remain unknown because command text is excluded. Uncommitted and net-zero changes remain
unknown. The old comparison includes the independent product stall guard in
the frozen source baseline, not an assertion about its historical installation.
