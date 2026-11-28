import { useRef,useState } from 'react';
import { dateTime,request,useData } from './api';
import { Feedback,Field,formValues,Grid,Panel,useAction,type ScreenProps } from './ui';

type Ingredient = { id:string; code:string; name:string; unit:string; stock_qty:string; safety_qty:string; low_stock:boolean };
type StockLine = { ingredient_id:string; quantity:string; unit_cost:string; key:number };
type StockMove = { id:string; code:string; created_at:string; supplier_name?:string; reason?:string; items:{ ingredient_id:string|number;quantity:string|number }[] };

export function Inventory({refresh,reload,manage}: ScreenProps & {manage:boolean}) {
  const data=useData<Ingredient[]>('/ingredients',refresh);
  const [receiving,setReceiving]=useState(manage);
  const [edit,setEdit]=useState<Ingredient | null>(null);
  const [actual,setActual]=useState<Record<string,string>>({});
  const [lines,setLines]=useState<StockLine[]>([{ ingredient_id:'',quantity:'',unit_cost:'',key:0 }]);
  const nextKey=useRef(1);
  const pending=useRef<{ key:string; id:string } | null>(null);
  const action=useAction(reload);
  const path=receiving ? '/stock-receipts' : '/stock-issues';
  const moves=useData<StockMove[]>(path,refresh);
  const ingredients=data?.value ?? [];
  function updateLine(key:number,change:Partial<StockLine>) {
    setLines((before)=>before.map((line)=>line.key===key ? { ...line,...change } : line));
  }
  return <>
    <Feedback error={data?.error ?? moves?.error ?? action.error} message={action.message}/>
    <Panel title="Tồn kho nguyên liệu">
      <Grid columns={['Mã / Tên','Đơn vị','Tồn','Ngưỡng','Cảnh báo',...(manage?['Thực đếm','Chênh lệch','']:[])]} rows={ingredients.map((item) => [
        <>{item.name}<small>{item.code}</small></>,item.unit,item.stock_qty,item.safety_qty,item.low_stock ? <span className="tag">Sắp hết</span> : 'Bình thường',
        ...(manage ? [
          <input aria-label={`Thực đếm ${item.name}`} type="number" min="0" step=".001" value={actual[item.id] ?? ''} onChange={(e) => setActual({ ...actual,[item.id]:e.target.value })}/>,
          actual[item.id] && Number(actual[item.id])>=0 ? (Number(actual[item.id])-Number(item.stock_qty)).toFixed(3) : '—',
          <button className="secondary" onClick={() => setEdit(item)}>Sửa</button>,
        ] : []),
      ])}/>
      {manage && <form key={edit?.id ?? 'add'} className="fields" onSubmit={(e) => {
        e.preventDefault();const form=e.currentTarget;const b=formValues(form);
        void action.run(async () => {
          await request(edit ? `/ingredients/${edit.id}` : '/ingredients',b,edit ? 'PATCH' : 'POST');
          setEdit(null);form.reset();
        });
      }}>
        <Field label="Mã nguyên liệu"><input name="code" defaultValue={edit?.code} required/></Field>
        <Field label="Tên nguyên liệu"><input name="name" defaultValue={edit?.name} required/></Field>
        <Field label="Đơn vị tính"><input name="unit" defaultValue={edit?.unit} required/></Field>
        <Field label="Ngưỡng an toàn"><input name="safety_qty" type="number" min="0" step=".001" defaultValue={edit?.safety_qty ?? '0'} required/></Field>
        <button disabled={action.busy}>{edit ? 'Lưu nguyên liệu' : 'Thêm nguyên liệu'}</button>
        {edit && <button type="button" className="secondary" onClick={() => setEdit(null)}>Đóng</button>}
      </form>}
    </Panel>
    <Panel title={receiving ? 'Phiếu nhập kho' : 'Phiếu xuất kho'}>
      {manage && <label className="check"><input type="checkbox" checked={receiving} onChange={(e) => setReceiving(e.target.checked)}/> Nhập kho</label>}
      <form key={path} onSubmit={(e) => {
        e.preventDefault();const form=e.currentTarget;const b=formValues(form);
        const payload=receiving ? { supplier_name:b.context, items:lines.map(({ ingredient_id,quantity,unit_cost })=>({ ingredient_id,quantity,unit_cost })) }
          : { reason:b.context,items:lines.map(({ ingredient_id,quantity })=>({ ingredient_id,quantity })) };
        const key=path+JSON.stringify(payload);
        if (pending.current?.key!==key) pending.current={ key,id:crypto.randomUUID() };
        const id=pending.current.id;
        void action.run(async () => {
          await request(path,{ ...payload,request_id:id });
          pending.current=null;form.reset();setLines([{ ingredient_id:'',quantity:'',unit_cost:'',key:nextKey.current++ }]);
        });
      }}>
        <Field label={receiving ? 'Nhà cung cấp' : 'Lý do xuất'}><input name="context" required/></Field>
        {lines.map((line)=><div className="fields" key={line.key}>
          <Field label="Nguyên liệu"><select required value={line.ingredient_id} onChange={(e)=>updateLine(line.key,{ingredient_id:e.target.value})}>
            <option value="">Chọn nguyên liệu</option>{ingredients.map((item)=><option key={item.id} value={item.id}>{item.name} · {item.unit}</option>)}
          </select></Field>
          <Field label="Số lượng"><input type="number" min=".001" step=".001" required value={line.quantity} onChange={(e)=>updateLine(line.key,{quantity:e.target.value})}/></Field>
          {receiving && <Field label="Đơn giá nhập"><input required type="number" min="0" step="1" value={line.unit_cost} onChange={(e)=>updateLine(line.key,{unit_cost:e.target.value})}/></Field>}
          {lines.length>1 && <button type="button" className="secondary" onClick={()=>setLines(lines.filter((item)=>item.key!==line.key))}>Bỏ dòng</button>}
        </div>)}
        <div className="actions"><button type="button" className="secondary" onClick={() =>
          setLines([...lines,{ ingredient_id:'',quantity:'',unit_cost:'',key:nextKey.current++ }])}>Thêm dòng</button>
          <button disabled={action.busy}>Ghi nhận phiếu</button></div>
      </form>
      <h3>Lịch sử</h3>
      <Grid columns={['Mã','Thời điểm','Nhà cung cấp / Lý do','Chi tiết']} rows={(moves?.value ?? []).map((move)=>[
        move.code,dateTime(move.created_at),move.supplier_name ?? move.reason,move.items.map((line)=>{
          const ingredient=ingredients.find((item)=>item.id===String(line.ingredient_id));
          return `${ingredient?.name ?? line.ingredient_id}: ${line.quantity} ${ingredient?.unit ?? ''}`;
        }).join(' · '),
      ])}/>
    </Panel>
  </>;
}
