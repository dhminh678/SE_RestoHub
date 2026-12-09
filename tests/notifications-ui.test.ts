import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

type FakeTimer = {
  id: number;
  delay: number;
  callback: () => void;
  fireAt: number;
};

function installFiveSecondTimerStub(window: Window & typeof globalThis) {
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, FakeTimer>();

  window.setTimeout = ((handler: TimerHandler, timeout?: number) => {
    if (timeout === 5_000 && typeof handler === 'function') {
      const id = nextId++;
      pending.set(id, { id, delay: timeout, callback: handler as () => void, fireAt: now + timeout });
      return id;
    }
    return realSetTimeout(handler, timeout);
  }) as typeof window.setTimeout;

  window.clearTimeout = ((id?: number) => {
    if (typeof id === 'number' && pending.has(id)) {
      pending.delete(id);
      return;
    }
    realClearTimeout(id);
  }) as typeof window.clearTimeout;

  return {
    pendingCount: () => pending.size,
    advanceBy: (ms: number) => {
      now += ms;
      while (true) {
        const due = [...pending.values()]
          .filter((entry) => entry.fireAt <= now)
          .sort((a, b) => a.fireAt - b.fireAt || a.id - b.id)[0];
        if (!due) break;
        pending.delete(due.id);
        due.callback();
      }
    },
  };
}

