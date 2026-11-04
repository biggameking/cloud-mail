function elements(xml, name, only = false) {
  const pattern = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}\\s*>`, 'gu');
  if (only && xml.replace(pattern, '').trim()) return null;
  return [...xml.matchAll(pattern)].map(match => match[1].trim());
}

function single(xml, name) {
  const values = elements(xml, name);
  return values.length === 1 ? values[0] : null;
}

// Task Scheduler's XML export omits <Enabled> when it holds the schema default
// (true); an explicitly disabled value is always exported. Normalize the
// omission on both sides so a real `schtasks /Query /XML` export matches the
// generated definition without weakening explicit false values.
function exportedEnabled(xml) {
  return single(xml, 'enabled') ?? 'true';
}

function calendarSignature(body) {
  const daily = single(body, 'schedulebyday');
  const weekly = single(body, 'schedulebyweek');
  if ((daily === null) === (weekly === null)) return null;
  return {
    start: single(body, 'startboundary'),
    enabled: exportedEnabled(body),
    cadence: daily === null ? 'weekly' : 'daily',
    interval: daily === null ? single(weekly, 'weeksinterval') : single(daily, 'daysinterval'),
    weekdays: daily === null ? single(weekly, 'daysofweek')?.replace(/\s+/gu, '') : '',
  };
}

// Compare the managed fields of the generated Task Scheduler definition.
// This readback matcher does not execute XML or claim native scheduler execution.
function managedRegistration(xml) {
  const text = String(xml || '').replaceAll('\0', '').replace(/<!--[\s\S]*?-->/gu, '').toLowerCase();
  const triggers = single(text, 'triggers');
  const actions = single(text, 'actions');
  const settings = single(text, 'settings');
  if (triggers === null || actions === null || settings === null) return null;
  const calendars = elements(triggers, 'calendartrigger', true);
  const executions = elements(actions, 'exec', true);
  if (calendars?.length !== 2 || executions?.length !== 1) return null;
  const execution = executions[0];
  const signatures = calendars.map(calendarSignature);
  if (signatures.some(value => value === null || Object.values(value).some(field => field === null || field === undefined))) return null;
  return {
    calendars: signatures.map(value => JSON.stringify(value)).sort(),
    command: single(execution, 'command'),
    arguments: single(execution, 'arguments'),
    settings: Object.fromEntries([
      'multipleinstancespolicy', 'startwhenavailable', 'disallowstartifonbatteries',
      'stopifgoingonbatteries', 'allowhardterminate', 'enabled', 'hidden',
    ].map(name => [name, name === 'enabled' ? exportedEnabled(settings) : single(settings, name)])),
  };
}

export function windowsRetrospectiveRegistrationMatches(spec, output) {
  const expected = managedRegistration(spec.taskXmlContent);
  const actual = managedRegistration(output);
  return expected !== null && actual !== null && JSON.stringify(expected) === JSON.stringify(actual);
}

function launchdCalendar(body) {
  const fields = {};
  for (const line of body.split(/\r?\n/u).map(value => value.trim()).filter(Boolean)) {
    const match = /^["']?(Hour|Minute|Weekday)["']?\s*(?:=>|=)\s*(\d+)$/u.exec(line);
    if (!match || Object.hasOwn(fields, match[1])) return null;
    fields[match[1]] = Number(match[2]);
  }
  if (!Object.hasOwn(fields, 'Hour') || !Object.hasOwn(fields, 'Minute')) return null;
  return JSON.stringify([fields.Hour, fields.Minute, fields.Weekday ?? null]);
}

// launchctl prints each calendar as a descriptor; never combine fields across triggers.
export function macRetrospectiveRegistrationMatches(spec, output) {
  const text = String(output || '');
  const args = [...text.matchAll(/\barguments\s*=\s*\{([^{}]*)\}/gu)];
  if (args.length !== 1 || [...text.matchAll(/\barguments\s*=\s*\{/gu)].length !== 1) return false;
  const values = args[0][1].split(/\r?\n/u).map(value => value.trim()).filter(Boolean);
  if (JSON.stringify(values) !== JSON.stringify(['/bin/bash', spec.wrapper])) return false;
  const descriptors = [...text.matchAll(/\bdescriptor\s*=\s*\{([^{}]*)\}/gu)];
  if (descriptors.length !== 2 || [...text.matchAll(/\bdescriptor\s*=\s*\{/gu)].length !== 2) return false;
  const actual = descriptors.map(match => launchdCalendar(match[1]));
  if (actual.some(value => value === null)) return false;
  const daily = spec.policy.dailySchedule.split(':').map(Number);
  const weekly = spec.policy.weeklySchedule.split(':').map(Number);
  const expected = [JSON.stringify([...daily, null]), JSON.stringify([...weekly, spec.policy.weekday])];
  return JSON.stringify(actual.sort()) === JSON.stringify(expected.sort());
}
