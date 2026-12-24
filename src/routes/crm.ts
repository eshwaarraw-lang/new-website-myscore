import { Router } from 'express';
import crypto from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  customerAssignments,
  customerDocuments,
  customerProfiles,
  disputes,
  employeeProfiles,
  followups,
  leads,
  notifications,
  partnerProfiles,
  payments,
  tasks,
  userRoles,
  users,
} from '../db/schema.ts';
import { hashPassword, maskPan } from '../lib/security.ts';
import { AuthRequest, logAudit, requireAuth, requireRole } from '../middleware/auth.ts';

const router = Router();

// ==================== CUSTOMERS ====================

router.get('/customers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { search, status } = req.query as { search?: string; status?: string };
    let rows = await db.select().from(customerProfiles).orderBy(desc(customerProfiles.createdAt));

    if (req.auth!.role === 'partner') {
      rows = rows.filter((c) => c.assignedPartnerId === req.auth!.partnerId);
    } else if (req.auth!.role === 'customer') {
      rows = rows.filter((c) => c.id === req.auth!.customerId);
    }

    if (status && status !== 'all') {
      rows = rows.filter((c) => c.status === status);
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q) ||
          c.mobile.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q)
      );
    }

    const maskedRows = rows.map((c) => ({
      ...c,
      panMasked: maskPan(c.panNumber),
      panNumber: undefined, // Masked by default in list views
    }));

    res.json(maskedRows);
  } catch (error) {
    console.error('Get customers error:', error);
    res.status(500).json({ error: 'Failed to load customers' });
  }
});

router.get('/customers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [cust] = await db.select().from(customerProfiles).where(eq(customerProfiles.id, id)).limit(1);
    if (!cust) return res.status(404).json({ error: 'Customer not found' });

    if (req.auth!.role === 'partner' && cust.assignedPartnerId !== req.auth!.partnerId) {
      return res.status(403).json({ error: 'Access denied to other partner customer records' });
    }
    if (req.auth!.role === 'customer' && cust.id !== req.auth!.customerId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const [docs, fups, custDisputes, custPayments] = await Promise.all([
      db.select().from(customerDocuments).where(eq(customerDocuments.customerId, id)),
      db.select().from(followups).where(eq(followups.customerId, id)),
      db.select().from(disputes).where(eq(disputes.customerId, id)),
      db.select().from(payments).where(eq(payments.customerId, id)),
    ]);

    const revealFullPan = req.query.revealPan === 'true' && (req.auth!.role === 'admin' || req.auth!.role === 'employee');
    if (revealFullPan) {
      await logAudit({
        userId: req.auth!.userId,
        userEmail: req.auth!.email,
        userRole: req.auth!.role,
        action: 'PAN_REVEALED',
        entityType: 'customer_profiles',
        entityId: id,
        ipAddress: req.ip,
      });
    }

    res.json({
      customer: {
        ...cust,
        panMasked: maskPan(cust.panNumber),
        panNumber: revealFullPan ? cust.panNumber : maskPan(cust.panNumber),
      },
      documents: docs,
      followups: fups,
      disputes: custDisputes,
      payments: custPayments,
    });
  } catch (error) {
    console.error('Get customer detail error:', error);
    res.status(500).json({ error: 'Failed to load customer details' });
  }
});

