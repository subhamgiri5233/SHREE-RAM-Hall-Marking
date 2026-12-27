# SREE RAM ASSAY & HALLMARKING CENTRE

A full-stack **MERN + TypeScript** modular monolith built for **SREE RAM ASSAY AND HALLMARKING CENTRE** — covering fast hallmarking billing, thermal receipt printing (`58mm`, `80mm`, `A4`, PDF), grouped multi-slip billing (`.a` / `.b`), exact integer-paise accounting, customer financial ledgers, printable Bengali-supported notices/posters, live gold market reference rates, and executive analytics.

> **Address:** Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, Kakdwip, West Bengal – 743347  
> **Live App:** https://shree-ram-hall-marking-client-934b.vercel.app

---

## Table of Contents

- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Quick Start (Local Development)](#quick-start-local-development)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [API Overview](#api-overview)
- [Thermal Receipt Printing & Calibration](#thermal-receipt-printing--calibration)
- [Deployment Architecture](#deployment-architecture)
- [Security Highlights](#security-highlights)
- [Support & Credits](#support--credits)

---

## Key Features

### Billing & Receipt Management
- **Fast Billing Workspace (`/receipts/new`):** Mobile thumb-friendly card layout and compact desktop table with live server-verified pricing calculations.
- **New vs Existing Customer Mode:**
  - Click-to-open lazy customer search with debounced lookup (`GET /api/v1/customers?picker=1`).
  - Displays a compact **read-only Last Purchase Summary** (receipt #, date, total, items & qty) when selecting an existing customer — **never** overwrites the new receipt's items.
- **Sequential & Sub-Bill Numbering:**
  - Unique atomic receipt numbers (`RECYYMM-NNNN`) resetting monthly in `Asia/Kolkata`.
  - Additional slips created for the **same customer on the same day** automatically receive sub-bill numbers (`REC2612-0067` → `REC2612-0067.b` → `REC2612-0067.c`) using an isolated `SUBBILL` counter — without skipping the next customer's main bill number.
- **Grouped Receipt History (`/receipts`):**
  - Automatically groups same-customer, same-day slips into **one expandable row** with combined **Total**, **Received**, **Due**, and **Status**.
  - Visually distinct expanded sub-rows (gold left rail, tree connectors, `SLIP A` / `SLIP B` badges, recessed dark surface) on both desktop and mobile.
  - Shows **customer's total due across all bills** whenever they owe on multiple bills.
  - Compact single-screen table layout with **Actions** on the rightmost column.
- **Combined Summary Statement Printing:** Print a thermal/A4 statement directly from any grouped multi-slip row summarizing every slip's items, payments, and a bold **Total Balance Due** box (plus previous-days due when applicable).
- **In-Place Edit Modal (`EditReceiptModal`):** Edit finalized receipts directly from Receipt History with split-payment support, live **OVERPAID** warning/disable guard, per-button loading spinners, and **Update & Print** / **Update & PDF** flows.

### Finance, Customers & Dues
- **Exact Integer-Paise Accounting:** Zero floating-point drift; `BigInt` decimal quantity and basis-point tax/discount math inside `@shree-ram/shared`.
- **Outstanding Dues & Aging (`/dues`):**
  - Aging buckets (`0–7`, `8–15`, `16–30`, `31–60`, `60+` days) and past-due-date filter.
  - Groups same-bill sub-slips (`.a`/`.b`) with combined totals, combined WhatsApp/SMS payment reminders, and per-slip **Collect** actions.
- **Customer Financial Ledger (`/ledger` & `/customers`):**
  - Summary cards (**Total Billing**, **Total Payment Received**, **Current Outstanding Due**), plain-language labels (**Billed Amount**, **Received / Adjusted Amount**, **Outstanding Due**), payment status badges (`Fully Paid`, `Partially Paid`, `Payment Pending`), CSV export, and permission-guarded **Advanced Account Settings** (opening balance).
  - Deleting a customer preserves historical purchase records safely.
- **Payments (`/payments`):** Track cash, UPI, card, bank transfer, and split payments with idempotency protection.

### Dashboard, Reports & Notices
- **Executive Dashboard (`/`)**:
  - KPI cards (**Total Sales**, **Received Money**, **Outstanding Dues** for the selected period + all-time footer, **Total Receipts**).
  - **Revenue Performance** bar chart (`Monthly` / `Daily`), **Collection Health** donut, **Business Progress** cumulative area graph (`Revenue` / `Receipts` toggle with **Peak**, **Average**, and **Collection Pace**), **Sales by Item Group**, **Payment Methods**, and **Top Pending Dues**.
  - Single batched `/api/v1/dashboard/overview` request for fast loading.
- **Reports (`/reports`):** Financial summaries, category/service breakdowns, and exportable statements.
- **Posters & Notices (`/posters`):** Create and print shop posters/notices (rate changes, holiday closures, announcements) with full **Bengali & English font support**.

### Luxury Login Landing Page & Gold Market Ticker
- Full-viewport dark luxury landing screen (`100dvh`) with a frosted glass staff login modal (Escape key, backdrop click, focus trap).
- **Non-blocking Gold Market Strip:**
  - Free TradingView ticker (`COMEX:GC1!`, `OANDA:XAUUSD`) lazy-loaded after initial render.
  - Live global spot gold in INR (`api.gold-api.com/price/XAU/INR`), converted from troy oz to 10g with safe timeout, caching, backoff, and stale-data warnings.
  - Optional **owner-managed Kolkata 24K / 22K daily reference rates** configurable in **Shop Settings** (stored as integer paise, never mixed into billing math).

### Administration & Reliability
- **Employees & Active Sessions (`/employees`):** Manage staff accounts, granular RBAC permissions, login/logout timestamps, active status, and force logout.
- **Shop Settings (`/settings`):** Shop profile, logo upload, paper width defaults, Bengali/receipt settings, Kolkata 24K/22K daily reference rates, and per-device **Thermal Printer Horizontal Calibration** (`-10 mm` to `+10 mm`).
- **Maintenance Fallback (`ErrorBoundary`):** Automatically reloads once on stale post-deploy chunk hashes; otherwise displays a clean maintenance screen with reload option and developer contact.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Shared (`@shree-ram/shared`)** | TypeScript, Zod validation schemas, `BigInt` paise financial engine, `Asia/Kolkata` date helpers, RBAC permission constants |
| **Backend (`@shree-ram/server`)** | Node.js ≥ 20, Express, Mongoose (MongoDB replica set ACID transactions), Argon2id, JWT + HttpOnly refresh cookies, Puppeteer PDF generation, OpenAPI/Swagger (dev only), Pino logging |
| **Frontend (`@shree-ram/client`)** | React 18, Vite 5, TypeScript, Tailwind CSS, TanStack Query v5, Recharts, Lucide React, `react-to-print`, Sonner |
| **Infrastructure** | Docker Compose (local MongoDB `rs0`), Vercel (frontend + `/api` proxy), Render (backend API), MongoDB Atlas |

---

## Project Structure

```text
shree-ram-hallmark/
├── shared/                      # @shree-ram/shared — Financial math, dates, schemas, RBAC
├── server/                      # @shree-ram/server — Express API & MongoDB models
│   └── src/
│       ├── database/            # Connection, transactions, Mongoose models & indexes
│       ├── middleware/          # Auth, RBAC, validation, error handling, rate limiting
│       ├── services/            # Counter (REC/SUBBILL/PAY/CUST), PDF (Puppeteer), audit
│       └── modules/
│           ├── audit/           ├── auth/            ├── categories/
│           ├── customers/       ├── dashboard/       ├── dues/
│           ├── payments/        ├── posters/         ├── receipts/
│           ├── reports/         ├── services/        ├── settings/
│           └── users/
├── client/                      # @shree-ram/client — React + Vite SPA
│   ├── public/branding/         # SR logo, monochrome thermal mark, login background
│   └── src/
│       ├── app/                 # Router, AuthContext, ThemeContext
│       ├── components/
│       │   ├── common/          # ErrorBoundary, GoldTickerTape
│       │   ├── receipts/        # ReceiptTemplate, CombinedSummaryTemplate, EditReceiptModal
│       │   └── ui/              # Design system primitives (Button, Card, Modal, Badge, etc.)
│       ├── hooks/               # useDebouncedValue
│       ├── layouts/             # AppLayout (collapsible sidebar, responsive mobile nav)
│       ├── lib/                 # Axios client, query invalidation, print page style builder
│       └── pages/               # 13 route pages (Login, Dashboard, Receipts, Dues, Ledger, etc.)
├── infrastructure/              # Dockerfiles & hardened Nginx config
├── docs/                        # ARCHITECTURE.md
├── docker-compose.yml           # Local MongoDB replica set
├── vercel.json                  # Frontend routing & API proxy to Render
└── SECURITY.md                  # Security guidelines
```

---

## Quick Start (Local Development)

### 1. Prerequisites
- **Node.js** `>= 20.0.0` and **npm** `>= 10.0.0`
- **MongoDB** `>= 6.0` configured as a **replica set** (`rs0`) — required for multi-document ACID transactions

### 2. Configure Environment
```bash
cp .env.example .env
```
Replace all placeholder secrets with strong random values (e.g. `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`). **Never commit `.env` or real credentials.**

### 3. Install & Build
```bash
npm install
npm run build
```

### 4. Start MongoDB Replica Set (Docker)
```bash
docker compose up -d mongo
```

### 5. Create First Owner Account & Optional Seed
```bash
npm run create-owner   # Interactive CLI — no hardcoded passwords
npm run seed           # Optional editable example categories & services
```

### 6. Run Dev Servers
```bash
npm run dev:server     # API: http://localhost:4000/api/v1 | Dev Docs: http://localhost:4000/api/docs
npm run dev:client     # Web: http://localhost:5173
```

---

## Environment Variables

See [`.env.example`](./.env.example) for the complete template.

| Group | Variables |
| --- | --- |
| **Runtime** | `NODE_ENV`, `PORT`, `LOG_LEVEL`, `APP_URL`, `API_PREFIX`, `CORS_ALLOWED_ORIGINS` |
| **Database** | `MONGO_URI` (replica set URI required for transactions) |
| **Auth & Security** | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_DAYS`, `APP_ENCRYPTION_KEY`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `COOKIE_DOMAIN` |
| **Uploads & PDF** | `UPLOAD_DIR`, `MAX_UPLOAD_SIZE_BYTES`, `PUPPETEER_EXECUTABLE_PATH`, `PUPPETEER_HEADLESS` |
| **Rate Limiting** | `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`, `LOGIN_RATE_LIMIT_MAX` |
| **Frontend** | `VITE_API_BASE_URL`, `VITE_APP_NAME` |

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run build` | Build `shared`, `server`, and `client` workspaces |
| `npm run build:shared` / `build:server` / `build:client` | Build an individual workspace |
| `npm run dev:server` | Start Express API in watch mode |
| `npm run dev:client` | Start Vite dev server |
| `npm run start` | Run compiled production server (`server/dist/server.js`) |
| `npm run typecheck` | Type-check all three workspaces |
| `npm run test` | Run shared, server, and client tests |
| `npm run test:e2e` | Run Playwright E2E tests |
| `npm run lint` / `npm run lint:fix` | ESLint with zero-warning policy |
| `npm run format` / `npm run format:check` | Prettier formatting |
| `npm run create-owner` | Bootstrap initial Owner account interactively |
| `npm run seed` | Seed optional starter categories & services |

---

## API Overview

Base prefix: `/api/v1` · Health check: `GET /health` · OpenAPI/Swagger (`/api/docs`) is enabled in **development only** and restricted in production.

| Route | Purpose |
| --- | --- |
| `/auth` | Login, refresh, logout, logout-all, session info, 2FA |
| `/dashboard` | Batched `/overview`, `/sales-trend`, `/category-sales`, `/payment-overview`, `/outstanding-dues` |
| `/receipts` | Create, list (with `customerTotalDueInPaise`), edit, finalize, void/delete, reprint, PDF export |
| `/customers` | CRUD, lightweight `?picker=1` search, `?latestItems=1` summary lookup, ledger & CSV export |
| `/payments` | Record & list payments, split allocations, refunds |
| `/dues` | Summary, aging buckets, overdue & open receipt tracking |
| `/services` & `/categories` | Dynamic catalog, pricing & history |
| `/reports` | Period & financial reports |
| `/posters` | Printable posters & notices (Bengali + English) |
| `/users` | Employee management, RBAC permissions, session logs |
| `/settings` | Public settings (incl. optional Kolkata gold reference rates) & owner-only updates |

---

## Thermal Receipt Printing & Calibration

Supports **`58mm`** (`54mm` printable), **`80mm`** (`74mm` printable), and **`A4`** (`190mm` printable) layouts with centered grayscale SR logo watermark and crisp Bengali + English text.

### Recommended Browser Print Settings
1. **Paper size:** Match your printer (`58mm`, `80mm`, or `A4`).
2. **Margins:** `None` or `Default` (CSS enforces `@page { margin: 2mm; }`).
3. **Scale:** `100%` (Actual Size — do **not** use "Fit to page").
4. **Headers and footers:** **Off**.
5. **Background graphics:** **On** (for crisp watermark rendering).

If a specific mini thermal printer shifts slightly left or right due to its hardware driver, adjust **Thermal Printer Horizontal Calibration** (`-10 mm` to `+10 mm`, default `0 mm`) in **Shop Settings** — saved per device in `localStorage` without affecting any receipt records or calculations.

---

## Deployment Architecture

- **Frontend (Vercel):** Hosts the built Vite SPA from `client/dist` and proxies `/api/:path*` and `/uploads/:path*` to the Render backend via `vercel.json` / `client/vercel.json`.
- **Backend (Render):** Runs `server/dist/server.js` connected to **MongoDB Atlas** (`rs0` replica set).
  - *Tip:* Free-tier Render services sleep after 15 minutes of inactivity — configure a free uptime monitor (e.g., UptimeRobot) to ping `GET /health` every 5–10 minutes for instant cold-free responses.
- **Database (MongoDB Atlas):** Uses compound collation & query indexes for fast customer lookup, receipt history, and dashboard aggregations.

---

## Security Highlights

- **Passwords:** Argon2id hashing.
- **Auth Tokens:** Short-lived in-memory JWT access tokens + HttpOnly rotated refresh cookies with reuse detection.
- **CSRF & Headers:** Double-submit CSRF protection, strict CORS allowlist, Helmet security headers, rate limiting.
- **2FA & RBAC:** Optional TOTP 2FA with encrypted secrets & hashed recovery codes; granular owner/employee permissions.
- **Financial Safety:** Server-authoritative recalculations, MongoDB ACID transactions, persistent idempotency keys against duplicate submissions, overpayment blocking, and immutable audit logging.
- **Production Hardening:** Swagger UI disabled in production (`NODE_ENV=production`).

---

## Support & Credits

- **Business:** SREE RAM ASSAY AND HALLMARKING CENTRE
- **Developed by:** Subham Giri · Contact: `9641119198`
- **Repository:** https://github.com/subhamgiri5233/SHREE-RAM-Hall-Marking
