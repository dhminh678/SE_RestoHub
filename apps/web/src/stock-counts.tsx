import { useId, useRef, useState } from 'react';
import { dateTime, getSession, request, useData } from './api';
import { stockDifference, stockQuantity } from './stock-quantity';
import type { Ingredient, StockCount, StockCountDetails, StockCountItem } from './types';
import { DataState, Feedback, Field, Grid, ModalDialog, Panel, useAction, useTimedMessage, type ScreenProps } from './ui';

type CountRow = StockCountItem & {deleted:boolean};
function initialRows(ingredients:Ingredient[],count?:StockCountDetails):CountRow[] {
  const saved=new Map(count?.items.map(item=>[item.ingredient_id,item]) ?? []);
  const rows:CountRow[]=ingredients.map(item=>{
    const old=saved.get(item.id);saved.delete(item.id);
    return {...(old ?? {ingredient_id:item.id,ingredient_code:item.code,ingredient_name:item.name,unit:item.unit,
      expected_qty:item.stock_qty,stock_version:item.stock_version,actual_qty:'',difference_qty:'0',reason:''}),deleted:false};
  });
  return [...rows,...[...saved.values()].map(item=>({...item,deleted:true}))];
}
function CountEditor({ingredients,count,onClose,onSaved}: {
  ingredients:Ingredient[];count?:StockCountDetails;onClose:()=>void;onSaved:(count:StockCountDetails)=>void;
}) {
  const [rows,setRows]=useState(()=>initialRows(ingredients,count));
  const [note,setNote]=useState(count?.note ?? '');
  const refreshNotice=useTimedMessage();
  const action=useAction(()=>{});
  const pending=useRef<{key:string;id:string} | null>(null);
  const update=(id:string,change:Partial<CountRow>)=>setRows(current=>current.map(row=>row.ingredient_id===id?{...row,...change}:row));
  const refreshStock=()=>void action.run(async()=>{
    const current=await request<Ingredient[]>('/ingredients');const byId=new Map(current.map(item=>[item.id,item]));
    let changed=0;
    const refreshed=rows.map(row=>{
      const item=byId.get(row.ingredient_id);byId.delete(row.ingredient_id);
      if(!item) {changed++;return {...row,deleted:true,actual_qty:''};}
      if(row.stock_version!==item.stock_version || row.deleted) {
        changed++;return {...row,ingredient_code:item.code,ingredient_name:item.name,unit:item.unit,expected_qty:item.stock_qty,
          stock_version:item.stock_version,actual_qty:'',deleted:false};
      }
      return row;
    });
    setRows([...refreshed,...initialRows([...byId.values()])]);
    refreshNotice.show(changed?'Đã lấy tồn mới. Các dòng thay đổi đã xóa số thực đếm; hãy kiểm đếm và nhập lại.':'Tồn kho chưa thay đổi; giữ nguyên số thực đếm.');
  },'');
  return <ModalDialog title={count?`Sửa phiếu kiểm kê · ${count.code}`:'Lập phiếu kiểm kê'} className="stock-count-dialog"
    initialFocus='input[aria-label^="Thực đếm"]' busy={action.busy} onClose={onClose}>
    <Feedback busy={action.busy} error={action.error}/><Feedback message={refreshNotice.message}/>
    <p className="muted">Chỉ nhập nguyên liệu đã kiểm đếm. Ô để trống không được tính là 0. Lưu nháp chưa thay đổi tồn kho.</p>
    <form onSubmit={event=>{
      event.preventDefault();if(action.busy)return;
      const items=rows.filter(row=>row.actual_qty.trim()!=='').map(row=>({ingredient_id:row.ingredient_id,
        actual_qty:row.actual_qty,stock_version:row.stock_version,reason:row.reason}));
      const payload={note,items};const key=JSON.stringify(payload);
      if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
      const requestId=pending.current.id;
      void action.run(async()=>{
        if(!items.length)throw new Error('Nhập số thực đếm cho ít nhất một nguyên liệu');
        if(rows.some(row=>row.deleted && row.actual_qty.trim()!==''))throw new Error('Hãy bỏ số thực đếm ở dòng nguyên liệu đã xóa');
        const saved=await request<StockCountDetails>(count?`/stock-counts/${count.id}`:'/stock-counts',
          count?{...payload,version:count.version}:{...payload,request_id:requestId},count?'PATCH':'POST');
        onSaved(saved);
      },'');
    }}>
      <fieldset className="stock-form-fields" disabled={action.busy}>
        <Grid columns={['Mã / Nguyên liệu','Đơn vị','Tồn hệ thống','Thực đếm','Chênh lệch','Nguyên nhân']} rows={rows.filter(row=>!row.deleted || row.actual_qty.trim()!=='').map(row=>[
          <span>{row.ingredient_code} · {row.ingredient_name}{row.deleted && <strong className="error-text"> · Đã xóa</strong>}</span>,row.unit,
          stockQuantity(row.expected_qty),
          <div className="actions"><input aria-label={`Thực đếm ${row.ingredient_name}`} type="number" min="0" step=".001" value={row.actual_qty}
            disabled={row.deleted} onChange={event=>update(row.ingredient_id,{actual_qty:event.target.value})}/>
          {row.deleted && row.actual_qty!=='' && <button type="button" className="secondary" onClick={()=>update(row.ingredient_id,{actual_qty:''})}>Bỏ dòng đã xóa</button>}</div>,
          stockDifference(row.actual_qty,row.expected_qty)===null?'—':stockQuantity(stockDifference(row.actual_qty,row.expected_qty)!),
          <input aria-label={`Nguyên nhân ${row.ingredient_name}`} maxLength={500} value={row.reason} onChange={event=>update(row.ingredient_id,{reason:event.target.value})}/>,
        ])}/>
        <Field label="Ghi chú kiểm kê"><input name="count_note" maxLength={1000} value={note} onChange={event=>setNote(event.target.value)} placeholder="Nguyên nhân chung hoặc thông tin ca kiểm kê"/></Field>
        <div className="actions stock-count-actions">
          <button type="button" className="secondary" onClick={refreshStock}>Lấy tồn mới để kiểm đếm lại</button>
          <button type="submit">{action.busy?'Đang lưu…':'Lưu nháp kiểm kê'}</button>
          <button type="button" className="secondary" onClick={onClose}>Đóng</button>
        </div>
      </fieldset>
    </form>
  </ModalDialog>;
}

