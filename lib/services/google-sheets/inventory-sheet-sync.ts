import 'server-only';
import type {Database} from '@/lib/db';
import type {Actor} from '@/lib/auth';
import {uuid} from '@/lib/api';
import {BadRequestException,ConflictException,NotFoundException} from '@/lib/http';
import {isPieceUnit} from '@/lib/inventory-units';
import {parseConfiguration} from './configuration';
import {GoogleSheetsClient} from './google-client';

const labels={
 code:['item no','item number','item code','material code'],
 name:['material','materials','name','material name','description'],
 unit:['unit','unite','uom'],
 opening:['start of the month count','start of month count','start of month','start of the month','opening','opening stock'],
 received:['received','received materials'],
 faulty:['faulty','faulty materials']
};
const normalize=(value:unknown)=>String(value??'').trim().toLowerCase().replace(/\s+/g,' ');
const clean=(value:unknown)=>String(value??'').trim();

function quantity(value:unknown,row:number,label:string){
 if(!clean(value))return null;
 const number=typeof value==='number'?value:/^\d+(?:\.\d+)?$/.test(clean(value))?Number(value):NaN;
 const rounded=Math.round(number*10000);
 if(!Number.isFinite(number)||number<0||number>=1e12||Math.abs(number*10000-rounded)>0.01){
  throw new BadRequestException(`${label} must be a nonnegative quantity with up to four decimals (material ${row}).`);
 }
 return rounded/10000;
}

export function readInventorySheet(values:unknown[][]){
 const locate=(headers:unknown[])=>Object.fromEntries(Object.entries(labels).map(([field,names])=>
  [field,headers.findIndex(value=>names.includes(normalize(value).replace(/[.:]+$/,''))) ])) as Record<keyof typeof labels,number>;
 const hasHeaders=(fields:ReturnType<typeof locate>)=>['name','opening','received','faulty'].every(key=>fields[key as keyof typeof labels]>=0);
 let rows=values;
 let headerIndex=rows.findIndex(row=>hasHeaders(locate(row)));
 if(headerIndex<0&&hasHeaders(locate(values.map(row=>row[0])))){
  const width=values.reduce((max,row)=>Math.max(max,row.length),0);
  rows=Array.from({length:width},(_,column)=>values.map(row=>row[column]));
  headerIndex=rows.findIndex(row=>hasHeaders(locate(row)));
 }
 if(headerIndex<0)throw new BadRequestException('The inventory tab needs Materials, Start of the Month Count, Received Materials and Faulty Materials headers.');
 const columns=locate(rows[headerIndex]);
 const materials=rows.slice(headerIndex+1).flatMap((row,index)=>{
  const name=clean(row[columns.name]),rawCode=clean(row[columns.code]),unit=clean(row[columns.unit]);
  const code=normalize(rawCode)==='none'?'':rawCode;
  const opening=quantity(row[columns.opening],index+1,'Opening stock');
  const received=quantity(row[columns.received],index+1,'Received stock');
  const faulty=quantity(row[columns.faulty],index+1,'Faulty stock');
  if(opening===null&&received===null&&faulty===null)return [];
  if(!name||name.length>300||code.length>100||unit.length>40)throw new BadRequestException(`Check the name, item code and unit for material ${index+1}.`);
  return [{name,code,unit,opening,received:received??0,faulty:faulty??0}];
 });
 if(!materials.length)throw new BadRequestException('The tab contains no inventory quantities.');
 return materials;
}

type CatalogItem={id:string;item_code:string;name:string;unit:string};

export class InventorySheetSync{
 constructor(private db:Database,private google=new GoogleSheetsClient()){}

 async list(){
  return this.db.query(`SELECT id,project_id,to_char(month,'YYYY-MM') AS month,sheet_url,tab_name,version,
   last_attempt_at,last_success_at,latest_error FROM inventory_sheet_configurations ORDER BY month DESC,id`);
 }

 async save(input:unknown,actor:Actor){
  const c=parseConfiguration(input);
  const [project]=await this.db.query('SELECT id FROM projects WHERE id=$1',[c.project_id]);
  if(!project)throw new BadRequestException('Inventory project not found');
  await this.google.validate(c.spreadsheet_id,c.tab_name);
  const version=(input as {version?:unknown}).version;
  const [saved]=version===undefined?
   await this.db.query(`INSERT INTO inventory_sheet_configurations(project_id,month,spreadsheet_id,sheet_url,tab_name,created_by)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(project_id,month) DO NOTHING RETURNING id`,
    [c.project_id,c.month,c.spreadsheet_id,c.sheet_url,c.tab_name,actor.userId]):
   await this.update(c,actor.userId,version);
  if(!saved)throw new ConflictException('This inventory month is already configured or has changed. Reload the configuration.');
  return saved;
 }

