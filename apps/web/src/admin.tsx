import { useEffect, useRef, useState, type ReactNode } from 'react';
import { currency, downloadFile, request, uploadMenuImage, useData } from './api';
import { calendarDate, parseDate } from './date-time';
import { Icon, type IconName } from './icons';
import type { Employee,MenuCategory,MenuDetails,PeakHoursReport,Report,Role,Table } from './types';
import { DataState,Feedback,Field,FilterChips,formValues,Grid,HeaderActions,Panel,useAction,type ScreenProps } from './ui';

export const roles: Record<Role,string> = { MANAGER:'Quản lý', WAITER:'Phục vụ', CHEF:'Bếp / Pha chế', CASHIER:'Thu ngân' };

export function Staff({refresh,reload}:ScreenProps) {
  const list=useData<Employee[]>('/employees',refresh);
  const [edit,setEdit]=useState<Employee | null>(null);
  const action=useAction(reload);
  return <Panel title="Tài khoản nhân viên">
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    <form key={edit?.id ?? 'new'} className="fields" onSubmit={(e) => {
      e.preventDefault();const form=e.currentTarget;const b=formValues(form);
      void action.run(async () => {
        await request(edit ? `/employees/${edit.id}` : '/employees',{
          ...b,password:b.password || undefined,is_active:b.is_active==='on',
        },edit ? 'PATCH' : 'POST');
        setEdit(null);form.reset();
      });
    }}>
      <Field label="Tên đăng nhập"><input name="username" defaultValue={edit?.username} disabled={!!edit} required/></Field>
      <Field label="Họ tên"><input name="full_name" defaultValue={edit?.full_name} required/></Field>
      <Field label={edit ? 'Mật khẩu mới (nếu đổi)' : 'Mật khẩu'}><input name="password" type="password" minLength={12} autoComplete="new-password" required={!edit}/></Field>
      <Field label="Vai trò"><select name="role_code" defaultValue={edit?.role_code ?? 'WAITER'}>
        {Object.entries(roles).map(([role,name])=><option key={role} value={role}>{name}</option>)}
      </select></Field>
      <label className="check"><input type="checkbox" name="is_active" defaultChecked={edit?.is_active ?? true}/> Đang hoạt động</label>
      <button disabled={action.busy}>{edit ? 'Lưu tài khoản' : 'Thêm nhân viên'}</button>
      {edit && <button type="button" className="secondary" onClick={()=>setEdit(null)}>Đóng</button>}
    </form>
    <Grid source={list} columns={['Tên đăng nhập','Họ tên','Vai trò','Trạng thái','']} rows={(list?.value ?? []).map((user)=>[
      user.username,user.full_name,roles[user.role_code],user.is_active ? 'Hoạt động' : 'Đã ngừng',
      <button className="secondary" onClick={()=>setEdit(user)}>Sửa</button>,
    ])}/>
  </Panel>;
}

