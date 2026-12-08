import { Router } from 'express';
import { z } from 'zod';
import { permit } from './auth.js';
import type { Publish } from './catalog.js';
import type { Connection, Database } from './db.js';
import { HttpError, id as positiveId, lockRequest, makeCode, requireRow } from './http.js';

const id = z.string().regex(/^[1-9][0-9]{0,18}$/).pipe(positiveId);
const quantity = z.string().regex(/^\d{1,11}(\.\d{1,3})?$/,'Số thực đếm phải từ 0, tối đa 3 chữ số thập phân');
const normalizeQuantity = (value:string) => { const [whole,fraction='']=value.split('.');return `${BigInt(whole)}.${fraction.padEnd(3,'0')}`; };
const stockVersion = z.string().regex(/^\d{1,19}$/).pipe(z.string().refine(value=>BigInt(value)<=9223372036854775807n)).transform(value=>BigInt(value).toString());
const draft = z.object({
  note:z.string().trim().max(1000).default(''),
  items:z.array(z.object({
    ingredient_id:id,
    actual_qty:quantity.transform(normalizeQuantity),
    stock_version:stockVersion,
    reason:z.string().trim().max(500).default(''),
  })).min(1,'Nhập số thực đếm cho ít nhất một nguyên liệu').max(500),
});
const version = z.number().int().positive().max(2147483647);
const sortedItems = (items:z.infer<typeof draft>['items']) => {
  if(new Set(items.map(item=>item.ingredient_id)).size!==items.length) throw new HttpError(400,'Mỗi nguyên liệu chỉ xuất hiện một lần trên phiếu kiểm kê');
  return [...items].sort((a,b)=>a.ingredient_id.length-b.ingredient_id.length || a.ingredient_id.localeCompare(b.ingredient_id));
};
const headerSql = `SELECT c.*,creator.full_name AS created_by_name,confirmer.full_name AS confirmed_by_name
  FROM stock_counts c JOIN employees creator ON creator.id=c.created_by LEFT JOIN employees confirmer ON confirmer.id=c.confirmed_by`;
