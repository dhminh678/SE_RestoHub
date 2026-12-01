import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setupTestApp } from './support.js';

async function prepareOrderContext(t: Parameters<typeof setupTestApp>[0]) {
  const ctx = await setupTestApp(t);
  const managerToken = await ctx.login('manager');
  const waiterToken = await ctx.login('waiter');
  const chefToken = await ctx.login('chef');
  const cashierToken = await ctx.login('cashier');

  const table = await ctx.api('/tables', 201, managerToken, { table_number: 'B01', capacity: 4 });
  const cat = await ctx.api('/menu-categories', 201, managerToken, { name: 'Món chính' });
  const dish = await ctx.api('/menu-items', 201, managerToken, {
    code: 'M01',
    name: 'Phở bò',
    category_id: cat.id,
    sale_price: '60000',
  });
  const drink = await ctx.api('/menu-items', 201, managerToken, {
    code: 'D01',
    name: 'Trà đá',
    category_id: cat.id,
    sale_price: '10000',
  });
  const visit = await ctx.api(`/tables/${table.id}/visits`, 201, waiterToken, { guest_count: 2 });

  return { ...ctx, managerToken, waiterToken, chefToken, cashierToken, table, dish, drink, visit };
}

test('Orders · lưu nháp, gửi bếp chốt đơn giá, idempotency request_id và phát sự kiện', async (t) => {
  const { api, connectSocket, managerToken, waiterToken, chefToken, cashierToken, dish, drink, visit } =
    await prepareOrderContext(t);

  // Chỉ Phục vụ được tạo phiếu gọi món
  await api(`/visits/${visit.id}/orders`, 403, managerToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });

  const chefSocket = await connectSocket(chefToken);
  const cashierSocket = await connectSocket(cashierToken);
  let cashierReceived = false;
  cashierSocket.on('NEW_ORDER_EVENT', () => {
    cashierReceived = true;
  });

  // Lưu nháp chưa phát NEW_ORDER_EVENT và chưa vào KDS
  const draftReq = {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: dish.id, quantity: 2, note: 'Không hành' }],
  };
  const draft = await api(`/visits/${visit.id}/orders`, 201, waiterToken, draftReq);
  assert.equal(draft.sent_at, null);
  assert.equal((await api('/kitchen/queue', 200, chefToken)).length, 0);

  // Kiểm tra idempotency với request_id trùng
  assert.equal((await api(`/visits/${visit.id}/orders`, 200, waiterToken, draftReq)).id, draft.id);
  await api(`/visits/${visit.id}/orders`, 409, waiterToken, { ...draftReq, send: true });

  // Sửa món nháp không cần kitchen_approved, có thể tăng số lượng
  const visitItems = await api(`/visits/${visit.id}/order-items`, 200, waiterToken);
  assert.equal(visitItems[0].status, 'DRAFT');
  const editedDraft = await api(
    `/order-items/${visitItems[0].id}`,
    200,
    waiterToken,
    { version: visitItems[0].version, action: 'edit', quantity: 3, note: 'Thêm chanh' },
    'PATCH',
  );
  assert.equal(editedDraft.quantity, 3);

  // Đổi giá menu trước khi gửi -> khi gửi vẫn dùng unit_price đã lưu tại thời điểm tạo phiếu hoặc khi gửi
  const incoming = new Promise<{ id: string }>((resolve) => chefSocket.once('NEW_ORDER_EVENT', resolve));
  const sent = await api(`/orders/${draft.id}/send`, 200, waiterToken, {});
  assert.ok(sent.sent_at);
  assert.equal((await incoming).id, draft.id);
  assert.equal((await api(`/orders/${draft.id}/send`, 200, waiterToken, {})).id, draft.id);

  // Đổi giá thực đơn sau khi đã gọi món không làm thay đổi unit_price trong đơn
  await api(`/menu-items/${dish.id}`, 200, managerToken, { sale_price: '85000' }, 'PATCH');
  const queue = await api('/kitchen/queue', 200, chefToken);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].unit_price, '60000');

  // Nếu món hết phục vụ thì không cho gọi mới
  await api(`/menu-items/${drink.id}/report-unavailable`, 200, chefToken, {});
  await api(`/visits/${visit.id}/orders`, 409, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: drink.id, quantity: 1 }],
  });
  assert.equal(cashierReceived, false);
});

test('Orders · luồng trạng thái KDS, optimistic locking version và quy tắc sửa/hủy sau khi gửi', async (t) => {
  const { api, waiterToken, chefToken, dish, visit } = await prepareOrderContext(t);

  const order = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [
      { menu_item_id: dish.id, quantity: 2 },
      { menu_item_id: dish.id, quantity: 1 },
    ],
  });
  const [itemA, itemB] = order.items;

  // Chưa được bếp đồng ý thì Phục vụ không thể sửa/hủy món đã gửi
  await api(`/order-items/${itemA.id}`, 409, waiterToken, {
    version: itemA.version,
    action: 'edit',
    quantity: 1,
  }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 409, waiterToken, {
    version: itemA.version,
    action: 'cancel',
  }, 'PATCH');

  // Được bếp đồng ý vẫn không cho tăng số lượng ở phiếu đã gửi
  await api(`/order-items/${itemA.id}`, 409, waiterToken, {
    version: itemA.version,
    action: 'edit',
    quantity: 4,
    kitchen_approved: true,
  }, 'PATCH');

  // Giảm số lượng khi bếp đồng ý thành công -> version tăng
  const reduced = await api(`/order-items/${itemA.id}`, 200, waiterToken, {
    version: itemA.version,
    action: 'edit',
    quantity: 1,
    kitchen_approved: true,
  }, 'PATCH');
  assert.equal(reduced.quantity, 1);
  assert.equal(reduced.version, itemA.version + 1);

  // Gửi lại với version cũ bị 409
  await api(`/order-items/${itemA.id}`, 409, chefToken, { version: itemA.version, action: 'start' }, 'PATCH');

  // Phục vụ không được start/done; Bếp không được served/edit
  await api(`/order-items/${itemA.id}`, 403, waiterToken, { version: reduced.version, action: 'start' }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 403, chefToken, { version: reduced.version, action: 'edit', quantity: 1 }, 'PATCH');

  // Chuyển trạng thái đúng quy trình QUEUED -> COOKING -> DONE -> SERVED
  await api(`/order-items/${itemA.id}`, 409, chefToken, { version: reduced.version, action: 'done' }, 'PATCH');
  const cooking = await api(`/order-items/${itemA.id}`, 200, chefToken, { version: reduced.version, action: 'start' }, 'PATCH');
  const done = await api(`/order-items/${itemA.id}`, 200, chefToken, { version: cooking.version, action: 'done' }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 403, chefToken, { version: done.version, action: 'served' }, 'PATCH');
  const served = await api(`/order-items/${itemA.id}`, 200, waiterToken, { version: done.version, action: 'served' }, 'PATCH');
  assert.equal(served.status, 'SERVED');

  // Món đã SERVED không thể sửa hoặc hủy
  await api(`/order-items/${itemA.id}`, 409, waiterToken, {
    version: served.version,
    action: 'cancel',
    kitchen_approved: true,
  }, 'PATCH');

  // Món B có thể hủy khi có kitchen_approved
  const cancelled = await api(`/order-items/${itemB.id}`, 200, waiterToken, {
    version: itemB.version,
    action: 'cancel',
    kitchen_approved: true,
  }, 'PATCH');
  assert.equal(cancelled.status, 'CANCELLED');
});
