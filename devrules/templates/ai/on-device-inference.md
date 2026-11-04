---
title: On-Device AI Runtime Evaluation
description: Project-owned evaluation pattern and reviewed candidate library for local AI inference in mobile and native applications.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - mobile or native apps considering local AI inference
  - offline structured extraction, classification, or tool proposal
  - privacy-sensitive AI features with a bounded device workload
use_when:
  - A project needs to compare an on-device model and runtime with cloud or deterministic alternatives.
  - A candidate ships native binaries, model weights, or a platform SDK that needs project-specific validation.
  - Local inference quality, lifecycle, resources, privacy, or action safety affects product architecture.
do_not_use_when:
  - The project has not identified a user-visible workload or fallback.
  - A cloud route already satisfies the requirement and local execution has no measured product benefit.
  - The request is only to train or benchmark a model outside a product integration.
outputs:
  - workload and risk-fit decision
  - composite artifact and platform integration record
  - physical-device evaluation matrix
  - app-owned action gate and fallback policy
  - adopt, experiment, defer, or reject decision
case_sources:
  - https://github.com/cactus-compute/needle/tree/21e4b01587d52f9bd1e1580a861142f8d4d3c62e
  - https://huggingface.co/Cactus-Compute/needle2/tree/98fbd955b0347e78059be0c253cc1ffa09b87bc7
  - https://github.com/cactus-compute/cactus/tree/71ddfc71b4691163340cc013c8092931d37715ff
related_workflows:
  - devrules/workflows/external-capability-adoption.md
  - devrules/workflows/code-change.md
last_reviewed: 2026-08-20
---

# On-Device AI Runtime Evaluation

This template is an evaluation and experiment aid. It does not install a
runtime, endorse a model, or make local AI a product default. Select an exact
dependency only inside the consuming project after the workload, platform,
risk, and evidence gates below pass.

## Selection Contract

| Surface | Required decision or evidence |
| --- | --- |
| Workload | Name the bounded task: extraction, classification, tool proposal, generation, speech, vision, or another explicit contract. Do not treat all local AI as interchangeable. |
| Product benefit | State why device execution improves privacy, latency, offline behavior, cost, or resilience enough to justify binary, model, and lifecycle complexity. |
| Risk | Classify the consequence of a wrong output. Keep financial, health, security, destructive, or otherwise irreversible actions outside model authority. |
| Integration | Prove the exact Swift, Kotlin, JNI, C/C++, Flutter, React Native, or other bridge used by this project. An artifact folder named for a platform is not an SDK. |
| Composite identity | Pin the app wrapper/bridge, native engine, model or weights, tokenizer, and optional adapter separately by version or revision plus digest and license. Record their compatibility relation. |
| Acquisition and egress | Distinguish first install/download/update traffic from steady-state inference. Decide whether assets are bundled, fetched, cached, verified, and usable when acquisition fails. |
| Resource envelope | Measure install/download size, initialized and peak memory, latency distribution, thermal behavior, battery impact, storage growth, and supported device floor on real target devices. |
| Quality | Evaluate tool selection and argument grounding separately, including off-topic, ambiguous, adversarial, locale-specific, and long-session cases. |
| Lifecycle | Exercise cold start, repeated initialization, reset, unload or lack of unload, background/foreground, low-memory recovery, concurrency, model replacement, and app upgrade. |
| Fallback | Define deterministic, user-confirmed, or remote fallback behavior, its privacy/cost change, timeout, kill switch, and degraded-mode copy. |
| Distribution | Verify model, binary, transitive dependency, patent, attribution, export, privacy, store-review, and update obligations for the intended distribution. |

Project acceptance thresholds are risk- and device-specific. Vendor benchmark
numbers are hypotheses until the project reproduces the relevant scenario.

## Action-Safety Boundary

Use this ownership chain for any model-produced action:

`user input -> model proposal -> schema parse -> semantic validation -> policy and authorization -> app executor -> verified result`

- Grammar-constrained decoding can guarantee a shape; it cannot guarantee that
  a selected tool, recipient, date, amount, identifier, or other argument is
  supported by the user's input.
