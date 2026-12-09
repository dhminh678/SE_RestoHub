import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

test('Unavailable dish · báo hết món gỡ thẻ chờ KDS, thông báo Phục vụ, chặn giỏ nháp và cập nhật POS', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const waiter = f.sessions.waiter.token;
  const chef = f.sessions.chef.token;

  // Bổ sung: B02 (visits[1]) gọi thêm Cơm gà xối mỡ (QUEUED) và B03 (visits[2]) đang chế biến Cơm gà xối mỡ (COOKING)
  await ui.api(`/visits/${f.visits[1].id}/orders`, 201, waiter, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: f.dish.id, quantity: 1, note: 'B02 chờ' }],
  });
  const b03Order = await ui.api(`/visits/${f.visits[2].id}/orders`, 201, waiter, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: f.dish.id, quantity: 1, note: 'B03 đang nấu' }],
  });
  await ui.api(`/order-items/${b03Order.items[0].id}`, 200, chef, {
    version: b03Order.items[0].version,
    action: 'start',
  }, 'PATCH');

  // 1. Trên màn hình Phục vụ đang mở B01 có giỏ nháp chứa Cơm gà xối mỡ + Trà tắc
  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6 && ui.container.querySelector('.connection.online') !== null);
  await ui.click('B01', true);
  await ui.waitFor(() => ui.container.querySelectorAll('.order-menu-item').length === 4);

  const addDish = ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!;
  const addDrink = ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Trà tắc"]')!;
  await ui.act(async () => addDish.click());
  await ui.act(async () => addDrink.click());
  assert.equal(ui.container.querySelectorAll('.cart-line').length, 2);

  // Bếp báo hết Cơm gà xối mỡ -> Phục vụ nhận thông báo tên món, khóa nút thêm, giỏ nháp cảnh báo & chặn gửi, dòng QUEUED tự hủy kèm lý do
  await ui.act(async () => {
    await ui.api(`/menu-items/${f.dish.id}/report-unavailable`, 200, chef, {
      order_item_id: f.order1.items[0].id,
      version: f.order1.items[0].version,
    });
  });

  await ui.waitFor(
    () => ui.container.textContent?.includes('Món Cơm gà xối mỡ đã hết') === true
      && ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')?.disabled === true
      && ui.container.textContent?.includes('Lý do: Món đã hết') === true,
  );
  assert.equal(ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!.disabled, true);
  assert.match(ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!.textContent!, /Tạm hết món/);
  assert.equal(ui.container.querySelector('.cart .notice.error')?.textContent?.includes('Cơm gà xối mỡ'), true);
  assert.equal(ui.container.querySelector<HTMLButtonElement>('[aria-label="Tăng Cơm gà xối mỡ"]')!.disabled, true);
  assert.equal(ui.button('Gửi bếp').disabled, true);
  assert.match(ui.container.textContent!, /Lý do: Món đã hết/);

  // Bỏ món hết khỏi giỏ nháp -> món hợp lệ còn lại (Trà tắc) gửi được bình thường
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>('[aria-label="Bỏ Cơm gà xối mỡ"]')!.click());
  assert.equal(ui.container.querySelector('.cart .notice.error'), null);
  assert.equal(ui.button('Gửi bếp').disabled, false);
  await ui.click('Gửi bếp');
  await ui.waitFor(() => ui.container.querySelectorAll('.cart-line').length === 0);
  await ui.unmount();

  // 2. Trên KDS: các dòng QUEUED của Cơm gà xối mỡ đã bị gỡ, dòng COOKING ở B03 vẫn giữ nguyên và số đếm giảm đúng
  await ui.mount(f.sessions.chef);
  await ui.waitFor(() => ui.container.querySelector('.kds-header-count strong') !== null);
  assert.equal(ui.container.querySelector('.kds-column.queued')!.textContent?.includes('Cơm gà xối mỡ'), false);
  assert.equal(ui.container.querySelector('.kds-column.cooking')!.textContent?.includes('B03 đang nấu'), true);
  const queue = await ui.api<any[]>('/kitchen/queue', 200, chef);
  assert.equal(ui.container.querySelector('.kds-header-count strong')?.textContent, String(queue.filter((i) => i.status !== 'DONE').length));

  // Thử thao tác Bếp bấm Báo hết món ngay trên giao diện KDS với Trà tắc -> gỡ dòng Trà tắc đang chờ khỏi KDS
  const teaCard = [...ui.container.querySelectorAll('.kds-column.queued .kitchen-item')].find((el) => el.textContent?.includes('Trà tắc'));
  assert.ok(teaCard);
  ui.window.confirm = () => true;
  await ui.act(async () => {
    teaCard.querySelector<HTMLButtonElement>('.report-unavailable')!.click();
  });
  await ui.waitFor(() => ui.container.querySelector('.kds-column.queued')!.textContent?.includes('Trà tắc') === false);
  await ui.unmount();

  // 3. Trên POS: Thu ngân đang mở báo giá B02 (Bò lúc lắc 95k + Nước cam QUEUED 35k = 130k); khi Bếp báo hết Nước cam, báo giá cũ bị hủy và tiền tạm tính về 95k
  const orangeOrder = await ui.api(`/visits/${f.visits[1].id}/orders`, 201, waiter, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: f.orange.id, quantity: 1 }],
  });

  await ui.mount(f.sessions.cashier);
  await ui.waitFor(() => ui.container.querySelectorAll('.pos-table').length === 3 && ui.container.querySelector('.connection.online') !== null);
  await ui.click('Bàn B02', true);
  await ui.waitFor(() => ui.container.querySelector('.bill')?.textContent?.includes('Nước cam') === true);
  assert.equal(ui.container.querySelector('.bill')?.textContent?.includes('Cơm gà xối mỡ'), false);
  await ui.click('Xem tiền thanh toán');
  await ui.waitFor(() => ui.container.querySelector('.checkout-confirmation') !== null);
  assert.match(ui.container.querySelector('.bill')!.textContent!, /130\.000/);

  await ui.act(async () => {
    await ui.api(`/menu-items/${f.orange.id}/report-unavailable`, 200, chef, {
      order_item_id: orangeOrder.items[0].id,
      version: orangeOrder.items[0].version,
    });
  });
  await ui.waitFor(() =>
    ui.container.querySelector('.checkout-confirmation') === null
    && ui.container.querySelector('.bill')?.textContent?.includes('Nước cam') === false,
  );
  assert.match(ui.container.textContent!, /Hãy xem lại tiền thanh toán/);
  assert.match(ui.container.querySelector('.bill')!.textContent!, /95\.000/);
  await ui.unmount();
});

