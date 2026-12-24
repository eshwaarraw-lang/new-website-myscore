import { Router } from 'express';
import crypto from 'crypto';
import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminProfiles,
  customerProfiles,
  employeeProfiles,
  notifications,
  partnerProfiles,
  userRoles,
  users,
} from '../db/schema.ts';
import { ensureBaseCatalogAndSettings } from '../db/seed.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  hashOtp,
  hashPassword,
  signSessionToken,
  verifyOtpHash,
  verifyPassword,
} from '../lib/security.ts';
import { AuthRequest, buildAuthContext, logAudit, requireAuth } from '../middleware/auth.ts';

const router = Router();
const OWNER_ADMIN_EMAIL = 'eshwaarraw@gmail.com';

router.get('/bootstrap-status', async (_req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const adminRoleRows = await db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(eq(userRoles.role, 'admin'));

    let hasAdminPassword = false;
    if (adminRoleRows.length > 0) {
      const adminUsers = await db.select().from(users).where(eq(users.id, adminRoleRows[0].userId));
      hasAdminPassword = Boolean(adminUsers[0]?.passwordHash);
    }

    res.json({
      hasAdmin: adminRoleRows.length > 0,
      hasAdminPassword,
    });
  } catch (error) {
    console.error('Bootstrap status error:', error);
    res.status(500).json({ error: 'Unable to verify system status' });
  }
});

// First-run Admin Claim (only succeeds if no Admin user has a password set yet)
router.post('/admin-claim', async (req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const { email, fullName, password, mobile } = req.body as {
      email?: string;
      fullName?: string;
      password?: string;
      mobile?: string;
    };

    if (!email || !password || password.length < 8) {
      return res.status(400).json({
        error: 'Valid admin email and a password of at least 8 characters are required.',
      });
    }

    const existingAdminRoles = await db.select().from(userRoles).where(eq(userRoles.role, 'admin'));
    for (const r of existingAdminRoles) {
      const [u] = await db.select().from(users).where(eq(users.id, r.userId)).limit(1);
      if (u?.passwordHash) {
        return res.status(403).json({
          error: 'Administrator credentials have already been claimed. Please use Admin Sign-In.',
        });
      }
    }

    const normalizedEmail = email.trim().toLowerCase();
    const pwHash = hashPassword(password);

    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    let adminUserId: number;
    let uid: string;

    if (existingUser) {
      uid = existingUser.uid;
      await db
        .update(users)
        .set({
          fullName: fullName?.trim() || existingUser.fullName || 'System Administrator',
          mobile: mobile?.trim() || existingUser.mobile,
          passwordHash: pwHash,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingUser.id));
      adminUserId = existingUser.id;
    } else {
      uid = `local-admin-${crypto.randomUUID()}`;
      const [inserted] = await db
        .insert(users)
        .values({
          uid,
          email: normalizedEmail,
          fullName: fullName?.trim() || 'System Administrator',
          mobile: mobile?.trim() || null,
          passwordHash: pwHash,
          lastLoginAt: new Date(),
        })
        .returning();
      adminUserId = inserted.id;
    }

    const existingRole = await db
      .select()
      .from(userRoles)
      .where(eq(userRoles.userId, adminUserId))
      .limit(1);

    if (existingRole.length === 0) {
      await db.insert(userRoles).values({
        userId: adminUserId,
        role: 'admin',
        designation: 'Super Administrator',
        permissions: ['all'],
        isPrimary: true,
      });
    }

    const existingAdminProf = await db
      .select()
      .from(adminProfiles)
      .where(eq(adminProfiles.userId, adminUserId))
      .limit(1);

    if (existingAdminProf.length === 0) {
      await db.insert(adminProfiles).values({
        userId: adminUserId,
        adminCode: `MSI-ADM-${String(adminUserId).padStart(3, '0')}`,
        department: 'Executive Management',
        designation: 'Super Administrator',
        mobile: mobile?.trim() || null,
      });
    }

    const ctx = await buildAuthContext(adminUserId);
    const token = signSessionToken({
      userId: adminUserId,
      uid,
      email: normalizedEmail,
      role: 'admin',
    });

    await logAudit({
      userId: adminUserId,
      userEmail: normalizedEmail,
      userRole: 'admin',
      action: 'ADMIN_CLAIMED',
      entityType: 'users',
      entityId: adminUserId,
      ipAddress: req.ip,
    });

    res.json({ token, user: ctx });
  } catch (error) {
    console.error('Admin claim error:', error);
    res.status(500).json({ error: 'Failed to configure administrator account' });
  }
});

