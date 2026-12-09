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
  const drinkOrder = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: drink.id, quantity: 1 }],
  });
  await api(`/menu-items/${drink.id}/report-unavailable`, 200, chefToken, {
    order_item_id: drinkOrder.items[0].id,
    version: drinkOrder.items[0].version,
  });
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

  // Yêu cầu sửa món phải có ít nhất quantity hoặc note
  await api(`/order-items/${itemA.id}`, 400, waiterToken, {
    version: itemA.version,
    action: 'edit',
  }, 'PATCH');

  // Phục vụ sửa được số lượng/ghi chú món đang chờ (QUEUED) trực tiếp mà không cần kitchen_approved, vẫn giữ nguyên unit_price
  const editedQueued = await api(`/order-items/${itemA.id}`, 200, waiterToken, {
    version: itemA.version,
    action: 'edit',
    quantity: 3,
    note: 'Ít đá',
  }, 'PATCH');
  assert.equal(editedQueued.quantity, 3);
  assert.equal(editedQueued.note, 'Ít đá');
  assert.equal(editedQueued.unit_price, itemA.unit_price);
  assert.equal(editedQueued.version, itemA.version + 1);

  const reduced = await api(`/order-items/${itemA.id}`, 200, waiterToken, {
    version: editedQueued.version,
    action: 'edit',
    quantity: 1,
  }, 'PATCH');
  assert.equal(reduced.quantity, 1);
  assert.equal(reduced.unit_price, itemA.unit_price);
  assert.equal(reduced.version, editedQueued.version + 1);

  // Gửi lại với version cũ bị 409
  await api(`/order-items/${itemA.id}`, 409, chefToken, { version: itemA.version, action: 'start' }, 'PATCH');

  // Phục vụ không được start/done; Bếp không được served/edit
  await api(`/order-items/${itemA.id}`, 403, waiterToken, { version: reduced.version, action: 'start' }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 403, chefToken, { version: reduced.version, action: 'edit', quantity: 1 }, 'PATCH');

  // Chuyển trạng thái đúng quy trình QUEUED -> COOKING -> DONE -> SERVED
  await api(`/order-items/${itemA.id}`, 409, chefToken, { version: reduced.version, action: 'done' }, 'PATCH');
  const cooking = await api(`/order-items/${itemA.id}`, 200, chefToken, { version: reduced.version, action: 'start' }, 'PATCH');

  // Khi Bếp đã bắt đầu chế biến (COOKING): từ chối sửa với version cũ (cạnh tranh) lẫn version mới nhất
  await api(`/order-items/${itemA.id}`, 409, waiterToken, { version: reduced.version, action: 'edit', quantity: 2 }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 409, waiterToken, { version: cooking.version, action: 'edit', quantity: 2 }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 409, waiterToken, { version: cooking.version, action: 'cancel' }, 'PATCH');

  const done = await api(`/order-items/${itemA.id}`, 200, chefToken, { version: cooking.version, action: 'done' }, 'PATCH');
  // Món đã DONE cũng không thể sửa hoặc hủy
  await api(`/order-items/${itemA.id}`, 409, waiterToken, { version: done.version, action: 'edit', quantity: 2 }, 'PATCH');
  await api(`/order-items/${itemA.id}`, 409, waiterToken, { version: done.version, action: 'cancel' }, 'PATCH');

  await api(`/order-items/${itemA.id}`, 403, chefToken, { version: done.version, action: 'served' }, 'PATCH');
  const served = await api(`/order-items/${itemA.id}`, 200, waiterToken, { version: done.version, action: 'served' }, 'PATCH');
  assert.equal(served.status, 'SERVED');

  // Món đã SERVED không thể sửa hoặc hủy
  await api(`/order-items/${itemA.id}`, 409, waiterToken, {
    version: served.version,
    action: 'cancel',
  }, 'PATCH');

  // Món B đang chờ (QUEUED) có thể hủy trực tiếp không cần kitchen_approved, và món đã hủy không sửa/hủy lại được
  const cancelled = await api(`/order-items/${itemB.id}`, 200, waiterToken, {
    version: itemB.version,
    action: 'cancel',
  }, 'PATCH');
  assert.equal(cancelled.status, 'CANCELLED');
  await api(`/order-items/${itemB.id}`, 409, waiterToken, {
    version: cancelled.version,
    action: 'edit',
    quantity: 2,
  }, 'PATCH');
  const queueAfterCancel = await api('/kitchen/queue', 200, chefToken);
  assert.equal(queueAfterCancel.some((item: { id: string }) => item.id === itemB.id), false);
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

