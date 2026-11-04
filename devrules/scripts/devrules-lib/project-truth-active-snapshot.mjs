const ACTIVE_SNAPSHOT_FIELDS = Object.freeze({
  'current-phase': 'currentPhase',
  'current-outcome': 'currentOutcome',
  'intended-users': 'intendedUsers',
  'durable-preferences': 'durablePreferences',
  'external-facts-and-causal-constraints': 'externalFactsAndCausalConstraints',
  'current-project-reality': 'currentProjectReality',
  'active-non-goals': 'activeNonGoals',
  'highest-priority-gaps': 'highestPriorityGaps',
  'last-reconciled': 'lastReconciled',
  'open-waits': 'openWaits',
});

function cleanInline(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFieldLines(body) {
  const result = {};
  let currentKey = '';
  for (const rawLine of body.split(/\r?\n/)) {
    const match = rawLine.match(/^- ([A-Za-z][A-Za-z -]+):\s*(.*)$/);
    if (match) {
      currentKey = match[1].trim().toLowerCase().replace(/\s+/g, '-');
      result[currentKey] = match[2].trim();
      continue;
    }
    const continuation = rawLine.trim();
    if (currentKey && continuation) {
      result[currentKey] = `${result[currentKey]} ${continuation}`.trim();
    }
  }
  return result;
}

export function parseProjectTruthActiveSnapshot(content) {
  const source = String(content || '');
  const heading = /^## Active Snapshot\s*$/m.exec(source);
  if (!heading) return { snapshot: {}, issues: ['Active Snapshot section is missing'] };
  const bodyStart = heading.index + heading[0].length;
  const nextHeading = /^##\s+/m.exec(source.slice(bodyStart));
  const bodyEnd = nextHeading ? bodyStart + nextHeading.index : source.length;
  const fields = parseFieldLines(source.slice(bodyStart, bodyEnd));
  const snapshot = {};
  for (const [field, target] of Object.entries(ACTIVE_SNAPSHOT_FIELDS)) {
    snapshot[target] = cleanInline(fields[field]);
  }
  return { snapshot, issues: [] };
}

// Open waits in the Git-tracked Active Snapshot make a wait admitted on one
// device visible on every device. Each entry holds content-free identifiers
// only, separated by "; ":
//   <status> <authority-class>/<reason-id> until <resume-id> (owner <owner-id>, since <YYYY-MM-DD>)
const WAIT_ID = '[a-z0-9][a-z0-9._:-]{0,159}';
const SNAPSHOT_WAIT = new RegExp(`^(awaiting-user|awaiting-external) (${WAIT_ID})/(${WAIT_ID}) until (${WAIT_ID}) \\(owner (${WAIT_ID}), since (\\d{4}-\\d{2}-\\d{2})\\)$`);

export function formatActiveSnapshotWait(wait) {
  return `${wait.status} ${wait.authorityClass}/${wait.reasonId} until ${wait.resumeId} (owner ${wait.ownerId}, since ${String(wait.since || '').slice(0, 10)})`;
}

export function parseActiveSnapshotWaits(text) {
  const waits = [];
  for (const entry of String(text || '').split(';')) {
    const match = SNAPSHOT_WAIT.exec(entry.trim());
    if (!match) continue;
    const [, status, authorityClass, reasonId, resumeId, ownerId, since] = match;
    waits.push({ status, authorityClass, reasonId, resumeId, ownerId, since });
  }
  return waits;
}
