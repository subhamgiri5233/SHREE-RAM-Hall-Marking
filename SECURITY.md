# Security Policy — SHREE RAM HALL MARKING

## Authentication & Session Security
- **No public registration**: Accounts are created exclusively by the CLI bootstrap script (`npm run create-owner`) or by an authenticated `OWNER`.
- **No hardcoded credentials**: There are zero default usernames or passwords in source code.
- **Password hashing**: Argon2id (`memoryCost: 65536 KiB`, `timeCost: 3`, `parallelism: 1`). Minimum length: 12 characters.
- **Tokens**:
  - Access JWT (`15m` expiry, `HS256`, validated issuer & audience) is held strictly in browser memory. It is **never** persisted in `localStorage`.
  - Refresh tokens (max `7d`) are opaque CSPRNG secrets stored as SHA-256 hashes inside MongoDB `RefreshSession`, transmitted via `HttpOnly`, `SameSite`, and `Secure` (production) cookies.
  - Token rotation and **token-family reuse detection** immediately revoke compromised session families.
- **CSRF protection**: Double-submit cookie (`srhm_csrf` + `X-CSRF-Token`) + strict `Origin` header validation for mutating endpoints.
- **Two-Factor Authentication**: Optional RFC 6238 TOTP for Owner accounts with AES-256-GCM encrypted secrets at rest and SHA-256 hashed single-use recovery codes.
- **Brute-force protection**: Rate limiting + 15-minute account lockout after 5 failed attempts + generic login error responses.

## Financial Integrity & OWASP Controls
- **Exact monetary arithmetic**: Integer paise + BigInt scaled quantities (scale `1000`) + half-away-from-zero rounding.
- **Authoritative server calculation**: Client totals, prices, tax rates, discounts, and payment statuses are never trusted.
- **Transactional writes**: MongoDB replica set multi-document ACID transactions wrap receipt finalization, numbering, payments, allocations, ledger postings, refunds, and voids.
- **Concurrency & Idempotency**: Atomic monthly counters (`RECYYMM-NNNN`), conditional `dueAmountInPaise >= amount` updates preventing overpayments, and `Idempotency-Key` enforcement.
- **Injection defenses**: Zod schema validation, MongoDB key sanitization (`$`/`.`), regex escaping, safe HTML escaping inside Puppeteer PDF generation (with JS disabled and external network requests aborted), and CSV formula-injection neutralization.
- **Uploads**: Magic-byte validation accepting only genuine PNG/JPEG/WEBP raster images for custom branding logos.

## Certification Marks Notice
Built-in default SR branding assets intentionally omit third-party statutory/certification marks (such as BIS Hallmark emblems). Owners holding verified authorization may upload their official logo via **Shop Settings**.
