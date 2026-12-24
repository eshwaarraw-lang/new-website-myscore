import { NextFunction, Request, Response, Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { UPLOAD_ROOT } from '../lib/security.ts';
import {
  OFFICIAL_PACKAGES_CATALOG,
  requireFirebaseToken,
  type VerifiedFirebaseRequest,
} from './secure.ts';

const OWNER_ADMIN_EMAIL = 'eshwaarraw@gmail.com';
const ENQUIRIES_STORE_PATH = path.join(UPLOAD_ROOT, 'website-enquiries.json');

export interface WebsiteEnquiryRecord {
  id: string;
  enquiryCode: string;
  fullName: string;
  mobile: string;
  whatsappNumber: string;
  email: string;
  city: string;
  state: string;
  source: string;
  packageInterest: string;
  notes: string;
  origin: string;
  receivedAt: string;
  importedToCrm: boolean;
  importedLeadId?: string;
  importedAt?: string;
  importedByEmail?: string;
}

// Sliding-window rate limiter factory (no extra package required)
export function createRateLimiter(options: { windowMs: number; maxRequests: number; message: string }) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (hits.get(ip) || []).filter((ts) => ts > cutoff);
    if (recent.length >= options.maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
      return res.status(429).json({ error: options.message });
    }
    recent.push(now);
    hits.set(ip, recent);
    // Periodic cleanup when map grows
    if (hits.size > 500) {
      for (const [key, timestamps] of hits.entries()) {
        if (timestamps.every((t) => t <= cutoff)) hits.delete(key);
      }
    }
    return next();
  };
}

function getAllowedOrigins(): string[] {
  const raw =
    process.env.ALLOWED_WEBSITE_ORIGINS ||
    'https://www.myscoreindia.co.in,https://myscoreindia.co.in,https://www.myscore.ind.in,https://myscore.ind.in';
  const configured = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.NODE_ENV !== 'production') {
    configured.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }
  return Array.from(new Set(configured));
}