// Portal Email + Password Login
router.post('/login', async (req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const { email, password, portalType } = req.body as {
      email?: string;
      password?: string;
      portalType?: 'admin' | 'partner' | 'customer';
    };

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [userRow] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);

    if (!userRow || !userRow.passwordHash || !verifyPassword(password, userRow.passwordHash)) {
      await logAudit({
        userEmail: normalizedEmail,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        details: { portalType: portalType || 'unknown', reason: 'Invalid credentials' },
        ipAddress: req.ip,
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (!userRow.isActive) {
      return res.status(403).json({ error: 'Your account has been suspended. Contact Administrator.' });
    }

    const ctx = await buildAuthContext(userRow.id);
    if (!ctx) {
      return res.status(403).json({ error: 'User profile could not be loaded.' });
    }

    // Strict portal separation enforcement
    if (portalType === 'admin' && ctx.role !== 'admin' && ctx.role !== 'employee') {
      return res.status(403).json({
        error: `This account belongs to the ${ctx.role} portal. Please sign in using the ${ctx.role} tab.`,
      });
    }
    if (portalType === 'partner' && ctx.role !== 'partner') {
      return res.status(403).json({
        error: `This account belongs to the ${ctx.role} portal. Please sign in using the ${ctx.role} tab.`,
      });
    }
    if (portalType === 'customer' && ctx.role !== 'customer') {
      return res.status(403).json({
        error: `This account belongs to the ${ctx.role} portal. Please sign in using the ${ctx.role} tab.`,
      });
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userRow.id));

    const token = signSessionToken({
      userId: ctx.userId,
      uid: ctx.uid,
      email: ctx.email,
      role: ctx.role,
    });

    await logAudit({
      userId: ctx.userId,
      userEmail: ctx.email,
      userRole: ctx.role,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      details: { portalType: portalType || ctx.role, method: 'password' },
      ipAddress: req.ip,
    });

    res.json({ token, user: ctx });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

// Firebase Google Sign-In Session Exchange
router.post('/firebase-session', async (req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const { idToken, portalType } = req.body as {
      idToken?: string;
      portalType?: 'admin' | 'partner' | 'customer';
    };

    if (!idToken) {
      return res.status(400).json({ error: 'Firebase ID token is required' });
    }

    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email || '').trim().toLowerCase();
    const displayName = decoded.name || email.split('@')[0];

    if (!email) {
      return res.status(400).json({ error: 'Google account must provide an email address.' });
    }

    // Check if user exists by UID or Email
    let [userRow] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (!userRow) {
      const [byEmail] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (byEmail) {
        await db
          .update(users)
          .set({ uid: decoded.uid, fullName: byEmail.fullName || displayName, lastLoginAt: new Date() })
          .where(eq(users.id, byEmail.id));
        userRow = { ...byEmail, uid: decoded.uid };
      }
    }

    if (!userRow) {
      // Check if an admin exists or if this is the owner admin email
      const [adminCnt] = await db
        .select({ value: count() })
        .from(userRoles)
        .where(eq(userRoles.role, 'admin'));

      const isOwnerAdmin = email === OWNER_ADMIN_EMAIL || (adminCnt?.value ?? 0) === 0;

      // Also check if customer_profiles or partner_profiles already has this email (pre-created by Admin/Partner)
      const [preCustomer] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.email, email))
        .limit(1);
      const [prePartner] = await db
        .select()
        .from(partnerProfiles)
        .where(eq(partnerProfiles.email, email))
        .limit(1);
      const [preEmployee] = await db
        .select()
        .from(employeeProfiles)
        .where(eq(employeeProfiles.email, email))
        .limit(1);

      if (portalType === 'admin' && !isOwnerAdmin && !preEmployee) {
        return res.status(403).json({
          error: 'Unauthorized for Admin Portal. Only authorized administrators or employees may enter here.',
        });
      }

      if (portalType === 'partner' && !prePartner && !isOwnerAdmin) {
        return res.status(202).json({
          requiresRegistration: 'partner',
          email,
          fullName: displayName,
          message: 'Complete your Partner KYC registration to submit for Admin approval.',
        });
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          fullName: displayName,
          lastLoginAt: new Date(),
        })
        .returning();
      userRow = created;

      if (isOwnerAdmin && portalType !== 'customer') {
        await db.insert(userRoles).values({
          userId: userRow.id,
          role: 'admin',
          designation: 'Super Administrator',
          permissions: ['all'],
          isPrimary: true,
        });
        await db.insert(adminProfiles).values({
          userId: userRow.id,
          adminCode: `MSI-ADM-${String(userRow.id).padStart(3, '0')}`,
          department: 'Executive Management',
          designation: 'Super Administrator',
        });
      } else if (preEmployee) {
        await db.insert(userRoles).values({
          userId: userRow.id,
          role: 'employee',
          designation: preEmployee.role,
          permissions: ['employee_portal'],
          isPrimary: true,
        });
        await db
          .update(employeeProfiles)
          .set({ userId: userRow.id })
          .where(eq(employeeProfiles.id, preEmployee.id));
      } else if (prePartner) {
        await db.insert(userRoles).values({
          userId: userRow.id,
          role: 'partner',
          designation: 'Channel Partner',
          permissions: ['partner_portal'],
          isPrimary: true,
        });
        await db
          .update(partnerProfiles)
          .set({ userId: userRow.id })
          .where(eq(partnerProfiles.id, prePartner.id));
      } else {
        await db.insert(userRoles).values({
          userId: userRow.id,
          role: 'customer',
          designation: 'Client',
          permissions: ['customer_portal'],
          isPrimary: true,
        });
        if (preCustomer) {
          await db
            .update(customerProfiles)
            .set({ userId: userRow.id })
            .where(eq(customerProfiles.id, preCustomer.id));
        } else {
          const code = `MSI-CUST-${String(1000 + userRow.id)}`;
          await db.insert(customerProfiles).values({
            userId: userRow.id,
            customerCode: code,
            fullName: displayName,
            mobile: `90000${String(10000 + userRow.id).slice(-5)}`,
            email,
            customerSource: 'Website',
            registrationDate: new Date().toISOString().slice(0, 10),
            consentAccepted: true,
          });
        }
      }
    }

    const ctx = await buildAuthContext(userRow.id);
    if (!ctx) {
      return res.status(403).json({ error: 'Account is suspended or inactive.' });
    }

    if (portalType === 'admin' && ctx.role !== 'admin' && ctx.role !== 'employee') {
      return res.status(403).json({
        error: `This Google account is registered as ${ctx.role}. Please use the ${ctx.role} portal.`,
      });
    }
    if (portalType === 'partner' && ctx.role !== 'partner') {
      return res.status(403).json({
        error: `This Google account is registered as ${ctx.role}. Please use the ${ctx.role} portal.`,
      });
    }
    if (portalType === 'customer' && ctx.role !== 'customer') {
      return res.status(403).json({
        error: `This Google account is registered as ${ctx.role}. Please use the ${ctx.role} portal.`,
      });
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userRow.id));

    const token = signSessionToken({
      userId: ctx.userId,
      uid: ctx.uid,
      email: ctx.email,
      role: ctx.role,
    });

    await logAudit({
      userId: ctx.userId,
      userEmail: ctx.email,
      userRole: ctx.role,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      details: { portalType: portalType || ctx.role, method: 'google_oauth' },
      ipAddress: req.ip,
    });

    res.json({ token, user: ctx });
  } catch (error) {
    console.error('Firebase session error:', error);
    res.status(401).json({ error: 'Google Sign-In verification failed' });
  }
});

