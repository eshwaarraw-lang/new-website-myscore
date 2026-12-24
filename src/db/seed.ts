import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  creditAccounts,
  creditReports,
  customerDocuments,
  customerProfiles,
  customerSubscriptions,
  disputes,
  employeeProfiles,
  followups,
  identifiedErrors,
  invoices,
  leads,
  notifications,
  partnerCommissions,
  partnerProfiles,
  payments,
  reportAnalysis,
  servicePackages,
  supportTickets,
  systemSettings,
  tasks,
  userRoles,
  users,
} from './schema.ts';
import { hashPassword } from '../lib/security.ts';

let baseSeedPromise: Promise<void> | null = null;

export const OFFICIAL_PACKAGES = [
  {
    packageCode: 'PKG-001',
    name: 'Plan 1 — Single Report Advisory',
    category: 'Individual',
    bureausCovered: 'Single Bureau (CIBIL / Experian / CRIF / Equifax)',
    basePrice: '1499.00',
    gstPercent: '18.00',
    validityDays: 30,
    validityLabel: 'Single Report',
    cashbackGuarantee: false,
    defaultCommissionPercent: '12.00',
    features: [
      'CIBIL / Experian / CRIF High Mark / Equifax Reports',
      'Analysis Credit Report (All Bureaus)',
      'Credit Education & Guidance',
    ],
  },
  {
    packageCode: 'PKG-002',
    name: 'Plan 2 — 3 Months Single Bureau',
    category: 'Individual',
    bureausCovered: 'Single Bureau',
    basePrice: '3800.00',
    gstPercent: '18.00',
    validityDays: 90,
    validityLabel: '3 Months (Single Bureau)',
    cashbackGuarantee: false,
    defaultCommissionPercent: '15.00',
    features: [
      'Monthly One Time Credit Report',
      'One Time Analysis Report',
      'Errors Identify & Correction',
      'Dispute Assistance',
      'Score Boost Tips',
      'Credit Mixing & Simulation',
      'Call / WhatsApp / Email Support',
    ],
  },
  {
    packageCode: 'PKG-003',
    name: 'Plan 3 — 6 Months Single Bureau',
    category: 'Individual',
    bureausCovered: 'Single Bureau',
    basePrice: '5555.00',
    gstPercent: '18.00',
    validityDays: 180,
    validityLabel: '6 Months (Single Bureau)',
    cashbackGuarantee: false,
    defaultCommissionPercent: '15.00',
    features: [
      'Monthly One Time Credit Report',
      'One Time Analysis Report',
      'Errors Identify',
      'Dispute Assistance',
      'Score Boost Tips',
      'Credit Mixing & Simulation',
      'Call / WhatsApp / Email Support',
      'Fast-Track Processing',
      'High Value Loan Assistance',
    ],
  },
  {
    packageCode: 'PKG-004',
    name: 'Plan 4 — Multi-Bureau (Any Two Bureaus)',
    category: 'Multi-Bureau',
    bureausCovered: 'Any Two Bureaus',
    basePrice: '7777.00',
    gstPercent: '18.00',
    validityDays: 90,
    validityLabel: '3 Months (Any Two Bureaus)',
    cashbackGuarantee: true,
    defaultCommissionPercent: '18.00',
    features: [
      'Monthly Credit Report (2 Bureaus)',
      'One Time Analysis Report',
      'Written-Off / Settled Account Identify',
      'Current Balance / Overdue Discrepancies',
      'Multiple Accounts / Duplicate Reporting',
      'Personal Info Mismatches Corrections',
      'Dispute Assistance & Score Boost Tips',
      'Credit Mixing & Simulation',
      'High Value Loan Assistance',
      'Call / WhatsApp / Email Support',
      '100% Cash Back Guarantee',
    ],
  },
  {
    packageCode: 'PKG-005',
    name: 'Plan 5 — Multi-Bureau (All 4 Bureaus)',
    category: 'Multi-Bureau',
    bureausCovered: 'All 4 Bureaus (CIBIL, CRIF, Experian, Equifax)',
    basePrice: '8888.00',
    gstPercent: '18.00',
    validityDays: 90,
    validityLabel: '3 Months (All 4 Bureaus)',
    cashbackGuarantee: true,
    defaultCommissionPercent: '18.00',
    features: [
      'CIBIL / CRIF HighMark / Experian / Equifax',
      'Monthly Credit Report Each Bureau',
      'One Time Analysis Report',
      'Written-Off / Settled Account Identify',
      'Current Balance / Overdue Discrepancies',
      'Multiple Accounts / Duplicate Reporting',
      'Personal Info Mismatches Corrections',
      'Dispute Assistance & Score Boost Tips',
      'Credit Mixing & Simulation',
      'High Value Loan Assistance',
      'Call / WhatsApp / Email Support',
      '100% Guaranteed Cash Back',
    ],
  },
  {
    packageCode: 'PKG-006',
    name: 'Plan 6 — Annual VIP Unlimited (All Bureaus)',
    category: 'Premium VIP',
    bureausCovered: 'All 4 Bureaus (Unlimited)',
    basePrice: '19999.00',
    gstPercent: '18.00',
    validityDays: 365,
    validityLabel: '1 Year (All Bureaus)',
    cashbackGuarantee: true,
    defaultCommissionPercent: '20.00',
    features: [
      '24/7 Unlimited Assistance',
      'Unlimited Credit Reports Each Bureau',
      'Dedicated Credit Expert Assigned',
      'Written-Off & Suit Filed Solutions',
      'Current Balance / Overdue Discrepancies',
      'Multiple Accounts / Duplicate Reporting',
      'Personal Info Mismatches Corrections',
      'Unlimited Disputes Correction',
      'Fast-Track Processing & Nodal Escalation',
      'Legal Notice Drafting Support',
      'Priority Ombudsperson Escalation',
      'High Value Loan Assistance',
      '100% Guaranteed Cash Back',
    ],
  },
  {
    packageCode: 'PKG-007',
    name: 'Plan 7 — CMR Special (All Bureaus & CMR)',
    category: 'Premium VIP',
    bureausCovered: 'All Bureaus & Commercial Rank (TransUnion / CRIF)',
    basePrice: '25000.00',
    gstPercent: '18.00',
    validityDays: 365,
    validityLabel: '1 Year (All Bureaus & CMR)',
    cashbackGuarantee: true,
    defaultCommissionPercent: '20.00',
    features: [
      '24/7 Premium Priority Support',
      'Unlimited Credit (CIBIL) Reports',
      'Dedicated Credit Expert Support',
      'Written-Off & Suit Filed Solutions',
      'Current Balance / Overdue Discrepancies',
      'Multiple Accounts / Duplicate Reporting',
      'Personal Info Mismatches Corrections',
      'Unlimited Disputes Correction',
      'Fast-Track Processing',
      'Direct Bank Nodal Escalation',
      'Legal Notice Drafting Support',
      'High Value Loan Assistance',
      'Call / WhatsApp / Email Support',
      '100% Guaranteed Cash Back',
    ],
  },
  {
    packageCode: 'PKG-CMR-1',
    name: 'CMR Plan 1 — Commercial Rank Analysis',
    category: 'CMR',
    bureausCovered: 'Commercial Rank (CMR)',
    basePrice: '2000.00',
    gstPercent: '18.00',
    validityDays: 1,
    validityLabel: '1 Day',
    cashbackGuarantee: false,
    defaultCommissionPercent: '15.00',
    features: ['CMR Report & Comprehensive Analysis Report'],
  },
  {
    packageCode: 'PKG-CMR-2',
    name: 'CMR Plan 2 — 6 Months Hands-on CMR Assistance',
    category: 'CMR',
    bureausCovered: 'Commercial Rank (CMR)',
    basePrice: '19999.00',
    gstPercent: '18.00',
    validityDays: 180,
    validityLabel: '6 Months',
    cashbackGuarantee: true,
    defaultCommissionPercent: '20.00',
    features: [
      'CMR Report & Analysis Report every Month',
      'Complete Hands-on Assistance',
      '100% Cash Back Guarantee',
    ],
  },
];

