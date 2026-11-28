import { createHash } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Publish } from './catalog.js';
import type { Connection, Database } from './db.js';
import { count, HttpError, id, lockRequest, makeCode, note, requireRow } from './http.js';

export async function lockVisit(tx: Connection, visitId: string) {
  return requireRow((await tx.query('SELECT * FROM table_visits WHERE id=$1 FOR UPDATE', [visitId])).rows[0], 'Không tìm thấy lượt phục vụ');
}

const orderItemsSql = `
  SELECT i.*,o.code AS order_code,o.sent_at,o.visit_id,t.table_number
  FROM order_items i JOIN orders o ON o.id=i.order_id
    JOIN table_visits v ON v.id=o.visit_id JOIN dining_tables t ON t.id=v.table_id
`;

async function sendOrder(tx: Connection, orderId: string) {
  const { rows } = await tx.query(`
    SELECT i.id FROM order_items i JOIN menu_items m ON m.id=i.menu_item_id
    WHERE i.order_id=$1 AND i.status='DRAFT' AND m.is_available FOR SHARE OF m
  `, [orderId]);
  const remaining = (await tx.query("SELECT count(*) AS count FROM order_items WHERE order_id=$1 AND status='DRAFT'", [orderId])).rows[0];
  if (!rows.length || rows.length !== Number(remaining.count)) throw new HttpError(409, 'Phiếu trống hoặc có món đã ngừng phục vụ');
  const saved = (await tx.query('UPDATE orders SET sent_at=now() WHERE id=$1 RETURNING *', [orderId])).rows[0];
  await tx.query("UPDATE order_items SET status='QUEUED', version=version+1, updated_at=now() WHERE order_id=$1 AND status='DRAFT'", [orderId]);
  return { ...saved, items: (await tx.query(orderItemsSql + " WHERE i.order_id=$1 AND i.status='QUEUED' ORDER BY i.id", [orderId])).rows };
}

