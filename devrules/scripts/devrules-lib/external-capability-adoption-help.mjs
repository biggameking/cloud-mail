export function externalCapabilityAdoptionHelp() {
  return `devrules capability adoption

Usage:
  devrules capability adoption candidates --repo <repo> --host <host> --capability <id[@version]> --platform <platform> [--use-case <id>] [--project-constraint <id>]... [--provider-catalog <devrules-root-relative-file>] [--json]
  devrules capability adoption plan --repo <repo> --host <host> --kind <kind> --source <source> --capability <id[@version]>... --reason <why> [--json]
  devrules capability adoption inventory --repo <repo> [--json]
  devrules capability adoption audit --repo <repo> [--json]
  devrules capability adoption compare --repo <repo> [--package <studied-pi-package>]... [--json]
  devrules capability adoption cutover --repo <repo> --package <studied-pi-package> [--expected-comparison-digest <sha256>] [--apply] [--json]
  devrules capability adoption observe --repo <repo> --id <adoption-id> --input <reviewed-or-local-observation.json> [--apply] [--json]
  devrules capability adoption review --repo <repo> --id <adoption-id> [--json]
  devrules capability adoption migrate --repo <repo> [--input <explicit-legacy-mappings.json>] [--apply] [--json]

candidates, plan, inventory, audit, compare, and review are read-only.
candidates returns only digest-bound, semantically healthy descriptive providers;
it never authorizes install, execution, credentials, network, global mutation,
production use, or runtime routing. Exact adoption remains a separate decision.
compare emits a
digest-bound capability/surface/cutover receipt and never removes a package.
cutover is dry-run by default, accepts exactly one project package, and on
apply requires the current comparison digest; reload/resource/smoke failure
automatically restores the pinned package. It never mutates user/global scope.
Behavioral observations aggregate
only into owner-private device state. A reviewed case or aggregate reaches the
project registry only with explicit acceptedBy/acceptedAt fields and --apply.
migrate replaces the legacy Pi manifest with one generic authority and archives
the compatibility input. No command promotes a candidate into shared devrules.
`;
}
