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

## Design tokens and themes

Every colour, face, size, radius and duration is a token in [`src/app/tokens.css`](src/app/tokens.css). Tailwind reads its `@theme` block, so each token is also a utility class: `bg-paper-2`, `text-muted`, `border-rule`, `text-up`. Dark is the default. The `.light` block gives the same colour roles their light values, and `PortfolioContext` switches to it by adding the `light` class to `<html>` when the theme setting is Light, or Auto with a light system theme.

| File | What it holds |
|---|---|
| `src/app/tokens.css` | The tokens, with light values for the colours |
| `src/app/base.css` | Element defaults (type, focus rings, links, reduced motion) and a few utilities |
| `src/app/globals.css` | Loads both files, maps the older colour variables onto the tokens and defines the shared components: the app shell, panels, buttons, fields, tags, tables, states and popovers |
| `src/lib/theme.ts` | The tokens for canvas code, which cannot read CSS variables |

Canvas charts (lightweight-charts and the chart's drawing layers) take their colours from `src/lib/theme.ts`. `color("accent")` returns any colour token as an `rgb()` string, `chartColors()` returns the set a chart needs, and `onThemeChange()` (a callback) or `useChartColors()` (a hook) lets a chart redraw when the theme changes. To add a colour, give it a token in `tokens.css` with a light value as well, rather than writing it into a component.