test('Unavailable dish · reconnect tải lại đúng món hết, lý do hủy và mở bán lại không phục hồi dòng đã hủy', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const manager = f.sessions.manager.token;
  const chef = f.sessions.chef.token;

  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6 && ui.container.querySelector('.connection.online') !== null);
  await ui.click('B01', true);
  await ui.waitFor(() => ui.container.querySelectorAll('.order-menu-item').length === 4);
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!.click());

  // Ngắt kết nối Socket.IO của Phục vụ
  const waiterSockets = [...ui.io.sockets.sockets.values()].filter(
    (socket) => socket.data.actor?.role_code === 'WAITER',
  );
  assert.ok(waiterSockets.length >= 1);
  for (const socket of waiterSockets) socket.conn.close();
  await ui.waitFor(() => ui.container.querySelector('.connection')?.classList.contains('online') === false);

  // Trong lúc Phục vụ mất mạng, Bếp báo hết Cơm gà xối mỡ
  await ui.act(async () => {
    await ui.api(`/menu-items/${f.dish.id}/report-unavailable`, 200, chef, {
      order_item_id: f.order1.items[0].id,
      version: f.order1.items[0].version,
    });
  });

  // Reconnect -> tự tải lại thực đơn và đơn hàng: chặn giỏ nháp + hiện lý do hủy "Món đã hết"
  await ui.waitFor(
    () => ui.container.querySelector('.connection.online') !== null
      && ui.container.textContent?.includes('Lý do: Món đã hết') === true,
  );
  assert.equal(ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!.disabled, true);
  assert.equal(ui.button('Gửi bếp').disabled, true);
  assert.equal(ui.container.querySelector('.cart .notice.error')?.textContent?.includes('Cơm gà xối mỡ'), true);

  // Quản lý mở bán lại Cơm gà xối mỡ -> chọn thêm được món trở lại, nhưng dòng đã hủy trước đó vẫn giữ nguyên "Đã hủy · Lý do: Món đã hết"
  await ui.act(async () => {
    await ui.api(`/menu-items/${f.dish.id}`, 200, manager, { is_available: true }, 'PATCH');
  });
  await ui.waitFor(() => ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!.disabled === false);
  assert.equal(ui.container.textContent?.includes('Lý do: Món đã hết'), true);
  assert.equal(ui.button('Gửi bếp').disabled, false);
  await ui.unmount();
});

