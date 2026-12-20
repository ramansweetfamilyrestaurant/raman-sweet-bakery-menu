import express from 'express';
import crypto from 'crypto';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { initDb, runAutoDataSummarization, getImageFromDb, saveImageToDb, purgeCancelledOrdersOlderThan3Mins, getImageRecordFromDb, query, getDbType, pingDb, closeDbPool } from './db.js';
import { getR2Diagnostics, isR2Active, getR2ObjectBuffer, getCacheFilePath } from './services/r2ImageService.js';
import { startSubscriptionCron } from './subscriptionCron.js';
import { validateEnvironment } from './config/envValidator.js';
import { closeRateLimiterRedis } from './middleware/rateLimiters.js';
import apiRoutes from './routes/api.js';
import adminRoutes, { runCinemaIntervalAutoFire } from './routes/admin.js';
import superadminRoutes from './routes/superadmin.js';
import paymentRoutes, { handleCashfreeWebhook } from './routes/payment.js';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');

dotenv.config();
validateEnvironment();

const app = express();
const isProductionRuntime = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL) || process.env.VERCEL_ENV === 'production';
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;

// 🛡️ HTTP Security Headers with Production-Compatible Content-Security-Policy
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://sdk.cashfree.com", "https://checkout.razorpay.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "blob:", "https:", "http:", "https://*.tile.openstreetmap.org", "https://*.r2.dev", "https://*.cloudflarestorage.com"],
      connectSrc: ["'self'", "https://*.cashfree.com", "https://api.cashfree.com", "https://sandbox.cashfree.com", "https://*.razorpay.com", "https://api.razorpay.com", "https://*.tile.openstreetmap.org", "https://*.r2.dev", "https://*.cloudflarestorage.com"],
      frameSrc: ["'self'", "https://*.cashfree.com", "https://sdk.cashfree.com", "https://*.razorpay.com", "https://api.razorpay.com"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: isProductionRuntime ? [] : null
    }
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginEmbedderPolicy: false
}));

// 🛡️ Production CORS Lockdown with Gateway Callback Whitelist
const defaultProductionOrigins = [
  'https://touchqr.in',
  'https://www.touchqr.in',
  'https://admin.touchqr.in'
];

// Cashfree Gateway Checkout & Sandbox Whitelisted Origins for Mandate Callbacks
const cashfreeGatewayOrigins = [
  'https://sandbox.cashfree.com',
  'https://payments-test.cashfree.com',
  'https://payments.cashfree.com',
  'https://api.cashfree.com',
  'https://checkout.cashfree.com'
];

const allowedOriginsStr = (process.env.ALLOWED_ORIGINS || '').trim();
const configuredAllowedOrigins = allowedOriginsStr 
  ? allowedOriginsStr.split(',').map(s => s.trim().toLowerCase()) 
  : (isProductionRuntime ? defaultProductionOrigins : null);

