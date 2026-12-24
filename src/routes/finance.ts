import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  commissionPayments,
  customerProfiles,
  customerSubscriptions,
  invoices,
  notifications,
  partnerCommissions,
  partnerProfiles,
  payments,
  refunds,
  servicePackages,
} from '../db/schema.ts';
import { ensureBaseCatalogAndSettings } from '../db/seed.ts';
import { AuthRequest, logAudit, requireAuth, requireRole } from '../middleware/auth.ts';

const router = Router();

function canVerifyAccounts(req: AuthRequest): boolean {
  if (!req.auth) return false;
  if (req.auth.role === 'admin') return true;
  if (
    req.auth.role === 'employee' &&
    (req.auth.employeeRole === 'Accounts Executive' || req.auth.employeeRole === 'Team Manager')
  ) {
    return true;
  }
  return false;
}

// ==================== SERVICE PACKAGES ====================

router.get('/packages', async (_req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const rows = await db.select().from(servicePackages).orderBy(servicePackages.id);
    res.json(rows);
  } catch (error) {
    console.error('Get packages error:', error);
    res.status(500).json({ error: 'Failed to load service packages' });
  }
});

router.post('/packages', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    if (!body.name || !body.basePrice || !body.category) {
      return res.status(400).json({ error: 'Package Name, Category, and Base Price are required.' });
    }
    const packageCode = body.packageCode || `PKG-${Date.now().toString().slice(-4)}`;
    const [created] = await db
      .insert(servicePackages)
      .values({
        packageCode,
        name: String(body.name).trim(),
        category: String(body.category),
        bureausCovered: String(body.bureausCovered || 'Single Bureau'),
        basePrice: String(Number(body.basePrice).toFixed(2)),
        gstPercent: String(Number(body.gstPercent ?? 18).toFixed(2)),
        validityDays: Number(body.validityDays || 90),
        validityLabel: String(body.validityLabel || '3 Months'),
        cashbackGuarantee: Boolean(body.cashbackGuarantee),
        features: Array.isArray(body.features) ? body.features : [],
        defaultCommissionPercent: String(Number(body.defaultCommissionPercent ?? 15).toFixed(2)),
        isActive: body.isActive !== false,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Create package error:', error);
    res.status(500).json({ error: 'Failed to create package' });
  }
});

router.patch('/packages/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [updated] = await db
      .update(servicePackages)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.basePrice !== undefined ? { basePrice: Number(body.basePrice).toFixed(2) } : {}),
        ...(body.gstPercent !== undefined ? { gstPercent: Number(body.gstPercent).toFixed(2) } : {}),
        ...(body.validityDays !== undefined ? { validityDays: Number(body.validityDays) } : {}),
        ...(body.validityLabel !== undefined ? { validityLabel: body.validityLabel } : {}),
        ...(body.defaultCommissionPercent !== undefined
          ? { defaultCommissionPercent: Number(body.defaultCommissionPercent).toFixed(2) }
          : {}),
        ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
        ...(Array.isArray(body.features) ? { features: body.features } : {}),
        updatedAt: new Date(),
      })
      .where(eq(servicePackages.id, id))
      .returning();
    res.json(updated);
  } catch (error) {
    console.error('Update package error:', error);
    res.status(500).json({ error: 'Failed to update package' });
  }
});

// ==================== SUBSCRIPTIONS ====================

