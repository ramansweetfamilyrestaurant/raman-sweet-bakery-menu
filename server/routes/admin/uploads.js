import express from 'express';
import fs from 'fs';
import path from 'path';
import { query, saveImageToDb, saveR2ImageToDb, getImageRecordFromDb } from '../../db.js';
import { authenticateToken, requireActiveSubscription, requireManagerOrOwnerRole, requireOwnerRole } from '../../middleware/auth.js';
import { isR2Active, uploadImageToR2, getR2Diagnostics, purgeOrphanedR2Objects } from '../../services/r2ImageService.js';

export function createUploadsRouter({ upload, cleanupImage, getSharp, fetchBoundedExternalImageBuffer }) {
  const router = express.Router();
// Safe Diagnostics Endpoint for Storage Status
router.get('/storage-status', authenticateToken, (req, res) => {
  res.json(getR2Diagnostics());
});

router.post('/upload', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      console.warn('[UPLOAD NOTICE] Multer file upload error:', err.message);
      return res.status(400).json({ success: false, error: err.message || 'Image upload failed' });
    }
    next();
  });
}, async (req, res) => {
  console.log('[R2 UPLOAD TRACE] request received');
  console.log('[R2 UPLOAD TRACE] route reached');

  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No image file uploaded' });
  }

  // Get buffer safely from memoryStorage (or fallback file path if present)
  const fileBuffer = req.file.buffer || (req.file.path && fs.existsSync(req.file.path) ? fs.readFileSync(req.file.path) : null);
  if (!fileBuffer) {
    return res.status(400).json({ success: false, error: 'No image buffer received' });
  }

  const rawBase = path.parse(req.file.filename || req.file.originalname || 'image').name
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48) || 'image';
  const safeFilename = `${Date.now()}-${Math.round(Math.random() * 1e6)}-${rawBase}`;
  console.log('[R2 UPLOAD TRACE] filename:', safeFilename);

  // Validate File Size (max 10MB)
  if (req.file.size > 10 * 1024 * 1024) {
    if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, error: 'Image file size exceeds maximum limit of 10MB' });
  }

  // Validate MIME type and file magic bytes (including safe sanitized SVG for branding/logos)
  const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml'];
  const headerMime = String(req.file.mimetype || '').toLowerCase();
  const isSafeSvgBuffer = (buf) => {
    if (!buf || buf.length === 0 || buf.length > 2 * 1024 * 1024) return false;
    const head = buf.slice(0, 512).toString('utf8').trimStart();
    if (!/^<(?:svg|\?xml)/i.test(head)) return false;
    const text = buf.toString('utf8');
    if (!/<svg[\s>]/i.test(text)) return false;
    // Block scripts, event handlers, foreignObject, and dangerous URI schemes
    if (/<script[\s>]/i.test(text) || /<foreignObject[\s>]/i.test(text) || /\son[a-z]+\s*=/i.test(text) || /(?:javascript|vbscript|data:text\/html):/i.test(text)) {
      return false;
    }
    return true;
  };
  const detectImageMimeFromBytes = (buf) => {
    if (!buf || buf.length < 4) return null;
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
    if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    if (buf.length >= 12 && buf.slice(4, 8).toString('ascii') === 'ftyp' && ['avif', 'avis', 'heic', 'mif1'].includes(buf.slice(8, 12).toString('ascii'))) return 'image/avif';
    if (headerMime === 'image/svg+xml' && isSafeSvgBuffer(buf)) return 'image/svg+xml';
    return null;
  };
  const detectedMime = detectImageMimeFromBytes(fileBuffer);
  if (!allowedMimeTypes.includes(headerMime) || !detectedMime) {
    if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, error: 'Invalid image file. Only genuine JPEG, PNG, WebP, GIF, and AVIF images are allowed' });
  }
  const effectiveMimeType = detectedMime;

  const allowedEntityTypes = new Set(['dishes', 'categories', 'combos', 'banners', 'avatars', 'logos', 'misc', 'superadmin', 'branding']);
  const rawEntityType = String(req.query?.entityType || req.body?.entityType || 'dishes').trim().toLowerCase();
  const entityType = allowedEntityTypes.has(rawEntityType) ? rawEntityType : 'dishes';
  const isSuperAdminUpload = req.user?.role === 'superadmin' && (entityType === 'superadmin' || entityType === 'branding' || !req.user?.restaurant_id);
  const restaurantId = isSuperAdminUpload ? null : (req.user ? req.user.restaurant_id : null);
  if (!isSuperAdminUpload && !restaurantId) {
    if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    return res.status(401).json({ success: false, error: 'Unauthorized: Valid tenant restaurant_id is required for image upload' });
  }

  const r2Configured = isR2Active();

  if (r2Configured) {
    try {
      console.log('[R2 UPLOAD TRACE] Uploading to Cloudflare R2 bucket');
      const r2Result = await uploadImageToR2({
        buffer: fileBuffer,
        mimeType: effectiveMimeType,
        restaurantId,
        entityType
      });

      await saveR2ImageToDb(
        safeFilename,
        r2Result.mimeType,
        r2Result.objectKey,
        r2Result.publicUrl,
        restaurantId,
        fileBuffer
      );

      if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);

      const rawProxyUrl = `/api/r2-proxy/${r2Result.objectKey}`;
      const proxyUrl = isSuperAdminUpload ? `${rawProxyUrl}?v=${Date.now()}` : rawProxyUrl;
      return res.json({
        success: true,
        url: proxyUrl,
        r2ProxyUrl: proxyUrl,
        key: r2Result.objectKey,
        r2Url: r2Result.publicUrl
      });
    } catch (r2Err) {
      console.warn('[R2 UPLOAD NOTICE] R2 upload error, falling back to database storage:', r2Err.message);
    }
  }

  // RESILIENT FALLBACK: Store image buffer in Neon PostgreSQL database stored_images table
  try {
    const mimeLower = String(effectiveMimeType || '').toLowerCase();
    const ext = mimeLower.includes('svg') ? 'svg'
      : mimeLower.includes('png') ? 'png'
        : mimeLower.includes('webp') ? 'webp'
          : mimeLower.includes('gif') ? 'gif'
            : mimeLower.includes('avif') ? 'avif'
              : 'jpg';
    const objectKey = (isSuperAdminUpload)
      ? `superadmin/branding/${safeFilename}.${ext}`
      : (restaurantId ? `restaurants/${restaurantId}/${entityType}/${safeFilename}.${ext}` : `uploads/${safeFilename}.${ext}`);

    const rawProxyUrl = `/api/r2-proxy/${objectKey}`;
    const proxyUrl = isSuperAdminUpload ? `${rawProxyUrl}?v=${Date.now()}` : rawProxyUrl;

    await saveR2ImageToDb(
      safeFilename,
      effectiveMimeType,
      objectKey,
      rawProxyUrl,
      restaurantId,
      fileBuffer
    );
    await saveImageToDb(safeFilename, effectiveMimeType, fileBuffer);

    if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);

    return res.json({
      success: true,
      url: proxyUrl,
      r2ProxyUrl: proxyUrl,
      key: objectKey,
      storage: 'database'
    });
  } catch (localErr) {
    if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    console.error('[IMAGE UPLOAD ERROR] Storage fallback error:', localErr.message);
    return res.status(500).json({ success: false, error: localErr.message });
  }
});