router.post('/customers', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const fullName = String(body.fullName || '').trim();
    const mobile = String(body.mobile || '').trim();
    const email = String(body.email || '').trim().toLowerCase();

    if (!fullName || !mobile || !email) {
      return res.status(400).json({ error: 'Full Name, Mobile Number, and Email Address are mandatory.' });
    }

    // Duplicate mobile and email detection
    const [dupMobile] = await db.select().from(customerProfiles).where(eq(customerProfiles.mobile, mobile)).limit(1);
    if (dupMobile) {
      return res.status(409).json({
        error: `Duplicate mobile detected: Already registered under ${dupMobile.customerCode} (${dupMobile.fullName}).`,
      });
    }
    const [dupEmail] = await db.select().from(customerProfiles).where(eq(customerProfiles.email, email)).limit(1);
    if (dupEmail) {
      return res.status(409).json({
        error: `Duplicate email detected: Already registered under ${dupEmail.customerCode} (${dupEmail.fullName}).`,
      });
    }

    // Create portal user account for customer if not exists
    let [existingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!existingUser) {
      const uid = `cust-${crypto.randomUUID()}`;
      const [u] = await db
        .insert(users)
        .values({
          uid,
          email,
          fullName,
          mobile,
          passwordHash: body.portalPassword ? hashPassword(String(body.portalPassword)) : null,
        })
        .returning();
      existingUser = u;
      await db.insert(userRoles).values({
        userId: u.id,
        role: 'customer',
        designation: 'Client',
        permissions: ['customer_portal'],
      });
    }

    const assignedPartnerId =
      req.auth!.role === 'partner'
        ? req.auth!.partnerId
        : body.assignedPartnerId
        ? Number(body.assignedPartnerId)
        : null;
    const assignedEmployeeId = body.assignedEmployeeId ? Number(body.assignedEmployeeId) : null;

    const customerCode = `MSI-CUST-${String(1000 + existingUser.id)}`;
    const [created] = await db
      .insert(customerProfiles)
      .values({
        userId: existingUser.id,
        customerCode,
        fullName,
        mobile,
        whatsappNumber: body.whatsappNumber ? String(body.whatsappNumber).trim() : mobile,
        email,
        dob: body.dob || null,
        panNumber: body.panNumber ? String(body.panNumber).trim().toUpperCase() : null,
        address: body.address || null,
        state: body.state || null,
        district: body.district || null,
        city: body.city || null,
        pinCode: body.pinCode || null,
        occupation: body.occupation || null,
        employmentType: body.employmentType || 'Salaried',
        customerSource: req.auth!.role === 'partner' ? 'Partner' : body.customerSource || 'Direct',
        assignedPartnerId,
        assignedEmployeeId,
        status: body.status || 'active',
        consentAccepted: body.consentAccepted !== false,
        notes: body.notes || null,
        registrationDate: body.registrationDate || new Date().toISOString().slice(0, 10),
      })
      .returning();

    if (assignedPartnerId || assignedEmployeeId) {
      await db.insert(customerAssignments).values({
        customerId: created.id,
        employeeId: assignedEmployeeId,
        partnerId: assignedPartnerId,
        assignedBy: req.auth!.userId,
      });
    }

    await db.insert(notifications).values({
      targetRole: 'admin',
      eventType: 'New Customer Registration',
      title: `New Customer: ${created.fullName}`,
      message: `${created.customerCode} registered by ${req.auth!.fullName} (${req.auth!.role}).`,
      entityType: 'customer',
      entityId: created.id,
    });

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'CUSTOMER_CREATED',
      entityType: 'customer_profiles',
      entityId: created.id,
      ipAddress: req.ip,
    });

    res.status(201).json({ ...created, panMasked: maskPan(created.panNumber), panNumber: undefined });
  } catch (error) {
    console.error('Create customer error:', error);
    res.status(500).json({ error: 'Failed to create customer' });
  }
});

