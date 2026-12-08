import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dateTime, request, uploadIngredientImage, useData } from './api';
import type { Ingredient, StockLine, StockMove } from './types';
import { DataState, Feedback, Field, FilterChips, formValues, Grid, Panel, useAction, type ScreenProps } from './ui';

const units = [
  ['kg','kg – Gạo, thịt, rau củ, hải sản'],
  ['g','g – Muối, tiêu, bột, gia vị, ớt'],
  ['chai','chai – Nước mắm, dầu ăn'],
  ['l','l – Sữa, nước sốt'],
  ['vỉ','vỉ – Trứng'],
  ['bịch','bịch – Cá viên, xúc xích, nấm, rong biển, chả cá, tokbokki'],
] as const;
const quantityFormat = new Intl.NumberFormat('vi-VN',{minimumFractionDigits:1,maximumFractionDigits:1});
export const stockQuantity = (value:string | number) => quantityFormat.format(Number(value));

function IngredientDialog({title,busy,onClose,children}: {title:string;busy:boolean;onClose:()=>void;children:ReactNode}) {
  const dialogRef=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=dialogRef.current!;
    const opener=document.activeElement as HTMLElement | null;
    const previousOverflow=document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('input[name="code"]')?.focus({preventScroll:true});
    document.body.style.overflow='hidden';
    return ()=>{
      if(dialog.open) dialog.close();
      document.body.style.overflow=previousOverflow;
      if(opener?.isConnected) opener.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={dialogRef} className="menu-editor-dialog ingredient-dialog" aria-label={title} aria-modal="true"
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <Panel title={title}>{children}</Panel>
  </dialog>;
}

export function Inventory({refresh,reload,manage}: ScreenProps & {manage:boolean}) {
  const data=useData<Ingredient[]>('/ingredients',refresh);
  const [tab,setTab]=useState('stock');
  const [countOpened,setCountOpened]=useState(false);
  const [term,setTerm]=useState('');
  const [lowOnly,setLowOnly]=useState(false);
  const [edit,setEdit]=useState<Ingredient | null>(null);
  const [editorOpen,setEditorOpen]=useState(false);
  const [imageUrl,setImageUrl]=useState('');
  const [localPreview,setLocalPreview]=useState<string | null>(null);
  const [uploading,setUploading]=useState(false);
  const [uploadError,setUploadError]=useState<string | null>(null);
  const uploadSeq=useRef(0);
  const [actual,setActual]=useState<Record<string,string>>({});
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
        {value:'stock',label:'Tồn kho'},...(manage ? [{value:'receipts',label:'Phiếu nhập'}] : []),{value:'issues',label:'Phiếu xuất'},
      ]}/>
      <Feedback busy={action.busy} error={action.error} message={action.message || (!editorOpen ? editorAction.message : '')}/>
      {tab==='stock' && <>
        <div className="inventory-toolbar">
          <Field label="Tìm nguyên liệu"><input type="search" value={term} onChange={(e)=>setTerm(e.target.value)} placeholder="Tên hoặc mã nguyên liệu…"/></Field>
          <label className="check"><input type="checkbox" checked={lowOnly} onChange={(e)=>setLowOnly(e.target.checked)}/> Chỉ nguyên liệu sắp hết</label>
          {manage && <button type="button" disabled={action.busy} onClick={()=>selectForEdit(null,true)}>Thêm nguyên liệu</button>}
        </div>
        <div className="inventory-summary">
          <div><small>TỔNG NGUYÊN LIỆU</small><strong>{data?.value ? ingredients.length : '—'}</strong></div>
          <div><small>SẮP HẾT HÀNG</small><strong>{data?.value ? lowCount : '—'}</strong></div>
        </div>
        <Grid source={data} emptyMessage="Không có nguyên liệu phù hợp với bộ lọc."
          columns={['Mã','Tên nguyên liệu','Đơn vị tính','Tồn kho','Trạng thái',...(manage ? [''] : [])]}
          rows={filtered.map((item)=>[
            <span className="ingredient-code">{item.code}</span>,
            <div className="ingredient-name"><span className="ingredient-thumbnail"><span aria-hidden="true">{item.name.slice(0,1)}</span>
              {item.image_url && <img key={item.image_url} src={item.image_url} alt={item.name} loading="lazy" onError={(e)=>{e.currentTarget.hidden=true;}}/>}
            </span><strong>{item.name}</strong></div>,
            item.unit,<strong>{stockQuantity(item.stock_qty)}</strong>,
            <span className={`tag ${item.low_stock ? 'warning' : 'available'}`}>● {item.low_stock ? 'Sắp hết' : 'Ổn định'}</span>,
            ...(manage ? [<div className="actions"><button type="button" className="secondary" disabled={action.busy} aria-label={`Sửa ${item.name}`}
              onClick={()=>selectForEdit(item,true)}>Sửa</button>
              <button type="button" className="secondary danger" disabled={action.busy} aria-label={`Xóa ${item.name}`}
                onClick={()=>{if(window.confirm(`Xóa nguyên liệu “${item.name}”? Lịch sử nhập/xuất vẫn được giữ lại.`))
                  void action.run(()=>request(`/ingredients/${item.id}`,undefined,'DELETE'),'Đã xóa nguyên liệu');}}>Xóa</button></div>] : []),
          ])}/>
        {manage && <details className="stock-count" onToggle={(event)=>setCountOpened(event.currentTarget.open)}><summary>Kiểm kê và ngưỡng an toàn</summary>
          {countOpened && <Grid columns={['Nguyên liệu','Ngưỡng an toàn','Thực đếm','Chênh lệch']} rows={filtered.map((item)=>[
            item.name,stockQuantity(item.safety_qty),<input aria-label={`Thực đếm ${item.name}`} type="number" min="0" step=".001" value={actual[item.id] ?? ''}
              onChange={(e)=>setActual({...actual,[item.id]:e.target.value})}/>,
            actual[item.id] && Number(actual[item.id])>=0 ? stockQuantity(Number(actual[item.id])-Number(item.stock_qty)) : '—',
          ])}/>}
        </details>}
        {manage && editorOpen && <IngredientDialog title={edit ? `Sửa nguyên liệu · ${edit.name}` : 'Thêm nguyên liệu'}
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
        </IngredientDialog>}
      </>}
      {tab!=='stock' && <DataState source={data} retry={reload}/>}
    </Panel>
    {tab!=='stock' && <StockPane key={tab} receiving={tab==='receipts'} ingredients={ingredients} refresh={refresh} reload={reload}/>}
  </>;
}

