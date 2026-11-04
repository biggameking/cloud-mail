# Debug Cases

Each JSON file is one canonical schema-versioned case. Version 1 remains readable for compatibility; new version 2 cases require same-oracle causal fix evidence. Version 2 may also carry append-only `diagnosticRuns`: up to three fresh, read-only D1 scouts followed by at most one blind D2 adjudicator bound to the same oracle and frozen baseline. D2 is terminal and the primary Agent remains the acceptance owner. Create and update cases through the Debug CLI so validation, privacy checks, relations, and the derived index remain consistent.
