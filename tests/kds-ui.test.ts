import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { formatWaitTime } from '../apps/web/src/kds-alerts.js';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

function installAudioAndScrollSpies(win: Awaited<ReturnType<typeof setupWebTest>>['window']) {
  let audioResumes = 0;
  let oscillatorCalls = 0;
  const scrolledOrderIds: string[] = [];

  class FakeAudioContext {
    state: AudioContextState = 'suspended';
    currentTime = 0;
    destination = {} as AudioDestinationNode;

    async resume() {
      audioResumes += 1;
      this.state = 'running';
    }

    async close() {
      this.state = 'closed';
    }

    createOscillator() {
      oscillatorCalls += 1;
      return {
        type: 'sine' as OscillatorType,
        frequency: { setValueAtTime: () => {} },
        connect: () => {},
        start: () => {},
        stop: () => {},
      };
    }

    createGain() {
      return {
        gain: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
      };
    }
  }

  Object.defineProperty(win, 'AudioContext', {
    configurable: true,
    writable: true,
    value: FakeAudioContext,
  });

  const HTMLElementProto = win.HTMLElement.prototype;
  const previousScroll = HTMLElementProto.scrollIntoView;
  HTMLElementProto.scrollIntoView = function scrollIntoViewSpy(this: HTMLElement) {
    if (this.dataset?.orderId) scrolledOrderIds.push(this.dataset.orderId);
  };

  return {
    getAudioResumes: () => audioResumes,
    getOscillatorCalls: () => oscillatorCalls,
    scrolledOrderIds,
    restore: () => {
      HTMLElementProto.scrollIntoView = previousScroll;
    },
  };
}

test('KDS · định dạng thời gian chờ từ sent_at và đánh dấu quá hạn', () => {
  const base = Date.parse('2026-12-04T12:00:00.000Z');
  assert.deepEqual(formatWaitTime(null, base), {
    label: 'Chưa có giờ gửi',
    ariaLabel: 'Chưa có giờ gửi',
    overdue: false,
  });
  assert.deepEqual(formatWaitTime('2026-12-04T11:55:45.000Z', base), {
    label: '04:15',
    ariaLabel: 'Đã chờ 4 phút 15 giây',
    overdue: false,
  });
  assert.deepEqual(formatWaitTime('2026-12-04T11:50:00.000Z', base), {
    label: '10:00',
    ariaLabel: 'Đã chờ 10 phút 0 giây',
    overdue: true,
  });
  assert.deepEqual(formatWaitTime('2026-12-04T10:54:51.000Z', base), {
    label: '1:05:09',
    ariaLabel: 'Đã chờ 1 giờ 5 phút 9 giây',
    overdue: true,
  });
});

