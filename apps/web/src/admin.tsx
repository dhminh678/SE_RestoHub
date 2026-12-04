import { useState } from 'react';
import { currency, downloadFile, request, useData } from './api';
import type { Employee,MenuCategory,MenuDetails,PeakHoursReport,Report,Role } from './types';
import { Feedback,Field,formValues,Grid,Panel,useAction,type ScreenProps } from './ui';

export const roles: Record<Role,string> = { MANAGER:'Quản lý', WAITER:'Phục vụ', CHEF:'Bếp / Pha chế', CASHIER:'Thu ngân' };

export function Staff({refresh,reload}:ScreenProps) {
  const list=useData<Employee[]>('/employees',refresh);
  const [edit,setEdit]=useState<Employee | null>(null);
  const action=useAction(reload);
  return <Panel title="Tài khoản nhân viên">
    <Feedback error={list?.error ?? action.error} message={action.message}/>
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
    <Grid columns={['Tên đăng nhập','Họ tên','Vai trò','Trạng thái','']} rows={(list?.value ?? []).map((user)=>[
      user.username,user.full_name,roles[user.role_code],user.is_active ? 'Hoạt động' : 'Đã ngừng',
      <button className="secondary" onClick={()=>setEdit(user)}>Sửa</button>,
    ])}/>
  </Panel>;
}

