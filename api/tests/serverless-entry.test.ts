import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import serverlessEntry from '../src/index.ts';

/**
 * Locks the contract Vercel's zero-config Express detection relies on
 * (docs/vercel-deployment-audit.md C1): the recognized entry file must
 * default-export the Express app — a callable request handler — and must
 * not start a listener of its own (a listener would keep the test process
 * alive, hanging this suite if it ever regressed).
 */
describe('serverless entry (src/index.ts)', () => {
  it('default-exports the callable Express app', () => {
    assert.equal(typeof serverlessEntry, 'function');
    assert.equal(typeof serverlessEntry.use, 'function');
  });
});