test('KDS UI · FIFO, bộ đếm chờ, âm báo tối đa 1 lần/đơn, tự cuộn và đồng bộ reconnect', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const waiter = f.sessions.waiter.token;
  const chef = f.sessions.chef.token;

  // Đặt order1 gửi trước order4 12 phút để kiểm tra FIFO và cảnh báo quá hạn trên KDS
  await ui.db.query(
    "UPDATE orders SET created_at = now() - interval '13 minutes', sent_at = now() - interval '12 minutes' WHERE id IN ($1, $2)",
    [f.order1.id, f.order2.id],
  );

  const spies = installAudioAndScrollSpies(ui.window);
  t.after(() => spies.restore());

  await ui.mount(f.sessions.chef);
  await ui.waitFor(
    () => ui.container.querySelectorAll('.kitchen-item').length === 4
      && ui.container.querySelector('.connection.online') !== null,
  );

  // 1. FIFO, thẻ hiển thị bàn, số lượng, ghi chú và đồng hồ chờ
  const queuedCards = [...ui.container.querySelectorAll<HTMLElement>('.kds-column.queued .kitchen-item')];
  assert.equal(queuedCards.length, 2);
  assert.equal(queuedCards[0].dataset.orderId, f.order1.id);
  assert.equal(queuedCards[1].dataset.orderId, f.order4.id);
  assert.match(queuedCards[0].textContent!, /Bàn B01/);
  assert.match(queuedCards[0].textContent!, /×2/);
  assert.match(queuedCards[0].textContent!, /Ít cay, không hành/);
  assert.ok(queuedCards[0].querySelector('.kitchen-wait.overdue'));
  assert.match(queuedCards[0].querySelector('.kitchen-wait')!.textContent!, /^1[23]:\d{2}$/);
  assert.equal(queuedCards[1].querySelector('.kitchen-wait.overdue'), null);
  assert.equal(ui.container.querySelector('.kds-column.done .kitchen-wait.overdue'), null);

  // 2. Chưa bật âm báo -> tải lần đầu và đơn mới không phát âm, không phát lặp khi bật âm báo
  assert.equal(ui.button('Bật âm báo').getAttribute('aria-pressed'), 'false');
  assert.equal(spies.getOscillatorCalls(), 0);
  assert.equal(spies.scrolledOrderIds.length, 0);

  let orderBeforeSound!: { id: string };
  await ui.act(async () => {
    orderBeforeSound = await ui.api(`/visits/${f.visits[0].id}/orders`, 201, waiter, {
      request_id: randomUUID(),
      send: true,
      items: [{ menu_item_id: f.dish.id, quantity: 1, note: 'Trước khi bật âm' }],
    });
  });
  await ui.waitFor(() => ui.container.textContent?.includes('Trước khi bật âm') === true);
  assert.equal(spies.getOscillatorCalls(), 0);
  assert.ok(spies.scrolledOrderIds.includes(orderBeforeSound.id));

  // Bật âm báo sau tương tác của người dùng -> mở khóa AudioContext, không phát cho đơn cũ
  await ui.click('Bật âm báo');
  assert.equal(ui.button('Đang bật âm báo').getAttribute('aria-pressed'), 'true');
  assert.equal(spies.getAudioResumes(), 1);
  assert.equal(spies.getOscillatorCalls(), 0);

  // 3. Đơn mới gồm nhiều món chỉ phát tối đa 1 lần và tự đưa vào vùng nhìn
  const scrollsBeforeNew = spies.scrolledOrderIds.length;
  let newOrder!: { id: string };
  await ui.act(async () => {
    newOrder = await ui.api(`/visits/${f.visits[1].id}/orders`, 201, waiter, {
      request_id: randomUUID(),
      send: true,
      items: [
        { menu_item_id: f.dish.id, quantity: 1, note: 'Đơn mới tự cuộn' },
        { menu_item_id: f.drink.id, quantity: 2 },
      ],
    });
  });
  await ui.waitFor(() => ui.container.textContent?.includes('Đơn mới tự cuộn') === true);
  assert.equal(spies.getOscillatorCalls(), 1);
  assert.equal(spies.scrolledOrderIds.slice(scrollsBeforeNew).filter((id) => id === newOrder.id).length, 1);

  // Làm mới và chuyển tab Kho bếp <-> Màn hình bếp không phát âm lại và giữ trạng thái bật âm
  await ui.click('Làm mới');
  await ui.waitFor(() => ui.container.textContent?.includes('Đơn mới tự cuộn') === true);
  assert.equal(spies.getOscillatorCalls(), 1);

  await ui.click('Kho bếp');
  await ui.waitFor(() => ui.container.querySelector('.inventory-panel') !== null);
  await ui.click('Màn hình bếp');
  await ui.waitFor(() => ui.container.textContent?.includes('Đơn mới tự cuộn') === true);
  assert.equal(ui.button('Đang bật âm báo').getAttribute('aria-pressed'), 'true');
  assert.equal(spies.getOscillatorCalls(), 1);

  // 4. Mất kết nối Socket.IO -> đơn phát sinh trong lúc mất mạng được tải lại khi reconnect, không trùng thẻ
  const chefSockets = [...ui.io.sockets.sockets.values()].filter(
    (socket) => socket.data.actor?.role_code === 'CHEF',
  );
  assert.ok(chefSockets.length >= 1);
  for (const socket of chefSockets) {
    socket.conn.close();
  }
  await ui.waitFor(() => ui.container.querySelector('.connection')?.classList.contains('online') === false);

  let missedOrder!: { id: string };
  await ui.act(async () => {
    // Phục vụ nhận món DONE của order2 trong lúc KDS mất mạng
    const order2Items = await ui.api<any[]>(`/visits/${f.visits[1].id}/order-items`, 200, waiter);
    const doneOrder2Item = order2Items.find((item) => item.id === f.order2.items[0].id);
    assert.ok(doneOrder2Item);
    await ui.api(`/order-items/${doneOrder2Item.id}`, 200, waiter, { version: doneOrder2Item.version, action: 'served' }, 'PATCH');
    missedOrder = await ui.api(`/visits/${f.visits[2].id}/orders`, 201, waiter, {
      request_id: randomUUID(),
      send: true,
      items: [{ menu_item_id: f.beef.id, quantity: 3, note: 'Đơn gửi lúc mất mạng' }],
    });
  });

  await ui.waitFor(
    () => ui.container.querySelector('.connection.online') !== null
      && ui.container.textContent?.includes('Đơn gửi lúc mất mạng') === true,
  );
  const itemIds = [...ui.container.querySelectorAll<HTMLElement>('.kitchen-item')].map((card) => card.dataset.itemId);
  assert.equal(new Set(itemIds).size, itemIds.length, 'Reconnect must not create duplicate cards');
  assert.equal(itemIds.includes(f.order2.items[0].id), false, 'Served item must be removed after reconnect reload');
  assert.equal(spies.getOscillatorCalls(), 2, 'Missed order synced on reconnect alerts once; old orders do not replay');
  assert.ok(spies.scrolledOrderIds.includes(missedOrder.id));

  // Làm mới thêm lần nữa sau reconnect vẫn không phát trùng
  await ui.click('Làm mới');
  await ui.waitFor(() => ui.container.textContent?.includes('Đơn gửi lúc mất mạng') === true);
  assert.equal(spies.getOscillatorCalls(), 2);

  await ui.unmount();

  // 5. Phục vụ thấy trạng thái món cập nhật tức thời sau khi Bếp thao tác
  await ui.mount(f.sessions.waiter);
  await ui.waitFor(
    () => ui.container.querySelectorAll('.table-card').length === 6
      && ui.container.querySelector('.connection.online') !== null,
  );
  await ui.click('B01', true);
  await ui.waitFor(() => ui.container.textContent?.includes('Cơm gà xối mỡ') === true);

  const initialItems = await ui.api<any[]>(`/visits/${f.visits[0].id}/order-items`, 200, waiter);
  const targetItem = initialItems.find((item) => item.id === f.order1.items[0].id);
  assert.ok(targetItem);

  let startedVersion = targetItem.version;
  await ui.act(async () => {
    const started = await ui.api(
      `/order-items/${targetItem.id}`,
      200,
      chef,
      { version: targetItem.version, action: 'start' },
      'PATCH',
    );
    startedVersion = started.version;
  });
  await ui.waitFor(() => ui.container.textContent?.includes('Đang chế biến') === true);

  await ui.act(async () => {
    await ui.api(
      `/order-items/${targetItem.id}`,
      200,
      chef,
      { version: startedVersion, action: 'done' },
      'PATCH',
    );
  });
  await ui.waitFor(
    () => ui.container.textContent?.includes('Bàn B01 · Cơm gà xối mỡ đã xong') === true
      && ui.container.textContent?.includes('Đã phục vụ') === true,
  );
  await ui.unmount();
});

