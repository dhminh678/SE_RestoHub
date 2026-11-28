import 'dotenv/config';
import { createApp } from './app.js';
import { createDatabase } from './db.js';

const { DATABASE_URL, JWT_SECRET, WEB_ORIGINS = 'http://localhost:5173', PORT = '3000', TRUST_PROXY_HOPS = '0' } = process.env;
if (!DATABASE_URL || !JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
  throw new Error('Set DATABASE_URL and JWT_SECRET (at least 32 bytes)');
}
const port = Number(PORT);
const proxyHops = Number(TRUST_PROXY_HOPS);
if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(proxyHops) || proxyHops < 0) {
  throw new Error('Invalid PORT or TRUST_PROXY_HOPS');
}
const db = createDatabase(DATABASE_URL);
const origins = WEB_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean);
const { server, io } = createApp(db,{ secret:JWT_SECRET, origins, proxyHops });
server.listen(port,()=>console.log(`RestoHub API listening on ${port}`));
for (const signal of ['SIGTERM','SIGINT'] as const) {
  process.once(signal,async () => {
    await io.close();
    await db.close();
  });
}
