# MyscoreIndia Credit Solutions CRM — Firestore & Storage Security Specification

## 1. Data Invariants (Zero-Trust Boundaries)

1. **Identity & Email Verification**: All standard authenticated operations require `request.auth != null` and `request.auth.token.email_verified == true`.
2. **No Self-Elevated Privilege**: Non-admin users creating `/users/{uid}` may ONLY create `role: "customer"` or `role: "partner"`. Creating or mutating `role` to `"admin"` or `"employee"`, or altering `isActive` / `/admins` / `/employees`, requires an existing verified Admin (`isAdmin()`).
3. **Partner Isolation**: Partners may read, create, and update ONLY customers, leads, credit reports, and documents where `partnerUid == request.auth.uid` (or `ownerUid == request.auth.uid` on `/partners/{partnerId}`), and ONLY when their partner profile has `partnerStatus == 'active'`. Partners CANNOT modify `kycStatus`, `partnerStatus`, `commissionRate`, verified `payments`, `invoices`, `refunds`, or `partner_commissions`.
4. **Customer Isolation**: Customers may read ONLY their own `customers`, `subscriptions`, `credit_reports`, `credit_accounts`, `report_analyses`, `disputes`, `customer_documents`, `payments`, `invoices`, `followups`, `support_tickets`, and `notifications` where `customerUid == request.auth.uid` (or `createdByUid == request.auth.uid`). Customers can NEVER read other customers' PII, credit reports, or internal notes.
5. **Admin-Only Financial Verification & Settings**: Only verified Admins (or active Employees in permitted operational workflows) can verify payments, issue GST invoices, approve refunds, verify partner KYC, approve/pay partner commissions, create employees, or modify `system_settings` and `service_packages`.
6. **Immutable Audit Trail**: `audit_logs` are append-only (`allow update, delete: if false`) and readable strictly by verified Admins.
7. **Temporal Integrity & Anti-Update-Gap**: Every `create` validates `incoming().createdAt == request.time && incoming().updatedAt == request.time` with `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` uses `isValid[Entity](incoming())`, enforces `incoming().updatedAt == request.time`, keeps `createdAt` and owner IDs immutable, and uses `affectedKeys().hasOnly(...)`.
8. **Terminal State Locking**: Verified payments (`verificationStatus == 'verified'`), paid commissions (`status == 'paid'`), and closed/completed tickets/disputes cannot be altered by non-admins.
9. **Path Variable & Payload Size Limits**: All document IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and every string/array field enforces strict `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Privilege Escalation on Signup**: Customer writes `/users/{uid}` with `role: "admin"`.
2. **Email Spoofing Admin Bypass**: Unverified Auth token (`email_verified: false`) matching `eshwaarraw@gmail.com` attempts write to `/admins/{uid}`.
3. **Partner Cross-Tenant Read**: Partner A (`partnerUid: "ptrA"`) attempts `get`/`list` on `/customers` belonging to Partner B (`partnerUid: "ptrB"`).
4. **Customer Cross-Tenant Credit Report Read**: Customer A attempts `get` on `/credit_reports/{reportB}` owned by Customer B.
5. **Suspended / Pending Partner Action**: Partner with `partnerStatus: "pending_approval"` attempts to create a customer in `/customers`.
6. **Partner Tampering Commission Amount**: Partner attempts `update` on `/partner_commissions/{id}` to raise `commissionAmount` or set `status: "paid"`.
7. **Shadow Ghost Field Injection**: Signed-in user attempts `create` or `update` on `/customer_documents/{id}` including unlisted field `isBypassed: true`.
8. **Timestamp Forgery**: Client submits `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Immutable Owner Overwrite**: Customer updates `/support_tickets/{id}` attempting to change `createdByUid` or `createdAt`.
10. **Terminal State Mutation**: Non-admin attempts to update `/payments/{id}` after `verificationStatus == 'verified'`.
11. **Path ID Poisoning**: Request uses malformed/oversized doc ID `../etc/passwd` or >128 char string.
12. **Audit Log Tampering**: Staff or user attempts `update` or `delete` on `/audit_logs/{id}` to erase activity trace.
