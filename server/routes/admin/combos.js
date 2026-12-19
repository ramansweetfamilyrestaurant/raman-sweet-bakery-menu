import express from 'express';
import { query, logAudit } from '../../db.js';
import { authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription } from '../../middleware/auth.js';
import { isAuthoritativeComplimentaryTenant } from '../../services/subscriptionState.js';
import { clearMenuBundleCache, enrichItemsWithActiveOffers } from '../api.js';
import { parseComboItems, isFlagEnabled, resolveComboDietType } from '../../utils/comboHelper.js';
import { resolveBusinessProfile } from '../../config/businessTaxonomy.js';

function parsePositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function createCombosRouter({ cleanupImage, processExternalImageUrl, resolveEffectivePlanLimit }) {
  const router = express.Router();
// ========== COMBO / THALI DEALS CRUD (OPERATIONAL ROUTES) ==========

// GET all combos for admin
router.get('/combos', authenticateToken, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const [combos, restoRows] = await Promise.all([
      query('SELECT * FROM combos WHERE restaurant_id = $1 ORDER BY sort_order ASC, id DESC', [targetId]),
      query('SELECT currency_symbol FROM restaurants WHERE id = $1', [targetId]).catch(() => [])
    ]);
    const sym = (restoRows?.[0]?.currency_symbol !== null && restoRows?.[0]?.currency_symbol !== undefined) ? restoRows[0].currency_symbol : '₹';
    const { enrichedCombos } = await enrichItemsWithActiveOffers(targetId, [], combos || [], sym);
    res.json(enrichedCombos);
  } catch (err) {
    console.error('Fetch combos error:', err);
    res.status(500).json({ error: 'Failed to fetch combos' });
  }
});

async function validateComboItemsAndPolicy({ targetId, cleanName, description, parsedItems, currentResto }) {
  const tenantDishes = await query('SELECT id, name, type FROM dishes WHERE restaurant_id = $1', [targetId]).catch(() => []);
  const tenantDishMap = new Map((tenantDishes || []).map(d => [String(d.id), d]));

  for (const item of parsedItems) {
    if (!item || typeof item !== 'object') {
      return { error: 'Each combo item must be an object' };
    }
    if (item.dish_id !== undefined && item.dish_id !== null && String(item.dish_id).trim() !== '') {
      const cleanDishId = String(item.dish_id).trim();
      if (!tenantDishMap.has(cleanDishId)) {
        return { error: 'All combo component dishes must belong to your restaurant.' };
      }
    }
  }

  const businessProfile = resolveBusinessProfile(currentResto || {});
  if (businessProfile.is_pure_veg) {
    const resolvedDiet = resolveComboDietType({ name: cleanName, description, items: parsedItems }, tenantDishMap);
    if (resolvedDiet !== 'veg') {
      return { error: 'Pure Veg businesses can only create vegetarian combos.' };
    }
  }
  return { error: null, tenantDishMap };
}

