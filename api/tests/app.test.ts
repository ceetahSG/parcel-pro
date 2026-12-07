import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

// Configure the environment before the app module is loaded; dotenv never
// overrides values that are already set, so this stays hermetic.
process.env.NODE_ENV ??= 'test';
process.env.PORT ??= '8080';
process.env.DATABASE_URL ??= 'mongodb://127.0.0.1:27017';
process.env.DATABASE_NAME ??= 'parcel-pro-test';
process.env.FRONTEND_URL ??= 'http://localhost:3000';

describe('app endpoints', async () => {
  const { default: app } = await import('../src/app.ts');

  let server: Server;
  let baseUrl: string;

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(() => {
    server.close();
  });

  it('GET /api/v1/health reports status, database, environment and timestamp', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.status, 'ok');
    assert.ok(['connected', 'disconnected'].includes(body.data.database));
    assert.equal(body.data.environment, 'test');
    assert.ok(!Number.isNaN(Date.parse(body.data.timestamp)));
    assert.match(body.requestId, /^req_/);
  });

  it('GET /health is a liveness probe without system details', async () => {
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.status, 'ok');
    assert.ok(typeof body.data.uptimeSeconds === 'number');
  });

  it('GET /health/ready reports 503 while the database is down', async () => {
    const response = await fetch(`${baseUrl}/health/ready`);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.error.code, 'SERVICE_UNAVAILABLE');
  });

  it('returns 404 with the envelope for unknown routes', async () => {
    const response = await fetch(`${baseUrl}/api/v1/nope`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.match(body.requestId, /^req_/);
  });

  it('sets security headers and echoes an allowed origin', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });

    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-request-id') !== null, true);
    assert.equal(response.headers.get('x-powered-by'), null);
  });

  it('does not allow a disallowed origin', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'https://evil.example' },
    });

    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });
});