export const DEFAULT_SYSTEM_SETTINGS: Record<string, Record<string, unknown>> = {
  company_profile: {
    companyName: 'MyscoreIndia Credit Solutions',
    tagline: 'Credit Advisory | Analysis | Education | Dispute Services',
    secondaryTagline: 'Your Financial Freedom Is Our Mission.',
    address: 'Flat No: 4/5, Raviteja Towers, Chinnabondilipuram, Srikakulam, Andhra Pradesh 532001',
    mobile: '8074806575',
    email: 'support@myscore.ind.in',
    website: 'https://myscore.ind.in',
    logoPath: '/assets/aistudio/MyscoreIndia_Enquiry_Form_Guide_e35607c8.png',
  },
  gst_config: {
    gstEnabled: true,
    defaultGstRate: 18,
    gstin: '37AABCM0000A1Z5',
    companyState: 'Andhra Pradesh',
    invoicePrefix: 'INV-MSI-',
  },
  prefixes: {
    customerPrefix: 'MSI-CUST-',
    partnerPrefix: 'MSI-PTR-',
    employeePrefix: 'MSI-EMP-',
    leadPrefix: 'MSI-LEAD-',
    disputePrefix: 'MSI-DSP-',
    ticketPrefix: 'MSI-TKT-',
  },
  commission_defaults: {
    defaultType: 'percentage',
    defaultRate: 15,
    calculateOnlyAfterVerification: true,
  },
  notifications: {
    inAppEnabled: true,
    emailNotificationsEnabled: true,
    whatsappEnabled: false,
    whatsappMode: 'Optional / Manual Click-to-Chat',
  },
  security: {
    sessionTimeoutMinutes: 480,
    maskPanInLists: true,
    maskAccountNumbers: true,
    dataRetentionYears: 7,
    requireCustomerConsent: true,
  },
};

