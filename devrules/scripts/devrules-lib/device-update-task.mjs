export const DEVICE_UPDATE_CHECKS = Object.freeze([
  'template-release-refresh',
  'registered-project-convergence',
]);

export function deviceUpdateTask(schedule = '') {
  return {
    name: 'devrules-device-update',
    cadence: 'daily',
    schedule,
    checks: [...DEVICE_UPDATE_CHECKS],
    extensionPolicy: 'add timely device-level refreshes to this single daily task',
  };
}
