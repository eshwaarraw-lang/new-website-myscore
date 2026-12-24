import { NextFunction, Request, Response, Router } from 'express';
import crypto from 'crypto';
import { adminAuth } from '../lib/firebase-admin.ts';
import { maskAccountNumber, maskPan } from '../lib/security.ts';

const router = Router();
const OWNER_ADMIN_EMAIL = 'eshwaarraw@gmail.com';
const SIGNING_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface VerifiedFirebaseRequest extends Request {
  firebaseUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    name?: string;
  };
}

// Verifies Firebase ID token on server side (requires ZERO IAM per Firebase Admin SDK rules)
export async function requireFirebaseToken(
  req: VerifiedFirebaseRequest,
  res: Response,
  next: NextFunction
) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Firebase authentication token' });
  }
  const token = header.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Empty Firebase authentication token' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email || !decoded.email_verified) {
      return res.status(403).json({
        error: 'Verified email authentication is required for server API operations.',
      });
    }
    req.firebaseUser = {
      uid: decoded.uid,
      email: decoded.email.toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      name: decoded.name,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired Firebase ID token' });
  }
}

export const OFFICIAL_PACKAGES_CATALOG = [
  {
    id: 'PKG-PLAN-1',
    packageCode: 'PLAN-1',
    name: 'Plan 1 — Single Report Advisory',
    category: 'Individual',
    bureausCovered: 'Single Bureau (Any 1 of 4)',
    basePrice: 1499,
    gstPercent: 18,
    validityDays: 30,
    validityLabel: 'Single Report',
    defaultCommissionPercent: 10,
    cashbackGuarantee: false,
    features: [
      'CIBIL / Experian / CRIF High Mark / Equifax Report Review',
      'Analysis of Credit Report (All Bureaus Overview)',
      'Credit Education & Guidance',
    ],
    isActive: true,
  },
  {
    id: 'PKG-PLAN-2',
    packageCode: 'PLAN-2',
    name: 'Plan 2 — 3 Months Single Bureau',
    category: 'Individual',
    bureausCovered: 'Single Bureau',
    basePrice: 3800,
    gstPercent: 18,
    validityDays: 90,
    validityLabel: 'Validity: 3 Months (Single Bureau)',
    defaultCommissionPercent: 15,
    cashbackGuarantee: false,
    features: [
      'Monthly One Time Credit Report',
      'One Time Analysis Report',
      'Errors Identify & Correction',
      'Dispute Assistance',
      'Score Boost Tips',
      'Credit Mixing & Simulation',
      'Call / WhatsApp / Email Support',
    ],
    isActive: true,
  },
  {
    id: 'PKG-PLAN-3',
    packageCode: 'PLAN-3',
    name: 'Plan 3 — 6 Months Single Bureau',
    category: 'Individual',
    bureausCovered: 'Single Bureau',
    basePrice: 5555,
    gstPercent: 18,
    validityDays: 180,
    validityLabel: 'Validity: 6 Months (Single Bureau)',
    defaultCommissionPercent: 15,
    cashbackGuarantee: false,
    features: [
      'Monthly One Time Credit Report',
      'One Time Analysis Report',
      'Errors Identify & Dispute Assistance',
      'Score Boost Tips & Credit Simulation',
      'Fast-Track Processing',
      'High Value Loan Assistance',
      'Call / WhatsApp / Email Support',
    ],
    isActive: true,
  },
  {
    id: 'PKG-PLAN-4',
    packageCode: 'PLAN-4',
    name: 'Plan 4 — Multi-Bureau (Any Two)',
    category: 'Multi-Bureau',
    bureausCovered: 'Any Two Bureaus',
    basePrice: 7777,
    gstPercent: 18,
    validityDays: 90,
    validityLabel: 'Validity: 3 Months (Any Two Bureaus)',
    defaultCommissionPercent: 18,
    cashbackGuarantee: true,
    features: [
      'Monthly Credit Report (2 Bureaus)',
      'Written-Off / Settled Account Identify',
      'Current Balance / Overdue Discrepancies',
      'Multiple Accounts / Duplicate Reporting',
      'Personal Info Mismatches Corrections',
      '100% Cash Back Guarantee',
    ],
    isActive: true,
  },
  {
    id: 'PKG-PLAN-5',
    packageCode: 'PLAN-5',
    name: 'Plan 5 — All 4 Bureaus Comprehensive',
    category: 'Multi-Bureau',
    bureausCovered: 'All 4 Bureaus',
    basePrice: 8888,
    gstPercent: 18,
    validityDays: 90,
    validityLabel: 'Validity: 3 Months (All 4 Bureaus)',
    defaultCommissionPercent: 20,
    cashbackGuarantee: true,
    features: [
      'CIBIL / CRIF HighMark / Experian / Equifax',
      'Monthly Credit Report Each Bureau',
      'Written-Off / Settled & Duplicate Reporting Audit',
      'Dispute Assistance & Score Boost Tips',
      'High Value Loan Assistance',
      '100% Guaranteed Cash Back',
    ],
    isActive: true,
  },
  {
    id: 'PKG-PLAN-6',
    packageCode: 'PLAN-6',
    name: 'Plan 6 — Annual VIP Unlimited (All Bureaus)',
    category: 'Premium VIP',
    bureausCovered: 'All 4 Bureaus',
    basePrice: 19999,
    gstPercent: 18,
    validityDays: 365,
    validityLabel: 'Validity: 1 Year (All Bureaus)',
    defaultCommissionPercent: 20,
    cashbackGuarantee: true,
    features: [
      '24/7 Unlimited Assistance & Dedicated Credit Expert',
      'Unlimited Credit Reports & Unlimited Disputes',
      'Written-Off & Suit Filed Solutions',
      'Fast-Track Processing & Nodal Escalation',
      'Legal Notice Drafting & Priority Ombudsperson Escalation',
      '100% Guaranteed Cash Back',
    ],
    isActive: true,
  },
  {
    id: 'PKG-PLAN-7',
    packageCode: 'PLAN-7',
    name: 'Plan 7 — CMR Special (All Bureaus & CMR)',
    category: 'Premium VIP',
    bureausCovered: 'All Bureaus & Commercial Rank (CMR)',
    basePrice: 25000,
    gstPercent: 18,
    validityDays: 365,
    validityLabel: 'All Bureaus & CMR | Validity: 1 Year',
    defaultCommissionPercent: 20,
    cashbackGuarantee: true,
    features: [
      '24/7 Premium Priority Support & Dedicated Credit Expert',
      'Unlimited CIBIL & Commercial Rank Reports',
      'Direct Bank Nodal Escalation & Legal Notice Support',
      'Written-Off, Suit Filed & Duplicate Tradeline Solutions',
      '100% Guaranteed Cash Back',
    ],
    isActive: true,
  },
  {
    id: 'PKG-CMR-1',
    packageCode: 'CMR-1',
    name: 'CMR Plan 1 — Single Day Assessment',
    category: 'CMR',
    bureausCovered: 'Commercial Rank (TransUnion / CRIF)',
    basePrice: 2000,
    gstPercent: 18,
    validityDays: 1,
    validityLabel: '1 Day',
    defaultCommissionPercent: 10,
    cashbackGuarantee: false,
    features: ['CMR Report Review & Comprehensive Analysis Report'],
    isActive: true,
  },
  {
    id: 'PKG-CMR-2',
    packageCode: 'CMR-2',
    name: 'CMR Plan 2 — 6 Months Hands-on Corporate',
    category: 'CMR',
    bureausCovered: 'Commercial Rank (All Bureaus)',
    basePrice: 19999,
    gstPercent: 18,
    validityDays: 180,
    validityLabel: '6 Months',
    defaultCommissionPercent: 18,
    cashbackGuarantee: true,
    features: [
      'CMR Report & Analysis Report every Month',
      'Complete Hands-on Assistance',
      '100% Cash Back Guarantee',
    ],
    isActive: true,
  },
];

