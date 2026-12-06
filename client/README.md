# ParcelPro Web

Next.js App Router frontend for ParcelPro (Bangla Express Courier Ltd.).

## Local development

```bash
cp .env.example .env.local
npm install
npm run dev
```

The dev server proxies `/api/*` to the Express API at `http://localhost:8080`
(override with `API_PROXY_TARGET`). Start the API separately from `../api`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build and type check |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |

## Current state

This is the create-next-app shell with ParcelPro metadata. Customer, operator
and admin screens have not been implemented yet; see `../docs/development-roadmap.md`.
