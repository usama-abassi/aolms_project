import 'server-only';
import {db,type Database} from '@/lib/db';
import type {Actor} from '@/lib/auth';
import {BadRequestException} from '@/lib/http';
import {GoogleSheetsClient} from './google-client';

export const ONT_SPREADSHEET_ID='1eAKOF1uR7bYygG0FgI9RePNIJ_0mZDGvdwdPtULdm8U';
export const ONT_SPREADSHEET_URL=`https://docs.google.com/spreadsheets/d/${ONT_SPREADSHEET_ID}/edit`;
export const ONT_SYNC_SOURCE_FILE=`google:${ONT_SPREADSHEET_ID}`;

type Source={model:string;sheet:string;aliases?:string[];range:string;serial:number;po:number;item?:number;description?:number};
export const ontSources:Source[]=[
 {model:'W6',sheet:'Wifi 6 ONT Summary',range:'H2:K',serial:0,item:1,description:2,po:3},
 {model:'H5',sheet:'Voice H5 ONT Summary',range:'B4:D',serial:0,item:1,po:2},
 {model:'X8',sheet:'8X ONT ',range:'B1:D',serial:0,po:2},
 {model:'W5',sheet:'W5',range:'I2000:M',serial:0,description:2,po:4},
 {model:'Amwaj',sheet:'Amwaj',range:'A2:C',serial:0,po:2},
 {model:'FTTR',sheet:'FTTR',range:'E2:H',serial:0,item:1,description:2,po:3},
 {model:'W6 Retrived',sheet:'Wifi 6 ONT Summary',range:'H12601:K13667',serial:0,item:1,description:2,po:3},
 {model:'FTTRF50',sheet:'FTTR F50',range:'D2:H',serial:3,item:0,description:1,po:4},
 {model:'iFTTRF50 - 91',sheet:'FTTR F50 AP',range:'D2:H',serial:3,item:0,description:1,po:4},
 {model:'iFTTR F50 600',sheet:'IFTTR F50 600',range:'D2:H',serial:3,item:0,description:1,po:4},
 {model:'Saas - 25',sheet:'Saas F50',range:'A2:G',serial:3,item:0,description:5,po:6},
 {model:'FTTR / F30 AP received in aug',sheet:'Copy of FTTR received august 20',aliases:['FTTR received august 2026'],range:'D2:H',serial:3,item:0,description:1,po:4},
];

export type OntSheetRecord={source_sheet:string;source_row:number;data:Record<string,string|number>;original_data:Record<string,string|number>};
const value=(row:unknown[],index:number|undefined)=>index===undefined?'':String(row[index]??'').trim();
const firstRow=(range:string)=>Number(/\d+/.exec(range)?.[0]??1);
function fitRange(range:string,rowCount:number){
 const match=/^([A-Z]+)(\d+):([A-Z]+)(\d+)?$/.exec(range);
 if(!match||!match[4])return range;
 return `${match[1]}${match[2]}:${match[3]}${Math.min(Number(match[4]),rowCount)}`;
}

export function parseOntSourceRanges(valueRanges:Array<{values?:unknown[][]}>){
 const records:OntSheetRecord[]=[];
 const claimed=new Set<string>();
 ontSources.forEach((source,index)=>{
  const start=firstRow(source.range);
  for(const [offset,row] of (valueRanges[index]?.values??[]).entries()){
   const serial=value(row,source.serial).toUpperCase(),po=value(row,source.po);
   if(!/^[A-Z0-9]{10,}$/.test(serial)||!po||claimed.has(serial))continue;
   claimed.add(serial);
   const itemCode=value(row,source.item),description=value(row,source.description);
   const data:Record<string,string|number>={serial_number:serial,po_number:po,model:source.model,quantity:1};
   if(itemCode)data.item_code=itemCode;
   records.push({source_sheet:source.model,source_row:start+offset,data,original_data:{source_sheet:source.sheet,source_range:source.range,description}});
  }
 });
 return records;
}