// Delete Image Endpoint (For cleaning up temporary/deleted images)
router.post('/upload/delete', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const { imageUrl } = req.body || {};
    if (!imageUrl || typeof imageUrl !== 'string') {
      return res.json({ success: true });
    }
    const isSuperAdmin = req.user?.role === 'superadmin';
    const tenantId = !isSuperAdmin ? req.user?.restaurant_id : null;
    if (!isSuperAdmin) {
      if (!tenantId) {
        return res.status(403).json({ error: 'Not authorized to delete this image' });
      }
      const cleanUrl = imageUrl.trim();
      const r2KeyMatch = cleanUrl.match(/^(?:https?:\/\/[^/?#]+)?\/?(?:api\/r2-proxy\/)?(restaurants\/(\d+)\/[^?#]+)/i);
      const ownsR2Prefix = Boolean(r2KeyMatch && !r2KeyMatch[1].includes('..') && Number(r2KeyMatch[2]) === Number(tenantId));
      const ownsLocalOrDb = await (async () => {
        const match = cleanUrl.match(/\/api\/images\/([^\s/?#'"]+)/);
        const filename = match ? match[1] : cleanUrl.replace(/^\/+/, '');
        const rec = await getImageRecordFromDb(filename);
        return Boolean(rec && Number(rec.restaurant_id) === Number(tenantId));
      })();
      if (!ownsR2Prefix && !ownsLocalOrDb) {
        return res.status(403).json({ error: 'Cannot delete images belonging to another restaurant' });
      }
    }
    await cleanupImage(imageUrl, isSuperAdmin ? null : tenantId);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete image' });
  }
});

// Purge Orphaned R2 Bucket Objects Endpoint
router.post('/r2/purge-orphans', authenticateToken, requireOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    if (req.user?.role !== 'superadmin') {
      return res.status(403).json({ error: 'Forbidden: Super Admin access required' });
    }
    const dishes = await query("SELECT image FROM dishes WHERE image IS NOT NULL AND image != ''").catch(() => []);
    const cats = await query("SELECT image FROM categories WHERE image IS NOT NULL AND image != ''").catch(() => []);
    const restos = await query("SELECT logo FROM restaurants WHERE logo IS NOT NULL AND logo != ''").catch(() => []);
    const combos = await query("SELECT image FROM combos WHERE image IS NOT NULL AND image != ''").catch(() => []);
    const announcements = await query("SELECT image_url FROM announcements WHERE image_url IS NOT NULL AND image_url != ''").catch(() => []);
    const stored = await query("SELECT image_key FROM stored_images WHERE image_key IS NOT NULL AND image_key != ''").catch(() => []);

    const allUrls = [...dishes, ...cats, ...restos, ...combos, ...announcements]
      .map(r => r.image || r.logo || r.image_url)
      .filter(Boolean);
    const activeR2Keys = [];

    allUrls.forEach(url => {
      const match = url.match(/restaurants\/[^\s'"]+/);
      if (match && match[0]) activeR2Keys.push(match[0]);
    });

    stored.forEach(s => {
      if (s.image_key) activeR2Keys.push(s.image_key);
    });

    const result = await purgeOrphanedR2Objects(activeR2Keys);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Safe Legacy Base64 -> Cloudflare R2 Migration Endpoint
router.post('/r2/migrate-images', authenticateToken, requireOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    if (req.user?.role !== 'superadmin') {
      return res.status(403).json({ error: 'Forbidden: Super Admin access required' });
    }
    const sharp = await getSharp();
    if (!sharp) {
      return res.status(503).json({ error: 'Image processor unavailable' });
    }
    const isDryRun = req.query.dryRun === 'true' || req.body?.dryRun === true;
    const limit = req.query.limit ? parseInt(req.query.limit, 10) : (req.body?.limit ? parseInt(req.body.limit, 10) : null);
    const batchSize = req.query.batch ? parseInt(req.query.batch, 10) : 25;

    const allRows = await query("SELECT filename, mime_type, storage_provider, image_key, image_url, restaurant_id, data FROM stored_images ORDER BY filename ASC");

    const stats = {
      totalRecords: allRows.length,
      alreadyR2: 0,
      migrationCandidates: 0,
      successful: 0,
      failed: 0,
      skipped: 0,
      invalidBase64: 0,
      invalidImage: 0,
      missingRestaurantId: 0,
      failedRecords: []
    };

    const candidates = [];
    allRows.forEach(r => {
      if (r.storage_provider === 'r2' && r.image_key) {
        stats.alreadyR2++;
        stats.skipped++;
      } else {
        candidates.push(r);
      }
    });

    stats.migrationCandidates = candidates.length;
    let itemsToProcess = candidates;
    if (limit && limit > 0) {
      itemsToProcess = candidates.slice(0, limit);
    }

    for (let i = 0; i < itemsToProcess.length; i += batchSize) {
      const currentBatch = itemsToProcess.slice(i, i + batchSize);
      for (const row of currentBatch) {
        const restoId = row.restaurant_id;
        if (!restoId) {
          stats.missingRestaurantId++;
          stats.failed++;
          continue;
        }

        if (!row.data || typeof row.data !== 'string' || row.data.trim().length === 0) {
          stats.invalidBase64++;
          stats.failed++;
          stats.failedRecords.push({ filename: row.filename, restaurant_id: restoId, reason: 'Empty Base64 data' });
          continue;
        }

        let base64Clean = row.data.trim();
        if (base64Clean.includes('base64,')) base64Clean = base64Clean.split('base64,')[1];

        let rawBuffer;
        try {
          rawBuffer = Buffer.from(base64Clean, 'base64');
          if (!rawBuffer || rawBuffer.length === 0) throw new Error('Empty decoded buffer');
        } catch (b64Err) {
          stats.invalidBase64++;
          stats.failed++;
          stats.failedRecords.push({ filename: row.filename, restaurant_id: restoId, reason: b64Err.message });
          continue;
        }

        let webpBuffer;
        try {
          const imagePipeline = sharp(rawBuffer);
          const meta = await imagePipeline.metadata();
          if (!meta || !meta.format) throw new Error('Invalid image bytes');

          let transformer = sharp(rawBuffer);
          if (meta.width && meta.width > 1200) {
            transformer = transformer.resize(1200, null, { withoutEnlargement: true });
          }

          webpBuffer = await transformer.webp({ quality: 85 }).toBuffer();
        } catch (imgErr) {
          stats.invalidImage++;
          stats.failed++;
          stats.failedRecords.push({ filename: row.filename, restaurant_id: restoId, reason: imgErr.message });
          continue;
        }

        let entityType = 'dishes';
        if (row.filename.includes('category') || row.filename.includes('cat')) entityType = 'categories';
        else if (row.filename.includes('logo') || row.filename.includes('resto')) entityType = 'logos';

        if (isDryRun) {
          stats.successful++;
          continue;
        }

        try {
          const r2Result = await uploadImageToR2({
            buffer: webpBuffer,
            mimeType: 'image/webp',
            restaurantId: restoId,
            entityType
          });

          if (!r2Result || !r2Result.objectKey) throw new Error('Empty R2 key returned');

          const proxyUrl = `/api/r2-proxy/${r2Result.objectKey}`;
          const finalUrl = r2Result.publicUrl || proxyUrl;

          // SAFE DB UPDATE: UPDATE storage_provider, image_key, image_url ONLY. LEAVE DATA COLUMN INTACT!
          await query(
            "UPDATE stored_images SET storage_provider = 'r2', image_key = $1, image_url = $2 WHERE filename = $3",
            [r2Result.objectKey, finalUrl, row.filename]
          );

          stats.successful++;
        } catch (uploadErr) {
          stats.failed++;
          stats.failedRecords.push({ filename: row.filename, restaurant_id: restoId, reason: uploadErr.message });
        }
      }
    }

    res.json({ success: true, isDryRun, limit, stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auto-Mirror External & Local Images -> Cloudflare R2 for All Restaurants
router.post('/r2/mirror-external', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    if (req.user?.role !== 'superadmin') {
      return res.status(403).json({ error: 'Forbidden: Super Admin access required' });
    }
    const sharp = await getSharp();
    if (!sharp) {
      return res.status(503).json({ error: 'Image processor unavailable' });
    }
    let mirroredCount = 0;
    let failCount = 0;

    // 1. Mirror Restaurant Logos
    const restos = await query("SELECT id, name, logo FROM restaurants WHERE logo NOT LIKE '%/api/r2-proxy/%' AND logo IS NOT NULL AND logo != '' AND logo != '/uploads/logo.jpg'");
    for (const r of restos) {
      try {
        let inputBuffer = null;
        if (r.logo.startsWith('/uploads/')) {
          const localPath = path.resolve('public', r.logo.replace(/^\//, ''));
          if (fs.existsSync(localPath)) inputBuffer = fs.readFileSync(localPath);
        } else if (r.logo.startsWith('http')) {
          inputBuffer = await fetchBoundedExternalImageBuffer(r.logo);
        }

        if (inputBuffer && inputBuffer.length > 0) {
          const webpBuffer = await sharp(inputBuffer).resize(800, null, { withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
          const r2Result = await uploadImageToR2({ buffer: webpBuffer, mimeType: 'image/webp', restaurantId: r.id, entityType: 'logos' });
          if (r2Result && r2Result.objectKey) {
            const proxyUrl = `/api/r2-proxy/${r2Result.objectKey}`;
            await query("UPDATE restaurants SET logo = $1 WHERE id = $2", [proxyUrl, r.id]);
            await saveR2ImageToDb(`logo-mirrored-${r.id}-${Date.now()}.webp`, 'image/webp', r2Result.objectKey, r2Result.publicUrl || proxyUrl, r.id);
            mirroredCount++;
          }
        }
      } catch (err) {
        failCount++;
      }
    }

    // 2. Mirror Categories
    const categories = await query("SELECT id, name, restaurant_id, image FROM categories WHERE image NOT LIKE '%/api/r2-proxy/%' AND image IS NOT NULL AND image != '' AND image != '/uploads/logo.jpg'");
    for (const cat of categories) {
      try {
        let inputBuffer = null;
        if (cat.image.startsWith('/uploads/')) {
          const localPath = path.resolve('public', cat.image.replace(/^\//, ''));
          if (fs.existsSync(localPath)) inputBuffer = fs.readFileSync(localPath);
        } else if (cat.image.startsWith('http')) {
          inputBuffer = await fetchBoundedExternalImageBuffer(cat.image);
        }

        if (inputBuffer && inputBuffer.length > 0 && cat.restaurant_id) {
          const webpBuffer = await sharp(inputBuffer).resize(1000, null, { withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
          const r2Result = await uploadImageToR2({ buffer: webpBuffer, mimeType: 'image/webp', restaurantId: cat.restaurant_id, entityType: 'categories' });
          if (r2Result && r2Result.objectKey) {
            const proxyUrl = `/api/r2-proxy/${r2Result.objectKey}`;
            await query("UPDATE categories SET image = $1 WHERE id = $2", [proxyUrl, cat.id]);
            await saveR2ImageToDb(`cat-mirrored-${cat.id}-${Date.now()}.webp`, 'image/webp', r2Result.objectKey, r2Result.publicUrl || proxyUrl, cat.restaurant_id);
            mirroredCount++;
          }
        }
      } catch (err) {
        failCount++;
      }
    }

    // 3. Mirror Dishes
    const dishes = await query("SELECT id, name, restaurant_id, image FROM dishes WHERE image NOT LIKE '%/api/r2-proxy/%' AND image IS NOT NULL AND image != '' AND image != '/uploads/logo.jpg'");
    for (const dish of dishes) {
      try {
        let inputBuffer = null;
        if (dish.image.startsWith('/uploads/')) {
          const localPath = path.resolve('public', dish.image.replace(/^\//, ''));
          if (fs.existsSync(localPath)) inputBuffer = fs.readFileSync(localPath);
        } else if (dish.image.startsWith('http')) {
          inputBuffer = await fetchBoundedExternalImageBuffer(dish.image);
        }

        if (inputBuffer && inputBuffer.length > 0 && dish.restaurant_id) {
          const webpBuffer = await sharp(inputBuffer).resize(1200, null, { withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
          const r2Result = await uploadImageToR2({ buffer: webpBuffer, mimeType: 'image/webp', restaurantId: dish.restaurant_id, entityType: 'dishes' });
          if (r2Result && r2Result.objectKey) {
            const proxyUrl = `/api/r2-proxy/${r2Result.objectKey}`;
            await query("UPDATE dishes SET image = $1 WHERE id = $2", [proxyUrl, dish.id]);
            await saveR2ImageToDb(`dish-mirrored-${dish.id}-${Date.now()}.webp`, 'image/webp', r2Result.objectKey, r2Result.publicUrl || proxyUrl, dish.restaurant_id);
            mirroredCount++;
          }
        }
      } catch (err) {
        failCount++;
      }
    }

    res.json({ success: true, mirroredCount, failCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

  return router;
}
