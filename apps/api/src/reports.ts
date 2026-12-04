import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Database } from './db.js';
import { HttpError } from './http.js';

function parsePeriod(query: unknown) {
  const b = z.object({
    from: z.iso.date(),
    to: z.iso.date(),
    group: z.enum(['day', 'week', 'month']).default('day'),
  }).parse(query);
  const days = (Date.parse(b.to) - Date.parse(b.from)) / 86_400_000;
  if (days < 1 || days > 365) throw new HttpError(400, 'Chọn kỳ từ 1 đến 365 ngày');
  return b;
}

export function reportRoutes(db: Database) {
  const router = Router();
  router.get('/reports/revenue', permit('MANAGER'), async (req,res) => {
    const b = parsePeriod(req.query);
    const { rows } = await db.query(`
      WITH period AS (
        SELECT $1::date AS day_from,$2::date AS day_to
      ), paid AS (
        SELECT i.* FROM invoices i,period p
        WHERE i.status='PAID' AND i.paid_at>=p.day_from::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
          AND i.paid_at<p.day_to::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      ), series AS (
        SELECT date_trunc($3,paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS period,
          sum(total_amount)::text AS revenue,count(*)::int AS invoices
        FROM paid GROUP BY 1 ORDER BY 1
      ), top_items AS (
        SELECT oi.menu_item_id, MAX(ii.item_name) AS item_name, sum(ii.quantity)::text AS quantity
        FROM invoice_items ii JOIN paid i ON i.id=ii.invoice_id JOIN order_items oi ON oi.id=ii.order_item_id
        GROUP BY oi.menu_item_id ORDER BY sum(ii.quantity) DESC,oi.menu_item_id LIMIT 10
      )
      SELECT COALESCE((SELECT sum(total_amount) FROM paid),0)::text AS revenue,
        (SELECT count(*)::int FROM paid) AS invoices,
        COALESCE((SELECT sum(v.guest_count) FROM paid i JOIN table_visits v ON v.id=i.visit_id),0)::text AS guests,
        (SELECT count(*)::int FROM dining_tables WHERE status='OCCUPIED') AS occupied_tables,
        COALESCE((SELECT jsonb_agg(to_jsonb(series) ORDER BY period) FROM series),'[]') AS series,
        COALESCE((SELECT jsonb_agg(to_jsonb(top_items) ORDER BY quantity::numeric DESC,menu_item_id) FROM top_items),'[]') AS top_items
    `, [b.from,b.to,b.group]);
    res.json(rows[0]);
  });
  router.get('/reports/peak-hours', permit('MANAGER'), async (req, res) => {
    const b = parsePeriod(req.query);
    const { rows } = await db.query<{ hour: number; visits: number }>(`
      WITH period AS (
        SELECT $1::date AS day_from, $2::date AS day_to
      ), counts AS (
        SELECT EXTRACT(HOUR FROM v.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
          count(*)::int AS visits
        FROM table_visits v, period p
        WHERE v.opened_at >= p.day_from::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
          AND v.opened_at < p.day_to::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
        GROUP BY 1
      )
      SELECT h.hour::int AS hour, COALESCE(c.visits, 0)::int AS visits
      FROM generate_series(0, 23) AS h(hour)
      LEFT JOIN counts c ON c.hour = h.hour
      ORDER BY h.hour
    `, [b.from, b.to]);
    res.json({
      from: b.from,
      to: b.to,
      timezone: 'Asia/Ho_Chi_Minh',
      unit: 'lượt phục vụ',
      hours: rows,
    });
  });
  return router;
}
