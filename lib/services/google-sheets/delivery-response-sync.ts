import 'server-only';
import {db} from '@/lib/db';
import {atb2120ResponseKeys,calculateResponse,norm,responseFields} from '../service-delivery/model';
import {GoogleSheetsClient} from './google-client';

import {responseSpreadsheetId,responseTab} from './delivery-response-source';

const headerKey=(value:unknown)=>norm(value).replace(/\s+/g,' ')
 .replace(/^(atb2120-t-1-sa for fiber & drum storing \()1000522\)/,(_match,prefix)=>prefix+'10000522)');
const headerAliases:Record<string,string>={email:'email address','order no':'order number','order no.':'order number','order #':'order number','submission timestamp':'timestamp'};
const repeatedMaterials=[
 {keys:['S','AA','AR','BA'],label:'Invisible Optical cable (1000525)'},
 {keys:['Q','AB','AN','AY'],label:'Quick SC/APC Connector Green HC (1000186)'},
 {keys:['BJ','BK','BL','BM'],label:'ATB2121-S-5U-SC/APC indoor wall mounted (10000524) Splitter'},
];
const refreshedKeys=[...atb2120ResponseKeys,...repeatedMaterials.flatMap(group=>group.keys)];

function localResponseDate(value:unknown,dayFirst:boolean){
 if(typeof value==='number'){
  return Number.isFinite(value)&&value>=25569&&value<=2958465
   ?new Date(Math.round((value-25569)*86400000)):null;
 }
 if(typeof value!=='string')return null;
 const text=value.trim();
 const iso=text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2}):(\d{2})$/);
 const slash=text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})(?:\s*(AM|PM))?$/i);
 const parts=iso??slash;
 if(!parts)return null;
 const year=Number(parts[iso?1:3]);
 const month=Number(parts[iso||dayFirst?2:1]);
 const day=Number(parts[iso?3:dayFirst?1:2]);
 const hour=Number(parts[4]),minute=Number(parts[5]),second=Number(parts[6]);
 const meridiem=parts[7]?.toUpperCase();
 if(year<1970||month<1||month>12||day<1||day>31||minute>59||second>59||
  (meridiem?hour<1||hour>12:hour>23))return null;
 const date=new Date(Date.UTC(year,month-1,day,meridiem?hour%12+(meridiem==='PM'?12:0):hour,minute,second));
 return date.getUTCDate()===day?date:null;
}

export function readDeliveryResponses(values:unknown[][],timeZone:string,locale='en-US'){
 const positions=new Map<string,number[]>();
 (values[0]??[]).forEach((value,index)=>{
  const label=headerKey(value),key=headerAliases[label]??label;
  const indexes=positions.get(key)??[];
  indexes.push(index);
  positions.set(key,indexes);
 });
 // Sheets repeats the label, while Excel can append a slot number. Reserve
 // numbered slots first so moving a numbered column cannot shift the others.
 const materialPositions=new Map<string,number>();
 for(const {keys,label} of repeatedMaterials){
  const base=headerKey(label);
  const repeated=positions.get(base)??[];
  const numbered=keys.map((_,i)=>positions.get(base+' '+(i+1))?.shift());
  if(!repeated.length&&!numbered.some(i=>i!==undefined))continue;
  keys.forEach((key,i)=>{
   const index=numbered[i]??repeated.shift();
   if(index!==undefined)materialPositions.set(key,index);
  });
 }
 const fieldsByColumn=responseFields.flatMap(({key,label})=>{
  const header=headerKey(label);
  const index=materialPositions.get(key)??positions.get(header)?.shift()??(atb2120ResponseKeys.some(field=>field===key)
   ?positions.get(header.replace(/ [2-4]$/,''))?.shift():undefined);
  return index===undefined?[]:[[key,index] as const];
 });
 const columns=new Map(fieldsByColumn);
 const timestampColumn=columns.get('A'),orderColumn=columns.get('D');
 if(timestampColumn===undefined||orderColumn===undefined)return [];
 const clock=new Intl.DateTimeFormat('en',{timeZone,timeZoneName:'longOffset'});
 const dateOrder=new Intl.DateTimeFormat(locale.replace(/_/g,'-'),{month:'numeric',day:'numeric',timeZone:'UTC'})
  .formatToParts(new Date(Date.UTC(2026,0,2))).find(part=>part.type==='month'||part.type==='day');
 const latest=new Map<string,{timestamp:string;order:string;fields:Record<string,string>}>();
 for(const row of values.slice(1)){
  const order=String(row[orderColumn]??'').trim();
  if(!order)continue;
  const answers=Object.fromEntries(fieldsByColumn.map(([key,index])=>[key,String(row[index]??'')]));
  if(!norm(answers.E)||!norm(answers.G))continue;
  const local=localResponseDate(row[timestampColumn],dateOrder?.type==='day');
  if(!local)continue;
  const offset=clock.formatToParts(local).find(part=>part.type==='timeZoneName')?.value.replace('GMT','')||'+00:00';
  const timestamp=new Date(local.toISOString().slice(0,-1)+offset).toISOString();
  if((latest.get(order)?.timestamp??'')>timestamp)continue;
  const fields=calculateResponse(answers);
  fields.A=timestamp;
  latest.set(order,{timestamp,order,fields});
 }
 return [...latest.values()];
}

