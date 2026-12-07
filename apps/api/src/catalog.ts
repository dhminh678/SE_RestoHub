import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Connection, Database } from './db.js';
import { HttpError, id, money, requireRow, text } from './http.js';

export type Publish = (event: string, data: object, roles?: string[]) => void;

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
  router.post('/menu-items/:id/report-unavailable', permit('CHEF'), async (req, res) => {
    const menuItemId = id.parse(req.params.id);
    const row = await catalogWrite(async tx => requireRow((await tx.query(
      'UPDATE menu_items SET is_available=false WHERE id=$1 AND deleted_at IS NULL RETURNING id',[menuItemId],
    )).rows[0]));
    publish('MENU_UPDATED_EVENT', { id: row.id });
    res.json(row);
  });
  return router;
}