 private async update(c:ReturnType<typeof parseConfiguration>,actorId:string,version:unknown){
  if(typeof version!=='number'||!Number.isSafeInteger(version)||version<1)throw new BadRequestException('Inventory configuration version is required');
  return this.db.query(`UPDATE inventory_sheet_configurations SET spreadsheet_id=$3,sheet_url=$4,tab_name=$5,
   created_by=$6,version=version+1,attempt_id=NULL,last_attempt_at=NULL,last_success_at=NULL,latest_error=NULL
   WHERE project_id=$1 AND month=$2 AND version=$7 RETURNING id`,
   [c.project_id,c.month,c.spreadsheet_id,c.sheet_url,c.tab_name,actorId,version]);
 }

 async run(id:string,actorId:string){
  uuid(id);
  const [config]=await this.db.query(`UPDATE inventory_sheet_configurations SET last_attempt_at=now(),attempt_id=gen_random_uuid()
   WHERE id=$1 RETURNING *,to_char(month,'YYYY-MM-DD') AS month_start`,[id]);
  if(!config)throw new NotFoundException('Inventory configuration not found');
  try{
   const tab=encodeURIComponent("'"+config.tab_name.replace(/'/g,"''")+"'");
   const data=await this.google.request(`sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheet_id)}/values/${tab}?valueRenderOption=UNFORMATTED_VALUE`);
   const materials=readInventorySheet(data.values??[]);
   return await this.db.transaction(async tx=>{
    const [current]=await tx.query('SELECT version,attempt_id FROM inventory_sheet_configurations WHERE id=$1 FOR UPDATE',[id]);
    if(current.version!==config.version||current.attempt_id!==config.attempt_id){
     throw new BadRequestException('A newer inventory configuration or sync attempt is active. Run sync again if needed.');
    }
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['inventory-sheet:'+config.project_id]);
    const catalog:CatalogItem[]=await tx.query('SELECT id,item_code,name,unit FROM inventory_materials WHERE project_id=$1 ORDER BY id FOR UPDATE',[config.project_id]);
    const balances=new Map<string,(typeof materials)[number]>();
    for(const material of materials){
     const code=normalize(material.code).replace(/\s*\/\s*/g,'/');
     const sameCode=code?catalog.filter(item=>normalize(item.item_code).replace(/\s*\/\s*/g,'/')===code):[];
     const sameName=catalog.filter(item=>normalize(item.name)===normalize(material.name));
     const candidates=sameCode.length>1?sameCode.filter(item=>sameName.includes(item)):sameCode.length?sameCode:sameName;
     if(candidates.length>1||(sameCode.length>1&&!candidates.length))throw new BadRequestException(`Ambiguous inventory material: ${material.name}`);
     let item=candidates[0];
     if(!item){
      [item]=await tx.query('INSERT INTO inventory_materials(project_id,item_code,name,unit) VALUES($1,$2,$3,$4) RETURNING id,item_code,name,unit',
       [config.project_id,material.code,material.name,material.unit]);
      catalog.push(item);
     }
     if(balances.has(item.id))throw new BadRequestException(`Duplicate inventory material: ${material.name}`);
     if(isPieceUnit(item.unit)&&[material.opening,material.received,material.faulty].some(value=>value!==null&&!Number.isInteger(value))){
      throw new BadRequestException(`Quantity for ${material.name} must be a whole number.`);
     }
     balances.set(item.id,material);
    }
    await tx.query(`DELETE FROM inventory_sheet_balances b USING inventory_materials m
     WHERE b.material_id=m.id AND m.project_id=$1 AND b.month=$2 AND NOT (b.material_id=ANY($3::uuid[]))`,
     [config.project_id,config.month_start,[...balances.keys()]]);
    await tx.query(`INSERT INTO inventory_sheet_balances(material_id,month,opening,received,faulty,actor_id)
     SELECT material_id,$2,opening,received,faulty,$3 FROM jsonb_to_recordset($1::jsonb)
     AS r(material_id uuid,opening numeric,received numeric,faulty numeric)
     ON CONFLICT(material_id,month) DO UPDATE SET opening=excluded.opening,received=excluded.received,
      faulty=excluded.faulty,actor_id=excluded.actor_id,updated_at=now()
     WHERE (inventory_sheet_balances.opening,inventory_sheet_balances.received,inventory_sheet_balances.faulty)
      IS DISTINCT FROM (excluded.opening,excluded.received,excluded.faulty)`,
     [JSON.stringify([...balances].map(([material_id,{opening,received,faulty}])=>({material_id,opening,received,faulty}))),config.month_start,actorId]);
    await tx.query('UPDATE inventory_sheet_configurations SET last_success_at=now(),latest_error=NULL WHERE id=$1',[id]);
    let withReceived=0,withFaulty=0;
    for(const material of balances.values()){
     if(material.received>0)withReceived++;
     if(material.faulty>0)withFaulty++;
    }
    return {imported:balances.size,withReceived,withFaulty};
   });
  }catch(error){
   await this.db.query(`UPDATE inventory_sheet_configurations SET latest_error=$2
    WHERE id=$1 AND version=$3 AND attempt_id=$4`,
    [id,error instanceof Error?error.message:'Inventory synchronization failed',config.version,config.attempt_id]);
   throw error;
  }
 }
}
