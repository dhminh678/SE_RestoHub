import { StockCounts } from './stock-counts';
import { adjustStock, stockQuantity } from './stock-quantity';
import { useEffect, useRef, useState } from 'react';
import { dateTime, request, uploadIngredientImage, useData } from './api';
import type { Ingredient, StockLine, StockMove } from './types';
import { DataState, Feedback, Field, FilterChips, formValues, Grid, ModalDialog, Panel, useAction, type ScreenProps } from './ui';

const units = [
  ['kg','kg – Gạo, thịt, rau củ, hải sản'],
  ['g','g – Muối, tiêu, bột, gia vị, ớt'],
  ['chai','chai – Nước mắm, dầu ăn'],
  ['l','l – Sữa, nước sốt'],
  ['vỉ','vỉ – Trứng'],
  ['bịch','bịch – Cá viên, xúc xích, nấm, rong biển, chả cá, tokbokki'],
] as const;
export function Inventory({refresh,reload,manage}: ScreenProps & {manage:boolean}) {
  const data=useData<Ingredient[]>('/ingredients',refresh);
  const [tab,setTab]=useState('stock');
  const [countOpen,setCountOpen]=useState(false);
  const [term,setTerm]=useState('');
  const [lowOnly,setLowOnly]=useState(false);
  const [edit,setEdit]=useState<Ingredient | null>(null);
  const [editorOpen,setEditorOpen]=useState(false);
  const [imageUrl,setImageUrl]=useState('');
  const [localPreview,setLocalPreview]=useState<string | null>(null);
  const [uploading,setUploading]=useState(false);
  const [uploadError,setUploadError]=useState<string | null>(null);
  const uploadSeq=useRef(0);
  const action=useAction(reload);
  const editorAction=useAction(reload);

  useEffect(() => () => { if (localPreview) URL.revokeObjectURL(localPreview); }, [localPreview]);

  const selectForEdit = (item: Ingredient | null, open = false) => {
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
      const uploaded = await uploadIngredientImage(file);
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

  const removeImage = () => {
    uploadSeq.current += 1;
    setImageUrl('');
    setLocalPreview(null);
    setUploading(false);
    setUploadError(null);
  };

  const previewSrc = localPreview || imageUrl.trim() || null;
  const ingredients=data?.value ?? [];
  const filtered=ingredients.filter((item)=>(!lowOnly || item.low_stock) &&
    `${item.code} ${item.name}`.toLocaleLowerCase('vi').includes(term.toLocaleLowerCase('vi')));
  const lowCount=ingredients.filter((item)=>item.low_stock).length;
  return <>
    <Panel className="inventory-panel" title={manage ? 'Quản lý nguyên liệu' : 'Kho bếp'} description="Theo dõi tồn kho và lịch sử nhập xuất.">
      <FilterChips label="Khu vực kho" value={tab} change={(next)=>{setTab(next);if(next!=='stock')selectForEdit(null,false);}} items={[
        {value:'stock',label:'Tồn kho'},...(manage ? [{value:'receipts',label:'Phiếu nhập'}] : []),{value:'issues',label:'Phiếu xuất'},{value:'counts',label:'Kiểm kê'},
      ]}/>
      <Feedback busy={action.busy} error={action.error} message={action.message || (!editorOpen ? editorAction.message : '')}/>
      {tab==='stock' && <>
        <div className="inventory-toolbar">
          <Field label="Tìm nguyên liệu"><input type="search" value={term} onChange={(e)=>setTerm(e.target.value)} placeholder="Tên hoặc mã nguyên liệu…"/></Field>
          <label className="check"><input type="checkbox" checked={lowOnly} onChange={(e)=>setLowOnly(e.target.checked)}/> Chỉ nguyên liệu sắp hết</label>
          <button type="button" className="secondary" disabled={!!data?.loading || !data?.value || !!data?.error} onClick={()=>setCountOpen(true)}>Kiểm kê kho</button>
          {manage && <button type="button" disabled={action.busy} onClick={()=>selectForEdit(null,true)}>Thêm nguyên liệu</button>}
        </div>
        <div className="inventory-summary">
          <div><small>TỔNG NGUYÊN LIỆU</small><strong>{data?.value ? ingredients.length : '—'}</strong></div>
          <div><small>SẮP HẾT HÀNG</small><strong>{data?.value ? lowCount : '—'}</strong></div>
        </div>
        <Grid source={data} emptyMessage="Không có nguyên liệu phù hợp với bộ lọc."
          columns={['Mã','Tên nguyên liệu','Đơn vị tính','Tồn kho','Ngưỡng an toàn','Trạng thái',...(manage ? [''] : [])]}
          rows={filtered.map((item)=>[
            <span className="ingredient-code">{item.code}</span>,
            <div className="ingredient-name"><span className="ingredient-thumbnail"><span aria-hidden="true">{item.name.slice(0,1)}</span>
              {item.image_url && <img key={item.image_url} src={item.image_url} alt={item.name} loading="lazy" onError={(e)=>{e.currentTarget.hidden=true;}}/>}
            </span><strong>{item.name}</strong></div>,
            item.unit,<strong>{stockQuantity(item.stock_qty)}</strong>,stockQuantity(item.safety_qty),
            <span className={`tag ${item.low_stock ? 'warning' : 'available'}`}>● {item.low_stock ? 'Sắp hết' : 'Ổn định'}</span>,
            ...(manage ? [<div className="actions"><button type="button" className="secondary" disabled={action.busy} aria-label={`Sửa ${item.name}`}
              onClick={()=>selectForEdit(item,true)}>Sửa</button>
              <button type="button" className="secondary danger" disabled={action.busy} aria-label={`Xóa ${item.name}`}
                onClick={()=>{if(window.confirm(`Xóa nguyên liệu “${item.name}”? Lịch sử nhập/xuất vẫn được giữ lại.`))
                  void action.run(()=>request(`/ingredients/${item.id}`,undefined,'DELETE'),'Đã xóa nguyên liệu');}}>Xóa</button></div>] : []),
          ])}/>
        {manage && editorOpen && <ModalDialog className="ingredient-dialog" initialFocus='input[name="code"]' title={edit ? `Sửa nguyên liệu · ${edit.name}` : 'Thêm nguyên liệu'}
          busy={editorAction.busy || uploading} onClose={()=>selectForEdit(null,false)}>
          <Feedback busy={editorAction.busy} error={editorAction.error}/>
          <form key={edit?.id ?? 'new'} className="fields ingredient-editor" aria-busy={editorAction.busy || uploading} onSubmit={(e)=>{
            e.preventDefault();if(editorAction.busy || uploading)return;
            const form=e.currentTarget;const body=formValues(form);
            setUploadError(null);
            void editorAction.run(async()=>{
              await request(edit ? `/ingredients/${edit.id}` : '/ingredients',
                {...body,image_url:imageUrl.trim() || null},edit ? 'PATCH' : 'POST');
              selectForEdit(null,false);
            });
          }}>
            <Field label="Mã nguyên liệu"><input name="code" defaultValue={edit?.code} required/></Field>
            <Field label="Tên nguyên liệu"><input name="name" defaultValue={edit?.name} required/></Field>
            <Field label="Đơn vị tính"><select name="unit" aria-label="Đơn vị tính" defaultValue={edit?.unit ?? ''} required>
              <option value="" disabled>Chọn đơn vị tính</option>
              {edit && !units.some(([code])=>code===edit.unit) && <option value={edit.unit}>{edit.unit} – Đơn vị cũ (giữ nguyên)</option>}
              {units.map(([code,label])=><option key={code} value={code}>{label}</option>)}
            </select></Field>
            <Field label="Ngưỡng an toàn"><input name="safety_qty" type="number" min="0" step=".001" defaultValue={edit?.safety_qty ?? '0'} required/></Field>
            <Field label="Chọn ảnh nguyên liệu">
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={uploading || editorAction.busy} onChange={handleFileChange}/>
            </Field>
            {previewSrc && <div className="ingredient-preview-group">
              <img className="menu-preview" src={previewSrc} alt="Xem trước ảnh nguyên liệu"/>
              <button type="button" className="secondary" disabled={editorAction.busy || uploading} onClick={removeImage}>Gỡ ảnh</button>
            </div>}
            {uploading && <span className="muted">Đang tải ảnh lên...</span>}
            <button disabled={editorAction.busy || uploading}>{editorAction.busy ? 'Đang lưu…' : edit ? 'Lưu nguyên liệu' : 'Thêm nguyên liệu'}</button>
            <button type="button" className="secondary" disabled={editorAction.busy} onClick={()=>selectForEdit(null,false)}>Đóng</button>
          </form>
          <Feedback error={uploadError ?? undefined}/>
        </ModalDialog>}
      </>}
      {tab!=='stock' && <DataState source={data} retry={reload}/>}
    </Panel>
    {(tab==='receipts' || tab==='issues') && <StockPane key={tab} receiving={tab==='receipts'} ingredients={ingredients} refresh={refresh} reload={reload}/>}
    {(tab==='counts' || countOpen) && <StockCounts ingredients={ingredients} manage={manage} refresh={refresh} reload={reload}
      ready={!!data?.value && !data.loading && !data.error} showHistory={tab==='counts'} openCreate={countOpen} closeCreate={()=>setCountOpen(false)}
      created={()=>{setCountOpen(false);setTab('counts');}}/>}
  </>;
}

export function StockPane({receiving,ingredients,refresh,reload,initiallyOpen=false}: ScreenProps & {receiving:boolean;ingredients:Ingredient[];initiallyOpen?:boolean}) {
  const [formOpen,setFormOpen]=useState(initiallyOpen);
  const [historyTerm,setHistoryTerm]=useState('');
  const [lines,setLines]=useState<StockLine[]>([{ingredient_id:'',quantity:'',key:0}]);
  const nextKey=useRef(1);
  const pending=useRef<{key:string;id:string} | null>(null);
  const action=useAction(reload);
  const path=receiving ? '/stock-receipts' : '/stock-issues';
  const query=historyTerm.trim();
  const listPath=query ? `${path}?${new URLSearchParams({q:query})}` : path;
  const moves=useData<StockMove[]>(listPath,refresh);
  const updateLine=(key:number,change:Partial<StockLine>)=>setLines((current)=>current.map((line)=>line.key===key ? {...line,...change} : line));
  const selectedIds=new Set(lines.map((line)=>line.ingredient_id).filter(Boolean));
  const byId=new Map(ingredients.map((item)=>[item.id,item]));
  const lowerQuery=query.toLowerCase();
  const filteredMoves=(moves?.value ?? []).filter((move)=>{
    if (!lowerQuery) return true;
    const itemNames=move.items.map((line)=>`${line.ingredient_name ?? byId.get(String(line.ingredient_id))?.name ?? ''} ${byId.get(String(line.ingredient_id))?.code ?? ''}`).join(' ');
    return [move.code,move.supplier_name,move.reason,move.note,move.created_by_name,itemNames]
      .filter(Boolean).join(' ').toLowerCase().includes(lowerQuery);
  });
  return <Panel title={receiving ? 'Phiếu nhập kho' : 'Phiếu xuất kho'} description={receiving ? 'Ghi nhận nguyên liệu nhập từ nhà cung cấp.' : 'Ghi nhận nguyên liệu sử dụng và lý do xuất.'}
    actions={<button type="button" className="secondary" disabled={action.busy} onClick={()=>setFormOpen(!formOpen)}>
      {formOpen ? 'Đóng biểu mẫu phiếu' : receiving ? 'Tạo phiếu nhập' : 'Tạo phiếu xuất'}</button>}>
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    {lines.some(line=>line.ingredient_id && !ingredients.some(item=>item.id===line.ingredient_id)) &&
      <Feedback error="Phiếu có nguyên liệu đã bị xóa. Hãy bỏ dòng hoặc chọn nguyên liệu khác trước khi ghi nhận."/>}
    <form hidden={!formOpen} aria-busy={action.busy} onSubmit={(e)=>{
      e.preventDefault();const form=e.currentTarget;const body=formValues(form);
      const payload=receiving
        ? {supplier_name:body.context,...(body.note?.trim() ? {note:body.note.trim()} : {}),items:lines.map(({ingredient_id,quantity})=>({ingredient_id,quantity}))}
        : {reason:body.context,items:lines.map(({ingredient_id,quantity})=>({ingredient_id,quantity}))};
      const key=path+JSON.stringify(payload);
      if (pending.current?.key!==key) pending.current={key,id:crypto.randomUUID()};
      const requestId=pending.current.id;
      void action.run(async()=>{
        await request(path,{...payload,request_id:requestId});
        pending.current=null;form.reset();setLines([{ingredient_id:'',quantity:'',key:nextKey.current++}]);
      },receiving ? 'Đã ghi nhận phiếu nhập kho' : 'Đã ghi nhận phiếu xuất kho');
    }}>
      <fieldset className="stock-form-fields" disabled={action.busy}>
        <div className="fields">
          <Field label={receiving ? 'Nhà cung cấp' : 'Lý do xuất'}><input name="context" required/></Field>
          {receiving && <Field label="Ghi chú"><input name="note" maxLength={1000} placeholder="Số hóa đơn, ghi chú thêm…"/></Field>}
        </div>
        {lines.map((line)=>{
          const selected=byId.get(line.ingredient_id);
          const nextStock=selected ? adjustStock(selected.stock_qty,line.quantity,receiving) : null;
          return <div className="fields stock-line" key={line.key}>
            <Field label="Nguyên liệu"><select required aria-label="Nguyên liệu" value={line.ingredient_id} onChange={(e)=>updateLine(line.key,{ingredient_id:e.target.value})}>
              <option value="">Chọn nguyên liệu</option>{line.ingredient_id && !ingredients.some(item=>item.id===line.ingredient_id) &&
                <option value={line.ingredient_id} disabled>Nguyên liệu đã xóa – hãy chọn lại</option>}{ingredients.map((item)=><option key={item.id} value={item.id}
                disabled={item.id!==line.ingredient_id && selectedIds.has(item.id)}>{item.name} · {item.unit} (Tồn: {stockQuantity(item.stock_qty)})</option>)}
            </select></Field>
            <Field label="Số lượng"><input type="number" min=".001" step=".001" required value={line.quantity} onChange={(e)=>updateLine(line.key,{quantity:e.target.value})}/></Field>
            {selected && <small className={nextStock?.negative ? 'error' : 'muted'}>
              Tồn: {stockQuantity(selected.stock_qty)} {selected.unit}
              {nextStock && ` → Sau ${receiving ? 'nhập' : 'xuất'}: ${stockQuantity(nextStock.value)} ${selected.unit}`}
              {nextStock?.negative && ' (vượt tồn)'}
            </small>}
            {lines.length>1 && <button type="button" className="secondary" onClick={()=>setLines((current)=>current.filter((item)=>item.key!==line.key))}>Bỏ dòng</button>}
          </div>;
        })}
        <div className="actions"><button type="button" className="secondary" onClick={()=>setLines((current)=>[
          ...current,{ingredient_id:'',quantity:'',key:nextKey.current++},
        ])}>Thêm dòng</button><button type="submit" disabled={lines.some(line=>line.ingredient_id && !ingredients.some(item=>item.id===line.ingredient_id))}>{action.busy ? 'Đang ghi nhận…' : 'Ghi nhận phiếu'}</button></div>
      </fieldset>
    </form>
    <h3>Lịch sử</h3>
    <div className="inventory-toolbar">
      <Field label="Tìm phiếu"><input type="search" value={historyTerm} onChange={(e)=>setHistoryTerm(e.target.value)} placeholder="Mã phiếu, NCC / lý do, người lập, nguyên liệu…"/></Field>
      <small className="muted">Hiển thị tối đa 100 phiếu {query ? 'phù hợp ' : ''}gần nhất.</small>
    </div>
    <Grid source={moves} emptyMessage={query ? 'Không có phiếu phù hợp với bộ lọc.' : receiving ? 'Chưa có phiếu nhập kho.' : 'Chưa có phiếu xuất kho.'}
      columns={['Mã','Thời điểm','Người lập','Nhà cung cấp / Lý do','Chi tiết']} rows={filteredMoves.map((move)=>[
        move.code,dateTime(move.created_at),move.created_by_name ?? '—',
        <>{move.supplier_name ?? move.reason}{move.note && <small>{move.note}</small>}</>,
        move.items.map((line)=>{
          const ingredient=byId.get(String(line.ingredient_id));
          return `${line.ingredient_name ?? ingredient?.name ?? line.ingredient_id}: ${stockQuantity(line.quantity)} ${line.unit ?? ingredient?.unit ?? ''}`;
        }).join(' · '),
      ])}/>
  </Panel>;
}
