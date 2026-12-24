import { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminProfiles,
  auditLogs,
  customerProfiles,
  employeeProfiles,
  partnerProfiles,
  userRoles,
  users,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/security.ts';

export type AppRole = 'admin' | 'partner' | 'customer' | 'employee';

export interface AuthenticatedContext {
  userId: number;
  uid: string;
  email: string;
  fullName: string;
  role: AppRole;
  designation: string | null;
  permissions: string[];
  partnerId: number | null;
  partnerStatus: string | null;
  customerId: number | null;
  employeeId: number | null;
  employeeRole: string | null;
}

export interface AuthRequest extends Request {
  auth?: AuthenticatedContext;
}

export async function logAudit(params: {
  userId?: number | null;
  userEmail?: string | null;
  userRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId ?? null,
      userEmail: params.userEmail ?? null,
      userRole: params.userRole ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
      details: params.details ?? {},
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function buildAuthContext(userId: number): Promise<AuthenticatedContext | null> {
  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow || !userRow.isActive) return null;

  const roles = await db.select().from(userRoles).where(eq(userRoles.userId, userRow.id));
  const primaryRole = roles.find((r) => r.isPrimary) || roles[0];
  const role = (primaryRole?.role as AppRole) || 'customer';

  const [partner] = await db
    .select()
    .from(partnerProfiles)
    .where(eq(partnerProfiles.userId, userRow.id))
    .limit(1);
  const [customer] = await db
    .select()
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, userRow.id))
    .limit(1);
  const [employee] = await db
    .select()
    .from(employeeProfiles)
    .where(eq(employeeProfiles.userId, userRow.id))
    .limit(1);
  const [adminProf] = await db
    .select()
    .from(adminProfiles)
    .where(eq(adminProfiles.userId, userRow.id))
    .limit(1);

  return {
    userId: userRow.id,
    uid: userRow.uid,
    email: userRow.email,
    fullName: userRow.fullName || userRow.email.split('@')[0],
    role,
    designation: primaryRole?.designation || adminProf?.designation || employee?.role || null,
    permissions: (primaryRole?.permissions as string[]) || [],
    partnerId: partner?.id ?? null,
    partnerStatus: partner?.partnerStatus ?? null,
    customerId: customer?.id ?? null,
    employeeId: employee?.id ?? null,
    employeeRole: employee?.role ?? null,
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty authentication token' });
  }

  // 1. Try internal portal HMAC session token first
  const sessionPayload = verifySessionToken(token);
  if (sessionPayload) {
    try {
      const ctx = await buildAuthContext(sessionPayload.userId);
      if (!ctx) {
        return res.status(401).json({ error: 'Account is inactive or not found' });
      }
      req.auth = ctx;
      return next();
    } catch (error) {
      console.error('Auth context load error:', error);
      return res.status(500).json({ error: 'Authentication verification failed' });
    }
  }

  // 2. Otherwise verify Firebase ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const [existingUser] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (!existingUser) {
      return res.status(401).json({ error: 'Session not initialized. Please complete portal sign-in.' });
    }
    const ctx = await buildAuthContext(existingUser.id);
    if (!ctx) {
      return res.status(401).json({ error: 'Account is suspended or inactive' });
    }
    req.auth = ctx;
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Session expired or invalid token' });
  }
};

export function requireRole(...allowedRoles: AppRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return res.status(403).json({
        error: `Access denied: ${req.auth.role} role cannot perform this action`,
      });
    }
    if (req.auth.role === 'partner' && req.auth.partnerStatus !== 'active') {
      // Partners pending approval can only view their own profile/status and tickets
      const isAllowedPendingRoute =
        req.path === '/me' ||
        req.path.startsWith('/dashboard') ||
        req.path.startsWith('/tickets') ||
        req.path.startsWith('/notifications');
      if (!isAllowedPendingRoute && req.method !== 'GET') {
        return res.status(403).json({
          error: 'Partner account is awaiting Admin approval before managing customers or applications.',
        });
      }
    }
    return next();
  };
}
