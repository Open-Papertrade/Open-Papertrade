# Open Papertrade frontend

The Next.js app for Open Papertrade: the dashboard, trading, charts, backtesting, coaching, copy trading, reports and Filings Research. It talks to the Django backend in [`../backend`](../backend); the [main README](../README.md) covers setting up both.

## Running it

```bash
npm install
npm run dev
```

The dev server runs on http://localhost:3000. Unless `NEXT_PUBLIC_API_URL` is set, the app calls `/api` on its own address and the Next.js server forwards those requests to the backend, so the browser needs no CORS setup. Set `BACKEND_URL` when the backend is not on `http://localhost:8000`; it is read when `npm run dev` starts or `npm run build` runs.

| Script | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build |
| `npm run start` | Serves the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, without building |

## Where things are

| Path | What it holds |
|---|---|
| `src/app/` | One folder per route (App Router); `page.tsx` at the top is the dashboard |
| `src/components/` | Shared pieces (sidebar, page header, toasts, search, stock chart) and a folder per feature: `backtesting/`, `chart/`, `coaching/`, `copy-trading/`, `reports/` |
| `src/context/` | `AuthContext` (the signed-in user) and `PortfolioContext` (holdings, buying power, market and theme) |
| `src/lib/` | The API client (`api.ts`), indicator and chart-pattern maths, and the backtesting services |
| `src/config/app.ts` | App-wide settings such as the name and tagline |
| `src/types/` | Shared TypeScript types |
