import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { Client } from 'pg';

const { DATABASE_URL, BOOTSTRAP_PASSWORD } = process.env;
const username = (process.env.BOOTSTRAP_USERNAME ?? 'manager').trim().toLowerCase();
const name = (process.env.BOOTSTRAP_FULL_NAME ?? 'Quản lý').trim();
if (!DATABASE_URL || !BOOTSTRAP_PASSWORD || BOOTSTRAP_PASSWORD.length < 12 || Buffer.byteLength(BOOTSTRAP_PASSWORD) > 72) {
  throw new Error('Set DATABASE_URL and BOOTSTRAP_PASSWORD (12 characters minimum, 72 bytes maximum)');
}
if (!username || username.length > 60 || !name || name.length > 120) throw new Error('Invalid account name');
const client = new Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  const { rowCount } = await client.query(`
    INSERT INTO employees(username,password_hash,full_name,role_code)
    VALUES($1,$2,$3,'MANAGER') ON CONFLICT(username) DO NOTHING
  `, [username, await bcrypt.hash(BOOTSTRAP_PASSWORD,10), name]);
  console.log(rowCount ? `Created manager ${username}` : `Account ${username} already exists`);
} finally {
  await client.end();
}