test('Unavailable dish · Quản lý ngừng phục vụ không hiển thị thông báo Bếp báo hết món trên Phục vụ', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const manager = f.sessions.manager.token;
  const chef = f.sessions.chef.token;

  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6 && ui.container.querySelector('.connection.online') !== null);
  await ui.click('B01', true);
  await ui.waitFor(() => ui.container.querySelectorAll('.order-menu-item').length === 4);

  // Quản lý ngừng phục vụ Cơm gà xối mỡ -> Phục vụ cập nhật nút món bị khóa nhưng không hiện banner "đã hết"
  await ui.act(async () => {
    await ui.api(`/menu-items/${f.dish.id}`, 200, manager, { is_available: false }, 'PATCH');
  });
  await ui.waitFor(() => ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')?.disabled === true);
  assert.equal(ui.container.textContent?.includes('Món Cơm gà xối mỡ đã hết'), false);

  // Kể cả khi payload không có reason UNAVAILABLE_REPORTED cũng không hiện banner "đã hết"
  await ui.act(async () => {
    ui.io.to('role:WAITER').emit('MENU_UPDATED_EVENT', { id: f.beef.id, name: f.beef.name, is_available: false });
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  assert.equal(ui.container.textContent?.includes('Món Bò lúc lắc đã hết'), false);

  // Chỉ khi Bếp báo hết món (reason: UNAVAILABLE_REPORTED) mới hiện banner thông báo hết món
  const beefOrder = await ui.api(`/visits/${f.visits[1].id}/orders`, 201, f.sessions.waiter.token, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: f.beef.id, quantity: 1 }],
  });
  await ui.act(async () => {
    await ui.api(`/menu-items/${f.beef.id}/report-unavailable`, 200, chef, {
      order_item_id: beefOrder.items[0].id,
      version: beefOrder.items[0].version,
    });
  });
  await ui.waitFor(() => ui.container.textContent?.includes('Món Bò lúc lắc đã hết') === true);
  await ui.unmount();
});

test('Unavailable dish · KDS chỉ hiển thị nút Báo hết món ở dòng QUEUED và ẩn ngay khi chuyển COOKING/DONE', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const waiter = f.sessions.waiter.token;
  const chef = f.sessions.chef.token;

  const order = await ui.api(`/visits/${f.visits[1].id}/orders`, 201, waiter, {
    request_id: randomUUID(),
    send: true,
    items: [
      { menu_item_id: f.dish.id, quantity: 1, note: 'Chờ chế biến' },
      { menu_item_id: f.orange.id, quantity: 1, note: 'Đã hoàn thành' },
    ],
  });
  const [queuedItem, doneItem] = order.items;
  const cookingDone = await ui.api(`/order-items/${doneItem.id}`, 200, chef, { version: doneItem.version, action: 'start' }, 'PATCH');
  await ui.api(`/order-items/${doneItem.id}`, 200, chef, { version: cookingDone.version, action: 'done' }, 'PATCH');

  await ui.mount(f.sessions.chef);
  await ui.waitFor(() => ui.container.querySelectorAll('.kitchen-item').length >= 2 && ui.container.querySelector('.connection.online') !== null);

  const queuedCard = () => ui.container.querySelector<HTMLElement>(`.kds-column.queued .kitchen-item[data-item-id="${queuedItem.id}"]`);
  const cookingCard = () => ui.container.querySelector<HTMLElement>(`.kds-column.cooking .kitchen-item[data-item-id="${queuedItem.id}"]`);
  const doneCard = () => ui.container.querySelector<HTMLElement>(`.kds-column.done .kitchen-item[data-item-id="${doneItem.id}"]`);

  assert.ok(queuedCard()?.querySelector('.report-unavailable'), 'Dòng QUEUED phải có nút Báo hết món');
  assert.equal(doneCard()?.querySelector('.report-unavailable'), null, 'Dòng DONE không được có nút Báo hết món');

  // Chuyển dòng QUEUED sang COOKING từ API (mô phỏng phiên bếp khác) -> KDS cập nhật qua Socket.IO và ẩn nút ngay
  await ui.act(async () => {
    await ui.api(`/order-items/${queuedItem.id}`, 200, chef, { version: queuedItem.version, action: 'start' }, 'PATCH');
  });
  await ui.waitFor(() => cookingCard() !== null);
  assert.equal(cookingCard()?.querySelector('.report-unavailable'), null, 'Dòng COOKING không được có nút Báo hết món');
  await ui.unmount();
});
