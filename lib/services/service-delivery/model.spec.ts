import {describe,it,expect} from 'vitest';
import * as XLSX from 'xlsx';
import {auditOrder,compare,controllerFields,responseFields,deliveryTemplate,deliveryRow,orderValues} from './model';
import {deliveryFile,deliveryReportName} from './export';
import {applyDeliveryUsage} from './dashboard-materials';
const ticket={work_date:'2026-11-01',id:'order-1',ticket_number:'00123',technician_id:'tech-1',technician_name:'Team',status:'Resolved',spreadsheet_fields:{delivery:{actioned:'Delivered',order_type:'External',connection_type:'Home Connect',nce_sn:'ABC'}}};
const submission={id:'response-1',technician_id:'tech-1',status:'submitted',submitted_at:'2026-10-01T10:00:00Z',response_order_type:'External',response_connection_type:'Home Connect',delivery_fields:{E:'External',G:'Home Connect',BN:'Customer Existing ONT',S:'2',AA:'3',AR:'4',BA:'5'}};
describe('reference structure',()=>{
 it('preserves all controller columns and duplicate Remarks headings',()=>{expect(controllerFields).toHaveLength(44);expect(controllerFields[1].label).toBe('Team');expect(controllerFields[21].label).toBe('Actioned');expect(controllerFields[37].label).toBe('Nce SN');expect(controllerFields.filter(f=>f.label==='Remarks')).toHaveLength(3);expect(new Set(controllerFields.map(f=>f.key)).size).toBe(44);});
 it('preserves all response fields and the row-four delivery headings',()=>{expect(responseFields).toHaveLength(74);expect(responseFields[4].label.trim()).toBe('FTTR Order Type');expect(deliveryTemplate.headers[3]).toHaveLength(75);expect(deliveryTemplate.headers[3][30]).toMatch(/^ONT Reservation Number/);});
});
describe('submission audit and corrections',()=>{
 it('uses complete FTTR groups on a timestamp tie without replacing the assigned response',()=>{
  const legacy={...submission,delivery_fields:{E:'External',G:'Home Connect',S:'1',Q:'',BJ:''}};
  const sheet={...submission,id:'sheet',technician_id:null,status:'locked',delivery_sheet_import:true,
   delivery_fields:{S:'',AA:'',AR:'',BA:'60',Q:'',AB:'',AN:'',AY:'6',BJ:'',BK:'',BL:'',BM:'1'}};
  for(const responses of [[legacy,sheet],[sheet,legacy]]){
   const audit=auditOrder(ticket,responses,[]);
   expect(audit.submission).toBe(legacy);
   expect(audit.ready).toBe(true);
   expect(deliveryRow(audit).slice(66,69)).toEqual([60,1,6]);
   expect(deliveryRow({...audit,materialQuantities:{66:0,67:2}}).slice(66,69)).toEqual([0,2,6]);
  }
 });
 it('respects newer zeros and ignores drafts and invalid quantities without mixing responses',()=>{
  const newer={...submission,submitted_at:'2026-10-02T10:00:00Z',delivery_fields:{BA:'0',AY:'6'}};
  const invalid={...newer,submitted_at:'2026-10-03T10:00:00Z',delivery_fields:{BA:'bad',AY:'-1'}};
  const draft={...invalid,status:'draft',delivery_fields:{BA:'45',AY:'4'}};
  expect(deliveryRow(auditOrder(ticket,[submission,draft,invalid,newer],[])).slice(66,69)).toEqual([0,0,6]);
 });
 it('counts drafts as pending, even if response fields are present',()=>{const a=auditOrder(ticket,[{...submission,status:'draft',submitted_at:null}],[]);expect(a.submitted).toBe(false);expect(a.orderType).toBe('Pending Submission');expect(a.ready).toBe(false);});
 it('only normalizes whitespace and case, never business aliases',()=>{expect(compare(' NEW ','new',true)).toBe('Correct');expect(compare('New','New (Provide) with FTTR',true)).toBe('Issue');expect(compare('','',true)).toBe('Issue');});
 it('reports simultaneous discrepancies',()=>{const a=auditOrder(ticket,[{...submission,delivery_fields:{E:'Internal',G:'Home Pass'}}],[]);expect(a.issues).toEqual(expect.arrayContaining(['Order Type Issue','Close Type Issue']));});
 it('uses corrected source values in output',()=>{const t={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type:'Internal'}}};const a=auditOrder(t,[{...submission,delivery_fields:{...submission.delivery_fields,E:'Internal'}}],[]);expect(a.ready).toBe(true);expect(deliveryRow(a)[3]).toBe('Internal');expect(a.internalOrderType).toBe(a.externalOrderType);});
 it('preserves historic submissions but blocks revoked assignments from export',()=>{const a=auditOrder({...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,actioned:'Rejected'}}},[submission],[]);expect(a.submitted).toBe(true);expect(a.ready).toBe(false);expect(a.issues).toContain('Actioned is not Delivered');});
 it('chooses the current Technician response without multiplying orders or deleting history',()=>{const a=auditOrder(ticket,[submission,{...submission,id:'response-2',technician_id:'tech-2'}],[]);expect(a.submission.id).toBe('response-1');expect(a.ready).toBe(true);});
 it('never fills missing submitted answers with Controller values',()=>{const a=auditOrder(ticket,[{...submission,response_order_type:null,response_connection_type:null,delivery_fields:{}}],[]);expect(a.orderType).toBe('Issue');expect(a.closeType).toBe('Issue');});
 it('retains legacy fields without treating another business status as Delivered',()=>{expect(orderValues({...ticket,spreadsheet_fields:{wbs_type:'New'},status:'Open'}).actioned).toBe('Open');expect(orderValues({...ticket,spreadsheet_fields:{wbs_type:'New'}}).order_type).toBe('New');});
});
describe('ONT lookup and reproducible output',()=>{
 const t={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type:'New'}}};
 const s={...submission,delivery_fields:{...submission.delivery_fields,E:'NEW'}};
 const ont={serial_number:'ABC',po_number:'PO-123',item_code:'10000646'};
 it('uses an exact normalized serial and associated PO',()=>{const a=auditOrder(t,[s],[ont]);expect(a.ontStatus).toBe('Correct');expect(deliveryRow(a)[30]).toBe('PO-123');expect(a.material?.quantity).toBe(1);expect(a.mappingIssues).toEqual([]);expect(a.ready).toBe(true);expect(deliveryRow(a)[27]).toBe(1);expect(deliveryRow(a)[61]).toBe(0);});
 it('exports the controller serial and its reservation regardless of the technician serial',()=>{
  const serial='485754434B1C32BA';
  const order={...t,spreadsheet_fields:{delivery:{...t.spreadsheet_fields.delivery,nce_sn:` ${serial} `}}};
  const inventory=[{...ont,serial_number:serial.toLowerCase()}];
  const audits=['','DIFFERENT-TECHNICIAN-SERIAL'].map(BO=>auditOrder(order,[{...s,delivery_fields:{...s.delivery_fields,BO}}],inventory));
  const file=XLSX.read(deliveryFile(audits,{month:'2026-11',rows:[]})).Sheets['Material sheet'];
  for(const row of [5,6]){
   expect(file['AE'+row].v).toBe('PO-123');
   expect(file['BH'+row].v).toBe(serial);
  }
  const existing=auditOrder(ticket,[{...submission,delivery_fields:{...submission.delivery_fields,BO:'EXISTING-ONT'}}],[]);
  expect(deliveryRow(existing)[59]).toBe('ABC');
  const missing=auditOrder({...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,nce_sn:''}}},[submission],[]);
  expect(deliveryRow(missing)[59]).toBe('');
 });
 it.each([
  {model:'H5',item_code:'',po_number:'4910005512'},
  {model:'H5',item_code:'',po_number:'4910005999'},
  {model:'',item_code:'10000519',po_number:'4910005998'},
 ])('counts a verified Voice H5 in AC for $po_number',device=>{
  const a=auditOrder(t,[s],[{serial_number:'ABC',...device}]);
  expect(a.ready).toBe(true);
  expect(deliveryRow(a).slice(27,29)).toEqual(['-',1]);
  expect(deliveryRow(auditOrder(t,[s],[ont]))[28]).toBe('');
 });
 it.each([[[], 'Serial not found'],[[{...ont,serial_number:'ABCD'}],'Serial not found'],[[ont,{...ont,po_number:'OTHER'}],'Ambiguous serial'],[[{...ont,po_number:''}],'Missing PO Number']])('blocks failed ONT lookup %j',(inventory,status)=>{const a=auditOrder(t,[s],inventory as any[]);expect(a.ontStatus).toBe(status);expect(a.ready).toBe(false);expect(a.poNumber).toBe('');});
 it('groups Wi-Fi 6 and F50 ONTs in AB without counting technician-only AP entries',()=>{
  const ap={...s,delivery_fields:{...s.delivery_fields,BC:'2'}};
  for(const item_code of ['10000471','10000646']){
   const a=auditOrder(t,[ap],[{...ont,item_code}]);
   expect(a.material?.code).toBe(item_code);
   expect(deliveryRow(a)[27]).toBe(1);
   expect(deliveryRow(a)[61]).toBe(0);
  }
 });
 it('counts matched Wi-Fi 6 and F50 stock with missing item codes in the export and inventory',()=>{
  const audits=[
   auditOrder(t,[s],[{...ont,item_code:null,model:' W6 '}]),
   auditOrder(t,[s],[{...ont,item_code:'',model:'FTTRF50'}]),
   auditOrder(t,[s],[{...ont,item_code:'10000647',model:'FTTRF50'}]),
   auditOrder(t,[s],[{...ont,item_code:'',model:'W6 Retrived'}]),
  ];
  expect(audits.map(audit=>audit.material?.code)).toEqual(['10000471','10000646',undefined,undefined]);
  const stock={id:'combined',item_code:'10000471 / 10000646',name:'Wi-Fi 6 and F50',unit:'piece',opening:388,received:0,used:0,faulty:0,remaining:388};
  const workbook=XLSX.read(deliveryFile(audits,{month:'2026-11',rows:[stock]}));
  const sheet=workbook.Sheets['Material sheet'];
  expect([sheet.AB5.v,sheet.AB6.v,sheet.AB7.v,sheet.AB8.v]).toEqual([1,1,'-','-']);
  expect(applyDeliveryUsage([stock],audits,'2026-11',new Map())[0]).toMatchObject({used:2,remaining:386});
 });
 it('treats repeated X8 inventory rows with the same PO as one lookup',()=>{
  const x8={...ont,model:'X8',item_code:''};
  const legacy={...x8,model:'8X ONT ',item_code:null};
  expect(auditOrder(t,[s],[x8,x8,legacy,legacy]).poNumber).toBe('PO-123');
  expect(auditOrder(t,[s],[x8,{...legacy,po_number:'DIFFERENT'}]).ontStatus).toBe('Ambiguous serial');
 });
 it('handles a missing serial explicitly',()=>{const a=auditOrder({...t,spreadsheet_fields:{delivery:{...t.spreadsheet_fields.delivery,nce_sn:''}}},[s],[ont]);expect(a.ontStatus).toBe('Missing Nce SN');});
 it('does not increment materials or modify source records on repeated generation',()=>{const before=JSON.stringify([t,s,ont]);expect(deliveryRow(auditOrder(t,[s],[ont]))).toEqual(deliveryRow(auditOrder(t,[s],[ont])));expect(JSON.stringify([t,s,ont])).toBe(before);});
 it('sums invisible fiber by this response, not erroneous workbook row offsets',()=>{expect(deliveryRow(auditOrder(ticket,[submission],[]))[66]).toBe(14);});
 it('keeps ATB2121 splitter quantities separate from ATB2120',()=>{const a=auditOrder({...ticket,work_date:'2026-12-14'},[{...submission,delivery_fields:{...submission.delivery_fields,BJ:'2',BK:'1',K:'3',W:'4'}}],[]);expect(a.ready).toBe(true);expect(deliveryRow(a)[67]).toBe(3);expect(deliveryRow(a)[74]).toBe(0);});
 it('ignores technician-only AP serials in the export',()=>{
  const a=auditOrder(ticket,[{...submission,delivery_fields:{...submission.delivery_fields,BC:'SERIAL123',BD:'008765',BH:'-',BI:'0'}}],[]);
  expect(a.ready).toBe(true);
  expect(deliveryRow(a).slice(61,66)).toEqual([0,'','','','']);
 });
});

