import { useEffect, useRef, useState } from 'react';
import { ApiError, currency, dateTime, request, useData } from './api';
import type { Invoice, OrderItem, Quote, Table } from './types';
import { Bill, InvoiceReceipt } from './receipt';
import { DataState, Feedback, Field, FilterChips, formValues, Grid, Panel, useAction, type ScreenProps } from './ui';

export function Cashier({refresh,reload}: ScreenProps) {
  const tables=useData<Table[]>('/tables',refresh);
  const [term,setTerm]=useState('');
  const [visit,setVisit]=useState('');
  const [invoice,setInvoice]=useState<Invoice | null>(null);
  const [tab,setTab]=useState('payment');
  const occupied=(tables?.value ?? []).filter((table)=>table.status==='OCCUPIED' && table.visit_id);
  const visible=occupied.filter((table)=>table.table_number.toLocaleLowerCase('vi').includes(term.toLocaleLowerCase('vi')));
  return <>
    <FilterChips label="Điều hướng Thu ngân" value={tab} change={setTab} items={[
      {value:'payment',label:'Thanh toán'},{value:'history',label:'Tra cứu hóa đơn'},
    ]}/>
    <div className="pos-layout" hidden={tab!=='payment'}>
      <Panel title="Bàn đang phục vụ" className="pos-table-panel" description="Chọn bàn để xem và thanh toán hóa đơn.">
        <Field label="Tìm số bàn"><input type="search" value={term} onChange={(e)=>setTerm(e.target.value)} placeholder="Nhập số bàn…"/></Field>
        <DataState source={tables} empty={!visible.length} emptyMessage="Không có bàn đang phục vụ phù hợp." retry={reload}/>
        <div className="pos-tables">{visible.map((table)=><button type="button" key={table.id} className="pos-table"
          aria-pressed={visit===table.visit_id} onClick={()=>{setVisit(table.visit_id!);setInvoice(null);}}>
          <span className="pos-table-symbol" aria-hidden="true">▦</span><span><strong>Bàn {table.table_number}</strong><small>Đang phục vụ · {table.capacity} chỗ</small>
            <TableAmount visit={table.visit_id!} refresh={refresh}/></span><span aria-hidden="true">›</span>
        </button>)}</div>
        <small className="pos-table-count">{occupied.length} bàn đang phục vụ</small>
      </Panel>
      <div className="pos-detail">
        {visit ? <Checkout key={visit} visit={visit} refresh={refresh} reload={reload} onPaid={(result)=>{setInvoice(result);setVisit('');}}/>
          : invoice ? <InvoiceReceipt invoice={invoice}/>
          : <Panel title="Hóa đơn thanh toán"><div className="pos-empty"><span aria-hidden="true">▤</span><h3>Chọn một bàn để bắt đầu</h3>
            <p>Số tiền được lấy từ hệ thống ở bước xem trước thanh toán.</p></div></Panel>}
      </div>
    </div>
    <div hidden={tab!=='history'}><InvoiceHistory refresh={refresh} reload={reload} open={(result)=>{setInvoice(result);setVisit('');setTab('payment');}}/></div>
  </>;
}

function TableAmount({visit,refresh}: {visit:string;refresh:number}) {
  const data=useData<OrderItem[]>(`/visits/${visit}/order-items`,refresh);
  if(data?.error)return <small>Chưa tải được tiền món</small>;
  if(!data?.value)return <small>Đang tải tiền món…</small>;
  const amount=data.value.filter((item)=>!['DRAFT','CANCELLED'].includes(item.status))
    .reduce((sum,item)=>sum+BigInt(item.quantity)*BigInt(item.unit_price),0n);
  return <small className="pos-table-amount">Tiền món: {currency(amount)} · chưa giảm</small>;
}

