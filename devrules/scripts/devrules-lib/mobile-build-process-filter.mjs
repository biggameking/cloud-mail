const MOBILE_BUILD_CANDIDATE = /(?:xcodebuild|xcbuild|xctest|swift(?:c|build)?|cargo|rustc|gradle|kotlin|java|coresimulator|simulatortrampoline|simaudioprocessor|qemu-system|emulator|adb(?:\.exe)?|flutter|dart(?:vm)?|devicectl|instrumentation|android-heavy-run|idle-resource-maintenance)/i;
const DEVRULES_EXECUTABLE = /(?:^|[/\\\s])devrules(?:-legacy)?(?:\s|$)/i;

function selectFamily(entries, preservePids, fields) {
  const byPid = new Map(entries.map((entry) => [fields.pid(entry), entry]));
  const children = new Map();
  for (const entry of entries) {
    const ppid = fields.ppid(entry);
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(fields.pid(entry));
  }
  const seeds = new Set(preservePids.map(Number).filter((pid) => pid > 0));
  for (const entry of entries) {
    const text = fields.text(entry);
    if (MOBILE_BUILD_CANDIDATE.test(text) || DEVRULES_EXECUTABLE.test(text)) seeds.add(fields.pid(entry));
  }
  const included = new Set(seeds);
  for (const seed of seeds) {
    let parent = fields.ppid(byPid.get(seed) || {});
    while (parent > 0 && byPid.has(parent) && !included.has(parent)) {
      included.add(parent);
      parent = fields.ppid(byPid.get(parent));
    }
  }
  const queue = [...seeds];
  while (queue.length > 0) {
    for (const pid of children.get(queue.shift()) || []) {
      if (included.has(pid)) continue;
      included.add(pid);
      queue.push(pid);
    }
  }
  return entries.filter((entry) => included.has(fields.pid(entry)));
}

export function selectMobileBuildProcessFamilies(processes, preservePids = []) {
  return selectFamily(Array.isArray(processes) ? processes : [], preservePids, {
    pid: (entry) => Number(entry.pid || entry.processId || 0),
    ppid: (entry) => Number(entry.ppid || entry.parentProcessId || 0),
    text: (entry) => `${entry.name || entry.command || entry.executable || ''} ${entry.args || entry.commandLine || entry.command || ''}`,
  });
}

export function compactPosixProcessInventory(stdout, preservePids = []) {
  const userProcessCounts = {};
  const entries = String(stdout || '').split('\n').map((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s/);
    if (!match) return null;
    const uid = Number(match[1]);
    userProcessCounts[uid] = (userProcessCounts[uid] || 0) + 1;
    return { line, pid: Number(match[2]), ppid: Number(match[3]) };
  }).filter(Boolean);
  const selected = selectFamily(entries, preservePids, {
    pid: (entry) => entry.pid,
    ppid: (entry) => entry.ppid,
    text: (entry) => entry.line,
  });
  return { lines: selected.map((entry) => entry.line), totalProcessCount: entries.length, userProcessCounts };
}

export function processInventoryCounts(processes) {
  const entries = Array.isArray(processes) ? processes : [];
  const userProcessCounts = {};
  for (const entry of entries) {
    if (!Number.isInteger(entry.uid)) continue;
    userProcessCounts[entry.uid] = (userProcessCounts[entry.uid] || 0) + 1;
  }
  return { totalProcessCount: entries.length, userProcessCounts };
}

export function prepareBuildProcessInventory({
  platform, stdout, candidateFamiliesOnly, preservePids, parseWindows, parsePosix,
}) {
  const compact = candidateFamiliesOnly && platform !== 'win32'
    ? compactPosixProcessInventory(stdout, preservePids) : null;
  const allProcesses = platform === 'win32' ? parseWindows(stdout)
    : parsePosix(compact ? compact.lines.join('\n') : stdout);
  const processes = candidateFamiliesOnly && platform === 'win32'
    ? selectMobileBuildProcessFamilies(allProcesses, preservePids) : allProcesses;
  return { processes, ...(compact || processInventoryCounts(allProcesses)) };
}