app.use(cors({
  origin: async (origin, callback) => {
    // Server-to-server (e.g. webhooks) & same-origin requests send no origin header
    if (!origin) {
      return callback(null, true);
    }
    const normalizedOrigin = origin.toLowerCase().trim();
    // Allow Cashfree checkout / gateway HTTPS origins for payment returns & authorization
    if (normalizedOrigin.startsWith('https://') && cashfreeGatewayOrigins.some(cgo => normalizedOrigin === cgo || normalizedOrigin.endsWith('.cashfree.com'))) {
      return callback(null, true);
    }
    // In non-production without explicit ALLOWED_ORIGINS: permit local origins
    if (!configuredAllowedOrigins || configuredAllowedOrigins.includes('*')) {
      return callback(null, true);
    }
    if (configuredAllowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }
    // Permit configured tenant custom domains (HTTPS required in production)
    try {
      const parsedOrigin = new URL(origin);
      const protocolAllowed = isProductionRuntime
        ? parsedOrigin.protocol === 'https:'
        : (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:');
      if (protocolAllowed) {
        const hostNoWww = parsedOrigin.hostname.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
        if (hostNoWww) {
          const domainMatch = await query(
            "SELECT 1 FROM restaurants WHERE (LOWER(custom_domain) = $1 OR LOWER(custom_domain) = $2) AND LOWER(CAST(custom_domain_enabled AS TEXT)) IN ('1', 'true', 't') AND LOWER(CAST(active AS TEXT)) IN ('1', 'true', 't') LIMIT 1",
            [hostNoWww, `www.${hostNoWww}`]
          );
          const domainRows = domainMatch?.rows || domainMatch;
          if (domainRows && domainRows.length > 0) {
            return callback(null, true);
          }
        }
      }
    } catch (_) { }
    const corsErr = new Error('CORS blocked: Origin is not authorized.');
    corsErr.status = 403;
    return callback(corsErr);
  },
  credentials: true
}));
app.use(express.json({
  limit: '1mb',
  verify: (req, res, buf) => {
    req.rawBody = buf ? buf.toString('utf8') : '';
  }
}));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Smart Persistent Uploads Handler (DB-backed fallback so Render restarts never corrupt images)
const uploadsDir = process.env.VERCEL ? '/tmp/uploads' : path.resolve(ROOT_DIR, 'public', 'uploads');
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch (e) {}

// Standalone Health & Capacity Monitoring (Bypasses DB initialization gate to guarantee instant response)
app.get(['/health', '/api/health'], async (req, res) => {
  const startTime = Date.now();
  let dbStatus = 'unavailable';
  let dbLatencyMs = 0;

  try {
    const pingResult = await pingDb();
    if (pingResult && pingResult.connected) {
      dbStatus = 'healthy';
      dbLatencyMs = pingResult.latency_ms || 0;
    } else {
      dbStatus = 'unavailable';
    }
  } catch (err) {
    dbStatus = 'unavailable';
    console.warn('[HEALTH CHECK] DB ping notice:', err.message);
  }

  const isHealthy = dbStatus === 'healthy';
  const r2Active = isR2Active();
  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'OK' : 'DEGRADED',
    timestamp: new Date().toISOString(),
    duration_ms: Date.now() - startTime,
    server: 'healthy',
    database: {
      status: dbStatus,
      latency_ms: dbLatencyMs,
      type: typeof getDbType === 'function' ? getDbType() : 'postgres'
    },
    storage: {
      provider: r2Active ? 'cloudflare_r2' : 'local_fallback',
      active: r2Active
    },
    version: '1.0.0-1000-tenant-ready'
  });
});

// Serverless DB Auto-Init Middleware for Vercel / Cloud Functions
let isDbReady = false;
let dbInitPromise = null;

async function ensureDbInitialized() {
  if (isDbReady) return;
  if (!dbInitPromise) {
    dbInitPromise = initDb().then(() => {
      isDbReady = true;
      if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
        startSubscriptionCron();
      }
    }).catch(err => {
      dbInitPromise = null;
      console.error('Serverless DB init error:', err.message);
      throw err;
    });
  }
  await dbInitPromise;
}

app.use(async (req, res, next) => {
  // Bypass DB gate for static files, r2 proxy, and health checks
  const reqPath = req.path || '';
  if (reqPath === '/health' || reqPath === '/api/health' || reqPath.startsWith('/r2-proxy') || reqPath.startsWith('/api/r2-proxy') || reqPath.startsWith('/assets')) {
    return next();
  }

  if (isDbReady) return next();

  try {
    await ensureDbInitialized();
    next();
  } catch (err) {
    console.error('DB Gate caught error:', err.message);
    if (!res.headersSent) {
      return res.status(503).json({
        error: 'Database temporarily unavailable',
        status: 503
      });
    }
  }
});

