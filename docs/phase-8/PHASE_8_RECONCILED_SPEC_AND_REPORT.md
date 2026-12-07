# PHASE 8 — RECONCILED SAAS SUBSCRIPTIONS, GST BILLING & SETTLEMENT GOVERNANCE REPORT

## 1. Stack Reconciliation
Implemented in [billingService.js](file:///d:/clinicO/server/src/services/billingService.js), [gapAndRoles.routes.js](file:///d:/clinicO/server/src/routes/gapAndRoles.routes.js), and [admin.routes.js](file:///d:/clinicO/server/src/routes/admin.routes.js), wired to [owner/subscription/page.jsx](file:///d:/clinicO/web/src/app/owner/subscription/page.jsx), [finance/page.jsx](file:///d:/clinicO/web/src/app/finance/page.jsx), [support-admin/page.jsx](file:///d:/clinicO/web/src/app/support-admin/page.jsx), and [admin/ops/[section]/page.jsx](file:///d:/clinicO/web/src/app/admin/ops/%5Bsection%5D/page.jsx).

## 2. Verified Phase 8 Capabilities & Hardening
- **Subscription Entitlements & Atomic Coupon Guardrails ([billingService.js](file:///d:/clinicO/server/src/services/billingService.js)):**
  - `checkPlanEntitlement()` rejects expired `TRIALING` subscriptions (`sub.current_period_end < now`).
  - Coupon redemption performs atomic `used_count` increments (`WHERE code = ? AND used_count < max_uses`), returning `409` on exhaustion.
- **Refunds, GST Ledgers & Webhook Idempotency:**
  - Partial/full refunds enforce `400` over-refund protection; 3-ledger GST reconciliation and idempotent `payment_webhook_events` handling verified in `pg_rls_and_integrations.test.mjs`.
  - [owner/subscription/page.jsx](file:///d:/clinicO/web/src/app/owner/subscription/page.jsx) wraps cancellation and GST billing profile updates in `try/catch`.
- **Finance Disbursements, Refunds, Plans & Support Tickets ([gapAndRoles.routes.js](file:///d:/clinicO/server/src/routes/gapAndRoles.routes.js), [admin.routes.js](file:///d:/clinicO/server/src/routes/admin.routes.js)):**
  - `POST /{finance,admin}/settlements/:bookingId/disburse` enforces `404` when missing, `400 VISIT_NOT_COMPLETED` unless `COMPLETED`, and `409 ALREADY_SETTLED` against double disbursement.
  - `POST /{finance,admin}/refunds/:id/process` enforces `404` and blocks processing `CANCELLED` records.
  - `PATCH /support-admin/tickets/:id` validates ticket statuses and `404` handling.
  - Web portals gate Disburse buttons on `r.status === 'COMPLETED' && r.settlement_status !== 'SETTLED'`, enable inline plan pricing edits (`PUT /api/v1/admin/plans/:id`), and add an interactive `"Reply & Resolve"` support modal (`admin_reply` + status).

## 3. External Payment Gateway Boundary
- **BLK-003:** Live Razorpay Merchant checkout, auto-debit mandates, and payout transfers run in `SANDBOX_FALLBACK` pending merchant KYC and authorized `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