it.each([
 ['External','External - Shift (Modify)','Correct'],
 ['Internal - Shift (Modify)','Internal','Correct'],
 ['External - Shift (Modify)','Internal','Issue'],
 ['New','New (Provide) with FTTR','Issue'],
])('compares shift variants by their order type family (%s / %s)',(controller,technician,expected)=>{
 const result=auditOrder({...ticket,spreadsheet_fields:{delivery:{order_type:controller}}},[
  {...submission,response_order_type:technician,delivery_fields:{...submission.delivery_fields,E:technician}}
 ],[]);
 expect(result.orderType).toBe(expected);
});


it.each([
 ['New with FTTR','   ','New','New with FTTR'],
 ['New with FTTR','F50','New','New with FTTR'],
 ['New','F50','New with FTTR','New with FTTR'],
 ['New','F50','New','New with FTTR'],
 ['New','','New with FTTR','New'],
 ['Upgrade','F50','New with FTTR','New with FTTR'],
 ['Upgrade','F50','Upgrade','New with FTTR'],
 ['External','F50','External','External'],
])('uses controller FTTR details to classify new orders (%s / %s)',(order_type,fttr_type,response,expected)=>{
 const order={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type,fttr_type}}};
 const audit=auditOrder(order,[{...submission,delivery_fields:{...submission.delivery_fields,E:response}}],[{serial_number:'ABC',po_number:'123',item_code:'10000471'}]);
 expect(audit.orderType).toBe('Correct');
 expect(audit.controllerOrderType).toBe(expected);
 expect(deliveryRow(audit)[3]).toBe(expected);
 expect(orderValues(order).order_type).toBe(order_type);
});