// Self-Registration: Partner Portal
router.post('/register-partner', async (req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const {
      fullName,
      mobile,
      whatsappNumber,
      email,
      panNumber,
      firmName,
      businessAddress,
      state,
      district,
      bankAccountNumber,
      ifscCode,
      password,
    } = req.body as Record<string, string>;

    if (!fullName || !mobile || !email || !panNumber || !firmName || !businessAddress || !state || !district) {
      return res.status(400).json({ error: 'All mandatory partner KYC fields must be completed.' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobile.trim();

    const [dupEmail] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (dupEmail) {
      return res.status(409).json({ error: 'An account with this email address already exists.' });
    }
    const [dupMobile] = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.mobile, cleanMobile))
      .limit(1);
    if (dupMobile) {
      return res.status(409).json({ error: 'A partner with this mobile number is already registered.' });
    }

    const uid = `partner-${crypto.randomUUID()}`;
    const [newUser] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: fullName.trim(),
        mobile: cleanMobile,
        passwordHash: hashPassword(password),
      })
      .returning();

    await db.insert(userRoles).values({
      userId: newUser.id,
      role: 'partner',
      designation: 'Channel Partner',
      permissions: ['partner_portal'],
      isPrimary: true,
    });

    const partnerCode = `MSI-PTR-${String(1000 + newUser.id)}`;
    const [partner] = await db
      .insert(partnerProfiles)
      .values({
        userId: newUser.id,
        partnerCode,
        fullName: fullName.trim(),
        mobile: cleanMobile,
        whatsappNumber: whatsappNumber?.trim() || cleanMobile,
        email: cleanEmail,
        panNumber: panNumber.trim().toUpperCase(),
        firmName: firmName.trim(),
        businessAddress: businessAddress.trim(),
        state: state.trim(),
        district: district.trim(),
        bankAccountNumber: bankAccountNumber?.trim() || null,
        ifscCode: ifscCode?.trim().toUpperCase() || null,
        registrationDate: new Date().toISOString().slice(0, 10),
        kycStatus: 'pending',
        partnerStatus: 'pending_approval',
      })
      .returning();

    await db.insert(notifications).values({
      targetRole: 'admin',
      eventType: 'New Partner Registration',
      title: `New Partner Application: ${firmName.trim()}`,
      message: `${fullName.trim()} (${partnerCode}) applied from ${district}, ${state}. Admin approval required.`,
      entityType: 'partner',
      entityId: partner.id,
    });

    await logAudit({
      userId: newUser.id,
      userEmail: cleanEmail,
      userRole: 'partner',
      action: 'PARTNER_REGISTERED',
      entityType: 'partner_profiles',
      entityId: partner.id,
      ipAddress: req.ip,
    });

    res.status(201).json({
      message: 'Partner registration submitted successfully. Your account is pending Admin approval.',
      partnerCode: partner.partnerCode,
    });
  } catch (error) {
    console.error('Partner registration error:', error);
    res.status(500).json({ error: 'Partner registration failed' });
  }
});

