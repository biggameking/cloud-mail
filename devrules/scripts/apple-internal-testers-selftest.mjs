#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createAppStoreConnectClient } from './devrules-lib/apple-internal-testers-api.mjs';
import {
  selectInternalGroup,
  syncAppleInternalTester,
} from './devrules-lib/apple-internal-testers.mjs';

function resource(type, id, attributes) {
  return { type, id, attributes };
}

class FakeClient {
  constructor() {
    this.email = 'tester@example.com';
    this.user = resource('users', 'user-1', {
      username: this.email,
      roles: ['DEVELOPER'],
      allAppsVisible: true,
    });
    this.apps = [
      resource('apps', 'app-c', { name: 'Charlie', bundleId: 'example.charlie' }),
      resource('apps', 'app-b', { name: 'Beta', bundleId: 'example.beta' }),
      resource('apps', 'app-a', { name: 'Alpha', bundleId: 'example.alpha' }),
    ];
    this.groups = new Map([
      ['app-a', [
        resource('betaGroups', 'group-a', {
          name: 'Alpha Internal',
          isInternalGroup: true,
          hasAccessToAllBuilds: true,
        }),
      ]],
      ['app-b', []],
      ['app-c', [
        resource('betaGroups', 'group-c1', {
          name: 'Charlie One',
          isInternalGroup: true,
          hasAccessToAllBuilds: true,
        }),
        resource('betaGroups', 'group-c2', {
          name: 'Charlie Two',
          isInternalGroup: true,
          hasAccessToAllBuilds: true,
        }),
      ]],
    ]);
    this.builds = new Set(['app-a']);
    this.testers = [];
    this.members = new Map();
    this.calls = {
      groupsCreated: 0,
      testersCreated: 0,
      invitationsSent: 0,
    };
  }

  async findUser(email) {
    return email === this.email ? [this.user] : [];
  }

  async listVisibleApps() {
    return this.apps;
  }

  async addVisibleApps() {
    throw new Error('allAppsVisible user must not receive app-scoped access writes');
  }

  async listApps() {
    return this.apps;
  }

  async listInternalGroups(appId) {
    return this.groups.get(appId);
  }

  async createInternalGroup(appId, name) {
    this.calls.groupsCreated += 1;
    const group = resource('betaGroups', `group-${appId}`, {
      name,
      isInternalGroup: true,
      hasAccessToAllBuilds: true,
    });
    this.groups.set(appId, [group]);
    return group;
  }

  async hasAvailableBuild(appId) {
    return this.builds.has(appId);
  }

  async hasAvailableGroupBuild(groupId) {
    return groupId === 'group-a';
  }

  async findBetaTester(email) {
    return email === this.email ? this.testers : [];
  }

  async listGroupTesterIds(groupId) {
    return [...(this.members.get(groupId) || [])];
  }

  async createBetaTester(email, groupId) {
    this.calls.testersCreated += 1;
    const tester = resource('betaTesters', `tester-${this.calls.testersCreated}`, {
      email,
      state: 'INVITED',
      inviteType: 'EMAIL',
    });
    this.testers.push(tester);
    this.members.set(groupId, new Set([tester.id]));
    return tester;
  }

  async sendInvitation() {
    this.calls.invitationsSent += 1;
  }
}

async function assertApiClientContract() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    const pathname = new URL(url).pathname;
    if (pathname.endsWith('/betaGroups')) {
      return new Response(JSON.stringify({ data: [], links: {} }), { status: 200 });
    }
    if (pathname.endsWith('/builds')) {
      return new Response(JSON.stringify({
        data: [resource('builds', 'build-1', { expired: false, processingState: 'VALID' })],
        links: {},
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      data: resource('betaTesters', 'tester-created', {
        email: 'masked-at-output@example.com',
        inviteType: 'EMAIL',
      }),
    }), { status: 201 });
  };
  const client = createAppStoreConnectClient({
    issuerId: 'issuer-selftest',
    keyId: 'KEYSELFTEST',
    privateKey,
    fetchImpl,
  });
  await client.listInternalGroups('app-1');
  assert.equal(requests[0].url.includes('filter%5BisInternalGroup%5D'), false);
  assert.equal(requests[0].url.includes('filter[isInternalGroup]'), false);
  assert.equal(await client.hasAvailableGroupBuild('group-1'), true);
  await client.createBetaTester('tester@example.com', 'group-1');
  const createBody = JSON.parse(requests[2].options.body);
  assert.deepEqual(createBody.data.relationships.betaGroups.data, [
    { type: 'betaGroups', id: 'group-1' },
  ]);
}

async function main() {
  await assertApiClientContract();
  const automatic = resource('betaGroups', 'auto', {
    name: 'Automatic',
    isInternalGroup: true,
    hasAccessToAllBuilds: true,
  });
  const manual = resource('betaGroups', 'manual', {
    name: 'Manual',
    isInternalGroup: true,
    hasAccessToAllBuilds: false,
  });
  assert.equal(selectInternalGroup([manual, automatic]).group.id, 'auto');
  assert.equal(selectInternalGroup([manual]).reason, 'sole-internal-group');
  assert.equal(selectInternalGroup([]).status, 'create');
  assert.equal(selectInternalGroup([automatic, structuredClone(automatic)]).status, 'blocked');

  const client = new FakeClient();
  const options = {
    client,
    email: client.email,
    accountRef: 'apple:selftest',
    groupName: 'Internal Testers',
  };
  const preview = await syncAppleInternalTester(options);
  assert.equal(preview.status, 'partial');
  assert.equal(preview.applied, false);
  assert.equal(preview.apps[0].app.name, 'Alpha');
  assert.equal(preview.apps[1].actions.includes('create-internal-auto-group'), true);
  assert.equal(preview.apps[2].errors[0], 'multiple-auto-distribution-groups');
  assert.deepEqual(client.calls, {
    groupsCreated: 0,
    testersCreated: 0,
    invitationsSent: 0,
  });
  assert.equal(JSON.stringify(preview).includes(client.email), false);

  const applied = await syncAppleInternalTester({ ...options, apply: true });
  assert.equal(applied.status, 'partial');
  assert.equal(applied.apps[0].membership, 'verified');
  assert.equal(applied.apps[0].invitation, 'triggered-by-membership');
  assert.equal(applied.apps[1].membership, 'verified');
  assert.equal(applied.apps[1].invitation, 'awaiting-build');
  assert.deepEqual(client.calls, {
    groupsCreated: 1,
    testersCreated: 2,
    invitationsSent: 0,
  });

  const rerun = await syncAppleInternalTester({ ...options, apply: true });
  assert.equal(rerun.apps[0].membership, 'verified');
  assert.equal(rerun.apps[0].invitation, 'already-eligible');
  assert.deepEqual(client.calls, {
    groupsCreated: 1,
    testersCreated: 2,
    invitationsSent: 0,
  });

  const resend = await syncAppleInternalTester({ ...options, apply: true, resend: true });
  assert.equal(resend.apps[0].invitation, 'resent');
  assert.equal(client.calls.invitationsSent, 1);

  process.stdout.write('apple internal testers self-test: passed\n');
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