// POST create new combo
router.post('/combos', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const { name, name_hi, description, price, image, items, badge, sort_order } = req.body;
    const cleanName = String(name || '').trim();
    const cleanNameHi = name_hi !== undefined && name_hi !== null ? String(name_hi).trim().slice(0, 255) : '';
    const numericPrice = (price === undefined || price === null || price === '' || typeof price === 'boolean') ? NaN : Number(price);
    const parsedItems = parseComboItems(items);
    if (!cleanName || !Number.isFinite(numericPrice) || numericPrice < 0 || !items || parsedItems.length === 0) {
      return res.status(400).json({ error: 'Name, valid non-negative price, and items are required' });
    }

    const restoRows = await query(
      'SELECT * FROM restaurants WHERE id = $1',
      [targetId]
    );
    const currentResto = restoRows[0] || {};
    const isComplimentary = isAuthoritativeComplimentaryTenant(currentResto);
    const planTier = (currentResto.plan_tier || 'pro').toLowerCase();
    const isUnlimitedPlan = planTier === 'enterprise' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan' || planTier === 'vip';

    const planRows = await query('SELECT max_combos FROM saas_plans WHERE LOWER(key) = $1', [planTier]);
    const maxCombos = resolveEffectivePlanLimit({
      isComplimentary,
      overrideVal: currentResto.max_combos,
      planVal: planRows[0]?.max_combos,
      tierFallback: isUnlimitedPlan ? 9999 : (planTier === 'basic' ? 3 : 10)
    });

    const countRows = await query('SELECT COUNT(*) as count FROM combos WHERE restaurant_id = $1', [targetId]);
    const currentCount = parseInt(countRows[0]?.count || 0, 10);

    if (currentCount >= maxCombos) {
      return res.status(403).json({
        success: false,
        error: 'plan_limit_reached',
        resource: 'combos',
        limit: maxCombos,
        current_count: currentCount,
        message: `Combo limit reached! Your ${planTier.toUpperCase()} plan allows a maximum of ${maxCombos} combos. Please upgrade your SaaS plan to add more.`,
        limit_reached: true,
        max_combos: maxCombos
      });
    }

    const itemValidation = await validateComboItemsAndPolicy({ targetId, cleanName, description, parsedItems, currentResto });
    if (itemValidation.error) {
      return res.status(400).json({ error: itemValidation.error });
    }

    const itemsStr = JSON.stringify(parsedItems);
    const processedImage = await processExternalImageUrl(image, targetId, 'combos');
    const numericSortOrder = Number.isFinite(Number(sort_order)) ? Math.max(0, Math.trunc(Number(sort_order))) : 0;
    const result = await query(
      'INSERT INTO combos (restaurant_id, name, name_hi, description, price, image, items, badge, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id',
      [targetId, cleanName, cleanNameHi, description || '', numericPrice, processedImage || null, itemsStr, badge || '', numericSortOrder]
    );

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const newComboId = result[0]?.id || result.lastInsertRowid;
    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_COMBO_CREATED',
      `Created combo '${cleanName}' (ID: ${newComboId}, Price: ₹${numericPrice})`
    );

    res.json({ id: newComboId, message: 'Combo created successfully' });
  } catch (err) {
    console.error('Create combo error:', err);
    res.status(500).json({ error: 'Failed to create combo' });
  }
});

// PUT update combo
router.put('/combos/:id', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const comboId = parsePositiveInt(req.params.id);
    if (!comboId) {
      return res.status(400).json({ error: 'Invalid combo id' });
    }
    const { name, name_hi, description, price, image, items, badge, sort_order, available } = req.body;

    // Fetch old combo to verify tenant isolation and track old prices/images/availability
    const oldComboRows = await query('SELECT id, name, name_hi, description, price, image, items, badge, sort_order, available FROM combos WHERE id = $1 AND restaurant_id = $2', [comboId, targetId]);
    if (!oldComboRows || oldComboRows.length === 0) {
      return res.status(404).json({ error: 'Combo not found' });
    }
    const oldCombo = oldComboRows[0];

    const cleanName = name !== undefined ? String(name).trim() : oldCombo.name;
    if (price !== undefined && (price === null || price === '' || typeof price === 'boolean')) {
      return res.status(400).json({ error: 'Valid combo name and non-negative price are required' });
    }
    const hasPriceInput = price !== undefined;
    const numericPrice = hasPriceInput ? Number(price) : Number(oldCombo.price);
    if (!cleanName || !Number.isFinite(numericPrice) || numericPrice < 0) {
      return res.status(400).json({ error: 'Valid combo name and non-negative price are required' });
    }

    let parsedItems = parseComboItems(oldCombo.items);
    if (items !== undefined) {
      parsedItems = parseComboItems(items);
      if (parsedItems.length === 0) {
        return res.status(400).json({ error: 'Combo must include at least one item' });
      }
    }

    const restoRows = await query(
      'SELECT resto_type, business_type, food_type, service_model FROM restaurants WHERE id = $1',
      [targetId]
    ).catch(() => []);
    const itemValidation = await validateComboItemsAndPolicy({
      targetId,
      cleanName,
      description: description !== undefined ? description : oldCombo.description,
      parsedItems,
      currentResto: restoRows[0] || {}
    });
    if (itemValidation.error) {
      return res.status(400).json({ error: itemValidation.error });
    }

    const itemsStr = JSON.stringify(parsedItems);
    const preservedAvailable = available !== undefined && available !== null
      ? isFlagEnabled(available, true)
      : isFlagEnabled(oldCombo.available, true);
    const nextSortOrder = (sort_order !== undefined && sort_order !== null && sort_order !== '' && Number.isFinite(Number(sort_order)))
      ? Math.max(0, Math.trunc(Number(sort_order)))
      : Math.max(0, Number(oldCombo.sort_order) || 0);

    const processedImage = image !== undefined
      ? await processExternalImageUrl(image, targetId, 'combos')
      : oldCombo.image;

    const oldImage = oldCombo.image;
    const nextNameHi = name_hi !== undefined && name_hi !== null ? String(name_hi).trim().slice(0, 255) : (oldCombo.name_hi || '');
    await query(
      'UPDATE combos SET name = $1, name_hi = $2, description = $3, price = $4, image = $5, items = $6, badge = $7, sort_order = $8, available = $9 WHERE id = $10 AND restaurant_id = $11',
      [cleanName, nextNameHi, description !== undefined ? (description || '') : (oldCombo.description || ''), numericPrice, processedImage, itemsStr, badge !== undefined ? (badge || '') : (oldCombo.badge || ''), nextSortOrder, preservedAvailable, comboId, targetId]
    );

    // Clean up replaced or removed combo image after DB update so isImageKeyInUse does not see this row
    try {
      if (oldImage && oldImage !== processedImage) {
        await cleanupImage(oldImage, targetId);
      }
    } catch (cleanErr) {
      console.warn('Notice cleaning up replaced combo image:', cleanErr.message);
    }

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const priceChanged = hasPriceInput && numericPrice !== Number(oldCombo.price);
    const comboDetail = priceChanged
      ? `Updated combo '${cleanName}' (ID: ${comboId}) - Price: ₹${oldCombo.price} -> ₹${numericPrice}`
      : `Updated combo '${cleanName}' (ID: ${comboId})`;
    await logAudit(targetId, req.user?.role || 'tenant_admin', 'TENANT_COMBO_UPDATED', comboDetail);

    res.json({ message: 'Combo updated successfully' });
  } catch (err) {
    console.error('Update combo error:', err);
    res.status(500).json({ error: 'Failed to update combo' });
  }
});