test('Notifications · thông báo thành công tự đóng sau 5s, lặp lại cùng nội dung vẫn đủ 5s, và không ẩn lỗi/cảnh báo', async (t) => {
  const ui = await setupWebTest(t);
  const timers = installFiveSecondTimerStub(ui.window as unknown as Window & typeof globalThis);
  const f = await seedRestaurant(ui.api);
  const waiter = f.sessions.waiter.token;
  const chef = f.sessions.chef.token;

  const order = await ui.api(`/visits/${f.visits[1].id}/orders`, 201, waiter, {
    request_id: randomUUID(),
    send: true,
    items: [
      { menu_item_id: f.dish.id, quantity: 1 },
      { menu_item_id: f.orange.id, quantity: 1 },
    ],
  });
  const [itemA, itemB] = order.items;

  await ui.mount(f.sessions.chef);
  await ui.waitFor(() => ui.container.querySelectorAll('.kds-column.queued .kitchen-item').length >= 2);

  // Thao tác thành công lần 1 -> hiện "Đã lưu thay đổi"
  const startA = ui.container.querySelector<HTMLButtonElement>(`.kitchen-item[data-item-id="${itemA.id}"] .kitchen-progress`)!;
  await ui.act(async () => startA.click());
  await ui.waitFor(() => ui.container.textContent?.includes('Đã lưu thay đổi') === true);
  assert.equal(timers.pendingCount(), 1);

  // Qua 3 giây, thông báo vẫn còn
  await ui.act(async () => timers.advanceBy(3_000));
  assert.equal(ui.container.textContent?.includes('Đã lưu thay đổi'), true);

  // Thao tác thành công lần 2 với cùng nội dung "Đã lưu thay đổi" -> reset đủ 5 giây mới
  const startB = ui.container.querySelector<HTMLButtonElement>(`.kitchen-item[data-item-id="${itemB.id}"] .kitchen-progress`)!;
  await ui.act(async () => startB.click());
  await ui.waitFor(
    () => ui.container.querySelector(`.kds-column.cooking .kitchen-item[data-item-id="${itemB.id}"]`) !== null
      && ui.container.querySelector('.notice.loading') === null
      && ui.container.textContent?.includes('Đã lưu thay đổi') === true,
  );

  // Qua 3 giây (tổng 6s từ lần 1, 3s từ lần 2) -> vẫn phải còn
  await ui.act(async () => timers.advanceBy(3_000));
  assert.equal(ui.container.textContent?.includes('Đã lưu thay đổi'), true);

  // Qua thêm 2 giây (đủ 5s từ lần 2) -> tự đóng
  await ui.act(async () => timers.advanceBy(2_000));
  assert.equal(ui.container.textContent?.includes('Đã lưu thay đổi'), false);
  assert.equal(timers.pendingCount(), 0);

  // Hoàn thành itemA để kiểm tra thông tin trạng thái cố định "Đã báo cho nhân viên phục vụ" không bị ẩn
  const doneBtnA = ui.container.querySelector<HTMLButtonElement>(`.kitchen-item[data-item-id="${itemA.id}"] .kitchen-progress`)!;
  await ui.act(async () => doneBtnA.click());
  await ui.waitFor(
    () => ui.container.textContent?.includes('Đã báo cho nhân viên phục vụ') === true
      && ui.container.querySelector('.notice.loading') === null
      && ui.container.textContent?.includes('Đã lưu thay đổi') === true,
  );
  await ui.act(async () => timers.advanceBy(5_000));
  assert.equal(ui.container.textContent?.includes('Đã lưu thay đổi'), false);
  assert.equal(ui.container.textContent?.includes('Đã báo cho nhân viên phục vụ'), true);

  // Khi API trả lỗi, thông báo lỗi không tự đóng sau 5s
  ui.intercept(async ({ url, next }) => {
    if (url.pathname.startsWith('/api/order-items/') && url.pathname.endsWith(itemB.id)) {
      return new Response(JSON.stringify({ error: 'Lỗi thử nghiệm cần xử lý' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return next();
  });
  const doneBtnB = ui.container.querySelector<HTMLButtonElement>(`.kitchen-item[data-item-id="${itemB.id}"] .kitchen-progress`)!;
  await ui.act(async () => doneBtnB.click());
  await ui.waitFor(() => ui.container.querySelector('.notice.error')?.textContent?.includes('Lỗi thử nghiệm cần xử lý') === true);
  await ui.act(async () => timers.advanceBy(10_000));
  assert.equal(ui.container.querySelector('.notice.error')?.textContent?.includes('Lỗi thử nghiệm cần xử lý'), true);

  // Dọn timer khi unmount
  await ui.unmount();
  assert.equal(timers.pendingCount(), 0);
  assert.ok(chef);
});

test('Notifications · thông báo Phục vụ (món xong, báo hết món) đóng độc lập sau 5s, đóng thủ công, reload không kéo dài và dọn timer khi unmount', async (t) => {
  const ui = await setupWebTest(t);
  const timers = installFiveSecondTimerStub(ui.window as unknown as Window & typeof globalThis);
  const f = await seedRestaurant(ui.api);

  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelector('.connection.online') !== null);

  // T=0s: nhận thông báo 1 (món xong)
  await ui.act(async () => {
    ui.io.to('role:WAITER').emit('DISH_COMPLETED_EVENT', { table_number: 'B01', item_name: 'Cơm gà xối mỡ' });
  });
  await ui.waitFor(() => ui.container.textContent?.includes('Bàn B01 · Cơm gà xối mỡ đã xong') === true);

  // T=2s: nhận thông báo 2 (món xong khác) và thông báo 3 (báo hết món)
  await ui.act(async () => timers.advanceBy(2_000));
  await ui.act(async () => {
    ui.io.to('role:WAITER').emit('DISH_COMPLETED_EVENT', { table_number: 'B02', item_name: 'Nước cam' });
    ui.io.to('role:WAITER').emit('MENU_UPDATED_EVENT', {
      id: f.dish.id,
      name: 'Cơm gà xối mỡ',
      is_available: false,
      reason: 'UNAVAILABLE_REPORTED',
      cancelled_count: 1,
    });
  });
  await ui.waitFor(
    () => ui.container.textContent?.includes('Bàn B02 · Nước cam đã xong') === true
      && ui.container.textContent?.includes('Món Cơm gà xối mỡ đã hết') === true,
  );
  assert.equal(timers.pendingCount(), 3);

  // Bấm Làm mới (reload nền) ở T=2s không kéo dài thời gian hiển thị của thông báo 1
  await ui.click('Làm mới');
  assert.equal(timers.pendingCount(), 3);

  // Đóng thủ công thông báo 2 -> chỉ thông báo 2 biến mất, thông báo 1 và 3 còn nguyên
  const closeBtn2 = [...ui.container.querySelectorAll<HTMLDivElement>('main > .notice')]
    .find((el) => el.textContent?.includes('Bàn B02 · Nước cam đã xong'))!
    .querySelector<HTMLButtonElement>('button')!;
  await ui.act(async () => closeBtn2.click());
  assert.equal(ui.container.textContent?.includes('Bàn B02 · Nước cam đã xong'), false);
  assert.equal(ui.container.textContent?.includes('Bàn B01 · Cơm gà xối mỡ đã xong'), true);
  assert.equal(ui.container.textContent?.includes('Món Cơm gà xối mỡ đã hết'), true);
  assert.equal(timers.pendingCount(), 2);

  // T=5s (thêm 3s): thông báo 1 tự đóng, thông báo 3 (xuất hiện ở T=2s) vẫn còn
  await ui.act(async () => timers.advanceBy(3_000));
  assert.equal(ui.container.textContent?.includes('Bàn B01 · Cơm gà xối mỡ đã xong'), false);
  assert.equal(ui.container.textContent?.includes('Món Cơm gà xối mỡ đã hết'), true);
  assert.equal(timers.pendingCount(), 1);

  // Unmount trước T=7s -> timer của thông báo 3 được dọn sạch
  await ui.unmount();
  assert.equal(timers.pendingCount(), 0);
});

test('Notifications · khi có hơn 5 thông báo, thông báo cũ không bị cắt sớm trước 5s và thông báo thứ 6 hiển thị đủ 5s khi đến lượt', async (t) => {
  const ui = await setupWebTest(t);
  const timers = installFiveSecondTimerStub(ui.window as unknown as Window & typeof globalThis);
  const f = await seedRestaurant(ui.api);

  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelector('.connection.online') !== null);

  // T=0s: nhận 5 thông báo đầu
  await ui.act(async () => {
    for (let i = 1; i <= 5; i += 1) {
      ui.io.to('role:WAITER').emit('DISH_COMPLETED_EVENT', { table_number: `B0${i}`, item_name: `Món ${i}` });
    }
  });
  await ui.waitFor(() => ui.container.querySelectorAll('main > .notice').length === 5);
  assert.equal(timers.pendingCount(), 5);

  // T=2s: nhận thêm thông báo thứ 6 và thứ 7 -> 5 thông báo đầu vẫn giữ nguyên, chưa bị đẩy ra sớm
  await ui.act(async () => timers.advanceBy(2_000));
  await ui.act(async () => {
    ui.io.to('role:WAITER').emit('DISH_COMPLETED_EVENT', { table_number: 'B06', item_name: 'Món 6' });
    ui.io.to('role:WAITER').emit('DISH_COMPLETED_EVENT', { table_number: 'B07', item_name: 'Món 7' });
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(ui.container.querySelectorAll('main > .notice').length, 5);
  assert.equal(ui.container.textContent?.includes('Bàn B01 · Món 1 đã xong'), true);
  assert.equal(ui.container.textContent?.includes('Bàn B06 · Món 6 đã xong'), false);
  assert.equal(timers.pendingCount(), 5);

  // Đóng thủ công thông báo 1 ở T=2s -> thông báo 6 vào màn hình và bắt đầu đếm đủ 5s (đến T=7s)
  const closeBtn1 = [...ui.container.querySelectorAll<HTMLDivElement>('main > .notice')]
    .find((el) => el.textContent?.includes('Bàn B01 · Món 1 đã xong'))!
    .querySelector<HTMLButtonElement>('button')!;
  await ui.act(async () => closeBtn1.click());
  assert.equal(ui.container.textContent?.includes('Bàn B01 · Món 1 đã xong'), false);
  assert.equal(ui.container.textContent?.includes('Bàn B06 · Món 6 đã xong'), true);
  assert.equal(ui.container.textContent?.includes('Bàn B07 · Món 7 đã xong'), false);
  assert.equal(timers.pendingCount(), 5);

  // T=5s (thêm 3s): thông báo 2..5 hết hạn, thông báo 7 vào màn hình (bắt đầu đếm từ T=5s), thông báo 6 (từ T=2s) vẫn còn
  await ui.act(async () => timers.advanceBy(3_000));
  assert.equal(ui.container.textContent?.includes('Bàn B02 · Món 2 đã xong'), false);
  assert.equal(ui.container.textContent?.includes('Bàn B05 · Món 5 đã xong'), false);
  assert.equal(ui.container.textContent?.includes('Bàn B06 · Món 6 đã xong'), true);
  assert.equal(ui.container.textContent?.includes('Bàn B07 · Món 7 đã xong'), true);
  assert.equal(timers.pendingCount(), 2);

  // T=7s (thêm 2s): thông báo 6 hết hạn, thông báo 7 vẫn còn
  await ui.act(async () => timers.advanceBy(2_000));
  assert.equal(ui.container.textContent?.includes('Bàn B06 · Món 6 đã xong'), false);
  assert.equal(ui.container.textContent?.includes('Bàn B07 · Món 7 đã xong'), true);
  assert.equal(timers.pendingCount(), 1);

  // T=10s (thêm 3s): thông báo 7 hết hạn
  await ui.act(async () => timers.advanceBy(3_000));
  assert.equal(ui.container.textContent?.includes('Bàn B07 · Món 7 đã xong'), false);
  assert.equal(timers.pendingCount(), 0);
  await ui.unmount();
});
