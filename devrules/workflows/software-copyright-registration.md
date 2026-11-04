---
description: Evidence-first preparation and verification for China computer-software copyright registration materials.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
last_reviewed: 2026-07-28
---

# China Software Copyright Registration Workflow

Use this workflow when a real software project is preparing, auditing, or
correcting materials for computer-software copyright registration in China.
It governs evidence preparation and submission readiness. It does not make a
legal ownership decision, accept a declaration for the applicant, or submit to
the registration system without separate explicit authority.

## Contract Card

- **Trigger**: 软件著作权/软著 registration, source-program identification
  materials, software documentation, ownership evidence, application fields,
  corrections, or pre-submission review.
- **Inputs**: The real repository and build, implemented product behavior,
  authentic runtime screenshots, version history, applicant and ownership
  evidence, current China Copyright Protection Center form/commitment text, and
  current official rules.
- **Outputs**: A project-owned fact ledger, evidence map, application-field
  draft, program/document material plan, risk report, and pre-submission audit.
- **Hard gates**: No invented project fact or ownership conclusion; current
  official form readback; source/document continuity; secret and personal-data
  exclusion; identity/name/version/date consistency; human verification of
  every declaration.
- **Done when**: Every proposed field maps to current project evidence,
  applicable official requirements are satisfied, unresolved ownership or form
  questions have an owner, and the applicant has reviewed the exact submission
  set.
- **Stop when**: The software does not exist as real code and documentation,
  ownership is disputed or unsupported, the current form cannot be inspected,
  a declaration cannot be truthfully made, or the requested action would
  fabricate or disguise material.

## Authority And Freshness

Use these stable official entry points:

- National Copyright Administration, Computer Software Copyright Registration
  Measures:
  <https://www.ncac.gov.cn/xxfb/flfg/bmgz/202410/t20241015_869486.html>
- Ministry of Justice administrative-regulation database, Regulations on
  Computers Software Protection:
  <https://xzfg.moj.gov.cn/front/law/detail?LawID=914>

The live China Copyright Protection Center application system owns current
form fields, commitment text, upload mechanics, and correction instructions.
Record the URL/screen, `checkedAt`, exact wording, and applicant-visible
consequence for the current application. Do not turn provider UI, media
reports, agency guidance, historical online-processing announcements, fees,
word-count estimates, or handling-time anecdotes into permanent rules.

In particular, do not assert that the current form permits or prohibits a
specific use of AI based only on a news report. If the live form contains an AI
or authorship declaration, preserve its exact wording, separate project facts
from generated assistance, and require the applicant to decide and complete it
truthfully. The Agent never checks, signs, or accepts that declaration.

## Project-Owned Artifact Set

Keep one application-specific directory, following the project's existing
documentation convention. When no convention exists, use:

```text
docs/compliance/software-copyright/<candidate-id>/
  facts.md
  ownership-and-evidence.md
  application-fields-draft.md
  source-material-plan.md
  software-document-draft.md
  pre-submission-audit.md
```

These are preparation artifacts, not a second source of truth. Repository
history, actual runtime behavior, original agreements, identity documents, and
the live application remain authoritative. Do not store identity-document
images, signatures, personal contact details, secrets, certificates, private
keys, tokens, production data, or raw confidential contracts in Git.

## Phase 1: Intake And Fact Ledger

Inspect the repository and real build before drafting. Record each proposed
fact with:

| Field | Required evidence |
| --- | --- |
| Software name and abbreviation | Product/build identity and current application decision |
| Version | Source tag/commit plus build/release metadata |
| Completion and publication dates | Repository/build/release records; no inferred or backdated value |
| Applicant and acquisition mode | Human-provided identity and signed ownership evidence |
| Program quantity and languages | Repeatable repository-native source inventory |
| Runtime/development environment | Current build configuration and verified execution |
| Implemented functions | Real code path, runtime screen, test, or documentation evidence |
| Third-party material | Dependency/license inventory and ownership boundary |

Unknown, contradictory, or human-only facts remain `unresolved`; never fill
them from naming conventions, repository ownership, billing identity, or a
plausible story.

## Phase 2: Eligibility And Ownership Gate

