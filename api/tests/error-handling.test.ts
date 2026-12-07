import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { z } from 'zod';
import { AppError } from '../src/utils/errors.ts';
import { globalErrorHandler } from '../src/middlewares/globalErrorHandler.ts';
import { notFoundHandler } from '../src/middlewares/notFoundHandler.ts';
import { requestId } from '../src/middlewares/requestId.ts';
import { validate } from '../src/middlewares/validate.ts';

/**
 * Error-handling and validation infrastructure tests.
 *
 * These run against a small Express app so the middleware order mirrors
 * src/app.ts without importing the real app (which would load dotenv and
 * the database configuration).
 */
describe('error handling and validation', () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    const app = express();
    app.use(requestId);
    app.use(express.json({ limit: '1mb' }));

    app.get('/boom/app-error', (_req, res, next) => {
      next(new AppError(409, 'CONFLICT', 'Already exists.'));
    });

    app.get('/boom/async', async () => {
      await Promise.resolve();
      throw new Error('secret internal detail');
    });

    app.post(
      '/validated',
      validate({
        body: z.object({
          name: z.string().min(1),
          weight: z.coerce.number().positive(),
        }),
      }),
      (req, res) => {
        res.json({ success: true, data: req.body });
      },
    );

    app.use(notFoundHandler);
    app.use(globalErrorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(() => {
    server.close();
  });

  it('returns the envelope for operational errors', async () => {
    const response = await fetch(`${baseUrl}/boom/app-error`);
    const body = await response.json();

    assert.equal(response.status, 409);
    assert.deepEqual(body, {
      success: false,
      error: { code: 'CONFLICT', message: 'Already exists.' },
      requestId: body.requestId,
    });
    assert.match(body.requestId, /^req_/);
  });

  it('hides internal details for unexpected async errors', async () => {
    const response = await fetch(`${baseUrl}/boom/async`);
    const text = await response.text();

    assert.equal(response.status, 500);
    assert.match(text, /INTERNAL_ERROR/);
    assert.ok(!text.includes('secret internal detail'), 'must not leak the original message');
  });

  it('returns 404 through the not-found handler', async () => {
    const response = await fetch(`${baseUrl}/nope`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error.code, 'NOT_FOUND');
  });

  it('rejects invalid JSON', async () => {
    const response = await fetch(`${baseUrl}/validated`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{ not json',
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });

  it('returns field details for schema violations', async () => {
    const response = await fetch(`${baseUrl}/validated`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', weight: -1 }),
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(body.error.details));
    assert.ok(body.error.details.length >= 1);
    assert.ok(body.error.details.every((d: { field?: string }) => d.field));
  });

  it('accepts valid input and strips unknown keys', async () => {
    const response = await fetch(`${baseUrl}/validated`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Parcel', weight: '2.5', role: 'ADMIN' }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data, { name: 'Parcel', weight: 2.5 });
  });
});
