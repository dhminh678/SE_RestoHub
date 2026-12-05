import type { ReactNode } from 'react';
import { currency, dateTime } from './api';
import type { Invoice, InvoiceAmounts } from './types';
import { Grid } from './ui';

export function Bill({data,children,provisional=false,unavailable=false}: {data:InvoiceAmounts;children?:ReactNode;provisional?:boolean;unavailable?:boolean}) {
  return <div className="bill">
    {!unavailable && <Grid columns={['Món','Số lượng','Đơn giá','Thành tiền']} rows={data.items.map((item)=>[
      item.item_name,item.quantity,currency(item.unit_price),currency(BigInt(item.quantity)*BigInt(item.unit_price)),
    ])}/>}
    <div className="bill-summary">{children}<dl className="totals"><div><dt>Tiền món</dt><dd>{unavailable ? '—' : currency(data.subtotal)}</dd></div>
      <div><dt>Giảm giá</dt><dd>{unavailable ? '—' : `−${currency(data.discount_amount)}`}</dd></div>
      <div><dt>{provisional ? 'Tạm tính chưa giảm' : 'Tổng thanh toán'}</dt><dd>{unavailable ? '—' : currency(data.total_amount)}</dd></div></dl></div>
  </div>;
}

export function InvoiceReceipt({invoice}: {invoice:Invoice}) {
  return <section className="panel printable invoice-receipt" aria-label="Hóa đơn đã thanh toán">
    <div className="panel-heading invoice-receipt-header"><div><small>HÓA ĐƠN ĐÃ THANH TOÁN</small><h2>{invoice.code}</h2></div>
      <span className="tag available">Đã thanh toán</span></div>
    <p>Bàn {invoice.table_number} · {dateTime(invoice.paid_at)}</p>
    <p>{({CASH:'Tiền mặt',QR:'Chuyển khoản QR',CARD:'Thẻ'} as Record<string,string>)[invoice.payment_method]}</p>
    {invoice.voucher_code && <p className="invoice-voucher">Mã giảm giá: {invoice.voucher_code}</p>}
    <Bill data={invoice}/>
    {invoice.cash_received!==null && <p className="invoice-cash">Tiền khách đưa: {currency(invoice.cash_received)} · Tiền thối lại: {currency(BigInt(invoice.cash_received)-BigInt(invoice.total_amount))}</p>}
    <button type="button" className="no-print" onClick={()=>window.print()}>In hóa đơn</button>
  </section>;
}