it('uses the submitted technician close type when the controller entered Upgrade',()=>{
 const order={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,connection_type:' Upgrade '}}};
 const audit=auditOrder(order,[{...submission,delivery_fields:{...submission.delivery_fields,G:'Home Pass'}}],[]);
 expect(audit.closeType).toBe('Correct');
 expect(audit.ready).toBe(true);
 expect(deliveryRow(audit)[4]).toBe('Home Pass');
 expect(audit.order.connection_type).toBe(' Upgrade ');
 const missing=auditOrder(order,[{...submission,delivery_fields:{...submission.delivery_fields,G:''}}],[]);
 expect(missing.issues).toContain('Close Type Issue');
});

it.each(['Internal','External','Internal - Shift (Modify)','External - Shift (Modify) with FTTR'])('skips ONT and PO validation for %s',(order_type)=>{
 const order={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type,nce_sn:''}}};
 const audit=auditOrder(order,[{...submission,delivery_fields:{...submission.delivery_fields,E:order_type}}],[]);
 expect(audit).toMatchObject({ready:true,ontStatus:'Not applicable',poNumber:'',material:null});
});

it('checks ONT and PO for other matching order types',()=>{
 const order={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type:'Other',nce_sn:''}}};
 const audit=auditOrder(order,[{...submission,delivery_fields:{...submission.delivery_fields,E:'Other'}}],[]);
 expect(audit.issues).toContain('ONT Lookup Issue: Missing Nce SN');
 expect(audit.serialIssues).toEqual(['nce_sn']);
});