function MenuEditor({title,busy,onClose,children}: {
  title:string; busy:boolean; onClose:()=>void; children:ReactNode;
}) {
  const dialogRef=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=dialogRef.current;
    if (!dialog) return;
    const opener=document.activeElement as HTMLElement | null;
    const previousOverflow=document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('input[name="name"]')?.focus({preventScroll:true});
    document.body.style.overflow='hidden';
    return ()=>{
      if (dialog.open) dialog.close();
      document.body.style.overflow=previousOverflow;
      if (opener?.isConnected) opener.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={dialogRef} className="menu-editor-dialog" aria-label={title} aria-modal="true" onCancel={event=>{
    event.preventDefault();
    if (!busy) onClose();
  }}><Panel title={title}>{children}</Panel></dialog>;
}

export function MenuAdmin({refresh,reload}:ScreenProps) {
  const [term,setTerm]=useState('');
  const [category,setCategory]=useState('');
  const [categoryEdit,setCategoryEdit]=useState<MenuCategory | null>(null);
  const menu=useData<MenuDetails[]>(`/menu-items?q=${encodeURIComponent(term)}`,refresh);
  const categories=useData<MenuCategory[]>('/menu-categories',refresh);
  const [edit,setEdit]=useState<MenuDetails | null>(null);
  const [editorOpen,setEditorOpen]=useState(false);
  const [imageUrl,setImageUrl]=useState('');
  const [localPreview,setLocalPreview]=useState<string | null>(null);
  const [uploading,setUploading]=useState(false);
  const [uploadError,setUploadError]=useState<string | null>(null);
  const uploadSeq=useRef(0);
  const action=useAction(reload);

  useEffect(() => () => { if (localPreview) URL.revokeObjectURL(localPreview); }, [localPreview]);

  const selectForEdit = (item: MenuDetails | null, open = false) => {
    uploadSeq.current += 1;
    setEdit(item);
    setEditorOpen(open);
    setImageUrl(item?.image_url ?? '');
    setLocalPreview(null);
    setUploading(false);
    setUploadError(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const seq = ++uploadSeq.current;
    const preview = URL.createObjectURL(file);
    setLocalPreview(preview);
    setUploading(true);
    setUploadError(null);
    try {
      const uploaded = await uploadMenuImage(file);
      if (uploadSeq.current !== seq) return;
      setImageUrl(uploaded.image_url);
      setLocalPreview(null);
    } catch (err) {
      if (uploadSeq.current !== seq) return;
      setLocalPreview(null);
      setUploadError(err instanceof Error ? err.message : 'Không thể tải ảnh lên');
    } finally {
      if (uploadSeq.current === seq) setUploading(false);
      input.value = '';
    }
  };

  const previewSrc = localPreview || imageUrl.trim() || null;
  const visible=(menu?.value ?? []).filter((item)=>!category || item.category_id===category);
  return <>
    <Panel title="Danh sách món ăn" description="Tìm kiếm, cập nhật và quản lý trạng thái phục vụ."
      actions={<button type="button" disabled={action.busy || uploading} onClick={()=>selectForEdit(null,true)}>Thêm món mới</button>}>
      <Feedback busy={action.busy} error={action.error} message={action.message}/>
      <div className="split menu-toolbar">
        <Field label="Tìm món theo mã hoặc tên"><input type="search" maxLength={120} value={term} onChange={(e)=>setTerm(e.target.value)} placeholder="Nhập mã hoặc tên món…"/></Field>
        <form key={categoryEdit?.id ?? 'new-category'} className="fields" aria-busy={action.busy} onSubmit={(e)=>{
          e.preventDefault();const form=e.currentTarget;const body=formValues(form);
          void action.run(async()=>{
            await request(categoryEdit ? `/menu-categories/${categoryEdit.id}` : '/menu-categories',body,categoryEdit ? 'PATCH' : 'POST');
            setCategoryEdit(null);form.reset();
          });
        }}><Field label={categoryEdit ? 'Tên nhóm món' : 'Tên nhóm món mới'}><input name="name" defaultValue={categoryEdit?.name ?? ''} required maxLength={80}/></Field>
          <button className="secondary" disabled={action.busy}>{categoryEdit ? 'Lưu nhóm' : 'Thêm nhóm'}</button>
          {categoryEdit && <button type="button" className="secondary" disabled={action.busy} onClick={()=>setCategoryEdit(null)}>Hủy sửa nhóm</button>}</form>
      </div>
      <details className="category-management"><summary>Quản lý nhóm món</summary>
        <Grid source={categories} emptyMessage="Chưa có nhóm món." columns={['Nhóm món','Thao tác']} rows={(categories?.value ?? []).map(group=>[
          group.name,<div className="actions">
            <button type="button" className="secondary" aria-label={`Sửa nhóm ${group.name}`} disabled={action.busy} onClick={()=>setCategoryEdit(group)}>Sửa nhóm</button>
            <button type="button" className="secondary" aria-label={`Xóa nhóm ${group.name}`} disabled={action.busy} onClick={()=>{
              if (!window.confirm(`Xóa nhóm "${group.name}"? Nhóm phải được chuyển hoặc xóa hết món trước.`)) return;
              void action.run(async()=>{
                await request(`/menu-categories/${group.id}`,undefined,'DELETE');
                if (category===group.id) setCategory('');
                if (categoryEdit?.id===group.id) setCategoryEdit(null);
              },'Đã xóa nhóm món');
            }}>Xóa nhóm</button>
          </div>,
        ])}/>
      </details>
      <DataState source={categories}/>
      <FilterChips label="Nhóm món" value={category} change={setCategory} items={[
        {value:'',label:'Tất cả'},...(categories?.value ?? []).map((item)=>({value:item.id,label:item.name})),
      ]}/>
      <DataState source={menu} empty={!visible.length} emptyMessage="Không có món phù hợp. Thử nhóm hoặc từ khóa khác." retry={reload}/>
      <div className="menu-grid">{visible.map((item)=><article className={`menu-card ${item.is_available ? '' : 'unavailable'}`} key={item.id}>
        <div className="menu-photo"><span aria-hidden="true">{item.name.slice(0,1)}</span>{item.image_url &&
          <img src={item.image_url} alt={item.name} loading="lazy" onError={(e)=>{e.currentTarget.hidden=true;}}/>}
          <span className={`tag ${item.is_available ? 'available' : ''}`}>{item.is_available ? 'Đang phục vụ' : 'Ngừng phục vụ'}</span></div>
        <div className="menu-card-content"><small>{item.category} · {item.code}</small><h3>{item.name}</h3>
          <strong className="menu-price">{currency(item.sale_price)}</strong>
          <div className="actions"><button type="button" className="secondary" disabled={action.busy || uploading} aria-label={`Sửa ${item.name}`}
            onClick={()=>selectForEdit(item,true)}>Sửa</button>
            <button type="button" className="secondary" disabled={action.busy} onClick={()=>void action.run(()=>
              request(`/menu-items/${item.id}`,{is_available:!item.is_available},'PATCH'))}>
              {item.is_available ? 'Ngừng phục vụ' : 'Mở bán lại'}</button>
            <button type="button" className="secondary" disabled={action.busy || uploading} aria-label={`Xóa món ${item.name}`} onClick={()=>{
              if (!window.confirm(`Xóa món "${item.name}" khỏi thực đơn?`)) return;
              void action.run(async()=>{
                await request(`/menu-items/${item.id}`,undefined,'DELETE');
                if (edit?.id===item.id) selectForEdit(null,false);
              },'Đã xóa món khỏi thực đơn');
            }}>Xóa món</button></div>
        </div>
      </article>)}</div>
    </Panel>
    {editorOpen && <MenuEditor title={edit ? `Sửa món · ${edit.name}` : 'Thêm món mới'} busy={action.busy || uploading} onClose={()=>selectForEdit(null,false)}>
      <form key={edit?.id ?? 'new'} className="fields" aria-busy={action.busy || uploading} onSubmit={(e)=>{
        e.preventDefault();const form=e.currentTarget;const body=formValues(form);
        void action.run(async()=>{
          await request(edit ? `/menu-items/${edit.id}` : '/menu-items',
            {...body,is_available:body.is_available==='on',image_url:imageUrl.trim() || null},edit ? 'PATCH' : 'POST');
          selectForEdit(null,false);
        });
      }}>
        <Field label="Mã món"><input name="code" defaultValue={edit?.code} required maxLength={24}/></Field>
        <Field label="Tên món"><input name="name" defaultValue={edit?.name} required maxLength={120}/></Field>
        <Field label="Nhóm món"><select name="category_id" defaultValue={edit?.category_id ?? ''} required><option value="">Chọn nhóm</option>
          {categories?.value?.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Giá bán (VNĐ)"><input name="sale_price" type="number" min="1" step="1" defaultValue={edit?.sale_price} required/></Field>
        <Field label="Mô tả"><input name="description" defaultValue={edit?.description ?? ''} maxLength={1000}/></Field>
        <Field label="Chọn ảnh món">
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={uploading || action.busy} onChange={handleFileChange}/>
        </Field>
        {previewSrc && <>
          <img className="menu-preview" src={previewSrc} alt="Xem trước ảnh món"/>
          <button type="button" className="secondary" disabled={action.busy || uploading} onClick={()=>{
            setImageUrl('');
            setLocalPreview(null);
            setUploadError(null);
          }}>Xóa ảnh hiện tại</button>
        </>}
        {uploading && <span className="muted">Đang tải ảnh lên...</span>}
        <label className="check"><input type="checkbox" name="is_available" defaultChecked={edit?.is_available ?? true}/> Đang phục vụ</label>
        <button disabled={action.busy || uploading}>{action.busy ? 'Đang lưu…' : edit ? 'Lưu món' : 'Thêm món'}</button>
        <button type="button" className="secondary" disabled={action.busy || uploading} onClick={()=>selectForEdit(null,false)}>Đóng</button>
      </form>
      <Feedback error={uploadError ?? action.error}/>
    </MenuEditor>}
  </>;
}

const vietnamDate=(offset:number)=>new Date(Date.now()+7*3_600_000+offset*86_400_000).toISOString().slice(0,10);
// Report periods are calendar dates, not instants to shift into a local timezone.
const reportDate=calendarDate;

function RevenueChart({series}: {series:Report['series']}) {
  if (!series.length) return <p className="empty">Chưa phát sinh doanh thu trong kỳ đã chọn.</p>;
  const max=Math.max(1,...series.map((item)=>Number(item.revenue)));
  const points=series.map((item,index)=>({
    x:40+index*640/Math.max(1,series.length-1),y:200-Number(item.revenue)*165/max,item,
  }));
  const line=points.map((point)=>`${point.x},${point.y}`).join(' ');
  const compactLabels=new Set([0,Math.round((points.length-1)/2),points.length-1]);
  return <div className="revenue-chart"><svg viewBox="0 0 720 240" role="img" aria-label="Biểu đồ doanh thu theo kỳ đã chọn">
    <defs><linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2563eb" stopOpacity=".2"/><stop offset="100%" stopColor="#2563eb" stopOpacity="0"/></linearGradient></defs>
    {[0,1,2,3].map((step)=><g key={step}><line x1="40" x2="680" y1={200-step*55} y2={200-step*55} className="chart-grid"/>
      <text x="0" y={203-step*55}>{new Intl.NumberFormat('vi-VN',{notation:'compact',maximumFractionDigits:1}).format(max*step/3)}</text></g>)}
    {points.length>1 && <polygon points={`40,200 ${line} 680,200`} className="chart-area"/>}
    <polyline points={line} className="chart-line"/>
    {points.map(({x,y,item},index)=><g key={item.period}>
      <circle cx={x} cy={y} r={4} className="chart-dot"><title>{reportDate(item.period)} · {currency(item.revenue)}</title></circle>
      {(index===0 || index===points.length-1 || (points.length<=8)) && <text className={`chart-date-label${compactLabels.has(index) ? ' chart-date-compact' : ''}`}
        x={x} y="225" textAnchor={index===0 ? 'start' : index===points.length-1 ? 'end' : 'middle'}>{reportDate(item.period)}</text>}
    </g>)}
  </svg></div>;
}

export function Reports({refresh,reload}:ScreenProps) {
  const [filter,setFilter]=useState({from:vietnamDate(0),to:vietnamDate(1),group:'day'});
  const [draft,setDraft]=useState({...filter,from:calendarDate(filter.from),to:calendarDate(filter.to)});
  const [dateError,setDateError]=useState('');
  const [exporting,setExporting]=useState<'xlsx' | 'pdf' | null>(null);
  const [exportError,setExportError]=useState<string | null>(null);
  const normalizeDateFilter=(field:'from'|'to',value:string)=>{
    try {
      const normalized=calendarDate(parseDate(value));
      setDraft((current)=>({...current,[field]:normalized}));
    } catch { /* Keep invalid or incomplete input available for correction. */ }
  };
  const data=useData<Report>(`/reports/revenue?${new URLSearchParams(filter)}`,refresh);
  const peakHoursData=useData<PeakHoursReport>(`/reports/peak-hours?${new URLSearchParams({from:filter.from,to:filter.to})}`,refresh);
  const report=data?.value;
  const peakHours=peakHoursData?.value;
  const maxVisits=peakHours?.hours.reduce((m,item)=>Math.max(m,item.visits),1) ?? 1;
  const totalVisits=peakHours?.hours.reduce((sum,item)=>sum+item.visits,0) ?? 0;
  const handleExport = async (format: 'xlsx' | 'pdf') => {
    let next: { from: string; to: string; group: string };
    try {
      next = {
        from: parseDate(draft.from),
        to: parseDate(draft.to),
        group: draft.group,
      };
    } catch (err) {
      setDateError(err instanceof Error ? err.message : 'Ngày không hợp lệ');
      return;
    }
    setDateError('');
    setExportError(null);
    setDraft({ ...next, from: calendarDate(next.from), to: calendarDate(next.to) });
    setFilter(next);
    setExporting(format);
    try {
      const query = new URLSearchParams({ ...next, format });
      await downloadFile(`/reports/export?${query}`, `bao-cao-doanh-thu-${next.from}-${next.to}.${format}`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Không thể xuất báo cáo');
    } finally {
      setExporting(null);
    }
  };
  const tables=useData<Table[]>('/tables',refresh);
  const duration=Date.parse(filter.to)-Date.parse(filter.from);
  const previousFilter={...filter,from:new Date(Date.parse(filter.from)-duration).toISOString().slice(0,10),to:filter.from};
  const previous=useData<Report>(`/reports/revenue?${new URLSearchParams(previousFilter)}`,refresh);
  const average=(value:Report)=>Number(value.invoices) ? Number(value.revenue)/Number(value.invoices) : 0;
  const comparison=(value:number,prior:number|undefined)=>prior ? {
    text:`${value>=prior ? '↑' : '↓'} ${Math.abs((value-prior)/prior*100).toLocaleString('vi-VN',{maximumFractionDigits:1})}% so với kỳ trước`,
    className:value>=prior ? 'positive' : 'negative',
  } : {text:'Chưa có dữ liệu kỳ trước',className:''};
  const metrics=report ? [
    {label:filter.from===vietnamDate(0) && filter.to===vietnamDate(1) ? 'Doanh thu hôm nay' : 'Doanh thu trong kỳ',value:currency(report.revenue),icon:'wallet',tone:'blue',...comparison(Number(report.revenue),previous?.value ? Number(previous.value.revenue) : undefined)},
    {label:'Số hóa đơn',value:report.invoices,icon:'cashier',tone:'purple',...comparison(Number(report.invoices),previous?.value?.invoices)},
    {label:'Giá trị trung bình',value:currency(Number(report.invoices) ? BigInt(report.revenue)/BigInt(report.invoices) : 0n),icon:'trend',tone:'orange',...comparison(average(report),previous?.value ? average(previous.value) : undefined)},
    {label:'Bàn đang phục vụ',value:`${report.occupied_tables}${tables?.value ? ` / ${tables.value.length}` : ''}`,icon:'tables',tone:'green',
      text:tables?.value?.length ? `${Math.round(report.occupied_tables/tables.value.length*100)}% công suất` : 'Theo số bàn hiện có',className:''},
  ] : [];
  return <>
    <HeaderActions><details className="report-options"><summary>Tùy chọn kỳ báo cáo</summary>
    <Panel title="Kỳ báo cáo" className="report-filters" description="Theo giờ Việt Nam · ngày kết thúc không tính vào kỳ.">
      <form className="fields" onSubmit={(e)=>{
        e.preventDefault();
        const submitted=formValues(e.currentTarget);
        try {
          const next={
            from:parseDate(submitted.from),
            to:parseDate(submitted.to),
            group:submitted.group || draft.group,
          };
          setDraft({...next,from:calendarDate(next.from),to:calendarDate(next.to)});
          setFilter(next);setDateError('');
        } catch (error) {setDateError(error instanceof Error ? error.message : 'Ngày không hợp lệ');}
      }}>
        <Field label="Từ ngày"><input type="text" inputMode="text" placeholder="dd/mm/yyyy" maxLength={10} name="from" value={draft.from} required onChange={(e)=>setDraft((prev)=>({...prev,from:e.target.value}))} onBlur={(e)=>normalizeDateFilter('from',e.target.value)}/></Field>
        <Field label="Đến trước ngày"><input type="text" inputMode="text" placeholder="dd/mm/yyyy" maxLength={10} name="to" value={draft.to} required onChange={(e)=>setDraft((prev)=>({...prev,to:e.target.value}))} onBlur={(e)=>normalizeDateFilter('to',e.target.value)}/></Field>
        <Field label="Nhóm theo"><select name="group" value={draft.group} onChange={(e)=>setDraft((prev)=>({...prev,group:e.target.value}))}>
          <option value="day">Ngày</option><option value="week">Tuần</option><option value="month">Tháng</option></select></Field>
        <button disabled={data?.loading}>Xem báo cáo</button>
        <button type="button" className="secondary" disabled={exporting !== null} onClick={() => void handleExport('xlsx')}>
          {exporting === 'xlsx' ? 'Đang xuất Excel...' : 'Xuất Excel (.xlsx)'}
        </button>
        <button type="button" className="secondary" disabled={exporting !== null} onClick={() => void handleExport('pdf')}>
          {exporting === 'pdf' ? 'Đang xuất PDF...' : 'Xuất PDF (.pdf)'}
        </button>
      </form>
      <Feedback error={exportError || dateError || undefined}/>
    </Panel></details></HeaderActions>
    <DataState source={data} retry={reload}/>
    {peakHoursData?.error && <Feedback error={peakHoursData.error}/>}
    {report && <>
      <div className="metrics">{metrics.map((metric)=><article key={metric.label}>
        <small>{metric.label}</small><span className={`metric-icon ${metric.tone}`}><Icon name={metric.icon as IconName}/></span>
        <strong>{metric.value}</strong><span className={`metric-footnote ${metric.className}`}>{metric.text}</span>
      </article>)}</div>
      <div className="reports-grid">
        <Panel title="Doanh thu" description={`${report.guests} khách đã phục vụ trong kỳ`} actions={<FilterChips label="Nhóm biểu đồ" value={filter.group}
          change={(group)=>{setFilter({...filter,group});setDraft({...draft,group});}}
          items={[{value:'day',label:'Ngày'},{value:'week',label:'Tuần'},{value:'month',label:'Tháng'}]}/>}>
          <RevenueChart series={report.series}/>
        </Panel>
        <Panel title="Món bán chạy" description="Số lượng món theo kỳ báo cáo đã chọn.">
          {!report.top_items.length && <p className="empty">Chưa có món bán trong kỳ.</p>}
          <ol className="top-items">{report.top_items.map((item,index)=><li key={item.item_name}>
            <span className="item-rank">{index+1}</span><div><strong>{item.item_name}</strong><small>{item.quantity} phần</small></div>
          </li>)}</ol>
        </Panel>
      </div>
      <details className="report-detail"><summary>Chi tiết doanh thu</summary><Panel title="Chi tiết doanh thu"><Grid columns={['Kỳ','Hóa đơn','Doanh thu']} rows={report.series.map((item)=>[
        reportDate(item.period),item.invoices,currency(item.revenue),
      ])}/></Panel></details>
    </>}
    {peakHours && <Panel title="Khung giờ cao điểm (Giờ Việt Nam · Asia/Ho_Chi_Minh)">
      <p className="muted">Đơn vị: {peakHours.unit}{totalVisits === 0 ? ' · Không có lượt phục vụ trong kỳ đã chọn.' : ''}</p>
      <div className="peak-chart" role="img" aria-label="Biểu đồ lượt phục vụ theo 24 khung giờ Việt Nam">
        {peakHours.hours.map((item) => {
          const hh = String(item.hour).padStart(2, '0');
          const heightPct = item.visits === 0 ? 0 : Math.max(8, Math.round((100 * item.visits) / maxVisits));
          return (
            <div key={item.hour} className="peak-col" title={`${hh}:00–${hh}:59: ${item.visits} lượt phục vụ`}>
              <span className="peak-count">{item.visits}</span>
              <div className="peak-track">
                <div className="peak-bar" style={{ height: `${heightPct}%` }} />
              </div>
              <span className="peak-hour">{hh}:00</span>
            </div>
          );
        })}
      </div>
      <Grid columns={['Khung giờ','Lượt phục vụ']} rows={peakHours.hours.map((item)=>{
        const hh=String(item.hour).padStart(2,'0');
        return [`${hh}:00–${hh}:59`, item.visits];
      })}/>
    </Panel>}
  </>;
}