function CountDetails({id,manage,refresh,reload,onEdit,ready}:ScreenProps & {id:string;manage:boolean;ready:boolean;onEdit:(count:StockCountDetails)=>void}) {
  const data=useData<StockCountDetails>(`/stock-counts/${id}`,refresh);const action=useAction(reload);
  const pending=useRef<{key:string;id:string} | null>(null);const count=data?.value;
  const reasonHintId=useId();
  const missingReasons=!!count && count.status==='DRAFT' && !count.note.trim()
    && count.items.some(item=>Number(item.difference_qty)!==0 && !item.reason.trim());
  const mayEdit=count?.status==='DRAFT' && (manage || count.created_by===getSession()?.user.id);
  const busy=!ready || action.busy || !!data?.loading || !!data?.error;
  return <Panel title={count?`Chi tiết kiểm kê · ${count.code}`:'Chi tiết kiểm kê'}>
    <DataState source={data} retry={reload}/><Feedback busy={action.busy} error={action.error} message={action.message}/>
    {count && <>
      <dl className="stock-count-meta">
        <div><dt>Trạng thái</dt><dd>{count.status==='DRAFT'?'Nháp':'Đã xác nhận'}</dd></div>
        <div><dt>Người lập</dt><dd>{count.created_by_name} · {dateTime(count.created_at)}</dd></div>
        {count.confirmed_at && <div><dt>Người xác nhận</dt><dd>{count.confirmed_by_name} · {dateTime(count.confirmed_at)}</dd></div>}
        <div><dt>Ghi chú</dt><dd>{count.note || '—'}</dd></div>
      </dl>
      <Grid columns={['Mã / Nguyên liệu','Đơn vị','Tồn trước','Thực đếm / Tồn sau','Chênh lệch','Nguyên nhân']}
        rows={count.items.map(item=>[`${item.ingredient_code} · ${item.ingredient_name}`,item.unit,stockQuantity(item.expected_qty),
          stockQuantity(item.actual_qty),stockQuantity(item.difference_qty),item.reason || count.note || '—'])}/>
      {manage && missingReasons && <p className="notice" role="status" id={reasonHintId}>
        Phiếu có chênh lệch chưa ghi nguyên nhân. Chọn “Sửa phiếu kiểm kê” để bổ sung nguyên nhân từng dòng hoặc ghi chú chung trước khi xác nhận.
      </p>}
      <div className="actions stock-count-actions">
        {mayEdit && <button type="button" className="secondary" disabled={busy} onClick={()=>onEdit(count)}>Sửa phiếu kiểm kê</button>}
        {manage && count.status==='DRAFT' && <button type="button" disabled={busy || missingReasons} aria-describedby={missingReasons?reasonHintId:undefined} onClick={()=>{
          if(missingReasons)return;
          if(!window.confirm(`Xác nhận phiếu ${count.code}? Tồn kho sẽ được điều chỉnh theo số thực đếm. Phiếu đã xác nhận không thể sửa.`))return;
          const key=`${count.id}:${count.version}`;
          if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
          const requestId=pending.current.id;
          void action.run(()=>request(`/stock-counts/${count.id}/confirm`,{version:count.version,request_id:requestId}),'Đã xác nhận kiểm kê và cập nhật tồn kho');
        }}>Xác nhận kiểm kê</button>}
      </div>
    </>}
  </Panel>;
}

