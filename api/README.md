# ParcelPro API

Express 5 + TypeScript + MongoDB (Mongoose) backend for ParcelPro.

## Requirements

- Node.js 22+
- MongoDB (local or Atlas)

## Setup

```bash
cd api
npm install
cp .env.example .env   # then fill in real values
```

Environment variables are validated at startup by `src/config/env.ts`. The API
refuses to start on invalid values, and requires `BETTER_AUTH_SECRET`,
`BETTER_AUTH_URL` and `FRONTEND_URL` when `NODE_ENV=production`.
Never commit `.env`.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start with hot reload (nodemon + tsx) |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled build |
| `npm run type-check` | Type-check `src/` and `tests/` |
| `npm run lint` | ESLint |
| `npm test` | `node:test` suite via tsx |

## Endpoints

- `GET /health` — liveness
- `GET /health/ready` — readiness (503 until the database is connected)
- `GET /api/v1/health` — API status, database status, environment, timestamp
- `GET /api/v1/public/branches`, `GET /api/v1/public/branches/:branchCode` — public branch reads

All `/api/v1` responses use the envelope from `docs/api-design.md` §7.
Authentication and business modules are not implemented yet.

## Layout

```
src/
  config/        env validation, database connection
  constants/     error codes, API version
  middlewares/   requestId, requestLogger, validate, notFound, globalErrorHandler
  modules/       feature modules (model, interface, service, controller, routes)
  routes/        route registration
  types/         shared type declarations
  utils/         errors, response envelope, logger
  app.ts         express app
  server.ts      entry point (connect + listen + shutdown)
tests/           node:test suites
```
