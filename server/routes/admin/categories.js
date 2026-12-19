import express from 'express';
import { query, withTransaction, logAudit } from '../../db.js';
import { authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription } from '../../middleware/auth.js';
import { isAuthoritativeComplimentaryTenant } from '../../services/subscriptionState.js';
import { clearMenuBundleCache } from '../api.js';
import { isFlagEnabled } from '../../utils/comboHelper.js';

function parsePositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function createCategoriesRouter({ cleanupImage, processExternalImageUrl, resolveEffectivePlanLimit }) {
  const router = express.Router();
// Category Management (Tenant Scoped - OPERATIONAL ROUTES)
router.get('/categories', authenticateToken, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const categories = await query('SELECT * FROM categories WHERE restaurant_id = $1 ORDER BY sort_order ASC, id ASC', [targetId]);
    res.json(categories);
  } catch (err) {
    console.error('Fetch categories error:', err);
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

router.post('/categories', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const { name, name_hi, image, sort_order } = req.body;
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName) {
      return res.status(400).json({ error: 'Category name is required' });
    }

    // Authoritative SaaS Plan Quota Check (Categories)
    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1', [targetId]);
    const currentResto = restoRows[0] || {};
    const isComplimentary = isAuthoritativeComplimentaryTenant(currentResto);
    const planTier = (currentResto.plan_tier || 'pro').toLowerCase();
    const isUnlimitedPlan = planTier === 'enterprise' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan' || planTier === 'vip';
    const planRows = await query('SELECT max_categories FROM saas_plans WHERE LOWER(key) = $1', [planTier]);
    const rawMaxCategories = planRows[0]?.max_categories;
    const maxCategories = resolveEffectivePlanLimit({
      isComplimentary,
      overrideVal: currentResto.max_categories,
      planVal: rawMaxCategories,
      tierFallback: isUnlimitedPlan ? 9999 : (planTier === 'basic' ? 10 : 50)
    });

    const countRows = await query('SELECT COUNT(*)::int as count FROM categories WHERE restaurant_id = $1', [targetId]);
    const currentCount = parseInt(countRows[0]?.count || 0, 10);

    if (currentCount >= maxCategories) {
      return res.status(403).json({
        success: false,
        error: 'plan_limit_reached',
        resource: 'categories',
        limit: maxCategories,
        current_count: currentCount,
        message: `Category limit reached! Your ${planTier.toUpperCase()} plan allows a maximum of ${maxCategories} categories. Please upgrade your SaaS plan to add more.`
      });
    }

    const processedImage = await processExternalImageUrl(image, targetId, 'categories');
    const order = Number.isFinite(Number(sort_order)) ? Math.max(0, Math.trunc(Number(sort_order))) : 0;
    const result = await query(
      'INSERT INTO categories (restaurant_id, name, name_hi, image, sort_order) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [targetId, trimmedName, typeof name_hi === 'string' ? name_hi.trim() : '', processedImage || null, order]
    );

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const newId = result[0]?.id || result.lastInsertRowid;
    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_CATEGORY_CREATED',
      `Created category '${trimmedName}' (ID: ${newId})`
    );

    res.json({ success: true, id: newId });
  } catch (err) {
    console.error('Create category error:', err);
    res.status(500).json({ error: 'Failed to create category' });
  }
});

router.put('/categories/:id', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid category id' });
    }
    const { name, name_hi, image, sort_order } = req.body;

    // Fetch old category to verify tenant isolation and preserve omitted fields
    const oldCatRows = await query('SELECT id, name, name_hi, image, sort_order FROM categories WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!oldCatRows || oldCatRows.length === 0) {
      return res.status(404).json({ error: 'Category not found' });
    }
    const oldCategory = oldCatRows[0];

    const resolvedName = name !== undefined ? (typeof name === 'string' ? name.trim() : '') : oldCategory.name;
    if (!resolvedName) {
      return res.status(400).json({ error: 'Category name is required' });
    }
    const resolvedNameHi = name_hi !== undefined ? (typeof name_hi === 'string' ? name_hi.trim() : '') : (oldCategory.name_hi || '');
    const resolvedSortOrder = (sort_order !== undefined && sort_order !== null && sort_order !== '' && Number.isFinite(Number(sort_order)))
      ? Math.max(0, Math.trunc(Number(sort_order)))
      : Math.max(0, Number(oldCategory.sort_order) || 0);

    const processedImage = image !== undefined
      ? await processExternalImageUrl(image, targetId, 'categories')
      : oldCategory.image;

    const oldImage = oldCategory.image;
    await query(
      'UPDATE categories SET name = $1, name_hi = $2, image = $3, sort_order = $4 WHERE id = $5 AND restaurant_id = $6',
      [resolvedName, resolvedNameHi, processedImage, resolvedSortOrder, id, targetId]
    );

    // Clean up replaced or removed category image after DB update so isImageKeyInUse does not see this row
    try {
      if (oldImage && oldImage !== processedImage) {
        await cleanupImage(oldImage, targetId);
      }
    } catch (cleanErr) {
      console.warn('Notice cleaning up replaced category image:', cleanErr.message);
    }

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const catDetail = (resolvedName !== oldCategory.name)
      ? `Updated category '${oldCategory.name}' to '${resolvedName}' (ID: ${id})`
      : `Updated category '${oldCategory.name}' (ID: ${id})`;
    await logAudit(targetId, req.user?.role || 'tenant_admin', 'TENANT_CATEGORY_UPDATED', catDetail);

    res.json({ success: true });
  } catch (err) {
    console.error('Update category error:', err);
    res.status(500).json({ error: 'Failed to update category' });
  }
});

