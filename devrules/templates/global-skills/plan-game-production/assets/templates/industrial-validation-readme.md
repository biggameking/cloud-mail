---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Industrial package validation

Store structure, content, delivery, rendering, simulation, playtest, device, and package-integrity reports here.

```powershell
python tools/validate_industrial_package.py . --gate structure
python tools/validate_industrial_package.py . --gate content
python tools/validate_industrial_package.py . --gate delivery
```

Mechanical PASS is limited to the checks named in the report. It does not establish gameplay, visual, device, commercial, legal, or release acceptance.