router.get('/subscriptions', requireAuth, async (req: AuthRequest, res) => {
  try {
    let subs = await db.select().from(customerSubscriptions).orderBy(desc(customerSubscriptions.createdAt));
    if (req.auth!.role === 'customer') {
      subs = subs.filter((s) => s.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      subs = subs.filter((s) => s.assignedPartnerId === req.auth!.partnerId);
    }
    res.json(subs);
  } catch (error) {
    console.error('Get subscriptions error:', error);
    res.status(500).json({ error: 'Failed to load subscriptions' });
  }
});

router.post('/subscriptions', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const customerId = Number(body.customerId);
    const packageId = Number(body.packageId);

    const [customer] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.id, customerId))
      .limit(1);
    const [pkg] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, packageId))
      .limit(1);

    if (!customer || !pkg) {
      return res.status(404).json({ error: 'Customer or Service Package not found.' });
    }
    if (req.auth!.role === 'partner' && customer.assignedPartnerId !== req.auth!.partnerId) {
      return res.status(403).json({ error: 'Access denied to assign packages to another partner customer.' });
    }

    const baseAmt = Number(pkg.basePrice);
    const discountAmt = Math.max(0, Number(body.discountAmount || 0));
    const taxable = Math.max(0, baseAmt - discountAmt);
    const gstRate = Number(pkg.gstPercent || 18);
    const gstAmt = Math.round(taxable * (gstRate / 100) * 100) / 100;
    const totalAmt = Math.round((taxable + gstAmt) * 100) / 100;

    const startDate = body.startDate || new Date().toISOString().slice(0, 10);
    const expiryDt = new Date(startDate);
    expiryDt.setDate(expiryDt.getDate() + pkg.validityDays);
    const expiryDate = body.expiryDate || expiryDt.toISOString().slice(0, 10);

    const subscriptionCode = `SUB-${customer.customerCode.split('-').pop()}-${Date.now().toString().slice(-4)}`;

    const [created] = await db
      .insert(customerSubscriptions)
      .values({
        subscriptionCode,
        customerId,
        packageId,
        packageAmount: baseAmt.toFixed(2),
        discountAmount: discountAmt.toFixed(2),
        gstAmount: gstAmt.toFixed(2),
        totalAmount: totalAmt.toFixed(2),
        paymentStatus: 'pending',
        serviceStatus: 'active',
        startDate,
        expiryDate,
        assignedPartnerId:
          req.auth!.role === 'partner'
            ? req.auth!.partnerId
            : body.assignedPartnerId
            ? Number(body.assignedPartnerId)
            : customer.assignedPartnerId,
        assignedEmployeeId: body.assignedEmployeeId
          ? Number(body.assignedEmployeeId)
          : customer.assignedEmployeeId,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Create subscription error:', error);
    res.status(500).json({ error: 'Failed to assign package' });
  }
});

// ==================== PAYMENTS & INVOICES ====================

router.get('/payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
    if (req.auth!.role === 'customer') {
      rows = rows.filter((p) => p.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      const partnerCustomers = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.assignedPartnerId, req.auth!.partnerId!));
      const allowedIds = new Set(partnerCustomers.map((c) => c.id));
      rows = rows.filter((p) => allowedIds.has(p.customerId));
    }
    res.json(rows);
  } catch (error) {
    console.error('Get payments error:', error);
    res.status(500).json({ error: 'Failed to load payments' });
  }
});

router.post('/payments', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const customerId = Number(body.customerId);
    const amount = Number(body.amount);
    const gstAmount = Number(body.gstAmount ?? Math.round(amount * 0.18 * 100) / 100);
    const totalAmount = Number(body.totalAmount ?? amount + gstAmount);

    if (!customerId || !amount || !body.paymentMode || !body.transactionReference) {
      return res.status(400).json({
        error: 'Customer, Amount, Payment Mode, and Transaction Reference are required.',
      });
    }

    const paymentCode = `PAY-${Date.now().toString().slice(-6)}`;
    const [created] = await db
      .insert(payments)
      .values({
        paymentCode,
        customerId,
        subscriptionId: body.subscriptionId ? Number(body.subscriptionId) : null,
        amount: amount.toFixed(2),
        gstAmount: gstAmount.toFixed(2),
        totalAmount: totalAmount.toFixed(2),
        paymentMode: String(body.paymentMode),
        transactionReference: String(body.transactionReference).trim(),
        paymentDate: body.paymentDate || new Date().toISOString().slice(0, 10),
        verificationStatus: 'pending',
        notes: body.notes || null,
        createdBy: req.auth!.userId,
      })
      .returning();

    await db.insert(notifications).values({
      targetRole: 'admin',
      eventType: 'Payment Received',
      title: `Payment Recorded: ${paymentCode}`,
      message: `₹${totalAmount.toFixed(2)} via ${body.paymentMode} awaiting Accounts verification.`,
      entityType: 'payment',
      entityId: created.id,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create payment error:', error);
    res.status(500).json({ error: 'Failed to record payment' });
  }
});