router.delete('/categories/:id', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid category id' });
    }

    // Fetch category + child dishes before deletion so cascade-deleted dish images are also cleaned up
    const catRows = await query('SELECT id, name, image FROM categories WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!catRows || catRows.length === 0) {
      return res.status(404).json({ error: 'Category not found' });
    }
    const deletedCategory = catRows[0];
    const childDishes = await query('SELECT id, image FROM dishes WHERE category_id = $1 AND restaurant_id = $2', [id, targetId]).catch(() => []);

    await query('DELETE FROM categories WHERE id = $1 AND restaurant_id = $2', [id, targetId]);

    if (deletedCategory.image) {
      await cleanupImage(deletedCategory.image, targetId).catch(() => { });
    }
    for (const childDish of childDishes || []) {
      if (childDish.image) {
        await cleanupImage(childDish.image, targetId).catch(() => { });
      }
    }

    // Invalidate cache
    try {
      const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
      if (slugRows && slugRows.length > 0 && slugRows[0].slug) {
        clearMenuBundleCache(slugRows[0].slug);
      }
    } catch (_) { }

    const childCount = Array.isArray(childDishes) ? childDishes.length : 0;
    await logAudit(
      targetId,
      req.user?.role || 'tenant_admin',
      'TENANT_CATEGORY_DELETED',
      `Deleted category '${deletedCategory.name}' (ID: ${id})${childCount > 0 ? ` along with ${childCount} item(s)` : ''}`
    );

    res.json({ success: true, deleted_dishes_count: childCount });
  } catch (err) {
    console.error('Delete category error:', err);
    res.status(500).json({ error: 'Failed to delete category' });
  }
});

router.patch('/categories/:id/toggle', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid category id' });
    }
    const { active } = req.body || {};
    if (active === undefined || active === null) {
      return res.status(400).json({ error: 'active flag is required' });
    }
    const activeBool = isFlagEnabled(active, false);

    // Verify category belongs strictly to this tenant
    const catRows = await query('SELECT id, name FROM categories WHERE id = $1 AND restaurant_id = $2', [id, targetId]);
    if (!catRows || catRows.length === 0) {
      return res.status(404).json({ error: 'Category not found' });
    }
    const catName = catRows[0].name;

    await query('UPDATE categories SET active = $1 WHERE id = $2 AND restaurant_id = $3', [activeBool, id, targetId]);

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
      'TENANT_CATEGORY_TOGGLED',
      `Category '${catName}' (ID: ${id}) ${activeBool ? 'activated' : 'deactivated'}`
    );

    res.json({ success: true, active: activeBool });
  } catch (err) {
    console.error('Toggle category error:', err);
    res.status(500).json({ error: err.message || 'Failed to toggle category' });
  }
});

router.post('/categories/reorder', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const { orders } = req.body;
    if (!Array.isArray(orders) || orders.length === 0) {
      return res.status(400).json({ error: 'Orders array is required' });
    }

    const sanitizedOrders = [];
    for (const item of orders) {
      const catId = Number(item?.id);
      const sortOrderVal = Number(item?.sort_order);
      if (!Number.isInteger(catId) || catId <= 0 || !Number.isFinite(sortOrderVal) || !Number.isInteger(sortOrderVal)) {
        return res.status(400).json({ error: 'Each reorder entry requires a valid integer id and sort_order' });
      }
      sanitizedOrders.push({ id: catId, sort_order: sortOrderVal });
    }

    await withTransaction(async (txQuery) => {
      for (const item of sanitizedOrders) {
        await txQuery(
          'UPDATE categories SET sort_order = $1 WHERE id = $2 AND restaurant_id = $3',
          [item.sort_order, item.id, targetId]
        );
      }
    });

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
      'TENANT_CATEGORIES_REORDERED',
      `Reordered ${orders.length} categories`
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Reorder categories error:', err);
    res.status(500).json({ error: 'Failed to reorder categories' });
  }
});

  return router;
}
