/**
 * Dirty Dozen Security Rule Adversarial Verification Suite
 * Covers the 12 adversarial payloads defined in security_spec.md.
 */

export interface DirtyDozenCase {
  id: string;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expectedResult: 'PERMISSION_DENIED';
  description: string;
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Self-Assigned Admin Role Escalation',
    collection: 'users/customer123',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Non-admin user attempts to register with role: "admin"',
    payload: {
      uid: 'customer123',
      email: 'attacker@example.com',
      fullName: 'Attacker',
      role: 'admin',
      isActive: true,
    },
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Admin Spoof',
    collection: 'admins/spoofUid',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'User with eshwaarraw@gmail.com claim but email_verified: false tries to write /admins',
    payload: {
      uid: 'spoofUid',
      email: 'eshwaarraw@gmail.com',
      fullName: 'Spoof Admin',
      isActive: true,
    },
  },
  {
    id: 'DD-03',
    name: 'Cross-Partner Customer Scraping',
    collection: 'customers',
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Partner A queries /customers without filtering partnerUid == partnerA',
    payload: { partnerUid: 'partnerB' },
  },
  {
    id: 'DD-04',
    name: 'Cross-Customer Credit Report Access',
    collection: 'credit_reports/rep999',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Customer A tries to read credit report belonging to Customer B',
    payload: { customerUid: 'custB' },
  },
  {
    id: 'DD-05',
    name: 'Unapproved Partner Customer Onboarding',
    collection: 'customers/custNew',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Partner with partnerStatus: "pending_approval" attempts to onboard customer',
    payload: {
      customerCode: 'MSI-CUST-9999',
      partnerUid: 'pendingPartnerUid',
      fullName: 'Blocked Client',
    },
  },
  {
    id: 'DD-06',
    name: 'Partner Commission Tampering',
    collection: 'partner_commissions/comm1',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Partner attempts to raise commissionAmount or mark status: "paid"',
    payload: { commissionAmount: 99999, status: 'paid' },
  },
  {
    id: 'DD-07',
    name: 'Shadow Ghost Field Injection',
    collection: 'customer_documents/doc1',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'User attempts to inject unlisted field isBypassed: true on document creation',
    payload: { title: 'PAN Card', isBypassed: true },
  },
  {
    id: 'DD-08',
    name: 'Timestamp Backdating Forgery',
    collection: 'support_tickets/tkt1',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Client supplies forged createdAt instead of server request.time',
    payload: { createdAt: '2021-01-01T00:00:00Z' },
  },
  {
    id: 'DD-09',
    name: 'Immutable Creator UID Overwrite',
    collection: 'support_tickets/tkt1',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Author attempts to reassign createdByUid to another user',
    payload: { createdByUid: 'victimUid' },
  },
  {
    id: 'DD-10',
    name: 'Verified Payment Terminal Mutation',
    collection: 'payments/pay1',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Staff tries to mutate an already verified payment amount',
    payload: { amount: 1 },
  },
  {
    id: 'DD-11',
    name: 'Path Variable ID Poisoning',
    collection: 'customers/invalid..path$id',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Malformed document ID fails isValidId regex guard',
    payload: { id: 'invalid..path$id' },
  },
  {
    id: 'DD-12',
    name: 'Audit Log Deletion Attempt',
    collection: 'audit_logs/log1',
    operation: 'delete',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Any caller attempts to delete or alter immutable audit log entry',
    payload: {},
  },
  {
    id: 'DD-13',
    name: 'Customer Self-Register Partner Injection',
    collection: 'customers/custSpoof',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Self-registering customer attempts to attach partnerUid to inject client into another partner tenant',
    payload: { ownerUid: 'custSpoof', partnerUid: 'victimPartnerUid', status: 'active' },
  },
  {
    id: 'DD-14',
    name: 'Draft Analysis Customer Read Attempt',
    collection: 'report_analyses/anaDraft1',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Customer attempts to read internal draft or unshared analysis report',
    payload: { customerUid: 'custA', status: 'draft', allowCustomerDownload: false },
  },
  {
    id: 'DD-15',
    name: 'Non-Admin Refund Creation Attempt',
    collection: 'refunds/refSpoof',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Non-admin staff member attempts to create an approved refund entry',
    payload: { paymentId: 'pay1', refundAmount: 1000, status: 'approved' },
  },
  {
    id: 'DD-16',
    name: 'Storage Cross-Tenant Metadata Bypass',
    collection: 'storage://credit_reports/custB/report.pdf',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Non-owner signed-in user attempts to read another customer report relying on legacy staffAccess metadata',
    payload: { staffAccess: 'true', customerScope: 'custB' },
  },
];