router.patch('/customers/:id', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(customerProfiles).where(eq(customerProfiles.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    if (req.auth!.role === 'partner' && existing.assignedPartnerId !== req.auth!.partnerId) {
      return res.status(403).json({ error: 'Partners can only update their own assigned customers.' });
    }

    const body = req.body as Record<string, any>;
    const updates: Record<string, any> = { updatedAt: new Date() };
    const allowedFields = [
      'fullName',
      'whatsappNumber',
      'dob',
      'address',
      'state',
      'district',
      'city',
      'pinCode',
      'occupation',
      'employmentType',
      'notes',
    ];
    for (const f of allowedFields) {
      if (body[f] !== undefined) updates[f] = body[f];
    }
    if (body.panNumber && !String(body.panNumber).includes('*')) {
      updates.panNumber = String(body.panNumber).trim().toUpperCase();
    }
    if (req.auth!.role === 'admin' || req.auth!.role === 'employee') {
      if (body.status) updates.status = body.status;
      if (body.assignedEmployeeId !== undefined) {
        updates.assignedEmployeeId = body.assignedEmployeeId ? Number(body.assignedEmployeeId) : null;
      }
      if (body.assignedPartnerId !== undefined) {
        updates.assignedPartnerId = body.assignedPartnerId ? Number(body.assignedPartnerId) : null;
      }
    }

    const [updated] = await db
      .update(customerProfiles)
      .set(updates)
      .where(eq(customerProfiles.id, id))
      .returning();

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'CUSTOMER_UPDATED',
      entityType: 'customer_profiles',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ ...updated, panMasked: maskPan(updated.panNumber), panNumber: undefined });
  } catch (error) {
    console.error('Update customer error:', error);
    res.status(500).json({ error: 'Failed to update customer' });
  }
});

// ==================== PARTNERS ====================

router.get('/partners', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(partnerProfiles).orderBy(desc(partnerProfiles.createdAt));
    if (req.auth!.role === 'partner') {
      rows = rows.filter((p) => p.id === req.auth!.partnerId);
    } else if (req.auth!.role === 'customer') {
      return res.status(403).json({ error: 'Customers cannot access partner records.' });
    }
    res.json(
      rows.map((p) => ({
        ...p,
        panMasked: maskPan(p.panNumber),
        panNumber: req.auth!.role === 'admin' ? p.panNumber : maskPan(p.panNumber),
      }))
    );
  } catch (error) {
    console.error('Get partners error:', error);
    res.status(500).json({ error: 'Failed to load partners' });
  }
});

router.post('/partners', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanMobile = String(body.mobile || '').trim();
    if (!body.fullName || !cleanMobile || !cleanEmail || !body.firmName || !body.panNumber) {
      return res.status(400).json({ error: 'Full Name, Mobile, Email, PAN, and Firm Name are required.' });
    }

    const [dupEmail] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (dupEmail) return res.status(409).json({ error: 'Email is already registered.' });

    const uid = `partner-${crypto.randomUUID()}`;
    const [newUser] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: String(body.fullName).trim(),
        mobile: cleanMobile,
        passwordHash: body.password ? hashPassword(String(body.password)) : null,
      })
      .returning();

    await db.insert(userRoles).values({
      userId: newUser.id,
      role: 'partner',
      designation: 'Channel Partner',
      permissions: ['partner_portal'],
    });

    const partnerCode = `MSI-PTR-${String(1000 + newUser.id)}`;
    const [created] = await db
      .insert(partnerProfiles)
      .values({
        userId: newUser.id,
        partnerCode,
        fullName: String(body.fullName).trim(),
        mobile: cleanMobile,
        whatsappNumber: body.whatsappNumber || cleanMobile,
        email: cleanEmail,
        panNumber: String(body.panNumber).trim().toUpperCase(),
        firmName: String(body.firmName).trim(),
        businessAddress: String(body.businessAddress || 'India'),
        state: String(body.state || 'Andhra Pradesh'),
        district: String(body.district || 'Srikakulam'),
        bankAccountNumber: body.bankAccountNumber || null,
        ifscCode: body.ifscCode ? String(body.ifscCode).toUpperCase() : null,
        registrationDate: new Date().toISOString().slice(0, 10),
        kycStatus: body.kycStatus || 'verified',
        partnerStatus: body.partnerStatus || 'active',
        commissionType: body.commissionType || 'percentage',
        commissionRate: String(body.commissionRate || '15.00'),
        approvedBy: req.auth!.userId,
        approvedAt: new Date(),
      })
      .returning();

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'PARTNER_CREATED_BY_ADMIN',
      entityType: 'partner_profiles',
      entityId: created.id,
      ipAddress: req.ip,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create partner error:', error);
    res.status(500).json({ error: 'Failed to create partner' });
  }
});