test('KDS UI · reconnect với đơn nhiều món có món đầu COOKING và món sau QUEUED vẫn phát âm báo', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const waiter = f.sessions.waiter.token;
  const chef = f.sessions.chef.token;

  const spies = installAudioAndScrollSpies(ui.window);
  t.after(() => spies.restore());

  await ui.mount(f.sessions.chef);
  await ui.waitFor(
    () => ui.container.querySelectorAll('.kitchen-item').length === 4
      && ui.container.querySelector('.connection.online') !== null,
  );
  await ui.click('Bật âm báo');
  assert.equal(ui.button('Đang bật âm báo').getAttribute('aria-pressed'), 'true');
  assert.equal(spies.getOscillatorCalls(), 0);

  // Ngắt kết nối Socket.IO của thiết bị KDS hiện tại
  const chefSockets = [...ui.io.sockets.sockets.values()].filter(
    (socket) => socket.data.actor?.role_code === 'CHEF',
  );
  assert.ok(chefSockets.length >= 1);
  for (const socket of chefSockets) {
    socket.conn.close();
  }
  await ui.waitFor(() => ui.container.querySelector('.connection')?.classList.contains('online') === false);

  // Trong lúc KDS mất mạng: gửi đơn gồm 2 món, thiết bị Bếp khác bắt đầu nấu món đầu (COOKING), món 2 vẫn QUEUED
  let mixedOrder!: { id: string; items: { id: string; version: number }[] };
  await ui.act(async () => {
    mixedOrder = await ui.api(`/visits/${f.visits[2].id}/orders`, 201, waiter, {
      request_id: randomUUID(),
      send: true,
      items: [
        { menu_item_id: f.dish.id, quantity: 1, note: 'Món 1 đang nấu' },
        { menu_item_id: f.drink.id, quantity: 1, note: 'Món 2 còn chờ' },
      ],
    });
    await ui.api(
      `/order-items/${mixedOrder.items[0].id}`,
      200,
      chef,
      { version: mixedOrder.items[0].version, action: 'start' },
      'PATCH',
    );
  });

  // Xác nhận API trả về món COOKING đứng trước món QUEUED của cùng một đơn
  const queueSnapshot = await ui.api<any[]>('/kitchen/queue', 200, chef);
  const mixedItems = queueSnapshot.filter((item) => item.order_id === mixedOrder.id);
  assert.equal(mixedItems.length, 2);
  assert.equal(mixedItems[0].status, 'COOKING');
  assert.equal(mixedItems[1].status, 'QUEUED');

  // Reconnect thành công -> KDS tải lại hàng đợi và vẫn phát âm báo đúng 1 lần + tự cuộn
  await ui.waitFor(
    () => ui.container.querySelector('.connection.online') !== null
      && ui.container.textContent?.includes('Món 1 đang nấu') === true
      && ui.container.textContent?.includes('Món 2 còn chờ') === true,
  );
  assert.match(ui.container.querySelector('.kds-column.cooking')!.textContent!, /Món 1 đang nấu/);
  assert.match(ui.container.querySelector('.kds-column.queued')!.textContent!, /Món 2 còn chờ/);
  assert.equal(spies.getOscillatorCalls(), 1);
  assert.ok(spies.scrolledOrderIds.includes(mixedOrder.id));

  // Làm mới lại không phát âm lặp
  await ui.click('Làm mới');
  await ui.waitFor(() => ui.container.textContent?.includes('Món 2 còn chờ') === true);
  assert.equal(spies.getOscillatorCalls(), 1);
  await ui.unmount();
});
