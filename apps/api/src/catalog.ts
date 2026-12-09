import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Connection, Database } from './db.js';
import { HttpError, id, money, requireRow, text } from './http.js';

export type Publish = (event: string, data: object, roles?: string[]) => void;
const UNAVAILABLE_CANCEL_REASON = 'Món đã hết';

export function catalogRoutes(db: Database, publish: Publish) {
  const router = Router();
  // All catalog writers take this lock before checking or changing relationships.
  const catalogWrite = <T>(work: (tx: Connection) => Promise<T>) => db.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(72190642)');
    return work(tx);
  });
  async function requireActiveCategory(tx: Connection, categoryId: string) {
    const { rows } = await tx.query('SELECT id FROM menu_categories WHERE id=$1 AND deleted_at IS NULL FOR SHARE',[categoryId]);
    if (!rows.length) throw new HttpError(409,'Nhóm món đã bị xóa hoặc không còn tồn tại. Hãy chọn nhóm khác');
  }
  router.get('/menu-categories', async (_req, res) => {
    res.json((await db.query('SELECT * FROM menu_categories WHERE deleted_at IS NULL ORDER BY name')).rows);
  });
  router.post('/menu-categories', permit('MANAGER'), async (req, res) => {
    const { name } = z.object({ name: text(80) }).parse(req.body);
    const saved = await catalogWrite(async tx =>
      (await tx.query('INSERT INTO menu_categories(name) VALUES($1) RETURNING *',[name])).rows[0]);
    publish('MENU_UPDATED_EVENT', { category_id: saved.id });
    res.status(201).json(saved);
  });
  router.patch('/menu-categories/:id', permit('MANAGER'), async (req,res) => {
    const categoryId = id.parse(req.params.id);
    const { name } = z.object({ name: text(80) }).parse(req.body);
    const saved = await catalogWrite(async tx => requireRow((await tx.query(
      'UPDATE menu_categories SET name=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING *',[categoryId,name],
    )).rows[0],'Nhóm món không còn tồn tại'));
    publish('MENU_UPDATED_EVENT', { category_id: saved.id });
    res.json(saved);
  });
  router.delete('/menu-categories/:id', permit('MANAGER'), async (req,res) => {
    const categoryId = id.parse(req.params.id);
    const changed = await catalogWrite(async tx => {
      const current = requireRow((await tx.query('SELECT * FROM menu_categories WHERE id=$1 FOR UPDATE',[categoryId])).rows[0]);
      if (current.deleted_at) return false;
      const { rows } = await tx.query('SELECT id FROM menu_items WHERE category_id=$1 AND deleted_at IS NULL LIMIT 1',[categoryId]);
      if (rows.length) throw new HttpError(409,'Nhóm còn món. Hãy chuyển hoặc xóa các món trước khi xóa nhóm');
      await tx.query('UPDATE menu_categories SET deleted_at=now() WHERE id=$1',[categoryId]);
      return true;
    });
    if (changed) publish('MENU_UPDATED_EVENT', { category_id: categoryId });
    res.sendStatus(204);
  });
  router.get('/menu-items', async (req, res) => {
    const term = z.string().trim().max(120).parse(req.query.q ?? '');
    const { rows } = await db.query(`
      SELECT m.*, c.name AS category FROM menu_items m JOIN menu_categories c ON c.id=m.category_id
      WHERE m.deleted_at IS NULL AND c.deleted_at IS NULL
        AND ($1='' OR strpos(lower(m.code),lower($1))>0 OR strpos(lower(m.name),lower($1))>0)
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
    const saved = await catalogWrite(async tx => {
      await requireActiveCategory(tx,b.category_id);
      const { rows } = await tx.query(`
      INSERT INTO menu_items(code,name,category_id,sale_price,is_available,description,image_url)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *
    `, [b.code.toUpperCase(), b.name, b.category_id, b.sale_price, b.is_available, b.description, b.image_url]);
      return rows[0];
    });
    publish('MENU_UPDATED_EVENT', { id: saved.id });
    res.status(201).json(saved);
  });
  router.patch('/menu-items/:id', permit('MANAGER'), async (req, res) => {
    const b = updateItem.parse(req.body);
    const menuItemId = id.parse(req.params.id);
    const row = await catalogWrite(async tx => {
      if (b.category_id) await requireActiveCategory(tx,b.category_id);
      const { rows } = await tx.query(`
      UPDATE menu_items SET code=COALESCE($2,code),name=COALESCE($3,name),category_id=COALESCE($4,category_id),
        sale_price=COALESCE($5,sale_price),is_available=COALESCE($6,is_available),
        description=CASE WHEN $7 THEN $8 ELSE description END,
        image_url=CASE WHEN $9 THEN $10 ELSE image_url END WHERE id=$1 AND deleted_at IS NULL RETURNING *
    `, [menuItemId, b.code?.toUpperCase(), b.name, b.category_id, b.sale_price, b.is_available,
      b.description !== undefined, b.description, b.image_url !== undefined, b.image_url]);
      return requireRow(rows[0]);
    });
    publish('MENU_UPDATED_EVENT', { id: row.id });
    res.json(row);
  });
  router.delete('/menu-items/:id', permit('MANAGER'), async (req,res) => {
    const menuItemId = id.parse(req.params.id);
    const changed = await catalogWrite(async tx => {
      const current = requireRow((await tx.query('SELECT * FROM menu_items WHERE id=$1 FOR UPDATE',[menuItemId])).rows[0]);
      if (current.deleted_at) return false;
      await tx.query('UPDATE menu_items SET deleted_at=now(),is_available=false WHERE id=$1',[menuItemId]);
      return true;
    });
    if (changed) publish('MENU_UPDATED_EVENT', { id: menuItemId });
    res.sendStatus(204);
  });
  const reportUnavailableBody = z
    .object({
      order_item_id: id.optional(),
      version: z.number().int().positive().optional(),
    })
    .refine(
      (data) => (data.order_item_id === undefined) === (data.version === undefined),
      'Cần cung cấp đầy đủ mã dòng món và phiên bản',
    );
  router.post('/menu-items/:id/report-unavailable', permit('CHEF'), async (req, res) => {
    const menuItemId = id.parse(req.params.id);
    const body = reportUnavailableBody.parse(req.body ?? {});
    const result = await catalogWrite(async (tx) => {
      let contextVisitId: string | null = null;
      if (body.order_item_id !== undefined) {
        const itemVisit = requireRow(
          (
            await tx.query<{ visit_id: string }>(
              `
              SELECT o.visit_id
              FROM order_items i
              JOIN orders o ON o.id = i.order_id
              WHERE i.id = $1
              `,
              [body.order_item_id],
            )
          ).rows[0],
          'Không tìm thấy dòng món',
        );
        contextVisitId = itemVisit.visit_id;
      }

      // Lock relevant visits before order items to stay consistent with order and checkout lock ordering.
      await tx.query(
        `
        SELECT v.id
        FROM table_visits v
        WHERE ($2::bigint IS NOT NULL AND v.id = $2::bigint)
           OR (
             v.closed_at IS NULL
             AND EXISTS (
               SELECT 1
               FROM orders o
               JOIN order_items i ON i.order_id = o.id
               WHERE o.visit_id = v.id
                 AND i.menu_item_id = $1
                 AND i.status = 'QUEUED'
             )
           )
        ORDER BY v.id
        FOR UPDATE OF v
        `,
        [menuItemId, contextVisitId],
      );

      if (body.order_item_id !== undefined) {
        const targetItem = requireRow(
          (
            await tx.query<{
              id: string;
              menu_item_id: string;
              status: string;
              version: number;
              closed_at: string | null;
            }>(
              `
              SELECT i.id, i.menu_item_id, i.status, i.version, v.closed_at
              FROM order_items i
              JOIN orders o ON o.id = i.order_id
              JOIN table_visits v ON v.id = o.visit_id
              WHERE i.id = $1
              FOR UPDATE OF i
              `,
              [body.order_item_id],
            )
          ).rows[0],
          'Không tìm thấy dòng món',
        );
        if (targetItem.menu_item_id !== menuItemId) {
          throw new HttpError(400, 'Dòng món không khớp với món cần báo hết');
        }
        if (targetItem.closed_at !== null) {
          throw new HttpError(409, 'Bàn đã thanh toán, không thể báo hết từ dòng món này');
        }
        if (targetItem.status !== 'QUEUED') {
          throw new HttpError(409, 'Dòng món đã chuyển trạng thái, không thể báo hết từ dòng này. Vui lòng tải lại.');
        }
        if (targetItem.version !== body.version) {
          throw new HttpError(409, 'Dòng món đã thay đổi. Vui lòng tải lại màn hình bếp');
        }
      }

      const menu = requireRow(
        (
          await tx.query<{ id: string; name: string; is_available: boolean }>(
            'UPDATE menu_items SET is_available = false WHERE id = $1 AND deleted_at IS NULL RETURNING id, name, is_available',
            [menuItemId],
          )
        ).rows[0],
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
      reason: 'UNAVAILABLE_REPORTED',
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
