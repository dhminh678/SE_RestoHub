import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Database } from './db.js';
import { id, money, requireRow, text } from './http.js';

export type Publish = (event: string, data: object, roles?: string[]) => void;
const UNAVAILABLE_CANCEL_REASON = 'Món đã hết';

export function catalogRoutes(db: Database, publish: Publish) {
  const router = Router();
  router.get('/menu-categories', async (_req, res) => {
    res.json((await db.query('SELECT * FROM menu_categories ORDER BY name')).rows);
  });
  router.post('/menu-categories', permit('MANAGER'), async (req, res) => {
    const { name } = z.object({ name: text(80) }).parse(req.body);
    res.status(201).json((await db.query('INSERT INTO menu_categories(name) VALUES($1) RETURNING *', [name])).rows[0]);
  });
  router.get('/menu-items', async (req, res) => {
    const term = z.string().trim().max(120).parse(req.query.q ?? '');
    const { rows } = await db.query(`
      SELECT m.*, c.name AS category FROM menu_items m JOIN menu_categories c ON c.id=m.category_id
      WHERE ($1='' OR strpos(lower(m.code),lower($1))>0 OR strpos(lower(m.name),lower($1))>0)
      ORDER BY c.name,m.name,m.id
    `, [term]);
    res.json(rows);
  });
  const itemBase = {
    code: text(24),
    name: text(120),
    category_id: id,
    sale_price: money.refine((v) => BigInt(v) > 0n),
    is_available: z.boolean(),
    description: z.string().max(1000).nullable(),
    image_url: z.url({ protocol: /^https?$/ }).max(2048).nullable(),
  };
  const createItem = z.object({
    ...itemBase,
    is_available: itemBase.is_available.default(true),
    description: itemBase.description.default(null),
    image_url: itemBase.image_url.default(null),
  });
  const updateItem = z.object(itemBase).partial();
  router.post('/menu-items', permit('MANAGER'), async (req, res) => {
    const b = createItem.parse(req.body);
    const { rows } = await db.query(`
      INSERT INTO menu_items(code,name,category_id,sale_price,is_available,description,image_url)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *
    `, [b.code.toUpperCase(), b.name, b.category_id, b.sale_price, b.is_available, b.description, b.image_url]);
    publish('MENU_UPDATED_EVENT', { id: rows[0].id });
    res.status(201).json(rows[0]);
  });
  router.patch('/menu-items/:id', permit('MANAGER'), async (req, res) => {
    const b = updateItem.parse(req.body);
    const { rows } = await db.query(`
      UPDATE menu_items SET code=COALESCE($2,code),name=COALESCE($3,name),category_id=COALESCE($4,category_id),
        sale_price=COALESCE($5,sale_price),is_available=COALESCE($6,is_available),
        description=CASE WHEN $7 THEN $8 ELSE description END,
        image_url=CASE WHEN $9 THEN $10 ELSE image_url END WHERE id=$1 RETURNING *
    `, [id.parse(req.params.id), b.code?.toUpperCase(), b.name, b.category_id, b.sale_price, b.is_available,
      b.description !== undefined, b.description, b.image_url !== undefined, b.image_url]);
    const row = requireRow(rows[0]);
    publish('MENU_UPDATED_EVENT', { id: row.id, name: row.name, is_available: row.is_available });
    res.json(row);
  });
  router.post('/menu-items/:id/report-unavailable', permit('CHEF'), async (req, res) => {
    const menuItemId = id.parse(req.params.id);
    const result = await db.transaction(async (tx) => {
      const menu = requireRow(
        (
          await tx.query<{ id: string; name: string; is_available: boolean }>(
            'UPDATE menu_items SET is_available = false WHERE id = $1 RETURNING id, name, is_available',
            [menuItemId],
          )
        ).rows[0],
      );
      // Lock open visits before order items to stay consistent with order and checkout lock ordering.
      await tx.query(
        `
        SELECT v.id
        FROM table_visits v
        WHERE v.closed_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM orders o
            JOIN order_items i ON i.order_id = o.id
            WHERE o.visit_id = v.id
              AND i.menu_item_id = $1
              AND i.status = 'QUEUED'
          )
        ORDER BY v.id
        FOR UPDATE OF v
        `,
        [menuItemId],
      );
      const targets = (
        await tx.query<{ id: string; visit_id: string; table_number: string }>(
          `
          SELECT i.id, o.visit_id, t.table_number
          FROM order_items i
          JOIN orders o ON o.id = i.order_id
          JOIN table_visits v ON v.id = o.visit_id
          JOIN dining_tables t ON t.id = v.table_id
          WHERE i.menu_item_id = $1
            AND i.status = 'QUEUED'
            AND v.closed_at IS NULL
          ORDER BY i.id
          FOR UPDATE OF i
          `,
          [menuItemId],
        )
      ).rows;
      if (!targets.length) {
        return { menu, cancelled: [] as { id: string; visit_id: string; table_number: string; item_name: string; status: string; cancel_reason: string | null; version: number }[] };
      }
      const targetMeta = new Map(targets.map((target) => [target.id, target]));
      const cancelled = (
        await tx.query<{ id: string; item_name: string; status: string; cancel_reason: string | null; version: number }>(
          `
          UPDATE order_items
          SET status = 'CANCELLED',
              cancel_reason = $2,
              version = version + 1,
              updated_at = now()
          WHERE id = ANY($1::bigint[])
          RETURNING id, item_name, status, cancel_reason, version
          `,
          [targets.map((target) => target.id), UNAVAILABLE_CANCEL_REASON],
        )
      ).rows.map((updated) => ({ ...updated, ...targetMeta.get(updated.id)! }));
      return { menu, cancelled };
    });
    publish('MENU_UPDATED_EVENT', {
      id: result.menu.id,
      name: result.menu.name,
      is_available: result.menu.is_available,
      cancelled_count: result.cancelled.length,
    });
    for (const item of result.cancelled) {
      publish(
        'ORDER_ITEM_UPDATED_EVENT',
        {
          id: item.id,
          visit_id: item.visit_id,
          table_number: item.table_number,
          item_name: item.item_name,
          status: item.status,
          cancel_reason: item.cancel_reason,
          version: item.version,
        },
        ['WAITER', 'CHEF', 'CASHIER'],
      );
    }
    res.json({
      id: result.menu.id,
      name: result.menu.name,
      is_available: result.menu.is_available,
      cancelled_item_ids: result.cancelled.map((item) => item.id),
    });
  });
  return router;
}