export class OntSheetSyncService{
 constructor(private database:Database=db,private google=new GoogleSheetsClient()){}
 async status(){
  const [state]=await this.database.query('SELECT * FROM ont_sheet_sync_state WHERE id=1');
  return {sheet_url:ONT_SPREADSHEET_URL,sync_status:state?.sync_status??'not_started',last_attempt_at:state?.last_attempt_at??null,last_success_at:state?.last_success_at??null,latest_error:state?.latest_error??null,details:state?.last_details??{}};
 }
 async run(actor:Actor){
  try{return await this.database.transaction(async tx=>{
   const [lock]=await tx.query("SELECT pg_try_advisory_xact_lock(hashtextextended('ont-sheet-sync',0)) locked");
   if(!lock.locked)return {status:'already_running'};
   await tx.query("INSERT INTO ont_sheet_sync_state(id,created_by,sync_status,last_attempt_at,latest_error) VALUES(1,$1,'running',now(),NULL) ON CONFLICT(id) DO UPDATE SET created_by=COALESCE(ont_sheet_sync_state.created_by,EXCLUDED.created_by),sync_status='running',last_attempt_at=now(),latest_error=NULL",[actor.userId]);
   const metadata=await this.google.request(`sheets.googleapis.com/v4/spreadsheets/${ONT_SPREADSHEET_ID}?fields=sheets.properties`);
   const sheets:Array<{properties:{title:string;gridProperties:{rowCount:number}}}>=metadata.sheets??[];
   const query=new URLSearchParams({valueRenderOption:'FORMATTED_VALUE',majorDimension:'ROWS'});
   for(const source of ontSources){
    const names=[source.sheet,...source.aliases??[]];
    const sheet=names.map(name=>sheets.find(item=>item.properties.title===name)??sheets.find(item=>item.properties.title.trim().toLowerCase()===name.trim().toLowerCase())).find(Boolean);
    if(!sheet)throw new BadRequestException(`ONT source tab "${source.sheet}" was not found in the fixed inventory workbook`);
    const range=fitRange(source.range,sheet.properties.gridProperties.rowCount);
    query.append('ranges',`'${sheet.properties.title.replace(/'/g,"''")}'!${range}`);
   }
   const response=await this.google.request(`sheets.googleapis.com/v4/spreadsheets/${ONT_SPREADSHEET_ID}/values:batchGet?${query}`);
   const records=parseOntSourceRanges(response.valueRanges??[]);
   await tx.query('CREATE TEMP TABLE ont_sheet_stage(source_sheet text NOT NULL,source_row integer NOT NULL,data jsonb NOT NULL,original_data jsonb NOT NULL) ON COMMIT DROP');
   for(let offset=0;offset<records.length;offset+=1000){
    const batch=JSON.stringify(records.slice(offset,offset+1000));
    await tx.query("INSERT INTO ont_sheet_stage SELECT source_sheet,source_row,data,original_data FROM jsonb_to_recordset($1::jsonb) AS r(source_sheet text,source_row integer,data jsonb,original_data jsonb)",[batch]);
   }
   const changed=await tx.query(`INSERT INTO equipment_records(kind,category,data,source_file,source_sheet,source_row,original_data,updated_by)
    SELECT 'ont',data->>'model',data,$1,source_sheet,source_row,original_data,$2 FROM ont_sheet_stage
    ON CONFLICT(kind,source_file,source_sheet,source_row) DO UPDATE SET category=EXCLUDED.category,data=EXCLUDED.data,original_data=EXCLUDED.original_data,updated_by=EXCLUDED.updated_by,version=equipment_records.version+1,updated_at=now()
    WHERE equipment_records.category IS DISTINCT FROM EXCLUDED.category OR equipment_records.data IS DISTINCT FROM EXCLUDED.data OR equipment_records.original_data IS DISTINCT FROM EXCLUDED.original_data RETURNING id`,[ONT_SYNC_SOURCE_FILE,actor.userId]);
   const removed=await tx.query(`DELETE FROM equipment_records e WHERE e.kind='ont' AND e.source_file=$1 AND NOT EXISTS(SELECT 1 FROM ont_sheet_stage s WHERE s.source_sheet=e.source_sheet AND s.source_row=e.source_row) RETURNING id`,[ONT_SYNC_SOURCE_FILE]);
   const details={records:records.length,inserted_or_updated:changed.length,removed:removed.length};
   await tx.query("UPDATE ont_sheet_sync_state SET sync_status='success',last_success_at=now(),latest_error=NULL,last_details=$1 WHERE id=1",[JSON.stringify(details)]);
   return {status:'success',...details};
  });}catch(error){
   const message=error instanceof Error?error.message:'ONT synchronization failed';
   await this.database.query("INSERT INTO ont_sheet_sync_state(id,created_by,sync_status,last_attempt_at,latest_error) VALUES(1,$1,'error',now(),$2) ON CONFLICT(id) DO UPDATE SET sync_status='error',last_attempt_at=now(),latest_error=EXCLUDED.latest_error",[actor.userId,message]);
   throw error;
  }
 }
}