- Confidence is a routing signal, not permission. Calibrate and measure it for
  the exact model, adapter, task mix, locale, and version; preserve a fail-closed
  path when it is absent or unreliable.
- Keep authorization, confirmation, idempotency, rate limits, audit, and side
  effects in deterministic app code. Prefer a completion/proposal API over any
  convenience API that invokes registered tools automatically.
- Treat model explanations or reasoning as diagnostics only. Validate the
  structured output against product state and user intent.

## Artifact And Supply-Chain Boundary

Record each layer independently because they can ship and change on different
schedules:

1. Project bridge or SDK and its platform/toolchain requirements.
2. Native inference engine and architecture-specific binary.
3. Base model, tokenizer, quantized weights, and runtime format.
4. Fine-tuned adapter or exported model, when used.
5. Training checkpoint and data tooling, when used outside the shipped app.

Verify downloaded bytes against an approved digest or signature before loading.
Do not load an untrusted `pickle`/`.pkl`, adapter, checkpoint, native library,
or model archive. A source repository license does not prove that every remote
binary, model, dataset, or transitive component has the same rights.

## Physical-Device Evidence Matrix

| Scenario | Minimum evidence to record |
| --- | --- |
| Golden task set | Selection accuracy, argument/field accuracy, refusal, and fallback outcome by intent and locale. |
| Ambiguous or missing input | No fabricated required values; explicit ask, omit, refuse, or app-owned recovery. |
| Similar tools or schemas | Confusion matrix and silent-failure review, not only JSON validity. |
| Cold and warm execution | Initialization, first response, steady latency distribution, peak memory, and binary/model size. |
| Sustained use | Thermal, battery, throughput degradation, memory growth, and cancellation behavior. |
| App lifecycle | Background/foreground, interruption, low-memory event, repeated reset, process restart, and upgrade compatibility. |
| Network boundary | First acquisition, offline launch, steady-state egress observation, missing/corrupt asset behavior, and cloud-fallback disclosure. |
| Failure and recovery | Invalid output, engine error, timeout, unsupported device, rollback, remote disable, and user-visible degraded mode. |

Use the project's lowest supported physical devices and representative release
builds. Simulator, desktop, or vendor measurements can accelerate development
but do not close the mobile acceptance gate.

## Reviewed Candidate Library

### `cactus-needle2-tool-proposal`

| Field | Reviewed value |
| --- | --- |
| Status | `experimental-candidate`; not a default dependency or production recommendation |
| Reviewed at | 2026-08-20 |
| Best-fit hypothesis | Low-risk, local structured extraction or tool proposal where deterministic app code validates and executes the result |
| Poor-fit boundary | General chat; direct irreversible actions; unvalidated non-English production use; projects expecting a plug-and-play mobile SDK |
| Source evidence | Needle repository at `21e4b01587d52f9bd1e1580a861142f8d4d3c62e` (source declares `2.0.8`; no matching GitHub release was present at review time) |
| Published Python package | PyPI `2.0.7`, built from `f7b64256ff9507ff80083c3d0c8f85a4cf470301`; relevant to Python evaluation, not a mobile integration surface |
| Model/binary snapshot | `Cactus-Compute/needle2@98fbd955b0347e78059be0c253cc1ffa09b87bc7` |
| Adjacent mobile bindings | Cactus source `71ddfc71b4691163340cc013c8092931d37715ff` contains Swift, Kotlin, Flutter, and React Native bindings for the generic Cactus engine; Needle compatibility was not established in this review |
| Declared license | Apache-2.0 in both reviewed source and model repositories; project distribution review remains required |
| Fresh execution in this review | `not-run`; conclusions are code, artifact, existing-test, publication, and counterevidence based |
| Adoption state | Study-only; no project dependency or external-capability adoption record created |

Pinned ARM64 artifacts from the reviewed model snapshot:

