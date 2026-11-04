const INTERNAL_TESTER_ROLES = new Set([
  'ACCOUNT_HOLDER',
  'ADMIN',
  'APP_MANAGER',
  'DEVELOPER',
  'MARKETING',
]);

function attributes(resource) {
  return resource?.attributes || {};
}

function sortApps(apps) {
  return [...apps].sort((left, right) => (
    String(attributes(left).name).localeCompare(String(attributes(right).name)
  )));
}

export function maskEmail(email) {
  const [local, domain = ''] = String(email).split('@');
  const visible = local.slice(0, Math.min(4, local.length));
  return `${visible}${local.length > visible.length ? '***' : ''}@${domain}`;
}

export function selectInternalGroup(groups) {
  const internal = groups.filter((group) => attributes(group).isInternalGroup === true);
  const automatic = internal.filter((group) => attributes(group).hasAccessToAllBuilds === true);
  if (automatic.length === 1) {
    return { status: 'selected', group: automatic[0], reason: 'sole-auto-distribution-group' };
  }
  if (automatic.length > 1) {
    return { status: 'blocked', group: null, reason: 'multiple-auto-distribution-groups' };
  }
  if (internal.length === 1) {
    return { status: 'selected', group: internal[0], reason: 'sole-internal-group' };
  }
  if (internal.length > 1) {
    return { status: 'blocked', group: null, reason: 'multiple-internal-groups' };
  }
  return { status: 'create', group: null, reason: 'no-internal-group' };
}

function assertUniqueResource(resources, label) {
  if (resources.length !== 1) {
    throw new Error(`${label} must resolve to exactly one provider resource; found ${resources.length}`);
  }
  return resources[0];
}

function publicAppResult(app, selection, hasAvailableBuild, member) {
  return {
    app: {
      id: app.id,
      name: attributes(app).name,
      bundleId: attributes(app).bundleId,
    },
    group: selection.group ? {
      id: selection.group.id,
      name: attributes(selection.group).name,
      hasAccessToAllBuilds: attributes(selection.group).hasAccessToAllBuilds === true,
    } : null,
    selection: selection.reason,
    hasAvailableBuild,
    membership: member ? 'present' : 'missing',
    betaTesterId: null,
    invitation: member
      ? (hasAvailableBuild ? 'already-eligible' : 'awaiting-build')
      : (hasAvailableBuild ? 'will-trigger-on-membership' : 'awaiting-build'),
    actions: [],
    errors: [],
  };
}

async function inspectApp(client, app, testerIds) {
  const groups = await client.listInternalGroups(app.id);
  const selection = selectInternalGroup(groups);
  const hasAvailableBuild = selection.group
    ? await client.hasAvailableGroupBuild(selection.group.id)
    : await client.hasAvailableBuild(app.id);
  let member = false;
  let betaTesterId = null;
  if (testerIds.size > 0 && selection.group) {
    betaTesterId = (await client.listGroupTesterIds(selection.group.id))
      .find((id) => testerIds.has(id)) || null;
    member = Boolean(betaTesterId);
  }
  const result = publicAppResult(app, selection, hasAvailableBuild, member);
  result.betaTesterId = betaTesterId;
  if (selection.status === 'create') result.actions.push('create-internal-auto-group');
  if (selection.status === 'blocked') result.errors.push(selection.reason);
  if (selection.status !== 'blocked' && !member) result.actions.push('add-internal-tester');
  return { app, selection, result };
}

async function applyVisibleAppAccess(client, user, apps, result) {
  if (attributes(user).allAppsVisible === true) return;
  const visibleIds = new Set((await client.listVisibleApps(user.id)).map((app) => app.id));
  const missingIds = apps.map((app) => app.id).filter((id) => !visibleIds.has(id));
  if (missingIds.length === 0) return;
  await client.addVisibleApps(user.id, missingIds);
  result.userAccess = {
    status: 'expanded',
    addedAppCount: missingIds.length,
  };
}

async function createMissingGroups(client, inspections, groupName) {
  for (const inspection of inspections) {
    if (inspection.selection.status !== 'create') continue;
    try {
      const group = await client.createInternalGroup(inspection.app.id, groupName);
      inspection.selection = {
        status: 'selected',
        group,
        reason: 'created-internal-auto-group',
      };
      inspection.result.group = {
        id: group.id,
        name: attributes(group).name,
        hasAccessToAllBuilds: attributes(group).hasAccessToAllBuilds === true,
      };
      inspection.result.selection = 'created-internal-auto-group';
      inspection.result.hasAvailableBuild = await client.hasAvailableGroupBuild(group.id);
      inspection.result.invitation = inspection.result.hasAvailableBuild
        ? 'will-trigger-on-membership'
        : 'awaiting-build';
    } catch (error) {
      inspection.selection = { status: 'blocked', group: null, reason: 'group-create-failed' };
      inspection.result.errors.push(error.message);
    }
  }
}