const matchOrders=`WITH incoming AS (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS r("timestamp" timestamptz,"order" text,fields jsonb)
), matching_orders AS (
 SELECT t.id ticket_id,t.technician_id,r."order",r."timestamp",r.fields,
  coalesce(lower(trim(t.spreadsheet_fields->'delivery'->>'actioned'))='delivered',false) AS delivered,
  t.work_date=(r."timestamp" AT TIME ZONE 'Asia/Bahrain')::date AS same_work_date
 FROM incoming r JOIN assurance_tickets t ON trim(t.ticket_number)=r."order"
 JOIN projects project ON project.id=t.project_id AND project.code='SERVICE_ASSURANCE'
), ranked_orders AS (
 SELECT *,count(*) OVER (PARTITION BY "order") AS matches,
  count(*) FILTER (WHERE delivered) OVER (PARTITION BY "order") AS delivered_matches,
  count(*) FILTER (WHERE delivered AND same_work_date) OVER (PARTITION BY "order") AS same_date_delivered_matches
 FROM matching_orders
), candidates AS (
 SELECT * FROM ranked_orders
 WHERE matches=1 OR (delivered AND (delivered_matches=1 OR (same_work_date AND same_date_delivered_matches=1)))
)`;

const canReplaceResponse=`(
 assurance_submissions.submitted_at IS NULL OR assurance_submissions.submitted_at < excluded.submitted_at
 OR coalesce(assurance_submissions.delivery_fields->>'E',assurance_submissions.response_order_type,'') !~ '[^[:space:]]'
 OR coalesce(assurance_submissions.delivery_fields->>'G',assurance_submissions.response_connection_type,'') !~ '[^[:space:]]'
)`;

// Existing sheet imports need the newly mapped quantities even when their timestamps match.
const materialFields=`(SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb)
 FROM jsonb_each(excluded.delivery_fields) WHERE key IN (${refreshedKeys.map(key=>`'${key}'`).join(',')}))`;
const mergedMaterials=`(assurance_submissions.delivery_fields || ${materialFields})`;
const canUpdateResponse=`(${canReplaceResponse} OR (assurance_submissions.submitted_at=excluded.submitted_at
 AND ${mergedMaterials} IS DISTINCT FROM assurance_submissions.delivery_fields))`;
