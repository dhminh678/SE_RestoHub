import { createHash } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Publish } from './catalog.js';
import type { Connection, Database } from './db.js';
import { HttpError, id, makeCode, requireRow, text, timestamp, totalMoney } from './http.js';
import { lockTable, lockVisit } from './tables.js';

const discount = z.object({ voucher: text(32).optional(), discount_amount: totalMoney.optional() })
  .refine((value) => !(value.voucher && value.discount_amount), 'Chỉ áp dụng một loại giảm giá');
const payment = z.object({
  voucher: text(32).optional(), discount_amount: totalMoney.optional(),
  quote_key: z.string().regex(/^[a-f0-9]{64}$/),
  request_id: z.uuid(),
  payment_method: z.enum(['CASH','QR','CARD']),
  cash_received: totalMoney.optional(),
  confirm_pending: z.boolean().default(false),
});

async function quote(tx: Connection, visitId: string, b: z.infer<typeof discount>, tableNumber: string) {
  const { rows } = await tx.query<{
    id: string; item_name: string; quantity: number; unit_price: string; status: string;
  }>(`
    SELECT i.id,i.item_name,i.quantity,i.unit_price,i.status
    FROM order_items i JOIN orders o ON o.id=i.order_id
    WHERE o.visit_id=$1 AND i.status<>'CANCELLED' ORDER BY i.id
  `, [visitId]);
  if (rows.some((line) => line.status === 'DRAFT')) throw new HttpError(409, 'Còn món nháp. Hãy gửi hoặc bỏ món nháp trước');
  if (!rows.length) throw new HttpError(409, 'Lượt chưa có món để tính tiền');
  const pending = rows.some((line) => ['QUEUED','COOKING'].includes(line.status));
  const subtotal = rows.reduce((sum, line) => sum + BigInt(line.quantity) * BigInt(line.unit_price), 0n);
  if (subtotal >= 10n ** 18n) throw new HttpError(400, 'Số tiền vượt giới hạn hóa đơn');
  let reduction = BigInt(b.discount_amount ?? '0');
  let voucher: { id: string; code: string } | undefined;
  if (b.voucher) {
    const row = (await tx.query<{
      id: string;
      code: string;
      is_active: boolean;
      not_started: boolean;
      expired: boolean;
      min_subtotal: string;
      discount: string;
    }>(`
      SELECT id,code,is_active,now()<valid_from AS not_started,now()>=valid_until AS expired,min_subtotal,
        LEAST($2::numeric,CASE WHEN discount_type='FIXED' THEN discount_value
          ELSE round($2::numeric * discount_value / 100) END)::numeric(18,0) AS discount
      FROM vouchers WHERE code=$1
    `, [b.voucher.toUpperCase(), subtotal.toString()])).rows[0];
    if (!row) throw new HttpError(400, 'Mã giảm giá không tồn tại');
    if (!row.is_active) throw new HttpError(400, 'Mã giảm giá đã bị vô hiệu hóa');
    if (row.not_started) throw new HttpError(400, 'Mã giảm giá chưa đến thời gian áp dụng');
    if (row.expired) throw new HttpError(400, 'Mã giảm giá đã hết hạn');
    if (subtotal < BigInt(row.min_subtotal)) throw new HttpError(400, 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá');
    voucher = { id: row.id, code: row.code };
    reduction = BigInt(row.discount);
  }
  if (reduction > subtotal) throw new HttpError(400, 'Giảm giá vượt tổng tiền món');
  const result = { table_number: tableNumber, items: rows, subtotal: String(subtotal),
    discount_amount: String(reduction), total_amount: String(subtotal - reduction), voucher_id: voucher?.id,
    voucher_code: voucher?.code, pending };
  const quote_key = createHash('sha256').update(JSON.stringify({ visitId, ...result })).digest('hex');
  return { ...result, quote_key };
}

async function getInvoice(tx: Connection, invoiceId: string) {
  const invoice = requireRow((await tx.query(`
    SELECT id,code,visit_id,table_number,subtotal,discount_amount,total_amount,payment_method,
      cash_received,paid_at,paid_by,voucher_code,status FROM invoices WHERE id=$1
  `, [invoiceId])).rows[0]);
  const { rows } = await tx.query('SELECT item_name,quantity,unit_price FROM invoice_items WHERE invoice_id=$1 ORDER BY id', [invoiceId]);
  return { ...invoice, items: rows };
}

export function checkoutRoutes(db: Database, publish: Publish) {
  const router = Router();
  const cashier = permit('CASHIER');
  router.post('/visits/:id/invoice-preview', cashier, async (req,res) => {
    const visitId = id.parse(req.params.id);
    const b = discount.parse(req.body ?? {});
    const result = await db.transaction(async (tx) => {
      const visit = await lockVisit(tx,visitId);
      if (visit.closed_at) throw new HttpError(409,'Lượt phục vụ đã kết thúc');
      const table = (await tx.query('SELECT table_number FROM dining_tables WHERE id=$1', [visit.table_id])).rows[0];
      return quote(tx,visitId,b,table.table_number);
    });
    res.json(result);
  });
  router.post('/visits/:id/checkout', cashier, async (req,res) => {
    const visitId = id.parse(req.params.id);
    const b = payment.parse(req.body);
    discount.parse(b);
    if ((b.payment_method === 'CASH') !== (b.cash_received !== undefined)) {
      throw new HttpError(400,'Chỉ nhập tiền khách đưa khi thanh toán tiền mặt');
    }
    const result = await db.transaction(async (tx) => {
      const context = requireRow((await tx.query('SELECT table_id FROM table_visits WHERE id=$1',[visitId])).rows[0]);
      const table = await lockTable(tx,context.table_id);
      const visit = await lockVisit(tx,visitId);
      const old = (await tx.query('SELECT * FROM invoices WHERE visit_id=$1',[visitId])).rows[0];
      if (old) {
        if (old.checkout_request_id !== b.request_id || old.paid_by !== req.actor.id
          || old.quote_key !== b.quote_key || old.payment_method !== b.payment_method
          || old.cash_received !== (b.cash_received === undefined ? null : String(BigInt(b.cash_received)))) {
          throw new HttpError(409,'Lượt đã được thanh toán');
        }
        return { invoice: await getInvoice(tx,old.id), created: false, tableId: table.id };
      }
      if (visit.closed_at || table.status !== 'OCCUPIED') throw new HttpError(409,'Bàn chưa thể thanh toán');
      const current = await quote(tx,visitId,b,table.table_number);
      if (b.quote_key !== current.quote_key) throw new HttpError(409,'Hóa đơn đã thay đổi. Vui lòng xem lại');
      if (current.pending && !b.confirm_pending) throw new HttpError(409,'Còn món đang chờ chế biến. Cần xác nhận');
      if (b.cash_received !== undefined && BigInt(b.cash_received) < BigInt(current.total_amount)) {
        throw new HttpError(400,'Tiền khách đưa chưa đủ');
      }
      const saved = (await tx.query(`
        INSERT INTO invoices(code,visit_id,table_number,voucher_id,voucher_code,subtotal,discount_amount,
          payment_method,cash_received,paid_by,checkout_request_id,quote_key)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,paid_at
      `, [makeCode('HD'),visitId,table.table_number,current.voucher_id,current.voucher_code,current.subtotal,current.discount_amount,
        b.payment_method,b.cash_received,req.actor.id,b.request_id,b.quote_key])).rows[0];
      await tx.query(`
        INSERT INTO invoice_items(invoice_id,order_item_id,item_name,quantity,unit_price)
        SELECT $2,i.id,i.item_name,i.quantity,i.unit_price FROM order_items i JOIN orders o ON o.id=i.order_id
        WHERE o.visit_id=$1 AND i.status NOT IN ('DRAFT','CANCELLED')
      `, [visitId,saved.id]);
      await tx.query('UPDATE table_visits SET closed_at=$2 WHERE id=$1',[visitId,saved.paid_at]);
      await tx.query("UPDATE dining_tables SET status='CLEANING' WHERE id=$1",[table.id]);
      return { invoice: await getInvoice(tx,saved.id), created: true, tableId: table.id };
    });
    if (result.created) publish('TABLE_UPDATED_EVENT', { id: result.tableId });
    res.status(result.created ? 201 : 200).json(result.invoice);
  });
  router.get('/invoices', permit('CASHIER','MANAGER'), async (req,res) => {
    const code = z.string().trim().max(32).parse(req.query.code ?? '');
    res.json((await db.query(`
      SELECT id,code,table_number,total_amount,payment_method,paid_at FROM invoices
      WHERE $1='' OR code=$1 ORDER BY paid_at DESC,id DESC LIMIT 100
    `, [code.toUpperCase()])).rows);
  });
  router.get('/invoices/:id', permit('CASHIER','MANAGER'), async (req,res) => {
    res.json(await getInvoice(db,id.parse(req.params.id)));
  });
  router.get('/vouchers', permit('MANAGER'), async (_req,res) => {
    const { rows } = await db.query(`
      SELECT id,code,discount_type,discount_value,min_subtotal,valid_from,valid_until,is_active
      FROM vouchers ORDER BY id DESC
    `);
    res.json(rows);
  });
  router.post('/vouchers', permit('MANAGER'), async (req,res) => {
    const b = z.object({ code: text(32), discount_type: z.enum(['FIXED','PERCENT']),
      discount_value: z.string().regex(/^\d{1,14}(\.\d{1,2})?$/), min_subtotal: totalMoney.default('0'),
      valid_from: timestamp, valid_until: timestamp }).parse(req.body);
    const { rows } = await db.query(`
      INSERT INTO vouchers(code,discount_type,discount_value,min_subtotal,valid_from,valid_until)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING *
    `, [b.code.toUpperCase(),b.discount_type,b.discount_value,b.min_subtotal,b.valid_from,b.valid_until]);
    res.status(201).json(rows[0]);
  });
  return router;
}
