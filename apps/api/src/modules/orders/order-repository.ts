import type { Connection } from '../../db.js';
import { requireRow } from '../../http.js';

const orderItemsSql = `
  SELECT i.*,m.category_id,c.name AS category,o.code AS order_code,o.sent_at,o.visit_id,t.table_number
  FROM order_items i JOIN menu_items m ON m.id=i.menu_item_id
    JOIN menu_categories c ON c.id=m.category_id JOIN orders o ON o.id=i.order_id
    JOIN table_visits v ON v.id=o.visit_id JOIN dining_tables t ON t.id=v.table_id
`;

export async function listVisitItems(db: Connection, visitId: string) {
  return (await db.query(orderItemsSql + ' WHERE v.id=$1 ORDER BY o.id,i.id', [visitId])).rows;
}

export async function listKitchenQueue(db: Connection) {
  return (await db.query(orderItemsSql + " WHERE i.status IN ('QUEUED','COOKING','DONE') ORDER BY o.sent_at,o.id,i.id")).rows;
}

export async function findOrderByRequest(tx: Connection, requestId: string) {
  return (await tx.query('SELECT * FROM orders WHERE request_id=$1', [requestId])).rows[0];
}

export async function getOrder(tx: Connection, orderId: string) {
  return requireRow((await tx.query('SELECT * FROM orders WHERE id=$1', [orderId])).rows[0]);
}

export async function insertOrder(tx: Connection, code: string, requestId: string, requestHash: string, visitId: string, actorId: string) {
  return (await tx.query(`
    INSERT INTO orders(code,request_id,request_hash,visit_id,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *
  `, [code,requestId,requestHash,visitId,actorId])).rows[0];
}

export type MenuItemRow = {
  id: string;
  name: string;
  sale_price: string;
  is_available: boolean;
  deleted_at: string | null;
};

export async function lockMenuItemsForShare(tx: Connection, menuItemIds: string[]) {
  if (!menuItemIds.length) return new Map<string, MenuItemRow>();
  const { rows } = await tx.query<MenuItemRow>(
    'SELECT id, name, sale_price, is_available, deleted_at FROM menu_items WHERE id = ANY($1::bigint[]) ORDER BY id FOR SHARE',
    [menuItemIds],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

export async function listDraftMenuItemIds(tx: Connection, orderId: string) {
  const { rows } = await tx.query<{ menu_item_id: string }>(
    "SELECT DISTINCT menu_item_id FROM order_items WHERE order_id=$1 AND status='DRAFT' ORDER BY menu_item_id",
    [orderId],
  );
  return rows.map((row) => row.menu_item_id);
}

export async function insertOrderItem(
  tx: Connection, orderId: string, menu: { id: string; name: string; sale_price: string }, quantity: number, note?: string,
) {
  await tx.query(`
    INSERT INTO order_items(order_id,menu_item_id,item_name,quantity,unit_price,note)
    VALUES($1,$2,$3,$4,$5,$6)
  `, [orderId,menu.id,menu.name,quantity,menu.sale_price,note]);
}

export async function lockAvailableDraftItems(tx: Connection, orderId: string) {
  const { rows } = await tx.query(`
    SELECT i.id FROM order_items i JOIN menu_items m ON m.id=i.menu_item_id
    WHERE i.order_id=$1 AND i.status='DRAFT' AND m.is_available AND m.deleted_at IS NULL ORDER BY m.id FOR SHARE OF m
  `, [orderId]);
  return rows.length;
}

export async function countDraftItems(tx: Connection, orderId: string) {
  const { rows } = await tx.query("SELECT count(*) AS count FROM order_items WHERE order_id=$1 AND status='DRAFT'", [orderId]);
  return Number(rows[0].count);
}

export async function queueDraftItems(tx: Connection, orderId: string) {
  const saved = (await tx.query('UPDATE orders SET sent_at=now() WHERE id=$1 RETURNING *', [orderId])).rows[0];
  await tx.query("UPDATE order_items SET status='QUEUED', version=version+1, updated_at=now() WHERE order_id=$1 AND status='DRAFT'", [orderId]);
  return {
    ...saved,
    items: (await tx.query(orderItemsSql + " WHERE i.order_id=$1 AND i.status='QUEUED' ORDER BY i.id", [orderId])).rows,
  };
}

export async function getOrderItemVisit(tx: Connection, itemId: string) {
  return requireRow((await tx.query(orderItemsSql + ' WHERE i.id=$1', [itemId])).rows[0]).visit_id;
}

export async function lockOrderItem(tx: Connection, itemId: string) {
  return requireRow((await tx.query(orderItemsSql + ' WHERE i.id=$1 FOR UPDATE OF i', [itemId])).rows[0]);
}

export async function updateOrderItem(tx: Connection, itemId: string, status: string, quantity?: number, note?: string) {
  return (await tx.query(`
    UPDATE order_items SET status=$2,quantity=COALESCE($3,quantity),note=COALESCE($4,note),
      version=version+1,updated_at=now() WHERE id=$1 RETURNING *
  `, [itemId,status,quantity,note])).rows[0];
}