const updateResponse=`delivery_fields=CASE WHEN ${canReplaceResponse} THEN excluded.delivery_fields ELSE ${mergedMaterials} END,
 response_order_type=CASE WHEN ${canReplaceResponse} THEN excluded.response_order_type ELSE assurance_submissions.response_order_type END,
 response_connection_type=CASE WHEN ${canReplaceResponse} THEN excluded.response_connection_type ELSE assurance_submissions.response_connection_type END,
 submitted_at=excluded.submitted_at,
 edit_deadline=CASE WHEN ${canReplaceResponse} THEN excluded.edit_deadline ELSE assurance_submissions.edit_deadline END,
 updated_at=now(),version=assurance_submissions.version+1`;

const importWithMigration=`${matchOrders}
 INSERT INTO assurance_submissions(ticket_id,delivery_sheet_import,delivery_fields,response_order_type,response_connection_type,submitted_at,edit_deadline,status)
 SELECT ticket_id,true,fields,fields->>'E',fields->>'G',"timestamp","timestamp",'locked'
 FROM candidates
 ON CONFLICT(ticket_id) WHERE delivery_sheet_import DO UPDATE SET ${updateResponse}
 WHERE ${canUpdateResponse}
 RETURNING id`;

// Older databases require an owner. Use the matched order's assignment and preserve native forms.
const importBeforeMigration=`${matchOrders}
 INSERT INTO assurance_submissions(ticket_id,technician_id,delivery_fields,response_order_type,response_connection_type,submitted_at,edit_deadline,status)
 SELECT ticket_id,technician_id,fields,fields->>'E',fields->>'G',"timestamp","timestamp",'locked'
 FROM candidates WHERE technician_id IS NOT NULL
 ON CONFLICT(ticket_id,technician_id) DO UPDATE SET ${updateResponse}
 WHERE assurance_submissions.status='locked' AND ${canUpdateResponse}
 RETURNING id`;

export async function syncDeliveryResponses(){
 return db.transaction(async tx=>{
  const [lock]=await tx.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) locked',['service-delivery-technician-responses']);
  if(!lock.locked)return {status:'already_running'};
  await db.query("UPDATE delivery_response_sync_state SET sync_status='running',last_attempt_at=now(),latest_error=NULL WHERE id=1");
  try{
   const google=new GoogleSheetsClient();
   const base=`sheets.googleapis.com/v4/spreadsheets/${responseSpreadsheetId}`;
   const metadata=await google.request(base+'?fields=properties(timeZone,locale)');
   const data=await google.request(base+'/values/'+encodeURIComponent(`'${responseTab}'`)+'?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
   const responses=readDeliveryResponses(data.values??[],metadata.properties.timeZone,metadata.properties.locale);
   const [schema]=await tx.query(`SELECT EXISTS(
    SELECT 1 FROM pg_index
    WHERE indexrelid=to_regclass('public.assurance_submission_delivery_sheet_ticket')
    AND indisvalid
   ) AS migrated`);
   const importSql=schema.migrated?importWithMigration:importBeforeMigration;
   let imported=0;
   for(let start=0;start<responses.length;start+=200){
    const inserted=await tx.query(importSql,[JSON.stringify(responses.slice(start,start+200))]);
    imported+=inserted.length;
   }
   await tx.query("UPDATE delivery_response_sync_state SET sync_status='success',last_success_at=now(),imported=$1 WHERE id=1",[imported]);
   return {status:'success',imported};
  }catch(error){
   await db.query("UPDATE delivery_response_sync_state SET sync_status='error',latest_error=$1 WHERE id=1",[error instanceof Error?error.message:'Synchronization failed']);
   throw error;
  }
 });
}

export async function deliveryResponseSyncStatus(){
 const [status]=await db.query(`SELECT CASE WHEN sync_status='running' AND last_attempt_at < now()-interval '6 minutes'
  THEN 'interrupted' ELSE sync_status END AS sync_status,last_attempt_at,last_success_at,latest_error,imported
  FROM delivery_response_sync_state WHERE id=1`);
 return status;
}