export function orderRoutes(db: Database, publish: Publish) {
  const router = Router();
  const waiter = permit('WAITER');
  const body = z.object({
    request_id: z.uuid(), send: z.boolean().default(false),
    items: z.array(z.object({ menu_item_id: id, quantity: count, note })).min(1).max(50),
  });
  router.get('/visits/:id/order-items', permit('WAITER','MANAGER','CASHIER'), async (req,res) => {
    const visitId = id.parse(req.params.id);
    res.json((await db.query(orderItemsSql + ' WHERE v.id=$1 ORDER BY o.id,i.id', [visitId])).rows);
  });
  router.post('/visits/:id/orders', waiter, async (req,res) => {
    const visitId = id.parse(req.params.id);
    const b = body.parse(req.body);
    const requestHash = createHash('sha256').update(JSON.stringify(b)).digest('hex');
    const result = await db.transaction(async (tx) => {
      await lockRequest(tx,b.request_id);
      const old = (await tx.query('SELECT * FROM orders WHERE request_id=$1', [b.request_id])).rows[0];
      if (old) {
        if (old.visit_id !== visitId || old.created_by !== req.actor.id || old.request_hash !== requestHash) throw new HttpError(409,'Mã yêu cầu đã được dùng');
        return { order: old, created: false };
      }
      const visit = await lockVisit(tx,visitId);
      if (visit.closed_at) throw new HttpError(409, 'Lượt đã thanh toán');
      const order = (await tx.query(`
        INSERT INTO orders(code,request_id,request_hash,visit_id,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *
      `, [makeCode('ORD'),b.request_id,requestHash,visitId,req.actor.id])).rows[0];
      for (const line of b.items) {
        const menu = (await tx.query('SELECT * FROM menu_items WHERE id=$1 AND is_available FOR SHARE', [line.menu_item_id])).rows[0];
        if (!menu) throw new HttpError(409, 'Có món không còn phục vụ');
        await tx.query(`
          INSERT INTO order_items(order_id,menu_item_id,item_name,quantity,unit_price,note)
          VALUES($1,$2,$3,$4,$5,$6)
        `, [order.id,menu.id,menu.name,line.quantity,menu.sale_price,line.note]);
      }
      return { order: b.send ? await sendOrder(tx,order.id) : order, created: true };
    });
    if (result.created && result.order.sent_at) publish('NEW_ORDER_EVENT', result.order, ['CHEF','WAITER']);
    res.status(result.created ? 201 : 200).json(result.order);
  });
  router.post('/orders/:id/send', waiter, async (req,res) => {
    const orderId = id.parse(req.params.id);
    const result = await db.transaction(async (tx) => {
      const order = requireRow((await tx.query('SELECT * FROM orders WHERE id=$1', [orderId])).rows[0]);
      const visit = await lockVisit(tx,order.visit_id);
      const current = requireRow((await tx.query('SELECT * FROM orders WHERE id=$1', [orderId])).rows[0]);
      if (current.sent_at) return { order: current, sent: false };
      if (visit.closed_at) throw new HttpError(409,'Lượt đã thanh toán');
      return { order: await sendOrder(tx,orderId), sent: true };
    });
    if (result.sent) publish('NEW_ORDER_EVENT', result.order, ['CHEF','WAITER']);
    res.json(result.order);
  });
  router.get('/kitchen/queue', permit('CHEF'), async (_req,res) => {
    res.json((await db.query(orderItemsSql + " WHERE i.status IN ('QUEUED','COOKING','DONE') ORDER BY o.sent_at,o.id,i.id")).rows);
  });
  router.patch('/order-items/:id', permit('WAITER','CHEF'), async (req,res) => {
    const itemId = id.parse(req.params.id);
    const b = z.object({ version: count, action: z.enum(['start','done','served','edit','cancel']),
      kitchen_approved: z.boolean().default(false), quantity: count.optional(), note }).parse(req.body);
    const saved = await db.transaction(async (tx) => {
      const { visit_id } = requireRow((await tx.query(orderItemsSql + ' WHERE i.id=$1', [itemId])).rows[0]);
      const visit = await lockVisit(tx,visit_id);
      const { rows } = await tx.query(orderItemsSql + ' WHERE i.id=$1 FOR UPDATE OF i', [itemId]);
      const current = requireRow(rows[0]);
      if (current.version !== b.version) throw new HttpError(409, 'Món đã thay đổi. Hãy tải lại');
      const chef = req.actor.role_code === 'CHEF';
      const required = b.action === 'start' ? 'QUEUED' : b.action === 'done' ? 'COOKING' : 'DONE';
      let status: string = current.status;
      if (b.action === 'start' || b.action === 'done' || b.action === 'served') {
        if ((b.action === 'served') === chef) throw new HttpError(403, 'Bạn không có quyền cập nhật trạng thái này');
        if (current.status !== required) throw new HttpError(409, 'Không thể chuyển trạng thái món');
        status = b.action === 'start' ? 'COOKING' : b.action === 'done' ? 'DONE' : 'SERVED';
      } else {
        if (chef) throw new HttpError(403, 'Phục vụ thực hiện sửa hoặc hủy món');
        if (visit.closed_at || current.status === 'CANCELLED' || current.status === 'SERVED') {
          throw new HttpError(409, 'Món không còn sửa hoặc hủy được');
        }
        if (current.status !== 'DRAFT' && !b.kitchen_approved) {
          throw new HttpError(409, 'Cần xác nhận đã được bếp đồng ý');
        }
        if (b.action === 'cancel') status = 'CANCELLED';
        if (b.action === 'edit' && current.status !== 'DRAFT' && b.quantity !== undefined && b.quantity > current.quantity) {
          throw new HttpError(409, 'Hãy lập phiếu gọi thêm để tăng số lượng món đã gửi');
        }
      }
      const editing = b.action === 'edit';
      const updated = (await tx.query(`
        UPDATE order_items SET status=$2,quantity=COALESCE($3,quantity),note=COALESCE($4,note),
          version=version+1,updated_at=now() WHERE id=$1 RETURNING *
      `, [itemId,status,editing ? b.quantity : undefined,editing ? b.note : undefined])).rows[0];
      return { ...updated, visit_id, table_number: current.table_number };
    });
    const event = b.action === 'done' ? 'DISH_COMPLETED_EVENT' : 'ORDER_ITEM_UPDATED_EVENT';
    publish(event, { id: saved.id, visit_id: saved.visit_id, table_number: saved.table_number,
      item_name: saved.item_name, status: saved.status, version: saved.version }, ['WAITER','CHEF','CASHIER']);
    res.json(saved);
  });
  return router;
}
