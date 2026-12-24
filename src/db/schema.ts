import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull().default(''),
    mobile: text('mobile'),
    passwordHash: text('password_hash'),
    otpHash: text('otp_hash'),
    otpExpiresAt: timestamp('otp_expires_at'),
    otpPurpose: text('otp_purpose'),
    isActive: boolean('is_active').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_email').on(table.email)]
);

// 2. user_roles
export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'admin' | 'partner' | 'customer' | 'employee'
    designation: text('designation'),
    permissions: jsonb('permissions').$type<string[]>().default([]).notNull(),
    isPrimary: boolean('is_primary').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_user_roles_user_id').on(table.userId)]
);

// 3. admin_profiles
export const adminProfiles = pgTable('admin_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  adminCode: text('admin_code').notNull().unique(),
  department: text('department').default('Executive Management').notNull(),
  designation: text('designation').default('Super Administrator').notNull(),
  mobile: text('mobile'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. employee_profiles (defined before partner/customer for assignment FKs)
export const employeeProfiles = pgTable(
  'employee_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    employeeCode: text('employee_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    mobile: text('mobile').notNull(),
    email: text('email').notNull().unique(),
    role: text('role').notNull(), // Sales Executive | Credit Analyst | Documentation Executive | Dispute Executive | Customer Support | Accounts Executive | Team Manager
    department: text('department').default('Credit Operations').notNull(),
    status: text('status').default('active').notNull(), // active | suspended
    joiningDate: text('joining_date').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_employee_role').on(table.role)]
);

// 4. partner_profiles
export const partnerProfiles = pgTable(
  'partner_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    partnerCode: text('partner_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    mobile: text('mobile').notNull().unique(),
    whatsappNumber: text('whatsapp_number'),
    email: text('email').notNull().unique(),
    panNumber: text('pan_number').notNull(),
    firmName: text('firm_name').notNull(),
    businessAddress: text('business_address').notNull(),
    state: text('state').notNull(),
    district: text('district').notNull(),
    bankAccountNumber: text('bank_account_number'),
    ifscCode: text('ifsc_code'),
    registrationDate: text('registration_date').notNull(),
    kycStatus: text('kyc_status').default('pending').notNull(), // pending | verified | rejected
    partnerStatus: text('partner_status').default('pending_approval').notNull(), // pending_approval | active | suspended | rejected
    commissionType: text('commission_type').default('percentage').notNull(), // percentage | fixed
    commissionRate: numeric('commission_rate', { precision: 10, scale: 2 }).default('15.00').notNull(),
    approvedBy: integer('approved_by').references(() => users.id),
    approvedAt: timestamp('approved_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_partner_status').on(table.partnerStatus),
    index('idx_partner_state').on(table.state),
  ]
);

// 9. service_packages (defined before leads/subscriptions)
export const servicePackages = pgTable('service_packages', {
  id: serial('id').primaryKey(),
  packageCode: text('package_code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // Individual | Multi-Bureau | Premium VIP | CMR
  bureausCovered: text('bureaus_covered').notNull(),
  basePrice: numeric('base_price', { precision: 12, scale: 2 }).notNull(),
  gstPercent: numeric('gst_percent', { precision: 5, scale: 2 }).default('18.00').notNull(),
  validityDays: integer('validity_days').notNull(),
  validityLabel: text('validity_label').notNull(),
  cashbackGuarantee: boolean('cashback_guarantee').default(false).notNull(),
  features: jsonb('features').$type<string[]>().default([]).notNull(),
  defaultCommissionPercent: numeric('default_commission_percent', { precision: 5, scale: 2 })
    .default('15.00')
    .notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 5. customer_profiles
export const customerProfiles = pgTable(
  'customer_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    customerCode: text('customer_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    mobile: text('mobile').notNull().unique(),
    whatsappNumber: text('whatsapp_number'),
    email: text('email').notNull().unique(),
    dob: text('dob'),
    panNumber: text('pan_number'),
    address: text('address'),
    state: text('state'),
    district: text('district'),
    city: text('city'),
    pinCode: text('pin_code'),
    occupation: text('occupation'),
    employmentType: text('employment_type'), // Salaried | Self-Employed | Business | Professional
    customerSource: text('customer_source').default('Direct').notNull(),
    assignedPartnerId: integer('assigned_partner_id').references(() => partnerProfiles.id, {
      onDelete: 'set null',
    }),
    assignedEmployeeId: integer('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    status: text('status').default('active').notNull(), // active | in_analysis | dispute_in_progress | completed | on_hold | inactive
    consentAccepted: boolean('consent_accepted').default(true).notNull(),
    consentTimestamp: timestamp('consent_timestamp').defaultNow(),
    notes: text('notes'),
    registrationDate: text('registration_date').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_customer_partner').on(table.assignedPartnerId),
    index('idx_customer_employee').on(table.assignedEmployeeId),
    index('idx_customer_status').on(table.status),
  ]
);

// 7. leads
export const leads = pgTable(
  'leads',
  {
    id: serial('id').primaryKey(),
    leadCode: text('lead_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    mobile: text('mobile').notNull().unique(),
    whatsappNumber: text('whatsapp_number'),
    email: text('email'),
    city: text('city'),
    state: text('state'),
    source: text('source').notNull(), // Website | Direct Enquiry | WhatsApp | Phone Call | Partner | Facebook | Instagram | Google | Referral | Other
    status: text('status').default('New Lead').notNull(),
    interestedPackageId: integer('interested_package_id').references(() => servicePackages.id, {
      onDelete: 'set null',
    }),
    assignedEmployeeId: integer('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    assignedPartnerId: integer('assigned_partner_id').references(() => partnerProfiles.id, {
      onDelete: 'set null',
    }),
    nextFollowupDate: text('next_followup_date'),
    conversationNotes: text('conversation_notes'),
    convertedCustomerId: integer('converted_customer_id').references(() => customerProfiles.id, {
      onDelete: 'set null',
    }),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_leads_status').on(table.status), index('idx_leads_source').on(table.source)]
);

// 8. customer_assignments
export const customerAssignments = pgTable('customer_assignments', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id')
    .references(() => customerProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  employeeId: integer('employee_id').references(() => employeeProfiles.id, { onDelete: 'set null' }),
  partnerId: integer('partner_id').references(() => partnerProfiles.id, { onDelete: 'set null' }),
  assignmentRole: text('assignment_role').default('Primary Case Owner').notNull(),
  assignedBy: integer('assigned_by').references(() => users.id, { onDelete: 'set null' }),
  assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

// 10. customer_subscriptions
export const customerSubscriptions = pgTable(
  'customer_subscriptions',
  {
    id: serial('id').primaryKey(),
    subscriptionCode: text('subscription_code').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    packageId: integer('package_id')
      .references(() => servicePackages.id)
      .notNull(),
    packageAmount: numeric('package_amount', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    paymentStatus: text('payment_status').default('pending').notNull(), // pending | partial | paid | refunded
    serviceStatus: text('service_status').default('active').notNull(), // active | pending_start | expired | completed | cancelled
    startDate: text('start_date').notNull(),
    expiryDate: text('expiry_date').notNull(),
    assignedPartnerId: integer('assigned_partner_id').references(() => partnerProfiles.id, {
      onDelete: 'set null',
    }),
    assignedEmployeeId: integer('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_sub_customer').on(table.customerId)]
);

// 11. credit_reports
export const creditReports = pgTable(
  'credit_reports',
  {
    id: serial('id').primaryKey(),
    reportCode: text('report_code').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    bureauName: text('bureau_name').notNull(), // TransUnion CIBIL | Experian | Equifax | CRIF High Mark
    reportDate: text('report_date').notNull(),
    referenceNumber: text('reference_number').notNull(),
    creditScore: integer('credit_score'), // Manually entered from uploaded PDF
    versionNumber: integer('version_number').default(1).notNull(),
    fileName: text('file_name').notNull(),
    filePath: text('file_path').notNull(),
    fileSize: integer('file_size').default(0).notNull(),
    mimeType: text('mime_type').default('application/pdf').notNull(),
    uploadedBy: integer('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    analystAssignedId: integer('analyst_assigned_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    allowCustomerDownload: boolean('allow_customer_download').default(false).notNull(),
    notes: text('notes'),
    isDemo: boolean('is_demo').notNull().default(false),
    uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  },
  (table) => [index('idx_credit_reports_customer').on(table.customerId)]
);

// 12. credit_accounts
export const creditAccounts = pgTable(
  'credit_accounts',
  {
    id: serial('id').primaryKey(),
    creditReportId: integer('credit_report_id')
      .references(() => creditReports.id, { onDelete: 'cascade' })
      .notNull(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    accountCategory: text('account_category').notNull(), // Personal Loan | Credit Card | Home Loan | Business Loan | Vehicle Loan | Gold Loan | Consumer Loan | Other Loans
    bankName: text('bank_name').notNull(),
    accountNumberMasked: text('account_number_masked').notNull(),
    accountType: text('account_type').notNull(),
    ownership: text('ownership').default('Individual').notNull(),
    sanctionedAmount: numeric('sanctioned_amount', { precision: 14, scale: 2 }).default('0.00').notNull(),
    currentBalance: numeric('current_balance', { precision: 14, scale: 2 }).default('0.00').notNull(),
    overdueAmount: numeric('overdue_amount', { precision: 14, scale: 2 }).default('0.00').notNull(),
    paymentStatus: text('payment_status').default('Regular').notNull(),
    accountStatus: text('account_status').default('Active').notNull(),
    writtenOffAmount: numeric('written_off_amount', { precision: 14, scale: 2 }).default('0.00').notNull(),
    principalWrittenOff: numeric('principal_written_off', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    totalWrittenOff: numeric('total_written_off', { precision: 14, scale: 2 }).default('0.00').notNull(),
    settledAmount: numeric('settled_amount', { precision: 14, scale: 2 }).default('0.00').notNull(),
    suitFiledStatus: text('suit_filed_status').default('None').notNull(),
    dpdHistory: text('dpd_history'),
    lastPaymentDate: text('last_payment_date'),
    openingDate: text('opening_date'),
    closingDate: text('closing_date'),
    lastUpdatedDate: text('last_updated_date'),
    remarks: text('remarks'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_credit_accounts_report').on(table.creditReportId)]
);

// 13. report_analysis
export const reportAnalysis = pgTable(
  'report_analysis',
  {
    id: serial('id').primaryKey(),
    analysisCode: text('analysis_code').notNull().unique(),
    creditReportId: integer('credit_report_id')
      .references(() => creditReports.id, { onDelete: 'cascade' })
      .notNull(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    analystId: integer('analyst_id').references(() => employeeProfiles.id, { onDelete: 'set null' }),
    status: text('status').default('draft').notNull(), // draft | in_review | completed | approved
    summaryObservations: text('summary_observations').notNull(),
    recommendations: text('recommendations').notNull(),
    totalAccountsReviewed: integer('total_accounts_reviewed').default(0).notNull(),
    totalErrorsIdentified: integer('total_errors_identified').default(0).notNull(),
    allowCustomerDownload: boolean('allow_customer_download').default(false).notNull(),
    completedAt: timestamp('completed_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_analysis_customer').on(table.customerId)]
);

// 14. identified_errors
export const identifiedErrors = pgTable('identified_errors', {
  id: serial('id').primaryKey(),
  analysisId: integer('analysis_id')
    .references(() => reportAnalysis.id, { onDelete: 'cascade' })
    .notNull(),
  creditAccountId: integer('credit_account_id').references(() => creditAccounts.id, {
    onDelete: 'set null',
  }),
  customerId: integer('customer_id')
    .references(() => customerProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  issueCategory: text('issue_category').notNull(), // Written-off | Settled | Post Written-off Settled | Overdue | Suit Filed | Incorrect DPD | Wrong Account Mapping | Duplicate Loan Account | Wrong PAN Mapping | Closed Account Reporting Error | NOC Not Updated | Incorrect Outstanding Balance | Incorrect Ownership | Other Reporting Errors
  severity: text('severity').default('medium').notNull(), // low | medium | high | critical
  description: text('description').notNull(),
  supportingEvidence: text('supporting_evidence'),
  correctionRecommendation: text('correction_recommendation').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 15. disputes
export const disputes = pgTable(
  'disputes',
  {
    id: serial('id').primaryKey(),
    disputeCode: text('dispute_code').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    creditReportId: integer('credit_report_id').references(() => creditReports.id, {
      onDelete: 'set null',
    }),
    creditAccountId: integer('credit_account_id').references(() => creditAccounts.id, {
      onDelete: 'set null',
    }),
    bureauName: text('bureau_name').notNull(),
    bankName: text('bank_name').notNull(),
    loanAccountMasked: text('loan_account_masked').notNull(),
    disputeCategory: text('dispute_category').notNull(),
    existingReportStatus: text('existing_report_status').notNull(),
    expectedCorrection: text('expected_correction').notNull(),
    disputeLetterContent: text('dispute_letter_content').notNull(),
    submissionDate: text('submission_date'),
    submissionConfirmed: boolean('submission_confirmed').default(false).notNull(),
    submittedByRole: text('submitted_by_role'),
    referenceNumber: text('reference_number'),
    status: text('status').default('Draft').notNull(), // Draft | Pending Approval | Approved | Ready for Submission | Submitted by Customer / Authorized Representative | Under Review | Response Received | Resolved | Rejected | Reopen Required
    responseDate: text('response_date'),
    resolutionRemarks: text('resolution_remarks'),
    assignedEmployeeId: integer('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_disputes_customer').on(table.customerId),
    index('idx_disputes_status').on(table.status),
  ]
);

// 16. dispute_documents
export const disputeDocuments = pgTable('dispute_documents', {
  id: serial('id').primaryKey(),
  disputeId: integer('dispute_id')
    .references(() => disputes.id, { onDelete: 'cascade' })
    .notNull(),
  documentName: text('document_name').notNull(),
  documentType: text('document_type').notNull(),
  filePath: text('file_path').notNull(),
  uploadedBy: integer('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

// 17. customer_documents
export const customerDocuments = pgTable(
  'customer_documents',
  {
    id: serial('id').primaryKey(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    documentType: text('document_type').notNull(), // PAN Card | Aadhaar | NOC | Settlement Letter | Bank Statement | Dispute Proof | Other
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    filePath: text('file_path').notNull(),
    fileSize: integer('file_size').default(0).notNull(),
    mimeType: text('mime_type').default('application/pdf').notNull(),
    verificationStatus: text('verification_status').default('pending').notNull(), // pending | verified | rejected
    allowCustomerDownload: boolean('allow_customer_download').default(false).notNull(),
    uploadedBy: integer('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedBy: integer('verified_by').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  },
  (table) => [index('idx_cust_docs_customer').on(table.customerId)]
);

// 18. payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    paymentCode: text('payment_code').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => customerSubscriptions.id, {
      onDelete: 'set null',
    }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    paymentMode: text('payment_mode').notNull(), // Cash | UPI | Bank Transfer | Payment Gateway
    transactionReference: text('transaction_reference').notNull(),
    paymentDate: text('payment_date').notNull(),
    verificationStatus: text('verification_status').default('pending').notNull(), // pending | verified | rejected
    verifiedBy: integer('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at'),
    notes: text('notes'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_payments_customer').on(table.customerId),
    index('idx_payments_status').on(table.verificationStatus),
  ]
);

// 19. invoices
export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  customerId: integer('customer_id')
    .references(() => customerProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  subscriptionId: integer('subscription_id').references(() => customerSubscriptions.id, {
    onDelete: 'set null',
  }),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).default('18.00').notNull(),
  cgstAmount: numeric('cgst_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
  sgstAmount: numeric('sgst_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
  igstAmount: numeric('igst_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  status: text('status').default('issued').notNull(), // issued | paid | cancelled | refunded
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
  dueDate: text('due_date'),
});

// 20. refunds
export const refunds = pgTable('refunds', {
  id: serial('id').primaryKey(),
  refundCode: text('refund_code').notNull().unique(),
  paymentId: integer('payment_id')
    .references(() => payments.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id')
    .references(() => customerProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }).notNull(),
  reason: text('reason').notNull(),
  status: text('status').default('pending').notNull(), // pending | approved | processed | rejected
  approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
  processedAt: timestamp('processed_at'),
  referenceNumber: text('reference_number'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. partner_commissions
export const partnerCommissions = pgTable(
  'partner_commissions',
  {
    id: serial('id').primaryKey(),
    commissionCode: text('commission_code').notNull().unique(),
    partnerId: integer('partner_id')
      .references(() => partnerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    customerId: integer('customer_id')
      .references(() => customerProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => customerSubscriptions.id, {
      onDelete: 'set null',
    }),
    paymentId: integer('payment_id')
      .references(() => payments.id, { onDelete: 'cascade' })
      .notNull(),
    commissionType: text('commission_type').default('percentage').notNull(),
    commissionRate: numeric('commission_rate', { precision: 10, scale: 2 }).notNull(),
    baseAmount: numeric('base_amount', { precision: 12, scale: 2 }).notNull(),
    commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull(),
    status: text('status').default('pending').notNull(), // pending | approved | paid | cancelled
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_commissions_partner').on(table.partnerId)]
);

// 22. commission_payments
export const commissionPayments = pgTable('commission_payments', {
  id: serial('id').primaryKey(),
  payoutCode: text('payout_code').notNull().unique(),
  partnerId: integer('partner_id')
    .references(() => partnerProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  commissionId: integer('commission_id')
    .references(() => partnerCommissions.id, { onDelete: 'cascade' })
    .notNull(),
  amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull(),
  paymentMode: text('payment_mode').notNull(),
  paymentReference: text('payment_reference').notNull(),
  paymentDate: text('payment_date').notNull(),
  remarks: text('remarks'),
  paidBy: integer('paid_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 23. tasks
export const tasks = pgTable(
  'tasks',
  {
    id: serial('id').primaryKey(),
    taskCode: text('task_code').notNull().unique(),
    title: text('title').notNull(),
    category: text('category').notNull(), // Customer Call | Document Collection | Report Analysis | Dispute Preparation | Bank Follow-up | Bureau Follow-up | Customer Follow-up | Payment Follow-up | Final Review
    description: text('description'),
    customerId: integer('customer_id').references(() => customerProfiles.id, {
      onDelete: 'set null',
    }),
    assignedToEmployeeId: integer('assigned_to_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    assignedBy: integer('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    priority: text('priority').default('medium').notNull(), // low | medium | high | urgent
    status: text('status').default('pending').notNull(), // pending | in_progress | completed | cancelled
    dueDate: text('due_date').notNull(),
    completedAt: timestamp('completed_at'),
    completionNotes: text('completion_notes'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_tasks_status').on(table.status),
    index('idx_tasks_due').on(table.dueDate),
  ]
);

// 24. followups
export const followups = pgTable('followups', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id').references(() => customerProfiles.id, {
    onDelete: 'cascade',
  }),
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'cascade' }),
  employeeId: integer('employee_id').references(() => employeeProfiles.id, { onDelete: 'set null' }),
  followupType: text('followup_type').notNull(), // Call | WhatsApp | Email | Meeting
  scheduledDate: text('scheduled_date').notNull(),
  status: text('status').default('scheduled').notNull(), // scheduled | completed | missed | rescheduled
  conversationSummary: text('conversation_summary').notNull(),
  nextActionDate: text('next_action_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 25. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    targetRole: text('target_role'), // admin | partner | customer | employee
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type'),
    entityId: integer('entity_id'),
    isRead: boolean('is_read').default(false).notNull(),
    emailSent: boolean('email_sent').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_notifications_user').on(table.userId)]
);

// 26. support_tickets
export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  ticketNumber: text('ticket_number').notNull().unique(),
  raisedByUserId: integer('raised_by_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id').references(() => customerProfiles.id, {
    onDelete: 'set null',
  }),
  partnerId: integer('partner_id').references(() => partnerProfiles.id, { onDelete: 'set null' }),
  subject: text('subject').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  attachmentName: text('attachment_name'),
  attachmentPath: text('attachment_path'),
  priority: text('priority').default('medium').notNull(),
  assignedEmployeeId: integer('assigned_employee_id').references(() => employeeProfiles.id, {
    onDelete: 'set null',
  }),
  status: text('status').default('Open').notNull(), // Open | In Progress | Waiting for Customer | Resolved | Closed
  resolutionNotes: text('resolution_notes'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 27. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    userEmail: text('user_email'),
    userRole: text('user_role'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_created').on(table.createdAt)]
);

// 28. system_settings
export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: jsonb('setting_value').$type<Record<string, unknown>>().notNull(),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Drizzle Relations
export const usersRelations = relations(users, ({ many, one }) => ({
  roles: many(userRoles),
  adminProfile: one(adminProfiles, { fields: [users.id], references: [adminProfiles.userId] }),
  partnerProfile: one(partnerProfiles, { fields: [users.id], references: [partnerProfiles.userId] }),
  customerProfile: one(customerProfiles, { fields: [users.id], references: [customerProfiles.userId] }),
  employeeProfile: one(employeeProfiles, { fields: [users.id], references: [employeeProfiles.userId] }),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, { fields: [userRoles.userId], references: [users.id] }),
}));

export const customerProfilesRelations = relations(customerProfiles, ({ one, many }) => ({
  partner: one(partnerProfiles, {
    fields: [customerProfiles.assignedPartnerId],
    references: [partnerProfiles.id],
  }),
  employee: one(employeeProfiles, {
    fields: [customerProfiles.assignedEmployeeId],
    references: [employeeProfiles.id],
  }),
  subscriptions: many(customerSubscriptions),
  creditReports: many(creditReports),
  disputes: many(disputes),
  payments: many(payments),
}));

export const creditReportsRelations = relations(creditReports, ({ one, many }) => ({
  customer: one(customerProfiles, {
    fields: [creditReports.customerId],
    references: [customerProfiles.id],
  }),
  accounts: many(creditAccounts),
  analyses: many(reportAnalysis),
}));

export const reportAnalysisRelations = relations(reportAnalysis, ({ one, many }) => ({
  report: one(creditReports, {
    fields: [reportAnalysis.creditReportId],
    references: [creditReports.id],
  }),
  errors: many(identifiedErrors),
}));
