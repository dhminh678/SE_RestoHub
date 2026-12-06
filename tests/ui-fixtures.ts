import { nearReservationWindow } from './reservation-fixtures.js';
import { randomUUID } from 'node:crypto';
import type { Session } from '../apps/web/src/types.js';
import { setupTestApp, TEST_PASSWORD } from './support.js';

type TestApi = Awaited<ReturnType<typeof setupTestApp>>['api'];

export async function seedRestaurant(api: TestApi) {
  const sessions = {
    manager: await api<Session>('/auth/login',200,undefined,{username:'manager',password:TEST_PASSWORD}),
    waiter: await api<Session>('/auth/login',200,undefined,{username:'waiter',password:TEST_PASSWORD}),
    chef: await api<Session>('/auth/login',200,undefined,{username:'chef',password:TEST_PASSWORD}),
    cashier: await api<Session>('/auth/login',200,undefined,{username:'cashier',password:TEST_PASSWORD}),
  };
  const manager=sessions.manager.token,waiter=sessions.waiter.token,chef=sessions.chef.token,cashier=sessions.cashier.token;
  const main=await api('/menu-categories',201,manager,{name:'Món chính'});
  const drinks=await api('/menu-categories',201,manager,{name:'Đồ uống'});
  const dish=await api('/menu-items',201,manager,{code:'MC01',name:'Cơm gà xối mỡ',category_id:main.id,sale_price:'65000'});
  const beef=await api('/menu-items',201,manager,{code:'MC02',name:'Bò lúc lắc',category_id:main.id,sale_price:'95000'});
  const drink=await api('/menu-items',201,manager,{code:'DU01',name:'Trà tắc',category_id:drinks.id,sale_price:'25000'});
  const orange=await api('/menu-items',201,manager,{code:'DU02',name:'Nước cam',category_id:drinks.id,sale_price:'35000'});
  const ingredients=[];
  for (const [code,name,unit,safety_qty] of [['NL01','Gạo thơm','kg','2'],['NL02','Thịt gà','kg','2'],['NL03','Trà lài','kg','1']]) {
    ingredients.push(await api('/ingredients',201,manager,{code,name,unit,safety_qty}));
  }
  await api('/stock-receipts',201,manager,{request_id:randomUUID(),supplier_name:'Nhà cung cấp kiểm thử',items:[
    {ingredient_id:ingredients[0].id,quantity:'12',unit_cost:'20000'},
    {ingredient_id:ingredients[1].id,quantity:'7',unit_cost:'65000'},
    {ingredient_id:ingredients[2].id,quantity:'0.5',unit_cost:'120000'},
  ]});
  const tables=[];
  for (let i=1;i<=6;i++) tables.push(await api('/tables',201,manager,{table_number:`B0${i}`,capacity:i===3 ? 6 : 4,display_order:i}));
  const visits=[];
  for (let i=0;i<4;i++) visits.push(await api(`/tables/${tables[i].id}/visits`,201,waiter,{guest_count:2}));
  const order1=await api(`/visits/${visits[0].id}/orders`,201,waiter,{request_id:randomUUID(),send:true,items:[
    {menu_item_id:dish.id,quantity:2,note:'Ít cay, không hành'},{menu_item_id:drink.id,quantity:1,note:'Ít đá'},
  ]});
  await api(`/order-items/${order1.items[1].id}`,200,chef,{version:order1.items[1].version,action:'start'},'PATCH');
  const order2=await api(`/visits/${visits[1].id}/orders`,201,waiter,{request_id:randomUUID(),send:true,items:[{menu_item_id:beef.id,quantity:1}]});
  const cooking=await api(`/order-items/${order2.items[0].id}`,200,chef,{version:order2.items[0].version,action:'start'},'PATCH');
  await api(`/order-items/${cooking.id}`,200,chef,{version:cooking.version,action:'done'},'PATCH');
  const order4=await api(`/visits/${visits[3].id}/orders`,201,waiter,{request_id:randomUUID(),send:true,items:[{menu_item_id:orange.id,quantity:2}]});
  const quote=await api(`/visits/${visits[3].id}/invoice-preview`,200,cashier,{});
  const invoice=await api(`/visits/${visits[3].id}/checkout`,201,cashier,{
    quote_key:quote.quote_key,request_id:randomUUID(),payment_method:'CASH',cash_received:'100000',confirm_pending:true,
  });
  const window=nearReservationWindow(15);
  await api('/reservations',201,waiter,{table_id:tables[5].id,guest_name:'Khách đặt trước',guest_phone:'0900000000',guest_count:2,
    starts_at:window.start,ends_at:window.end});
  return {sessions,main,drinks,dish,beef,drink,orange,ingredients,tables,visits,order1,order2,order4,invoice};
}