router.patch('/partners/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const updates: Record<string, any> = { updatedAt: new Date() };
    if (body.kycStatus) updates.kycStatus = body.kycStatus;
    if (body.partnerStatus) {
      updates.partnerStatus = body.partnerStatus;
      if (body.partnerStatus === 'active') {
        updates.approvedBy = req.auth!.userId;
        updates.approvedAt = new Date();
      }
    }
    if (body.commissionType) updates.commissionType = body.commissionType;
    if (body.commissionRate !== undefined) updates.commissionRate = String(body.commissionRate);

    const [updated] = await db
      .update(partnerProfiles)
      .set(updates)
      .where(eq(partnerProfiles.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Partner not found' });

    if (body.partnerStatus === 'active') {
      await db.insert(notifications).values({
        userId: updated.userId,
        targetRole: 'partner',
        eventType: 'Partner Approved',
        title: 'Partner Account Activated',
        message: `Your MyscoreIndia Partner account (${updated.partnerCode}) has been approved and activated.`,
        entityType: 'partner',
        entityId: updated.id,
      });
    }

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'PARTNER_UPDATED',
      entityType: 'partner_profiles',
      entityId: id,
      details: updates,
      ipAddress: req.ip,
    });

    res.json(updated);
  } catch (error) {
    console.error('Update partner error:', error);
    res.status(500).json({ error: 'Failed to update partner' });
  }
});

// ==================== EMPLOYEES ====================

router.get('/employees', requireAuth, requireRole('admin', 'employee'), async (_req: AuthRequest, res) => {
  try {
    const [emps, allTasks, allCustomers] = await Promise.all([
      db.select().from(employeeProfiles).orderBy(desc(employeeProfiles.createdAt)),
      db.select().from(tasks),
      db.select().from(customerProfiles),
    ]);
    const enriched = emps.map((e) => ({
      ...e,
      assignedCustomersCount: allCustomers.filter((c) => c.assignedEmployeeId === e.id).length,
      completedTasksCount: allTasks.filter((t) => t.assignedToEmployeeId === e.id && t.status === 'completed').length,
      pendingTasksCount: allTasks.filter((t) => t.assignedToEmployeeId === e.id && t.status !== 'completed' && t.status !== 'cancelled').length,
    }));
    res.json(enriched);
  } catch (error) {
    console.error('Get employees error:', error);
    res.status(500).json({ error: 'Failed to load employees' });
  }
});

router.post('/employees', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanMobile = String(body.mobile || '').trim();
    if (!body.fullName || !cleanEmail || !cleanMobile || !body.role) {
      return res.status(400).json({ error: 'Full name, email, mobile, and designation role are required.' });
    }

    const [dup] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (dup) return res.status(409).json({ error: 'Email already exists.' });

    const uid = `emp-${crypto.randomUUID()}`;
    const [newUser] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: String(body.fullName).trim(),
        mobile: cleanMobile,
        passwordHash: body.password ? hashPassword(String(body.password)) : null,
      })
      .returning();

    await db.insert(userRoles).values({
      userId: newUser.id,
      role: 'employee',
      designation: String(body.role),
      permissions: ['employee_portal'],
    });

    const employeeCode = `MSI-EMP-${String(100 + newUser.id)}`;
    const [emp] = await db
      .insert(employeeProfiles)
      .values({
        userId: newUser.id,
        employeeCode,
        fullName: String(body.fullName).trim(),
        mobile: cleanMobile,
        email: cleanEmail,
        role: String(body.role),
        department: String(body.department || 'Credit Operations'),
        status: 'active',
        joiningDate: body.joiningDate || new Date().toISOString().slice(0, 10),
      })
      .returning();

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'EMPLOYEE_CREATED',
      entityType: 'employee_profiles',
      entityId: emp.id,
      ipAddress: req.ip,
    });

    res.status(201).json(emp);
  } catch (error) {
    console.error('Create employee error:', error);
    res.status(500).json({ error: 'Failed to create employee' });
  }
});

