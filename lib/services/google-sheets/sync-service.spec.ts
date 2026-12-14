import {beforeEach,describe,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({query:vi.fn(),read:vi.fn(),revision:vi.fn(),save:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{query:state.query,transaction:async(fn:any)=>fn({query:state.query,transaction:async(inner:any)=>inner({query:state.query})})}}));
vi.mock('./google-client',()=>({GoogleSheetsClient:class{revision=state.revision;}}));
vi.mock('./sheet-reader',()=>({SheetReader:class{read=state.read;}}));
vi.mock('../service-delivery/service',()=>({ServiceDelivery:class{saveOrder=state.save;}}));
import {SheetSyncService} from './sync-service';
import {orderValues} from '../service-delivery/model';
const id='a1234567-1234-4123-8123-123456789012',project='b1234567-1234-4123-8123-123456789012';
const values={work_date:'2026-10-10',ticket_number:'T1',actioned:'Open'};
const record={id,project_id:project,version:1,work_date:'2026-10-10',spreadsheet_fields:{delivery:values}};
const columns=Object.keys(values).map((key,index)=>({id:key,key,index,label:key,active:true}));
const config={id:'c1234567-1234-4123-8123-123456789012',code:'SERVICE_ASSURANCE',project_id:project,month_key:'2026-10',spreadsheet_id:'sheet',tab_name:'October',columns,remote_revision:'1'};
let snapshots:any[],currentVersion:number;
beforeEach(()=>{
 vi.clearAllMocks();currentVersion=1;snapshots=[{record_id:id,remote_values:values,last_local_values:orderValues(record)}];
 state.revision.mockResolvedValue({version:'2'});state.save.mockResolvedValue({...record,version:2});
 state.read.mockResolvedValue({columns,rows:[{id,index:1,values:{...values,actioned:'Delivered'}}],identify:vi.fn()});
 state.query.mockImplementation(async(sql:string,params?:any[])=>{
  if(sql.includes('FROM assurance_tickets t'))return [record];
  if(sql.startsWith('SELECT * FROM sheet_sync_records'))return snapshots;
  if(sql.includes('SELECT id,project_id,version'))return params?.[0]===id?[{id,project_id:project,version:currentVersion}]:[];
  return [];
 });
});
const run=()=> (new SheetSyncService() as any).process(config,{userId:id,role:'controller'});
describe('incremental synchronization',()=>{
 it('skips unchanged historical spreadsheets without reading cells',async()=>{state.revision.mockResolvedValue({version:'1'});await expect(run()).resolves.toMatchObject({status:'unchanged',records:0});expect(state.read).not.toHaveBeenCalled();expect(state.save).not.toHaveBeenCalled();});
 it('skips the full local scan when both checkpoints match',async()=>{
  state.revision.mockResolvedValue({version:'1'});
  state.query.mockResolvedValueOnce([{checkpoint:'same',previous:'same'}]);
  await expect(run()).resolves.toMatchObject({fast_path:true,records:0});
  expect(state.query).toHaveBeenCalledOnce();
  expect(state.read).not.toHaveBeenCalled();
 });
 it('queues local edits when Google is unchanged but the local checkpoint differs',async()=>{
  state.revision.mockResolvedValue({version:'1'});
  snapshots=[{record_id:id,remote_values:{...values,actioned:'Delivered'},last_local_values:{...orderValues(record),actioned:'Delivered'}}];
  state.query.mockResolvedValueOnce([{checkpoint:'changed',previous:'old'}]);
  await expect(run()).resolves.toMatchObject({local_checkpoint:'changed'});
  expect(state.query.mock.calls.some(([sql])=>sql.startsWith('INSERT INTO sheet_sync_proposals'))).toBe(true);
  expect(state.read).not.toHaveBeenCalled();
 });
 it('updates only changed records through the existing workflow service',async()=>{await expect(run()).resolves.toMatchObject({records:1});expect(state.save).toHaveBeenCalledOnce();expect(state.save.mock.calls[0][0]).toMatchObject({id,project_id:project,base_version:1,values:{actioned:'Delivered'}});});
 it('imports unmatched Team text and continues saving other records',async()=>{
  const other='d1234567-1234-4123-8123-123456789012';
  state.read.mockResolvedValue({columns,rows:[{id,index:1,values:{...values,technician_id:'Habib'}},{id:other,index:2,values:{...values,ticket_number:'T2'}}],identify:vi.fn()});
  const query=state.query.getMockImplementation()!;
  state.query.mockImplementation((sql:string,args?:any[])=>sql.includes('SELECT id,project_id,version')&&args?.[0]===other?Promise.resolve([]):query(sql,args));
  await expect(run()).resolves.toMatchObject({records:2});
  expect(state.save.mock.calls[0]).toMatchObject([{id,values:{technician_id:'Habib'}},{role:'controller'},{sheetImport:true}]);
 });
 it('persists snapshots in bounded batches for a large import',async()=>{
  const rows=Array.from({length:81},(_,i)=>({
   id:`a1234567-1234-4123-8123-${String(i).padStart(12,'0')}`,
   index:i+1,values:{...values,ticket_number:`T${i+2}`}
  }));
  snapshots=[];
  state.read.mockResolvedValue({columns,rows,identify:vi.fn()});
  state.query.mockImplementation(async()=>[]);
  await expect(run()).resolves.toMatchObject({records:81});
  const writes=state.query.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO sheet_sync_records'));
  expect(writes.map(([,args])=>JSON.parse(args[1]).length)).toEqual([40,40,1]);
 });
 it('imports a shortened controller Date as a full date from the configured year',async()=>{
  state.read.mockResolvedValue({columns,rows:[{id,index:1,values:{...values,work_date:'1-Oct'}}],identify:vi.fn()});
  await expect(run()).resolves.toMatchObject({records:1});
  expect(state.save.mock.calls[0][0]).toMatchObject({values:{work_date:'2026-10-01'}});
 });
 it('skips stray rows without an identifier before checking dates or assigning IDs',async()=>{
  const aliasColumns=columns.map(c=>c.key==='ticket_number'?{...c,key:'sheet_existing',label:'Ticket No.'}:c);
  const identify=vi.fn();
  state.read.mockResolvedValue({columns:aliasColumns,rows:[{id:'',index:966,values:{sheet_existing:' ',actioned:'stray text'}},{id,index:1,values:{work_date:values.work_date,sheet_existing:'T1',actioned:'Delivered'}}],identify});
  await expect(run()).resolves.toMatchObject({records:1});
  expect(identify).not.toHaveBeenCalled();
  expect(state.save.mock.calls[0][0]).toMatchObject({values:{ticket_number:'T1'}});
 });
 it('uses the last row for a repeated ticket and reuses the existing AOLMS record',async()=>{
  const later={id:'',index:3,values:{...values,work_date:'2026-10-20',actioned:'Delivered'}};
  const identify=vi.fn();
  state.read.mockResolvedValueOnce({columns,rows:[{id,index:1,values:{...values,work_date:'bad date'}},later],identify})
   .mockResolvedValueOnce({columns,rows:[{id,index:1,values},{...later,id}],identify});
  await expect(run()).resolves.toMatchObject({records:1,duplicates_skipped:1});
  expect(identify).toHaveBeenCalledWith([{index:3,id}]);
  expect(state.save.mock.calls[0][0]).toMatchObject({id,values:{work_date:'2026-10-20',actioned:'Delivered'}});
 });
 it('keeps the latest duplicate in the configured month even when a later row is from another month',async()=>{
  state.read.mockResolvedValue({columns,rows:[
   {id,index:2,values:{...values,actioned:'Delivered'}},
   {id,index:3,values:{...values,work_date:'2026-11-01',actioned:'Rejected'}}
  ],identify:vi.fn()});
  await expect(run()).resolves.toMatchObject({records:1});
  expect(state.save.mock.calls[0][0]).toMatchObject({id,values:{actioned:'Delivered'}});
 });
 it('prioritizes an older Delivered row over the latest duplicate in the configured month',async()=>{
  state.read.mockResolvedValue({columns,rows:[
   {id,index:2,values:{...values,work_date:'2026-10-10',actioned:'Delivered'}},
   {id,index:3,values:{...values,work_date:'2026-10-20',actioned:'Rejected'}}
  ],identify:vi.fn()});
  await expect(run()).resolves.toMatchObject({records:1,duplicates_skipped:1});
  expect(state.save.mock.calls[0][0]).toMatchObject({id,values:{work_date:'2026-10-10',actioned:'Delivered'}});
 });
 it('uses the latest row when repeated tickets have the same delivery priority',async()=>{
  state.read.mockResolvedValue({columns,rows:[
   {id,index:2,values:{...values,work_date:'2026-10-10',actioned:'Delivered'}},
   {id,index:3,values:{...values,work_date:'2026-10-20',actioned:'Delivered'}}
  ],identify:vi.fn()});
  await run();
  expect(state.save.mock.calls[0][0]).toMatchObject({id,values:{work_date:'2026-10-20',actioned:'Delivered'}});
 });
 it('matches the same record after sorting or inserting Sheet rows',async()=>{state.read.mockResolvedValue({columns,rows:[{id,index:99,values:{...values,actioned:'Delivered'}}],identify:vi.fn()});await run();expect(state.save.mock.calls[0][0]).toMatchObject({id,base_version:1});});
 it('retains records missing from Sheets and marks only their mapping',async()=>{state.read.mockResolvedValue({columns,rows:[],identify:vi.fn()});await expect(run()).resolves.toMatchObject({missing_preserved:1});expect(state.save).not.toHaveBeenCalled();expect(state.query.mock.calls.some(c=>c[0].startsWith('DELETE'))).toBe(false);expect(state.query.mock.calls.some(c=>c[0].includes('remote_deleted=true'))).toBe(true);});
 it('gives a row copied with its stable ID a new ID instead of failing',async()=>{
  const identify=vi.fn(),copy={...values,ticket_number:'T2'};
  state.read.mockResolvedValueOnce({columns,rows:[{id,index:1,values},{id,index:2,values:copy}],identify})
   .mockImplementationOnce(async()=>({columns,rows:[{id,index:1,values},{id:identify.mock.calls[0][0][0].id,index:2,values:copy}],identify}));
  await expect(run()).resolves.toMatchObject({records:1});
  const [assignment]=identify.mock.calls[0][0];
  expect(assignment.index).toBe(2);expect(assignment.id).not.toBe(id);
  expect(state.save).toHaveBeenCalledOnce();expect(state.save.mock.calls[0][0]).toMatchObject({id:assignment.id,values:{ticket_number:'T2'}});
 });
 it('keeps the stable ID on the row whose ticket matches when the copy is above the original',async()=>{
  const identify=vi.fn(),copy={...values,ticket_number:'T2'};
  state.read.mockResolvedValueOnce({columns,rows:[{id,index:1,values:copy},{id,index:2,values}],identify})
   .mockImplementationOnce(async()=>({columns,rows:[{id:identify.mock.calls[0][0][0].id,index:1,values:copy},{id,index:2,values}],identify}));
  await run();
  expect(identify.mock.calls[0][0]).toEqual([{index:1,id:expect.not.stringMatching(id)}]);
 });
 it('re-matches a row whose stable ID was edited to invalid text',async()=>{
  const identify=vi.fn(),edited={...values,actioned:'Delivered'};
  state.read.mockResolvedValueOnce({columns,rows:[{id:'typed by user',index:1,values:edited}],identify})
   .mockResolvedValueOnce({columns,rows:[{id,index:1,values:edited}],identify});
  await run();
  expect(identify).toHaveBeenCalledWith([{index:1,id}]);
  expect(state.save.mock.calls[0][0]).toMatchObject({id,values:{actioned:'Delivered'}});
 });
 it('repairs a linked ID using the existing order number and continues importing other rows',async()=>{
  const other='d1234567-1234-4123-8123-123456789012';
  const otherValues={...values,ticket_number:'T2'};
  const otherRecord={...record,id:other,spreadsheet_fields:{delivery:otherValues}};
  snapshots.push({record_id:other,remote_values:otherValues,last_local_values:orderValues(otherRecord)});
  const query=state.query.getMockImplementation()!;
  state.query.mockImplementation((sql:string,args?:any[])=>{
   if(sql.includes('FROM assurance_tickets t'))return Promise.resolve([record,otherRecord]);
   if(sql.includes('SELECT id,project_id,version')&&args?.[0]===other)return Promise.resolve([otherRecord]);
   return query(sql,args);
  });
  const identify=vi.fn();
  const edited={...values,actioned:'Delivered'},newOrder={...values,ticket_number:'T3'};
  state.read.mockResolvedValueOnce({columns,rows:[{id:other,index:254,values:edited},{id,index:255,values:newOrder}],identify})
   .mockImplementationOnce(async()=>({columns,rows:[{id,index:254,values:edited},
    {id:identify.mock.calls[0][0][1].id,index:255,values:newOrder}],identify}));
  await expect(run()).resolves.toMatchObject({records:2,missing_preserved:1});
  const [repair,created]=identify.mock.calls[0][0];
  expect(repair).toEqual({index:254,id});
  expect(created.id).not.toBe(id);
  expect(state.save.mock.calls.map(([body])=>[body.id,body.values.ticket_number,body.values.actioned]))
   .toEqual([[id,'T1','Delivered'],[created.id,'T3','Open']]);
 });
 it('does not overwrite a simultaneous controller save',async()=>{currentVersion=2;await expect(run()).rejects.toThrow('edited this row');expect(state.save).not.toHaveBeenCalled();});
 it('does not import unchanged remote records again',async()=>{state.read.mockResolvedValue({columns,rows:[{id,index:1,values}],identify:vi.fn()});await expect(run()).resolves.toMatchObject({records:0});expect(state.save).not.toHaveBeenCalled();});
});
