---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Industrial package validation and delivery

## Contents

1. Gates
2. Evidence rules
3. Office and package validation
4. Reproducible delivery

## 1. Gates

Run the project-local validator without requiring this Skill to be installed:

```powershell
python tools/validate_industrial_package.py . --gate structure
python tools/validate_industrial_package.py . --gate content
python tools/validate_industrial_package.py . --gate delivery
```

### Structure gate

Check the profile schema, mapped roots, required paths, safe relative paths, CSV headers, unique non-empty IDs, and unresolved template placeholders. Empty authoring registers are permitted. A PASS means the package skeleton is internally addressable, not that its content is complete.

### Content gate

Require meaningful requirement, parameter, QA, and traceability rows; required fields; valid references; repository-local evidence for `Verified` or `Accepted` claims; and closed chains for `Committed` or `Complete` trace rows. Report `Planned`, `Blocked`, and `Excluded` coverage separately.

### Delivery gate

Require the content gate, a populated deliverable register, valid source references, present outputs, valid containers/signatures, and recorded validation commands. The requested output formats in `industrial-package.json` must be represented, except the final package ZIP which is created by the package builder after the gate passes.

## 2. Evidence rules

File presence is structural evidence only. Accepted evidence must identify what was evaluated, against which acceptance rule, by whom or which automated check, with enough build/configuration/seed/device context to reproduce the conclusion.

Evidence paths must be relative, resolve inside the project root, and identify readable files rather than directories. A URL or external locator may be recorded in the source register, but it cannot silently substitute for required repository-local package evidence.

Generated documents, diagrams, spreadsheets, simulations, screenshots, and validator PASS reports do not prove gameplay quality, visual fit, device behavior, commercial outcome, legal clearance, or release readiness beyond their stated check.

## 3. Office and package validation

Validate both structure and rendered behavior:

- DOCX/XLSX/PPTX: verify the ZIP container and required Office entries, then render or open in the intended application when visual acceptance is required;
- PDF: verify header, EOF marker, page count when available, fonts/links where relevant, and render pages for visual acceptance;
- CSV/JSON/schema: parse, validate headers/schema, identifiers, references, formulas/units, and deterministic export parity;
- ZIP: reject absolute paths and parent traversal, run container integrity checks, compare entries with the manifest, and verify SHA-256 values;
- images/audio/video/builds: use format-specific mechanical probes plus human or device/context review where the gate requires it.

The bundled standard-library validator performs portable container/signature checks. It intentionally does not replace application rendering or human acceptance.

## 4. Reproducible delivery

After the delivery gate passes, preview and build:

```powershell
python tools/build_industrial_package.py .
python tools/build_industrial_package.py . --apply
```

The builder gathers declared source roots, excludes repository internals/caches/prior output packages, writes `validation/MANIFEST_SHA256.txt`, creates `deliverables/<project-id>-industrial-package-<version>.zip`, tests it, and writes `validation/PACKAGE_INTEGRITY.json` with the archive hash and entry count. Existing output is not replaced unless `--replace` is explicit.

The handoff must report:

- project ID and package version;
- operating stage and profile status;
- included source roots and excluded scope;
- validation gate results and limitations;
- archive path, SHA-256, entry count, and manifest path;
- unresolved blockers, conditional lanes, and next bounded work.
