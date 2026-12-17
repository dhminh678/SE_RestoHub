import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Publish } from './catalog.js';
import type { Connection, Database } from './db.js';
import { count, HttpError, id, note, requireRow, text, timestamp } from './http.js';

const vietnamCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
});
const vietnamDay = (value: string) => vietnamCalendar.format(new Date(value));

export async function lockTable(tx: Connection, tableId: string) {
  return requireRow((await tx.query('SELECT * FROM dining_tables WHERE id=$1 FOR UPDATE', [tableId])).rows[0], 'Không tìm thấy bàn');
}

export async function lockVisit(tx: Connection, visitId: string) {
  return requireRow((await tx.query('SELECT * FROM table_visits WHERE id=$1 FOR UPDATE', [visitId])).rows[0], 'Không tìm thấy lượt phục vụ');
}

export function tableRoutes(db: Database, publish: Publish) {
  const router = Router();
  const front = permit('WAITER', 'MANAGER');
  const table = z.object({ table_number: text(16), capacity: count, display_order: z.number().int().nonnegative().max(2147483647).default(0) });
  router.get('/tables', permit('WAITER','MANAGER','CASHIER'), async (_req, res) => {
    res.json((await db.query(`
      SELECT t.*, v.id AS visit_id,
        CASE WHEN t.status='AVAILABLE' AND EXISTS (
          SELECT 1 FROM reservations r WHERE r.table_id=t.id AND r.status='ACTIVE'
          AND now()>=r.starts_at-interval '30 minutes' AND now()<r.ends_at
        ) THEN 'RESERVED' ELSE t.status END AS display_status
      FROM dining_tables t LEFT JOIN LATERAL (
        SELECT id FROM table_visits WHERE table_id=t.id ORDER BY id DESC LIMIT 1
      ) v ON t.status IN ('OCCUPIED','CLEANING')
      ORDER BY t.display_order,t.table_number
    `)).rows);
  });
  router.post('/tables', permit('MANAGER'), async (req, res) => {
    const b = table.parse(req.body);
    const { rows } = await db.query('INSERT INTO dining_tables(table_number,capacity,display_order) VALUES($1,$2,$3) RETURNING *',
      [b.table_number.toUpperCase(), b.capacity, b.display_order]);
    publish('TABLE_UPDATED_EVENT', { id: rows[0].id });
    res.status(201).json(rows[0]);
  });
  router.patch('/tables/:id', permit('MANAGER'), async (req,res) => {
    const tableId = id.parse(req.params.id);
    const b = table.partial().parse(req.body);
    const saved = await db.transaction(async (tx) => {
      await lockTable(tx, tableId);
      if (b.capacity !== undefined) {
        const { rowCount } = await tx.query(`
          SELECT 1 FROM reservations WHERE table_id=$1 AND status='ACTIVE' AND ends_at>now() AND guest_count>$2
          UNION ALL SELECT 1 FROM table_visits WHERE table_id=$1 AND closed_at IS NULL AND guest_count>$2
        `, [tableId, b.capacity]);
        if (rowCount) throw new HttpError(409, 'Sức chứa mới nhỏ hơn số khách trong lịch hoặc lượt hiện tại');
      }
      return (await tx.query(`
        UPDATE dining_tables SET table_number=COALESCE($2,table_number),capacity=COALESCE($3,capacity),
          display_order=COALESCE($4,display_order) WHERE id=$1 RETURNING *
      `, [tableId, b.table_number?.toUpperCase(), b.capacity, b.display_order])).rows[0];
    });
    publish('TABLE_UPDATED_EVENT', { id: tableId });
    res.json(saved);
  });

  const reservation = z.object({ table_id: id, guest_name: text(120),
    guest_phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,23}$/).refine((value) => value.replace(/\D/g, '').length >= 7),
    guest_count: count, starts_at: timestamp, ends_at: timestamp, note });
  async function validateReservation(tx: Connection, b: z.infer<typeof reservation>) {
    const row = await lockTable(tx, b.table_id);
    if (b.guest_count > row.capacity) throw new HttpError(409, `Bàn chỉ có ${row.capacity} chỗ`);
    if (vietnamDay(b.starts_at) !== vietnamDay(b.ends_at)) {
      throw new HttpError(400, 'Lịch đặt bàn phải bắt đầu và kết thúc trong cùng ngày Việt Nam');
    }
    if (Date.parse(b.starts_at) <= Date.now() || Date.parse(b.ends_at) <= Date.parse(b.starts_at)) {
      throw new HttpError(400, 'Khoảng thời gian đặt bàn không hợp lệ');
    }
  }
  router.get('/reservations', front, async (req,res) => {
    const tableId = id.optional().parse(req.query.table_id);
    res.json((await db.query(`
      SELECT r.*,t.table_number FROM reservations r JOIN dining_tables t ON t.id=r.table_id
      WHERE ($1::bigint IS NULL OR r.table_id=$1) ORDER BY r.starts_at DESC,r.id DESC LIMIT 100
    `, [tableId])).rows);
  });
  router.post('/reservations', front, async (req,res) => {
    const b = reservation.parse(req.body);
    const saved = await db.transaction(async (tx) => {
      await validateReservation(tx,b);
      return (await tx.query(`
        INSERT INTO reservations(table_id,guest_name,guest_phone,guest_count,starts_at,ends_at,note,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *
      `, [b.table_id,b.guest_name,b.guest_phone,b.guest_count,b.starts_at,b.ends_at,b.note,req.actor.id])).rows[0];
    });
    publish('TABLE_UPDATED_EVENT', { id: saved.table_id });
    res.status(201).json(saved);
  });
  router.patch('/reservations/:id', front, async (req,res) => {
    const booking = id.parse(req.params.id);
    const b = z.union([z.object({ status: z.literal('CANCELLED') }),reservation]).parse(req.body);
    const saved = await db.transaction(async (tx) => {
      const old = requireRow((await tx.query('SELECT table_id FROM reservations WHERE id=$1', [booking])).rows[0]);
      const tableIds: string[] = [...new Set<string>([old.table_id, ...('status' in b ? [] : [b.table_id])])];
      tableIds.sort((a,b) => a.length - b.length || a.localeCompare(b));
      for (const tableId of tableIds) await lockTable(tx, tableId);
      const current = (await tx.query(`
        SELECT table_id FROM reservations WHERE id=$1 AND status='ACTIVE' AND ends_at>now() FOR UPDATE
      `, [booking])).rows[0];
      if (!current || current.table_id !== old.table_id) throw new HttpError(409, 'Lịch đã thay đổi. Hãy tải lại');
      if ('status' in b) return (await tx.query("UPDATE reservations SET status='CANCELLED' WHERE id=$1 RETURNING *", [booking])).rows[0];
      await validateReservation(tx,b);
      return (await tx.query(`
        UPDATE reservations SET table_id=$2,guest_name=$3,guest_phone=$4,guest_count=$5,starts_at=$6,ends_at=$7,note=$8
        WHERE id=$1 RETURNING *
      `, [booking,b.table_id,b.guest_name,b.guest_phone,b.guest_count,b.starts_at,b.ends_at,b.note])).rows[0];
    });
    publish('TABLE_UPDATED_EVENT', { id: saved.table_id });
    res.json(saved);
  });
  router.post('/tables/:id/visits', front, async (req,res) => {
    const tableId = id.parse(req.params.id);
    const b = z.object({ guest_count: count, reservation_id: id.optional() }).parse(req.body);
    const result = await db.transaction(async (tx) => {
      const row = await lockTable(tx, tableId);
      if (row.status !== 'AVAILABLE') throw new HttpError(409, 'Bàn chưa sẵn sàng');
      if (b.guest_count > row.capacity) throw new HttpError(400, `Bàn chỉ có ${row.capacity} chỗ`);
      const { rows } = await tx.query<{ id:string }>(`
        SELECT id FROM reservations WHERE table_id=$1 AND status='ACTIVE' AND ends_at>now()
          AND starts_at-interval '30 minutes'<=now() ORDER BY starts_at,id
      `, [tableId]);
      if ((rows.length > 0 && rows[0].id !== b.reservation_id) || (b.reservation_id && !rows.length)) {
        throw new HttpError(409, 'Cần chọn đúng phiếu đặt bàn đang giữ chỗ');
      }
      const result = (await tx.query(`
        INSERT INTO table_visits(table_id,reservation_id,guest_count,opened_by) VALUES($1,$2,$3,$4) RETURNING *
      `, [tableId,b.reservation_id,b.guest_count,req.actor.id])).rows[0];
      if (b.reservation_id) await tx.query("UPDATE reservations SET status='SEATED' WHERE id=$1", [b.reservation_id]);
      await tx.query("UPDATE dining_tables SET status='OCCUPIED' WHERE id=$1", [tableId]);
      return result;
    });
    publish('TABLE_UPDATED_EVENT', { id: tableId });
    res.status(201).json(result);
  });
  router.post('/tables/:id/cleaned', front, async (req,res) => {
    const tableId = id.parse(req.params.id);
    await db.transaction(async (tx) => {
      const row = await lockTable(tx, tableId);
      if (row.status !== 'CLEANING') throw new HttpError(409, 'Bàn chưa ở trạng thái chờ dọn');
      const { rows } = await tx.query(`
        SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id
        WHERE o.visit_id=(SELECT MAX(id) FROM table_visits WHERE table_id=$1)
          AND i.status IN ('QUEUED','COOKING','DONE') LIMIT 1
      `, [tableId]);
      if (rows.length) throw new HttpError(409, 'Còn món chưa phục vụ trong lượt này');
      await tx.query("UPDATE dining_tables SET status='AVAILABLE' WHERE id=$1", [tableId]);
    });
    publish('TABLE_UPDATED_EVENT', { id: tableId });
    res.sendStatus(204);
  });
  router.post('/visits/:id/release', front, async (req,res) => {
    const visitId = id.parse(req.params.id);
    const b = z.object({ reason: text(500), discard_drafts: z.boolean().default(false) }).parse(req.body);
    const result = await db.transaction(async (tx) => {
      const context = requireRow((await tx.query('SELECT table_id FROM table_visits WHERE id=$1', [visitId])).rows[0], 'Không tìm thấy lượt phục vụ');
      // Match checkout: table -> visit -> items. Order creation/sending also locks
      // the visit, so a release cannot race past a newly submitted dish.
      const table = await lockTable(tx, context.table_id);
      const visit = await lockVisit(tx, visitId);
      if (visit.closed_at) {
        if (visit.released_by) return { visit, changed: false };
        throw new HttpError(409, 'Lượt đã thanh toán. Hãy dùng thao tác Đã dọn xong');
      }
      if (table.status !== 'OCCUPIED') throw new HttpError(409, 'Bàn không còn ở trạng thái đang phục vụ. Hãy tải lại');
      const { rows } = await tx.query<{ status: string }>(`
        SELECT i.status FROM order_items i JOIN orders o ON o.id=i.order_id
        WHERE o.visit_id=$1 ORDER BY i.id FOR UPDATE OF i
      `, [visitId]);
      if (rows.some((item) => !['DRAFT','CANCELLED'].includes(item.status))) {
        throw new HttpError(409, 'Còn món chưa hủy trong lượt. Chỉ trả bàn khi chưa có món hoặc tất cả món đã hủy');
      }
      if (rows.some((item) => item.status === 'DRAFT') && !b.discard_drafts) {
        throw new HttpError(409, 'Còn món nháp. Cần xác nhận bỏ toàn bộ món nháp trước khi trả bàn');
      }
      await tx.query(`
        UPDATE order_items SET status='CANCELLED',cancel_reason=$2,version=version+1,updated_at=now()
        WHERE order_id IN (SELECT id FROM orders WHERE visit_id=$1) AND status='DRAFT'
      `, [visitId, `Bỏ món nháp khi trả bàn: ${b.reason}`]);
      const saved = (await tx.query(`
        UPDATE table_visits SET closed_at=now(),released_by=$2,release_reason=$3 WHERE id=$1 RETURNING *
      `, [visitId, req.actor.id, b.reason])).rows[0];
      await tx.query("UPDATE dining_tables SET status='AVAILABLE' WHERE id=$1", [visit.table_id]);
      return { visit: saved, changed: true };
    });
    if (result.changed) publish('TABLE_UPDATED_EVENT', { id: result.visit.table_id });
    const { id: releasedId, table_id, closed_at, released_by, release_reason } = result.visit;
    res.json({ visit_id: releasedId, table_id, closed_at, released_by, release_reason });
  });
  return router;
}
