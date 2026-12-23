import {read,utils} from 'xlsx';
import {deliveryRow,deliveryTemplate,readOnlyQuantityColumns,type AuditOrder} from './model';
import reportTemplate from './report-template.json';

type MaterialIdentity={source_key?:string|null;item_code:string|null;name:string};
type DashboardMaterial={sourceKey:string;code:string;name:string;usageColumns:number[]};

export const dashboardMaterialCode=(value:unknown)=>{
 const code=String(value??'').trim().toLowerCase().replace(/\s+/g,' ').replace(/\s*\/\s*/g,'/');
 return code==='none'?'':code;
};
const materialName=(value:string)=>value.trim().toLowerCase().replace(/\s+/g,' ');
let materials:DashboardMaterial[]|undefined;

function dashboardMaterials(){
 if(materials)return materials;
 const buffer=Uint8Array.from(atob(reportTemplate.workbook),character=>character.charCodeAt(0));
 const dashboard=read(buffer,{sheets:['Dashboard 2026']}).Sheets['Dashboard 2026'];
 materials=Array.from({length:utils.decode_range(dashboard['!ref']!).e.c},(_,index)=>{
  const letter=utils.encode_col(index+1);
  const formula=String(dashboard[letter+'6']?.f??'');
  const columns=letter==='AW'?['BR']:letter==='AX'?['BS']:letter==='BB'?['BW']:
   [...formula.matchAll(/SUM\('Material sheet'!([A-Z]+):\1\)/g)].map(match=>match[1]);
  return {sourceKey:'dashboard-'+String(index+2).padStart(2,'0'),code:dashboardMaterialCode(dashboard[letter+'2']?.v),
   name:materialName(String(dashboard[letter+'4']?.v??'')),usageColumns:[...new Set(columns)].map(utils.decode_col)};
 });
 return materials;
}

export function dashboardMaterialIndex(row:MaterialIdentity){
 const materials=dashboardMaterials();
 const bySource=materials.findIndex(material=>material.sourceKey===row.source_key);
 if(bySource>=0)return bySource;
 const code=dashboardMaterialCode(row.item_code),name=materialName(row.name);
 const byCode=materials.findIndex(material=>code&&material.code===code);
 if(byCode>=0)return byCode;
 const decoratedCode=materials.findIndex(material=>/^\d+$/.test(code)&&material.code.match(/^\d+(?=\s*\()/)?.[0]===code&&!material.code.includes('/'));
 if(decoratedCode>=0)return decoratedCode;
 const byName=materials.flatMap((material,index)=>material.name===name?[index]:[]);
 return byName.length===1?byName[0]:-1;
}

export function deliveryUsageByMonth(orders:AuditOrder[]){
 const materials=dashboardMaterials();
 const months=new Map<string,number[]>();
 for(const audit of orders){
  if(!audit.ready)continue;
  const month=audit.order.work_date.slice(0,7);
  const totals=months.get(month)??materials.map(()=>0);
  const values=deliveryRow(audit);
  for(const [index,material]of materials.entries()){
   for(const column of material.usageColumns){
    const value=values[column];
    if(typeof value==='number'&&Number.isFinite(value))totals[index]+=value;
   }
  }
  months.set(month,totals);
 }
 return months;
}

export function materialOrderUsage(item:MaterialIdentity,audit:AuditOrder){
 const material=dashboardMaterials()[dashboardMaterialIndex(item)];
 if(!material||!audit.ready)return null;
 const values=deliveryRow(audit);
 const parts=material.usageColumns.flatMap(column=>{
  const quantity=values[column];
  const editable=!readOnlyQuantityColumns.has(column);
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||(quantity===0&&(!editable||!Object.hasOwn(audit.materialQuantities??{},column))))return [];
  return [{column,label:deliveryTemplate.headers[3][column]||utils.encode_col(column),quantity,editable}];
 });
 if(!parts.length)return null;
 return {id:audit.id as string,version:audit.version,submissionId:audit.submission.id as string,submissionVersion:audit.submission.version as number,
  orderNumber:audit.order.ticket_number,date:audit.order.work_date.slice(0,10),technician:audit.response.C||audit.technician,
  quantity:Math.round(parts.reduce((total,part)=>total+part.quantity,0)*10000)/10000,parts};
}

export type MaterialOrderUsage=NonNullable<ReturnType<typeof materialOrderUsage>>;

export function deliveryMaterialRows<T extends MaterialIdentity>(rows:T[]){
 const byIndex=new Map<number,T>();
 for(const row of rows){
  const index=dashboardMaterialIndex(row),selected=byIndex.get(index);
  if(index>=0&&(!selected||(!selected.source_key&&row.source_key)))byIndex.set(index,row);
 }
 return byIndex;
}

export function applyDeliveryUsage<T extends MaterialIdentity&{
 id:string;opening:number;received:number;used:number;faulty:number;remaining:number;cross_project_used?:number;
}>(rows:T[],orders:AuditOrder[],month:string,priorLedgerUse:Map<string,{openingMonth:string|null;quantity:number}>){
 const usage=deliveryUsageByMonth(orders);
 const current=usage.get(month);
 const round=(value:number)=>Math.round(value*10000)/10000;
 const byIndex=deliveryMaterialRows(rows);
 const indices=new Map([...byIndex].map(([index,row])=>[row.id,index]));
 return rows.map(row=>{
  const index=indices.get(row.id);
  if(index===undefined)return row;
  const ledger=priorLedgerUse.get(row.id);
  let previous=0;
  for(const [period,totals]of usage){
   if(period<month&&(!ledger?.openingMonth||period>=ledger.openingMonth))previous+=totals[index];
  }
  const opening=round(row.opening+(ledger?.quantity??0)-previous),used=round((current?.[index]??0)+(row.cross_project_used??0));
  return {...row,opening,used,remaining:round(opening+row.received-used-row.faulty)};
 });
}
