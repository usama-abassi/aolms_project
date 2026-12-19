import 'server-only';
import {Database} from '@/lib/db';
import {BadRequestException, ConflictException} from '@/lib/http';
import {uuid} from '@/lib/api';
import {isPieceUnit} from '@/lib/inventory-units';
import {inventoryLedger} from './inventory-ledger';
import type {Actor} from '@/lib/auth';
import {ServiceDelivery} from './service-delivery/service';
import {applyDeliveryUsage,dashboardMaterialIndex,deliveryMaterialRows,materialOrderUsage} from './service-delivery/dashboard-materials';

function date(value:unknown):string {
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value) throw new BadRequestException('Use a valid date');
 return value;
}
function text(value:unknown,max:number,required=false){
 if(typeof value!=='string'||value.trim().length>max||(required&&!value.trim()))throw new BadRequestException('Check the material name, unit and reference');
 return value.trim();
}
export class MaterialInventory {
 constructor(private db:Database){}
 private async project(id:string,db=this.db){
  uuid(id);
  const [project]=await db.query("SELECT id,code FROM projects WHERE id=$1",[id]);
  // The saved display-name migration maps SERVICE_ASSURANCE to Service Delivery.
  if(!project)throw new BadRequestException('Project not found');
  return project;
 }
 async list(projectId:string,month:string,actor?:Actor,includeHistory=true){
  const start=this.monthStart(month);
  const project=await this.project(projectId);
  const ledger=await inventoryLedger(this.db);
  const rows=await this.db.query(`SELECT m.id,m.source_key,m.item_code,m.name,m.unit,
   COALESCE(sum(CASE WHEN e.entry_date < $2::date THEN CASE WHEN e.kind IN ('used','faulty') THEN -e.quantity ELSE e.quantity END
    WHEN e.kind='opening' THEN e.quantity ELSE 0 END),0)::float8 AS opening,
   COALESCE(sum(e.quantity) FILTER (WHERE e.kind='received' AND e.entry_date >= $2::date),0)::float8 AS received,
   COALESCE(sum(e.quantity) FILTER (WHERE e.kind='used' AND e.entry_date >= $2::date),0)::float8 AS used,
   COALESCE(sum(e.quantity) FILTER (WHERE e.entry_date >= $2::date AND movement.used_by_project_id IS NOT NULL),0)::float8 AS cross_project_used,
   COALESCE(sum(e.quantity) FILTER (WHERE e.kind='faulty' AND e.entry_date >= $2::date),0)::float8 AS faulty,
   COALESCE(sum(CASE WHEN e.kind IN ('used','faulty') THEN -e.quantity ELSE e.quantity END),0)::float8 AS remaining
   FROM inventory_materials m LEFT JOIN ${ledger.entries} e ON e.material_id=m.id AND e.entry_date < ($2::date + interval '1 month')
   LEFT JOIN inventory_entries movement ON movement.id=e.id
   WHERE m.project_id=$1 GROUP BY m.id ORDER BY m.source_key NULLS LAST,m.created_at,m.id`,[projectId,start]);
  const [history,requestHistory]=includeHistory
   ?await Promise.all([this.stockEntries(projectId,start,ledger),this.requestEntries(projectId,start)])
   :[[],[]];
  if(actor&&project.code==='SERVICE_ASSURANCE'&&rows.length){
   const nextMonth=new Date(start+'T00:00:00Z');
   nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);
   const lastOpening=ledger.entries==='inventory_effective_entries'?`LEFT JOIN LATERAL (
    SELECT max(month) AS month FROM inventory_sheet_balances WHERE material_id=m.id AND month<=$2::date AND opening IS NOT NULL
   ) anchor ON true`:'CROSS JOIN (SELECT NULL::date AS month) anchor';
   const ledgerUse=await this.db.query(`SELECT m.id,to_char(anchor.month,'YYYY-MM') AS "openingMonth",
     COALESCE(sum(e.quantity),0)::float8 AS quantity
     FROM inventory_materials m ${lastOpening}
     LEFT JOIN inventory_entries e ON e.material_id=m.id AND e.kind='used' AND e.used_by_project_id IS NULL AND e.entry_date<$2::date
      AND (anchor.month IS NULL OR e.entry_date>=anchor.month)
     WHERE m.project_id=$1 GROUP BY m.id,anchor.month`,[projectId,start]);
   const priorUse=new Map(ledgerUse.map(row=>[row.id,{openingMonth:row.openingMonth,quantity:row.quantity}]));
   const tracked=rows.filter(row=>dashboardMaterialIndex(row)>=0);
   const openingMonths=tracked.map(row=>priorUse.get(row.id)?.openingMonth).sort();
   const earliest=openingMonths.every(Boolean)?openingMonths[0]:null;
   const orders=tracked.length?await new ServiceDelivery(this.db).audit(projectId,actor,nextMonth.toISOString().slice(0,10),earliest?earliest+'-01':null):[];
   return {rows:applyDeliveryUsage(rows,orders,month,priorUse),history,requestHistory};
  }
  return {rows,history,requestHistory};
 }
 private monthStart(month:string){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new BadRequestException('Use a valid month');
  return date(month+'-01');
 }
 private async orderUsageScope(database:Database,projectId:string,month:string,materialId:string){
  const start=this.monthStart(month);
  const project=await this.project(projectId,database);
  if(project.code!=='SERVICE_ASSURANCE')throw new BadRequestException('Order material usage is available for Service Delivery');
  uuid(materialId);
  const materials=await database.query(`SELECT id,source_key,item_code,name,unit FROM inventory_materials
   WHERE project_id=$1 ORDER BY source_key NULLS LAST,created_at,id`,[projectId]);
  const material=materials.find(row=>row.id===materialId);
  if(!material)throw new BadRequestException('Material does not belong to this project');
  const tracked=deliveryMaterialRows(materials).get(dashboardMaterialIndex(material))?.id===materialId;
  const end=new Date(start+'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth()+1);
  const ledger=await inventoryLedger(database);
  const [anchor]=ledger.entries==='inventory_effective_entries'?await database.query(`SELECT to_char(max(month),'YYYY-MM-DD') AS date
   FROM inventory_sheet_balances WHERE material_id=$1 AND month<=$2::date AND opening IS NOT NULL`,[material.id,start]):[];
  return {material,tracked,from:anchor?.date??null,to:end.toISOString().slice(0,10)};
 }
 async orderUsage(projectId:string,month:string,materialId:string,actor:Actor){
  const {material,tracked,from,to}=await this.orderUsageScope(this.db,projectId,month,materialId);
  if(!tracked)return [];
  const orders=await new ServiceDelivery(this.db).audit(projectId,actor,to,from);
  return orders.flatMap(order=>{
   const usage=materialOrderUsage(material,order);
   return usage?[usage]:[];
  });
 }
 async correctOrderUsage(projectId:string,month:string,materialId:string,input:unknown,actor:Actor){
  if(!input||typeof input!=='object')throw new BadRequestException('Order and quantity are required');
  const {orderId,version,submissionId,submissionVersion,quantities}=input as {
   orderId:string;version:number;submissionId:string;submissionVersion:number;quantities:Record<string,unknown>;
  };
  uuid(orderId);uuid(submissionId);
  if(!Number.isInteger(version)||!Number.isInteger(submissionVersion)||!quantities||typeof quantities!=='object'||Array.isArray(quantities))throw new BadRequestException('Order and quantity are required');
  const changes=Object.entries(quantities);
  if(!changes.length)throw new BadRequestException('Enter a corrected quantity');
  return this.db.transaction(async tx=>{
   const {material,tracked,from,to}=await this.orderUsageScope(tx,projectId,month,materialId);
   if(!tracked)throw new BadRequestException('This material has no linked order usage');
   const [ticket]=await tx.query('SELECT id,version,spreadsheet_fields FROM assurance_tickets WHERE id=$1 AND project_id=$2 FOR UPDATE',[orderId,projectId]);
   const [audit]=ticket?await new ServiceDelivery(tx).auditRows(projectId,actor,to,from,orderId):[];
   const usage=audit&&materialOrderUsage(material,audit);
   const [response]=usage?await tx.query('SELECT version FROM assurance_submissions WHERE id=$1 FOR SHARE',[usage.submissionId]):[];
   if(!usage||ticket.version!==version||usage.submissionId!==submissionId||response?.version!==submissionVersion||usage.submissionVersion!==submissionVersion){
    throw new ConflictException('Order usage changed. Refresh and try again.');
   }
   const overrides={...audit.materialQuantities};
   const previous:Record<string,number>={},updated:Record<string,number>={};
   for(const [key,quantity] of changes){
    const part=usage.parts.find(part=>String(part.column)===key&&part.editable);
    if(!part)throw new BadRequestException('This quantity is calculated from the order’s device serial numbers or is outside the selected material');
    if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<0||quantity>=1e12||Math.abs(quantity*10000-Math.round(quantity*10000))>0.01||isPieceUnit(material.unit)&&!Number.isInteger(quantity)){
     throw new BadRequestException('Enter a nonnegative quantity in the material’s unit with up to four decimal places');
    }
    if(quantity===part.quantity)continue;
    previous[key]=part.quantity;updated[key]=quantity;overrides[part.column]=quantity;
   }
   if(!Object.keys(updated).length)return {id:orderId};
   const fields={...ticket.spreadsheet_fields,delivery_material_quantities:overrides};
   await tx.query('UPDATE assurance_tickets SET spreadsheet_fields=$2,version=version+1,updated_at=clock_timestamp() WHERE id=$1',[orderId,JSON.stringify(fields)]);
   await tx.query(`INSERT INTO audit_logs(user_id,table_name,record_id,action,old_values,new_values)
    VALUES($1,'assurance_tickets',$2,'update',$3,$4)`,[actor.userId,orderId,
    JSON.stringify({material_id:materialId,quantities:previous}),JSON.stringify({material_id:materialId,quantities:updated})]);
   return {id:orderId};
  });
 }
 async history(projectId:string,month:string,kind:'stock'|'requests'){
  const start=this.monthStart(month);
  await this.project(projectId);
  return kind==='stock'?this.stockEntries(projectId,start,await inventoryLedger(this.db)):this.requestEntries(projectId,start);
 }
 async projectUsage(projectId:string,month:string){
  const start=this.monthStart(month);
  await this.project(projectId);
  return this.db.query(`SELECT e.id,e.mutation_id,e.material_id,e.used_by_project_id,p.name AS project,
   m.item_code,m.name,m.unit,e.quantity::float8 AS quantity,to_char(e.entry_date,'YYYY-MM-DD') AS date,e.reference
   FROM inventory_entries e JOIN inventory_materials m ON m.id=e.material_id JOIN projects p ON p.id=e.used_by_project_id
   WHERE m.project_id=$1 AND e.entry_date >= $2::date AND e.entry_date < ($2::date + interval '1 month')
   ORDER BY e.entry_date DESC,e.created_at DESC,e.id`,[projectId,start]);
 }
 private async stockEntries(projectId:string,start:string,ledger:Awaited<ReturnType<typeof inventoryLedger>>){
  return this.db.query(`SELECT e.id,m.item_code,m.name,m.unit,e.kind,e.${ledger.reportedQuantity}::float8 AS quantity,to_char(e.entry_date,'YYYY-MM-DD') AS date,e.reference
   FROM ${ledger.entries} e JOIN inventory_materials m ON m.id=e.material_id
   WHERE m.project_id=$1 AND e.entry_date >= $2::date AND e.entry_date < ($2::date + interval '1 month')
   ORDER BY e.entry_date DESC,e.created_at DESC LIMIT 100`,[projectId,start]);
 }
 private async requestEntries(projectId:string,start:string){
  return this.db.query(`SELECT e.id,e.created_at,e.quantity::float8 AS quantity,e.reference,
   COALESCE(p.full_name,e.actor_id::text) AS technician,pr.name AS project,m.item_code,m.name,m.unit
   FROM inventory_entries e JOIN inventory_materials m ON m.id=e.material_id
   JOIN projects pr ON pr.id=m.project_id LEFT JOIN profiles p ON p.id=e.actor_id
   WHERE m.project_id=$1 AND e.kind='used' AND e.reference LIKE 'inventory-request:%'
    AND e.entry_date >= $2::date AND e.entry_date < ($2::date + interval '1 month')
   ORDER BY e.created_at DESC,e.id LIMIT 100`,[projectId,start]);
 }
 async create(projectId:string,body:any,actorId:string){
  await this.project(projectId);
  if(!body||typeof body!=='object')throw new BadRequestException('Entry is required');
  if(body.kind==='material'){
   const name=text(body.name,300,true),unit=text(body.unit,40,true),code=text(body.item_code??'',100);
   const [item]=await this.db.query('INSERT INTO inventory_materials(project_id,item_code,name,unit) VALUES($1,$2,$3,$4) RETURNING id',[projectId,code,name,unit]);
   return item;
  }
  const crossProject=body.kind==='project_usage';
  const destination=crossProject?uuid(body.used_by_project_id??''):null;
  const editId=crossProject&&body.id?uuid(body.id):null;
  if(destination===projectId)throw new BadRequestException('Choose a different project');
  if(crossProject)body={...body,kind:'used'};
  const adjustment=body.kind==='adjustment';
  if(adjustment){
   if(!['add','deduct'].includes(body.direction))throw new BadRequestException('Choose add or deduct stock');
   const reason=text(body.reference,480,true);
   body={...body,kind:body.direction==='add'?'received':'used',reference:`Stock correction: ${reason}`};
  }
  if(!crossProject&&!adjustment&&!['opening','received','faulty'].includes(body.kind))throw new BadRequestException('Choose opening stock, received or faulty');
  const materialId=uuid(body.material_id),mutationId=uuid(body.mutation_id),entryDate=date(body.date);
  if(typeof body.quantity!=='number'||!Number.isFinite(body.quantity)||body.quantity<=0||body.quantity>=1e12||Math.abs(body.quantity*10000-Math.round(body.quantity*10000))>0.01)throw new BadRequestException('Quantity must be positive with up to four decimal places');
  const reference=text(body.reference??'',500);
  return this.db.transaction(async tx=>{
   const [material]=await tx.query('SELECT id,unit FROM inventory_materials WHERE id=$1 AND project_id=$2 FOR UPDATE',[materialId,projectId]);
   if(!material)throw new BadRequestException('Material does not belong to this project');
   if(destination)await this.project(destination,tx);
   const [previous]=await tx.query('SELECT *,to_char(entry_date,\'YYYY-MM-DD\') AS date FROM inventory_entries WHERE mutation_id=$1',[mutationId]);
   if(previous){
    if(previous.material_id!==materialId||previous.kind!==body.kind||Number(previous.quantity)!==body.quantity||previous.actor_id!==actorId||previous.reference!==reference||previous.date!==entryDate||(previous.used_by_project_id??null)!==destination||(editId&&previous.id!==editId))throw new ConflictException('This request ID has already been used');
    return {id:previous.id};
   }
   if(isPieceUnit(material.unit)&&!Number.isInteger(body.quantity))throw new BadRequestException('Quantity(Piece/s) must be a whole number');
   if(body.kind==='opening'){
    const ledger=await inventoryLedger(tx);
    const [exists]=await tx.query(`SELECT id FROM ${ledger.entries} WHERE material_id=$1 LIMIT 1`,[materialId]);
    if(exists)throw new ConflictException('Opening stock must be the first entry for a material. Record additional stock as received.');
   }else{
    const [opening]=await tx.query("SELECT to_char(entry_date,'YYYY-MM-DD') AS date FROM inventory_entries WHERE material_id=$1 AND kind='opening'",[materialId]);
    if(opening&&entryDate<opening.date)throw new BadRequestException('Entry date cannot precede opening stock');
   }
   if(crossProject){
    let entry;
    let checkFrom=entryDate;
    if(editId){
     const [existing]=await tx.query(`SELECT mutation_id,to_char(entry_date,'YYYY-MM-DD') AS date FROM inventory_entries
      WHERE id=$1 AND material_id=$2 AND used_by_project_id IS NOT NULL`,[editId,materialId]);
     if(!existing||existing.mutation_id!==body.previous_mutation_id)throw new ConflictException('This usage entry changed. Refresh and try again.');
     if(existing.date.slice(0,7)!==entryDate.slice(0,7))throw new BadRequestException('Keep the usage date in the original month');
     checkFrom=existing.date<entryDate?existing.date:entryDate;
     [entry]=await tx.query(`UPDATE inventory_entries SET quantity=$2,entry_date=$3,reference=$4,actor_id=$5,mutation_id=$6,used_by_project_id=$7
      WHERE id=$1 RETURNING id`,[editId,body.quantity,entryDate,reference,actorId,mutationId,destination]);
    }else{
     [entry]=await tx.query(`INSERT INTO inventory_entries(material_id,kind,quantity,entry_date,reference,actor_id,mutation_id,used_by_project_id)
      VALUES($1,'used',$2,$3,$4,$5,$6,$7) RETURNING id`,[materialId,body.quantity,entryDate,reference,actorId,mutationId,destination]);
    }
    await this.checkDeduction(tx,materialId,checkFrom,0);
    return entry;
   }
   if(body.kind==='faulty'||body.kind==='used')await this.checkDeduction(tx,materialId,entryDate,body.quantity);
   const [entry]=await tx.query('INSERT INTO inventory_entries(material_id,kind,quantity,entry_date,reference,actor_id,mutation_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[materialId,body.kind,body.quantity,entryDate,reference,actorId,mutationId]);
   return entry;
  });
 }
 private async checkDeduction(tx:Database,materialId:string,entryDate:string,quantity:number){
    const ledger=await inventoryLedger(tx);
    const [balance]=await tx.query(`SELECT min(balance)::float8 AS minimum FROM (
     SELECT sum(delta) OVER (ORDER BY day) AS balance,day FROM (
      SELECT entry_date AS day,sum(CASE WHEN kind IN ('used','faulty') THEN -quantity ELSE quantity END) AS delta
      FROM ${ledger.entries} WHERE material_id=$1 GROUP BY entry_date
      UNION ALL SELECT $2::date,0
     ) d
    ) b WHERE day >= $2::date${ledger.sheetOpeningLimit}`,[materialId,entryDate]);
    if(Number(balance.minimum)<quantity)throw new BadRequestException('Deduction exceeds available stock on this or a later date');
 }
}
