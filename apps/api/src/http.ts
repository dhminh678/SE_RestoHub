import type { ErrorRequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { randomBytes } from 'node:crypto';
import type { Connection } from './db.js';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function requireRow<T>(row: T | undefined, message = 'Không tìm thấy dữ liệu'): T {
  if (!row) throw new HttpError(404, message);
  return row;
}

export const text = (max: number) => z.string().trim().min(1).max(max);
export const id = z.string().regex(/^[1-9][0-9]{0,18}$/)
  .pipe(z.string().refine((value) => BigInt(value) <= 9223372036854775807n, 'Mã định danh không hợp lệ'));
export const count = z.number().int().positive().max(2147483647);
export const timestamp = z.iso.datetime({ offset: true });
export const money = z.string().regex(/^\d{1,14}$/, 'Nhập số tiền nguyên theo VNĐ');
export const totalMoney = z.string().regex(/^\d{1,18}$/, 'Nhập số tiền nguyên theo VNĐ');
export const note = z.string().trim().max(1000).optional();
export const makeCode = (prefix: string) => `${prefix}-${randomBytes(10).toString('hex').toUpperCase()}`;

export async function lockRequest(db: Connection, requestId: string) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [requestId]);
}

export const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  if (error instanceof ZodError) {
    return res.status(400).json({ error: 'Dữ liệu chưa hợp lệ', fields: z.flattenError(error).fieldErrors });
  }
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    return res.status(error.status).json({ error: 'Nội dung yêu cầu không hợp lệ' });
  }
  if (error?.code === '23P01') return res.status(409).json({ error: 'Bàn đã được đặt trong khoảng thời gian này' });
  if (error?.code === '23505') return res.status(409).json({ error: 'Mã hoặc dữ liệu đã tồn tại' });
  if (['23503', '23514', '22003'].includes(error?.code)) {
    return res.status(400).json({ error: 'Dữ liệu vi phạm ràng buộc của hệ thống' });
  }
  console.error({ message: 'Lỗi xử lý yêu cầu', code: error?.code, name: error?.name });
  res.status(500).json({ error: 'Không thể xử lý yêu cầu lúc này' });
};