test('Orders · báo hết món tự hủy dòng chờ, giữ món đang làm/hóa đơn cũ và mở bán lại không phục hồi dòng đã hủy', async (t) => {
  const { api, db, connectSocket, managerToken, waiterToken, chefToken, cashierToken, dish, drink, visit } =
    await prepareOrderContext(t);

  const table2 = await api('/tables', 201, managerToken, { table_number: 'B02', capacity: 4 });
  const visit2 = await api(`/tables/${table2.id}/visits`, 201, waiterToken, { guest_count: 2 });
  const table3 = await api('/tables', 201, managerToken, { table_number: 'B03', capacity: 4 });
  const visit3 = await api(`/tables/${table3.id}/visits`, 201, waiterToken, { guest_count: 2 });

  // Lượt 3 đã thanh toán có Phở bò -> hóa đơn đã thanh toán phải giữ nguyên hoàn toàn
  await api(`/visits/${visit3.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });
  const paidQuote = await api(`/visits/${visit3.id}/invoice-preview`, 200, cashierToken, {});
  const paidInvoice = await api(`/visits/${visit3.id}/checkout`, 201, cashierToken, {
    quote_key: paidQuote.quote_key,
    request_id: randomUUID(),
    payment_method: 'CASH',
    cash_received: '100000',
    confirm_pending: true,
  });

  // Lượt 1 có đủ các trạng thái của Phở bò (QUEUED, COOKING, DONE, SERVED), 1 món khác (Trà đá QUEUED) và 1 phiếu nháp
  const queuedOrder1 = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [
      { menu_item_id: dish.id, quantity: 2, note: 'Bàn 1 chờ' },
      { menu_item_id: drink.id, quantity: 1, note: 'Ít đá' },
    ],
  });
  const cookingOrder = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1, note: 'Đang nấu' }],
  });
  await api(`/order-items/${cookingOrder.items[0].id}`, 200, chefToken, {
    version: cookingOrder.items[0].version,
    action: 'start',
  }, 'PATCH');
  const doneOrder = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1, note: 'Đã xong' }],
  });
  const doneStart = await api(`/order-items/${doneOrder.items[0].id}`, 200, chefToken, {
    version: doneOrder.items[0].version,
    action: 'start',
  }, 'PATCH');
  await api(`/order-items/${doneOrder.items[0].id}`, 200, chefToken, {
    version: doneStart.version,
    action: 'done',
  }, 'PATCH');
  const servedOrder = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1, note: 'Đã phục vụ' }],
  });
  const s1 = await api(`/order-items/${servedOrder.items[0].id}`, 200, chefToken, {
    version: servedOrder.items[0].version,
    action: 'start',
  }, 'PATCH');
  const s2 = await api(`/order-items/${servedOrder.items[0].id}`, 200, chefToken, {
    version: s1.version,
    action: 'done',
  }, 'PATCH');
  await api(`/order-items/${servedOrder.items[0].id}`, 200, waiterToken, {
    version: s2.version,
    action: 'served',
  }, 'PATCH');

  const draftOrder = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: dish.id, quantity: 1, note: 'Phiếu nháp cũ' }],
  });

  // Lượt 2 cũng có Phở bò đang chờ
  const queuedOrder2 = await api(`/visits/${visit2.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 3, note: 'Bàn 2 chờ' }],
  });

  const waiterSocket = await connectSocket(waiterToken);
  const chefSocket = await connectSocket(chefToken);
  const cashierSocket = await connectSocket(cashierToken);
  const menuEvents: any[] = [];
  const itemEvents: any[] = [];
  waiterSocket.on('MENU_UPDATED_EVENT', (payload) => menuEvents.push(payload));
  chefSocket.on('ORDER_ITEM_UPDATED_EVENT', (payload) => itemEvents.push(payload));
  const cashierNotice = new Promise<any>((resolve) => cashierSocket.once('ORDER_ITEM_UPDATED_EVENT', resolve));

  const reported = await api(`/menu-items/${dish.id}/report-unavailable`, 200, chefToken, {
    order_item_id: queuedOrder1.items[0].id,
    version: queuedOrder1.items[0].version,
  });
  assert.equal(reported.id, dish.id);
  assert.equal(reported.is_available, false);
  assert.deepEqual(reported.cancelled_item_ids, [queuedOrder1.items[0].id, queuedOrder2.items[0].id]);

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(menuEvents.length, 1);
  assert.equal(menuEvents[0].name, 'Phở bò');
  assert.equal(menuEvents[0].is_available, false);
  assert.equal(menuEvents[0].reason, 'UNAVAILABLE_REPORTED');
  assert.equal(menuEvents[0].cancelled_count, 2);
  assert.equal(itemEvents.length, 2);
  assert.equal((await cashierNotice).status, 'CANCELLED');

  // KDS chỉ còn món đang nấu, hoàn thành và món khác vẫn chờ; các dòng QUEUED của Phở bò đã bị gỡ
  const queue = await api<any[]>('/kitchen/queue', 200, chefToken);
  const queueIds = queue.map((item) => item.id);
  assert.equal(queueIds.includes(queuedOrder1.items[0].id), false);
  assert.equal(queueIds.includes(queuedOrder2.items[0].id), false);
  assert.equal(queueIds.includes(queuedOrder1.items[1].id), true);
  assert.equal(queueIds.includes(cookingOrder.items[0].id), true);
  assert.equal(queueIds.includes(doneOrder.items[0].id), true);

  // Phục vụ tra cứu lịch sử thấy dòng tự hủy kèm lý do "Món đã hết"; các dòng còn lại giữ nguyên
  const visit1Items = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
  const autoCancelled1 = visit1Items.find((item) => item.id === queuedOrder1.items[0].id);
  assert.equal(autoCancelled1.status, 'CANCELLED');
  assert.equal(autoCancelled1.cancel_reason, 'Món đã hết');
  assert.equal(visit1Items.find((item) => item.id === queuedOrder1.items[1].id).status, 'QUEUED');
  assert.equal(visit1Items.find((item) => item.id === cookingOrder.items[0].id).status, 'COOKING');
  assert.equal(visit1Items.find((item) => item.id === doneOrder.items[0].id).status, 'DONE');
  assert.equal(visit1Items.find((item) => item.id === servedOrder.items[0].id).status, 'SERVED');

  // Gọi API trực tiếp tạo đơn mới hoặc gửi phiếu nháp cũ đều bị chặn 409
  await api(`/visits/${visit.id}/orders`, 409, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });
  await api(`/visits/${visit.id}/orders`, 409, waiterToken, {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });
  await api(`/orders/${draftOrder.id}/send`, 409, waiterToken, {});

  // Bếp bắt đầu nấu dòng vừa tự hủy bằng version cũ bị từ chối 409
  await api(`/order-items/${queuedOrder1.items[0].id}`, 409, chefToken, {
    version: queuedOrder1.items[0].version,
    action: 'start',
  }, 'PATCH');

  // Tiền tạm tính lượt 2 (chỉ có Phở bò đang chờ) không còn món để tính tiền; hóa đơn đã thanh toán của lượt 3 giữ nguyên
  await api(`/visits/${visit2.id}/invoice-preview`, 409, cashierToken, {});
  const persistedPaid = await api(`/invoices/${paidInvoice.id}`, 200, cashierToken);
  assert.deepEqual(persistedPaid, paidInvoice);
  const dbPaidItems = await db.query('SELECT item_name, quantity, unit_price FROM invoice_items WHERE invoice_id=$1', [paidInvoice.id]);
  assert.deepEqual(dbPaidItems.rows, [{ item_name: 'Phở bò', quantity: 1, unit_price: '60000' }]);

  // Quản lý mở bán lại món -> cho phép gọi mới và không tự phục hồi các dòng đã hủy
  await api(`/menu-items/${dish.id}`, 200, managerToken, { is_available: true }, 'PATCH');
  const afterReopen = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
  assert.equal(afterReopen.find((item) => item.id === queuedOrder1.items[0].id).status, 'CANCELLED');
  assert.equal(afterReopen.find((item) => item.id === queuedOrder1.items[0].id).cancel_reason, 'Món đã hết');

  const newOrder = await api(`/visits/${visit2.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });
  assert.equal(newOrder.items[0].status, 'QUEUED');

  // Quản lý chủ động ngừng phục vụ Trà đá bằng PATCH -> không gắn reason UNAVAILABLE_REPORTED và không hủy món đang chờ
  await api(`/menu-items/${drink.id}`, 200, managerToken, { is_available: false }, 'PATCH');
  await new Promise((resolve) => setTimeout(resolve, 40));
  const stopServingEvent = menuEvents.find((event) => event.id === drink.id);
  assert.ok(stopServingEvent);
  assert.notEqual(stopServingEvent.reason, 'UNAVAILABLE_REPORTED');
  const afterStop = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
  assert.equal(afterStop.find((item) => item.id === queuedOrder1.items[1].id).status, 'QUEUED');
});

test('Orders · báo hết món rollback toàn bộ khi lỗi và xử lý nhất quán khi chạy đồng thời', async (t) => {
  const { api, base, db, connectSocket, waiterToken, chefToken, dish, visit } = await prepareOrderContext(t);

  const queued = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });

  // Giả lập lỗi ở bước cập nhật order_items bằng trigger tạm thời -> rollback cả menu_items và không phát Socket.IO
  await db.query(`
    CREATE OR REPLACE FUNCTION fail_cancel_test() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status = 'CANCELLED' AND NEW.cancel_reason = 'Món đã hết' THEN
        RAISE EXCEPTION 'Simulated failure';
      END IF;
      RETURN NEW;
    END;
    $$
  `);
  await db.query(
    'CREATE TRIGGER test_fail_cancel BEFORE UPDATE ON order_items FOR EACH ROW EXECUTE FUNCTION fail_cancel_test()',
  );

  const waiterSocket = await connectSocket(waiterToken);
  let receivedEvents = 0;
  waiterSocket.on('MENU_UPDATED_EVENT', () => { receivedEvents += 1; });
  waiterSocket.on('ORDER_ITEM_UPDATED_EVENT', () => { receivedEvents += 1; });

  await api(`/menu-items/${dish.id}/report-unavailable`, 500, chefToken, {
    order_item_id: queued.items[0].id,
    version: queued.items[0].version,
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(receivedEvents, 0, 'Failed transaction must not publish Socket.IO events');

  const menuAfterFail = await api<any[]>('/menu-items', 200, waiterToken);
  assert.equal(menuAfterFail.find((item) => item.id === dish.id).is_available, true);
  const queueAfterFail = await api<any[]>('/kitchen/queue', 200, chefToken);
  assert.equal(queueAfterFail.find((item) => item.id === queued.items[0].id).status, 'QUEUED');

  await db.query('DROP TRIGGER test_fail_cancel ON order_items;');
  await db.query('DROP FUNCTION fail_cancel_test();');

  // Chạy đồng thời báo hết món (từ một dòng QUEUED khác) với gửi phiếu nháp, gọi đơn mới và bắt đầu chế biến
  const queued2 = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });
  const draft = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: dish.id, quantity: 2 }],
  });

  const post = (path: string, token: string, body: object, method = 'POST') =>
    fetch(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });

  const [reportRes, sendRes, newRes, startRes] = await Promise.all([
    post(`/menu-items/${dish.id}/report-unavailable`, chefToken, {
      order_item_id: queued2.items[0].id,
      version: queued2.items[0].version,
    }),
    post(`/orders/${draft.id}/send`, waiterToken, {}),
    post(`/visits/${visit.id}/orders`, waiterToken, {
      request_id: randomUUID(),
      send: true,
      items: [{ menu_item_id: dish.id, quantity: 1 }],
    }),
    post(`/order-items/${queued.items[0].id}`, chefToken, {
      version: queued.items[0].version,
      action: 'start',
    }, 'PATCH'),
  ]);

  assert.equal(reportRes.status, 200);
  assert.ok([200, 409].includes(sendRes.status));
  assert.ok([201, 409].includes(newRes.status));
  assert.ok([200, 409].includes(startRes.status));

  const itemsAfterRace = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
  const queueAfterRace = await api<any[]>('/kitchen/queue', 200, chefToken);
  assert.equal(itemsAfterRace.some((item) => item.menu_item_id === dish.id && item.status === 'QUEUED'), false);
  assert.equal(queueAfterRace.some((item) => item.menu_item_id === dish.id && item.status === 'QUEUED'), false);

  const queuedAfter = itemsAfterRace.find((item) => item.id === queued.items[0].id);
  if (startRes.status === 200) {
    assert.equal(queuedAfter.status, 'COOKING');
    assert.equal(queuedAfter.cancel_reason, null);
    assert.equal(queueAfterRace.some((item) => item.id === queued.items[0].id), true);
  } else {
    assert.equal(queuedAfter.status, 'CANCELLED');
    assert.equal(queuedAfter.cancel_reason, 'Món đã hết');
  }

  const draftAfter = itemsAfterRace.find((item) => item.order_id === draft.id);
  if (sendRes.status === 200) {
    assert.equal(draftAfter.status, 'CANCELLED');
    assert.equal(draftAfter.cancel_reason, 'Món đã hết');
  } else {
    assert.equal(draftAfter.status, 'DRAFT');
  }
});

test('Orders · từ chối báo hết món từ dòng đã chuyển trạng thái và xử lý đồng thời start/report-unavailable', async (t) => {
  const { api, base, waiterToken, chefToken, dish, visit } = await prepareOrderContext(t);

  const order = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [
      { menu_item_id: dish.id, quantity: 1, note: 'Dòng 1' },
      { menu_item_id: dish.id, quantity: 1, note: 'Dòng 2' },
      { menu_item_id: dish.id, quantity: 1, note: 'Dòng 3' },
    ],
  });
  const [line1, line2, line3] = order.items;

  // Request thiếu order_item_id hoặc version bị từ chối 400 và không thay đổi dữ liệu
  await api(`/menu-items/${dish.id}/report-unavailable`, 400, chefToken, {});
  await api(`/menu-items/${dish.id}/report-unavailable`, 400, chefToken, { order_item_id: line1.id });
  await api(`/menu-items/${dish.id}/report-unavailable`, 400, chefToken, { version: line1.version });
  const menuBeforeValid = await api<any[]>('/menu-items', 200, waiterToken);
  assert.equal(menuBeforeValid.find((m) => m.id === dish.id).is_available, true);
  assert.equal((await api<any[]>('/kitchen/queue', 200, chefToken)).filter((i) => i.menu_item_id === dish.id && i.status === 'QUEUED').length, 3);

  // Chuyển dòng 1 sang COOKING
  const cookingLine1 = await api(`/order-items/${line1.id}`, 200, chefToken, {
    version: line1.version,
    action: 'start',
  }, 'PATCH');

  // Báo hết món với ngữ cảnh dòng 1 (cả version cũ lẫn version mới) đều bị từ chối 409, món vẫn mở bán và dòng 2, 3 vẫn QUEUED
  const staleErr = await api<{ error: string }>(`/menu-items/${dish.id}/report-unavailable`, 409, chefToken, {
    order_item_id: line1.id,
    version: line1.version,
  });
  assert.match(staleErr.error, /trạng thái|thay đổi/i);

  const cookingErr = await api<{ error: string }>(`/menu-items/${dish.id}/report-unavailable`, 409, chefToken, {
    order_item_id: line1.id,
    version: cookingLine1.version,
  });
  assert.match(cookingErr.error, /trạng thái/i);

  const menuStillAvailable = await api<any[]>('/menu-items', 200, waiterToken);
  assert.equal(menuStillAvailable.find((m) => m.id === dish.id).is_available, true);
  const queueAfterReject = await api<any[]>('/kitchen/queue', 200, chefToken);
  assert.equal(queueAfterReject.find((i) => i.id === line2.id).status, 'QUEUED');
  assert.equal(queueAfterReject.find((i) => i.id === line3.id).status, 'QUEUED');

  // Cạnh tranh đồng thời trên dòng 2: bắt đầu chế biến vs báo hết món từ dòng 2
  const patchOrPost = (path: string, body: object, method = 'POST') =>
    fetch(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chefToken}` },
      body: JSON.stringify(body),
    });

  const [startRes, reportRes] = await Promise.all([
    patchOrPost(`/order-items/${line2.id}`, { version: line2.version, action: 'start' }, 'PATCH'),
    patchOrPost(`/menu-items/${dish.id}/report-unavailable`, { order_item_id: line2.id, version: line2.version }),
  ]);
  assert.equal([startRes.status, reportRes.status].filter((s) => s === 200).length, 1);
  assert.equal([startRes.status, reportRes.status].filter((s) => s === 409).length, 1);

  if (startRes.status === 200) {
    // Nếu start thắng, món vẫn còn phục vụ và dòng 3 vẫn QUEUED -> báo hết từ dòng 3 vẫn thành công
    const menuBeforeLine3 = await api<any[]>('/menu-items', 200, waiterToken);
    assert.equal(menuBeforeLine3.find((m) => m.id === dish.id).is_available, true);
    const reportedFromLine3 = await api(`/menu-items/${dish.id}/report-unavailable`, 200, chefToken, {
      order_item_id: line3.id,
      version: line3.version,
    });
    assert.deepEqual(reportedFromLine3.cancelled_item_ids, [line3.id]);
  } else {
    // Nếu report-unavailable thắng, dòng 2 và 3 đều đã hủy, dòng 1 COOKING vẫn giữ nguyên
    const itemsAfter = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
    assert.equal(itemsAfter.find((i) => i.id === line1.id).status, 'COOKING');
    assert.equal(itemsAfter.find((i) => i.id === line2.id).status, 'CANCELLED');
    assert.equal(itemsAfter.find((i) => i.id === line3.id).status, 'CANCELLED');
  }
});