export function MenuAdmin({refresh,reload}:ScreenProps) {
  const [term,setTerm]=useState('');
  const menu=useData<MenuDetails[]>(`/menu-items?q=${encodeURIComponent(term)}`,refresh);
  const categories=useData<MenuCategory[]>('/menu-categories',refresh);
  const [edit,setEdit]=useState<MenuDetails | null>(null);
  const action=useAction(reload);
  return <Panel title="Thực đơn">
    <Feedback error={menu?.error ?? categories?.error ?? action.error} message={action.message}/>
    <div className="split">
      <Field label="Tìm món theo mã hoặc tên"><input type="search" value={term} onChange={(e)=>setTerm(e.target.value)}/></Field>
      <form className="fields" onSubmit={(e) => {
        e.preventDefault();const form=e.currentTarget;const b=formValues(form);
        void action.run(async()=>{await request('/menu-categories',b);form.reset();});
      }}><Field label="Tên nhóm món mới"><input name="name" required/></Field><button className="secondary" disabled={action.busy}>Thêm nhóm</button></form>
    </div>
    <Grid columns={['Mã','Tên món','Nhóm','Giá bán','Trạng thái','']} rows={(menu?.value ?? []).map((item)=>[
      item.code,item.name,item.category,currency(item.sale_price),item.is_available ? 'Đang phục vụ' : 'Đã ngừng',
      <button className="secondary" onClick={()=>setEdit(item)}>Sửa</button>,
    ])}/>
    <form key={edit?.id ?? 'new'} className="fields" onSubmit={(e) => {
      e.preventDefault();const form=e.currentTarget;const b=formValues(form);
      void action.run(async () => {
        await request(edit ? `/menu-items/${edit.id}` : '/menu-items',
          { ...b,is_available:b.is_available==='on',image_url:b.image_url || null },edit ? 'PATCH' : 'POST');
        setEdit(null);form.reset();
      });
    }}>
      <Field label="Mã món"><input name="code" defaultValue={edit?.code} required/></Field>
      <Field label="Tên món"><input name="name" defaultValue={edit?.name} required/></Field>
      <Field label="Nhóm món"><select name="category_id" defaultValue={edit?.category_id ?? ''} required><option value="">Chọn nhóm</option>
        {categories?.value?.map((category)=><option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
      <Field label="Giá bán (VNĐ)"><input name="sale_price" type="number" min="1" step="1" defaultValue={edit?.sale_price} required/></Field>
      <Field label="Mô tả"><input name="description" defaultValue={edit?.description ?? ''}/></Field>
      <Field label="URL ảnh"><input type="url" name="image_url" defaultValue={edit?.image_url ?? ''}/></Field>
      <label className="check"><input type="checkbox" name="is_available" defaultChecked={edit?.is_available ?? true}/> Đang phục vụ</label>
      <button disabled={action.busy}>{edit ? 'Lưu món' : 'Thêm món'}</button>
      {edit && <button type="button" className="secondary" onClick={()=>setEdit(null)}>Đóng</button>}
    </form>
  </Panel>;
}

const vietnamDate=(offset:number)=>new Date(Date.now()+7*3_600_000+offset*86_400_000).toISOString().slice(0,10);

export function Reports({refresh}:ScreenProps) {
  const [filter,setFilter]=useState({ from:vietnamDate(0),to:vietnamDate(1),group:'day' });
  const [exporting,setExporting]=useState<'xlsx' | 'pdf' | null>(null);
  const [exportError,setExportError]=useState<string | null>(null);
  const data=useData<Report>(`/reports/revenue?${new URLSearchParams(filter)}`,refresh);
  const peakHoursData=useData<PeakHoursReport>(`/reports/peak-hours?${new URLSearchParams({ from:filter.from,to:filter.to })}`,refresh);
  const report=data?.value;
  const peakHours=peakHoursData?.value;
  const max=report?.series.reduce((m,item)=>Math.max(m,Number(item.revenue)),1) ?? 1;
  const maxVisits=peakHours?.hours.reduce((m,item)=>Math.max(m,item.visits),1) ?? 1;
  const totalVisits=peakHours?.hours.reduce((sum,item)=>sum+item.visits,0) ?? 0;

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    setExporting(format);
    setExportError(null);
    try {
      const query = new URLSearchParams({ ...filter, format });
      await downloadFile(`/reports/export?${query}`, `bao-cao-doanh-thu-${filter.from}-${filter.to}.${format}`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Không thể xuất báo cáo');
    } finally {
      setExporting(null);
    }
  };

  return <>
    <Panel title="Kỳ báo cáo"><Feedback error={data?.error ?? peakHoursData?.error ?? exportError ?? undefined}/>
      <form className="fields" onSubmit={(e)=>{e.preventDefault();const b=formValues(e.currentTarget);setFilter({from:b.from,to:b.to,group:b.group});}}>
        <Field label="Từ ngày"><input type="date" name="from" defaultValue={filter.from} required/></Field>
        <Field label="Đến trước ngày"><input type="date" name="to" defaultValue={filter.to} required/></Field>
        <Field label="Nhóm theo"><select name="group"><option value="day">Ngày</option><option value="week">Tuần</option><option value="month">Tháng</option></select></Field>
        <button>Xem báo cáo</button>
        <button type="button" className="secondary" disabled={exporting !== null} onClick={() => void handleExport('xlsx')}>
          {exporting === 'xlsx' ? 'Đang xuất Excel...' : 'Xuất Excel (.xlsx)'}
        </button>
        <button type="button" className="secondary" disabled={exporting !== null} onClick={() => void handleExport('pdf')}>
          {exporting === 'pdf' ? 'Đang xuất PDF...' : 'Xuất PDF (.pdf)'}
        </button>
      </form>
    </Panel>
    {report && <>
      <div className="metrics">{[
        ['Doanh thu',currency(report.revenue)],['Hóa đơn',report.invoices],['Khách đã phục vụ',report.guests],['Bàn đang phục vụ',report.occupied_tables],
      ].map(([label,value])=><article key={label}><small>{label}</small><strong>{value}</strong></article>)}</div>
      <Panel title="Doanh thu theo kỳ">
        <Grid columns={['Kỳ','Hóa đơn','Doanh thu']} rows={report.series.map((item)=>[item.period,item.invoices,
          <div className="bar-value"><span className="bar" aria-hidden="true" style={{width:`${100*Number(item.revenue)/max}%`}}/>
          <span>{currency(item.revenue)}</span></div>,
        ])}/>
      </Panel>
      <Panel title="Món bán chạy"><Grid columns={['Món','Số suất']} rows={report.top_items.map((item)=>[item.item_name,item.quantity])}/></Panel>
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
              <span className="peak-hour">{hh}h</span>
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