export function StockPane({receiving,ingredients,refresh,reload,initiallyOpen=false}: ScreenProps & {receiving:boolean;ingredients:Ingredient[];initiallyOpen?:boolean}) {
  const [formOpen,setFormOpen]=useState(initiallyOpen);
  const [lines,setLines]=useState<StockLine[]>([{ingredient_id:'',quantity:'',key:0}]);
  const nextKey=useRef(1);
  const pending=useRef<{key:string;id:string} | null>(null);
  const action=useAction(reload);
  const path=receiving ? '/stock-receipts' : '/stock-issues';
  const moves=useData<StockMove[]>(path,refresh);
  const updateLine=(key:number,change:Partial<StockLine>)=>setLines((current)=>current.map((line)=>line.key===key ? {...line,...change} : line));
  return <Panel title={receiving ? 'Phiếu nhập kho' : 'Phiếu xuất kho'} description={receiving ? 'Ghi nhận nguyên liệu nhập từ nhà cung cấp.' : 'Ghi nhận nguyên liệu sử dụng và lý do xuất.'}
    actions={<button type="button" className="secondary" disabled={action.busy} onClick={()=>setFormOpen(!formOpen)}>
      {formOpen ? 'Đóng biểu mẫu phiếu' : receiving ? 'Tạo phiếu nhập' : 'Tạo phiếu xuất'}</button>}>
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    {lines.some(line=>line.ingredient_id && !ingredients.some(item=>item.id===line.ingredient_id)) &&
      <Feedback error="Phiếu có nguyên liệu đã bị xóa. Hãy bỏ dòng hoặc chọn nguyên liệu khác trước khi ghi nhận."/>}
    <form hidden={!formOpen} aria-busy={action.busy} onSubmit={(e)=>{
      e.preventDefault();const form=e.currentTarget;const body=formValues(form);
      const payload=receiving ? {supplier_name:body.context,items:lines.map(({ingredient_id,quantity})=>({ingredient_id,quantity}))}
        : {reason:body.context,items:lines.map(({ingredient_id,quantity})=>({ingredient_id,quantity}))};
      const key=path+JSON.stringify(payload);
      if (pending.current?.key!==key) pending.current={key,id:crypto.randomUUID()};
      const requestId=pending.current.id;
      void action.run(async()=>{
        await request(path,{...payload,request_id:requestId});
        pending.current=null;form.reset();setLines([{ingredient_id:'',quantity:'',key:nextKey.current++}]);
      });
    }}>
      <fieldset className="stock-form-fields" disabled={action.busy}>
        <Field label={receiving ? 'Nhà cung cấp' : 'Lý do xuất'}><input name="context" required/></Field>
        {lines.map((line)=><div className="fields stock-line" key={line.key}>
          <Field label="Nguyên liệu"><select required aria-label="Nguyên liệu" value={line.ingredient_id} onChange={(e)=>updateLine(line.key,{ingredient_id:e.target.value})}>
            <option value="">Chọn nguyên liệu</option>{line.ingredient_id && !ingredients.some(item=>item.id===line.ingredient_id) &&
              <option value={line.ingredient_id} disabled>Nguyên liệu đã xóa – hãy chọn lại</option>}{ingredients.map((item)=><option key={item.id} value={item.id}>{item.name} · {item.unit}</option>)}
          </select></Field>
          <Field label="Số lượng"><input type="number" min=".001" step=".001" required value={line.quantity} onChange={(e)=>updateLine(line.key,{quantity:e.target.value})}/></Field>
          {lines.length>1 && <button type="button" className="secondary" onClick={()=>setLines((current)=>current.filter((item)=>item.key!==line.key))}>Bỏ dòng</button>}
        </div>)}
        <div className="actions"><button type="button" className="secondary" onClick={()=>setLines((current)=>[
          ...current,{ingredient_id:'',quantity:'',key:nextKey.current++},
        ])}>Thêm dòng</button><button type="submit" disabled={lines.some(line=>line.ingredient_id && !ingredients.some(item=>item.id===line.ingredient_id))}>{action.busy ? 'Đang ghi nhận…' : 'Ghi nhận phiếu'}</button></div>
      </fieldset>
    </form>
    <h3>Lịch sử</h3>
    <Grid source={moves} emptyMessage={receiving ? 'Chưa có phiếu nhập kho.' : 'Chưa có phiếu xuất kho.'}
      columns={['Mã','Thời điểm','Nhà cung cấp / Lý do','Chi tiết']} rows={(moves?.value ?? []).map((move)=>[
        move.code,dateTime(move.created_at),move.supplier_name ?? move.reason,move.items.map((line)=>{
          const ingredient=ingredients.find((item)=>item.id===String(line.ingredient_id));
          return `${line.ingredient_name ?? ingredient?.name ?? line.ingredient_id}: ${stockQuantity(line.quantity)} ${line.unit ?? ingredient?.unit ?? ''}`;
        }).join(' · '),
      ])}/>
  </Panel>;
}
