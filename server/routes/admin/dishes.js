import express from 'express';
import { query, logAudit } from '../../db.js';
import { authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription } from '../../middleware/auth.js';
import { isAuthoritativeComplimentaryTenant } from '../../services/subscriptionState.js';
import { clearMenuBundleCache } from '../api.js';
import { isFlagEnabled } from '../../utils/comboHelper.js';
import { resolveBusinessProfile } from '../../config/businessTaxonomy.js';

function parsePositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function createDishesRouter({ cleanupImage, processExternalImageUrl, resolveEffectivePlanLimit, normalizeDishType, parseAndValidateModifiers }) {
  const router = express.Router();
// Dish Management (Tenant Scoped - OPERATIONAL ROUTES)
router.get('/dishes', authenticateToken, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const dishes = await query('SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY id DESC', [targetId]);
    res.json(dishes);
  } catch (err) {
    console.error('Fetch dishes error:', err);
    res.status(500).json({ error: 'Failed to fetch dishes' });
  }
});

router.post('/dishes', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const {
      category_id, name, name_hi, description, description_hi, image, price, price_half,
      portion, portion_half_label, portion_full_label, badge, ingredients, taste_profile, type, available
    } = req.body;
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    const numPrice = Number(price);
    const hasValidPrice = price !== undefined && price !== null && price !== '' && typeof price !== 'boolean' && Number.isFinite(numPrice) && numPrice >= 0;
    const validCategoryId = parsePositiveInt(category_id);

    if (!trimmedName || !hasValidPrice || !validCategoryId) {
      return res.status(400).json({ error: 'Valid category id, name, and non-negative price are required' });
    }

    const hasHalfInput = price_half !== undefined && price_half !== null && price_half !== '';
    const numPriceHalf = hasHalfInput ? Number(price_half) : null;
    if (hasHalfInput && (typeof price_half === 'boolean' || !Number.isFinite(numPriceHalf) || numPriceHalf < 0)) {
      return res.status(400).json({ error: 'Half price must be a valid non-negative number' });
    }
    if (numPriceHalf !== null && numPriceHalf > numPrice) {
      return res.status(400).json({ error: 'Half price cannot be greater than full price' });
    }

    const cleanType = normalizeDishType(type, 'veg');
    if (!cleanType) {
      return res.status(400).json({ error: 'Invalid dietary type. Allowed values: veg, nonveg, egg.' });
    }
    const modCheck = parseAndValidateModifiers(req.body.modifiers, '[]');
    if (!modCheck.valid) {
      return res.status(400).json({ error: modCheck.error });
    }

    // Authoritative SaaS Plan Quota Check (Dishes) & Business Dietary Policy
    const restoRows = await query(
      'SELECT * FROM restaurants WHERE id = $1',
      [targetId]
    );
    const currentResto = restoRows[0] || {};
    const businessProfile = resolveBusinessProfile(currentResto);
    if (businessProfile.is_pure_veg && cleanType !== 'veg') {
      return res.status(400).json({ error: 'Pure Veg businesses can only list vegetarian items.' });
    }

    const isComplimentary = isAuthoritativeComplimentaryTenant(currentResto);
    const planTier = (currentResto.plan_tier || 'pro').toLowerCase();
    const isUnlimitedPlan = planTier === 'enterprise' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan' || planTier === 'vip';
    const planRows = await query('SELECT max_dishes FROM saas_plans WHERE LOWER(key) = $1', [planTier]);
    const rawMaxDishes = planRows[0]?.max_dishes;
    const maxDishes = resolveEffectivePlanLimit({
      isComplimentary,
      overrideVal: currentResto.max_dishes,
      planVal: rawMaxDishes,
      tierFallback: isUnlimitedPlan ? 9999 : (planTier === 'basic' ? 50 : 500)
    });

    const countRows = await query('SELECT COUNT(*)::int as count FROM dishes WHERE restaurant_id = $1', [targetId]);
    const currentCount = parseInt(countRows[0]?.count || 0, 10);

    if (currentCount >= maxDishes) {
      return res.status(403).json({
        success: false,
        error: 'plan_limit_reached',
        resource: 'dishes',
        limit: maxDishes,
        current_count: currentCount,
        message: `Dish limit reached! Your ${planTier.toUpperCase()} plan allows a maximum of ${maxDishes} dishes. Please upgrade your SaaS plan to add more.`
      });
    }

    // Verify category belongs strictly to this tenant restaurant
    const catCheck = await query('SELECT id, name FROM categories WHERE id = $1 AND restaurant_id = $2', [validCategoryId, targetId]);
    if (!catCheck || catCheck.length === 0) {
      return res.status(400).json({ error: 'Invalid category. The specified category does not belong to your restaurant.' });
    }
    const categoryName = catCheck[0]?.name || `Category #${validCategoryId}`;

    const processedImage = await processExternalImageUrl(image, targetId, 'dishes');
    const modifiersVal = modCheck.serialized;

    const availBool = available !== false && available !== 0 && available !== 'false' && available !== '0';
    const result = await query(
      `INSERT INTO dishes (
        restaurant_id, category_id, name, name_hi, description, description_hi, image, price, price_half, 
        portion, portion_half_label, portion_full_label, badge, ingredients, taste_profile, type, available, modifiers
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
      [
        targetId, validCategoryId, trimmedName, typeof name_hi === 'string' ? name_hi.trim() : '', description || '', description_hi || '', processedImage || '', numPrice, numPriceHalf,
        portion || '', portion_half_label || '', portion_full_label || '', badge || '', ingredients || '', taste_profile || '', cleanType, availBool, modifiersVal
      ]
    );

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const newDishId = result[0]?.id || result.lastInsertRowid;
    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_DISH_CREATED',
      `Created dish '${trimmedName}' (ID: ${newDishId}, Price: ₹${numPrice}${numPriceHalf !== null ? `, Half: ₹${numPriceHalf}` : ''}, Category: '${categoryName}')`
    );

    res.json({ success: true, id: newDishId });
  } catch (err) {
    console.error('Create dish error:', err);
    res.status(500).json({ error: 'Failed to create dish' });
  }
});

router.put('/dishes/:id', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid dish id' });
    }
    const {
      category_id, name, name_hi, description, description_hi, image, price, price_half,
      portion, portion_half_label, portion_full_label, badge, ingredients, taste_profile, type, available, modifiers
    } = req.body;

    // Fetch old dish to verify tenant isolation and preserve omitted fields
    const oldDishRows = await query('SELECT * FROM dishes WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!oldDishRows || oldDishRows.length === 0) {
      return res.status(404).json({ error: 'Dish not found' });
    }
    const oldDish = oldDishRows[0];

    const resolvedName = name !== undefined ? (typeof name === 'string' ? name.trim() : '') : oldDish.name;
    if (!resolvedName) {
      return res.status(400).json({ error: 'Item name is required' });
    }

    const numPrice = price !== undefined ? Number(price) : Number(oldDish.price);
    if (price !== undefined && (price === null || price === '' || typeof price === 'boolean' || !Number.isFinite(numPrice) || numPrice < 0)) {
      return res.status(400).json({ error: 'Valid non-negative price is required' });
    }

    let numPriceHalf = oldDish.price_half !== undefined && oldDish.price_half !== null && oldDish.price_half !== '' ? Number(oldDish.price_half) : null;
    if (price_half !== undefined) {
      if (price_half === null || price_half === '') {
        numPriceHalf = null;
      } else {
        numPriceHalf = Number(price_half);
        if (typeof price_half === 'boolean' || !Number.isFinite(numPriceHalf) || numPriceHalf < 0) {
          return res.status(400).json({ error: 'Half price must be a valid non-negative number' });
        }
      }
    }
    if (numPriceHalf !== null && numPriceHalf > numPrice) {
      return res.status(400).json({ error: 'Half price cannot be greater than full price' });
    }

    const restoMetaRows = await query(
      'SELECT resto_type, business_type, food_type, service_model FROM restaurants WHERE id = $1',
      [targetId]
    ).catch(() => []);
    const businessProfile = resolveBusinessProfile(restoMetaRows[0] || {});
    const resolvedType = type !== undefined ? normalizeDishType(type, '') : normalizeDishType(oldDish.type, 'veg');
    if (!resolvedType) {
      return res.status(400).json({ error: 'Invalid dietary type. Allowed values: veg, nonveg, egg.' });
    }
    if (businessProfile.is_pure_veg && resolvedType !== 'veg') {
      return res.status(400).json({ error: 'Pure Veg businesses can only list vegetarian items.' });
    }

    const modCheck = parseAndValidateModifiers(modifiers, oldDish.modifiers || '[]');
    if (!modCheck.valid) {
      return res.status(400).json({ error: modCheck.error });
    }

    // Verify category belongs strictly to this tenant restaurant
    let resolvedCategoryId = oldDish.category_id;
    if (category_id !== undefined && category_id !== null && category_id !== '') {
      const validCatId = parsePositiveInt(category_id);
      if (!validCatId) {
        return res.status(400).json({ error: 'Invalid category id' });
      }
      resolvedCategoryId = validCatId;
    }
    if (resolvedCategoryId) {
      const catCheck = await query('SELECT id FROM categories WHERE id = $1 AND restaurant_id = $2', [resolvedCategoryId, targetId]);
      if (!catCheck || catCheck.length === 0) {
        return res.status(400).json({ error: 'Invalid category. The specified category does not belong to your restaurant.' });
      }
    }

    const processedImage = image !== undefined
      ? await processExternalImageUrl(image, targetId, 'dishes')
      : oldDish.image;
    const modifiersVal = modCheck.serialized;

    const availBool = available === undefined
      ? isFlagEnabled(oldDish.available, true)
      : (available !== false && available !== 0 && available !== 'false' && available !== '0');
    const oldImage = oldDish.image;
    await query(
      `UPDATE dishes 
       SET category_id = $1, name = $2, name_hi = $3, description = $4, description_hi = $5, image = $6, price = $7, price_half = $8,
           portion = $9, portion_half_label = $10, portion_full_label = $11, badge = $12,
           ingredients = $13, taste_profile = $14, type = $15, available = $16, modifiers = $17, updated_at = CURRENT_TIMESTAMP 
       WHERE id = $18 AND restaurant_id = $19`,
      [
        resolvedCategoryId,
        resolvedName,
        name_hi !== undefined ? (typeof name_hi === 'string' ? name_hi.trim() : '') : (oldDish.name_hi || ''),
        description !== undefined ? (description || '') : (oldDish.description || ''),
        description_hi !== undefined ? (description_hi || '') : (oldDish.description_hi || ''),
        processedImage,
        numPrice,
        numPriceHalf,
        portion !== undefined ? (portion || '') : (oldDish.portion || ''),
        portion_half_label !== undefined ? (portion_half_label || '') : (oldDish.portion_half_label || ''),
        portion_full_label !== undefined ? (portion_full_label || '') : (oldDish.portion_full_label || ''),
        badge !== undefined ? (badge || '') : (oldDish.badge || ''),
        ingredients !== undefined ? (ingredients || '') : (oldDish.ingredients || ''),
        taste_profile !== undefined ? (taste_profile || '') : (oldDish.taste_profile || ''),
        resolvedType,
        availBool,
        modifiersVal,
        id,
        targetId
      ]
    );

    // Clean up replaced or removed dish image after DB update so isImageKeyInUse does not see this row
    try {
      if (oldImage && oldImage !== processedImage) {
        await cleanupImage(oldImage, targetId);
      }
    } catch (cleanErr) {
      console.warn('Notice cleaning up replaced dish image:', cleanErr.message);
    }

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const priceChanged = numPrice !== Number(oldDish.price);
    const dishDetail = priceChanged
      ? `Updated dish '${resolvedName}' (ID: ${id}) - Price: ₹${oldDish.price} -> ₹${numPrice}`
      : `Updated dish '${resolvedName}' (ID: ${id})`;
    await logAudit(targetId, req.user?.role || 'tenant_admin', 'TENANT_DISH_UPDATED', dishDetail);
    if (priceChanged) {
      await logAudit(
        targetId,
        req.user?.role || 'tenant_admin',
        'TENANT_DISH_PRICE_CHANGED',
        `Price changed for dish '${resolvedName}' (ID: ${id}) from ₹${oldDish.price} to ₹${numPrice}`
      );
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Update dish error:', err);
    res.status(500).json({ error: 'Failed to update dish' });
  }
});

router.patch('/dishes/:id/toggle', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid dish id' });
    }
    const { available } = req.body || {};
    if (available === undefined || available === null) {
      return res.status(400).json({ error: 'available flag is required' });
    }
    const availBool = isFlagEnabled(available, false);

    // Verify dish belongs strictly to this tenant
    const dishRows = await query('SELECT id, name FROM dishes WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!dishRows || dishRows.length === 0) {
      return res.status(404).json({ error: 'Dish not found' });
    }
    const dishName = dishRows[0].name;

    await query('UPDATE dishes SET available = $1 WHERE id = $2 AND restaurant_id = $3', [availBool, id, targetId]);

    // Invalidate cache so changes reflect instantly
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_DISH_AVAILABILITY_TOGGLED',
      `Dish '${dishName}' (ID: ${id}) availability set to ${availBool ? 'available' : 'unavailable'}`
    );

    res.json({ success: true, available: availBool });
  } catch (err) {
    console.error('Toggle dish error:', err);
    res.status(500).json({ error: 'Failed to toggle availability' });
  }
});

router.patch('/dishes/:id/price', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid dish id' });
    }
    const { price, price_half } = req.body;
    const numPrice = Number(price);
    if (price === undefined || price === null || price === '' || typeof price === 'boolean' || !Number.isFinite(numPrice) || numPrice < 0) {
      return res.status(400).json({ error: 'Valid non-negative price is required' });
    }
    const hasHalfVal = price_half !== undefined && price_half !== null && price_half !== '';
    const numPriceHalf = hasHalfVal ? Number(price_half) : null;
    if (hasHalfVal && (typeof price_half === 'boolean' || !Number.isFinite(numPriceHalf) || numPriceHalf < 0)) {
      return res.status(400).json({ error: 'Half price must be a valid non-negative number' });
    }
    if (numPriceHalf !== null && numPriceHalf > numPrice) {
      return res.status(400).json({ error: 'Half price cannot be greater than full price' });
    }

    // Verify dish belongs strictly to this tenant and get previous prices
    const dishRows = await query('SELECT id, name, price, price_half FROM dishes WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!dishRows || dishRows.length === 0) {
      return res.status(404).json({ error: 'Dish not found' });
    }
    const oldDish = dishRows[0];

    await query(
      'UPDATE dishes SET price = $1, price_half = $2 WHERE id = $3 AND restaurant_id = $4',
      [numPrice, numPriceHalf, id, targetId]
    );

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const halfDetail = numPriceHalf !== null ? `, Half: ₹${oldDish.price_half ?? 'N/A'} -> ₹${numPriceHalf}` : '';
    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_DISH_PRICE_CHANGED',
      `Price changed for dish '${oldDish.name}' (ID: ${id}) from ₹${oldDish.price} to ₹${numPrice}${halfDetail}`
    );

    res.json({ success: true, price: numPrice, price_half: numPriceHalf });
  } catch (err) {
    console.error('Update price error:', err);
    res.status(500).json({ error: 'Failed to update price' });
  }
});

router.delete('/dishes/:id', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid dish id' });
    }

    // Fetch dish to verify tenant isolation before deleting
    const dishRows = await query('SELECT id, name, image FROM dishes WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!dishRows || dishRows.length === 0) {
      return res.status(404).json({ error: 'Dish not found' });
    }
    const deletedDish = dishRows[0];
    await query('DELETE FROM dishes WHERE id = $1 AND restaurant_id = $2', [id, targetId]);

    if (deletedDish.image) {
      await cleanupImage(deletedDish.image, targetId);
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
      'TENANT_DISH_DELETED',
      `Deleted dish '${deletedDish.name}' (ID: ${id})`
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Delete dish error:', err);
    res.status(500).json({ error: 'Failed to delete dish' });
  }
});

// Update Tenant Restaurant Settings
  return router;
}
