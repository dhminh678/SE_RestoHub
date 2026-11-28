import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupTestApp, TEST_PASSWORD } from './support.js';

test('Auth · đăng nhập chuẩn hóa username, chặn sai mật khẩu và tài khoản ngừng hoạt động', async (t) => {
  const { api, db } = await setupTestApp(t);

  const ok = await api('/auth/login', 200, undefined, { username: '  Manager  ', password: TEST_PASSWORD });
  assert.equal(ok.user.role_code, 'MANAGER');
  assert.ok(ok.token);

  await api('/auth/login', 401, undefined, { username: 'manager', password: 'wrong-password-123' });
  await api('/auth/login', 401, undefined, { username: 'unknown', password: TEST_PASSWORD });

  await db.query("UPDATE employees SET is_active = false WHERE username = 'waiter'");
  await api('/auth/login', 401, undefined, { username: 'waiter', password: TEST_PASSWORD });
});

test('Auth · giới hạn tốc độ đăng nhập sai tối đa 5 lần trong 5 phút', async (t) => {
  const { api } = await setupTestApp(t);

  // Đăng nhập thành công không bị tính vào giới hạn thất bại
  await api('/auth/login', 200, undefined, { username: 'manager', password: TEST_PASSWORD });

  for (let i = 0; i < 5; i++) {
    await api('/auth/login', 401, undefined, { username: 'manager', password: 'bad-password-attempt' });
  }
  await api('/auth/login', 429, undefined, { username: 'manager', password: TEST_PASSWORD });
});

test('Auth · kiểm tra phiên (/auth/me), đăng xuất thu hồi JWT và ngắt Socket.IO', async (t) => {
  const { api, login, connectSocket } = await setupTestApp(t);

  await api('/auth/me', 401);
  const chefToken = await login('chef');
  const me = await api('/auth/me', 200, chefToken);
  assert.equal(me.role_code, 'CHEF');

  const socket = await connectSocket(chefToken);
  const disconnected = new Promise<void>((resolve) => socket.once('disconnect', () => resolve()));

  await api('/auth/logout', 204, chefToken, {});
  await disconnected;
  await api('/auth/me', 401, chefToken);
});

test('Auth · quản lý nhân viên: phân quyền, validate mật khẩu, chặn tự hạ quyền và thu hồi phiên', async (t) => {
  const { api, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');

  await api('/employees', 403, waiterToken);

  // Mật khẩu < 12 ký tự bị từ chối
  await api('/employees', 400, managerToken, {
    username: 'staff1',
    password: 'short',
    full_name: 'Nhân viên 1',
    role_code: 'WAITER',
  });

  const created = await api('/employees', 201, managerToken, {
    username: 'Staff2',
    password: 'valid-password-123',
    full_name: 'Nhân viên 2',
    role_code: 'WAITER',
  });
  assert.equal(created.username, 'staff2');

  // Trùng username -> 409
  await api('/employees', 409, managerToken, {
    username: 'staff2',
    password: 'valid-password-123',
    full_name: 'Nhân viên trùng',
    role_code: 'WAITER',
  });

  const staffToken = await login('staff2', 'valid-password-123');
  await api('/auth/me', 200, staffToken);

  // Không cho Quản lý tự vô hiệu hóa hoặc tự đổi vai trò
  const me = await api('/auth/me', 200, managerToken);
  await api(`/employees/${me.id}`, 400, managerToken, { is_active: false }, 'PATCH');
  await api(`/employees/${me.id}`, 400, managerToken, { role_code: 'WAITER' }, 'PATCH');

  // Đổi vai trò nhân viên khác -> thu hồi phiên cũ ngay lập tức
  const updated = await api(`/employees/${created.id}`, 200, managerToken, { role_code: 'CASHIER' }, 'PATCH');
  assert.equal(updated.role_code, 'CASHIER');
  await api('/auth/me', 401, staffToken);
});