export async function ensureBaseCatalogAndSettings(): Promise<void> {
  if (!baseSeedPromise) {
    baseSeedPromise = (async () => {
      try {
        const [pkgCount] = await db.select({ value: count() }).from(servicePackages);
        if ((pkgCount?.value ?? 0) === 0) {
          for (const pkg of OFFICIAL_PACKAGES) {
            await db
              .insert(servicePackages)
              .values(pkg)
              .onConflictDoNothing({ target: servicePackages.packageCode });
          }
        }

        for (const [key, val] of Object.entries(DEFAULT_SYSTEM_SETTINGS)) {
          await db
            .insert(systemSettings)
            .values({
              settingKey: key,
              settingValue: val,
            })
            .onConflictDoNothing({ target: systemSettings.settingKey });
        }
      } catch (err) {
        console.error('Base catalog/settings check error:', err);
        baseSeedPromise = null;
      }
    })();
  }
  return baseSeedPromise;
}

export async function loadDemoSandboxData(adminUserId: number): Promise<{ message: string }> {
  await ensureBaseCatalogAndSettings();

  const existingDemo = await db
    .select({ value: count() })
    .from(customerProfiles)
    .where(eq(customerProfiles.isDemo, true));

  if ((existingDemo[0]?.value ?? 0) > 0) {
    return { message: 'Demo sandbox records are already loaded.' };
  }

  const packages = await db.select().from(servicePackages);
  const pkgMap = new Map(packages.map((p) => [p.packageCode, p]));
  const plan5 = pkgMap.get('PKG-005') || packages[0];
  const plan6 = pkgMap.get('PKG-006') || packages[0];
  const plan3 = pkgMap.get('PKG-003') || packages[0];

  const today = new Date().toISOString().slice(0, 10);
  const demoPass = hashPassword('DemoPortal#2026');

  // Create Demo Employees
  const empSeeds = [
    {
      uid: 'demo-emp-analyst-1',
      email: 'ananya.analyst@myscore-demo.in',
      fullName: 'Ananya Rao',
      mobile: '9848011001',
      code: 'MSI-EMP-D01',
      role: 'Credit Analyst',
      department: 'Credit Analysis',
    },
    {
      uid: 'demo-emp-dispute-1',
      email: 'karthik.disputes@myscore-demo.in',
      fullName: 'Karthik Verma',
      mobile: '9848011002',
      code: 'MSI-EMP-D02',
      role: 'Dispute Executive',
      department: 'Dispute Resolution',
    },
    {
      uid: 'demo-emp-sales-1',
      email: 'priya.sales@myscore-demo.in',
      fullName: 'Priya Sharma',
      mobile: '9848011003',
      code: 'MSI-EMP-D03',
      role: 'Sales Executive',
      department: 'Advisory Sales',
    },
  ];

  const createdEmps: number[] = [];
  for (const e of empSeeds) {
    const [u] = await db
      .insert(users)
      .values({
        uid: e.uid,
        email: e.email,
        fullName: e.fullName,
        mobile: e.mobile,
        passwordHash: demoPass,
        isDemo: true,
      })
      .onConflictDoNothing({ target: users.email })
      .returning();
    if (u) {
      await db.insert(userRoles).values({
        userId: u.id,
        role: 'employee',
        designation: e.role,
        permissions: ['view_customers', 'manage_analysis', 'manage_disputes'],
      });
      const [ep] = await db
        .insert(employeeProfiles)
        .values({
          userId: u.id,
          employeeCode: e.code,
          fullName: e.fullName,
          mobile: e.mobile,
          email: e.email,
          role: e.role,
          department: e.department,
          status: 'active',
          joiningDate: '2025-06-01',
          isDemo: true,
        })
        .returning();
      createdEmps.push(ep.id);
    }
  }

  // Create Demo Partners
  const partnerSeeds = [
    {
      uid: 'demo-ptr-1',
      email: 'suresh.finserv@myscore-demo.in',
      fullName: 'Suresh Reddy',
      mobile: '9848022001',
      code: 'MSI-PTR-D01',
      firm: 'Sri Sai FinServ Associates',
      state: 'Andhra Pradesh',
      district: 'Visakhapatnam',
      pan: 'ABCDE1234F',
      status: 'active',
      kyc: 'verified',
    },
    {
      uid: 'demo-ptr-2',
      email: 'meera.capital@myscore-demo.in',
      fullName: 'Meera Deshmukh',
      mobile: '9848022002',
      code: 'MSI-PTR-D02',
      firm: 'Deccan Credit Advisory',
      state: 'Maharashtra',
      district: 'Pune',
      pan: 'FGHIJ5678K',
      status: 'pending_approval',
      kyc: 'pending',
    },
  ];

  const createdPartners: number[] = [];
  for (const p of partnerSeeds) {
    const [u] = await db
      .insert(users)
      .values({
        uid: p.uid,
        email: p.email,
        fullName: p.fullName,
        mobile: p.mobile,
        passwordHash: demoPass,
        isDemo: true,
      })
      .onConflictDoNothing({ target: users.email })
      .returning();
    if (u) {
      await db.insert(userRoles).values({
        userId: u.id,
        role: 'partner',
        designation: 'Channel Partner',
        permissions: ['partner_portal'],
      });
      const [pp] = await db
        .insert(partnerProfiles)
        .values({
          userId: u.id,
          partnerCode: p.code,
          fullName: p.fullName,
          mobile: p.mobile,
          whatsappNumber: p.mobile,
          email: p.email,
          panNumber: p.pan,
          firmName: p.firm,
          businessAddress: 'MG Road Commercial Complex',
          state: p.state,
          district: p.district,
          bankAccountNumber: '390100293841',
          ifscCode: 'SBIN0001234',
          registrationDate: '2026-01-15',
          kycStatus: p.kyc,
          partnerStatus: p.status,
          commissionType: 'percentage',
          commissionRate: '18.00',
          approvedBy: p.status === 'active' ? adminUserId : null,
          approvedAt: p.status === 'active' ? new Date() : null,
          isDemo: true,
        })
        .returning();
      createdPartners.push(pp.id);
    }
  }

  // Create Demo Customers
  const custSeeds = [
    {
      uid: 'demo-cust-1',
      email: 'rajesh.kumar@myscore-demo.in',
      fullName: 'Rajesh Kumar Naidu',
      mobile: '9848033001',
      code: 'MSI-CUST-D01',
      pan: 'BNZPM2501F',
      city: 'Srikakulam',
      state: 'Andhra Pradesh',
      occupation: 'Civil Contractor',
      employmentType: 'Self-Employed',
      status: 'dispute_in_progress',
      pkg: plan6,
      partnerIdx: 0,
      empIdx: 0,
    },
    {
      uid: 'demo-cust-2',
      email: 'lakshmi.devi@myscore-demo.in',
      fullName: 'Lakshmi Narayana',
      mobile: '9848033002',
      code: 'MSI-CUST-D02',
      pan: 'CKLPM4412Q',
      city: 'Hyderabad',
      state: 'Telangana',
      occupation: 'Software Architect',
      employmentType: 'Salaried',
      status: 'in_analysis',
      pkg: plan5,
      partnerIdx: 0,
      empIdx: 1,
    },
    {
      uid: 'demo-cust-3',
      email: 'arjun.mehta@myscore-demo.in',
      fullName: 'Arjun Mehta',
      mobile: '9848033003',
      code: 'MSI-CUST-D03',
      pan: 'DJKPM8819R',
      city: 'Bengaluru',
      state: 'Karnataka',
      occupation: 'Retail Business Owner',
      employmentType: 'Business',
      status: 'completed',
      pkg: plan3,
      partnerIdx: null,
      empIdx: 2,
    },
  ];

  const createdCustomers: number[] = [];
  for (const c of custSeeds) {
    const [u] = await db
      .insert(users)
      .values({
        uid: c.uid,
        email: c.email,
        fullName: c.fullName,
        mobile: c.mobile,
        passwordHash: demoPass,
        isDemo: true,
      })
      .onConflictDoNothing({ target: users.email })
      .returning();
    if (u) {
      await db.insert(userRoles).values({
        userId: u.id,
        role: 'customer',
        designation: 'Client',
        permissions: ['customer_portal'],
      });
      const partnerId = c.partnerIdx !== null ? createdPartners[c.partnerIdx] ?? null : null;
      const empId = createdEmps[c.empIdx] ?? null;
      const [cp] = await db
        .insert(customerProfiles)
        .values({
          userId: u.id,
          customerCode: c.code,
          fullName: c.fullName,
          mobile: c.mobile,
          whatsappNumber: c.mobile,
          email: c.email,
          dob: '1988-05-14',
          panNumber: c.pan,
          address: '45 Main Road, Near Collectorate',
          state: c.state,
          district: c.city,
          city: c.city,
          pinCode: '532001',
          occupation: c.occupation,
          employmentType: c.employmentType,
          customerSource: partnerId ? 'Partner' : 'Website',
          assignedPartnerId: partnerId,
          assignedEmployeeId: empId,
          status: c.status,
          consentAccepted: true,
          notes: 'Demo client record loaded for UAT workflow verification.',
          registrationDate: '2026-10-12',
          isDemo: true,
        })
        .returning();
      createdCustomers.push(cp.id);

      // Subscription + Payment + Invoice + Commission
      const baseAmt = Number(c.pkg.basePrice);
      const gstAmt = Math.round(baseAmt * 0.18 * 100) / 100;
      const totalAmt = baseAmt + gstAmt;
      const [sub] = await db
        .insert(customerSubscriptions)
        .values({
          subscriptionCode: `SUB-${c.code}`,
          customerId: cp.id,
          packageId: c.pkg.id,
          packageAmount: baseAmt.toFixed(2),
          discountAmount: '0.00',
          gstAmount: gstAmt.toFixed(2),
          totalAmount: totalAmt.toFixed(2),
          paymentStatus: c.status === 'in_analysis' ? 'pending' : 'paid',
          serviceStatus: c.status === 'completed' ? 'completed' : 'active',
          startDate: '2026-10-15',
          expiryDate: '2027-10-14',
          assignedPartnerId: partnerId,
          assignedEmployeeId: empId,
          isDemo: true,
        })
        .returning();

      const isPaid = c.status !== 'in_analysis';
      const [pay] = await db
        .insert(payments)
        .values({
          paymentCode: `PAY-${c.code}`,
          customerId: cp.id,
          subscriptionId: sub.id,
          amount: baseAmt.toFixed(2),
          gstAmount: gstAmt.toFixed(2),
          totalAmount: totalAmt.toFixed(2),
          paymentMode: isPaid ? 'UPI' : 'Bank Transfer',
          transactionReference: isPaid ? `UPI-${Math.floor(100000 + Math.random() * 899999)}` : 'NEFT-PENDING',
          paymentDate: '2026-10-15',
          verificationStatus: isPaid ? 'verified' : 'pending',
          verifiedBy: isPaid ? adminUserId : null,
          verifiedAt: isPaid ? new Date() : null,
          createdBy: adminUserId,
          isDemo: true,
        })
        .returning();

      if (isPaid) {
        await db.insert(invoices).values({
          invoiceNumber: `INV-MSI-${cp.id}01`,
          paymentId: pay.id,
          customerId: cp.id,
          subscriptionId: sub.id,
          subtotal: baseAmt.toFixed(2),
          discountAmount: '0.00',
          gstRate: '18.00',
          cgstAmount: (gstAmt / 2).toFixed(2),
          sgstAmount: (gstAmt / 2).toFixed(2),
          igstAmount: '0.00',
          totalAmount: totalAmt.toFixed(2),
          status: 'paid',
        });

        if (partnerId) {
          const commAmt = Math.round(baseAmt * 0.18 * 100) / 100;
          await db.insert(partnerCommissions).values({
            commissionCode: `COM-${c.code}`,
            partnerId,
            customerId: cp.id,
            subscriptionId: sub.id,
            paymentId: pay.id,
            commissionType: 'percentage',
            commissionRate: '18.00',
            baseAmount: baseAmt.toFixed(2),
            commissionAmount: commAmt.toFixed(2),
            status: 'approved',
            approvedBy: adminUserId,
            approvedAt: new Date(),
            isDemo: true,
          });
        }
      }
    }
  }

  // Manual Credit Report + Accounts + Analysis + Disputes for Customer 1
  if (createdCustomers[0]) {
    const custId = createdCustomers[0];
    const [rep] = await db
      .insert(creditReports)
      .values({
        reportCode: 'RPT-DEMO-001',
        customerId: custId,
        bureauName: 'TransUnion CIBIL',
        reportDate: '2026-11-05',
        referenceNumber: 'ECN-8942019482',
        creditScore: 638,
        versionNumber: 1,
        fileName: 'cibil_manual_upload_demo.pdf',
        filePath: 'demo/cibil_manual_upload_demo.pdf',
        fileSize: 245000,
        uploadedBy: adminUserId,
        analystAssignedId: createdEmps[0] ?? null,
        allowCustomerDownload: true,
        notes: 'Manually uploaded by Credit Analyst from client-provided CIBIL PDF.',
        isDemo: true,
      })
      .returning();

    const [acc1] = await db
      .insert(creditAccounts)
      .values({
        creditReportId: rep.id,
        customerId: custId,
        accountCategory: 'Personal Loan',
        bankName: 'HDFC Bank Ltd',
        accountNumberMasked: 'XXXX-XXXX-4821',
        accountType: 'Personal Loan',
        ownership: 'Individual',
        sanctionedAmount: '450000.00',
        currentBalance: '0.00',
        overdueAmount: '0.00',
        paymentStatus: 'Settled',
        accountStatus: 'Closed',
        writtenOffAmount: '0.00',
        principalWrittenOff: '0.00',
        totalWrittenOff: '0.00',
        settledAmount: '215000.00',
        suitFiledStatus: 'None',
        dpdHistory: '000/030/060/090/STD',
        lastPaymentDate: '2025-12-18',
        openingDate: '2022-04-10',
        closingDate: '2025-12-22',
        lastUpdatedDate: '2026-08-01',
        remarks: 'Client paid full closure balance under OTS; NOC issued but still showing Settled instead of Closed.',
      })
      .returning();

    const [acc2] = await db
      .insert(creditAccounts)
      .values({
        creditReportId: rep.id,
        customerId: custId,
        accountCategory: 'Credit Card',
        bankName: 'SBI Cards & Payment Services',
        accountNumberMasked: 'XXXX-XXXX-9014',
        accountType: 'Credit Card',
        ownership: 'Individual',
        sanctionedAmount: '150000.00',
        currentBalance: '34200.00',
        overdueAmount: '12400.00',
        paymentStatus: 'Overdue',
        accountStatus: 'Active',
        writtenOffAmount: '0.00',
        principalWrittenOff: '0.00',
        totalWrittenOff: '0.00',
        settledAmount: '0.00',
        suitFiledStatus: 'None',
        dpdHistory: '030/030/000/000',
        lastPaymentDate: '2026-09-12',
        openingDate: '2021-01-15',
        lastUpdatedDate: '2026-10-30',
        remarks: 'Billing dispute raised on late fee reversal.',
      })
      .returning();

    const [analysis] = await db
      .insert(reportAnalysis)
      .values({
        analysisCode: 'ANL-DEMO-001',
        creditReportId: rep.id,
        customerId: custId,
        analystId: createdEmps[0] ?? null,
        status: 'completed',
        summaryObservations:
          'Reviewed 2 active/closed tradelines in manually uploaded TransUnion CIBIL report (ECN-8942019482). Identified status mismatch on HDFC Personal Loan despite NOC availability and DPD discrepancy on SBI Card.',
        recommendations:
          '1. Submit bureau & lender correction request for HDFC Personal Loan with NOC proof.\n2. Clear ₹12,400 overdue and submit statement reconciliation to SBI Cards.\n3. Maintain utilization below 30% on revolving credit.',
        totalAccountsReviewed: 2,
        totalErrorsIdentified: 2,
        allowCustomerDownload: true,
        completedAt: new Date(),
        isDemo: true,
      })
      .returning();

    await db.insert(identifiedErrors).values([
      {
        analysisId: analysis.id,
        creditAccountId: acc1.id,
        customerId: custId,
        issueCategory: 'NOC Not Updated',
        severity: 'high',
        description: 'HDFC Personal Loan XXXX-XXXX-4821 still reflects Settled status after full closure settlement and NOC.',
        supportingEvidence: 'Bank NOC Letter dated 2026-01-05 & Zero Balance Statement',
        correctionRecommendation: 'Request lender & TransUnion CIBIL status update to Closed / Zero Overdue.',
      },
      {
        analysisId: analysis.id,
        creditAccountId: acc2.id,
        customerId: custId,
        issueCategory: 'Incorrect DPD',
        severity: 'medium',
        description: 'SBI Credit Card reports 30 DPD in Sept 2026 despite NEFT payment receipt prior to due date.',
        supportingEvidence: 'UTR Payment Receipt #SBIN928371',
        correctionRecommendation: 'Dispute DPD string with SBI Cards Nodal Officer & CIBIL.',
      },
    ]);

    await db.insert(disputes).values({
      disputeCode: 'MSI-DSP-D01',
      customerId: custId,
      creditReportId: rep.id,
      creditAccountId: acc1.id,
      bureauName: 'TransUnion CIBIL',
      bankName: 'HDFC Bank Ltd',
      loanAccountMasked: 'XXXX-XXXX-4821',
      disputeCategory: 'NOC Not Updated',
      existingReportStatus: 'Settled / Post-Closure Balance Mismatch',
      expectedCorrection: 'Update Account Status to Closed with Zero Overdue & Zero Written-Off Flag',
      disputeLetterContent:
        'To The Dispute Resolution Desk, TransUnion CIBIL & HDFC Bank Nodal Officer,\n\nSubject: Request for Correction of Loan Account XXXX-XXXX-4821...\n\nWith reference to the enclosed No Objection Certificate (NOC) and final closure confirmation, kindly update the tradeline status accurately in bureau records.',
      submissionDate: '2026-11-18',
      submissionConfirmed: true,
      submittedByRole: 'Authorized Representative',
      referenceNumber: 'CIBIL-DR-992184',
      status: 'Submitted by Customer / Authorized Representative',
      assignedEmployeeId: createdEmps[1] ?? null,
      approvedBy: adminUserId,
      isDemo: true,
    });

    await db.insert(customerDocuments).values({
      customerId: custId,
      documentType: 'NOC',
      title: 'HDFC Bank Closure NOC Certificate',
      fileName: 'hdfc_noc_demo.pdf',
      filePath: 'demo/hdfc_noc_demo.pdf',
      fileSize: 120400,
      verificationStatus: 'verified',
      allowCustomerDownload: true,
      uploadedBy: adminUserId,
      verifiedBy: adminUserId,
    });
  }

  // Demo Leads, Tasks, Followups, Tickets, Notifications
  await db.insert(leads).values([
    {
      leadCode: 'MSI-LEAD-D01',
      fullName: 'Vikramaditya Joshi',
      mobile: '9848044001',
      whatsappNumber: '9848044001',
      email: 'vikram.joshi@example.in',
      city: 'Vijayawada',
      state: 'Andhra Pradesh',
      source: 'Google',
      status: 'Follow-up Required',
      interestedPackageId: plan5.id,
      assignedEmployeeId: createdEmps[2] ?? null,
      assignedPartnerId: createdPartners[0] ?? null,
      nextFollowupDate: today,
      conversationNotes: 'Looking for multi-bureau analysis prior to home loan application.',
      createdBy: adminUserId,
      isDemo: true,
    },
    {
      leadCode: 'MSI-LEAD-D02',
      fullName: 'Sneha Kulkarni',
      mobile: '9848044002',
      whatsappNumber: '9848044002',
      email: 'sneha.k@example.in',
      city: 'Pune',
      state: 'Maharashtra',
      source: 'WhatsApp',
      status: 'New Lead',
      interestedPackageId: plan3.id,
      assignedEmployeeId: createdEmps[2] ?? null,
      nextFollowupDate: today,
      conversationNotes: 'Enquired about Plan 3 for single bureau error correction.',
      createdBy: adminUserId,
      isDemo: true,
    },
  ]);

  await db.insert(tasks).values([
    {
      taskCode: 'TSK-D01',
      title: 'Follow up with HDFC Nodal Officer on CIBIL-DR-992184',
      category: 'Bank Follow-up',
      description: 'Verify updated UDF file submission from HDFC to TransUnion CIBIL.',
      customerId: createdCustomers[0] ?? null,
      assignedToEmployeeId: createdEmps[1] ?? null,
      assignedBy: adminUserId,
      priority: 'high',
      status: 'in_progress',
      dueDate: today,
      isDemo: true,
    },
    {
      taskCode: 'TSK-D02',
      title: 'Collect Experian & Equifax PDFs from Lakshmi Narayana',
      category: 'Document Collection',
      description: 'Call client to guide manual PDF export for remaining bureaus under Plan 5.',
      customerId: createdCustomers[1] ?? null,
      assignedToEmployeeId: createdEmps[0] ?? null,
      assignedBy: adminUserId,
      priority: 'medium',
      status: 'pending',
      dueDate: '2026-11-25', // Intentionally overdue to demonstrate overdue alerts
      isDemo: true,
    },
  ]);

  if (createdCustomers[0]) {
    await db.insert(followups).values({
      customerId: createdCustomers[0],
      employeeId: createdEmps[1] ?? null,
      followupType: 'Call',
      scheduledDate: today,
      status: 'scheduled',
      conversationSummary: 'Confirm bureau acknowledgement email with client.',
      nextActionDate: today,
    });
  }

  await db.insert(supportTickets).values({
    ticketNumber: 'MSI-TKT-D01',
    raisedByUserId: adminUserId,
    customerId: createdCustomers[0] ?? null,
    subject: 'Request copy of HDFC Dispute Letter PDF',
    category: 'Dispute Status',
    description: 'Please enable download access for the approved dispute letter.',
    priority: 'medium',
    assignedEmployeeId: createdEmps[1] ?? null,
    status: 'In Progress',
    isDemo: true,
  });

  await db.insert(notifications).values([
    {
      userId: adminUserId,
      targetRole: 'admin',
      eventType: 'New Partner Registration',
      title: 'Partner Approval Pending: Deccan Credit Advisory',
      message: 'Meera Deshmukh (MSI-PTR-D02) submitted KYC and awaits Admin activation.',
      entityType: 'partner',
      isRead: false,
      emailSent: true,
    },
    {
      userId: adminUserId,
      targetRole: 'admin',
      eventType: 'Follow-up Due',
      title: 'Overdue Task Alert: TSK-D02',
      message: 'Document collection for Lakshmi Narayana (MSI-CUST-D02) is past due date.',
      entityType: 'task',
      isRead: false,
      emailSent: false,
    },
  ]);

  return { message: 'Demo UAT Sandbox dataset loaded into PostgreSQL.' };
}

export async function clearDemoSandboxData(): Promise<{ message: string }> {
  await db.delete(supportTickets).where(eq(supportTickets.isDemo, true));
  await db.delete(tasks).where(eq(tasks.isDemo, true));
  await db.delete(leads).where(eq(leads.isDemo, true));
  await db.delete(partnerCommissions).where(eq(partnerCommissions.isDemo, true));
  await db.delete(payments).where(eq(payments.isDemo, true));
  await db.delete(disputes).where(eq(disputes.isDemo, true));
  await db.delete(reportAnalysis).where(eq(reportAnalysis.isDemo, true));
  await db.delete(creditReports).where(eq(creditReports.isDemo, true));
  await db.delete(customerSubscriptions).where(eq(customerSubscriptions.isDemo, true));
  await db.delete(customerProfiles).where(eq(customerProfiles.isDemo, true));
  await db.delete(partnerProfiles).where(eq(partnerProfiles.isDemo, true));
  await db.delete(employeeProfiles).where(eq(employeeProfiles.isDemo, true));
  await db.delete(users).where(eq(users.isDemo, true));

  return { message: 'All Demo Sandbox records cleared cleanly from PostgreSQL.' };
}