async function details(tx:Connection,countId:string) {
  const {request_payload:_payload,...header}=requireRow((await tx.query(`${headerSql} WHERE c.id=$1 FOR SHARE OF c`,[countId])).rows[0]);
  const items=(await tx.query('SELECT * FROM stock_count_items WHERE count_id=$1 ORDER BY ingredient_id',[countId])).rows;
  return {...header,items};
}
async function saveLines(tx:Connection,countId:string,items:z.infer<typeof draft>['items']) {
  for(const item of items) {
    const ingredient=requireRow((await tx.query('SELECT * FROM ingredients WHERE id=$1 FOR UPDATE',[item.ingredient_id])).rows[0]);
    if(ingredient.deleted_at) throw new HttpError(409,`${ingredient.name} đã bị xóa. Hãy bỏ nguyên liệu khỏi phiếu`);
    if(ingredient.stock_version!==item.stock_version) throw new HttpError(409,`${ingredient.name}: tồn hoặc đơn vị đã thay đổi. Hãy lấy tồn mới và kiểm đếm lại`);
    await tx.query(`INSERT INTO stock_count_items(count_id,ingredient_id,ingredient_code,ingredient_name,unit,expected_qty,actual_qty,stock_version,reason)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[countId,item.ingredient_id,ingredient.code,ingredient.name,ingredient.unit,ingredient.stock_qty,item.actual_qty,item.stock_version,item.reason]);
  }
}

export function stockCountRoutes(db:Database,publish:Publish) {
  const router=Router();const read=permit('MANAGER','CHEF');
  const changed=(countId:string)=>publish('INVENTORY_UPDATED_EVENT',{count_id:countId,kind:'COUNT'},['MANAGER','CHEF']);
  router.get('/stock-counts',read,async(_req,res)=>{
    res.json((await db.query(`SELECT c.id,c.code,c.created_at,c.updated_at,c.created_by,c.note,c.status,c.version,c.confirmed_at,c.confirmed_by,
      creator.full_name AS created_by_name,confirmer.full_name AS confirmed_by_name,
      (SELECT count(*)::int FROM stock_count_items d WHERE d.count_id=c.id) AS item_count,
      (SELECT count(*)::int FROM stock_count_items d WHERE d.count_id=c.id AND d.difference_qty<>0) AS changed_count
      FROM stock_counts c JOIN employees creator ON creator.id=c.created_by LEFT JOIN employees confirmer ON confirmer.id=c.confirmed_by
      ORDER BY c.id DESC LIMIT 100`)).rows);
  });
  router.get('/stock-counts/:id',read,async(req,res)=>res.json(await db.transaction(tx=>details(tx,id.parse(req.params.id)))));
  router.post('/stock-counts',read,async(req,res)=>{
    const b=draft.extend({request_id:z.uuid()}).parse(req.body);const items=sortedItems(b.items);
    const payload=JSON.stringify({note:b.note,items});
    const result=await db.transaction(async tx=>{
      await lockRequest(tx,b.request_id);
      const old=(await tx.query('SELECT *,request_payload=$2::jsonb AS same_request FROM stock_counts WHERE request_id=$1',[b.request_id,payload])).rows[0];
      if(old) {
        if(old.created_by!==req.actor.id || !old.same_request) throw new HttpError(409,'Mã yêu cầu đã được dùng');
        return {id:old.id as string,created:false};
      }
      const saved=(await tx.query('INSERT INTO stock_counts(code,request_id,request_payload,created_by,note) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [makeCode('PKK'),b.request_id,payload,req.actor.id,b.note])).rows[0];
      await saveLines(tx,saved.id,items);
      return {id:saved.id as string,created:true};
    });
    if(result.created)changed(result.id);
    res.status(result.created?201:200).json(await db.transaction(tx=>details(tx,result.id)));
  });
  router.patch('/stock-counts/:id',read,async(req,res)=>{
    const countId=id.parse(req.params.id);const b=draft.extend({version}).parse(req.body);const items=sortedItems(b.items);
    await db.transaction(async tx=>{
      const current=requireRow((await tx.query('SELECT * FROM stock_counts WHERE id=$1 FOR UPDATE',[countId])).rows[0]);
      if(req.actor.role_code!=='MANAGER' && current.created_by!==req.actor.id)throw new HttpError(403,'Chỉ được sửa phiếu nháp do mình lập');
      if(current.status!=='DRAFT')throw new HttpError(409,'Phiếu đã xác nhận, không thể sửa');
      if(current.version!==b.version)throw new HttpError(409,'Phiếu đã thay đổi. Hãy tải lại phiếu trước khi sửa');
      await tx.query('DELETE FROM stock_count_items WHERE count_id=$1',[countId]);
      await saveLines(tx,countId,items);
      await tx.query('UPDATE stock_counts SET note=$2,updated_at=now(),version=version+1 WHERE id=$1',[countId,b.note]);
    });
    changed(countId);res.json(await db.transaction(tx=>details(tx,countId)));
  });
  router.post('/stock-counts/:id/confirm',permit('MANAGER'),async(req,res)=>{
    const countId=id.parse(req.params.id);const b=z.object({request_id:z.uuid(),version}).parse(req.body);
    const created=await db.transaction(async tx=>{
      await lockRequest(tx,b.request_id);
      const current=requireRow((await tx.query('SELECT * FROM stock_counts WHERE id=$1 FOR UPDATE',[countId])).rows[0]);
      if(current.status==='CONFIRMED') {
        if(current.confirm_request_id===b.request_id && current.confirmed_by===req.actor.id && current.version===b.version+1)return false;
        throw new HttpError(409,'Phiếu kiểm kê đã được xác nhận');
      }
      if(current.version!==b.version)throw new HttpError(409,'Phiếu đã thay đổi. Hãy tải lại trước khi xác nhận');
      const items=(await tx.query('SELECT * FROM stock_count_items WHERE count_id=$1 ORDER BY ingredient_id',[countId])).rows;
      if(!items.length)throw new HttpError(400,'Phiếu chưa có nguyên liệu được kiểm kê');
      for(const item of items) {
        const ingredient=requireRow((await tx.query('SELECT * FROM ingredients WHERE id=$1 FOR UPDATE',[item.ingredient_id])).rows[0]);
        if(ingredient.deleted_at || ingredient.stock_version!==item.stock_version || ingredient.unit!==item.unit || ingredient.stock_qty!==item.expected_qty)
          throw new HttpError(409,`${item.ingredient_name}: tồn hoặc đơn vị đã thay đổi. Hãy sửa phiếu, lấy tồn mới và kiểm đếm lại`);
        if(Number(item.difference_qty)!==0 && !item.reason && !current.note)throw new HttpError(400,`${item.ingredient_name}: cần ghi chú nguyên nhân chênh lệch`);
        await tx.query('UPDATE ingredients SET stock_qty=$2 WHERE id=$1',[item.ingredient_id,item.actual_qty]);
      }
      await tx.query(`UPDATE stock_counts SET status='CONFIRMED',version=version+1,updated_at=now(),confirmed_at=now(),confirmed_by=$2,confirm_request_id=$3 WHERE id=$1`,[countId,req.actor.id,b.request_id]);
      return true;
    });
    if(created)changed(countId);
    res.json(await db.transaction(tx=>details(tx,countId)));
  });
  return router;
}
