# Security Summary

This audit and upgrade hardened authentication, Firestore/Storage security rules, backend API endpoints, financial integrity, and external website integration across **MyscoreIndia Credit Solutions CRM** while preserving all existing features and strict zero credit bureau API compliance.

## Findings & Remediations

1. **Firebase Storage Metadata Read Bypass (`storage.rules`, `src/lib/crmStore.ts`)**
   - **Finding:** Client uploads stamped custom metadata `staffAccess: 'true'` which allowed any signed-in user reading metadata-marked files to bypass path/partner ownership constraints.
   - **Remediation:** Removed `staffAccess: 'true'` from client upload metadata; updated `storage.rules` to enforce `isValidSegment()` regex on path parameters, block overwrites (`resource == null`), and restrict reads exclusively to `isOwnerAdminEmail() || request.auth.uid == customerScope || resource.metadata.partnerUid == request.auth.uid || resource.metadata.uploadedByUid == request.auth.uid`.

2. **Missing Authorization Check on Demo Dataset Endpoint (`src/routes/secure.ts`)**
   - **Finding:** `POST /api/secure/demo-dataset` lacked an explicit `403` admin check after Firebase token verification.
   - **Remediation:** Added strict `OWNER_ADMIN_EMAIL` enforcement returning HTTP `403` for non-admin callers.

3. **Customer Self-Registration Partner Injection & Unclaimed Record Access (`firestore.rules`, `src/context/AuthContext.tsx`)**
   - **Finding:** Self-registering customers could inject arbitrary `partnerUid`/`partnerId`/`assignedEmployeeUid` or `isDemo`, and customers claiming Admin/Partner pre-created records lacked read access to linked `customerId` child collections.
   - **Remediation:** Enforced empty `partnerUid`, `partnerId`, `assignedEmployeeUid`, and `isDemo == false` on customer self-create; introduced `isLinkedCustomer(customerId)` reading the signed-in user's verified `customerId`; added email-verified claiming rules for unclaimed customer records; switched all customer-facing queries to `customerId`.

4. **Draft Report Analysis & Non-Admin Refund Access Control (`firestore.rules`, `src/components/views/CreditReportsAndAnalysisView.tsx`, `src/components/views/FinanceAndCommissionsView.tsx`)**
   - **Finding:** Customers could query draft/unshared `report_analyses`, and `refunds` creation permitted non-admin staff.
   - **Remediation:** Restricted customer reads on `report_analyses` strictly to `status == 'completed' && allowCustomerDownload == true` at both DB rules and UI query levels; locked `/refunds` creation to `isAdmin()`; upgraded `handleRefund` to execute an atomic `writeBatch` reversing linked payments, GST invoices, subscriptions, and partner commissions; made payment verification idempotent (`INV_${paymentId}`, `COM_${paymentId}`).

5. **Outdated Spreadsheet Dependency Removal (`package.json`)**
   - **Finding:** Unused `xlsx@0.18.5` carried known high-severity advisories.
   - **Remediation:** Removed `xlsx` from `package.json` (`src/lib/exporters.ts` generates XML SpreadsheetML, CSV, and PDF directly without it).

6. **Hardened Website Lead Integration & Rate Limiting (`server.ts`, `src/routes/websiteIntegration.ts`, `src/components/views/OperationsAndSettingsView.tsx`)**
   - **Remediation:** Added sliding-window rate limiting globally (`/api`) and tightly on `POST /api/integrations/website-enquiry` (25 req / 15 min), strict CORS allowlisting (`ALLOWED_WEBSITE_ORIGINS`), constant-time `crypto.timingSafeEqual` verification of `X-Website-API-Key` against `process.env.WEBSITE_ENQUIRY_API_KEY` (fail-closed `503` if unconfigured, `401` if invalid), 10-digit Indian mobile & email validation, duplicate mobile/email rejection (`409`), and an Admin-only Settings intake panel for duplicate-checked import into Firestore `leads`.

---

## PoC Verification

- **Static Rules Validation (`npx eslint firestore.rules`):** Verified zero errors and deployed rules to Firebase project `ecstatic-silicon-94cnq`.
- **Adversarial Rules Suite (`firestore.rules.test.ts`):** Added `DD-13` through `DD-16` covering partner injection prevention, pre-created customer claiming, draft analysis denial, and non-admin refund creation denial.
- **TypeScript & Vite Build (`compile_applet` + `lint_applet`):** Verified full compilation and lint pass cleanly.
- **Live HTTP & Auth Boundary Checks (`http://127.0.0.1:3000`):**
  - Clean SPA routes (`/`, `/customer-login`, `/partner-login`, `/admin-login`, `/employee-login`, `/dashboard`) return `200`.
  - `GET /api/integrations/packages` returns `200` with internal `defaultCommissionPercent` stripped.
  - Unauthenticated requests to `/api/secure/demo-dataset`, `/api/secure/validate-kyc`, and `/api/secure/website-enquiries` return `401`.
  - Unauthenticated/unconfigured `POST /api/integrations/website-enquiry` fails closed (`503` when `WEBSITE_ENQUIRY_API_KEY` is unset; `401` on invalid key; `201` created, `400` validation error, `409` duplicate rejection, and `429` rate limiting verified against router handler).