// Self-Registration: Customer Portal
router.post('/register-customer', async (req, res) => {
  try {
    await ensureBaseCatalogAndSettings();
    const {
      fullName,
      mobile,
      whatsappNumber,
      email,
      city,
      state,
      occupation,
      employmentType,
      password,
      consentAccepted,
    } = req.body as Record<string, any>;

    if (!fullName || !mobile || !email || !password || password.length < 8) {
      return res.status(400).json({ error: 'Full name, mobile, email, and 8+ char password are required.' });
    }
    if (!consentAccepted) {
      return res.status(400).json({ error: 'You must accept the Data Privacy & Credit Advisory Consent.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanMobile = String(mobile).trim();

    const [dupEmail] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (dupEmail) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const [dupCustMobile] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.mobile, cleanMobile))
      .limit(1);
    if (dupCustMobile) {
      return res.status(409).json({ error: 'A customer with this mobile number is already registered.' });
    }

    const uid = `cust-${crypto.randomUUID()}`;
    const [newUser] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: String(fullName).trim(),
        mobile: cleanMobile,
        passwordHash: hashPassword(String(password)),
      })
      .returning();

    await db.insert(userRoles).values({
      userId: newUser.id,
      role: 'customer',
      designation: 'Client',
      permissions: ['customer_portal'],
      isPrimary: true,
    });

    const customerCode = `MSI-CUST-${String(1000 + newUser.id)}`;
    const [cust] = await db
      .insert(customerProfiles)
      .values({
        userId: newUser.id,
        customerCode,
        fullName: String(fullName).trim(),
        mobile: cleanMobile,
        whatsappNumber: whatsappNumber ? String(whatsappNumber).trim() : cleanMobile,
        email: cleanEmail,
        city: city ? String(city).trim() : null,
        state: state ? String(state).trim() : null,
        occupation: occupation ? String(occupation).trim() : null,
        employmentType: employmentType ? String(employmentType).trim() : 'Salaried',
        customerSource: 'Customer Portal Self-Signup',
        registrationDate: new Date().toISOString().slice(0, 10),
        consentAccepted: true,
      })
      .returning();

    await db.insert(notifications).values({
      targetRole: 'admin',
      eventType: 'New Customer Registration',
      title: `New Customer Registered: ${cust.fullName}`,
      message: `${cust.customerCode} registered via Customer Portal.`,
      entityType: 'customer',
      entityId: cust.id,
    });

    const ctx = await buildAuthContext(newUser.id);
    const token = signSessionToken({
      userId: newUser.id,
      uid,
      email: cleanEmail,
      role: 'customer',
    });

    res.status(201).json({ token, user: ctx });
  } catch (error) {
    console.error('Customer registration error:', error);
    res.status(500).json({ error: 'Customer registration failed' });
  }
});