Official rules define software as programs and related documents and require
the registered software to be independently developed, or to be an authorized
modification with an important functional or performance improvement. Verify:

- a real program and at least one real related document exist;
- the applicant is the author/right holder, successor, assignee, or other
  supported party;
- employee, commissioned, cooperative, inherited, transferred, or modified
  development has the applicable written evidence;
- disputed ownership stops the workflow;
- third-party and open-source code remains attributed and outside any false
  originality claim.

The registration certificate is evidence of registered matters; this workflow
does not claim that registration creates every underlying right or resolves a
dispute.

## Phase 3: Program And Document Identification Materials

The current official measures require application forms, software
identification materials, and related proof. Their stable baseline says:

- program and one document use the first and last 30 consecutive pages;
- if either is under 60 pages, submit it in full;
- except for applicable special deposit methods, program pages contain at
  least 50 lines and document pages at least 30 lines;
- special confidential deposit options follow the current official rule and
  live form, not a home-grown redaction scheme.

Build the program material from real, readable, consecutive project source.
Prefer project-owned functional code that supports the documented behavior.
Exclude dependencies, vendored code, generated files, build output, caches,
secrets, credentials, certificates, personal/production data, and unrelated
legacy code. Never delete or rewrite another author's copyright notice to make
material appear original.

Create an evidence map from each claimed function to its source path,
documentation section, authentic screenshot or runtime state, and verification
status. Page layout is downstream of content selection; never reorder fragments
into a misleading continuity.

## Phase 4: Drafting And Consistency Gate

Draft only from the fact ledger. Keep software name, version, applicant,
completion/publication state, program quantity, environments, functions,
documentation headers, and source-material headers byte-for-byte consistent
where the current form expects the same value.

- Describe only shipped behavior.
- Use authentic runtime screenshots; do not present a design mockup as a real
  product state.
- Separate applicant-written facts from Agent-assisted structure or language.
- Label unresolved fields and the evidence needed to resolve them.
- Avoid advertising claims, unverifiable superlatives, invented algorithms,
  or describing third-party services as self-developed.

If the live form imposes a current length, naming, signature, upload, or
declaration rule, record that requirement in the candidate evidence instead of
editing this shared workflow with a temporary value.

## Phase 5: Pre-Submission Audit

Before any external submission, verify:

- the current form, commitment, upload instructions, and correction deadlines
  were read for this application;
- applicant identity and ownership evidence are complete and reviewed by the
  responsible human;
- application, program headers, document headers, screenshots, name, version,
  dates, and program quantity agree;
- every function is supported by real code and documentation/runtime evidence;
- program/document page selection is consecutive and meets current line/page
  requirements;
- no secret, credential, certificate, personal/production data, unrelated
  code, generated dependency, or misleading copyright boundary is present;
- generated drafts are visibly pending human review;
- a recoverable copy of the exact intended submission set exists outside Git
  in the project's approved private evidence store.

The official measures currently describe a 60-day examination period from
acceptance and a 30-day correction period when additional material is
requested. Treat the live notice for the exact application as operational
authority; do not promise a completion date.

## External Submission Boundary

Preparing or validating local artifacts does not authorize:

- creating or changing an applicant account;
- uploading identity, signature, contract, source, or document materials;
- making an authorship, ownership, publication, or AI-use declaration;
- paying a fee, selecting an agency, responding to a correction, withdrawing,
  or submitting an application.

Those actions require the user to name the exact applicant/application and
authorize the exact external mutation. Read back the resulting non-secret
application status without copying protected materials into logs or Git.

## Verification

- Re-run the project-native source inventory from a clean source state.
- Open every generated program/document page and inspect continuity, legibility,
  headers, page numbers, line counts, redactions, and accidental secrets.
- Compare every repeated field across the fact ledger, draft, documents,
  evidence map, and live form.
- Record official URLs, exact form/commitment wording, `checkedAt`, unresolved
  issues, applicant review, and the external-submission decision.

## When Not To Use

- General copyright advice, trademark filing, patent work, or non-software
  artwork registration.
- Generating a fake project, synthetic source, false screenshot, backdated
  evidence, or a registration-ready conclusion from incomplete materials.
- Treating a certificate as a substitute for source ownership, contracts,
  open-source compliance, or professional legal advice.
