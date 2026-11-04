/**
 * Short global orientation for Cursor Agent (IDE + cursor-agent CLI) when no
 * devrules Git instance is resolved yet. Kept in hooks/ so it ships with the
 * user-level routing hook bundle under ~/.cursor/hooks/.
 */
export function cursorAgentGlobalOrientationContext() {
  return [
    'devrules global entry (Cursor Agent): devrules is the authoritative shared engineering context.',
    'This host uses ~/.cursor/hooks.json for routing, Safeguard, workflow liveness, and maintenance observation.',
    'When a Git root contains devrules/, read devrules/always-readme.md and only the routes it selects.',
    'If routing is unavailable, run: devrules routing query --repo <dir> --prompt "<task>" --json',
    'A route selects context; it never grants permission, project trust, or protected external actions.',
    'Installing or repairing devrules host assets requires: node devrules/scripts/global-devrules.mjs install --surface cursor --apply',
  ].join(' ');
}
