# SHREE RAM HALL MARKING — Billing, Receipt Printing & Business Management System

Production-oriented MERN + TypeScript modular monolith designed for hallmarking business operations, thermal receipt printing (`58mm`, `80mm`, `A4`, PDF), dynamic categories & services, exact integer-paise accounting, customer ledgers, and executive analytics.

## Architecture Overview

```text
shree-ram-hallmark/
  shared/          # @shree-ram/shared — Financial engine (BigInt paise), IST dates, Zod schemas, RBAC constants
  server/          # @shree-ram/server — Express + Mongoose + Argon2id + JWT + Puppeteer PDF + OpenAPI
  client/          # @shree-ram/client — React + Vite + Tailwind + TanStack Query + Recharts + react-to-print
  infrastructure/  # Dockerfiles & hardened Nginx reverse proxy config
  .github/         # GitHub Actions CI workflow
```

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js >= 20
- MongoDB >= 6.0 configured as a **replica set** (`rs0`) for ACID transactions (provided via Docker Compose)

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with strong random secrets for JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, and APP_ENCRYPTION_KEY
```

### 3. Install Dependencies & Build
```bash
npm install
npm run build
```

### 4. Start MongoDB Replica Set (Docker)
```bash
docker compose up -d mongo
```

### 5. Bootstrap First Owner Account (Interactive CLI — no hardcoded passwords)
```bash
npm run create-owner
```

### 6. Optional: Seed Initial Example Categories & Reference Services
Seeds optional editable categories and the reference services (`HM` ₹100.00, `CARD` ₹80.00, `HUID` ₹88.50):
```bash
npm run seed
```

### 7. Run Development Servers
```bash
npm run dev:server   # API at http://localhost:4000/api/v1  | Docs at http://localhost:4000/api/docs
npm run dev:client   # Web at http://localhost:5173
```

## Testing & Verification
```bash
npm run typecheck
npm run test          # Runs shared financial tests + server Supertest + MongoMemoryReplSet integration suite
npm run build
```

## Key Features
- **Exact Integer-Paise Accounting**: Zero floating-point rounding drift; BigInt decimal quantity & basis-point tax/discount math.
- **Atomic Receipt Numbering**: `RECYYMM-NNNN` resetting monthly in `Asia/Kolkata` timezone with MongoDB atomic counters.
- **Thermal Receipt Printing**: High-contrast monochrome layout matching the reference receipt photograph (`58mm`, `80mm`, `A4`) via `react-to-print` + sandboxed Puppeteer server-side PDFs.
- **Dynamic Catalog**: Owner-managed unlimited categories, subcategories, services, units, taxes, and price history — zero code edits required.
- **Separate Accounting Metrics**: Distinctly tracks sales generated in period, payments collected in period, cohort collection %, and as-of-date vs all-time outstanding dues.
- **Enterprise Security**: Argon2id, in-memory JWT, HttpOnly rotated refresh tokens with reuse detection, CSRF double-submit, TOTP 2FA + hashed recovery codes, granular RBAC, and immutable audit logs.
- **Indian Financial Year**: Supports April 1 – March 31 FY presets and Indian currency grouping (`₹1,25,000.00`).