// PATCH toggle combo availability
router.patch('/combos/:id/toggle', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid combo id' });
    }
    const { available } = req.body || {};
    if (available === undefined || available === null) {
      return res.status(400).json({ error: 'available flag is required' });
    }
    const availBool = isFlagEnabled(available, false);

    // Verify combo belongs strictly to this tenant and fetch its name
    const comboRows = await query('SELECT id, name FROM combos WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!comboRows || comboRows.length === 0) {
      return res.status(404).json({ error: 'Combo not found' });
    }
    const comboName = comboRows[0].name;

    await query('UPDATE combos SET available = $1 WHERE id = $2 AND restaurant_id = $3', [availBool, id, targetId]);

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_COMBO_TOGGLED',
      `Combo '${comboName}' (ID: ${id}) availability set to ${availBool ? 'available' : 'unavailable'}`
    );

    res.json({ success: true, message: 'Combo availability updated', available: availBool });
  } catch (err) {
    console.error('Toggle combo error:', err);
    res.status(500).json({ error: 'Failed to toggle combo' });
  }
});

// DELETE combo
router.delete('/combos/:id', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid combo id' });
    }

    // Fetch combo to verify tenant isolation before deleting
    const comboRows = await query('SELECT id, name, image FROM combos WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!comboRows || comboRows.length === 0) {
      return res.status(404).json({ error: 'Combo not found' });
    }
    const deletedCombo = comboRows[0];
    await query('DELETE FROM combos WHERE id = $1 AND restaurant_id = $2', [id, targetId]);

    if (deletedCombo.image) {
      await cleanupImage(deletedCombo.image, targetId);
    }

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_COMBO_DELETED',
      `Deleted combo '${deletedCombo.name}' (ID: ${id})`
    );

    res.json({ message: 'Combo deleted successfully' });
  } catch (err) {
    console.error('Delete combo error:', err);
    res.status(500).json({ error: 'Failed to delete combo' });
  }
});

// POST generate Google Review AI Auto-Reply using Google Gemini 1.5 Flash (with fallback smart engine)
  return router;
}