it('allows Upgrade without the main ONT PO and still flags the affected AP slots',()=>{
 const order={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,
  order_type:'New',connection_type:' Upgrade ',fttr_type:'F50',ap2_sn:'48575443FBBB68B6',ap4_sn:'partial'
 }}};
 const response={...submission,delivery_fields:{E:'New',G:'Home Connect'}};
 const ap={serial_number:'48575443FBBB68B6',po_number:'PO-AP'};
 const blocked=auditOrder(order,[response],[{serial_number:'ABC',po_number:''}]);
 expect(blocked).toMatchObject({ontStatus:'Not applicable',poNumber:'',issues:[],serialIssues:['ap2_sn','ap4_sn'],ready:false});
 const corrected={...order,spreadsheet_fields:{delivery:{...order.spreadsheet_fields.delivery,ap4_sn:'485754434B1C32BA'}}};
 const ready=auditOrder(corrected,[response],[ap,{serial_number:'485754434B1C32BA',po_number:'PO-AP4'}]);
 expect(ready).toMatchObject({ready:true,serialIssues:[],extenders:[{slot:2,poNumber:'PO-AP'},{slot:4,poNumber:'PO-AP4'}]});
});


it.each([['10000527','BR',69],['10000526','BS',70]] as const)('exports one matched %s ONT in %s',(item_code,_column,index)=>{
 const t={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type:'New',fttr_type:'F30'}}};
 const response={...submission,delivery_fields:{...submission.delivery_fields,E:'New',BO:'SERIAL123'}};
 const a=auditOrder(t,[response],[{serial_number:'ABC',po_number:'PO-1',item_code}]);
 const row=deliveryRow(a);
 expect(a.ready).toBe(true);
 expect(row[index]).toBe(1);
 expect(row[index===69?70:69]).toBe('');
 expect(row[59]).toBe('ABC');
});

