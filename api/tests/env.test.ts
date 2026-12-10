import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEnv } from '../src/config/env.schema.ts';

const baseEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  PORT: '8080',
  DATABASE_URL: 'mongodb://127.0.0.1:27017',
  DATABASE_NAME: 'parcel-pro',
};

describe('parseEnv', () => {
  it('accepts a minimal valid environment', () => {
    const env = parseEnv(baseEnv);

    assert.equal(env.NODE_ENV, 'test');
    assert.equal(env.PORT, 8080);
    assert.equal(env.DATABASE_NAME, 'parcel-pro');
    assert.equal(env.BETTER_AUTH_SECRET, null);
    assert.equal(env.AUTH_COOKIE_DOMAIN, null);
    // No origins configured and not development, so the allow-list is empty.
    assert.deepEqual(env.CORS_ORIGINS, []);
  });

  it('defaults to the Next.js dev origin in development', () => {
    const env = parseEnv({ ...baseEnv, NODE_ENV: 'development' });

    assert.deepEqual(env.CORS_ORIGINS, ['http://localhost:3000']);
  });

  it('rejects a missing DATABASE_URL', () => {
    const { DATABASE_URL: _missing, ...rest } = baseEnv;

    assert.throws(() => parseEnv(rest), /DATABASE_URL/);
  });

  it('rejects an invalid NODE_ENV', () => {
    assert.throws(() => parseEnv({ ...baseEnv, NODE_ENV: 'staging' }), /NODE_ENV/);
  });

  it('rejects a non-numeric PORT', () => {
    assert.throws(() => parseEnv({ ...baseEnv, PORT: 'abc' }), /PORT/);
  });

  it('requires auth variables in production', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, NODE_ENV: 'production' }),
      /BETTER_AUTH_SECRET[\s\S]*BETTER_AUTH_URL[\s\S]*FRONTEND_URL/,
    );
  });

  it('rejects a short BETTER_AUTH_SECRET', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, BETTER_AUTH_SECRET: 'too-short' }),
      /at least 32 characters/,
    );
  });

  it('rejects an invalid FRONTEND_URL', () => {
    assert.throws(() => parseEnv({ ...baseEnv, FRONTEND_URL: 'not-a-url' }), /FRONTEND_URL/);
  });

  it('rejects an invalid TRUSTED_ORIGINS entry', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, TRUSTED_ORIGINS: 'http://localhost:3000, nope' }),
      /TRUSTED_ORIGINS/,
    );
  });

  it('combines FRONTEND_URL and TRUSTED_ORIGINS without duplicates', () => {
    const env = parseEnv({
      ...baseEnv,
      FRONTEND_URL: 'https://app.example.com/',
      TRUSTED_ORIGINS: 'https://app.example.com,https://admin.example.com',
    });

    assert.deepEqual(env.CORS_ORIGINS, [
      'https://app.example.com',
      'https://admin.example.com',
    ]);
  });

  it('keeps Google OAuth disabled when credentials are omitted', () => {
    const env = parseEnv(baseEnv);

    assert.equal(env.GOOGLE_CLIENT_ID, null);
    assert.equal(env.GOOGLE_CLIENT_SECRET, null);
    assert.equal(env.GOOGLE_OAUTH_ENABLED, false);
  });

  it('rejects partial Google OAuth configuration', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, GOOGLE_CLIENT_ID: 'only-id' }),
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/,
    );
  });

  it('requires complete SSLCommerz credentials and a public callback origin', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, SSLCOMMERZ_STORE_ID: 'sandbox-store' }),
      /SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD/,
    );
    assert.throws(
      () =>
        parseEnv({
          ...baseEnv,
          SSLCOMMERZ_STORE_ID: 'sandbox-store',
          SSLCOMMERZ_STORE_PASSWORD: 'sandbox-password',
        }),
      /API_PUBLIC_URL is required/,
    );
  });

  it('accepts sandbox gateway configuration without exposing credentials elsewhere', () => {
    const env = parseEnv({
      ...baseEnv,
      SSLCOMMERZ_STORE_ID: 'sandbox-store',
      SSLCOMMERZ_STORE_PASSWORD: 'sandbox-password',
      API_PUBLIC_URL: 'https://api.example.test/',
    });

    assert.equal(env.SSLCOMMERZ_MODE, 'sandbox');
    assert.equal(env.API_PUBLIC_URL, 'https://api.example.test');
  });

  it('requires credentials when production gateway mode is selected', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, SSLCOMMERZ_MODE: 'production' }),
      /SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD are required/,
    );
  });

  it('enables Google OAuth when both client ID and secret are present', () => {
    const env = parseEnv({
      ...baseEnv,
      GOOGLE_CLIENT_ID: 'client-id',
      GOOGLE_CLIENT_SECRET: 'client-secret',
    });

    assert.equal(env.GOOGLE_OAUTH_ENABLED, true);
  });

  it('requires AUTH_COOKIE_DOMAIN for split-origin production', () => {
    assert.throws(
      () =>
        parseEnv({
          ...baseEnv,
          NODE_ENV: 'production',
          BETTER_AUTH_SECRET: 'x'.repeat(48),
          BETTER_AUTH_URL: 'https://api.example.test',
          FRONTEND_URL: 'https://www.example.test',
        }),
      /AUTH_COOKIE_DOMAIN/,
    );
  });

  it('accepts split-origin production when AUTH_COOKIE_DOMAIN is set', () => {
    const env = parseEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'x'.repeat(48),
      BETTER_AUTH_URL: 'https://api.example.test',
      FRONTEND_URL: 'https://www.example.test',
      AUTH_COOKIE_DOMAIN: 'example.test',
    });

    assert.equal(env.AUTH_COOKIE_DOMAIN, 'example.test');
  });

  it('does not require AUTH_COOKIE_DOMAIN when origins match', () => {
    const env = parseEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'x'.repeat(48),
      BETTER_AUTH_URL: 'https://example.test',
      FRONTEND_URL: 'https://example.test',
    });

    assert.equal(env.AUTH_COOKIE_DOMAIN, null);
  });

  it('rejects a malformed AUTH_COOKIE_DOMAIN', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, AUTH_COOKIE_DOMAIN: 'https://example.test' }),
      /AUTH_COOKIE_DOMAIN/,
    );
    assert.throws(
      () => parseEnv({ ...baseEnv, AUTH_COOKIE_DOMAIN: 'example.test/path' }),
      /AUTH_COOKIE_DOMAIN/,
    );
  });
});