// Payment Verification (Admin / Accounts Executive only) -> Triggers Invoice & Partner Commission
router.post('/payments/:id/verify', requireAuth, async (req: AuthRequest, res) => {
  if (!canVerifyAccounts(req)) {
    return res.status(403).json({
      error: 'Only Admin or authorized Accounts Executive can verify payments.',
    });
  }

  try {
    const id = Number(req.params.id);
    const { status } = req.body as { status: 'verified' | 'rejected' };
    const [payment] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
    if (!payment) return res.status(404).json({ error: 'Payment record not found' });

    const [updated] = await db
      .update(payments)
      .set({
        verificationStatus: status,
        verifiedBy: req.auth!.userId,
        verifiedAt: new Date(),
      })
      .where(eq(payments.id, id))
      .returning();

    if (status === 'verified') {
      if (payment.subscriptionId) {
        await db
          .update(customerSubscriptions)
          .set({ paymentStatus: 'paid', updatedAt: new Date() })
          .where(eq(customerSubscriptions.id, payment.subscriptionId));
      }

      const [customer] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.id, payment.customerId))
        .limit(1);

      // Generate GST Invoice if not already issued
      const existingInv = await db.select().from(invoices).where(eq(invoices.paymentId, payment.id)).limit(1);
      if (existingInv.length === 0) {
        const gstAmt = Number(payment.gstAmount || 0);
        const sameState = (customer?.state || '').toLowerCase() === 'andhra pradesh';
        await db.insert(invoices).values({
          invoiceNumber: `INV-MSI-${Date.now().toString().slice(-6)}`,
          paymentId: payment.id,
          customerId: payment.customerId,
          subscriptionId: payment.subscriptionId,
          subtotal: payment.amount,
          discountAmount: '0.00',
          gstRate: '18.00',
          cgstAmount: sameState ? (gstAmt / 2).toFixed(2) : '0.00',
          sgstAmount: sameState ? (gstAmt / 2).toFixed(2) : '0.00',
          igstAmount: sameState ? '0.00' : gstAmt.toFixed(2),
          totalAmount: payment.totalAmount,
          status: 'paid',
        });
      }

      // Calculate Partner Commission ONLY after payment verification
      const partnerId = customer?.assignedPartnerId;
      if (partnerId) {
        const existingComm = await db
          .select()
          .from(partnerCommissions)
          .where(eq(partnerCommissions.paymentId, payment.id))
          .limit(1);
        if (existingComm.length === 0) {
          const [partner] = await db
            .select()
            .from(partnerProfiles)
            .where(eq(partnerProfiles.id, partnerId))
            .limit(1);
          if (partner && partner.partnerStatus === 'active') {
            const baseAmt = Number(payment.amount);
            const rate = Number(partner.commissionRate || 15);
            const commAmt =
              partner.commissionType === 'fixed'
                ? rate
                : Math.round(baseAmt * (rate / 100) * 100) / 100;

            await db.insert(partnerCommissions).values({
              commissionCode: `COM-${Date.now().toString().slice(-6)}`,
              partnerId,
              customerId: payment.customerId,
              subscriptionId: payment.subscriptionId,
              paymentId: payment.id,
              commissionType: partner.commissionType,
              commissionRate: rate.toFixed(2),
              baseAmount: baseAmt.toFixed(2),
              commissionAmount: commAmt.toFixed(2),
              status: 'pending',
            });
          }
        }
      }
    }

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: `PAYMENT_${status.toUpperCase()}`,
      entityType: 'payments',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json(updated);
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Failed to verify payment' });
  }
});

router.get('/invoices', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(invoices).orderBy(desc(invoices.issuedAt));
    if (req.auth!.role === 'customer') {
      rows = rows.filter((i) => i.customerId === req.auth!.customerId);
    } else if (req.auth!.role === 'partner') {
      const partnerCustomers = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.assignedPartnerId, req.auth!.partnerId!));
      const allowedIds = new Set(partnerCustomers.map((c) => c.id));
      rows = rows.filter((i) => allowedIds.has(i.customerId));
    }
    res.json(rows);
  } catch (error) {
    console.error('Get invoices error:', error);
    res.status(500).json({ error: 'Failed to load invoices' });
  }
});

