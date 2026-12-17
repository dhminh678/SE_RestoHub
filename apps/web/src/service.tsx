import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { currency,request,useData } from './api';
import { Icon } from './icons';
import { useMobileViewport } from './mobile-viewport';
import { reservationLabel } from './date-time';
import { Reservations } from './reservations';
import type { Booking,MenuDetails,OrderItem,ReleasedVisit,ReleaseVisitBody,Table } from './types';
import { DataState,Feedback,Field,FilterChips,formValues,Grid,HeaderActions,ModalDialog,Panel,statusLabels,useAction,type ScreenProps } from './ui';

export function Service({refresh,reload,manage=false,profile}:ScreenProps & {manage?:boolean;profile?:ReactNode}) {
  const tables = useData<Table[]>('/tables',refresh);
  const [selected,setSelected] = useState('');
  const [status,setStatus] = useState('ALL');
  const current = tables?.value?.find((table) => table.id === selected);
  const [section,setSection]=useState<'tables'|'bookings'|'account'>('tables');
  const [detail,setDetail]=useState(false);
  const [hasDraft,setHasDraft]=useState(false);
  const detailPane=useRef<HTMLDivElement>(null);
  const viewport=useMobileViewport(!manage);
  useEffect(()=>{
    if(!manage && detail && section==='tables') detailPane.current?.scrollIntoView?.({block:'start'});
  },[detail,section,selected,manage]);
  const bookings = useData<Booking[]>(current ? `/reservations?table_id=${current.id}` : null,refresh);
  const action = useAction(reload);
  return <div className={manage ? 'service-shell' : 'service-shell waiter-shell'} data-keyboard={viewport.keyboard}
    style={{'--keyboard-offset':`${viewport.offset}px`} as CSSProperties}>
    {!manage && <HeaderActions><div className="waiter-heading"><h1>{section==='bookings' ? 'Đặt bàn' : section==='account' ? 'Tài khoản' : detail && current ? `Bàn ${current.table_number}` : 'Sơ đồ bàn'}</h1>
      <small>{section==='tables' ? tables?.value ? `${tables.value.filter((table)=>table.status==='OCCUPIED').length} bàn đang phục vụ` : 'Đang tải sơ đồ bàn…' : section==='bookings' ? 'Theo dõi lịch đặt chỗ' : 'Thông tin ca làm việc'}</small>
    </div></HeaderActions>}
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    <div hidden={!manage && (section!=='tables' || detail)}>
    <Panel title="Sơ đồ bàn" description={`${tables?.value?.filter((table)=>table.status==='OCCUPIED').length ?? 0} bàn đang phục vụ`}>
      <FilterChips label="Lọc trạng thái bàn" value={status} change={setStatus} items={[
        {value:'ALL',label:`Tất cả · ${tables?.value?.length ?? 0}`},
        ...['AVAILABLE','OCCUPIED','CLEANING','RESERVED'].map((value)=>({value,
          label:`${statusLabels[value]} · ${tables?.value?.filter((table)=>table.display_status===value).length ?? 0}`})),
      ]}/>
      <DataState source={tables} empty={!tables?.value?.some((table)=>status==='ALL' || table.display_status===status)}
        emptyMessage="Không có bàn ở trạng thái đã chọn." retry={reload}/>
      <div className="table-grid">{tables?.value?.filter((table)=>status==='ALL' || table.display_status===status).map((table) => <button key={table.id} type="button"
        aria-pressed={table.id===selected} className={`table-card ${table.display_status.toLowerCase()}`}
        onClick={() => {
          if(table.id!==selected && hasDraft && !window.confirm('Bạn còn phiếu gọi món chưa gửi. Bỏ phiếu để chuyển bàn?'))return;
          setSelected(table.id);setDetail(true);
        }}>
        <small>BÀN</small><strong>{table.table_number}</strong><span className="table-capacity"><Icon name="staff"/>{table.capacity} chỗ ngồi</span><span className="table-state">{statusLabels[table.display_status]}</span>
      </button>)}</div>
      {manage && <form className="fields" onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(() => request('/tables',{ ...b,capacity:Number(b.capacity),display_order:Number(b.display_order) }));
      }}>
        <Field label="Số bàn"><input name="table_number" required maxLength={16}/></Field>
        <Field label="Số chỗ"><input name="capacity" type="number" min="1" required/></Field>
        <Field label="Thứ tự hiển thị"><input name="display_order" type="number" min="0" defaultValue="0" required/></Field>
        <button disabled={action.busy}>Thêm bàn</button>
      </form>}
    </Panel>
    </div>
    <div className="table-detail" ref={detailPane} hidden={!manage && (section!=='tables' || !detail)}>
    {current && <Panel title={`Bàn ${current.table_number}`} actions={!manage && <button type="button" className="secondary" onClick={()=>setDetail(false)}>← Sơ đồ bàn</button>}>
      {manage && <form key={current.id} className="fields" onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(() => request(`/tables/${current.id}`,{ ...b,capacity:Number(b.capacity),display_order:Number(b.display_order) },'PATCH'));
      }}>
        <Field label="Số bàn"><input name="table_number" defaultValue={current.table_number} required/></Field>
        <Field label="Số chỗ"><input name="capacity" type="number" min="1" defaultValue={current.capacity} required/></Field>
        <Field label="Thứ tự hiển thị"><input name="display_order" type="number" min="0" defaultValue={current.display_order} required/></Field>
        <button disabled={action.busy}>Lưu bàn</button>
      </form>}
      {current.status==='AVAILABLE' && <form className="fields" key={current.id} onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(() => request(`/tables/${current.id}/visits`,{ guest_count:Number(b.guest_count),reservation_id:b.reservation_id || undefined }),'Đã xếp bàn');
      }}>
        <Field label="Số khách thực tế"><input type="number" name="guest_count" min="1" max={current.capacity} defaultValue="1" required/></Field>
        <Field label="Phiếu đặt bàn"><select name="reservation_id"><option value="">Khách đến trực tiếp</option>
          {bookings?.value?.filter((b) => b.status==='ACTIVE' && Date.parse(b.ends_at)>Date.now() && Date.parse(b.starts_at)-Date.now()<=30*60_000)
            .map((b) => <option key={b.id} value={b.id}>{b.guest_name} · {reservationLabel(b.starts_at,b.ends_at)}</option>)}
        </select></Field>
        <button disabled={action.busy}>Xếp khách</button>
      </form>}
      {current.status==='CLEANING' && <button disabled={action.busy} onClick={() => void action.run(
        () => request(`/tables/${current.id}/cleaned`,{}),'Đã chuyển bàn về Trống')}>Đã dọn xong</button>}
      {current.visit_id && <OrderDesk key={`visit-${current.visit_id}`} visitId={current.visit_id} canOrder={!manage && current.status==='OCCUPIED'}
        canEdit={!manage && current.status==='OCCUPIED'} canServe={!manage} canRelease={current.status==='OCCUPIED'}
        refresh={refresh} reload={reload} onDraftChange={setHasDraft}/>}
      <Reservations table={current} tables={tables?.value ?? []} refresh={refresh} reload={reload}/>
    </Panel>}
    </div>
    {!manage && <>
      <div hidden={section!=='bookings'}><Panel title="Đặt bàn"><Reservations tables={tables?.value ?? []} refresh={refresh} reload={reload}/></Panel></div>
      <div hidden={section!=='account'}>{profile}</div>
      <nav className="waiter-bottom-nav" aria-label="Điều hướng Phục vụ">
        {([{value:'tables',label:'Sơ đồ bàn',icon:'tables'},{value:'bookings',label:'Đặt bàn',icon:'calendar'},
          {value:'account',label:'Tài khoản',icon:'account'}] as const).map((item)=><button type="button" key={item.value}
            aria-current={section===item.value ? 'page' : undefined} onClick={()=>setSection(item.value)}>
          <Icon name={item.icon}/><span>{item.label}</span>
        </button>)}
      </nav>
    </>}
  </div>;
}

