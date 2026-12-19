import {describe,it,expect,vi} from 'vitest';
import {MaterialInventory} from './material-inventory';
import {applyDeliveryUsage} from './service-delivery/dashboard-materials';
import {auditOrder,deliveryRow} from './service-delivery/model';
const id='11111111-1111-4111-8111-111111111111';
const entry={kind:'received',material_id:id,mutation_id:id,date:'2026-09-01',quantity:2,reference:''};
describe('Material inventory',()=>{
 it.each([
  [false,'inventory_entries','quantity'],[true,'inventory_effective_entries','reported_quantity']
 ])('scopes balances to the project with the Inventory sheet schema enabled=%s',async(enabled,entries,quantity)=>{
  const query=vi.fn().mockResolvedValueOnce([{id}]).mockResolvedValueOnce([{enabled}]).mockResolvedValue([]);
  const inventory=new MaterialInventory({query} as any);
  expect(await inventory.list(id,'2026-10')).toEqual({rows:[],history:[],requestHistory:[]});
  expect(query.mock.calls[0][0]).toBe('SELECT id,code FROM projects WHERE id=$1');
  expect(query.mock.calls[2][0]).toContain(`LEFT JOIN ${entries} e`);
  expect(query.mock.calls[3][0]).toContain(`e.${quantity}::float8`);
  for(const call of query.mock.calls.slice(2)){expect(call[0]).toContain('m.project_id=$1');expect(call[1][0]).toBe(id);}
 });
 it('allows adding materials to newly created projects',async()=>{
  const query=vi.fn().mockResolvedValue([{id}]);
  await new MaterialInventory({query} as any).create(id,{kind:'material',name:'Cable',unit:'Meter',item_code:'100'},id);
  expect(query.mock.calls[1][1]).toEqual([id,'100','Cable','Meter']);
 });
 it('rejects invalid quantities, dates and manual usage before writing',async()=>{
  const db={query:vi.fn().mockResolvedValue([{id}]),transaction:vi.fn()};const inventory=new MaterialInventory(db as any);
  for(const patch of [{quantity:-1},{quantity:0},{quantity:NaN},{quantity:'2'},{quantity:1.12345},{date:'2026-02-30'},{kind:'used'},{kind:'unknown'}])await expect(inventory.create(id,{...entry,...patch},id)).rejects.toThrow();
  expect(db.transaction).not.toHaveBeenCalled();
 });
 it('rejects missing projects and invalid months',async()=>{
  const db={query:vi.fn().mockResolvedValue([])};const inventory=new MaterialInventory(db as any);
  await expect(inventory.list(id,'2026-13')).rejects.toThrow('month');expect(db.query).not.toHaveBeenCalled();
  await expect(inventory.list(id,'2026-09')).rejects.toThrow('Project not found');
 });
 it('returns a repeated stock receipt without adding it again',async()=>{
  const query=vi.fn().mockResolvedValueOnce([{id}]).mockResolvedValueOnce([{id,...entry,actor_id:id}]);
  const inventory=new MaterialInventory({query:vi.fn().mockResolvedValue([{id}]),transaction:fn=>fn({query})} as any);
  expect(await inventory.create(id,entry,id)).toEqual({id});expect(query).toHaveBeenCalledTimes(2);
 });
 it('prevents resetting opening stock after another entry',async()=>{
  const query=vi.fn().mockResolvedValueOnce([{id}]).mockResolvedValueOnce([]).mockResolvedValueOnce([{enabled:false}]).mockResolvedValueOnce([{id}]);
  const inventory=new MaterialInventory({query:vi.fn().mockResolvedValue([{id}]),transaction:fn=>fn({query})} as any);
  await expect(inventory.create(id,{...entry,kind:'opening'},id)).rejects.toThrow('first entry');
 });
 it('corrects the selected order material, preserves the source response, and refreshes its stock balance',async()=>{
  const orderId='22222222-2222-4222-8222-222222222222',submissionId='33333333-3333-4333-8333-333333333333';
  const material={id,item_code:'10000276',name:'Cable',unit:'Meter',opening:80,received:0,used:0,faulty:0,remaining:80};
  const actor={userId:id,role:'controller'};
  const ticket={id:orderId,version:1,work_date:'2026-12-10',ticket_number:'2913505',spreadsheet_fields:{
   delivery:{actioned:'Delivered',order_type:'External',connection_type:'Home Connect'},
  }};
  const response={id:submissionId,version:2,status:'locked',ticket_id:orderId,submitted_at:'2026-12-10T14:00:00Z',
   delivery_fields:{E:'External',G:'Home Connect',AD:'100'},
  };
  const query=vi.fn(async(sql:string,params?:any[])=>{
   if(sql.startsWith('SELECT id,code FROM projects'))return [{id,code:'SERVICE_ASSURANCE'}];
   if(sql.includes('FROM inventory_materials'))return [material];
   if(sql.includes('to_regclass'))return [{enabled:true}];
   if(sql.includes('FROM inventory_sheet_balances'))return [{date:'2026-11-01'}];
   if(sql.includes('FROM assurance_tickets'))return [ticket];
   if(sql.startsWith('SELECT s.*'))return [response];
   if(sql.includes('SELECT version FROM assurance_submissions'))return [{version:response.version}];
   if(sql.startsWith('UPDATE assurance_tickets')){
    ticket.spreadsheet_fields=JSON.parse(params?.[1]);ticket.version++;
   }
   return [];
  });
  const inventory=new MaterialInventory({query,transaction:fn=>fn({query})} as any);
  const materialOrders=()=>inventory.orderUsage(id,'2026-12',id,actor);
  await expect(materialOrders()).resolves.toMatchObject([{orderNumber:'2913505',quantity:100,parts:[{column:5,quantity:100}]}]);
  expect(query.mock.calls.find(([sql])=>sql.includes('FROM assurance_tickets t'))?.[1]).toEqual([id,'2027-01-01','2026-11-01',null]);
  const correct=(quantities:Record<number,number>)=>inventory.correctOrderUsage(id,'2026-12',id,
   {orderId,version:1,submissionId,submissionVersion:2,quantities},actor);
  await expect(correct({27:60})).rejects.toThrow('outside the selected material');
  await expect(correct({5:60})).resolves.toEqual({id:orderId});
  await expect(materialOrders()).resolves.toMatchObject([{quantity:60,parts:[{column:5,quantity:60}]}]);
  await expect(correct({5:50})).rejects.toThrow('Order usage changed');
  const audit=auditOrder(ticket,[response],[]);
  expect(deliveryRow(audit)[5]).toBe(60);
  expect(applyDeliveryUsage([material],[audit],'2026-12',new Map())[0]).toMatchObject({used:60,remaining:20});
  expect(response.delivery_fields.AD).toBe('100');
  expect(query.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO audit_logs'))).toHaveLength(1);
 });
});
