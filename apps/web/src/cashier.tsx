import { useRef,useState } from 'react';
import { currency,dateTime,request,useData } from './api';
import type { Invoice,InvoiceAmounts,Quote,Table } from './types';
import { Feedback,Field,formValues,Grid,Panel,useAction,type ScreenProps } from './ui';

const paymentLabels: Record<string,string> = { CASH:'Tiền mặt',QR:'Chuyển khoản QR',CARD:'Thẻ' };

export function Cashier({ refresh,reload }: ScreenProps) {
  const tables = useData<Table[]>('/tables',refresh);
  const [visit,setVisit] = useState('');
  const [invoice,setInvoice] = useState<Invoice | null>(null);
  return <div className="cashier-screen">
    <Feedback error={tables?.error}/>
    <Panel title="Thanh toán theo bàn">
      <Field label="Bàn đang phục vụ"><select value={visit} onChange={(e) => {setVisit(e.target.value);setInvoice(null);}}>
        <option value="">Chọn bàn</option>
        {tables?.value?.filter((t) => t.status==='OCCUPIED' && t.visit_id).map((table) =>
          <option value={table.visit_id!} key={table.id}>{table.table_number}</option>)}
      </select></Field>
    </Panel>
    {visit && <Checkout key={visit} visit={visit} reload={reload} onPaid={(result) => {setInvoice(result);setVisit('');}}/>}
    {invoice && <InvoiceReceipt invoice={invoice}/>}
    <InvoiceHistory refresh={refresh} reload={reload} open={(result) => {setInvoice(result);setVisit('');}}/>
  </div>;
}

function InvoiceReceipt({ invoice }: { invoice: Invoice }) {
  return <section className="panel invoice-receipt" aria-labelledby="invoice-receipt-title">
    <header className="invoice-receipt-header">
      <h2 id="invoice-receipt-title">Hóa đơn {invoice.code}</h2>
      <p>Bàn {invoice.table_number} · Đã thanh toán</p>
      <p>Thời gian: <time dateTime={invoice.paid_at}>{dateTime(invoice.paid_at)}</time></p>
      <p>Phương thức: {paymentLabels[invoice.payment_method]}</p>
    </header>
    <Bill data={invoice}/>
    {invoice.cash_received !== null && <div className="invoice-cash">
      <p>Tiền khách đưa · {currency(invoice.cash_received)}</p>
      <p>Tiền thối lại · {currency(BigInt(invoice.cash_received)-BigInt(invoice.total_amount))}</p>
    </div>}
    <div className="invoice-print-actions">
      <button type="button" onClick={() => window.print()}>In hóa đơn</button>
    </div>
  </section>;
}

function Bill({ data }: { data:InvoiceAmounts }) {
  return <>
    <Grid columns={['Món','Số lượng','Đơn giá','Thành tiền']} rows={data.items.map((item) =>
      [item.item_name,item.quantity,currency(item.unit_price),currency(BigInt(item.quantity)*BigInt(item.unit_price))])}/>
    <dl className="totals"><div><dt>Tiền món</dt><dd>{currency(data.subtotal)}</dd></div>
      <div><dt>Giảm giá</dt><dd>{currency(data.discount_amount)}</dd></div>
      <div><dt>Tổng thanh toán</dt><dd>{currency(data.total_amount)}</dd></div></dl>
  </>;
}

function Checkout({visit,reload,onPaid}: {visit:string;reload:()=>void;onPaid:(invoice:Invoice)=>void}) {
  const action=useAction(reload);
  const [preview,setPreview]=useState<{ quote:Quote; discounts:object } | null>(null);
  const [method,setMethod]=useState('CASH');
  const confirmation=useRef<{ key:string; id:string } | null>(null);
  return <Panel title="Chi tiết thanh toán">
    <Feedback error={action.error} message={action.message}/>
    <form className="fields" onChange={() => setPreview(null)} onSubmit={(e) => {
      e.preventDefault();const b=formValues(e.currentTarget);
      const discounts={ voucher:b.voucher || undefined,discount_amount:b.discount_amount || undefined };
      void action.run(async () => {
        const quote=await request<Quote>(`/visits/${visit}/invoice-preview`,discounts);
        setPreview({ quote,discounts });
      },'Đã cập nhật tiền thanh toán');
    }}>
      <Field label="Mã giảm giá"><input name="voucher" maxLength={32}/></Field>
      <Field label="Hoặc số tiền giảm (VNĐ)"><input name="discount_amount" inputMode="numeric" pattern="[0-9]+" maxLength={18}/></Field>
      <button className="secondary" disabled={action.busy}>Xem tiền thanh toán</button>
    </form>
    {preview && <>
      <h3>Bàn {preview.quote.table_number}</h3><Bill data={preview.quote}/>
      <form className="fields" onSubmit={(e) => {
        e.preventDefault();const b=formValues(e.currentTarget);
        const payload = { ...preview.discounts,quote_key:preview.quote.quote_key,payment_method:method,
          cash_received:method==='CASH' ? b.cash_received : undefined,confirm_pending:b.confirm_pending==='on' };
        const key = JSON.stringify(payload);
        if (confirmation.current?.key!==key) confirmation.current={ key,id:crypto.randomUUID() };
        const requestId = confirmation.current.id;
        void action.run(async () => {
          onPaid(await request<Invoice>(`/visits/${visit}/checkout`,{ ...payload,request_id:requestId }));
        },'Đã thanh toán');
      }}>
        <Field label="Phương thức"><select value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="CASH">Tiền mặt</option><option value="QR">Chuyển khoản QR</option><option value="CARD">Thẻ</option>
        </select></Field>
        {method==='CASH' && <Field label="Tiền khách đưa (VNĐ)"><input name="cash_received" inputMode="numeric" pattern="[0-9]+" maxLength={18} required/></Field>}
        {preview.quote.pending && <label className="check"><input name="confirm_pending" type="checkbox" required/> Xác nhận thanh toán dù còn món đang chế biến</label>}
        <button disabled={action.busy}>Xác nhận đã nhận tiền</button>
      </form>
    </>}
  </Panel>;
}

function InvoiceHistory({refresh,reload,open}: ScreenProps & {open:(invoice:Invoice)=>void}) {
  const [code,setCode]=useState('');
  const history=useData<Invoice[]>(`/invoices?code=${encodeURIComponent(code)}`,refresh);
  const action=useAction(reload);
  return <Panel title="Hóa đơn đã thanh toán">
    <Feedback error={history?.error ?? action.error}/>
    <form className="fields" onSubmit={(e)=>{e.preventDefault();setCode(formValues(e.currentTarget).code.trim());}}>
      <Field label="Mã hóa đơn"><input name="code" maxLength={32}/></Field><button className="secondary">Tra cứu</button>
    </form>
    <Grid columns={['Mã','Bàn','Thanh toán','Tổng tiền','']} rows={(history?.value ?? []).map((invoice) => [
      invoice.code,invoice.table_number,dateTime(invoice.paid_at),currency(invoice.total_amount),
      <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
        open(await request<Invoice>(`/invoices/${invoice.id}`));
      })}>Xem hóa đơn</button>,
    ])}/>
  </Panel>;
}