function signPayload(payload: unknown): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 24);
}

// Non-PII public brochure catalog for Login Portal package preview
router.get('/packages-catalog', (_req, res) => {
  res.json(OFFICIAL_PACKAGES_CATALOG);
});

// Server-side PAN / Bank masking & format validation
router.post('/validate-kyc', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  const { panNumber, bankAccountNumber, ifscCode, mobile } = req.body as Record<string, string>;
  const cleanPan = (panNumber || '').trim().toUpperCase();
  if (cleanPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
    return res.status(400).json({ error: 'Invalid PAN format. Expected e.g. ABCDE1234F.' });
  }
  const cleanIfsc = (ifscCode || '').trim().toUpperCase();
  if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    return res.status(400).json({ error: 'Invalid IFSC code format. Expected 11 characters (e.g. SBIN0001234).' });
  }
  const cleanMobile = (mobile || '').replace(/\s+/g, '');
  if (cleanMobile && cleanMobile.length < 10) {
    return res.status(400).json({ error: 'Mobile number must be at least 10 digits.' });
  }
  res.json({
    panMasked: cleanPan ? maskPan(cleanPan) : '',
    bankAccountMasked: bankAccountNumber ? maskAccountNumber(bankAccountNumber) : '',
    ifscCode: cleanIfsc,
    mobile: cleanMobile,
  });
});

