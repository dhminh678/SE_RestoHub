import { Router } from 'express';
import { z } from 'zod';
import { permit } from '../../auth.js';
import type { Publish } from '../../catalog.js';
import type { Database } from '../../db.js';
import { count, id, note } from '../../http.js';
import { listKitchenQueue, listVisitItems } from './order-repository.js';
import { changeOrderItem, createOrder, sendOrder } from './order-service.js';

const orderBody = z.object({
  request_id: z.uuid(), send: z.boolean().default(false),
  items: z.array(z.object({ menu_item_id: id, quantity: count, note })).min(1).max(50),
});

const orderItemChange = z.object({
  version: count, action: z.enum(['start','done','served','edit','cancel']),
  quantity: count.optional(), note,
}).refine(
  (data) => data.action !== 'edit' || data.quantity !== undefined || data.note !== undefined,
  { message: 'Cần cung cấp số lượng hoặc ghi chú khi sửa món' },
);

export function orderRoutes(db: Database, publish: Publish) {
  const router = Router();
  const waiter = permit('WAITER');
  router.get('/visits/:id/order-items', permit('WAITER','MANAGER','CASHIER'), async (req,res) => {
    const visitId = id.parse(req.params.id);
    res.json(await listVisitItems(db,visitId));
  });
  router.post('/visits/:id/orders', waiter, async (req,res) => {
    const visitId = id.parse(req.params.id);
    const b = orderBody.parse(req.body);
    const result = await createOrder(db,visitId,req.actor.id,b);
    if (result.created && result.order.sent_at) publish('NEW_ORDER_EVENT', result.order, ['CHEF','WAITER']);
    res.status(result.created ? 201 : 200).json(result.order);
  });
  router.post('/orders/:id/send', waiter, async (req,res) => {
    const orderId = id.parse(req.params.id);
    const result = await sendOrder(db,orderId);
    if (result.sent) publish('NEW_ORDER_EVENT', result.order, ['CHEF','WAITER']);
    res.json(result.order);
  });
  router.get('/kitchen/queue', permit('CHEF'), async (_req,res) => {
    res.json(await listKitchenQueue(db));
  });
  router.patch('/order-items/:id', permit('WAITER','CHEF'), async (req,res) => {
    const itemId = id.parse(req.params.id);
    const b = orderItemChange.parse(req.body);
    const saved = await changeOrderItem(db,itemId,req.actor.role_code,b);
    const event = b.action === 'done' ? 'DISH_COMPLETED_EVENT' : 'ORDER_ITEM_UPDATED_EVENT';
    publish(event, { id: saved.id, visit_id: saved.visit_id, table_number: saved.table_number,
      item_name: saved.item_name, status: saved.status, version: saved.version }, ['WAITER','CHEF','CASHIER']);
    res.json(saved);
  });
  return router;
}
