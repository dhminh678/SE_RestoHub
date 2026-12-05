import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { createServer, type ViteDevServer } from 'vite';
import type { Role, Session } from '../apps/web/src/types.js';
import { setupTestApp, TEST_PASSWORD } from './support.js';

test('Login UI · form, vai trò từ API và vòng đời phiên', async (t) => {
  let root: Root | undefined;
  let vite: ViteDevServer | undefined;
  let dom: JSDOM | undefined;
  const previousGlobals = new Map<string, PropertyDescriptor | undefined>();
  const originalFetch = globalThis.fetch;
  const requests: { path: string; body?: unknown; authorization?: string }[] = [];

  // Unmount the UI before setupTestApp closes the API and its test database.
  t.after(async () => {
    try {
      if (root) await act(async () => root!.unmount());
      await vite?.close();
    } finally {
      globalThis.fetch = originalFetch;
      dom?.window.close();
      for (const [key, descriptor] of previousGlobals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  const { base, db, api } = await setupTestApp(t);
  dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: base });
  const { window } = dom;
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    sessionStorage: window.sessionStorage,
    FormData: window.FormData,
    Event: window.Event,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLFormElement: window.HTMLFormElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    previousGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }

  // Resolve browser-relative URLs for Node's fetch; requests still reach the real API.
  globalThis.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, base);
    requests.push({
      path: url.pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      authorization: new Headers(init?.headers).get('Authorization') ?? undefined,
    });
    return originalFetch(typeof input === 'string' ? url : input, init);
  };

  // Use the existing Vite transform for JSX and import.meta.env, with Node's test runner.
  vite = await createServer({
    configFile: 'apps/web/vite.config.ts',
    envFile: false,
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify(base) },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
  });
  const { App } = await vite.ssrLoadModule('/src/app.tsx');
  const { createRoot } = await import('react-dom/client');
  const container = window.document.getElementById('root')!;

  async function unmount() {
    if (!root) return;
    await act(async () => root!.unmount());
    root = undefined;
  }

  async function mount(clearSession = true) {
    await unmount();
    if (clearSession) window.sessionStorage.clear();
    root = createRoot(container);
    await act(async () => root!.render(createElement(App)));
  }

  async function waitFor(predicate: () => boolean, message: string) {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (predicate()) return;
      await act(async () => { await pause(25); });
    }
    assert.fail(message);
  }

  async function submit(username: string, password = TEST_PASSWORD) {
    const form = container.querySelector('form');
    assert.ok(form, 'The login form must be visible');
    const usernameInput = form.querySelector<HTMLInputElement>('input[name="username"]')!;
    const passwordInput = form.querySelector<HTMLInputElement>('input[name="password"]')!;
    await act(async () => {
      usernameInput.value = username;
      passwordInput.value = password;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });
  }

  function savedSession(): Session | null {
    return JSON.parse(window.sessionStorage.getItem('restohub.session') ?? 'null');
  }

  async function expectWorkspace(role: Role, label: string, heading: string) {
    await waitFor(() => container.querySelector('.page-heading h1')?.textContent === heading,
      `The ${role} workspace must be displayed`);
    assert.equal(container.querySelector('.account small')?.textContent, label);
    assert.equal(container.querySelector('.login-card'), null);
    assert.equal(savedSession()?.user.role_code, role);
  }

  await t.test('không tự focus ô nhập khi mở màn hình đăng nhập', async () => {
    await mount();
    assert.equal(container.querySelector('h1')?.textContent, 'Đăng nhập');
    assert.equal(container.querySelector('select[name="role_code"]'), null);
    assert.notEqual(window.document.activeElement, container.querySelector('input[name="username"]'));
    assert.notEqual(window.document.activeElement, container.querySelector('input[name="password"]'));
    await unmount();
  });

  const accounts: [string, Role, string, string][] = [
    ['manager', 'MANAGER', 'Quản lý', 'Tổng quan'],
    ['waiter', 'WAITER', 'Phục vụ', 'Bàn và ghi món'],
    ['chef', 'CHEF', 'Bếp / Pha chế', 'Màn hình bếp'],
    ['cashier', 'CASHIER', 'Thu ngân', 'Thu ngân'],
  ];
  for (const [username, role, label, heading] of accounts) {
    await t.test(`đăng nhập ${role} và hiển thị đúng phân hệ`, async () => {
      await mount();
      await submit(username);
      await expectWorkspace(role, label, heading);
      assert.deepEqual(requests.filter((item) => item.path === '/api/auth/login').at(-1)?.body,
        { username, password: TEST_PASSWORD });
      await unmount();
    });
  }

  await t.test('Quản lý vẫn mở được Mã giảm giá sau khi đồng bộ main', async () => {
    await mount();
    await submit('manager');
    await expectWorkspace('MANAGER', 'Quản lý', 'Tổng quan');
    const vouchers = [...container.querySelectorAll<HTMLButtonElement>('nav button')].find((button) => button.textContent === 'Mã giảm giá');
    assert.ok(vouchers, 'The voucher navigation from main must be retained');
    await act(async () => vouchers.click());
    await waitFor(() => container.textContent?.includes('Chưa có mã giảm giá nào.') === true,
      'The voucher screen must load through the real API');
    assert.equal(container.querySelector('.page-heading h1')?.textContent, 'Mã giảm giá');
    assert.ok(container.querySelector('input[name="code"]'));
    await unmount();
  });

  await t.test('sai mật khẩu hiển thị lỗi, giữ nội dung form và không tạo session', async () => {
    await mount();
    await submit('manager', 'wrong-password-123');
    await waitFor(() => container.querySelector('[role="alert"]') !== null, 'The login error must be visible');
    assert.equal(container.querySelector('[role="alert"]')?.textContent,
      'Tên đăng nhập hoặc mật khẩu không chính xác');
    assert.equal(container.querySelector<HTMLInputElement>('input[name="username"]')?.value, 'manager');
    assert.equal(container.querySelector<HTMLInputElement>('input[name="password"]')?.value, 'wrong-password-123');
    assert.equal(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled, false);
    assert.equal(container.querySelector('.workspace'), null);
    assert.equal(savedSession(), null);
    await unmount();
  });

  await t.test('tài khoản tên manager vẫn mở Thu ngân khi API trả role CASHIER', async () => {
    // The account name or the user's expectation must never override the backend role.
    await db.query('UPDATE employees SET role_code=$1 WHERE username=$2', ['CASHIER', 'manager']);
    try {
      await mount();
      await submit('manager');
      await expectWorkspace('CASHIER', 'Thu ngân', 'Thu ngân');
      assert.equal(container.querySelectorAll('nav[aria-label="Phân hệ"] button').length, 1);
      assert.equal(container.querySelector('nav')?.textContent, 'Thu ngân');
      await unmount();
    } finally {
      await db.query('UPDATE employees SET role_code=$1 WHERE username=$2', ['MANAGER', 'manager']);
    }
  });

  await t.test('khởi tạo lại ứng dụng giữ session và mở lại đúng phân hệ', async () => {
    await mount();
    await submit('waiter');
    await expectWorkspace('WAITER', 'Phục vụ', 'Bàn và ghi món');
    const stored = window.sessionStorage.getItem('restohub.session');
    const loginRequests = requests.filter((item) => item.path === '/api/auth/login').length;
    // A reload creates a fresh React root while retaining this tab's sessionStorage.
    await mount(false);
    await expectWorkspace('WAITER', 'Phục vụ', 'Bàn và ghi món');
    assert.equal(window.sessionStorage.getItem('restohub.session'), stored);
    assert.equal(requests.filter((item) => item.path === '/api/auth/login').length, loginRequests);
    await unmount();
  });

  await t.test('đăng xuất thu hồi phiên, xóa session và quay về form đăng nhập', async () => {
    await mount();
    await submit('waiter');
    await expectWorkspace('WAITER', 'Phục vụ', 'Bàn và ghi món');
    const token = savedSession()!.token;
    const logoutButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Đăng xuất');
    assert.ok(logoutButton);
    await act(async () => logoutButton.click());
    await waitFor(() => container.querySelector('.login-card') !== null, 'Logout must return to the login form');
    assert.equal(savedSession(), null);
    assert.equal(container.querySelector('.workspace'), null);
    assert.equal(requests.filter((item) => item.path === '/api/auth/logout').at(-1)?.authorization, `Bearer ${token}`);
    await api('/auth/me', 401, token);
    await mount(false);
    assert.equal(container.querySelector('h1')?.textContent, 'Đăng nhập');
    assert.equal(container.querySelector<HTMLInputElement>('input[name="username"]')?.value, '');
    assert.equal(container.querySelector<HTMLInputElement>('input[name="password"]')?.value, '');
    await unmount();
  });
});
