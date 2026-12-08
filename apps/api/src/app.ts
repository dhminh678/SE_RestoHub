import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { createAuth } from './auth.js';
import { catalogRoutes, type Publish } from './catalog.js';
import { checkoutRoutes } from './checkout.js';
import type { Database } from './db.js';
import { handleError } from './http.js';
import { inventoryRoutes } from './inventory.js';
import { LOCAL_MENU_UPLOAD_DIR, menuUploadRoutes, type MenuImageStore } from './menu-upload.js';
import { orderRoutes } from './modules/orders/order-routes.js';
import { reportRoutes } from './reports.js';
import { tableRoutes } from './tables.js';

export function createApp(
  db: Database,
  config: { secret: string; origins: string[]; proxyHops: number; menuImageStore?: MenuImageStore },
) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.proxyHops);
  const server = createServer(app);
  const isAllowed = (origin?: string) => !origin || config.origins.includes(origin);
  const origin = (value: string | undefined, callback: (error: Error | null, allowed: boolean) => void) =>
    callback(null, isAllowed(value));
  const io = new Server(server, {
    cors: { origin },
    allowRequest: (request, callback) => callback(null, isAllowed(request.headers.origin)),
  });
  const auth = createAuth(db,config.secret,(id) => io.in(`session:${id}`).disconnectSockets(true));
  const publish: Publish = (event,data,roles) => {
    if (roles) io.to(roles.map((role) => `role:${role}`)).emit(event,data);
    else io.to('authenticated').emit(event,data);
  };
  io.use(async (socket,next) => {
    try {
      const token: unknown = socket.handshake.auth.token;
      if (typeof token !== 'string') return next(new Error('UNAUTHORIZED'));
      socket.data.actor = await auth.identify(token);
      next();
    } catch { next(new Error('UNAUTHORIZED')); }
  });
  io.on('connection',(socket) => {
    const { role_code,sessionId } = socket.data.actor;
    socket.join(['authenticated',`role:${role_code}`,`session:${sessionId}`]);
    const validate = setInterval(async () => {
      try { await auth.identify(socket.handshake.auth.token); }
      catch { socket.disconnect(true); }
    },30_000);
    validate.unref();
    socket.once('disconnect',()=>clearInterval(validate));
  });

  app.use(cors({ origin }),express.json({ limit:'128kb' }));
  app.use('/uploads/menu', express.static(LOCAL_MENU_UPLOAD_DIR));
  app.get('/api/health',async (_req,res) => {
    try { await db.query('SELECT 1 FROM roles LIMIT 1'); res.json({ status:'ok' }); }
    catch { res.status(503).json({ status:'unavailable' }); }
  });
  app.use('/api',auth.router);
  const business = express.Router();
  business.use(auth.authenticate,catalogRoutes(db,publish),menuUploadRoutes(config.menuImageStore),
    tableRoutes(db,publish),orderRoutes(db,publish),
    checkoutRoutes(db,publish),inventoryRoutes(db,publish),reportRoutes(db));
  app.use('/api',business);
  app.use((_req,res)=>res.status(404).json({ error:'Không tìm thấy chức năng' }));
  app.use(handleError);
  return { server, io };
}