it('counts both ATB materials even before December 14 and excludes F30 usage from the material report',()=>{
 const t={...ticket,work_date:'2026-12-02',spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type:'New'}}};
 const response={...submission,delivery_fields:{...submission.delivery_fields,E:'New',BJ:'2',atb2120_hc:'9',BA:'55',S:'',AA:'',AR:''}};
 const order=auditOrder(t,[response],[{serial_number:'ABC',po_number:'PO-1',item_code:'10000527'}]);
 const stock={month:'2026-12',rows:[{item_code:'10000527',name:'F30',unit:'piece',opening:6,received:0,used:1,faulty:0,remaining:5,cross_project_used:2}]};
 const book=XLSX.read(deliveryFile([order],stock));
 const sheet=book.Sheets['Material sheet'];
 expect([sheet.BO5.v,sheet.BP5.v,sheet.BW5.v]).toEqual([55,2,9]);
 expect(sheet.BR5?.v).toBeUndefined();
 expect(book.Sheets['Dashboard 2026'].AW6?.f).toBeUndefined();
 expect(book.Sheets['Dashboard 2026'].AW6?.v).toBeUndefined();
});

it('exports the five customer tabs with monthly inventory and only that month’s ready orders',()=>{
 const order=auditOrder(ticket,[submission],[]);
 const other=auditOrder({...ticket,work_date:'2027-02-01'},[submission],[]);
 const pending=auditOrder(ticket,[],[]);
 const stock={month:'2026-11',rows:[{item_code:'10000527',name:'F30',unit:'piece',opening:20,received:2,used:14,faulty:1,remaining:7},
  {item_code:'10000646',name:'F50',unit:'piece',opening:388,received:0,used:30,faulty:0,remaining:358,cross_project_used:30}]};
 const bytes=deliveryFile([order,other,pending],stock);
 const book=XLSX.read(bytes,{cellStyles:true});
 const archive=XLSX.CFB.read(bytes,{type:'array'});
 const dashboardPart=archive.FileIndex[archive.FullPaths.indexOf('Root Entry/xl/worksheets/sheet2.xml')];
 const dashboardXml=new TextDecoder().decode(dashboardPart.content as Uint8Array);
 expect(dashboardXml).not.toMatch(/(?:\/>|<\/c>)\s*<\/c>/);
 expect(book.SheetNames).toEqual(['Material sheet','Dashboard 2026','Delivery','Validation','Assurance']);
 const material=book.Sheets['Material sheet'];
 expect(book.Sheets['Dashboard 2026'].BB6.f).toBe("SUM('Material sheet'!BW5:BW5)");
 expect(book.Sheets['Dashboard 2026'].BB3.v).toBe('BW');
 expect(material.AE4.v).toBe('ONT Reservation Number');
 expect(material.BX4.v).toBe('Notes');
 expect(material.C5.v).toBe('00123');
 expect(material.C6).toBeUndefined();
 expect(material.A5.z).toMatch(/d.*mmm/i);
 expect(book.Sheets['Dashboard 2026'].R6.f).toBe("(SUM('Material sheet'!AB:AB)-'Material sheet'!AB$2)+30");
 expect(material.A5.v).toBe(Date.UTC(2026,10,1)/86400000+25569);
 expect(book.Sheets['Dashboard 2026'].AW5.v).toBe(20);
 expect(book.Sheets['Dashboard 2026'].AW7.v).toBe(2);
 expect(book.Sheets['Dashboard 2026'].AW8.v).toBe(1);
 expect(book.Sheets['Dashboard 2026'].B6.f).toContain("'Material sheet'!F:F");
 expect(XLSX.read(deliveryFile([other],{month:'2027-02',rows:[]})).SheetNames[1]).toBe('Dashboard 2027');
 expect(deliveryReportName('2027-02')).toBe('Delivery Material Consumption Report (White Pearls) February 2027.xlsx');
});

