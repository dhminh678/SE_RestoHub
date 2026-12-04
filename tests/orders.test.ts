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

test('Orders · KDS giữ thứ tự FIFO theo sent_at, phân quyền và đồng bộ nhiều thiết bị', async (t) => {
  const { api, connectSocket, managerToken, waiterToken, chefToken, cashierToken, dish, drink, visit } =
    await prepareOrderContext(t);

  // Chỉ vai trò Bếp mới được đọc hàng đợi KDS
  await api('/kitchen/queue', 403, managerToken);
  await api('/kitchen/queue', 403, waiterToken);
  await api('/kitchen/queue', 403, cashierToken);

  // Tạo 2 phiếu nháp nhưng gửi phiếu thứ 2 trước -> KDS phải xếp theo sent_at (FIFO)
  const firstDraft = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: dish.id, quantity: 1, note: 'Gửi sau' }],
  });
  const secondDraft = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: drink.id, quantity: 2, note: 'Gửi trước' }],
  });

  const chefSocket1 = await connectSocket(chefToken);
  const chefSocket2 = await connectSocket(chefToken);
  const waiterSocket = await connectSocket(waiterToken);

  const chefEvents1: string[] = [];
  const chefEvents2: string[] = [];
  chefSocket1.on('NEW_ORDER_EVENT', (order: { id: string }) => chefEvents1.push(order.id));
  chefSocket2.on('NEW_ORDER_EVENT', (order: { id: string }) => chefEvents2.push(order.id));

  await api(`/orders/${secondDraft.id}/send`, 200, waiterToken, {});
  await new Promise((resolve) => setTimeout(resolve, 15));
  await api(`/orders/${firstDraft.id}/send`, 200, waiterToken, {});
  // Gửi lại không phát trùng NEW_ORDER_EVENT
  await api(`/orders/${firstDraft.id}/send`, 200, waiterToken, {});

  const queue = await api<any[]>('/kitchen/queue', 200, chefToken);
  assert.equal(queue.length, 2);
  assert.equal(queue[0].order_id, secondDraft.id);
  assert.equal(queue[1].order_id, firstDraft.id);
  assert.ok(Date.parse(queue[0].sent_at) <= Date.parse(queue[1].sent_at));
  assert.equal(queue[0].table_number, 'B01');
  assert.equal(queue[0].quantity, 2);
  assert.equal(queue[0].note, 'Gửi trước');
  assert.deepEqual(chefEvents1, [secondDraft.id, firstDraft.id]);
  assert.deepEqual(chefEvents2, [secondDraft.id, firstDraft.id]);

  // Hai thiết bị Bếp thao tác liên tiếp và đồng bộ trạng thái về Phục vụ
  const updatedPromise = new Promise<{ id: string; status: string; version: number }>((resolve) =>
    waiterSocket.once('ORDER_ITEM_UPDATED_EVENT', resolve),
  );
  const started = await api(
    `/order-items/${queue[0].id}`,
    200,
    chefToken,
    { version: queue[0].version, action: 'start' },
    'PATCH',
  );
  const updatedEvent = await updatedPromise;
  assert.equal(updatedEvent.id, queue[0].id);
  assert.equal(updatedEvent.status, 'COOKING');

  // Thiết bị thứ 2 dùng version cũ bị 409, phải tải lại queue để lấy version mới rồi hoàn thành
  await api(`/order-items/${queue[0].id}`, 409, chefToken, { version: queue[0].version, action: 'start' }, 'PATCH');
  const reloadedQueue = await api<any[]>('/kitchen/queue', 200, chefToken);
  const currentItem = reloadedQueue.find((item) => item.id === queue[0].id);
  assert.equal(currentItem.version, started.version);

  const completedPromise = new Promise<{ id: string; table_number: string; item_name: string; status: string }>(
    (resolve) => waiterSocket.once('DISH_COMPLETED_EVENT', resolve),
  );
  const done = await api(
    `/order-items/${currentItem.id}`,
    200,
    chefToken,
    { version: currentItem.version, action: 'done' },
    'PATCH',
  );
  const completedEvent = await completedPromise;
  assert.equal(completedEvent.id, currentItem.id);
  assert.equal(completedEvent.status, 'DONE');
  assert.equal(completedEvent.table_number, 'B01');

  // Quản lý và Thu ngân không được cập nhật trạng thái món
  await api(`/order-items/${currentItem.id}`, 403, managerToken, { version: done.version, action: 'served' }, 'PATCH');
  await api(`/order-items/${currentItem.id}`, 403, cashierToken, { version: done.version, action: 'served' }, 'PATCH');

  // Phục vụ xác nhận đã phục vụ -> món rời khỏi hàng đợi KDS
  await api(`/order-items/${currentItem.id}`, 200, waiterToken, { version: done.version, action: 'served' }, 'PATCH');
  const finalQueue = await api<any[]>('/kitchen/queue', 200, chefToken);
  assert.equal(finalQueue.some((item) => item.id === currentItem.id), false);
});