router.patch('/employees/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [updated] = await db
      .update(employeeProfiles)
      .set({
        role: body.role,
        department: body.department,
        status: body.status,
        updatedAt: new Date(),
      })
      .where(eq(employeeProfiles.id, id))
      .returning();

    if (updated && body.status) {
      await db
        .update(users)
        .set({ isActive: body.status === 'active' })
        .where(eq(users.id, updated.userId));
    }

    res.json(updated);
  } catch (error) {
    console.error('Update employee error:', error);
    res.status(500).json({ error: 'Failed to update employee' });
  }
});

// ==================== LEADS ====================

router.get('/leads', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(leads).orderBy(desc(leads.createdAt));
    if (req.auth!.role === 'partner') {
      rows = rows.filter((l) => l.assignedPartnerId === req.auth!.partnerId);
    }
    res.json(rows);
  } catch (error) {
    console.error('Get leads error:', error);
    res.status(500).json({ error: 'Failed to load leads' });
  }
});

router.post('/leads', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, any>;
    const mobile = String(body.mobile || '').trim();
    if (!body.fullName || !mobile || !body.source) {
      return res.status(400).json({ error: 'Full Name, Mobile Number, and Lead Source are required.' });
    }

    const [dupLead] = await db.select().from(leads).where(eq(leads.mobile, mobile)).limit(1);
    if (dupLead) {
      return res.status(409).json({
        error: `Duplicate lead detected: Mobile already exists under ${dupLead.leadCode} (${dupLead.fullName}).`,
      });
    }
    const [dupCust] = await db.select().from(customerProfiles).where(eq(customerProfiles.mobile, mobile)).limit(1);
    if (dupCust) {
      return res.status(409).json({
        error: `This mobile number is already an active Customer (${dupCust.customerCode}).`,
      });
    }

    const leadCode = `MSI-LEAD-${Date.now().toString().slice(-6)}`;
    const [created] = await db
      .insert(leads)
      .values({
        leadCode,
        fullName: String(body.fullName).trim(),
        mobile,
        whatsappNumber: body.whatsappNumber || mobile,
        email: body.email ? String(body.email).trim().toLowerCase() : null,
        city: body.city || null,
        state: body.state || null,
        source: String(body.source),
        status: body.status || 'New Lead',
        interestedPackageId: body.interestedPackageId ? Number(body.interestedPackageId) : null,
        assignedEmployeeId: body.assignedEmployeeId ? Number(body.assignedEmployeeId) : null,
        assignedPartnerId:
          req.auth!.role === 'partner'
            ? req.auth!.partnerId
            : body.assignedPartnerId
            ? Number(body.assignedPartnerId)
            : null,
        nextFollowupDate: body.nextFollowupDate || null,
        conversationNotes: body.conversationNotes || null,
        createdBy: req.auth!.userId,
      })
      .returning();

    await db.insert(notifications).values({
      targetRole: 'admin',
      eventType: 'New Lead',
      title: `New Lead: ${created.fullName}`,
      message: `${created.leadCode} from ${created.source} (${created.mobile}).`,
      entityType: 'lead',
      entityId: created.id,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create lead error:', error);
    res.status(500).json({ error: 'Failed to create lead' });
  }
});

router.patch('/leads/:id', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, any>;
    const [existing] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Lead not found' });
    if (req.auth!.role === 'partner' && existing.assignedPartnerId !== req.auth!.partnerId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const [updated] = await db
      .update(leads)
      .set({
        status: body.status ?? existing.status,
        nextFollowupDate: body.nextFollowupDate ?? existing.nextFollowupDate,
        conversationNotes: body.conversationNotes ?? existing.conversationNotes,
        assignedEmployeeId:
          body.assignedEmployeeId !== undefined
            ? body.assignedEmployeeId
              ? Number(body.assignedEmployeeId)
              : null
            : existing.assignedEmployeeId,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id))
      .returning();

    res.json(updated);
  } catch (error) {
    console.error('Update lead error:', error);
    res.status(500).json({ error: 'Failed to update lead' });
  }
});

