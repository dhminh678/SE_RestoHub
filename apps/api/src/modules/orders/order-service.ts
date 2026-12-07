import { createHash } from 'node:crypto';
import type { Actor } from '../../auth.js';
import type { Connection, Database } from '../../db.js';
import { HttpError, lockRequest, makeCode } from '../../http.js';
import { lockVisit } from '../../tables.js';
import * as orders from './order-repository.js';

type CreateOrder = {
  request_id: string;
  send: boolean;
  items: { menu_item_id: string; quantity: number; note?: string }[];
};

type ChangeOrderItem = {
  version: number;
  action: 'start' | 'done' | 'served' | 'edit' | 'cancel';
  kitchen_approved: boolean;
  quantity?: number;
  note?: string;
};

async function queueOrder(tx: Connection, orderId: string) {
  const available = await orders.lockAvailableDraftItems(tx,orderId);
  const remaining = await orders.countDraftItems(tx,orderId);
  if (!available || available !== remaining) throw new HttpError(409, 'Phiếu trống hoặc có món đã bị xóa/ngừng phục vụ. Hãy loại món đó trước khi gửi');
  return orders.queueDraftItems(tx,orderId);
}

export async function createOrder(db: Database, visitId: string, actorId: string, b: CreateOrder) {
  const requestHash = createHash('sha256').update(JSON.stringify(b)).digest('hex');
  return db.transaction(async (tx) => {
    await lockRequest(tx,b.request_id);
    const old = await orders.findOrderByRequest(tx,b.request_id);
    if (old) {
      if (old.visit_id !== visitId || old.created_by !== actorId || old.request_hash !== requestHash) {
        throw new HttpError(409,'Mã yêu cầu đã được dùng');
      }
      return { order: old, created: false };
    }
    const menuIds = [...new Set(b.items.map((line) => line.menu_item_id))].sort((a, c) =>
      BigInt(a) < BigInt(c) ? -1 : BigInt(a) > BigInt(c) ? 1 : 0,
    );
    const menus = await orders.lockMenuItemsForShare(tx, menuIds);
    for (const menuId of menuIds) {
      const menu = menus.get(menuId);
      if (!menu || !menu.is_available || menu.deleted_at) {
        throw new HttpError(409, 'Có món đã bị xóa hoặc không còn phục vụ. Hãy bỏ món đó khỏi phiếu');
      }
    }
    const visit = await lockVisit(tx,visitId);
    if (visit.closed_at) throw new HttpError(409, 'Lượt đã thanh toán');
    const order = await orders.insertOrder(tx,makeCode('ORD'),b.request_id,requestHash,visitId,actorId);
    for (const line of b.items) {
      await orders.insertOrderItem(tx,order.id,menus.get(line.menu_item_id)!,line.quantity,line.note);
    }
    return { order: b.send ? await queueOrder(tx,order.id) : order, created: true };
  });
}

export async function sendOrder(db: Database, orderId: string) {
  return db.transaction(async (tx) => {
    const order = await orders.getOrder(tx,orderId);
    const draftMenuIds = await orders.listDraftMenuItemIds(tx,orderId);
    if (draftMenuIds.length) await orders.lockMenuItemsForShare(tx,draftMenuIds);
    const visit = await lockVisit(tx,order.visit_id);
    const current = await orders.getOrder(tx,orderId);
    if (current.sent_at) return { order: current, sent: false };
    if (visit.closed_at) throw new HttpError(409,'Lượt đã thanh toán');
    return { order: await queueOrder(tx,orderId), sent: true };
  });
}

export async function changeOrderItem(db: Database, itemId: string, roleCode: Actor['role_code'], b: ChangeOrderItem) {
  return db.transaction(async (tx) => {
    const visitId = await orders.getOrderItemVisit(tx,itemId);
    const visit = await lockVisit(tx,visitId);
    const current = await orders.lockOrderItem(tx,itemId);
    if (current.version !== b.version) throw new HttpError(409, 'Món đã thay đổi. Hãy tải lại');
    const chef = roleCode === 'CHEF';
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
    const updated = await orders.updateOrderItem(tx,itemId,status,editing ? b.quantity : undefined,editing ? b.note : undefined);
    return { ...updated, visit_id: visitId, table_number: current.table_number };
  });
}
