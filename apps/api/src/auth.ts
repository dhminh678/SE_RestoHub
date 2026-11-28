import { Router, type RequestHandler } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from './db.js';
import { HttpError, id, requireRow, text } from './http.js';

const role = z.enum(['MANAGER', 'WAITER', 'CHEF', 'CASHIER']);
export type Role = z.infer<typeof role>;
export type Actor = { id: string; role_code: Role; full_name: string; sessionId: string };
declare global {
  namespace Express { interface Request { actor: Actor } }
}

export const permit = (...roles: Role[]): RequestHandler => (req, _res, next) => {
  next(roles.includes(req.actor.role_code) ? undefined : new HttpError(403, 'Bạn không có quyền thực hiện thao tác này'));
};

const password = z.string().min(12).refine((value) => Buffer.byteLength(value) <= 72, 'Mật khẩu tối đa 72 byte');

export function createAuth(db: Database, secret: string, disconnect: (sessionId: string) => void) {
  async function identify(token: string): Promise<Actor> {
    let claims: jwt.JwtPayload | string;
    try { claims = jwt.verify(token, secret, { issuer: 'restohub', algorithms: ['HS256'] }); }
    catch { throw new HttpError(401, 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ'); }
    if (typeof claims === 'string' || !z.uuid().safeParse(claims.jti).success || !id.safeParse(claims.sub).success) {
      throw new HttpError(401, 'Phiên đăng nhập không hợp lệ');
    }
    const { rows } = await db.query<Omit<Actor, 'sessionId'>>(`
      SELECT e.id, e.role_code, e.full_name FROM auth_sessions s JOIN employees e ON e.id=s.employee_id
      WHERE s.id=$1 AND e.id=$2 AND e.is_active AND s.revoked_at IS NULL AND s.expires_at>now()
    `, [claims.jti, claims.sub]);
    if (!rows[0]) throw new HttpError(401, 'Phiên đăng nhập không còn hiệu lực');
    return { ...rows[0], sessionId: claims.jti! };
  }

  const authenticate: RequestHandler = async (req, _res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (!token) throw new HttpError(401, 'Vui lòng đăng nhập');
    req.actor = await identify(token);
    next();
  };

  const router = Router();
  const attempts = rateLimit({
    windowMs: 5 * 60_000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.' },
  });
  router.post('/auth/login', attempts, async (req, res) => {
    const body = z.object({ username: text(60), password: z.string().min(1).max(72) }).parse(req.body);
    if (Buffer.byteLength(body.password) > 72) throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không chính xác');
    const { rows } = await db.query(
      'SELECT id, full_name, role_code, password_hash, is_active FROM employees WHERE username=$1',
      [body.username.toLowerCase()],
    );
    const user = rows[0];
    const valid = await bcrypt.compare(body.password, user?.password_hash
      ?? '$2b$10$C6UzMDM.H6dfI/f/IKcEe.ydblM0SkIPzZjxr.8MLbTgHcx5YPw7O');
    if (!valid || !user?.is_active) throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không chính xác');
    const sessionId = randomUUID();
    await db.query(`
      INSERT INTO auth_sessions(id,employee_id,expires_at) VALUES($1,$2,now()+interval '12 hours')
    `, [sessionId, user.id]);
    const token = jwt.sign({ role: user.role_code }, secret, {
      algorithm: 'HS256', issuer: 'restohub', subject: user.id, jwtid: sessionId, expiresIn: '12h',
    });
    res.json({ token, user: { id: user.id, full_name: user.full_name, role_code: user.role_code } });
  });
  router.post('/auth/logout', authenticate, async (req, res) => {
    await db.query('UPDATE auth_sessions SET revoked_at=now() WHERE id=$1', [req.actor.sessionId]);
    disconnect(req.actor.sessionId);
    res.sendStatus(204);
  });
  router.get('/auth/me', authenticate, (req, res) => {
    const { id, role_code, full_name } = req.actor;
    res.json({ id, role_code, full_name });
  });

  const employee = z.object({ username: text(60), password, full_name: text(120), role_code: role, is_active: z.boolean().default(true) });
  router.get('/employees', authenticate, permit('MANAGER'), async (_req, res) => {
    const { rows } = await db.query('SELECT id,username,full_name,role_code,is_active FROM employees ORDER BY id');
    res.json(rows);
  });
  router.post('/employees', authenticate, permit('MANAGER'), async (req, res) => {
    const body = employee.parse(req.body);
    const { rows } = await db.query(`
      INSERT INTO employees(username,password_hash,full_name,role_code,is_active)
      VALUES($1,$2,$3,$4,$5) RETURNING id,username,full_name,role_code,is_active
    `, [body.username.toLowerCase(), await bcrypt.hash(body.password, 10), body.full_name, body.role_code, body.is_active]);
    res.status(201).json(rows[0]);
  });
  router.patch('/employees/:id', authenticate, permit('MANAGER'), async (req, res) => {
    const employeeId = id.parse(req.params.id);
    const body = employee.omit({ username: true }).partial().parse(req.body);
    if (employeeId === req.actor.id && (body.is_active === false || (body.role_code && body.role_code !== 'MANAGER'))) {
      throw new HttpError(400, 'Không thể tự vô hiệu hóa hoặc bỏ quyền Quản lý');
    }
    const hash = body.password ? await bcrypt.hash(body.password, 10) : null;
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query(`
        UPDATE employees SET full_name=COALESCE($2,full_name), role_code=COALESCE($3,role_code),
          is_active=COALESCE($4,is_active), password_hash=COALESCE($5,password_hash)
        WHERE id=$1 RETURNING id,username,full_name,role_code,is_active
      `, [employeeId, body.full_name ?? null, body.role_code ?? null, body.is_active ?? null, hash]);
      const employee = requireRow(rows[0]);
      const revoked = body.is_active === false || body.role_code || hash
        ? (await tx.query<{ id: string }>('UPDATE auth_sessions SET revoked_at=now() WHERE employee_id=$1 AND revoked_at IS NULL RETURNING id', [employeeId])).rows
        : [];
      return { employee, revoked };
    });
    result.revoked.forEach((session) => disconnect(session.id));
    res.json(result.employee);
  });
  return { authenticate, identify, router };
}