function cleanText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeIndianMobile(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function readEnquiries(): WebsiteEnquiryRecord[] {
  try {
    if (!fs.existsSync(ENQUIRIES_STORE_PATH)) return [];
    const raw = fs.readFileSync(ENQUIRIES_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeEnquiries(items: WebsiteEnquiryRecord[]): void {
  const dir = path.dirname(ENQUIRIES_STORE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(ENQUIRIES_STORE_PATH, JSON.stringify(items.slice(0, 500), null, 2), 'utf-8');
}

function verifyWebsiteApiKey(providedKey: string | undefined): { ok: boolean; status: number; error?: string } {
  const configuredKey = process.env.WEBSITE_ENQUIRY_API_KEY;
  if (!configuredKey) {
    return {
      ok: false,
      status: 503,
      error: 'Website enquiry integration key is not configured on this server.',
    };
  }
  if (!providedKey) {
    return { ok: false, status: 401, error: 'Missing X-Website-API-Key header.' };
  }
  const providedBuf = Buffer.from(providedKey);
  const expectedBuf = Buffer.from(configuredKey);
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, status: 401, error: 'Invalid Website API Key.' };
  }
  return { ok: true, status: 200 };
}

export const websitePublicRouter = Router();
export const websiteAdminRouter = Router();

// Strict CORS handling for public website integration endpoints
websitePublicRouter.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins();
  if (origin) {
    if (!allowedOrigins.includes(origin)) {
      return res.status(403).json({ error: 'Origin not permitted for MyscoreIndia website integration.' });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Website-API-Key');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

const enquiryRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  message: 'Too many website enquiry submissions from this IP. Please retry after 15 minutes.',
});

// Public non-PII advisory brochure packages (strips internal commission margins)
websitePublicRouter.get('/packages', (_req, res) => {
  res.json({
    brand: 'MyscoreIndia Credit Solutions',
    website: 'https://www.myscoreindia.co.in',
    packages: OFFICIAL_PACKAGES_CATALOG.map((pkg) => ({
      id: pkg.id,
      packageCode: pkg.packageCode,
      name: pkg.name,
      category: pkg.category,
      bureausCovered: pkg.bureausCovered,
      basePrice: pkg.basePrice,
      gstPercent: pkg.gstPercent,
      validityDays: pkg.validityDays,
      validityLabel: pkg.validityLabel,
      cashbackGuarantee: pkg.cashbackGuarantee,
      features: pkg.features,
    })),
  });
});

// Secure Lead Creation API for external website (www.myscoreindia.co.in -> crm.myscoreindia.co.in)
websitePublicRouter.post('/website-enquiry', enquiryRateLimiter, (req, res) => {
  const authResult = verifyWebsiteApiKey(req.header('x-website-api-key'));
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const fullName = cleanText(body.fullName || body.name, 120);
  const mobile = normalizeIndianMobile(body.mobile || body.phone);
  const whatsappNumber = normalizeIndianMobile(body.whatsappNumber || body.whatsapp || mobile);
  const email = cleanText(body.email, 160).toLowerCase();
  const city = cleanText(body.city, 80);
  const state = cleanText(body.state, 80);
  const source = cleanText(body.source || 'Website (myscoreindia.co.in)', 64);
  const packageInterest = cleanText(body.packageInterest || body.plan || '', 80);
  const notes = cleanText(body.notes || body.message || '', 1500);

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Valid fullName (min 2 characters) is required.' });
  }
  if (!/^[6-9][0-9]{9}$/.test(mobile)) {
    return res.status(400).json({ error: 'Valid 10-digit Indian mobile number is required.' });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email address format.' });
  }

  const existing = readEnquiries();
  const duplicate = existing.find(
    (item) =>
      item.mobile === mobile ||
      (email && item.email && item.email.toLowerCase() === email)
  );
  if (duplicate) {
    return res.status(409).json({
      error: 'Duplicate enquiry detected for this mobile number or email.',
      existingEnquiryCode: duplicate.enquiryCode,
      receivedAt: duplicate.receivedAt,
    });
  }

  const record: WebsiteEnquiryRecord = {
    id: `WEB_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    enquiryCode: `MSI-WEB-${crypto.randomInt(10000, 99999)}`,
    fullName,
    mobile,
    whatsappNumber: /^[6-9][0-9]{9}$/.test(whatsappNumber) ? whatsappNumber : mobile,
    email,
    city,
    state,
    source,
    packageInterest,
    notes,
    origin: String(req.headers.origin || req.headers.referer || 'direct-api').slice(0, 160),
    receivedAt: new Date().toISOString(),
    importedToCrm: false,
  };

  existing.unshift(record);
  writeEnquiries(existing);

  return res.status(201).json({
    success: true,
    enquiryId: record.id,
    enquiryCode: record.enquiryCode,
    receivedAt: record.receivedAt,
  });
});

// Admin-only CRM endpoints to inspect website integration status and sync incoming enquiries into Firestore leads
websiteAdminRouter.get('/website-integration-status', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  if (req.firebaseUser?.email !== OWNER_ADMIN_EMAIL) {
    return res.status(403).json({ error: 'Admin privileges required to inspect integration configuration.' });
  }
  const enquiries = readEnquiries();
  res.json({
    configured: Boolean(process.env.WEBSITE_ENQUIRY_API_KEY),
    endpoint: '/api/integrations/website-enquiry',
    packagesEndpoint: '/api/integrations/packages',
    allowedOrigins: getAllowedOrigins(),
    pendingCount: enquiries.filter((e) => !e.importedToCrm).length,
    totalReceived: enquiries.length,
  });
});

websiteAdminRouter.get('/website-enquiries', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  if (req.firebaseUser?.email !== OWNER_ADMIN_EMAIL) {
    return res.status(403).json({ error: 'Admin privileges required to view website enquiry intake.' });
  }
  res.json({ enquiries: readEnquiries() });
});

websiteAdminRouter.post('/website-enquiries/:id/mark-imported', requireFirebaseToken, (req: VerifiedFirebaseRequest, res) => {
  if (req.firebaseUser?.email !== OWNER_ADMIN_EMAIL) {
    return res.status(403).json({ error: 'Admin privileges required to update website enquiry status.' });
  }
  const id = String(req.params.id || '').trim();
  const leadId = cleanText(req.body?.leadId, 128);
  const items = readEnquiries();
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Website enquiry not found.' });
  }
  items[idx] = {
    ...items[idx],
    importedToCrm: true,
    importedLeadId: leadId || items[idx].importedLeadId,
    importedAt: new Date().toISOString(),
    importedByEmail: req.firebaseUser.email,
  };
  writeEnquiries(items);
  return res.json({ success: true, enquiry: items[idx] });
});