it('uses the latest technician ATB2120 quantities across work dates for inventory and export',()=>{
 const old={...submission,submitted_at:'2026-12-14T13:00:00Z',delivery_fields:{...submission.delivery_fields,atb2120_hc:'9'}};
 const latest={...old,technician_id:'another-tech',submitted_at:'2026-12-15T10:00:00Z',
  delivery_fields:{...old.delivery_fields,atb2120_hc:'1',atb2120_rp:'2'}};
 const audit=(work_date:string,responses=[old,latest])=>auditOrder({...ticket,work_date,
  spreadsheet_fields:{...ticket.spreadsheet_fields,delivery_material_quantities:{74:100}}},responses,[]);
 const orders=[audit('2026-12-13'),audit('2026-12-14')];
 expect(orders.map(order=>deliveryRow(order)[74])).toEqual([3,3]);
 const invalid={...latest,delivery_fields:{...latest.delivery_fields,atb2120_rp:'p'}};
 expect(deliveryRow(audit('2026-12-14',[old,invalid]))[74]).toBe(0);
 const stock={id:'atb',item_code:'10000522',name:'ATB2120',unit:'piece',opening:340,received:0,used:0,faulty:0,remaining:340};
 expect(applyDeliveryUsage([stock],orders,'2026-12',new Map())[0]).toMatchObject({used:6,remaining:334});
 const book=XLSX.read(deliveryFile(orders,{month:'2026-12',rows:[stock]}));
 expect(book.Sheets['Material sheet'].BW5.v).toBe(3);
 expect(book.Sheets['Material sheet'].BW6.v).toBe(3);
 expect(book.Sheets['Dashboard 2026'].BB6.v).toBe(6);
});

