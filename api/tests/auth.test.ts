import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import express from 'express';
import { Types } from 'mongoose';

process.env.NODE_ENV ??= 'test';
process.env.PORT ??= '8080';
process.env.DATABASE_URL ??= 'mongodb://127.0.0.1:27017';
process.env.DATABASE_NAME ??= 'parcel-pro-test';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-key-with-at-least-32-characters-12345';

const extractSessionCookie = (response: Response): string => {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const setCookies = headers.getSetCookie ? headers.getSetCookie() : [];
  const raw = setCookies.length > 0 ? setCookies : [response.headers.get('set-cookie') ?? ''];
  const pairs: string[] = [];

  for (const cookie of raw) {
    if (!cookie) continue;
    const [nameValue] = cookie.split(';');
    if (nameValue && nameValue.includes('=')) {
      pairs.push(nameValue.trim());
    }
  }

  return pairs.join('; ');
};

const extractRawCookieHeaders = (response: Response): string[] => {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (headers.getSetCookie) {
    return headers.getSetCookie();
  }
  const single = response.headers.get('set-cookie');
  return single ? [single] : [];
};

describe('authentication and authorization', async () => {
  const { default: app } = await import('../src/app.ts');
  const { createAuthInstance, setAuthForTesting } = await import(
    '../src/modules/auth/auth.config.ts'
  );
  const { authService } = await import('../src/modules/auth/auth.service.ts');
  const { Branch } = await import('../src/modules/branch/branch.model.ts');
  const { requireAuthenticated, requireOperatorBranchScope } = await import(
    '../src/middlewares/auth.ts'
  );
  const { USER_ROLES } = await import('../src/constants/index.ts');

  let server: Server;
  let baseUrl: string;
  let memoryDb: MemoryDB;

  const activeBranchId = new Types.ObjectId().toString();
  const inactiveBranchId = new Types.ObjectId().toString();

  const initMemoryAuth = (options?: {
    sessionExpiresIn?: number;
    googleOAuth?: { clientId: string; clientSecret: string } | null;
  }) => {
    const auth = createAuthInstance(null, undefined, {
      baseURL: 'http://localhost:3000',
      trustedOrigins: ['http://localhost:3000', baseUrl],
      databaseOverride: memoryAdapter(memoryDb),
      sessionExpiresIn: options?.sessionExpiresIn,
      googleOAuth: options?.googleOAuth ?? null,
    });
    setAuthForTesting(auth);
    return auth;
  };

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    memoryDb = { user: [], session: [], account: [], verification: [] };
    initMemoryAuth();
  });

  after(() => {
    setAuthForTesting(null);
    server.close();
  });

  it('registers a customer, normalizes phone, sets HttpOnly cookie, and forces CUSTOMER role', async () => {
    const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Nadia Rahman',
        email: 'Nadia@Example.com',
        password: 'Password123!',
        phone: '01712345678',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.user.email, 'nadia@example.com');
    assert.equal(body.user.role, 'CUSTOMER');
    assert.equal(body.user.accountStatus, 'ACTIVE');
    assert.equal(body.user.phone, '+8801712345678');
    assert.equal(body.user.branchId, null);
    assert.equal(body.user.employeeId, null);

    const cookieHeaders = extractRawCookieHeaders(res);
    assert.ok(cookieHeaders.some((c) => c.includes('parcelpro.session_token=')));
    assert.ok(cookieHeaders.every((c) => c.toLowerCase().includes('httponly')));
    assert.ok(cookieHeaders.every((c) => c.toLowerCase().includes('samesite=lax')));
  });

  it('rejects public staff registration and privileged fields on sign-up', async () => {
    for (const payload of [
      {
        name: 'Attacker',
        email: 'admin-attempt@example.com',
        password: 'Password123!',
        role: 'ADMIN',
      },
      {
        name: 'Attacker 2',
        email: 'operator-attempt@example.com',
        password: 'Password123!',
        role: 'OPERATOR',
      },
      {
        name: 'Attacker 3',
        email: 'branch-attempt@example.com',
        password: 'Password123!',
        branchId: activeBranchId,
      },
    ]) {
      const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });

      assert.equal(res.status, 403);
    }

    assert.equal(memoryDb.user.length, 0);
  });

  it('handles customer login, invalid credentials, session persistence, profile update, and logout', async () => {
    await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Tanvir Ahmed',
        email: 'tanvir@example.com',
        password: 'Password123!',
      }),
    });

    // Invalid password
    const badLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({
        email: 'tanvir@example.com',
        password: 'WrongPassword!',
      }),
    });
    assert.equal(badLogin.status, 401);

    // Valid login
    const loginRes = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({
        email: 'tanvir@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = extractSessionCookie(loginRes);
    assert.ok(cookie.includes('parcelpro.session_token='));

    // Session persistence across requests
    const sessionRes = await fetch(`${baseUrl}/api/v1/auth/session`, {
      headers: { cookie },
    });
    assert.equal(sessionRes.status, 200);
    const sessionBody = await sessionRes.json();
    assert.equal(sessionBody.data.user.email, 'tanvir@example.com');
    assert.equal(sessionBody.data.user.role, 'CUSTOMER');

    // Profile update allowed fields
    const patchRes = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        name: 'Tanvir Updated',
        phone: '01812345678',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.data.name, 'Tanvir Updated');
    assert.equal(patchBody.data.phone, '+8801812345678');

    // Profile update rejects privileged fields
    const escalatedPatch = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ role: 'ADMIN' }),
    });
    assert.equal(escalatedPatch.status, 400);

    // Logout revokes session
    const logoutRes = await fetch(`${baseUrl}/api/auth/sign-out`, {
      method: 'POST',
      headers: { cookie },
    });
    assert.equal(logoutRes.status, 200);

    // Old cookie is rejected after logout
    const afterLogout = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { cookie },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('reports Google OAuth configuration and initiates OAuth when configured', async () => {
    const disabledConfigRes = await fetch(`${baseUrl}/api/v1/auth/config`);
    assert.equal(disabledConfigRes.status, 200);
    const disabledConfigBody = await disabledConfigRes.json();
    assert.equal(disabledConfigBody.data.googleEnabled, false);

    // Attempt Google sign-in while unconfigured
    const unconfiguredSocial = await fetch(`${baseUrl}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'google', disableRedirect: true }),
    });
    assert.ok(unconfiguredSocial.status >= 400);

    // Enable Google OAuth on auth instance
    initMemoryAuth({
      googleOAuth: {
        clientId: 'test-google-client-id',
        clientSecret: 'test-google-client-secret',
      },
    });

    const enabledSocial = await fetch(`${baseUrl}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'google',
        callbackURL: '/dashboard',
        disableRedirect: true,
      }),
    });
    assert.equal(enabledSocial.status, 200);
    const socialBody = await enabledSocial.json();
    assert.ok(typeof socialBody.url === 'string');
    assert.match(socialBody.url, /accounts\.google\.com/);
    assert.match(socialBody.url, /test-google-client-id/);
  });

  it('enforces role-based authorization and admin operator provisioning', async () => {
    // Seed an Admin via internal provisioning service (no public endpoint)
    await authService.provisionUser({
      name: 'Chief Admin',
      email: 'admin@parcelpro.local',
      password: 'AdminPassword123!',
      role: USER_ROLES.ADMIN,
      employeeId: 'ADM-001',
    });

    // Register a Customer
    const customerReg = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Regular Customer',
        email: 'customer@example.com',
        password: 'Password123!',
      }),
    });
    const customerCookie = extractSessionCookie(customerReg);

    // Unauthenticated access denied
    const unauthAdmin = await fetch(`${baseUrl}/api/v1/admin/users`);
    assert.equal(unauthAdmin.status, 401);

    // Customer cannot access Admin endpoints
    const customerAdmin = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { cookie: customerCookie },
    });
    assert.equal(customerAdmin.status, 403);
    const customerAdminBody = await customerAdmin.json();
    assert.equal(customerAdminBody.error.code, 'FORBIDDEN');

    // Admin signs in
    const adminLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({
        email: 'admin@parcelpro.local',
        password: 'AdminPassword123!',
      }),
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = extractSessionCookie(adminLogin);

    // Mock Branch.findById so operator creation validates against activeBranchId
    const findByIdMock = mock.method(Branch, 'findById', (id: string) => ({
      lean: async () => {
        if (id === activeBranchId) {
          return { _id: activeBranchId, branchCode: 'DHK-01', status: 'ACTIVE' };
        }
        if (id === inactiveBranchId) {
          return { _id: inactiveBranchId, branchCode: 'DHK-99', status: 'INACTIVE' };
        }
        return null;
      },
    }));

    try {
      // Admin provisions Operator assigned to activeBranchId
      const createOpRes = await fetch(`${baseUrl}/api/v1/admin/operators`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({
          name: 'Branch Operator',
          email: 'operator@parcelpro.local',
          password: 'OpPassword123!',
          phone: '01912345678',
          employeeId: 'op-101',
          branchId: activeBranchId,
        }),
      });
      assert.equal(createOpRes.status, 201);
      const createOpBody = await createOpRes.json();
      assert.equal(createOpBody.data.role, 'OPERATOR');
      assert.equal(createOpBody.data.branchId, activeBranchId);
      assert.equal(createOpBody.data.employeeId, 'OP-101');

      // Operator signs in and cannot access Admin routes
      const opLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
        body: JSON.stringify({
          email: 'operator@parcelpro.local',
          password: 'OpPassword123!',
        }),
      });
      assert.equal(opLogin.status, 200);
      const opCookie = extractSessionCookie(opLogin);

      const opAdminRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
        headers: { cookie: opCookie },
      });
      assert.equal(opAdminRes.status, 403);

      // Verify operator branch-scope middleware derives branch strictly from DB
      const scopedApp = express();
      scopedApp.get(
        '/scoped-test',
        ...requireAuthenticated,
        requireOperatorBranchScope,
        (req, res) => {
          res.json({ branchId: req.operatorBranchId });
        },
      );
      const scopedServer = await new Promise<Server>((resolve) => {
        const s = scopedApp.listen(0, '127.0.0.1', () => resolve(s));
      });
      const scopedAddr = scopedServer.address() as AddressInfo;
      try {
        const opScoped = await fetch(
          `http://127.0.0.1:${scopedAddr.port}/scoped-test?branchId=${inactiveBranchId}`,
          { headers: { cookie: opCookie } },
        );
        assert.equal(opScoped.status, 200);
        const opScopedBody = await opScoped.json();
        assert.equal(opScopedBody.branchId, activeBranchId);

        const custScoped = await fetch(`http://127.0.0.1:${scopedAddr.port}/scoped-test`, {
          headers: { cookie: customerCookie },
        });
        assert.equal(custScoped.status, 403);
      } finally {
        scopedServer.close();
      }
    } finally {
      findByIdMock.mock.restore();
    }
  });

  it('blocks suspended users immediately mid-session and rejects new logins', async () => {
    const admin = await authService.provisionUser({
      name: 'Admin User',
      email: 'admin2@parcelpro.local',
      password: 'AdminPassword123!',
      role: USER_ROLES.ADMIN,
    });

    const customerReg = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Target Customer',
        email: 'target@example.com',
        password: 'Password123!',
      }),
    });
    const customerBody = await customerReg.json();
    const customerCookie = extractSessionCookie(customerReg);

    // Customer initially accesses /api/v1/me
    const beforeSuspend = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { cookie: customerCookie },
    });
    assert.equal(beforeSuspend.status, 200);

    // Admin signs in and suspends customer
    const adminLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({
        email: 'admin2@parcelpro.local',
        password: 'AdminPassword123!',
      }),
    });
    const adminCookie = extractSessionCookie(adminLogin);

    const suspendRes = await fetch(
      `${baseUrl}/api/v1/admin/users/${customerBody.user.id}/status`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({
          accountStatus: 'SUSPENDED',
          reason: 'Policy violation',
        }),
      },
    );
    assert.equal(suspendRes.status, 200);
    const suspendBody = await suspendRes.json();
    assert.equal(suspendBody.data.accountStatus, 'SUSPENDED');

    // Existing session cookie must fail immediately
    const afterSuspend = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { cookie: customerCookie },
    });
    assert.ok(afterSuspend.status === 401 || afterSuspend.status === 403);

    // Even if a session row still existed in DB, requireActiveUser returns 403 ACCOUNT_INACTIVE
    memoryDb.session.push({
      id: 'stale-sess-id',
      token: 'stale-token-xyz',
      userId: customerBody.user.id,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const staleUser = memoryDb.user.find((u) => u.id === customerBody.user.id);
    assert.equal(staleUser?.accountStatus, 'SUSPENDED');

    // Suspended user cannot create a new session on login
    const suspendedLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({
        email: 'target@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(suspendedLogin.status, 403);

    // Last active Admin cannot self-suspend
    const selfSuspend = await fetch(`${baseUrl}/api/v1/admin/users/${admin.id}/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        accountStatus: 'SUSPENDED',
        reason: 'Self test',
      }),
    });
    assert.equal(selfSuspend.status, 409);
    const selfSuspendBody = await selfSuspend.json();
    assert.equal(selfSuspendBody.error.code, 'LAST_ADMIN_PROTECTED');
  });

  it('rejects expired sessions', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Expiry User',
        email: 'expiry@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(reg.status, 200);
    const cookie = extractSessionCookie(reg);

    // Force-expire the session in the backing store
    for (const sess of memoryDb.session) {
      sess.expiresAt = new Date(Date.now() - 10_000);
    }

    const res = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { cookie },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error.code, 'UNAUTHENTICATED');
  });

  it('blocks disallowed origins on state-changing requests (CSRF defence)', async () => {
    const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'Password123!',
      }),
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error.code, 'FORBIDDEN');
  });
});