function Checkout({visit,refresh,reload,onPaid}: ScreenProps & {visit:string;onPaid:(invoice:Invoice)=>void}) {
  const action=useAction(()=>{});
  const [preview,setPreview]=useState<{quote:Quote;discounts:object} | null>(null);
  const [voucher,setVoucher]=useState('');
  const [discountAmount,setDiscountAmount]=useState('');
  const [method,setMethod]=useState('CASH');
  const [cashReceived,setCashReceived]=useState('');
  const [notice,setNotice]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const revision=useRef(0);
  const previousRefresh=useRef(refresh);
  const confirming=useRef(false);
  const confirmation=useRef<{key:string;id:string;payload:object} | null>(null);
  useEffect(()=>{
    if (previousRefresh.current===refresh) return;
    previousRefresh.current=refresh;
    if (confirming.current) return;
    revision.current++;
    setPreview(null);
    setNotice('Dữ liệu vừa được cập nhật. Hãy xem lại tiền thanh toán trước khi xác nhận.');
  },[refresh]);
  function invalidate() {revision.current++;setPreview(null);setNotice('Hãy xem lại tiền thanh toán sau khi thay đổi giảm giá.');}
  const change=preview && /^\d+$/.test(cashReceived) ? BigInt(cashReceived)-BigInt(preview.quote.total_amount) : null;
  return <Panel title="Chi tiết thanh toán" className="checkout-panel">
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    {notice && <p className="notice" role="status">{notice}</p>}
    <form className="fields checkout-discounts" aria-busy={action.busy} onSubmit={(e)=>{
      e.preventDefault();const discounts={voucher:voucher || undefined,discount_amount:discountAmount || undefined};
      const requestedRevision=revision.current;
      void action.run(async()=>{
        const quote=await request<Quote>(`/visits/${visit}/invoice-preview`,discounts);
        if (requestedRevision!==revision.current) throw new Error('Thông tin đã thay đổi trong lúc tải báo giá. Vui lòng xem lại tiền thanh toán.');
        setPreview({quote,discounts});setNotice('');
      },'Đã cập nhật tiền thanh toán');
    }}>
      <Field label="Mã giảm giá"><input value={voucher} maxLength={32} disabled={action.busy || uncertain} onChange={(e)=>{setVoucher(e.target.value);setDiscountAmount('');invalidate();}}/></Field>
      <Field label="Hoặc số tiền giảm (VNĐ)"><input value={discountAmount} inputMode="numeric" pattern="[0-9]+" maxLength={18} disabled={action.busy || uncertain}
        onChange={(e)=>{setDiscountAmount(e.target.value);setVoucher('');invalidate();}}/></Field>
      <button type="submit" className="secondary" disabled={action.busy || uncertain}>{action.busy ? 'Đang tải…' : 'Xem tiền thanh toán'}</button>
    </form>
    {!preview && <p className="empty">Xem trước để nhận danh sách món và tổng tiền hiện tại.</p>}
    {preview && <>
      <div className="section-title"><h3>Bàn {preview.quote.table_number}</h3><span className="tag">Chưa thanh toán</span></div>
      <Bill data={preview.quote}/>
      <form className="checkout-confirmation" aria-busy={action.busy} onSubmit={(e)=>{
        e.preventDefault();const body=formValues(e.currentTarget);
        const payload={...preview.discounts,quote_key:preview.quote.quote_key,payment_method:method,
          cash_received:method==='CASH' ? cashReceived : undefined,confirm_pending:body.confirm_pending==='on'};
        const key=JSON.stringify(payload);
        if (!uncertain && confirmation.current?.key!==key) confirmation.current={key,id:crypto.randomUUID(),payload};
        const confirmedPayload=confirmation.current!.payload;
        const requestId=confirmation.current!.id;
        void action.run(async()=>{
          confirming.current=true;
          try {
            const result=await request<Invoice>(`/visits/${visit}/checkout`,{...confirmedPayload,request_id:requestId});
            confirming.current=false;setUncertain(false);
            onPaid(result);reload();
          } catch (error) {
            // Keep the same quote/request_id for retry after an uncertain network result.
            if (error instanceof ApiError && error.status<500) {
              confirming.current=false;setUncertain(false);
              revision.current++;setPreview(null);setNotice('Chưa xác nhận thanh toán. Hãy xem lại tiền thanh toán và kiểm tra thông tin.');
            } else {
              setUncertain(true);
              setNotice('Chưa xác định được kết quả thanh toán. Bấm Thử xác nhận lại để tra lại cùng giao dịch, hoặc tra cứu hóa đơn đã lưu.');
            }
            throw error;
          }
        },'Đã thanh toán');
      }}>
        <div className="fields"><Field label="Phương thức"><select value={method} disabled={action.busy || uncertain} onChange={(e)=>setMethod(e.target.value)}>
          <option value="CASH">Tiền mặt</option><option value="QR">Chuyển khoản QR</option><option value="CARD">Thẻ</option>
        </select></Field>
        {method==='CASH' && <Field label="Tiền khách đưa (VNĐ)"><input value={cashReceived} inputMode="numeric" pattern="[0-9]+" maxLength={18} required disabled={action.busy || uncertain}
          onChange={(e)=>setCashReceived(e.target.value)}/></Field>}</div>
        {method==='CASH' && <p className={`cash-change ${change!==null && change<0n ? 'insufficient' : ''}`}>
          {change===null ? 'Nhập số tiền khách đưa để tính tiền thối lại.' : change<0n ? `Còn thiếu ${currency(-change)}` : `Tiền thối lại: ${currency(change)}`}
        </p>}
        {preview.quote.pending && <label className="check"><input name="confirm_pending" type="checkbox" required disabled={action.busy || uncertain}/> Xác nhận thanh toán dù còn món đang chế biến</label>}
        <button type="submit" className="checkout-submit" disabled={action.busy || (method==='CASH' && (change===null || change<0n))}>
          {action.busy ? 'Đang xác nhận…' : uncertain ? 'Thử xác nhận lại' : 'Xác nhận đã nhận tiền'}</button>
      </form>
    </>}
  </Panel>;
}

function InvoiceHistory({refresh,reload,open}: ScreenProps & {open:(invoice:Invoice)=>void}) {
  const [code,setCode]=useState('');
  const history=useData<Invoice[]>(`/invoices?code=${encodeURIComponent(code)}`,refresh);
  const action=useAction(reload);
  return <Panel title="Hóa đơn đã thanh toán" description="Tra cứu và mở lại hóa đơn đã lưu.">
    <Feedback busy={action.busy} error={action.error}/>
    <form className="fields" onSubmit={(e)=>{e.preventDefault();setCode(formValues(e.currentTarget).code.trim());}}>
      <Field label="Mã hóa đơn"><input name="code" maxLength={32}/></Field><button className="secondary">Tra cứu</button>
    </form>
    <Grid source={history} columns={['Mã','Bàn','Thanh toán','Tổng tiền','']} rows={(history?.value ?? []).map((invoice)=>[
      invoice.code,invoice.table_number,dateTime(invoice.paid_at),currency(invoice.total_amount),
      <button type="button" className="secondary" disabled={action.busy} onClick={()=>void action.run(async()=>{
        open(await request<Invoice>(`/invoices/${invoice.id}`));
      })}>Xem hóa đơn</button>,
    ])}/>
  </Panel>;
}
