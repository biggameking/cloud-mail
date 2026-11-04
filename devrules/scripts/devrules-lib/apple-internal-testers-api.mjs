import crypto from 'node:crypto';

const API_ORIGIN = 'https://api.appstoreconnect.apple.com';

function encodeQuery(value) {
  return encodeURIComponent(String(value));
}

function encodePath(value) {
  return encodeURIComponent(String(value));
}

function jwtToken({ issuerId, keyId, privateKey, now = Date.now() }) {
  const issuedAt = Math.floor(now / 1000) - 20;
  const header = Buffer.from(JSON.stringify({
    alg: 'ES256',
    kid: keyId,
    typ: 'JWT',
  })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: issuerId,
    iat: issuedAt,
    exp: issuedAt + 1_200,
    aud: 'appstoreconnect-v1',
  })).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${signingInput}.${signature}`;
}

function apiError(method, url, response, payload) {
  const details = Array.isArray(payload?.errors)
    ? payload.errors.map((entry) => (
      [entry.status, entry.code, entry.title, entry.detail].filter(Boolean).join(' ')
    )).join('; ')
    : '';
  return new Error(
    `App Store Connect ${method} ${new URL(url).pathname} failed with ${response.status}`
      + `${details ? `: ${details}` : ''}`,
  );
}

export function createAppStoreConnectClient(options) {
  const fetchImpl = options.fetchImpl || fetch;
  const token = jwtToken(options);

  async function request(method, requestPath, body) {
    const url = requestPath.startsWith('http')
      ? requestPath
      : `${API_ORIGIN}${requestPath}`;
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};
    if (!response.ok) throw apiError(method, url, response, payload);
    return payload;
  }

  async function list(requestPath) {
    const data = [];
    let next = requestPath;
    while (next) {
      const page = await request('GET', next);
      data.push(...(page.data || []));
      next = page.links?.next || '';
    }
    return data;
  }

  return {
    async findUser(email) {
      return list(
        `/v1/users?filter[username]=${encodeQuery(email)}`
          + '&fields[users]=username,roles,allAppsVisible,provisioningAllowed&limit=2',
      );
    },
    async listVisibleApps(userId) {
      return list(`/v1/users/${encodePath(userId)}/visibleApps?fields[apps]=name,bundleId&limit=200`);
    },
    async addVisibleApps(userId, appIds) {
      if (appIds.length === 0) return;
      await request(
        'POST',
        `/v1/users/${encodePath(userId)}/relationships/visibleApps`,
        { data: appIds.map((id) => ({ type: 'apps', id })) },
      );
    },
    async listApps() {
      return list('/v1/apps?fields[apps]=name,bundleId&limit=200');
    },
    async listInternalGroups(appId) {
      return list(
        `/v1/apps/${encodePath(appId)}/betaGroups`
          + '?fields[betaGroups]=name,isInternalGroup,hasAccessToAllBuilds&limit=200',
      );
    },
    async createInternalGroup(appId, name) {
      const payload = await request('POST', '/v1/betaGroups', {
        data: {
          type: 'betaGroups',
          attributes: {
            name,
            isInternalGroup: true,
            hasAccessToAllBuilds: true,
          },
          relationships: {
            app: { data: { type: 'apps', id: appId } },
          },
        },
      });
      return payload.data;
    },
    async hasAvailableBuild(appId) {
      const builds = await list(
        `/v1/builds?filter[app]=${encodeQuery(appId)}`
          + '&filter[expired]=false&fields[builds]=version,expired,processingState&limit=1',
      );
      return builds.length > 0;
    },
    async hasAvailableGroupBuild(groupId) {
      const builds = await list(
        `/v1/betaGroups/${encodePath(groupId)}/builds`
          + '?fields[builds]=version,expired,processingState&limit=200',
      );
      return builds.some((build) => (
        build.attributes?.expired !== true
        && build.attributes?.processingState === 'VALID'
      ));
    },
    async findBetaTester(email) {
      return list(
        `/v1/betaTesters?filter[email]=${encodeQuery(email)}`
          + '&fields[betaTesters]=email,state,inviteType&limit=200',
      );
    },
    async listGroupTesterIds(groupId) {
      return list(`/v1/betaGroups/${encodePath(groupId)}/relationships/betaTesters?limit=200`)
        .then((entries) => entries.map((entry) => entry.id));
    },
    async createBetaTester(email, groupId) {
      const payload = await request('POST', '/v1/betaTesters', {
        data: {
          type: 'betaTesters',
          attributes: { email },
          relationships: {
            betaGroups: {
              data: [{ type: 'betaGroups', id: groupId }],
            },
          },
        },
      });
      return payload.data;
    },
    async sendInvitation(appId, testerId) {
      await request('POST', '/v1/betaTesterInvitations', {
        data: {
          type: 'betaTesterInvitations',
          relationships: {
            app: { data: { type: 'apps', id: appId } },
            betaTester: { data: { type: 'betaTesters', id: testerId } },
          },
        },
      });
    },
  };
}