it('looks up each distinct FTTR extender and exports its own PO and fixed charges',async()=>{
 const {cpeDatabaseFile}=await import('./cpe-export');
 const order={...ticket,spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type:'New',fttr_type:'F50',ap1_sn:'48575443FBBB68B6',ap3_sn:'485754434B1C32BA'}}};
 const response={...submission,delivery_fields:{...submission.delivery_fields,E:'New',BC:'4857544...................',BD:'48575443fbbb68b6',BI:'1'}};
 const inventory=[{serial_number:'ABC',po_number:'4910005611',model:'FTTRF50'},
  {serial_number:'48575443FBBB68B6',po_number:'4910005571',model:'AP'},{serial_number:'485754434B1C32BA',po_number:'4910005548',model:'AP'}];
 const audit=auditOrder(order,[response],inventory);
 expect(audit.ready).toBe(true);
 expect(deliveryRow(audit).slice(61,66)).toEqual([2,'48575443FBBB68B6','','485754434B1C32BA','']);
 const regular=auditOrder({...order,ticket_number:'00999',spreadsheet_fields:{delivery:{...order.spreadsheet_fields.delivery,fttr_type:'',nce_sn:'REGULAR12345'}}},
  [response],[{...inventory[0],serial_number:'REGULAR12345'}]);
 const book=XLSX.read(cpeDatabaseFile([audit,regular],'2026-11'));
 expect(book.Sheets['2026 Delivery Assurance'].D3.v).toBe('00999');
 expect(book.Sheets['2026 Delivery Assurance'].D4).toBeUndefined();
 expect(book.Sheets.FTTR.C3.v).toBe('00123');
 expect(book.Sheets['2026 Delivery Assurance'].U3.v).toBe(27.33);
 expect(book.Sheets.FTTR.K3.v).toBe('Primary');
 expect(book.Sheets.FTTR.M3.v).toBe('4910005611');
 expect(book.Sheets.FTTR.S3.v).toBe(15);
 expect(book.Sheets.FTTR.T3.v).toBe(62.742);
 expect(book.Sheets.FTTR.M4.v).toBe('4910005571');
 expect(book.Sheets.FTTR.M5.v).toBe('4910005548');
 expect(book.Sheets.FTTR.L4.v).toBe(1);
 expect(book.Sheets.FTTR.S4.v).toBe(5);
 expect(book.Sheets.FTTR.T4.v).toBe(29.75);
 const upgrade=auditOrder({...order,spreadsheet_fields:{delivery:{...order.spreadsheet_fields.delivery,connection_type:' Upgrade '}}},[response],inventory);
 expect(upgrade.ready).toBe(true);
 expect(upgrade.resolvedCloseType).toBe('Home Connect');
 const upgradeBook=XLSX.read(cpeDatabaseFile([upgrade],'2026-11'));
 expect(upgradeBook.Sheets['2026 Delivery Assurance'].D3).toBeUndefined();
 const upgradeRows=XLSX.utils.sheet_to_json<unknown[]>(upgradeBook.Sheets.FTTR,{header:1,range:2});
 expect(upgradeRows.map(row=>[row[10],row[14],row[16]])).toEqual([
  ['Edge','48575443FBBB68B6','Upgrade'],['Edge','485754434B1C32BA','Upgrade'],
 ]);
 const unresolved=auditOrder(order,[response],inventory.slice(0,2));
 expect(unresolved.ready).toBe(false);
 expect(unresolved.mappingIssues).toContain('FTTR AP-3 (WBS: 485754434B1C32BA): Serial not found');
});

