import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  creditReports,
  customerDocuments,
  customerProfiles,
  customerSubscriptions,
  disputes,
  employeeProfiles,
  followups,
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
} from '../db/schema.ts';
import { clearDemoSandboxData, ensureBaseCatalogAndSettings, loadDemoSandboxData } from '../db/seed.ts';
import {
  ensureUploadDirs,
  maskPan,
  resolveSecureUploadPath,
  sanitizeFilename,
  UPLOAD_ROOT,
} from '../lib/security.ts';
import { AuthRequest, logAudit, requireAuth, requireRole } from '../middleware/auth.ts';

ensureUploadDirs();

const docStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDirs();
    cb(null, path.join(UPLOAD_ROOT, 'customer-docs'));
  },
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${sanitizeFilename(file.originalname || 'document.pdf')}`);
  },
});

const uploadDoc = multer({
  storage: docStorage,
  limits: { fileSize: 15 * 1024 * 1024 },
});

const router = Router();

// ==================== CUSTOMER DOCUMENTS ====================

router.get('/documents', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(customerDocuments).orderBy(desc(customerDocuments.uploadedAt));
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
    res.json(rows);
  } catch (error) {
    console.error('Get documents error:', error);
    res.status(500).json({ error: 'Failed to load documents' });
  }
});

router.post('/documents', requireAuth, uploadDoc.single('docFile'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const customerId = req.auth!.role === 'customer' ? req.auth!.customerId! : Number(body.customerId);
    if (!customerId || !body.documentType || !body.title) {
      return res.status(400).json({ error: 'Customer, Document Type, and Document Title are required.' });
    }

    if (req.auth!.role === 'partner') {
      const [cust] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.id, customerId))
        .limit(1);
      if (!cust || cust.assignedPartnerId !== req.auth!.partnerId) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    const fileObj = req.file;
    const relPath = fileObj ? path.join('customer-docs', fileObj.filename) : 'manual-entry/document.pdf';

    const [created] = await db
      .insert(customerDocuments)
      .values({
        customerId,
        documentType: String(body.documentType),
        title: String(body.title).trim(),
        fileName: fileObj?.originalname || body.fileName || 'supporting_doc.pdf',
        filePath: relPath,
        fileSize: fileObj?.size || 0,
        mimeType: fileObj?.mimetype || 'application/pdf',
        verificationStatus: 'pending',
        allowCustomerDownload: req.auth!.role === 'customer' ? true : Boolean(body.allowCustomerDownload),
        uploadedBy: req.auth!.userId,
        notes: body.notes || null,
      })
      .returning();

    await db.insert(notifications).values({
      targetRole: 'admin',
      eventType: 'Document Uploaded',
      title: `New Document Uploaded: ${created.title}`,
      message: `${created.documentType} uploaded by ${req.auth!.fullName}.`,
      entityType: 'customer_document',
      entityId: created.id,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Upload document error:', error);
    res.status(500).json({ error: 'Failed to upload document' });
  }
});

router.patch('/documents/:id/verify', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { verificationStatus, allowCustomerDownload } = req.body as {
      verificationStatus?: string;
      allowCustomerDownload?: boolean;
    };

    const [updated] = await db
      .update(customerDocuments)
      .set({
        ...(verificationStatus ? { verificationStatus, verifiedBy: req.auth!.userId } : {}),
        ...(allowCustomerDownload !== undefined ? { allowCustomerDownload } : {}),
      })
      .where(eq(customerDocuments.id, id))
      .returning();

    res.json(updated);
  } catch (error) {
    console.error('Verify document error:', error);
    res.status(500).json({ error: 'Failed to verify document' });
  }
});

router.get('/documents/:id/download', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [doc] = await db.select().from(customerDocuments).where(eq(customerDocuments.id, id)).limit(1);
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    if (req.auth!.role === 'customer') {
      if (doc.customerId !== req.auth!.customerId || (!doc.allowCustomerDownload && doc.uploadedBy !== req.auth!.userId)) {
        return res.status(403).json({ error: 'Access denied or document not approved for download yet.' });
      }
    } else if (req.auth!.role === 'partner') {
      const [cust] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.id, doc.customerId))
        .limit(1);
      if (!cust || cust.assignedPartnerId !== req.auth!.partnerId) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    if (doc.filePath.startsWith('demo/') || doc.filePath.startsWith('manual-entry/')) {
      return res.json({ demoNotice: true, title: doc.title, fileName: doc.fileName });
    }

    const fullPath = resolveSecureUploadPath(doc.filePath);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Document file not found' });
    }
    res.download(fullPath, doc.fileName);
  } catch (error) {
    console.error('Download document error:', error);
    res.status(500).json({ error: 'Failed to download document' });
  }
});

// ==================== TASKS & FOLLOW-UPS ====================

router.get('/tasks', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(tasks).orderBy(tasks.dueDate);
    if (req.auth!.role === 'employee' && req.auth!.employeeId) {
      rows = rows.filter((t) => t.assignedToEmployeeId === req.auth!.employeeId || !t.assignedToEmployeeId);
    }
    res.json(rows);
  } catch (error) {
    console.error('Get tasks error:', error);
    res.status(500).json({ error: 'Failed to load tasks' });
  }
});

router.post('/tasks', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    if (!body.title || !body.category || !body.dueDate) {
      return res.status(400).json({ error: 'Task Title, Category, and Due Date are required.' });
    }

    const [created] = await db
      .insert(tasks)
      .values({
        taskCode: `TSK-${Date.now().toString().slice(-5)}`,
        title: String(body.title).trim(),
        category: String(body.category),
        description: body.description || null,
        customerId: body.customerId ? Number(body.customerId) : null,
        assignedToEmployeeId: body.assignedToEmployeeId ? Number(body.assignedToEmployeeId) : req.auth!.employeeId,
        assignedBy: req.auth!.userId,
        priority: String(body.priority || 'medium'),
        status: 'pending',
        dueDate: String(body.dueDate),
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Create task error:', error);
    res.status(500).json({ error: 'Failed to create task' });
  }
});

router.patch('/tasks/:id', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [updated] = await db
      .update(tasks)
      .set({
        ...(body.status ? { status: body.status } : {}),
        ...(body.completionNotes !== undefined ? { completionNotes: body.completionNotes } : {}),
        ...(body.status === 'completed' ? { completedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, id))
      .returning();

    res.json(updated);
  } catch (error) {
    console.error('Update task error:', error);
    res.status(500).json({ error: 'Failed to update task' });
  }
});

router.get('/followups', requireAuth, requireRole('admin', 'employee'), async (_req, res) => {
  try {
    const rows = await db.select().from(followups).orderBy(desc(followups.createdAt));
    res.json(rows);
  } catch (error) {
    console.error('Get followups error:', error);
    res.status(500).json({ error: 'Failed to load follow-ups' });
  }
});

router.post('/followups', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const [created] = await db
      .insert(followups)
      .values({
        customerId: body.customerId ? Number(body.customerId) : null,
        leadId: body.leadId ? Number(body.leadId) : null,
        employeeId: req.auth!.employeeId,
        followupType: String(body.followupType || 'Call'),
        scheduledDate: String(body.scheduledDate || new Date().toISOString().slice(0, 10)),
        status: String(body.status || 'completed'),
        conversationSummary: String(body.conversationSummary || ''),
        nextActionDate: body.nextActionDate || null,
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    console.error('Create followup error:', error);
    res.status(500).json({ error: 'Failed to log follow-up' });
  }
});

// ==================== NOTIFICATIONS ====================

router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const all = await db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(50);
    const filtered = all.filter(
      (n) => n.userId === req.auth!.userId || n.targetRole === req.auth!.role
    );
    res.json(filtered);
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications' });
  }
});

router.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Notification not found' });
    }
    if (existing.userId !== req.auth!.userId && existing.targetRole !== req.auth!.role) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id))
      .returning();
    res.json(updated);
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Failed to update notification' });
  }
});

// ==================== SUPPORT TICKETS ====================

router.get('/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt));
    if (req.auth!.role === 'customer') {
      rows = rows.filter(
        (t) => t.raisedByUserId === req.auth!.userId || t.customerId === req.auth!.customerId
      );
    } else if (req.auth!.role === 'partner') {
      rows = rows.filter(
        (t) => t.raisedByUserId === req.auth!.userId || t.partnerId === req.auth!.partnerId
      );
    }
    res.json(rows);
  } catch (error) {
    console.error('Get tickets error:', error);
    res.status(500).json({ error: 'Failed to load support tickets' });
  }
});

router.post('/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    if (!body.subject || !body.category || !body.description) {
      return res.status(400).json({ error: 'Subject, Category, and Description are required.' });
    }
    const [created] = await db
      .insert(supportTickets)
      .values({
        ticketNumber: `MSI-TKT-${Date.now().toString().slice(-5)}`,
        raisedByUserId: req.auth!.userId,
        customerId: req.auth!.customerId || (body.customerId ? Number(body.customerId) : null),
        partnerId: req.auth!.partnerId || (body.partnerId ? Number(body.partnerId) : null),
        subject: String(body.subject).trim(),
        category: String(body.category),
        description: String(body.description).trim(),
        priority: String(body.priority || 'medium'),
        status: 'Open',
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Create ticket error:', error);
    res.status(500).json({ error: 'Failed to create support ticket' });
  }
});

router.patch('/tickets/:id', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [updated] = await db
      .update(supportTickets)
      .set({
        ...(body.status ? { status: body.status } : {}),
        ...(body.resolutionNotes !== undefined ? { resolutionNotes: body.resolutionNotes } : {}),
        ...(body.assignedEmployeeId !== undefined ? { assignedEmployeeId: Number(body.assignedEmployeeId) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, id))
      .returning();

    res.json(updated);
  } catch (error) {
    console.error('Update ticket error:', error);
    res.status(500).json({ error: 'Failed to update ticket' });
  }
});

// ==================== BUSINESS ANALYTICS & 12 REPORTS ====================

router.get('/reports-export/:type', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const reportType = String(req.params.type);
    const [
      allCustomers,
      allPartners,
      allEmployees,
      allPayments,
      allSubs,
      allPackages,
      allAnalyses,
      allDisputes,
      allCommissions,
      allFollowups,
      allTasks,
    ] = await Promise.all([
      db.select().from(customerProfiles),
      db.select().from(partnerProfiles),
      db.select().from(employeeProfiles),
      db.select().from(payments),
      db.select().from(customerSubscriptions),
      db.select().from(servicePackages),
      db.select().from(reportAnalysis),
      db.select().from(disputes),
      db.select().from(partnerCommissions),
      db.select().from(followups),
      db.select().from(tasks),
    ]);

    const custMap = new Map(allCustomers.map((c) => [c.id, c]));
    const pkgMap = new Map(allPackages.map((p) => [p.id, p]));
    const partnerMap = new Map(allPartners.map((p) => [p.id, p]));

    let rows: Record<string, unknown>[] = [];
    let title = 'Report';

    switch (reportType) {
      case 'customer_registration':
        title = 'Customer Registration Report';
        rows = allCustomers.map((c) => ({
          CustomerID: c.customerCode,
          Name: c.fullName,
          Mobile: c.mobile,
          Email: c.email,
          PAN: maskPan(c.panNumber),
          City: c.city || '—',
          State: c.state || '—',
          Source: c.customerSource,
          Status: c.status,
          RegistrationDate: c.registrationDate,
        }));
        break;
      case 'partner_performance':
        title = 'Partner Performance Report';
        rows = allPartners.map((p) => ({
          PartnerID: p.partnerCode,
          FirmName: p.firmName,
          PartnerName: p.fullName,
          State: p.state,
          KYCStatus: p.kycStatus,
          Status: p.partnerStatus,
          CustomersOnboarded: allCustomers.filter((c) => c.assignedPartnerId === p.id).length,
          TotalCommissionINR: allCommissions
            .filter((cm) => cm.partnerId === p.id)
            .reduce((s, cm) => s + Number(cm.commissionAmount), 0)
            .toFixed(2),
        }));
        break;
      case 'employee_performance':
        title = 'Employee Performance Report';
        rows = allEmployees.map((e) => ({
          EmployeeID: e.employeeCode,
          Name: e.fullName,
          Role: e.role,
          AssignedCustomers: allCustomers.filter((c) => c.assignedEmployeeId === e.id).length,
          CompletedTasks: allTasks.filter((t) => t.assignedToEmployeeId === e.id && t.status === 'completed').length,
          PendingTasks: allTasks.filter((t) => t.assignedToEmployeeId === e.id && t.status !== 'completed').length,
          Status: e.status,
        }));
        break;
      case 'daily_sales':
      case 'monthly_revenue':
        title = reportType === 'daily_sales' ? 'Daily Sales Report' : 'Monthly Revenue Report';
        rows = allPayments
          .filter((p) => p.verificationStatus === 'verified')
          .map((p) => ({
            PaymentCode: p.paymentCode,
            Customer: custMap.get(p.customerId)?.fullName || String(p.customerId),
            Mode: p.paymentMode,
            Reference: p.transactionReference,
            BaseAmountINR: p.amount,
            GSTINR: p.gstAmount,
            TotalAmountINR: p.totalAmount,
            PaymentDate: p.paymentDate,
          }));
        break;
      case 'package_sales':
        title = 'Package Sales Report';
        rows = allSubs.map((s) => ({
          SubscriptionCode: s.subscriptionCode,
          Customer: custMap.get(s.customerId)?.fullName || String(s.customerId),
          Package: pkgMap.get(s.packageId)?.name || String(s.packageId),
          TotalAmountINR: s.totalAmount,
          PaymentStatus: s.paymentStatus,
          ServiceStatus: s.serviceStatus,
          StartDate: s.startDate,
          ExpiryDate: s.expiryDate,
        }));
        break;
      case 'pending_payment':
        title = 'Pending Payment Report';
        rows = allPayments
          .filter((p) => p.verificationStatus === 'pending')
          .map((p) => ({
            PaymentCode: p.paymentCode,
            Customer: custMap.get(p.customerId)?.fullName || String(p.customerId),
            Mode: p.paymentMode,
            Reference: p.transactionReference,
            TotalAmountINR: p.totalAmount,
            PaymentDate: p.paymentDate,
            Status: p.verificationStatus,
          }));
        break;
      case 'credit_analysis':
        title = 'Credit Analysis Report';
        rows = allAnalyses.map((a) => ({
          AnalysisCode: a.analysisCode,
          Customer: custMap.get(a.customerId)?.fullName || String(a.customerId),
          Status: a.status,
          AccountsReviewed: a.totalAccountsReviewed,
          ErrorsIdentified: a.totalErrorsIdentified,
          CreatedAt: a.createdAt.toISOString().slice(0, 10),
        }));
        break;
      case 'dispute_tracking':
        title = 'Dispute Tracking Report';
        rows = allDisputes.map((d) => ({
          DisputeCode: d.disputeCode,
          Customer: custMap.get(d.customerId)?.fullName || String(d.customerId),
          Bureau: d.bureauName,
          BankNBFC: d.bankName,
          Category: d.disputeCategory,
          Status: d.status,
          SubmissionDate: d.submissionDate || 'Not Submitted',
          ReferenceNo: d.referenceNumber || '—',
        }));
        break;
      case 'customer_service':
        title = 'Customer Service Report';
        rows = allCustomers.map((c) => ({
          CustomerCode: c.customerCode,
          Name: c.fullName,
          ServiceStatus: c.status,
          DisputesCount: allDisputes.filter((d) => d.customerId === c.id).length,
          AnalysesCount: allAnalyses.filter((a) => a.customerId === c.id).length,
          RegistrationDate: c.registrationDate,
        }));
        break;
      case 'commission_report':
        title = 'Partner Commission Report';
        rows = allCommissions.map((cm) => ({
          CommissionCode: cm.commissionCode,
          Partner: partnerMap.get(cm.partnerId)?.firmName || String(cm.partnerId),
          Customer: custMap.get(cm.customerId)?.fullName || String(cm.customerId),
          Rate: `${cm.commissionRate}%`,
          BaseAmountINR: cm.baseAmount,
          CommissionINR: cm.commissionAmount,
          Status: cm.status,
        }));
        break;
      case 'followup_report':
        title = 'Follow-up Report';
        rows = allFollowups.map((f) => ({
          ID: f.id,
          Customer: f.customerId ? custMap.get(f.customerId)?.fullName || String(f.customerId) : 'Lead Follow-up',
          Type: f.followupType,
          ScheduledDate: f.scheduledDate,
          Status: f.status,
          Summary: f.conversationSummary,
          NextActionDate: f.nextActionDate || '—',
        }));
        break;
      default:
        return res.status(400).json({ error: 'Unknown report type requested.' });
    }

    res.json({ title, generatedAt: new Date().toISOString(), rows });
  } catch (error) {
    console.error('Report export error:', error);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

// ==================== ADMIN SETTINGS, AUDIT LOGS, BACKUP & DEMO SANDBOX ====================

router.get('/settings', requireAuth, async (_req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const rows = await db.select().from(systemSettings);
    const map: Record<string, unknown> = {};
    for (const r of rows) {
      map[r.settingKey] = r.settingValue;
    }
    res.json(map);
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

router.put('/settings/:key', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const key = String(req.params.key);
    const value = req.body as Record<string, unknown>;
    const [updated] = await db
      .insert(systemSettings)
      .values({
        settingKey: key,
        settingValue: value,
        updatedBy: req.auth!.userId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValue: value,
          updatedBy: req.auth!.userId,
          updatedAt: new Date(),
        },
      })
      .returning();

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'SETTINGS_UPDATED',
      entityType: 'system_settings',
      entityId: key,
      ipAddress: req.ip,
    });

    res.json(updated);
  } catch (error) {
    console.error('Update setting error:', error);
    res.status(500).json({ error: 'Failed to save setting' });
  }
});

router.get('/audit-logs', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(150);
    res.json(rows);
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ error: 'Failed to load audit logs' });
  }
});

router.get('/backup-export', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const [customers, partners, employees, packages, subscriptions, reports, disputeList, paymentList, settings] =
      await Promise.all([
        db.select().from(customerProfiles),
        db.select().from(partnerProfiles),
        db.select().from(employeeProfiles),
        db.select().from(servicePackages),
        db.select().from(customerSubscriptions),
        db.select().from(creditReports),
        db.select().from(disputes),
        db.select().from(payments),
        db.select().from(systemSettings),
      ]);

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'DATABASE_BACKUP_EXPORTED',
      entityType: 'system',
      ipAddress: req.ip,
    });

    res.json({
      exportedAt: new Date().toISOString(),
      exportedBy: req.auth!.email,
      data: {
        customers,
        partners,
        employees,
        packages,
        subscriptions,
        reports,
        disputes: disputeList,
        payments: paymentList,
        settings,
      },
    });
  } catch (error) {
    console.error('Backup export error:', error);
    res.status(500).json({ error: 'Backup export failed' });
  }
});

router.post('/demo-sandbox/load', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const result = await loadDemoSandboxData(req.auth!.userId);
    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'DEMO_SANDBOX_LOADED',
      entityType: 'system',
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (error) {
    console.error('Demo load error:', error);
    res.status(500).json({ error: 'Failed to load demo sandbox data' });
  }
});

router.post('/demo-sandbox/clear', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const result = await clearDemoSandboxData();
    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'DEMO_SANDBOX_CLEARED',
      entityType: 'system',
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (error) {
    console.error('Demo clear error:', error);
    res.status(500).json({ error: 'Failed to clear demo sandbox data' });
  }
});

export default router;
