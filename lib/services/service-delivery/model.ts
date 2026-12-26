import reference from './reference.json';
export const controllerFields=reference.controller;
export const responseFields=reference.response;
export const deliveryTemplate=reference.delivery;
export type Values=Record<string,string>;
export const norm=(value:unknown)=>String(value??'').trim().toLowerCase();
export const auditSerialLabels={nce_sn:'ONT serial number',ap1_sn:'AP-1 serial number',ap2_sn:'AP-2 serial number',ap3_sn:'AP-3 serial number',ap4_sn:'AP-4 serial number'};
export type AuditSerialField=keyof typeof auditSerialLabels;
export const responseTotals:Record<string,string[]>={BQ:['M','Y','AO','AZ'],BR:['T','AH','AT','H'],BS:['N','Z'],BT:['O','AC'],BU:['AJ','V'],BV:['L','X','AL','AX']};
export const atb2120ResponseKeys=['atb2120_hc','atb2120_hp','atb2120_oh','atb2120_rp'] as const;
export const atb2120ReportColumn=74; // BW
export function calculateResponse(values:Values):Values {const result={...values};for(const [key,inputs]of Object.entries(responseTotals))result[key]=String(inputs.reduce((sum,k)=>sum+(Number(values[k])||0),0));return result;}
export function orderValues(t:any):Values {
 const f=t.spreadsheet_fields||{},d=f.delivery||{};
 const values=Object.fromEntries(controllerFields.map(x=>[x.key,String(d[x.key]??({order_type:f.wbs_type,connection_type:f.wbs_connection_type,nce_sn:f.new_ont_sn,actioned:t.status==='Resolved'?'Delivered':t.status,controller:t.controller_name}[x.key as string]??t[x.key]??''))]));
 if(!d.work_date&&t.work_date instanceof Date)values.work_date=t.work_date.toISOString().slice(0,10);
 return values;
}
export function responseValues(s:any,t:any):Values {
 const o=orderValues(t);
 const values={A:s?.submitted_at?new Date(s.submitted_at).toISOString():'',B:'',C:t.technician_name||'',D:o.ticket_number,E:s?(s.response_order_type??''):o.order_type,F:o.package,G:s?(s.response_connection_type??''):o.connection_type,BB:s?.new_cpe_sn||'',BG:s?.remarks||'',...s?.delivery_fields};
 return calculateResponse(values);
}
export function compare(a:unknown,b:unknown,submitted:boolean){return !submitted?'Pending Submission':norm(a)&&norm(a)===norm(b)?'Correct':'Issue';}
export function fttrExtenderSerials(order:Values){
 const seen=new Set(['','-','0','1','n/a','na','none',norm(order.nce_sn)]);
 return ([1,2,3,4] as const).flatMap(slot=>{
  const serial=norm(order[`ap${slot}_sn`]);
  if(seen.has(serial))return [];
  seen.add(serial);
  return [{serial,slot}];
 });
}
function orderTypeFamily(value:unknown){
 const label=norm(value);
 if(label==='new with fttr')return 'new';
 return /^(external|internal)(?=\s*-|$)/.exec(label)?.[1]??label;
}
export function fttrUpgradeInstallsPrimary(fttrType:string){
 return fttrPrimaryCount(fttrType)==='1';
}
const fttrPrimaryCount=(fttrType:string)=>/^(?:fttr\s*)?([01])\s*\+\s*\d+$/.exec(norm(fttrType))?.[1];
const isFttrFollowUp=(order:Values)=>norm(order.order_type)==='new with fttr';
export const usesFttrExtenders=(order:Values)=>isFttrFollowUp(order)||!!order.fttr_type.trim()||norm(order.connection_type)==='upgrade';
const groupedOntCodesByModel:Record<string,string>={w6:'10000471',fttrf50:'10000646'};
const fttrGroups=[['S','AA','AR','BA'],['BJ','BK','BL','BM'],['Q','AB','AN','AY']];

