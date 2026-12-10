import { stockCountRoutes } from './stock-counts.js';
import { Router } from 'express';
import { z } from 'zod';
import type { Publish } from './catalog.js';
import { permit } from './auth.js';
import type { Database } from './db.js';
import { HttpError, id, lockRequest, makeCode, money, note, requireRow, text } from './http.js';

const qty = z.string().regex(/^\d{1,11}(\.\d{1,3})?$/);
const line = z.object({ ingredient_id: id, quantity: qty.refine((value) => Number(value)>0) });
const header = z.object({ request_id: z.uuid() });

const unit = z.enum(['kg','g','chai','l','vỉ','bịch'], { error: 'Đơn vị tính chỉ nhận kg, g, chai, l, vỉ hoặc bịch' });

export function inventoryRoutes(db: Database, publish: Publish) {
  const router = Router();
  const read = permit('MANAGER','CHEF');
  const manage = permit('MANAGER');
  const changed = (data: object) => publish('INVENTORY_UPDATED_EVENT',data,['MANAGER','CHEF']);
  const ingredientBase = {
    code: text(24),
    name: text(120),
    unit: text(24),
    safety_qty: qty,
    image_url: z.url({ protocol: /^https?$/ }).max(2048).nullable(),
  };
  const createIngredient = z.object({
    ...ingredientBase,
    unit,
    safety_qty: ingredientBase.safety_qty.default('0'),
    image_url: ingredientBase.image_url.default(null),
  });
  const updateIngredient = z.object(ingredientBase).partial();
  router.get('/ingredients', read, async (_req,res) => {
    res.json((await db.query('SELECT *,stock_qty<=safety_qty AS low_stock FROM ingredients WHERE deleted_at IS NULL ORDER BY code')).rows);
  });
  router.post('/ingredients', manage, async (req,res) => {
    const b = createIngredient.parse(req.body);
    const saved = await db.transaction(async tx => (await tx.query(
      'INSERT INTO ingredients(code,name,unit,safety_qty,image_url) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [b.code.toUpperCase(),b.name,b.unit,b.safety_qty,b.image_url],
    )).rows[0]);
    changed({ingredient_id:saved.id});
    res.status(201).json(saved);
  });
  router.patch('/ingredients/:id', manage, async (req,res) => {
    const b = updateIngredient.parse(req.body);
    const ingredientId = id.parse(req.params.id);
    const saved = await db.transaction(async (tx) => {
      const current = requireRow((await tx.query('SELECT * FROM ingredients WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[ingredientId])).rows[0]);
      if (b.unit !== undefined && b.unit !== current.unit) {
        unit.parse(b.unit);
        const { rowCount } = await tx.query(`
          SELECT 1 FROM stock_receipt_items WHERE ingredient_id=$1
          UNION ALL SELECT 1 FROM stock_issue_items WHERE ingredient_id=$1
          UNION ALL SELECT 1 FROM stock_count_items d JOIN stock_counts c ON c.id=d.count_id WHERE d.ingredient_id=$1 AND c.status='CONFIRMED'
        `, [ingredientId]);
        if (rowCount) throw new HttpError(409,'Nguyên liệu đã phát sinh giao dịch. Đơn vị tính được giữ cố định');
      }
      return (await tx.query(`
        UPDATE ingredients SET code=COALESCE($2,code),name=COALESCE($3,name),unit=COALESCE($4,unit),
          safety_qty=COALESCE($5,safety_qty),
          image_url=CASE WHEN $6 THEN $7 ELSE image_url END WHERE id=$1 RETURNING *
      `, [ingredientId,b.code?.toUpperCase(),b.name,b.unit,b.safety_qty,b.image_url !== undefined,b.image_url])).rows[0];
    });
    changed({ingredient_id:ingredientId});
    res.json(saved);
  });
  router.delete('/ingredients/:id', manage, async (req,res) => {
    const ingredientId = id.parse(req.params.id);
    const deleted = await db.transaction(async tx => {
      const current = requireRow((await tx.query('SELECT * FROM ingredients WHERE id=$1 FOR UPDATE',[ingredientId])).rows[0]);
      if (current.deleted_at) return false;
      if (Number(current.stock_qty) !== 0) throw new HttpError(409,'Nguyên liệu còn tồn kho. Hãy xuất hết tồn trước khi xóa');
      await tx.query('UPDATE ingredients SET deleted_at=now() WHERE id=$1',[ingredientId]);
      return true;
    });
    if (deleted) changed({ingredient_id:ingredientId,deleted:true});
    res.sendStatus(204);
  });
  for (const receiving of [true,false]) {
    const path = receiving ? '/stock-receipts' : '/stock-issues';
    const table = receiving ? 'stock_receipts' : 'stock_issues';
    const detail = receiving ? 'stock_receipt_items' : 'stock_issue_items';
    const fk = receiving ? 'receipt_id' : 'issue_id';
    router.get(path,read,async (req,res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0,120) : '';
      const pattern = q ? `%${q.replace(/[\\%_]/g,'\\$&')}%` : null;
      const contextField = receiving ? "h.supplier_name ILIKE $1 ESCAPE '\\' OR COALESCE(h.note,'') ILIKE $1 ESCAPE '\\'" : "h.reason ILIKE $1 ESCAPE '\\'";
      const where = pattern
        ? `WHERE (h.code ILIKE $1 ESCAPE '\\' OR ${contextField} OR COALESCE(e.full_name,'') ILIKE $1 ESCAPE '\\' OR EXISTS (SELECT 1 FROM ${detail} d JOIN ingredients i ON i.id=d.ingredient_id WHERE d.${fk}=h.id AND (i.name ILIKE $1 ESCAPE '\\' OR i.code ILIKE $1 ESCAPE '\\')))`
        : '';
      res.json((await db.query(`
        SELECT h.*, e.full_name AS created_by_name,
          (SELECT jsonb_agg((to_jsonb(d) - 'unit_cost') || jsonb_build_object('ingredient_name',i.name,'unit',i.unit) ORDER BY d.ingredient_id) FROM ${detail} d JOIN ingredients i ON i.id=d.ingredient_id WHERE d.${fk}=h.id) AS items
        FROM ${table} h LEFT JOIN employees e ON e.id=h.created_by ${where} ORDER BY h.id DESC LIMIT 100
      `, pattern ? [pattern] : [])).rows);
    });
    router.post(path, receiving ? manage : read, async (req,res) => {
      const b = receiving
        ? header.extend({ note, supplier_name: text(160), items: z.array(line.extend({ unit_cost: money.default('0') })).min(1).max(100) }).parse(req.body)
        : header.extend({ reason: text(1000), items: z.array(line).min(1).max(100) }).parse(req.body);
      const ordered = [...b.items].sort((a,b) => a.ingredient_id.length-b.ingredient_id.length
        || a.ingredient_id.localeCompare(b.ingredient_id));
      if (new Set(ordered.map((item) => item.ingredient_id)).size !== ordered.length) {
        throw new HttpError(400,'Mỗi nguyên liệu chỉ xuất hiện một lần trên phiếu');
      }
      const result = await db.transaction(async (tx) => {
        await lockRequest(tx,b.request_id);
        const old = (await tx.query(`SELECT * FROM ${table} WHERE request_id=$1`,[b.request_id])).rows[0];
        if (old) {
          const lines = (await tx.query(`SELECT * FROM ${detail} WHERE ${fk}=$1 ORDER BY ingredient_id`,[old.id])).rows;
          const sameItems = lines.length === ordered.length && lines.every((item,index) => {
            const expected = ordered[index];
            return item.ingredient_id === expected.ingredient_id && Number(item.quantity) === Number(expected.quantity)
              && (!('unit_cost' in expected) || BigInt(item.unit_cost) === BigInt(expected.unit_cost as string));
          });
          const sameHeader = 'supplier_name' in b
            ? old.supplier_name === b.supplier_name && old.note === (b.note ?? null) : old.reason === b.reason;
          if (old.created_by !== req.actor.id || !sameItems || !sameHeader) throw new HttpError(409,'Mã yêu cầu đã được dùng');
          return { receipt: old, created: false };
        }
        const code = makeCode(receiving ? 'PNK' : 'PXK');
        const { rows } = 'supplier_name' in b
          ? await tx.query(`
            INSERT INTO stock_receipts(code,request_id,created_by,supplier_name,note)
            VALUES($1,$2,$3,$4,$5) RETURNING *
          `,[code,b.request_id,req.actor.id,b.supplier_name,b.note])
          : await tx.query(`
            INSERT INTO stock_issues(code,request_id,created_by,reason) VALUES($1,$2,$3,$4) RETURNING *
          `,[code,b.request_id,req.actor.id,b.reason]);
        const saved = rows[0];
        for (const item of ordered) {
          const ingredient = requireRow((await tx.query('SELECT * FROM ingredients WHERE id=$1 FOR UPDATE',[item.ingredient_id])).rows[0]);
          if (ingredient.deleted_at) throw new HttpError(409,`${ingredient.name} đã bị xóa. Hãy bỏ hoặc chọn nguyên liệu khác`);
          const operator = receiving ? '+' : '-';
          const update = await tx.query(`
            UPDATE ingredients SET stock_qty=stock_qty${operator}$2::numeric
            WHERE id=$1 AND stock_qty${operator}$2::numeric>=0 RETURNING id
          `, [item.ingredient_id,item.quantity]);
          if (!update.rowCount) throw new HttpError(409,`${ingredient.name}: tồn khả dụng ${ingredient.stock_qty} ${ingredient.unit}`);
          if ('unit_cost' in item) {
            await tx.query('INSERT INTO stock_receipt_items(receipt_id,ingredient_id,quantity,unit_cost) VALUES($1,$2,$3,$4)',
              [saved.id,item.ingredient_id,item.quantity,item.unit_cost]);
          } else {
            await tx.query('INSERT INTO stock_issue_items(issue_id,ingredient_id,quantity) VALUES($1,$2,$3)',
              [saved.id,item.ingredient_id,item.quantity]);
          }
        }
        return { receipt: saved, created: true };
      });
      if (result.created) changed({movement_id:result.receipt.id,kind:receiving ? 'RECEIPT' : 'ISSUE'});
      res.status(result.created ? 201 : 200).json(result.receipt);
    });
  }
  router.use(stockCountRoutes(db,publish));
  return router;
}
