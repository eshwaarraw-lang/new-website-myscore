import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  creditAccounts,
  creditReports,
  customerProfiles,
  disputeDocuments,
  disputes,
  identifiedErrors,
  notifications,
  reportAnalysis,
} from '../db/schema.ts';
import {
  ensureUploadDirs,
  maskAccountNumber,
  resolveSecureUploadPath,
  sanitizeFilename,
  UPLOAD_ROOT,
} from '../lib/security.ts';
import { AuthRequest, logAudit, requireAuth, requireRole } from '../middleware/auth.ts';

ensureUploadDirs();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDirs();
    cb(null, path.join(UPLOAD_ROOT, 'credit-reports'));
  },
  filename: (_req, file, cb) => {
    const safe = sanitizeFilename(file.originalname || 'report.pdf');
    cb(null, `${Date.now()}-${safe}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF and standard image files are permitted for credit reports.'));
    }
  },
});

const router = Router();

// ==================== CREDIT REPORTS (MANUAL UPLOAD ONLY) ====================

router.get('/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(creditReports).orderBy(desc(creditReports.uploadedAt));

    if (req.auth!.role === 'customer') {
      rows = rows.filter((r) => r.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      const partnerCustomers = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.assignedPartnerId, req.auth!.partnerId!));
      const allowedIds = new Set(partnerCustomers.map((c) => c.id));
      rows = rows.filter((r) => allowedIds.has(r.customerId));
    }

    if (req.query.customerId) {
      const cid = Number(req.query.customerId);
      rows = rows.filter((r) => r.customerId === cid);
    }

    res.json(rows);
  } catch (error) {
    console.error('Get credit reports error:', error);
    res.status(500).json({ error: 'Failed to load credit reports' });
  }
});

router.post(
  '/reports',
  requireAuth,
  requireRole('admin', 'employee', 'partner'),
  upload.single('reportFile'),
  async (req: AuthRequest, res) => {
    try {
      const body = req.body as Record<string, any>;
      const customerId = Number(body.customerId);
      const bureauName = String(body.bureauName || '').trim();
      const reportDate = String(body.reportDate || '').trim();
      const referenceNumber = String(body.referenceNumber || '').trim();

      if (!customerId || !bureauName || !reportDate || !referenceNumber) {
        return res.status(400).json({
          error: 'Customer ID, Bureau Name, Report Date, and Report Reference Number are mandatory.',
        });
      }

      const [customer] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.id, customerId))
        .limit(1);
      if (!customer) {
        return res.status(404).json({ error: 'Customer not found' });
      }
      if (req.auth!.role === 'partner' && customer.assignedPartnerId !== req.auth!.partnerId) {
        return res.status(403).json({ error: 'Partners can only upload reports for their own customers.' });
      }

      // Compute version number per customer + bureau
      const existingVersions = await db
        .select()
        .from(creditReports)
        .where(eq(creditReports.customerId, customerId));
      const bureauVersions = existingVersions.filter((v) => v.bureauName === bureauName);
      const nextVersion = bureauVersions.length + 1;

      const fileObj = req.file;
      const relPath = fileObj
        ? path.join('credit-reports', fileObj.filename)
        : 'manual-entry/no-file-attached.pdf';
      const reportCode = `RPT-${customer.customerCode.split('-').pop()}-${Date.now().toString().slice(-5)}`;

      const [created] = await db
        .insert(creditReports)
        .values({
          reportCode,
          customerId,
          bureauName,
          reportDate,
          referenceNumber,
          creditScore: body.creditScore ? Number(body.creditScore) : null,
          versionNumber: nextVersion,
          fileName: fileObj?.originalname || body.fileName || 'manual_credit_report.pdf',
          filePath: relPath,
          fileSize: fileObj?.size || 0,
          mimeType: fileObj?.mimetype || 'application/pdf',
          uploadedBy: req.auth!.userId,
          analystAssignedId: body.analystAssignedId ? Number(body.analystAssignedId) : customer.assignedEmployeeId,
          allowCustomerDownload: body.allowCustomerDownload === 'true' || body.allowCustomerDownload === true,
          notes: body.notes || null,
        })
        .returning();

      await logAudit({
        userId: req.auth!.userId,
        userEmail: req.auth!.email,
        userRole: req.auth!.role,
        action: 'CREDIT_REPORT_UPLOADED',
        entityType: 'credit_reports',
        entityId: created.id,
        details: { bureauName, versionNumber: nextVersion, customerId },
        ipAddress: req.ip,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Upload credit report error:', error);
      res.status(500).json({ error: 'Failed to upload credit report' });
    }
  }
);

router.patch('/reports/:id/permissions', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { allowCustomerDownload, analystAssignedId } = req.body as {
      allowCustomerDownload?: boolean;
      analystAssignedId?: number | null;
    };

    const [updated] = await db
      .update(creditReports)
      .set({
        ...(allowCustomerDownload !== undefined ? { allowCustomerDownload } : {}),
        ...(analystAssignedId !== undefined ? { analystAssignedId } : {}),
      })
      .where(eq(creditReports.id, id))
      .returning();

    res.json(updated);
  } catch (error) {
    console.error('Report permissions error:', error);
    res.status(500).json({ error: 'Failed to update report permissions' });
  }
});

// Secure authenticated download for credit reports
router.get('/reports/:id/download', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [report] = await db.select().from(creditReports).where(eq(creditReports.id, id)).limit(1);
    if (!report) return res.status(404).json({ error: 'Report not found' });

    if (req.auth!.role === 'customer') {
      if (report.customerId !== req.auth!.customerId) {
        return res.status(403).json({ error: 'Access denied' });
      }
      if (!report.allowCustomerDownload) {
        return res.status(403).json({ error: 'Report download has not been enabled by your Credit Advisor yet.' });
      }
    } else if (req.auth!.role === 'partner') {
      const [cust] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.id, report.customerId))
        .limit(1);
      if (!cust || cust.assignedPartnerId !== req.auth!.partnerId) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'CREDIT_REPORT_DOWNLOADED',
      entityType: 'credit_reports',
      entityId: id,
      ipAddress: req.ip,
    });

    if (report.filePath.startsWith('demo/') || report.filePath.startsWith('manual-entry/')) {
      return res.json({
        demoNotice: true,
        fileName: report.fileName,
        reportCode: report.reportCode,
        bureauName: report.bureauName,
        reportDate: report.reportDate,
        referenceNumber: report.referenceNumber,
      });
    }

    const fullPath = resolveSecureUploadPath(report.filePath);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Stored PDF file not found on disk' });
    }
    res.download(fullPath, report.fileName);
  } catch (error) {
    console.error('Download report error:', error);
    res.status(500).json({ error: 'Failed to download report' });
  }
});

// ==================== CREDIT ACCOUNTS (MANUAL CAPTURE) ====================

router.get('/accounts', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(creditAccounts).orderBy(desc(creditAccounts.createdAt));

    if (req.auth!.role === 'customer') {
      rows = rows.filter((a) => a.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      const partnerCustomers = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.assignedPartnerId, req.auth!.partnerId!));
      const allowedIds = new Set(partnerCustomers.map((c) => c.id));
      rows = rows.filter((a) => allowedIds.has(a.customerId));
    }

    if (req.query.reportId) {
      const rid = Number(req.query.reportId);
      rows = rows.filter((a) => a.creditReportId === rid);
    }
    if (req.query.customerId) {
      const cid = Number(req.query.customerId);
      rows = rows.filter((a) => a.customerId === cid);
    }

    res.json(rows);
  } catch (error) {
    console.error('Get credit accounts error:', error);
    res.status(500).json({ error: 'Failed to load credit accounts' });
  }
});

router.post('/accounts', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    if (!body.creditReportId || !body.customerId || !body.bankName || !body.accountCategory) {
      return res.status(400).json({
        error: 'Report ID, Customer ID, Bank / NBFC Name, and Account Category are required.',
      });
    }

    const maskedAcc = maskAccountNumber(String(body.accountNumberMasked || '0000'));
    const [created] = await db
      .insert(creditAccounts)
      .values({
        creditReportId: Number(body.creditReportId),
        customerId: Number(body.customerId),
        accountCategory: String(body.accountCategory),
        bankName: String(body.bankName).trim(),
        accountNumberMasked: maskedAcc,
        accountType: String(body.accountType || body.accountCategory),
        ownership: String(body.ownership || 'Individual'),
        sanctionedAmount: String(body.sanctionedAmount || '0.00'),
        currentBalance: String(body.currentBalance || '0.00'),
        overdueAmount: String(body.overdueAmount || '0.00'),
        paymentStatus: String(body.paymentStatus || 'Regular'),
        accountStatus: String(body.accountStatus || 'Active'),
        writtenOffAmount: String(body.writtenOffAmount || '0.00'),
        principalWrittenOff: String(body.principalWrittenOff || '0.00'),
        totalWrittenOff: String(body.totalWrittenOff || '0.00'),
        settledAmount: String(body.settledAmount || '0.00'),
        suitFiledStatus: String(body.suitFiledStatus || 'None'),
        dpdHistory: body.dpdHistory || null,
        lastPaymentDate: body.lastPaymentDate || null,
        openingDate: body.openingDate || null,
        closingDate: body.closingDate || null,
        lastUpdatedDate: body.lastUpdatedDate || null,
        remarks: body.remarks || null,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Create credit account error:', error);
    res.status(500).json({ error: 'Failed to record loan account' });
  }
});

// ==================== REPORT ANALYSIS & IDENTIFIED ERRORS ====================

router.get('/analyses', requireAuth, async (req: AuthRequest, res) => {
  try {
    let analyses = await db.select().from(reportAnalysis).orderBy(desc(reportAnalysis.createdAt));
    if (req.auth!.role === 'customer') {
      analyses = analyses.filter((a) => a.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      const partnerCustomers = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.assignedPartnerId, req.auth!.partnerId!));
      const allowedIds = new Set(partnerCustomers.map((c) => c.id));
      analyses = analyses.filter((a) => allowedIds.has(a.customerId));
    }

    const errors = await db.select().from(identifiedErrors);
    const enriched = analyses.map((a) => ({
      ...a,
      errors: errors.filter((e) => e.analysisId === a.id),
    }));

    res.json(enriched);
  } catch (error) {
    console.error('Get analyses error:', error);
    res.status(500).json({ error: 'Failed to load analyses' });
  }
});

router.post('/analyses', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    if (!body.creditReportId || !body.customerId || !body.summaryObservations || !body.recommendations) {
      return res.status(400).json({
        error: 'Report, Customer, Analyst Observations, and Recommendations are required.',
      });
    }

    const analysisCode = `ANL-${Date.now().toString().slice(-6)}`;
    const errorItems = Array.isArray(body.errors) ? body.errors : [];

    const [created] = await db
      .insert(reportAnalysis)
      .values({
        analysisCode,
        creditReportId: Number(body.creditReportId),
        customerId: Number(body.customerId),
        analystId: req.auth!.employeeId || (body.analystId ? Number(body.analystId) : null),
        status: body.status || 'completed',
        summaryObservations: String(body.summaryObservations),
        recommendations: String(body.recommendations),
        totalAccountsReviewed: Number(body.totalAccountsReviewed || 0),
        totalErrorsIdentified: errorItems.length,
        allowCustomerDownload: Boolean(body.allowCustomerDownload),
        completedAt: body.status === 'completed' || body.status === 'approved' ? new Date() : null,
      })
      .returning();

    for (const errItem of errorItems) {
      await db.insert(identifiedErrors).values({
        analysisId: created.id,
        creditAccountId: errItem.creditAccountId ? Number(errItem.creditAccountId) : null,
        customerId: Number(body.customerId),
        issueCategory: String(errItem.issueCategory || 'Other Reporting Errors'),
        severity: String(errItem.severity || 'medium'),
        description: String(errItem.description || ''),
        supportingEvidence: errItem.supportingEvidence || null,
        correctionRecommendation: String(errItem.correctionRecommendation || 'Verify and submit correction'),
      });
    }

    await db.insert(notifications).values({
      targetRole: 'customer',
      eventType: 'Analysis Completed',
      title: `Credit Report Analysis Ready (${analysisCode})`,
      message: `Manual analyst review has been completed with ${errorItems.length} reporting observation(s).`,
      entityType: 'report_analysis',
      entityId: created.id,
    });

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'ANALYSIS_CREATED',
      entityType: 'report_analysis',
      entityId: created.id,
      ipAddress: req.ip,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create analysis error:', error);
    res.status(500).json({ error: 'Failed to save report analysis' });
  }
});

// ==================== DISPUTE MANAGEMENT ====================

router.get('/disputes', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(disputes).orderBy(desc(disputes.createdAt));

    if (req.auth!.role === 'customer') {
      rows = rows.filter((d) => d.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      const partnerCustomers = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.assignedPartnerId, req.auth!.partnerId!));
      const allowedIds = new Set(partnerCustomers.map((c) => c.id));
      rows = rows.filter((d) => allowedIds.has(d.customerId));
    }

    const docs = await db.select().from(disputeDocuments);
    res.json(
      rows.map((d) => ({
        ...d,
        documents: docs.filter((doc) => doc.disputeId === d.id),
      }))
    );
  } catch (error) {
    console.error('Get disputes error:', error);
    res.status(500).json({ error: 'Failed to load disputes' });
  }
});

router.post('/disputes', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    if (!body.customerId || !body.bureauName || !body.bankName || !body.disputeCategory || !body.expectedCorrection) {
      return res.status(400).json({
        error: 'Customer, Bureau, Bank/NBFC, Dispute Category, and Expected Correction are required.',
      });
    }

    const [customer] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.id, Number(body.customerId)))
      .limit(1);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const maskedLoan = maskAccountNumber(String(body.loanAccountMasked || '0000'));
    const disputeCode = `MSI-DSP-${Date.now().toString().slice(-6)}`;

    const defaultLetter =
      body.disputeLetterContent ||
      `Date: ${new Date().toISOString().slice(0, 10)}

To,
The Dispute Resolution Desk,
${body.bureauName} & Nodal Officer, ${body.bankName}

Subject: Request for Rectification of Credit Information — Account ${maskedLoan} (Ref: ${disputeCode})

Dear Sir/Madam,

On behalf of ${customer.fullName} (Customer ID: ${customer.customerCode}), we respectfully submit this request to review and correct the reporting discrepancy under the ${body.disputeCategory} category.

Existing Report Status: ${body.existingReportStatus || 'Discrepancy observed in credit report'}
Expected Correction: ${body.expectedCorrection}

Kindly verify the attached supporting documentation and update the bureau records in accordance with RBI Master Directions on Credit Information Reporting.

Sincerely,
Authorized Credit Advisory Team
MyscoreIndia Credit Solutions`;

    const [created] = await db
      .insert(disputes)
      .values({
        disputeCode,
        customerId: customer.id,
        creditReportId: body.creditReportId ? Number(body.creditReportId) : null,
        creditAccountId: body.creditAccountId ? Number(body.creditAccountId) : null,
        bureauName: String(body.bureauName),
        bankName: String(body.bankName).trim(),
        loanAccountMasked: maskedLoan,
        disputeCategory: String(body.disputeCategory),
        existingReportStatus: String(body.existingReportStatus || 'Discrepancy observed'),
        expectedCorrection: String(body.expectedCorrection),
        disputeLetterContent: defaultLetter,
        status: body.status || 'Draft',
        assignedEmployeeId: req.auth!.employeeId || (body.assignedEmployeeId ? Number(body.assignedEmployeeId) : null),
      })
      .returning();

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'DISPUTE_CREATED',
      entityType: 'disputes',
      entityId: created.id,
      ipAddress: req.ip,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create dispute error:', error);
    res.status(500).json({ error: 'Failed to create dispute' });
  }
});

router.patch('/disputes/:id', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [existing] = await db.select().from(disputes).where(eq(disputes.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Dispute not found' });

    const nextStatus = body.status ?? existing.status;

    // Enforce manual submission confirmation rule: cannot mark Submitted without confirmation + date/ref
    if (nextStatus === 'Submitted by Customer / Authorized Representative') {
      const confirmed = body.submissionConfirmed ?? existing.submissionConfirmed;
      const subDate = body.submissionDate ?? existing.submissionDate;
      const refNum = body.referenceNumber ?? existing.referenceNumber;
      if (!confirmed || !subDate || !refNum) {
        return res.status(400).json({
          error:
            'Submission confirmation checkbox, submission date, and bureau/bank reference number must be recorded before marking as Submitted.',
        });
      }
    }

    const updates: Record<string, any> = {
      status: nextStatus,
      disputeLetterContent: body.disputeLetterContent ?? existing.disputeLetterContent,
      submissionDate: body.submissionDate ?? existing.submissionDate,
      submissionConfirmed: body.submissionConfirmed ?? existing.submissionConfirmed,
      submittedByRole: body.submittedByRole ?? existing.submittedByRole,
      referenceNumber: body.referenceNumber ?? existing.referenceNumber,
      responseDate: body.responseDate ?? existing.responseDate,
      resolutionRemarks: body.resolutionRemarks ?? existing.resolutionRemarks,
      updatedAt: new Date(),
    };

    if (nextStatus === 'Approved' && req.auth!.role === 'admin') {
      updates.approvedBy = req.auth!.userId;
    }

    const [updated] = await db.update(disputes).set(updates).where(eq(disputes.id, id)).returning();

    await db.insert(notifications).values({
      targetRole: 'customer',
      eventType: 'Dispute Status Changed',
      title: `Dispute ${updated.disputeCode} Updated`,
      message: `Status changed to "${updated.status}" for ${updated.bankName} (${updated.bureauName}).`,
      entityType: 'dispute',
      entityId: updated.id,
    });

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'DISPUTE_UPDATED',
      entityType: 'disputes',
      entityId: id,
      details: { status: nextStatus },
      ipAddress: req.ip,
    });

    res.json(updated);
  } catch (error) {
    console.error('Update dispute error:', error);
    res.status(500).json({ error: 'Failed to update dispute' });
  }
});

export default router;