// Server-side authoritative GST & subscription pricing calculator
router.post('/calculate-subscription', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  const { packageId, basePrice, gstPercent, validityDays, discountAmount, startDate } = req.body as {
    packageId?: string;
    basePrice?: number;
    gstPercent?: number;
    validityDays?: number;
    discountAmount?: number;
    startDate?: string;
  };
  const catalogPkg = OFFICIAL_PACKAGES_CATALOG.find((p) => p.id === packageId || p.packageCode === packageId);
  const price = catalogPkg ? catalogPkg.basePrice : Math.max(0, Number(basePrice || 0));
  const gstRate = catalogPkg ? catalogPkg.gstPercent : Math.max(0, Math.min(40, Number(gstPercent ?? 18)));
  const days = catalogPkg ? catalogPkg.validityDays : Math.max(1, Number(validityDays || 30));
  const discount = Math.max(0, Math.min(price, Number(discountAmount || 0)));
  const taxable = Math.max(0, price - discount);
  const gstAmount = Math.round(taxable * (gstRate / 100) * 100) / 100;
  const totalAmount = Math.round((taxable + gstAmount) * 100) / 100;

  const start = startDate ? new Date(startDate) : new Date();
  const expiry = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  const result = {
    packageAmount: price,
    discountAmount: discount,
    taxableAmount: taxable,
    gstAmount,
    totalAmount,
    startDate: start.toISOString().slice(0, 10),
    expiryDate: expiry.toISOString().slice(0, 10),
  };
  res.json({ ...result, serverSignature: signPayload(result) });
});

// Server-side authoritative GST Invoice & Partner Commission calculation
router.post('/calculate-payment-verification', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  const { amount, gstAmount, customerState, commissionType, commissionRate } = req.body as {
    amount: number;
    gstAmount?: number;
    customerState?: string;
    commissionType?: 'percentage' | 'fixed';
    commissionRate?: number;
  };
  const subtotal = Math.max(0, Number(amount || 0));
  const computedGst =
    gstAmount !== undefined && Number(gstAmount) >= 0
      ? Math.round(Number(gstAmount) * 100) / 100
      : Math.round(subtotal * 0.18 * 100) / 100;
  const totalAmount = Math.round((subtotal + computedGst) * 100) / 100;
  const isIntraState = !customerState || customerState.trim().toLowerCase() === 'andhra pradesh';
  const cgstAmount = isIntraState ? Math.round((computedGst / 2) * 100) / 100 : 0;
  const sgstAmount = isIntraState ? Math.round((computedGst - cgstAmount) * 100) / 100 : 0;
  const igstAmount = isIntraState ? 0 : computedGst;

  const rate = Math.max(0, Number(commissionRate || 0));
  const commissionAmount =
    commissionType === 'fixed'
      ? Math.round(rate * 100) / 100
      : Math.round(subtotal * (rate / 100) * 100) / 100;

  const result = {
    subtotal,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalAmount,
    commissionRate: rate,
    commissionAmount,
    invoiceNumber: `MSI-INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`,
    commissionCode: `MSI-COM-${crypto.randomInt(10000, 99999)}`,
  };
  res.json({ ...result, serverSignature: signPayload(result) });
});

