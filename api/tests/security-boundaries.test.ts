import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { Types } from 'mongoose';

// Configure the environment before the app module is loaded; dotenv never
// overrides values that are already set, so this stays hermetic.
process.env.NODE_ENV ??= 'test';
process.env.PORT ??= '8080';
process.env.DATABASE_URL ??= 'mongodb://127.0.0.1:27017';
process.env.DATABASE_NAME ??= 'parcel-pro-test';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-key-with-at-least-32-characters-12345';
// The rate-limit burn test below makes ~1,000 requests; keep them out of the
// log stream (401s would otherwise log at warn level).
process.env.LOG_LEVEL = 'error';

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

interface BranchFixture {
  id: string;
  branchCode: string;
  name: string;
  area: string;
  district: string;
  status: 'ACTIVE' | 'INACTIVE';
}

/**
 * Stage 16 security-boundary tests: public branch endpoints (zero coverage
 * before this file), the undocumented-but-live `POST /admin/admins`
 * provisioning route, profile mass assignment, and the auth rate limiter
 * (security-plan §17.1 lists rate-limit tests as a known gap).
 */
describe('Security boundaries & public endpoints (Stage 16)', async () => {
  const { default: app } = await import('../src/app.ts');
  const { createAuthInstance, setAuthForTesting } = await import(
    '../src/modules/auth/auth.config.ts'
  );
  const { authService } = await import('../src/modules/auth/auth.service.ts');
  const { Branch } = await import('../src/modules/branch/branch.model.ts');
  const { USER_ROLES } = await import('../src/constants/index.ts');

  let server: Server;
  let baseUrl: string;
  let memoryDb: MemoryDB;
  let adminCookie: string;
  let customerCookie: string;
  let operatorCookie: string;

  const branches: BranchFixture[] = [
    {
      id: new Types.ObjectId().toString(),
      branchCode: 'DHK-01',
      name: 'Dhaka Gulshan',
      area: 'Gulshan',
      district: 'Dhaka',
      status: 'ACTIVE',
    },
    {
      id: new Types.ObjectId().toString(),
      branchCode: 'CTG-01',
      name: 'Chattogram Agrabad',
      area: 'Agrabad',
      district: 'Chattogram',
      status: 'ACTIVE',
    },
    {
      id: new Types.ObjectId().toString(),
      branchCode: 'SYL-01',
      name: 'Sylhet Town',
      area: 'Zindabazar',
      district: 'Sylhet',
      // OQ §12.2: the public list deliberately still serves inactive branches
      // until the `status` backfill migration is approved — a query filter
      // would hide pre-status legacy documents. Locked in here on purpose.
      status: 'INACTIVE',
    },
  ];

  const loginAs = async (email: string, password: string): Promise<string> => {
    const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return extractSessionCookie(res);
  };

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    // The public branch handlers read through the real Mongoose model; this
    // file runs without a database, so the model lookups are redirected to
    // the fixtures above (same pattern as the admin/operator tests).
    mock.method(Branch, 'find', () => ({
      sort: async (spec: Record<string, number>) => {
        const key = Object.keys(spec)[0] as keyof BranchFixture;
        const direction = spec[key as string] ?? 1;
        return [...branches].sort((a, b) =>
          a[key] < b[key] ? -direction : a[key] > b[key] ? direction : 0,
        );
      },
    }));
    mock.method(Branch, 'findOne', async (filter: { branchCode?: string }) =>
      branches.find((branch) => branch.branchCode === filter.branchCode) ?? null,
    );
  });

  beforeEach(async () => {
    memoryDb = { user: [], session: [], account: [], verification: [] };
    const auth = createAuthInstance(null, undefined, {
      baseURL: 'http://localhost:3000',
      trustedOrigins: ['http://localhost:3000', baseUrl],
      databaseOverride: memoryAdapter(memoryDb),
    });
    setAuthForTesting(auth);

    await authService.provisionUser({
      name: 'Admin User',
      email: 'admin@parcelpro.local',
      password: 'Password123!',
      role: USER_ROLES.ADMIN,
    });
    await authService.provisionUser({
      name: 'Customer User',
      email: 'customer@parcelpro.local',
      password: 'Password123!',
      role: USER_ROLES.CUSTOMER,
    });
    await authService.provisionUser({
      name: 'Operator User',
      email: 'operator@parcelpro.local',
      password: 'Password123!',
      role: USER_ROLES.OPERATOR,
      branchId: branches[0].id,
    });

    adminCookie = await loginAs('admin@parcelpro.local', 'Password123!');
    customerCookie = await loginAs('customer@parcelpro.local', 'Password123!');
    operatorCookie = await loginAs('operator@parcelpro.local', 'Password123!');
  });

  after(() => {
    setAuthForTesting(null);
    mock.restoreAll();
    server.close();
  });

  it('serves the public branch list without authentication', async () => {
    const res = await fetch(`${baseUrl}/api/v1/public/branches`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));
    assert.equal(body.data.length, 3);
    assert.deepEqual(
      body.data.map((branch: BranchFixture) => branch.branchCode),
      ['CTG-01', 'DHK-01', 'SYL-01'], // sorted by name ascending
    );
    for (const branch of body.data as BranchFixture[]) {
      assert.ok(branch.id);
      assert.ok(branch.branchCode);
      assert.ok(branch.name);
      assert.ok(branch.status);
      assert.ok(!('password' in branch), 'branch payloads must never carry credentials');
    }
  });

  it('normalises branch codes case-insensitively and 404s unknown codes', async () => {
    const lower = await fetch(`${baseUrl}/api/v1/public/branches/dhk-01`);
    assert.equal(lower.status, 200);
    const lowerBody = await lower.json();
    assert.equal(lowerBody.data.branchCode, 'DHK-01');

    const unknown = await fetch(`${baseUrl}/api/v1/public/branches/NOPE-99`);
    assert.equal(unknown.status, 404);
    const unknownBody = await unknown.json();
    assert.equal(unknownBody.success, false);
    assert.equal(unknownBody.error.code, 'NOT_FOUND');
    assert.match(unknownBody.requestId, /^req_/);
  });

  it('rejects mass assignment of privileged fields on profile update', async () => {
    const res = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: customerCookie },
      body: JSON.stringify({
        name: 'Customer User',
        role: 'ADMIN',
        accountStatus: 'ACTIVE',
        branchId: 'somewhere',
      }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'VALIDATION_ERROR');

    const me = await fetch(`${baseUrl}/api/v1/me`, { headers: { cookie: customerCookie } });
    const meBody = await me.json();
    assert.equal(meBody.data.role, 'CUSTOMER');
    assert.equal(meBody.data.accountStatus, 'ACTIVE');
  });

  it('lets an admin provision another admin without exposing credentials', async () => {
    const res = await fetch(`${baseUrl}/api/v1/admin/admins`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        name: 'Second Admin',
        email: 'ADMIN2@parcelpro.local',
        password: 'Password123!',
      }),
    });
    assert.equal(res.status, 201);

    const raw = await res.text();
    assert.ok(!raw.includes('Password123!'), 'response must not echo the password');
    assert.ok(!raw.includes('password'), 'response must not contain a password field');

    const body = JSON.parse(raw);
    assert.equal(body.data.role, 'ADMIN');
    assert.equal(body.data.email, 'admin2@parcelpro.local'); // normalised lowercase
    assert.equal(body.data.accountStatus, 'ACTIVE');
  });

  it('rejects admin provisioning for customers, operators and anonymous callers', async () => {
    const payload = JSON.stringify({
      name: 'Escalated User',
      email: 'escalated@parcelpro.local',
      password: 'Password123!',
    });
    const attempt = async (cookie: string | null) =>
      fetch(`${baseUrl}/api/v1/admin/admins`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: payload,
      });

    const anonymous = await attempt(null);
    assert.equal(anonymous.status, 401);
    assert.equal((await anonymous.json()).error.code, 'UNAUTHENTICATED');

    const customer = await attempt(customerCookie);
    assert.equal(customer.status, 403);
    assert.equal((await customer.json()).error.code, 'FORBIDDEN');

    const operator = await attempt(operatorCookie);
    assert.equal(operator.status, 403);
    assert.equal((await operator.json()).error.code, 'FORBIDDEN');
  });

  it('validates the admin provisioning payload', async () => {
    const res = await fetch(`${baseUrl}/api/v1/admin/admins`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ name: 'X', email: 'not-an-email', password: 'short' }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(body.error.details));
    assert.ok(body.error.details.length > 0);
  });

  // Must stay last: it exhausts the auth rate-limit budget for this process.
  it('rate-limits auth endpoints with the 429 RATE_LIMITED envelope', async () => {
    let limited: Response | null = null;
    // The test-environment budget is 1,000/min; loop generously so a window
    // rollover mid-loop cannot make the test flaky, but always terminate.
    for (let attempt = 0; attempt < 2100 && !limited; attempt += 1) {
      const res = await fetch(`${baseUrl}/api/auth/get-session`);
      if (res.status === 429) limited = res;
    }

    assert.ok(limited, 'auth limiter must return 429 within its window');
    const body = await limited.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'RATE_LIMITED');
    assert.match(body.requestId, /^req_/);

    const headerNames = [...limited.headers.keys()].map((name) => name.toLowerCase());
    assert.ok(
      headerNames.some((name) => name.startsWith('ratelimit')),
      'draft-8 rate-limit headers must be present',
    );

    // Still limited immediately afterwards (same window).
    const again = await fetch(`${baseUrl}/api/auth/get-session`);
    assert.equal(again.status, 429);
  });
});