test('Orders · chạy đồng thời createOrder và sendOrder với report-unavailable không gây deadlock', async (t) => {
  const { api, base, managerToken, waiterToken, chefToken, dish, visit } = await prepareOrderContext(t);

  const call = (path: string, token: string, body: object) =>
    fetch(`${base}/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });

  // 1. createOrder() đồng thời với report-unavailable (lặp nhiều vòng để ép xen kẽ thứ tự khóa)
  for (let round = 0; round < 5; round += 1) {
    await api(`/menu-items/${dish.id}`, 200, managerToken, { is_available: true }, 'PATCH');
    const queued = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
      request_id: randomUUID(),
      send: true,
      items: [{ menu_item_id: dish.id, quantity: 1 }],
    });

    const [createRes, reportRes] = await Promise.all([
      call(`/visits/${visit.id}/orders`, waiterToken, {
        request_id: randomUUID(),
        send: true,
        items: [{ menu_item_id: dish.id, quantity: 1 }],
      }),
      call(`/menu-items/${dish.id}/report-unavailable`, chefToken, {
        order_item_id: queued.items[0].id,
        version: queued.items[0].version,
      }),
    ]);

    assert.equal(reportRes.status, 200);
    assert.ok([201, 409].includes(createRes.status), `Unexpected createOrder status ${createRes.status}`);

    const queue = await api<any[]>('/kitchen/queue', 200, chefToken);
    assert.equal(queue.some((i) => i.menu_item_id === dish.id && i.status === 'QUEUED'), false);
    if (createRes.status === 201) {
      const created = await createRes.json();
      const visitItems = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
      const createdItem = visitItems.find((i) => i.id === created.items[0].id);
      assert.equal(createdItem.status, 'CANCELLED');
      assert.equal(createdItem.cancel_reason, 'Món đã hết');
    }
  }

  // 2. sendOrder() đồng thời với report-unavailable (lặp nhiều vòng để ép xen kẽ thứ tự khóa)
  for (let round = 0; round < 5; round += 1) {
    await api(`/menu-items/${dish.id}`, 200, managerToken, { is_available: true }, 'PATCH');
    const queued = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
      request_id: randomUUID(),
      send: true,
      items: [{ menu_item_id: dish.id, quantity: 1 }],
    });
    const draft = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
      request_id: randomUUID(),
      send: false,
      items: [{ menu_item_id: dish.id, quantity: 1 }],
    });

    const [sendRes, reportRes] = await Promise.all([
      call(`/orders/${draft.id}/send`, waiterToken, {}),
      call(`/menu-items/${dish.id}/report-unavailable`, chefToken, {
        order_item_id: queued.items[0].id,
        version: queued.items[0].version,
      }),
    ]);

    assert.equal(reportRes.status, 200);
    assert.ok([200, 409].includes(sendRes.status), `Unexpected sendOrder status ${sendRes.status}`);

    const visitItems = await api<any[]>(`/visits/${visit.id}/order-items`, 200, waiterToken);
    const draftItem = visitItems.find((i) => i.order_id === draft.id);
    if (sendRes.status === 200) {
      assert.equal(draftItem.status, 'CANCELLED');
      assert.equal(draftItem.cancel_reason, 'Món đã hết');
    } else {
      assert.equal(draftItem.status, 'DRAFT');
    }
  }
});