// Server-side Dispute Letter Template Generator (No external bureau API calls)
router.post('/generate-dispute-letter', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  const {
    customerName,
    customerCode,
    panMasked,
    bureauName,
    bankName,
    loanAccountMasked,
    disputeCategory,
    existingReportStatus,
    expectedCorrection,
  } = req.body as Record<string, string>;

  if (!bureauName || !bankName || !loanAccountMasked || !disputeCategory) {
    return res.status(400).json({ error: 'Bureau, Bank Name, Masked Account, and Dispute Category are required.' });
  }

  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const letter = `Date: ${today}

To,
The Grievance Redressal / Dispute Resolution Cell,
${bureauName} & Nodal Officer, ${bankName}

Subject: Formal Request for Credit Report Rectification — ${disputeCategory} (Account: ${loanAccountMasked})

Dear Sir / Madam,

On behalf of / as authorized representative for ${customerName || 'the Applicant'} (Client Ref: ${customerCode || 'N/A'}, Masked PAN: ${panMasked || 'On File'}), we wish to bring to your kind attention an inaccuracy appearing in the manually reviewed credit bureau report furnished by ${bureauName}.

Account Details:
- Lending Institution: ${bankName}
- Masked Account Reference: ${loanAccountMasked}
- Disputed Observation Category: ${disputeCategory}
- Currently Reflected Status: ${existingReportStatus || 'Discrepancy observed on report'}
- Requested Verification & Correction: ${expectedCorrection || 'Please verify underlying loan ledger and update accurate status'}

Supporting documentary proofs (NOC / Statement / Settlement confirmation, where applicable) are enclosed herewith for your verification in accordance with RBI Credit Information Companies (Regulation) Act guidelines.

Kindly review the underlying lender records and update the bureau reporting accurately within the statutory timeline, and share the updated confirmation reference number.

Thanking you,
Authorized Credit Advisory Desk
MyscoreIndia Credit Solutions (www.myscore.ind.in)
Flat No: 4/5, Raviteja Towers, Chinnabondilipuram, Srikakulam, AP 532001`;

  res.json({ letter });
});

// Server-side UAT Demo Sandbox Dataset Generator (Admin Only)
router.post('/demo-dataset', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  if (req.firebaseUser?.email !== OWNER_ADMIN_EMAIL) {
    return res.status(403).json({
      error: 'Admin authorization is required to generate UAT sandbox datasets.',
    });
  }
  const today = new Date().toISOString().slice(0, 10);
  const uid = req.firebaseUser.uid;
  res.json({
    generatedByUid: uid,
    today,
    customers: [
      {
        id: 'demo_cust_1',
        customerCode: 'MSI-CUST-9001',
        ownerUid: uid,
        partnerId: '',
        partnerUid: '',
        assignedEmployeeUid: uid,
        fullName: 'Raghavendra Rao (Sample UAT)',
        mobile: '9848011223',
        whatsappNumber: '9848011223',
        email: 'raghav.uat@example.in',
        panMasked: 'AB****1K',
        city: 'Visakhapatnam',
        district: 'Visakhapatnam',
        state: 'Andhra Pradesh',
        occupation: 'Senior Operations Lead',
        employmentType: 'Salaried',
        customerSource: 'Website',
        registrationDate: today,
        status: 'dispute_in_progress',
        notes: 'UAT Sandbox sample customer record with manual CIBIL & NOC dispute review.',
        consentAccepted: true,
        isDemo: true,
      },
      {
        id: 'demo_cust_2',
        customerCode: 'MSI-CUST-9002',
        ownerUid: uid,
        partnerId: '',
        partnerUid: '',
        assignedEmployeeUid: uid,
        fullName: 'Srinivasulu Reddy (Sample UAT)',
        mobile: '9989044556',
        whatsappNumber: '9989044556',
        email: 'srinivas.uat@example.in',
        panMasked: 'CD****8M',
        city: 'Hyderabad',
        district: 'Hyderabad',
        state: 'Telangana',
        occupation: 'Manufacturing Proprietor',
        employmentType: 'Business',
        customerSource: 'WhatsApp',
        registrationDate: today,
        status: 'in_analysis',
        notes: 'UAT Sandbox sample commercial & personal bureau audit.',
        consentAccepted: true,
        isDemo: true,
      },
    ],
    leads: [
      {
        id: 'demo_lead_1',
        leadCode: 'MSI-LD-9001',
        createdByUid: uid,
        assignedEmployeeUid: uid,
        fullName: 'Anitha Kumari (Sample UAT)',
        mobile: '9123456701',
        email: 'anitha.uat@example.in',
        city: 'Vijayawada',
        state: 'Andhra Pradesh',
        source: 'Instagram',
        nextFollowupDate: today,
        status: 'Package Shared',
        conversationNotes: 'Requested Plan 5 Multi-Bureau review for closed gold loan NOC error.',
        isDemo: true,
      },
      {
        id: 'demo_lead_2',
        leadCode: 'MSI-LD-9002',
        createdByUid: uid,
        assignedEmployeeUid: uid,
        fullName: 'Karthik Varma (Sample UAT)',
        mobile: '9123456702',
        email: 'karthik.uat@example.in',
        city: 'Srikakulam',
        state: 'Andhra Pradesh',
        source: 'Facebook',
        nextFollowupDate: today,
        status: 'Documents Pending',
        conversationNotes: 'Advised to upload latest CIBIL PDF and Aadhaar masked copy.',
        isDemo: true,
      },
    ],
  });
});

export default router;
