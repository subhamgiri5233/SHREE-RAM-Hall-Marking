# Architecture & Financial Accounting Rules — SHREE RAM HALL MARKING

## Modular Monolith Structure
- **`@shree-ram/shared`** (`shared/`): Single source of truth for RBAC permissions, Zod validation schemas, integer-paise financial arithmetic (`BigInt` scaled quantities + half-away-from-zero rounding), `Asia/Kolkata` timezone & Indian financial year utilities (Apr 1 – Mar 31), and shared DTO TypeScript types.
- **`@shree-ram/server`** (`server/`): Versioned REST API (`/api/v1`) built with Express, Mongoose, Argon2id, JWT, Pino structured logging, Helmet, strict CORS, CSRF protection, rate limiting, sandboxed Puppeteer PDF rendering, and OpenAPI/Swagger documentation (`/api/docs`).
- **`@shree-ram/client`** (`client/`): React 18 + Vite + TypeScript + Tailwind CSS + TanStack Query + Recharts + `react-to-print` + Sonner enterprise SaaS interface.

## Financial Integrity Model
1. **Exact Integer Storage**: Every monetary column is stored as integer paise (`1 INR = 100 paise`).
2. **Quantities & Percentages**: Quantities support up to 3 decimals scaled by `1000n`. Discounts & taxes use basis points (`1% = 100 bps`).
3. **Separate Accounting Concepts**:
   - **Total Sales**: Finalized, non-voided receipt grand totals in the selected billing period.
   - **Received Money**: Net successful payment transactions (less refunds/reversals) in the selected payment period — may include collections against prior-period receipts.
   - **Cohort Collected / Collection %**: Collections & credits applied strictly against receipts generated in the selected period.
   - **Outstanding Dues**: Unpaid balances on non-voided receipts as of the selected end date (plus separate all-time balance view).
   - **Opening Balances**: Recorded directly in `LedgerEntry` with owner authorization and never counted as new sales.
4. **Immutable Snapshots**: Every finalized receipt stores snapshots of shop branding, customer details, salesperson, category name/ID, service name/code/ID, unit, original price, overridden price, discount, and tax so catalog edits never alter historical records.
5. **Atomic Numbering**: Monthly resetting sequences (`RECYYMM-NNNN`) generated via MongoDB atomic counters inside the receipt finalization transaction.