function OrderDesk({visitId,canOrder,canEdit,canServe,canRelease,refresh,reload,onDraftChange}:ScreenProps & {
  visitId:string; canOrder:boolean; canEdit:boolean; canServe:boolean;canRelease:boolean;onDraftChange?:(hasDraft:boolean)=>void;
}) {
  const menu = useData<MenuDetails[]>(canOrder ? '/menu-items' : null,refresh);
  const items = useData<OrderItem[]>(`/visits/${visitId}/order-items`,refresh);
  const [cart,setCart] = useState<{ menu_item_id:string; quantity:number; note:string; name:string; price:string }[]>([]);
  const [menuCategory,setMenuCategory] = useState('');
  const [menuTerm,setMenuTerm] = useState('');
  const [edit,setEdit] = useState<OrderItem | null>(null);
  const [releaseOpen,setReleaseOpen] = useState(false);
  const [releaseReason,setReleaseReason] = useState('');
  const [discardDrafts,setDiscardDrafts] = useState(false);
  useEffect(()=>{onDraftChange?.(cart.length>0);},[cart.length,onDraftChange]);
  useEffect(()=>()=>onDraftChange?.(false),[onDraftChange]);
  const requestId = useRef<string | null>(null);
  const action = useAction(reload);
  const currentMenu = menu?.value;
  const selectedMenuCategory = currentMenu?.some((item) => item.category === menuCategory) ? menuCategory : '';
  const menuById = currentMenu ? new Map(currentMenu.map((item) => [item.id, item])) : null;
  const blockedCartLines = menuById
    ? cart.filter((line) => {
        const menuItem = menuById.get(line.menu_item_id);
        return !menuItem || !menuItem.is_available;
      })
    : [];
  const blockedCartNames = [...new Set(blockedCartLines.map((line) => line.name))];
  const hasBlockedCartItems = blockedCartLines.length > 0;
  const hasDrafts = cart.length>0 || !!items?.value?.some((item)=>item.status==='DRAFT');
  const hasUncancelledItems = !!items?.value?.some((item)=>!['DRAFT','CANCELLED'].includes(item.status));
  function changeItem(item: OrderItem, patch: object) {
    return request(`/order-items/${item.id}`,{ version:item.version,...patch },'PATCH');
  }
  return <>
    {!(canRelease && releaseOpen) && <Feedback busy={action.busy} error={action.error} message={action.message}/>}
    {canRelease && <button type="button" className="secondary" disabled={action.busy || !items?.value || items.loading || !!items.error}
      onClick={()=>{setReleaseReason('');setDiscardDrafts(false);setReleaseOpen(true);}}>Trả bàn về trống</button>}
    {canRelease && releaseOpen && <ModalDialog title="Trả bàn về trống" className="release-table-dialog" busy={action.busy} initialFocus="textarea"
      onClose={()=>setReleaseOpen(false)}>
      <p>Kết thúc lượt phục vụ hiện tại và đưa bàn về Trống. Thao tác này không tạo hóa đơn.</p>
      <Feedback busy={action.busy} error={action.error}/>
      {hasUncancelledItems && <p className="notice warning" role="alert">Còn món chưa hủy. Hãy xử lý các món trong lượt trước khi trả bàn.</p>}
      <form className="fields" onSubmit={(e)=>{
        e.preventDefault();
        if (hasUncancelledItems || (hasDrafts && !discardDrafts)) return;
        const body:ReleaseVisitBody={reason:releaseReason.trim(),discard_drafts:discardDrafts};
        void action.run(async()=>{
          try {
            await request<ReleasedVisit>(`/visits/${visitId}/release`,body);
            setCart([]);requestId.current=null;setEdit(null);onDraftChange?.(false);setReleaseOpen(false);
          } catch (error) {reload();throw error;}
        },'Đã trả bàn về Trống');
      }}>
        <Field label="Lý do trả bàn"><textarea name="reason" required maxLength={500} disabled={action.busy}
          value={releaseReason} onChange={(e)=>setReleaseReason(e.target.value)}/></Field>
        {hasDrafts && <label className="check"><input type="checkbox" checked={discardDrafts} disabled={action.busy}
          onChange={(e)=>setDiscardDrafts(e.target.checked)}/>Tôi đồng ý bỏ toàn bộ món nháp của lượt này, gồm phiếu đang soạn và món nháp đã lưu.</label>}
        <div className="actions"><button type="button" className="secondary" disabled={action.busy} onClick={()=>setReleaseOpen(false)}>Quay lại</button>
          <button disabled={action.busy || hasUncancelledItems || !items?.value || items.loading || !!items.error || !releaseReason.trim() || (hasDrafts && !discardDrafts)}>Xác nhận trả bàn</button></div>
      </form>
    </ModalDialog>}
    {canOrder && <div className="order-desk">
      <h3>Chọn món</h3>
      <Field label="Tìm món"><input type="search" value={menuTerm} onChange={(e)=>setMenuTerm(e.target.value)} placeholder="Tên hoặc mã món…"/></Field>
      <FilterChips label="Nhóm món để gọi" value={selectedMenuCategory} change={setMenuCategory} items={[
        {value:'',label:'Tất cả'},...[...new Set((menu?.value ?? []).map((item)=>item.category))].map((name)=>({value:name,label:name})),
      ]}/>
      <DataState source={menu} empty={!menu?.value?.some((item)=>(!selectedMenuCategory || item.category===selectedMenuCategory) &&
        `${item.code} ${item.name}`.toLocaleLowerCase('vi').includes(menuTerm.toLocaleLowerCase('vi')))}
        emptyMessage="Không có món phù hợp với bộ lọc." retry={reload}/>
      <div className="order-menu-grid">{menu?.value?.filter((item)=>(!selectedMenuCategory || item.category===selectedMenuCategory) &&
        `${item.code} ${item.name}`.toLocaleLowerCase('vi').includes(menuTerm.toLocaleLowerCase('vi'))).map((item)=><button
          type="button" key={item.id} className="order-menu-item" aria-label={`Thêm ${item.name}`} disabled={action.busy || !item.is_available}
          onClick={()=>{
            if (!item.is_available) return;
            requestId.current=null;
            setCart((current)=>{
              const index=current.findIndex((line)=>line.menu_item_id===item.id && !line.note);
              return index<0 ? [...current,{menu_item_id:item.id,quantity:1,note:'',name:item.name,price:item.sale_price}]
                : current.map((line,i)=>i===index ? {...line,quantity:line.quantity+1} : line);
            });
          }}>
          <span className="dish-initial">
            <span aria-hidden="true">{item.name.slice(0,1)}</span>
            {item.image_url && <img src={item.image_url} alt={item.name} loading="lazy" onError={(e)=>{e.currentTarget.hidden=true;}}/>}
          </span><strong>{item.name}</strong>
          <span>{currency(item.sale_price)}</span><small>{item.is_available ? item.category : 'Tạm hết món'}</small>
        </button>)}</div>
      <section className="cart" aria-label="Phiếu gọi món">
        <div className="section-title"><h3>Phiếu gọi món</h3><span>{cart.reduce((sum,line)=>sum+line.quantity,0)} phần</span></div>
        {!cart.length && <p className="empty">Chạm vào món để thêm vào phiếu.</p>}
        {hasBlockedCartItems && <p className="notice error" role="alert">Món đã bị xóa hoặc ngừng phục vụ: {blockedCartNames.join(', ')}. Hãy bấm Bỏ ở các món này trước khi gửi bếp.</p>}
        {cart.map((line,index)=>{
          const menuItem = menuById?.get(line.menu_item_id);
          const isUnavailable = Boolean(menuById && (!menuItem || !menuItem.is_available));
          const unavailableLabel = menuItem ? 'Đã hết món' : 'Đã bị xóa';
          return <div className={isUnavailable ? 'cart-line unavailable' : 'cart-line'} key={index}>
          <div className="section-title">
            <span className="cart-line-title"><strong>{line.name}</strong>{isUnavailable && <span className="tag warning">{unavailableLabel}</span>}</span>
            <button type="button" className="secondary" disabled={action.busy}
            aria-label={`Bỏ ${line.name}`} onClick={()=>{requestId.current=null;setCart((current)=>current.filter((_,i)=>i!==index));}}>Bỏ</button></div>
          <div className="quantity-control"><button type="button" className="secondary" aria-label={`Giảm ${line.name}`}
            disabled={action.busy || line.quantity<=1} onClick={()=>{
              requestId.current=null;setCart((current)=>current.map((item,i)=>i===index ? {...item,quantity:item.quantity-1} : item));
            }}>−</button><output aria-label={`Số lượng ${line.name}`}>{line.quantity}</output>
            <button type="button" className="secondary" aria-label={`Tăng ${line.name}`} disabled={action.busy || isUnavailable} onClick={()=>{
              requestId.current=null;setCart((current)=>current.map((item,i)=>i===index ? {...item,quantity:item.quantity+1} : item));
            }}>+</button></div>
          <Field label={`Ghi chú ${line.name}`}><input value={line.note} maxLength={1000} disabled={action.busy} placeholder="Ít cay, không hành…"
            onChange={(e)=>{requestId.current=null;setCart((current)=>current.map((item,i)=>i===index ? {...item,note:e.target.value} : item));}}/></Field>
        </div>;})}
        {cart.length>0 && <div className="cart-footer"><div><small>Tiền món dự kiến</small><strong>{currency(cart.reduce((sum,line)=>sum+
          BigInt(line.quantity)*BigInt(menu?.value?.find((item)=>item.id===line.menu_item_id)?.sale_price ?? line.price),0n))}</strong></div>
          <button type="button" disabled={action.busy || hasBlockedCartItems || !menu?.value || !!menu.error} onClick={()=>{
            if (hasBlockedCartItems || !menu?.value || menu.error) return;
            requestId.current ??= crypto.randomUUID();
            void action.run(async()=>{
              try {
                await request(`/visits/${visitId}/orders`,{items:cart.map(({menu_item_id,quantity,note})=>({menu_item_id,quantity,note})),request_id:requestId.current,send:true});
                requestId.current=null;setCart([]);
              } catch (error) {
                reload();
                throw error;
              }
            },'Đã gửi bếp');
          }}>{action.busy ? 'Đang gửi…' : 'Gửi bếp'}</button>
        </div>}
      </section>
    </div>}
    <h3>Món trong lượt</h3>
    {edit && <form key={edit.id} className="fields" onSubmit={(e) => {
      e.preventDefault(); const b=formValues(e.currentTarget);
      void action.run(async () => {
        await changeItem(edit,{action:'edit',quantity:Number(b.quantity),note:b.note});
        setEdit(null);
      });
    }}><Field label={`Số lượng · ${edit.item_name}`}><input name="quantity" type="number" min="1" defaultValue={edit.quantity} required/></Field>
    <Field label="Ghi chú"><input name="note" maxLength={1000} defaultValue={edit.note ?? ''}/></Field>
    <button disabled={action.busy}>Lưu món</button><button type="button" className="secondary" onClick={() => setEdit(null)}>Đóng</button></form>}
    <Grid source={items} emptyMessage="Chưa có món trong lượt phục vụ." columns={['Món','SL','Đơn giá','Trạng thái','Thao tác']} rows={(items?.value ?? []).map((item) => [
      <>{item.item_name}<small>{item.note}</small></>,item.quantity,currency(item.unit_price),
      <><span>{statusLabels[item.status]}</span>{item.status==='CANCELLED' && item.cancel_reason && <small className="cancel-reason">Lý do: {item.cancel_reason}</small>}</>,
      <div className="actions">
        {canServe && item.status==='DONE' && <button type="button" disabled={action.busy} onClick={() => void action.run(() => changeItem(item,{action:'served'}))}>Đã phục vụ</button>}
        {canEdit && ['DRAFT','QUEUED'].includes(item.status) && <>
          <button type="button" className="secondary" disabled={action.busy} onClick={() => setEdit(item)}>Sửa</button>
          <button type="button" className="secondary" disabled={action.busy} onClick={() => {
            if (window.confirm(item.status==='DRAFT' ? 'Bỏ món nháp này?' : `Xác nhận hủy món "${item.item_name}" đang chờ chế biến?`)) {
              void action.run(() => changeItem(item,{action:'cancel'}));
            }
          }}>Hủy món</button>
        </>}
      </div>,
    ])}/>
  </>;
}