// Convert Lead to Customer
router.post('/leads/:id/convert', requireAuth, requireRole('admin', 'employee', 'partner'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [lead] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (lead.convertedCustomerId) {
      return res.status(400).json({ error: 'Lead has already been converted to a customer.' });
    }
    if (req.auth!.role === 'partner' && lead.assignedPartnerId !== req.auth!.partnerId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const email = lead.email || `client.${lead.mobile}@myscore-client.in`;
    const [dupCust] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.mobile, lead.mobile))
      .limit(1);
    if (dupCust) {
      return res.status(409).json({ error: `Customer already exists with mobile ${lead.mobile}.` });
    }

    let [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!userRow) {
      const [u] = await db
        .insert(users)
        .values({
          uid: `cust-${crypto.randomUUID()}`,
          email,
          fullName: lead.fullName,
          mobile: lead.mobile,
        })
        .returning();
      userRow = u;
      await db.insert(userRoles).values({
        userId: u.id,
        role: 'customer',
        designation: 'Client',
        permissions: ['customer_portal'],
      });
    }

    const customerCode = `MSI-CUST-${String(1000 + userRow.id)}`;
    const [customer] = await db
      .insert(customerProfiles)
      .values({
        userId: userRow.id,
        customerCode,
        fullName: lead.fullName,
        mobile: lead.mobile,
        whatsappNumber: lead.whatsappNumber || lead.mobile,
        email,
        city: lead.city,
        state: lead.state,
        customerSource: lead.source,
        assignedPartnerId: lead.assignedPartnerId,
        assignedEmployeeId: lead.assignedEmployeeId,
        notes: lead.conversationNotes,
        registrationDate: new Date().toISOString().slice(0, 10),
        consentAccepted: true,
      })
      .returning();

    await db
      .update(leads)
      .set({
        status: 'Converted',
        convertedCustomerId: customer.id,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id));

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'LEAD_CONVERTED_TO_CUSTOMER',
      entityType: 'leads',
      entityId: id,
      details: { customerId: customer.id, customerCode: customer.customerCode },
      ipAddress: req.ip,
    });

    res.status(201).json({ customer, message: `Converted to ${customer.customerCode}` });
  } catch (error) {
    console.error('Convert lead error:', error);
    res.status(500).json({ error: 'Failed to convert lead' });
  }
});

// ==================== ADMIN USER MANAGEMENT ====================

router.get('/users', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    const allUsers = await db.select().from(users).orderBy(desc(users.createdAt));
    const allRoles = await db.select().from(userRoles);
    const roleMap = new Map(allRoles.map((r) => [r.userId, r]));

    res.json(
      allUsers.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        mobile: u.mobile,
        isActive: u.isActive,
        isDemo: u.isDemo,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        role: roleMap.get(u.id)?.role || 'customer',
        designation: roleMap.get(u.id)?.designation || null,
      }))
    );
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ error: 'Failed to load user accounts' });
  }
});

router.patch('/users/:id/status', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.auth!.userId) {
      return res.status(400).json({ error: 'You cannot suspend your own active Administrator account.' });
    }
    const { isActive } = req.body as { isActive: boolean };
    const [updated] = await db
      .update(users)
      .set({ isActive: Boolean(isActive), updatedAt: new Date() })
      .where(eq(users.id, targetId))
      .returning();

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: isActive ? 'USER_ACTIVATED' : 'USER_SUSPENDED',
      entityType: 'users',
      entityId: targetId,
      ipAddress: req.ip,
    });

    res.json({ id: updated.id, isActive: updated.isActive });
  } catch (error) {
    console.error('Update user status error:', error);
    res.status(500).json({ error: 'Failed to update user status' });
  }
});

export default router;