// A legacy import can share the sheet timestamp but lack repeated columns.
// Select one whole group, never sum duplicate submissions or mix their slots.
function fttrUsage(submitted:any[],preferred:any){
 return fttrGroups.map(keys=>{
  let bestTime=-Infinity,bestCoverage=0,total=0;
  for(const submission of submitted){
   const fields=submission.delivery_fields??{};
   const time=new Date(submission.submitted_at).getTime();
   const coverage=keys.filter(key=>Object.hasOwn(fields,key)).length;
   if(!coverage||!Number.isFinite(time)||time<bestTime)continue;
   if(time===bestTime&&(coverage<bestCoverage||(coverage===bestCoverage&&submission!==preferred)))continue;
   const quantities=keys.map(key=>Number(fields[key]??0));
   if(quantities.some(q=>!Number.isFinite(q)||q<0))continue;
   bestTime=time;bestCoverage=coverage;
   total=quantities.reduce((sum,q)=>sum+q,0);
  }
  return total;
 });
}
export function auditOrder(t:any,submissions:any[],inventory:any[]){
 const o=orderValues(t),submitted=submissions.filter(s=>s.submitted_at&&['submitted','locked'].includes(s.status));
 const s=submitted.find(s=>s.technician_id===t.technician_id)||submitted[0];
 const r=s?responseValues(s,t):{};
 const fttrQuantities=fttrUsage(submitted,s);
 const latestAtb2120=submitted.filter(s=>atb2120ResponseKeys.some(key=>Object.hasOwn(s.delivery_fields??{},key)))
  .sort((a,b)=>+new Date(b.submitted_at)-+new Date(a.submitted_at))[0];
 const atb2120Quantities=atb2120ResponseKeys.map(key=>Number(latestAtb2120?.delivery_fields[key]??0));
 const atb2120Quantity=atb2120Quantities.every(n=>Number.isSafeInteger(n)&&n>=0&&n<1e12)
  ?atb2120Quantities.reduce((sum,n)=>sum+n,0):0;
 const rawOrderType=o.order_type.trim();
 const family=orderTypeFamily(rawOrderType);
 const shiftOrder=family==='internal'||family==='external';
 const hasFttr=!!o.fttr_type.trim();
 const followUp=isFttrFollowUp(o);
 const resolvedOrderType=followUp||hasFttr&&!shiftOrder?'New with FTTR':family==='new'?'New':rawOrderType;
 const technicianOrderType=orderTypeFamily(r.E);
 const orderType=s&&hasFttr&&norm(r.E)?'Correct':compare(orderTypeFamily(resolvedOrderType),technicianOrderType,!!s);
 const upgrade=norm(o.connection_type)==='upgrade';
 const apSerials=usesFttrExtenders(o)?fttrExtenderSerials(o):[];
 const useTechnicianCloseType=upgrade&&!!norm(r.G);
 const resolvedCloseType=useTechnicianCloseType?r.G.trim():o.connection_type;
 // On a combined WBS row the close type can describe the initial visit.
 const reportedFttrFollowUp=s&&norm(r.E)==='new with fttr'&&fttrPrimaryCount(o.fttr_type)==='0'&&apSerials.length>0&&!!norm(r.G);
 const closeType=reportedFttrFollowUp?'Correct':compare(resolvedCloseType,r.G,!!s);
 const issues:string[]=[];
 if(!s)issues.push('Pending Submission');else {if(orderType==='Issue')issues.push('Order Type Issue');if(closeType==='Issue')issues.push('Close Type Issue');}
 if(norm(o.actioned)!=='delivered')issues.push('Actioned is not Delivered');
 if(submitted.length>1&&!submitted.some(s=>s.technician_id===t.technician_id))issues.push('Multiple submitted responses require review');
 const requiresOnt=upgrade?fttrUpgradeInstallsPrimary(o.fttr_type):!shiftOrder&&!followUp;
 const serialIssues:AuditSerialField[]=[];
 const lookup=(serial:string)=>[...new Map(inventory.filter(i=>norm(i.serial_number)===norm(serial)).map(i=>{
  const model=norm(i.model);
  const modelKey=['8x ont','x8'].includes(model)?'x8':model;
  return [JSON.stringify([norm(i.po_number),norm(i.item_code),modelKey]),i] as const;
 })).values()];
 let ontStatus=requiresOnt?'Pending validation':'Not applicable',poNumber='',ont:any=null;
 if(requiresOnt&&orderType==='Correct'){
  const matches=lookup(o.nce_sn);
  const result=!o.nce_sn.trim()?'Missing Nce SN':!matches.length?'Serial not found':matches.length>1?'Ambiguous serial':!String(matches[0].po_number??'').trim()?'Missing PO Number':'Correct';
  if(result==='Correct'){
   ont=matches[0];poNumber=String(ont.po_number).trim();
  }else{
   issues.push('ONT Lookup Issue: '+result);
   serialIssues.push('nce_sn');
  }
  ontStatus=result;
 }
 const itemCode=String(ont?.item_code??'').trim()||groupedOntCodesByModel[norm(ont?.model)];
 const voiceH5=ont&&(['1000149','10000519'].includes(itemCode)||norm(ont.model)==='h5');
 const material=voiceH5?{code:itemCode==='10000519'?itemCode:'1000149',description:'HUAWEI ECHOLIFE HG8M8240 H5',quantity:1}:
  itemCode==='10000646'?{code:itemCode,description:'F50 ONT V166a-20,English',quantity:1}:
  itemCode==='10000471'?{code:itemCode,description:'Wi-Fi 6 ONT',quantity:1}:
  itemCode==='10000527'||itemCode==='10000526'?{code:itemCode,description:itemCode==='10000527'?'F30 master ONT (V183a)':'F30 ONT (K153-10)',quantity:1}:null;
 const mappingIssues:string[]=[];
 const extenders=s?apSerials.flatMap(({serial,slot})=>{
  const label=`FTTR AP-${slot} (WBS: ${serial.toUpperCase()})`;
  if(!/^[a-z0-9]{10,}$/.test(serial)){
   mappingIssues.push(`${label}: Full serial required`);
   serialIssues.push(`ap${slot}_sn`);
   return [];
  }
  const devices=lookup(serial);
  const po=String(devices[0]?.po_number??'').trim();
  if(devices.length!==1||!po){
   mappingIssues.push(`${label}: ${devices.length>1?'Ambiguous serial':devices.length?'Missing PO Number':'Serial not found'}`);
   serialIssues.push(`ap${slot}_sn`);
   return [];
  }
  return [{serial:serial.toUpperCase(),poNumber:po,slot}];
 }):[];

 return {id:t.id,version:t.version as number,fttrQuantities,materialQuantities:t.spreadsheet_fields?.delivery_material_quantities as Record<number,number>|undefined,atb2120Quantity,order:o,controllerOrderType:resolvedOrderType,resolvedCloseType,technician:t.technician_name||'',submission:s||null,response:r,submitted:!!s,orderType,closeType,ontStatus,poNumber,ontModel:String(ont?.model??''),extenders,material,issues,mappingIssues,serialIssues,ready:!issues.length&&!mappingIssues.length,internalOrderType:orderType==='Correct'?resolvedOrderType:'',externalOrderType:orderType==='Correct'?resolvedOrderType:''};
}
export type AuditOrder=ReturnType<typeof auditOrder>;
// These quantities are calculated from validated device serial numbers.
export const readOnlyQuantityColumns=new Set([27,28,61,69,70,atb2120ReportColumn]);
// Verified by the response-column references and matching material descriptions, not row offsets.
const direct:Record<number,string>={5:'AD',6:'AE',7:'AF',8:'AG',9:'AC',11:'BQ',13:'BU',14:'AS',15:'AP',16:'AM',17:'AQ',19:'BV',20:'P',21:'J',23:'BS',24:'R',31:'BR',58:'BG'};
export function deliveryRow(a:AuditOrder){
 const row:(string|number)[]=Array(75).fill(''),r=a.response;
 for(const index of [10,12,18,22,27,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57])row[index]='-';
 for(const [index,key]of Object.entries(direct)){const value=r[key]??'';row[Number(index)]=value.trim()&&responseFields.find(f=>f.key===key)?.type==='number'?Number(value):value;}
 const workDate=Date.parse(a.order.work_date?.slice(0,10)??'');
 row[0]=Number.isFinite(workDate)?workDate/86400000+25569:'';
 row[1]=r.C||a.technician;row[2]=a.order.ticket_number;row[3]=a.internalOrderType;row[4]=a.resolvedCloseType;row[30]=a.poNumber;
 // The controller's NCE serial supplies BH and drives the reservation lookup for AE.
 row[59]=a.order.nce_sn.trim();
 // The customer groups Wi-Fi 6 and F50 ONT quantities in column AB.
 if(a.material){
  const column=a.material.code==='10000527'?69:a.material.code==='10000526'?70:['1000149','10000519'].includes(a.material.code)?28:27;
  row[column]=a.material.quantity;
 }
 // BJ holds the device count; BK:BN keep the original AP serial fields.
 row[61]=a.extenders.length;
 for(const device of a.extenders)row[61+device.slot]=device.serial;
 [row[66],row[67],row[68]]=a.fttrQuantities;
 row[atb2120ReportColumn]=a.atb2120Quantity;
 for(const [key,quantity] of Object.entries(a.materialQuantities??{})){
  const column=Number(key);
  if(Number.isInteger(column)&&column>=5&&column<row.length&&!readOnlyQuantityColumns.has(column)&&typeof quantity==='number'&&Number.isFinite(quantity)&&quantity>=0)row[column]=quantity;
 }
 return row;
}

export function deliveryMaterialReportRow(a:AuditOrder){
 const row=deliveryRow(a);
 row[69]=''; // BR: F30 Primary
 row[70]=''; // BS: F30 Edge
 return row;
}