// Universal R2 Proxy Stream Endpoint for any R2 object key
app.get(['/api/r2-proxy/*', '/r2-proxy/*'], async (req, res) => {
  const rawPath = req.params[0] || '';
  let rawKey = '';
  try {
    rawKey = decodeURIComponent(rawPath).replace(/^\/+/, '');
  } catch {
    return res.status(400).send('Invalid or dangerous image key path');
  }
  const key = rawKey.split('?')[0];
  if (!key) return res.status(404).send('Image key missing');

  // Path traversal & security protection: block '..', null bytes, backslashes, and URL-encoded traversal
  const lowerKey = key.toLowerCase();
  if (lowerKey.includes('..') || lowerKey.includes('\\') || lowerKey.includes('\0') || lowerKey.includes('%2e%2e')) {
    return res.status(400).send('Invalid or dangerous image key path');
  }

  // Ensure key format belongs strictly to public asset namespaces (restaurants/, superadmin/branding/, uploads/)
  const isAllowedNamespace = key.startsWith('restaurants/') || key.startsWith('superadmin/branding/') || key.startsWith('uploads/');
  if (!isAllowedNamespace) {
    return res.status(403).send('Forbidden: Access denied to object namespace');
  }

  const filename = path.basename(key);
  const localCachePath = getCacheFilePath(key) || path.resolve('public/uploads/r2-cache', filename);
  const localUploadPath = path.resolve('public/uploads', filename);

  const getContentType = (fName) => {
    const ext = path.extname(fName).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.gif') return 'image/gif';
    if (ext === '.svg') return 'image/svg+xml';
    if (ext === '.avif') return 'image/avif';
    return 'image/webp';
  };

  const detectMimeFromBuffer = (buf) => {
    if (!buf || buf.length < 4) return null;
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
    if (buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'image/webp';
    const head = buf.slice(0, 256).toString('utf8').trimStart();
    if (/^<(?:svg|\?xml[\s\S]{0,200}<svg)/i.test(head)) return 'image/svg+xml';
    return null;
  };

  const sendBufferWithETag = (buf, mime) => {
    const contentDigest = crypto.createHash('md5').update(buf).digest('hex').slice(0, 12);
    const etag = `W/"${buf.length.toString(16)}-${contentDigest}-${key.replace(/[^a-zA-Z0-9]/g, '')}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Content-Type', mime);
    if (String(mime).toLowerCase().includes('svg')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }

    if (req.query && (req.query.v || req.query.t)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (key.startsWith('superadmin/branding/')) {
      res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800');
    }

    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    try {
      if (!process.env.VERCEL && localCachePath) {
        fs.mkdirSync(path.dirname(localCachePath), { recursive: true });
        fs.writeFileSync(localCachePath, buf);
      }
    } catch {}

    return res.send(buf);
  };

  // 1. Primary Source of Truth: Fetch directly from Cloudflare R2 bucket if active
  try {
    if (isR2Active()) {
      const r2Obj = await getR2ObjectBuffer(key);
      if (r2Obj && r2Obj.buffer && r2Obj.buffer.length > 0) {
        const detected = detectMimeFromBuffer(r2Obj.buffer);
        const mime = detected || r2Obj.contentType || getContentType(filename);
        return sendBufferWithETag(r2Obj.buffer, mime);
      }
    }
  } catch (err) {
    console.warn('R2 proxy buffer notice:', err.message);
  }

  // 2. Secondary Source of Truth: Fetch from stored_images table in Neon Database
  try {
    await ensureDbInitialized().catch(() => {});
    const isLegacyUploadKey = key.startsWith('uploads/');
    const dbRecord = await getImageRecordFromDb(key) || (isLegacyUploadKey ? await getImageRecordFromDb(filename) : null);
    const dbImg = dbRecord || await getImageFromDb(key) || (isLegacyUploadKey ? await getImageFromDb(filename) : null);
    if (dbImg) {
      const buf = dbImg.buffer || (dbImg.data ? (Buffer.isBuffer(dbImg.data) ? dbImg.data : Buffer.from(dbImg.data, 'base64')) : null);
      if (buf && buf.length > 0) {
        const detected = detectMimeFromBuffer(buf);
        const mime = detected || dbImg.mimeType || dbImg.mime_type || getContentType(filename);
        return sendBufferWithETag(buf, mime);
      }
    }
  } catch (dbErr) {
    console.warn('R2 proxy DB notice:', dbErr.message);
  }

  const sendFileSafe = (filePath, contentType) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return false;
      if (contentType) {
        res.setHeader('Content-Type', contentType);
        if (String(contentType).toLowerCase().includes('svg')) {
          res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        }
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800');
      res.sendFile(filePath, (err) => {
        if (err && !res.headersSent) {
          res.status(404).send('Image not found');
        }
      });
      return true;
    } catch {
      return false;
    }
  };

  // 3. Fallback: Check key-isolated local r2-cache disk
  if (sendFileSafe(localCachePath, getContentType(filename))) return;

  // 4. Fallback: Check local uploads directory ONLY for legacy flat /uploads/ keys
  if (key.startsWith('uploads/') && sendFileSafe(localUploadPath, getContentType(filename))) return;

  // 5. Fallback to default logo SVG on disk if present
  const defaultLogoSvg = path.resolve(ROOT_DIR, 'public', 'images', 'default-logo.svg');
  if (sendFileSafe(defaultLogoSvg, 'image/svg+xml')) return;

  const defaultLogoPath = path.resolve(ROOT_DIR, 'public', 'uploads', 'logo.jpg');
  if (sendFileSafe(defaultLogoPath, 'image/jpeg')) return;

  return res.status(404).send('Image not found');
});

app.get('/uploads/:filename', async (req, res) => {
  const filename = String(req.params.filename || '');
  if (!filename || filename === 'r2-cache' || filename.includes('..') || filename.includes('/') || filename.includes('\\') || filename.includes('\0')) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const resolvedUploadsDir = path.resolve(uploadsDir);
  const filePath = path.resolve(resolvedUploadsDir, filename);
  if (!filePath.startsWith(resolvedUploadsDir + path.sep)) {
    return res.status(400).json({ error: 'Invalid file path' });
  }

  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  // 1. Fetch directly from Cloudflare R2 if object key exists in DB record
  try {
    const record = await getImageRecordFromDb(filename);
    if (record && record.storage_provider === 'r2' && record.image_key) {
      const r2Obj = await getR2ObjectBuffer(record.image_key);
      if (r2Obj && r2Obj.buffer) {
        const r2Mime = r2Obj.contentType || 'image/webp';
        res.setHeader('Content-Type', r2Mime);
        if (String(r2Mime).toLowerCase().includes('svg')) {
          res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        }
        return res.send(r2Obj.buffer);
      }
    }
  } catch (dbErr) {
    console.warn('Image R2 stream lookup notice:', dbErr.message);
  }

  const sendFileWithFallback = (targetPath) => {
    res.sendFile(targetPath, (sendErr) => {
      if (sendErr && !res.headersSent) {
        res.status(404).send('Image not found');
      }
    });
  };

  // 2. If physical file exists on local disk, serve directly
  if (fs.existsSync(filePath)) {
    if (filePath.toLowerCase().endsWith('.svg')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    return sendFileWithFallback(filePath);
  }

  // 3. If missing on disk (e.g. after Render restart/redeploy), fetch from DB persistent backup!
  try {
    const dbImg = await getImageFromDb(filename);
    if (dbImg && dbImg.buffer) {
      // Re-cache file to local disk so subsequent reads are instant (non-Vercel only)
      if (!process.env.VERCEL) {
        try {
          fs.writeFileSync(filePath, dbImg.buffer);
        } catch (cacheErr) {
          console.warn('Failed to re-cache image to local disk:', cacheErr.message);
        }
      }
      const dbMime = dbImg.mimeType || 'image/jpeg';
      res.setHeader('Content-Type', dbMime);
      if (String(dbMime).toLowerCase().includes('svg')) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      }
      return res.send(dbImg.buffer);
    }
  } catch (err) {
    console.error('Error serving image from DB fallback:', err.message);
  }

  // 4. Fallback to default placeholder logo if image is missing everywhere
  const defaultLogoSvg = path.resolve(ROOT_DIR, 'public', 'images', 'default-logo.svg');
  if (fs.existsSync(defaultLogoSvg)) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return sendFileWithFallback(defaultLogoSvg);
  }
  const defaultLogo = path.resolve(ROOT_DIR, 'public', 'uploads', 'logo.jpg');
  if (fs.existsSync(defaultLogo)) {
    return sendFileWithFallback(defaultLogo);
  }

  // 5. Return clear 404 text instead of index.html fallback
  res.status(404).send('Image not found');
});

// Secondary static folder middleware
const svgSandboxHeaders = {
  setHeaders: (res, staticPath) => {
    if (staticPath && staticPath.toLowerCase().endsWith('.svg')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
  }
};
app.use('/uploads', express.static(uploadsDir, svgSandboxHeaders));
app.use('/images', express.static(path.resolve(ROOT_DIR, 'public', 'images'), svgSandboxHeaders));

const isBrowserHtmlNav = (req) =>
  req.method === 'GET' &&
  !String(req.originalUrl || '').startsWith('/api/') &&
  String(req.headers.accept || '').includes('text/html');

// API Routes (Dual-mounted for standard Express & Vercel Serverless Function rewrites)
app.use('/api/superadmin', superadminRoutes);
app.use('/superadmin', (req, res, next) => (isBrowserHtmlNav(req) ? next() : superadminRoutes(req, res, next)));
app.use('/api/admin', adminRoutes);
app.use('/admin', (req, res, next) => (isBrowserHtmlNav(req) ? next() : adminRoutes(req, res, next)));
app.use(['/api/payment', '/payment'], paymentRoutes);
app.post(['/api/webhooks/cashfree', '/webhooks/cashfree'], handleCashfreeWebhook);
app.use(['/api', '/'], apiRoutes);

// API 404 Handler (Guarantees JSON error instead of index.html fallback)
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `API route ${req.originalUrl} not found` });
});

// Serve static built React frontend in production or if dist exists (Supports GET & POST return_urls from payment gateways like Cashfree)
const distDir = path.resolve(ROOT_DIR, 'dist');
const shouldServeSpa = (req) =>
  !req.path.startsWith('/assets/') &&
  !req.path.startsWith('/uploads/') &&
  !req.path.startsWith('/images/') &&
  (req.method === 'GET' ||
    req.method === 'HEAD' ||
    String(req.headers.accept || '').includes('text/html'));

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.json')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      } else if (path.relative(distDir, filePath).startsWith('assets' + path.sep)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }
  }));
  app.all('*', (req, res) => {
    if (!shouldServeSpa(req)) {
      return res.status(404).json({ error: `Route ${req.originalUrl} not found` });
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  // Fallback for SPA routing when dist directory is building or missing
  app.all('*', (req, res) => {
    if (!shouldServeSpa(req)) {
      return res.status(404).json({ error: `Route ${req.originalUrl} not found` });
    }
    const devHtml = path.resolve(ROOT_DIR, 'index.html');
    if (fs.existsSync(devHtml)) {
      res.sendFile(devHtml);
    } else {
      res.send(`<!DOCTYPE html><html><head><title>TouchQR SaaS</title></head><body><div id="root"></div></body></html>`);
    }
  });
}

// Global Express Serverless Error Handler (Guarantees clean JSON and prevents sensitive error leaks)
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) {
    console.error('[UNHANDLED EXPRESS ERROR]', err);
  } else {
    console.warn(`[EXPRESS ${status}]`, err.message);
  }
  if (res.headersSent) {
    return next(err);
  }
  if (status >= 400 && status < 500) {
    return res.status(status).json({
      error: err.type === 'entity.parse.failed' ? 'Invalid JSON payload' : (err.message || 'Bad Request'),
      status
    });
  }
  res.status(500).json({
    error: 'Internal Server Error',
    status: 500
  });
});

// Start Server
async function startServer(initialPort = PORT) {
  try {
    await initDb();
    isDbReady = true;

    // 🧹 Purge all old cancelled/rejected orders immediately on startup
    purgeCancelledOrdersOlderThan3Mins().then(() => {
      console.log('⚡ [ORDER CLEANUP] Purged old cancelled/rejected orders from database.');
    }).catch(err => console.warn('Startup order purge notice:', err.message));

    const triggerGlobalCompaction = async () => {
      try {
        const activeRestos = await query(`
          SELECT r.id, r.name, r.plan_tier, 
                 COALESCE(r.order_retention_days, p.order_retention_days, 90) AS retention_days
          FROM restaurants r
          LEFT JOIN saas_plans p ON LOWER(p.key) = LOWER(r.plan_tier)
          WHERE r.active = true
        `);

        if (!activeRestos || activeRestos.length === 0) return;

        let totalSummarizedDays = 0;
        let totalPurgedOrders = 0;

        for (const resto of activeRestos) {
          try {
            const retentionDays = Math.max(1, parseInt(resto.retention_days, 10) || 90);
            const res = await runAutoDataSummarization(retentionDays, resto.id);
            if (res && res.purged_orders > 0) {
              totalSummarizedDays += res.summarized_days || 0;
              totalPurgedOrders += res.purged_orders || 0;
              console.log(`⚡ [TENANT AUTO COMPACTION] Restaurant [ID ${resto.id}] "${resto.name}" (Plan: ${resto.plan_tier || 'basic'}) compacted ${res.summarized_days} days, purged ${res.purged_orders} raw orders (Policy: ${retentionDays} Days).`);
            }
          } catch (tenantErr) {
            console.warn(`[AUTO COMPACTION] Warning processing restaurant ID ${resto.id}:`, tenantErr.message);
          }
        }

        if (totalPurgedOrders > 0) {
          console.log(`⚡ [GLOBAL AUTO COMPACTION COMPLETE] Total ${totalSummarizedDays} days summarized and ${totalPurgedOrders} old raw orders purged across active fleet.`);
        }
      } catch (err) {
        console.warn('Auto summarization engine notice:', err.message);
      }
    };

    let currentPort = Number(initialPort) || 5000;
    const server = await new Promise((resolve, reject) => {
      const listenAttempt = (portNum) => {
        const candidateServer = app.listen(portNum, () => {
          console.log(`✨ TouchQR Server running on http://localhost:${portNum}`);
          resolve(candidateServer);
        });
        candidateServer.on('error', (err) => {
          if (err.code === 'EADDRINUSE' && !isProductionRuntime && portNum < (Number(initialPort) || 5000) + 10) {
            console.warn(`Port ${portNum} in use, trying port ${portNum + 1}...`);
            try { candidateServer.close(); } catch {}
            listenAttempt(portNum + 1);
          } else {
            reject(err);
          }
        });
      };
      listenAttempt(currentPort);
    });

    // Register background cron & intervals ONLY ONCE after listening succeeds
    startSubscriptionCron();
    triggerGlobalCompaction();
    const compactionTimer = setInterval(triggerGlobalCompaction, 24 * 60 * 60 * 1000);
    compactionTimer.unref?.();

    let isPurgingCancelled = false;
    const purgeTimer = setInterval(() => {
      if (isPurgingCancelled) return;
      isPurgingCancelled = true;
      purgeCancelledOrdersOlderThan3Mins()
        .catch(err => console.warn('Purge cancelled orders notice:', err.message))
        .finally(() => { isPurgingCancelled = false; });
    }, 30 * 1000);
    purgeTimer.unref?.();

    let isAutoFiringCinema = false;
    const cinemaAutoFireTimer = setInterval(() => {
      if (isAutoFiringCinema) return;
      isAutoFiringCinema = true;
      runCinemaIntervalAutoFire(null)
        .catch(err => console.warn('Cinema interval auto-fire notice:', err.message))
        .finally(() => { isAutoFiringCinema = false; });
    }, 60 * 1000);
    cinemaAutoFireTimer.unref?.();

    const diag = getR2Diagnostics();
    console.log('⚡ [R2 STORAGE DIAGNOSTICS] Status:', JSON.stringify(diag));

    // 🛡️ Graceful Shutdown Handler
    let isShuttingDown = false;
    const shutdown = async (signal) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      console.log(`\n🛑 [SHUTDOWN] Received ${signal}. Commencing graceful shutdown...`);
      clearInterval(compactionTimer);
      clearInterval(purgeTimer);
      clearInterval(cinemaAutoFireTimer);

      server.close(async () => {
        console.log('⚡ [SHUTDOWN] HTTP server closed.');
        try {
          await closeRateLimiterRedis();
          if (typeof closeDbPool === 'function') {
            await closeDbPool();
            console.log('⚡ [SHUTDOWN] Database pool closed.');
          }
        } catch (e) {
          console.warn('Shutdown notice:', e.message);
        }
        console.log('✓ [SHUTDOWN] Graceful shutdown completed cleanly.');
        process.exit(0);
      });
      server.closeAllConnections?.();

      setTimeout(() => {
        console.error('⚠️ [SHUTDOWN] Forced shutdown after 10s timeout.');
        process.exit(1);
      }, 10000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  }
}

if (process.env.VERCEL || process.env.NODE_ENV === 'test') {
  // Serverless execution environment
} else {
  startServer();
}

export default app;