| Artifact | Size | Hugging Face LFS SHA-256 |
| --- | ---: | --- |
| `needle2.cact` | 13,737,807 bytes | `b43aabfcaf1a6db6acf488076eab71d823c08697c7af4521fc1d174b60ede5ba` |
| `ios-arm64/libneedle.a` | 14,191,912 bytes | `a61d38c05e5c3997ff10ab9c72f8bfa5800cbff95bfcf10f7a0f2ae2f35efcfe` |
| `android-arm64/libneedle.a` | 20,717,670 bytes | `a1333d28c57a35d33b4a0fb688706573dac56d851dea467771480f745f59f9f6` |

Counterevidence and maintenance signals reviewed:

- [Open mobile/React Native integration question](https://github.com/cactus-compute/needle/issues/17)
- [Open benchmark reproducibility question](https://github.com/cactus-compute/needle/issues/33)
- [Open pickle/checkpoint safety issue](https://github.com/cactus-compute/needle/issues/36)
- [Closed engine/export format mismatch and segfault issue](https://github.com/cactus-compute/needle/issues/58)
- [Open external Spanish tool-routing evaluation](https://github.com/cactus-compute/needle/issues/61)
- [Published Python package and provenance](https://pypi.org/project/cactus-needle/2.0.7/)

Reasons to retain it as a candidate:

- The reviewed distribution contains self-contained Android and Apple static
  libraries with a small C ABI for initialization, completion, reset, and
  optional `.cact` loading. The vendor reports a 45M-parameter model, about a
  14 MB engine/model and about 28 MB session RAM.
- Its task boundary is unusually clear: schema-constrained tool calling and
  structured extraction rather than general-purpose conversation.
- Tool retrieval, constrained decoding, bounded context, and explicit refusal
  are useful mechanisms even when the dependency itself is not selected.
- After the exact binary is bundled or acquired, the inference path is designed
  to operate without network access.

Reasons it remains experimental:

- The Needle source repository is primarily a Python package and training
  toolchain. The mobile distribution exposes a global C API without a context
  handle or explicit destroy/unload API; it does not include a ready Swift,
  Kotlin, JNI, Flutter, or React Native wrapper. Current Cactus repositories do
  contain generic mobile bindings, but compatibility with this Needle binary
  must be demonstrated rather than assumed. The still-open React Native issue
  predates the new static artifacts, so it is evidence against ready framework
  integration, not against raw mobile binary availability.
- The Python `run()` convenience loop invokes registered functions. A product
  should use proposal/completion output and retain app-owned validation,
  authorization, confirmation, and execution.
- Existing repository CI exercises Python tests, not iOS/Android builds,
  physical devices, app lifecycle, or claimed model accuracy. Some inference
  assertions accept refusal or empty extraction, so they do not prove product
  quality.
- An external Spanish evaluation reported weak tool/argument grounding and poor
  confidence separation on a small difficult set. Maintainers acknowledged
  English-heavy tokenization/calibration and later reported a confidence-engine
  fix, but the external evaluator had not independently rerun the new patch at
  review time. Chinese and other locales therefore require their own evidence.
- An open benchmark issue asks for the missing hardware and command details
  behind earlier speed claims. Treat throughput, memory, thermal, and battery
  numbers as vendor claims until reproduced on target devices.
- The package released `2.0.0` through `2.0.7` in ten days and source already
  declared `2.0.8`; a prior engine/export mismatch caused load failures or a
  segfault before being closed. Never mix wrapper, engine, and model artifacts
  across unverified revisions.
- Training checkpoints and LoRA adapters still use pickle at the reviewed
  revision. Load only project-produced or otherwise trusted training artifacts;
  prefer a non-executable tensor format when the toolchain supports it.

Before a project trial, record one exact integration path, lock all composite
artifacts and digests, predefine the action/fallback boundary, and pass the
physical-device matrix above. Re-review upstream because this candidate was
changing rapidly at the recorded date.

## Project Handoff

If a consuming project selects a concrete package, binary, SDK, or model:

1. Create the project-owned experiment and acceptance plan first.
2. Use the external-capability adoption owner for the exact dependency and
   compatibility contract; this shared candidate snapshot is not that record.
3. Store project measurements and exceptions in the project, not in this shared
   template.
4. Promote, replace, or remove the candidate only after reproducible evidence;
   keep the kill switch and rollback path after launch.