it('exports an upgrade Primary only when the controller FTTR type records an installation',async()=>{
 const {cpeDatabaseFile}=await import('./cpe-export');
 const primary='485754434B1648BA',edge='48575443FBBD1AB6';
 const inventory=[{serial_number:primary,po_number:'4910005704'},{serial_number:edge,po_number:'4910005571'}];
 const response={...submission,delivery_fields:{...submission.delivery_fields,E:'New with FTTR',G:'Reprovide',BB:'1',BC:'1'}};
 const audit=(fttr_type:string,stock=inventory)=>auditOrder({...ticket,spreadsheet_fields:{delivery:{
  ...ticket.spreadsheet_fields.delivery,order_type:'Upgrade',connection_type:'Upgrade',fttr_type,nce_sn:primary,ap1_sn:edge,
 }}},[response],stock);
 const rows=(order:ReturnType<typeof audit>)=>{
  const book=XLSX.read(cpeDatabaseFile([order],'2026-11'));
  expect(book.Sheets['2026 Delivery Assurance'].D3).toBeUndefined();
  return XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.FTTR,{header:1,range:2})
   .map(row=>[row[10],row[12],row[14],row[16],row[18],row[19]]);
 };
 const primaryRow=['Primary','4910005704',primary,'Upgrade',15,62.742];
 const edgeRow=['Edge','4910005571',edge,'Upgrade',5,29.75];
 expect(rows(audit('FTTR 1+1'))).toEqual([primaryRow,edgeRow]);
 expect(rows(audit(' fttr 1 + 1 '))).toEqual([primaryRow,edgeRow]);
 expect(rows(audit('FTTR 0+1'))).toEqual([edgeRow]);
 expect(rows(audit('FTTR 0+1',inventory.slice(1)))).toEqual([edgeRow]);
 const missingPo=audit('FTTR 1+1',[{...inventory[0],po_number:''},inventory[1]]);
 expect(missingPo).toMatchObject({ready:false,ontStatus:'Missing PO Number',serialIssues:['nce_sn']});
 expect(rows(missingPo)).toEqual([]);
});

it('exports the initial Primary once and adds only distinct Edge devices on a New with FTTR follow-up',async()=>{
 const {cpeDatabaseFile}=await import('./cpe-export');
 const primary='485754434B211CBA',edge='48575443FBBE08B6';
 const stock=[{serial_number:primary,po_number:'PO-F30',item_code:'10000527'},{serial_number:edge,po_number:'PO-AP',item_code:'10000647'}];
 const work=(work_date:string,order_type:string,fttr_type='',ap1_sn='',ap2_sn='')=>({...ticket,work_date,
  spreadsheet_fields:{delivery:{...ticket.spreadsheet_fields.delivery,order_type,fttr_type,nce_sn:primary,ap1_sn,ap2_sn}},
 });
 const response=(E:string,G='Home Connect')=>({...submission,delivery_fields:{...submission.delivery_fields,E,G}});
 const initial=auditOrder(work('2026-12-01','New'),[response('New')],stock);
 const followUp=auditOrder(work('2026-12-09','New with FTTR','',edge,edge.toLowerCase()),[response('New with FTTR')],stock);
 expect(initial).toMatchObject({ready:true,poNumber:'PO-F30'});
 expect(followUp).toMatchObject({ready:true,poNumber:'',material:null,extenders:[{serial:edge,slot:1}]});
 expect(deliveryRow(followUp).slice(61,65)).toEqual([1,edge,'','']);
 const firstBook=XLSX.read(cpeDatabaseFile([initial],'2026-12'));
 expect(firstBook.Sheets['2026 Delivery Assurance'].P3.v).toBe(primary);
 const book=XLSX.read(cpeDatabaseFile([followUp,initial,followUp],'2026-12'));
 expect(book.Sheets['2026 Delivery Assurance'].P3).toBeUndefined();
 expect(XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.FTTR,{header:1,range:2})
  .map(row=>[row[3],row[10],row[12],row[14]]))
  .toEqual([[Date.UTC(2026,11,1)/86400000+25569,'Primary','PO-F30',primary],
   [Date.UTC(2026,11,9)/86400000+25569,'Edge','PO-AP',edge]]);
 const combined=auditOrder(work('2026-12-01','New','FTTR 0+1',edge),[response('New with FTTR','Reprovide')],stock);
 expect(combined).toMatchObject({ready:true,poNumber:'PO-F30',resolvedCloseType:'Home Connect',extenders:[{serial:edge}]});
 const shifted=auditOrder(work('2026-12-08','Internal','FTTR 0+1',edge),[response('New with FTTR')],stock);
 expect(shifted).toMatchObject({ready:true,poNumber:'',extenders:[{serial:edge}]});
});