async function ensureMemberships(client, inspections, tester, email) {
  const actionable = inspections.filter((entry) => entry.selection.group && entry.result.membership !== 'present');
  const testerIds = new Set(tester.map((entry) => entry.id));
  for (const inspection of actionable) {
    try {
      const created = await client.createBetaTester(email, inspection.selection.group.id);
      testerIds.add(created.id);
      inspection.result.betaTesterId = created.id;
      inspection.result.membership = 'present';
      inspection.result.invitation = inspection.result.hasAvailableBuild
        ? 'triggered-by-membership'
        : 'awaiting-build';
    } catch (error) {
      inspection.result.errors.push(error.message);
    }
  }
  return testerIds;
}

async function resendInvitations(client, inspections) {
  for (const inspection of inspections) {
    if (
      inspection.result.membership !== 'present'
      || inspection.result.hasAvailableBuild !== true
      || inspection.result.errors.length > 0
      || !inspection.result.betaTesterId
    ) continue;
    try {
      await client.sendInvitation(inspection.app.id, inspection.result.betaTesterId);
      inspection.result.invitation = 'resent';
    } catch (error) {
      inspection.result.errors.push(error.message);
    }
  }
}

async function verifyMemberships(client, inspections) {
  for (const inspection of inspections) {
    if (
      !inspection.selection.group
      || !inspection.result.betaTesterId
      || inspection.result.errors.length > 0
    ) continue;
    const member = (await client.listGroupTesterIds(inspection.selection.group.id))
      .includes(inspection.result.betaTesterId);
    inspection.result.membership = member ? 'verified' : 'missing-after-apply';
    if (!member) inspection.result.errors.push('provider readback did not confirm group membership');
  }
}

function resultStatus(apps, applied) {
  const errorCount = apps.filter((app) => app.errors.length > 0).length;
  if (errorCount === apps.length) return 'blocked';
  if (errorCount > 0) return 'partial';
  return applied ? 'applied' : 'planned';
}

export async function syncAppleInternalTester(options) {
  const { client, email, apply = false, resend = false } = options;
  const users = await client.findUser(email);
  const user = assertUniqueResource(users, 'App Store Connect user');
  const roles = attributes(user).roles || [];
  if (!roles.some((role) => INTERNAL_TESTER_ROLES.has(role))) {
    throw new Error(`App Store Connect user does not have an internal-tester-eligible role`);
  }
  const testerResources = await client.findBetaTester(email);
  const testerIds = new Set(testerResources.map((entry) => entry.id));
  const apps = sortApps(await client.listApps());
  if (apps.length === 0) throw new Error('App Store Connect account returned no apps');

  const inspections = [];
  for (const app of apps) inspections.push(await inspectApp(client, app, testerIds));
  const result = {
    schemaVersion: 1,
    command: 'apple internal-testers sync',
    status: 'planned',
    applied: apply,
    accountRef: options.accountRef,
    tester: {
      email: maskEmail(email),
      userId: user.id,
      betaTesterResourceCount: testerResources.length,
      betaTesterIds: [...testerIds],
      roles,
    },
    userAccess: {
      status: attributes(user).allAppsVisible === true ? 'all-apps-visible' : 'app-scoped',
      addedAppCount: 0,
    },
    policy: {
      scope: 'all-current-apps',
      defaultGroupName: options.groupName,
      resend,
    },
    apps: inspections.map((entry) => entry.result),
  };

  if (!apply) {
    result.status = resultStatus(result.apps, false);
    return result;
  }

  await applyVisibleAppAccess(client, user, apps, result);
  await createMissingGroups(client, inspections, options.groupName);
  const currentTesterIds = await ensureMemberships(client, inspections, testerResources, email);
  result.tester.betaTesterIds = [...currentTesterIds];
  result.tester.betaTesterResourceCount = currentTesterIds.size;
  if (resend) await resendInvitations(client, inspections);
  await verifyMemberships(client, inspections);
  result.apps = inspections.map((entry) => entry.result);
  result.status = resultStatus(result.apps, true);
  return result;
}
