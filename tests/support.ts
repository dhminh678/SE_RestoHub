import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { io as socketClient, type Socket } from 'socket.io-client';
import { createApp } from '../apps/api/src/app.js';
import { createDatabase, type Connection, type Database } from '../apps/api/src/db.js';
import type { MenuImageStore } from '../apps/api/src/menu-upload.js';

export const TEST_PASSWORD = 'test-account-local-only';
const passwordHash = bcrypt.hash(TEST_PASSWORD, 10);
const migrationsDir = new URL('../db/migrations/', import.meta.url);
const migrationSqls = (async () => {
  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
  return Promise.all(files.map((name) => readFile(new URL(name, migrationsDir), 'utf8')));
})();

async function createTestDatabase(): Promise<{ db: Database; close: () => Promise<void> }> {
  const migrations = await migrationSqls;
  if (process.env.TEST_DATABASE_URL) {
    const schema = `test_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
    const { rowCount } = await admin.query("SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'");
    if (!rowCount) await admin.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
    await admin.query(`CREATE SCHEMA "${schema}"`);

    const url = new URL(process.env.TEST_DATABASE_URL);
    const prev = url.searchParams.get('options');
    url.searchParams.set('options', [prev, `-c search_path=${schema},public`].filter(Boolean).join(' '));
    const database = createDatabase(url.toString());
    for (const sql of migrations) {
      await database.query(sql.replace(/^CREATE EXTENSION IF NOT EXISTS btree_gist;\s*/m, ''));
    }

    return {
      db: database,
      close: async () => {
        await database.close();
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await admin.end();
      },
    };
  }

  const pglite = await PGlite.create({
    extensions: { btree_gist },
    parsers: { 20: String, 1700: String },
  });
  const adapter = (handle: Pick<PGlite, 'query'>): Connection['query'] =>
    (async (querySql: string, params?: unknown[]) => {
      const result = await handle.query(querySql, params?.map((v) => (v === undefined ? null : v)));
      return { rows: result.rows, rowCount: result.rows.length || result.affectedRows };
    }) as Connection['query'];
  const db: Database = {
    query: adapter(pglite),
    transaction: (run) => pglite.transaction((tx) => run({ query: adapter(tx) })),
  };
  for (const sql of migrations) {
    await pglite.exec(sql);
  }
  return { db, close: () => pglite.close() };
}

export async function setupTestApp(t: TestContext, options?: { seedUsers?: boolean; menuImageStore?: MenuImageStore }) {
  const { db, close } = await createTestDatabase();
  const { server, io } = createApp(db, {
    secret: 'restohub-integration-secret-only-local',
    origins: [],
    proxyHops: 0,
    menuImageStore: options?.menuImageStore,
  });
  const sockets: Socket[] = [];

  t.after(async () => {
    for (const s of sockets) s.disconnect();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await close();
  });

  if (options?.seedUsers ?? true) {
    const hash = await passwordHash;
    for (const [username, role, fullName] of [
      ['manager', 'MANAGER', 'Quản lý'],
      ['waiter', 'WAITER', 'Phục vụ'],
      ['chef', 'CHEF', 'Đầu bếp'],
      ['cashier', 'CASHIER', 'Thu ngân'],
    ]) {
      await db.query(
        'INSERT INTO employees(username, full_name, password_hash, role_code) VALUES($1, $2, $3, $4)',
        [username, fullName, hash, role],
      );
    }
  }

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;

  async function api<T = any>(
    path: string,
    expectedStatus: number,
    token?: string,
    body?: object,
    method = body ? 'POST' : 'GET',
  ): Promise<T> {
    const response = await fetch(`${base}/api${path}`, {
      method,
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, expectedStatus, `${method} ${path}: ${JSON.stringify(result)}`);
    return result as T;
  }

  async function login(username: string, password = TEST_PASSWORD) {
    const data = await api<{ token: string; user: { id: string; full_name: string; role_code: string } }>(
      '/auth/login',
      200,
      undefined,
      { username, password },
    );
    return data.token;
  }

  async function connectSocket(token: string) {
    const socket = socketClient(base, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  return { db, base, api, login, connectSocket, io };
}
