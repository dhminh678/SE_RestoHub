import { useEffect, useRef, useState } from 'react';
import { ApiError, currency, dateTime, request, useData } from './api';
import type { Invoice, OrderItem, Quote, Table } from './types';
import { Icon } from './icons';
import { Bill, InvoiceReceipt } from './receipt';
import { DataState, Feedback, Field, FilterChips, formValues, Grid, HeaderActions, Panel, useAction, type ScreenProps } from './ui';

type PendingConfirmation = {
  key: string;
  id: string;
  payload: {
    voucher?: string;
    discount_amount?: string;
    quote_key: string;
    payment_method: string;
    cash_received?: string;
    confirm_pending: boolean;
  };
};

type UncertainCheckout = {
  tableNumber: string;
  capacity: number;
  preview: { quote: Quote; discounts: { voucher?: string; discount_amount?: string } };
  voucher: string;
  discountAmount: string;
  method: string;
  cashReceived: string;
  confirmPending: boolean;
  notice: string;
  confirmation: PendingConfirmation;
};

export function Cashier({refresh,reload}: ScreenProps) {
  const tables=useData<Table[]>('/tables',refresh);
  const [term,setTerm]=useState('');
  const [visit,setVisit]=useState('');
  const [invoice,setInvoice]=useState<Invoice | null>(null);
  const [tab,setTab]=useState('payment');
  const [checkoutBusy,setCheckoutBusy]=useState(false);
  const [uncertainByVisit,setUncertainByVisit]=useState<Record<string,UncertainCheckout>>({});
  const visitRef=useRef('');
  function selectVisit(nextVisit:string) {visitRef.current=nextVisit;setVisit(nextVisit);}
  function updateUncertain(targetVisit:string,next:UncertainCheckout | null) {
    setUncertainByVisit((current)=>{
      if (!next) {
        if (!(targetVisit in current)) return current;
        const rest={...current};delete rest[targetVisit];return rest;
      }
      return {...current,[targetVisit]:next};
    });
  }
  const occupied=(tables?.value ?? []).filter((table)=>table.status==='OCCUPIED' && table.visit_id);
  const occupiedVisits=new Set(occupied.map((table)=>table.visit_id!));
  const tableRows=[
    ...occupied.map((table)=>({
      id:table.id,visit_id:table.visit_id!,table_number:table.table_number,capacity:table.capacity,
      occupied:true,pendingRetry:Boolean(uncertainByVisit[table.visit_id!]),
    })),
    ...Object.entries(uncertainByVisit)
      .filter(([pendingVisit])=>!occupiedVisits.has(pendingVisit))
      .map(([pendingVisit,entry])=>({
        id:`uncertain-${pendingVisit}`,visit_id:pendingVisit,table_number:entry.tableNumber,capacity:entry.capacity,
        occupied:false,pendingRetry:true,
      })),
  ];
  const visible=tableRows.filter((table)=>table.table_number.toLocaleLowerCase('vi').includes(term.toLocaleLowerCase('vi')));
  const selectedTable=tableRows.find((table)=>table.visit_id===visit);
  return <>
    <HeaderActions><FilterChips label="Điều hướng Thu ngân" value={tab} change={setTab} items={[
      {value:'payment',label:'Thanh toán'},{value:'history',label:'Tra cứu hóa đơn'},
    ]}/></HeaderActions>
    <div className="pos-layout" hidden={tab!=='payment'}>
      <Panel title="Bàn đang phục vụ" className="pos-table-panel" description="Chọn bàn để xem và thanh toán hóa đơn.">
        <Field label="Tìm số bàn"><input type="search" value={term} onChange={(e)=>setTerm(e.target.value)} placeholder="Nhập số bàn…"/></Field>
        <DataState source={tables} empty={!visible.length} emptyMessage="Không có bàn đang phục vụ phù hợp." retry={reload}/>
        <div className="pos-tables">{visible.map((table)=><button type="button" key={table.id} className="pos-table"
          disabled={checkoutBusy} aria-pressed={visit===table.visit_id} onClick={()=>{
            if(checkoutBusy)return;
            selectVisit(table.visit_id);setInvoice(null);
          }}>
          <span className="pos-table-symbol" aria-hidden="true"><Icon name="tables"/></span><span><strong>Bàn {table.table_number}</strong>
            <small>{table.pendingRetry ? 'Chờ xác nhận lại giao dịch' : `Đang phục vụ · ${table.capacity} chỗ`}</small>
            {table.occupied ? <TableAmount visit={table.visit_id} refresh={refresh}/>
              : <small className="pos-table-amount">Bấm để thử xác nhận lại</small>}</span><span aria-hidden="true">›</span>
        </button>)}</div>
        <small className="pos-table-count">{occupied.length} bàn đang phục vụ</small>
      </Panel>
      <div className="pos-detail">
        {visit ? <Checkout key={visit} visit={visit} tableNumber={selectedTable?.table_number ?? uncertainByVisit[visit]?.tableNumber ?? ''}
          capacity={selectedTable?.capacity ?? uncertainByVisit[visit]?.capacity ?? 0} pending={uncertainByVisit[visit] ?? null}
          refresh={refresh} reload={reload} onBusyChange={setCheckoutBusy}
          onUncertainChange={(next)=>updateUncertain(visit,next)}
          onPaid={(paidVisit,result)=>{
            updateUncertain(paidVisit,null);
            if(visitRef.current!==paidVisit)return;
            setInvoice(result);selectVisit('');
          }}/>
          : invoice ? <InvoiceReceipt invoice={invoice}/>
          : <Panel title="Hóa đơn thanh toán"><div className="pos-empty"><span aria-hidden="true">▤</span><h3>Chọn một bàn để bắt đầu</h3>
            <p>Số tiền được lấy từ hệ thống ở bước xem trước thanh toán.</p></div></Panel>}
      </div>
    </div>
    <div hidden={tab!=='history'}><InvoiceHistory refresh={refresh} reload={reload} checkoutBusy={checkoutBusy} open={(result)=>{setInvoice(result);selectVisit('');setTab('payment');}}/></div>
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

function Checkout({visit,tableNumber,capacity,pending,refresh,reload,onPaid,onBusyChange,onUncertainChange}: ScreenProps & {
  visit:string;tableNumber:string;capacity:number;pending:UncertainCheckout | null;
  onPaid:(paidVisit:string,invoice:Invoice)=>void;onBusyChange:(busy:boolean)=>void;
  onUncertainChange:(next:UncertainCheckout | null)=>void;
}) {
  const savedItems=useData<OrderItem[]>(`/visits/${visit}/order-items`,refresh);
  const action=useAction(()=>{});
  const [preview,setPreview]=useState<{quote:Quote;discounts:{voucher?:string;discount_amount?:string}} | null>(pending?.preview ?? null);
  const [voucher,setVoucher]=useState(pending?.voucher ?? '');
  const [discountAmount,setDiscountAmount]=useState(pending?.discountAmount ?? '');
  const [method,setMethod]=useState(pending?.method ?? 'CASH');
  const [cashReceived,setCashReceived]=useState(pending?.cashReceived ?? '');
  const [confirmPending,setConfirmPending]=useState(pending?.confirmPending ?? false);
  const [notice,setNotice]=useState(pending?.notice ?? '');
  const [uncertain,setUncertain]=useState(Boolean(pending));
  const revision=useRef(0);
  const previousRefresh=useRef(refresh);
  const confirming=useRef(Boolean(pending));
  const confirmation=useRef<PendingConfirmation | null>(pending?.confirmation ?? null);
  useEffect(()=>{
    if (previousRefresh.current===refresh) return;
    previousRefresh.current=refresh;
    if (confirming.current || uncertain) return;
    revision.current++;
    setPreview(null);
    setConfirmPending(false);
    setNotice('Dữ liệu vừa được cập nhật. Hãy xem lại tiền thanh toán trước khi xác nhận.');
  },[refresh,uncertain]);
  function invalidate() {revision.current++;setPreview(null);setConfirmPending(false);setNotice('Hãy xem lại tiền thanh toán sau khi thay đổi giảm giá.');}
  const change=preview && /^\d+$/.test(cashReceived) ? BigInt(cashReceived)-BigInt(preview.quote.total_amount) : null;
  const savedLines=(savedItems?.value ?? []).filter((item)=>!['DRAFT','CANCELLED'].includes(item.status));
  const subtotal=savedLines.reduce((sum,item)=>sum+BigInt(item.quantity)*BigInt(item.unit_price),0n).toString();
  const amounts=preview?.quote ?? {table_number:tableNumber,items:savedLines,subtotal,discount_amount:'0',total_amount:subtotal};
  return <Panel title="Chi tiết thanh toán" className="checkout-panel">
    <div className="invoice-heading"><div><p className="eyebrow">HÓA ĐƠN THANH TOÁN</p><h3>Bàn {amounts.table_number}</h3></div><span className="tag">Đang phục vụ</span></div>
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    {notice && <p className="notice" role="status">{notice}</p>}
    <DataState source={savedItems} retry={reload}/>
    <Bill data={amounts} provisional={!preview} unavailable={!preview && !savedItems?.value}>
    <form className="fields checkout-discounts" aria-busy={action.busy} onSubmit={(e)=>{
      e.preventDefault();const discounts={voucher:voucher || undefined,discount_amount:discountAmount || undefined};
      const requestedRevision=revision.current;
      void action.run(async()=>{
        const quote=await request<Quote>(`/visits/${visit}/invoice-preview`,discounts);
        if (requestedRevision!==revision.current) throw new Error('Thông tin đã thay đổi trong lúc tải báo giá. Vui lòng xem lại tiền thanh toán.');
        setPreview({quote,discounts});setConfirmPending(false);setNotice('');
      },'Đã cập nhật tiền thanh toán');
    }}>
      <Field label="Mã giảm giá"><input value={voucher} maxLength={32} disabled={action.busy || uncertain} onChange={(e)=>{setVoucher(e.target.value);setDiscountAmount('');invalidate();}}/></Field>
      <Field label="Hoặc số tiền giảm (VNĐ)"><input value={discountAmount} inputMode="numeric" pattern="[0-9]+" maxLength={18} disabled={action.busy || uncertain}
        onChange={(e)=>{setDiscountAmount(e.target.value);setVoucher('');invalidate();}}/></Field>
      <button type="submit" className="secondary" disabled={action.busy || uncertain}>{action.busy ? 'Đang tải…' : 'Xem tiền thanh toán'}</button>
    </form>
    </Bill>
    {!preview && <div className="checkout-placeholder"><small>Xem tiền thanh toán để kiểm tra giảm giá và nhận báo giá hiện tại từ hệ thống.</small><div className="checkout-actions"><button type="button" className="secondary" disabled title="Chỉ in hóa đơn đã thanh toán">In hóa đơn</button><button type="button" className="checkout-submit" disabled>Xác nhận thanh toán</button></div></div>}
    {preview && <>
      <form className="checkout-confirmation" aria-busy={action.busy} onSubmit={(e)=>{
        e.preventDefault();
        const payload={...preview.discounts,quote_key:preview.quote.quote_key,payment_method:method,
          cash_received:method==='CASH' ? cashReceived : undefined,confirm_pending:confirmPending};
        const key=JSON.stringify(payload);
        if (!uncertain && confirmation.current?.key!==key) confirmation.current={key,id:crypto.randomUUID(),payload};
        const confirmedPayload=confirmation.current!.payload;
        const requestId=confirmation.current!.id;
        void action.run(async()=>{
          confirming.current=true;
          onBusyChange(true);
          try {
            const result=await request<Invoice>(`/visits/${visit}/checkout`,{...confirmedPayload,request_id:requestId});
            if (!result || typeof result!=='object' || !('id' in result)) {
              throw new Error('Phản hồi hóa đơn không hợp lệ.');
            }
            confirming.current=false;setUncertain(false);onUncertainChange(null);
            onPaid(visit,result);reload();
          } catch (error) {
            // Keep the same quote/request_id for retry after an uncertain network or timeout result.
            if (error instanceof ApiError && error.status<500 && error.status!==408) {
              confirming.current=false;setUncertain(false);confirmation.current=null;onUncertainChange(null);
              revision.current++;setPreview(null);setConfirmPending(false);
              setNotice('Chưa xác nhận thanh toán. Hãy xem lại tiền thanh toán và kiểm tra thông tin.');
            } else {
              const retryNotice='Chưa xác định được kết quả thanh toán. Bấm Thử xác nhận lại để tra lại cùng giao dịch, hoặc tra cứu hóa đơn đã lưu.';
              setUncertain(true);setNotice(retryNotice);
              onUncertainChange({
                tableNumber,capacity,preview,voucher,discountAmount,method,cashReceived,confirmPending,
                notice:retryNotice,confirmation:confirmation.current!,
              });
            }
            throw error;
          } finally {
            onBusyChange(false);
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
        {preview.quote.pending && <label className="check"><input name="confirm_pending" type="checkbox" required checked={confirmPending} disabled={action.busy || uncertain}
          onChange={(e)=>setConfirmPending(e.target.checked)}/> Xác nhận thanh toán dù còn món đang chế biến</label>}
        <div className="checkout-actions"><button type="button" className="secondary" disabled title="Chỉ in hóa đơn đã thanh toán">In hóa đơn</button><button type="submit" className="checkout-submit" disabled={action.busy || (method==='CASH' && (change===null || change<0n))}>
          {action.busy ? 'Đang xác nhận…' : uncertain ? 'Thử xác nhận lại' : 'Xác nhận đã nhận tiền'}</button></div>
      </form>
    </>}
  </Panel>;
}

function InvoiceHistory({refresh,reload,open,checkoutBusy}: ScreenProps & {open:(invoice:Invoice)=>void;checkoutBusy:boolean}) {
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
      <button type="button" className="secondary" disabled={action.busy || checkoutBusy} onClick={()=>void action.run(async()=>{
        open(await request<Invoice>(`/invoices/${invoice.id}`));
      })}>Xem hóa đơn</button>,
    ])}/>
  </Panel>;
}
