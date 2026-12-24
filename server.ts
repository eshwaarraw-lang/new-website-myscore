import express from 'express';
import * as dotenv from 'dotenv';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import authRoutes from './src/routes/auth.ts';
import dashboardRoutes from './src/routes/dashboard.ts';
import crmRoutes from './src/routes/crm.ts';
import creditRoutes from './src/routes/credit.ts';
import financeRoutes from './src/routes/finance.ts';
import operationsRoutes from './src/routes/operations.ts';
import secureRoutes from './src/routes/secure.ts';
import {
  createRateLimiter,
  websiteAdminRouter,
  websitePublicRouter,
} from './src/routes/websiteIntegration.ts';
import { ensureUploadDirs } from './src/lib/security.ts';

dotenv.config();
ensureUploadDirs();

const app = express();
const PORT = 3000;

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Baseline security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// General API rate limiter
const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 150,
  message: 'Rate limit exceeded. Please slow down API requests.',
});
app.use('/api', apiRateLimiter);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'MyscoreIndia Credit Solutions CRM' });
});

// Mount API routes
app.use('/api/integrations', websitePublicRouter);
app.use('/api/secure', websiteAdminRouter);
app.use('/api/secure', secureRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/credit', creditRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/operations', operationsRoutes);

// Global error handler for multer / JSON / API errors without leaking internal stacks
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  const status = typeof err?.status === 'number' ? err.status : 400;
  console.error('API Error:', err?.message || err);
  res.status(status).json({
    error: status >= 500 ? 'An internal server error occurred.' : err?.message || 'Invalid request.',
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MyscoreIndia CRM server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