export function StockCounts({ingredients,manage,refresh,reload,showHistory,openCreate,closeCreate,created,ready}: ScreenProps & {
  ingredients:Ingredient[];manage:boolean;ready:boolean;showHistory:boolean;openCreate:boolean;closeCreate:()=>void;created:()=>void;
}) {
  const data=useData<StockCount[]>('/stock-counts',refresh);
  const [selected,setSelected]=useState<string | null>(null);
  const [edit,setEdit]=useState<StockCountDetails | undefined>();
  const [localCreate,setLocalCreate]=useState(false);
  const close=()=>{setEdit(undefined);setLocalCreate(false);closeCreate();};
  return <>
    {showHistory && <Panel title="Phiếu kiểm kê" description="Lưu số thực đếm, xác nhận điều chỉnh và tra cứu lịch sử."
      actions={<button type="button" disabled={!ready} onClick={()=>setLocalCreate(true)}>Lập phiếu kiểm kê</button>}>
      <DataState source={data} retry={reload}/>
      <Grid source={data} emptyMessage="Chưa có phiếu kiểm kê." columns={['Mã','Thời điểm','Người lập','Trạng thái','Số dòng / Lệch','']}
        rows={(data?.value ?? []).map(count=>[count.code,dateTime(count.created_at),count.created_by_name,
          count.status==='DRAFT'?'Nháp':'Đã xác nhận',`${count.item_count} / ${count.changed_count}`,
          <button type="button" className="secondary" aria-label={`Xem kiểm kê ${count.code}`} onClick={()=>setSelected(count.id)}>Xem phiếu</button>])}/>
    </Panel>}
    {showHistory && selected && <CountDetails key={selected} id={selected} manage={manage} ready={ready} refresh={refresh} reload={reload} onEdit={setEdit}/>}
    {(openCreate || localCreate || edit) && <CountEditor key={edit?`${edit.id}:${edit.version}`:'new'} count={edit} ingredients={ingredients} onClose={close}
      onSaved={count=>{close();setSelected(count.id);created();reload();}}/>}
  </>;
}