// ==================== REFUNDS ====================

router.get('/refunds', requireAuth, requireRole('admin', 'employee'), async (_req, res) => {
  try {
    const rows = await db.select().from(refunds).orderBy(desc(refunds.createdAt));
    res.json(rows);
  } catch (error) {
    console.error('Get refunds error:', error);
    res.status(500).json({ error: 'Failed to load refunds' });
  }
});

router.post('/refunds', requireAuth, async (req: AuthRequest, res) => {
  if (!canVerifyAccounts(req)) {
    return res.status(403).json({ error: 'Only Admin or Accounts Executive can initiate/approve refunds.' });
  }
  try {
    const body = req.body as Record<string, any>;
    const [created] = await db
      .insert(refunds)
      .values({
        refundCode: `RFD-${Date.now().toString().slice(-6)}`,
        paymentId: Number(body.paymentId),
        customerId: Number(body.customerId),
        refundAmount: Number(body.refundAmount).toFixed(2),
        reason: String(body.reason || 'Service Guarantee / Cancellation'),
        status: 'approved',
        approvedBy: req.auth!.userId,
        processedAt: new Date(),
        referenceNumber: body.referenceNumber || `REF-${Date.now().toString().slice(-5)}`,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Create refund error:', error);
    res.status(500).json({ error: 'Failed to record refund' });
  }
});

// ==================== PARTNER COMMISSIONS ====================

router.get('/commissions', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(partnerCommissions).orderBy(desc(partnerCommissions.createdAt));
    if (req.auth!.role === 'partner') {
      rows = rows.filter((c) => c.partnerId === req.auth!.partnerId);
    } else if (req.auth!.role === 'customer') {
      return res.status(403).json({ error: 'Access denied' });
    }
    const payouts = await db.select().from(commissionPayments);
    res.json(
      rows.map((c) => ({
        ...c,
        payouts: payouts.filter((p) => p.commissionId === c.id),
      }))
    );
  } catch (error) {
    console.error('Get commissions error:', error);
    res.status(500).json({ error: 'Failed to load commissions' });
  }
});

router.post('/commissions/:id/approve', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [updated] = await db
      .update(partnerCommissions)
      .set({ status: 'approved', approvedBy: req.auth!.userId, approvedAt: new Date() })
      .where(eq(partnerCommissions.id, id))
      .returning();

    if (updated) {
      const [partner] = await db
        .select()
        .from(partnerProfiles)
        .where(eq(partnerProfiles.id, updated.partnerId))
        .limit(1);
      if (partner) {
        await db.insert(notifications).values({
          userId: partner.userId,
          targetRole: 'partner',
          eventType: 'Commission Approved',
          title: `Commission Approved: ${updated.commissionCode}`,
          message: `₹${updated.commissionAmount} commission has been approved for payout.`,
          entityType: 'commission',
          entityId: updated.id,
        });
      }
    }

    res.json(updated);
  } catch (error) {
    console.error('Approve commission error:', error);
    res.status(500).json({ error: 'Failed to approve commission' });
  }
});

router.post('/commissions/:id/payout', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [comm] = await db.select().from(partnerCommissions).where(eq(partnerCommissions.id, id)).limit(1);
    if (!comm) return res.status(404).json({ error: 'Commission not found' });

    const [payout] = await db
      .insert(commissionPayments)
      .values({
        payoutCode: `POUT-${Date.now().toString().slice(-6)}`,
        partnerId: comm.partnerId,
        commissionId: comm.id,
        amountPaid: comm.commissionAmount,
        paymentMode: String(body.paymentMode || 'Bank Transfer'),
        paymentReference: String(body.paymentReference || `UTR-${Date.now().toString().slice(-6)}`),
        paymentDate: body.paymentDate || new Date().toISOString().slice(0, 10),
        remarks: body.remarks || null,
        paidBy: req.auth!.userId,
      })
      .returning();

    await db
      .update(partnerCommissions)
      .set({ status: 'paid' })
      .where(eq(partnerCommissions.id, id));

    res.status(201).json(payout);
  } catch (error) {
    console.error('Commission payout error:', error);
    res.status(500).json({ error: 'Failed to record commission payout' });
  }
});

export default router;
