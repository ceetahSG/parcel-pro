import app from './app.js';

/**
 * Serverless entry point for Vercel (docs/vercel-deployment-audit.md C1).
 *
 * Vercel's zero-config Express detection accepts a default export from an
 * `app`, `index` or `server` file at the project root or under `src/`
 * (official guide: vercel.com/kb/guide/ship-a-express-app-on-vercel).
 * Re-exporting the shared app here makes `src/index.ts` an unambiguous
 * match; instance startup (MongoDB connection + Better Auth initialization)
 * is performed by the VERCEL-gated readiness middleware inside `app.ts`, so
 * this module never starts a listener and no process stays resident.
 *
 * `src/server.ts` remains the local/long-running entry used by
 * `npm run dev` / `npm start`.
 */
export default app;