// Verify OTP and Reset Password
router.post('/verify-otp-reset', async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body as {
      email?: string;
      otp?: string;
      newPassword?: string;
    };
    if (!email || !otp || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'Email, 6-digit OTP, and new 8+ character password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const [userRow] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (!userRow || !userRow.otpHash || !userRow.otpExpiresAt) {
      return res.status(400).json({ error: 'No active OTP reset request found for this email.' });
    }
    if (userRow.otpExpiresAt.getTime() < Date.now()) {
      return res.status(400).json({ error: 'OTP has expired. Request a new code from your Administrator.' });
    }
    if (!verifyOtpHash(otp.trim(), userRow.otpHash)) {
      return res.status(401).json({ error: 'Invalid OTP code.' });
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        otpHash: null,
        otpExpiresAt: null,
        otpPurpose: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    await logAudit({
      userId: userRow.id,
      userEmail: cleanEmail,
      action: 'PASSWORD_RESET_OTP_VERIFIED',
      entityType: 'auth',
      ipAddress: req.ip,
    });

    res.json({ message: 'Password updated successfully. You may now sign in.' });
  } catch (error) {
    console.error('OTP reset error:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// Authenticated User Context
router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.auth });
});

// Authenticated Password Change
router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    const [userRow] = await db.select().from(users).where(eq(users.id, req.auth!.userId)).limit(1);
    if (!userRow) return res.status(404).json({ error: 'User not found' });

    if (userRow.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, userRow.passwordHash)) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(users.id, userRow.id));

    await logAudit({
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      userRole: req.auth!.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'users',
      entityId: req.auth!.userId,
      ipAddress: req.ip,
    });

    res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

// Admin-issued OTP for password reset / verification
router.post('/issue-otp/:userId', requireAuth, async (req: AuthRequest, res) => {
  if (req.auth?.role !== 'admin') {
    return res.status(403).json({ error: 'Only Administrator can issue OTP reset tokens.' });
  }
  try {
    const targetId = Number(req.params.userId);
    const otp = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await db
      .update(users)
      .set({
        otpHash: hashOtp(otp),
        otpExpiresAt: expiresAt,
        otpPurpose: 'password_reset',
      })
      .where(eq(users.id, targetId));

    await logAudit({
      userId: req.auth.userId,
      userEmail: req.auth.email,
      userRole: req.auth.role,
      action: 'ADMIN_ISSUED_OTP',
      entityType: 'users',
      entityId: targetId,
      ipAddress: req.ip,
    });

    res.json({
      otp,
      expiresAt: expiresAt.toISOString(),
      message: 'One-time 6-digit verification code generated (valid 15 minutes).',
    });
  } catch (error) {
    console.error('Issue OTP error:', error);
    res.status(500).json({ error: 'Failed to generate OTP' });
  }
});

router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  await logAudit({
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    userRole: req.auth!.role,
    action: 'LOGOUT',
    entityType: 'auth',
    ipAddress: req.ip,
  });
  res.json({ message: 'Signed out' });
});

export default router;
