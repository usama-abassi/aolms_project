import * as XLSX from 'xlsx';
import {deliveryRow,type AuditOrder} from './model';
import {dashboardMaterialIndex} from './dashboard-materials';
import template from './report-template.json';

export type DeliveryStockRow={source_key?:string|null;item_code:string|null;name:string;unit:string;opening:number;received:number;used:number;faulty:number;remaining:number;cross_project_used?:number};
export type DeliveryStockMonth={month:string;rows:DeliveryStockRow[]};

export function deliveryReportName(month:string){
 const date=new Date(month+'-01T00:00:00Z');
 const period=new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(date);
 return `Delivery Material Consumption Report (White Pearls) ${period}.xlsx`;
}

const escapeXml=(value:string)=>value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'')
 .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

export function deliveryFile(rows:AuditOrder[],stock:DeliveryStockMonth):Uint8Array {
 const values=rows.filter(row=>row.ready&&row.order.work_date.slice(0,7)===stock.month).map(deliveryRow);
 const buffer=Uint8Array.from(atob(template.workbook),character=>character.charCodeAt(0));
 const archive=XLSX.CFB.read(buffer,{type:'array'});
 const updatePart=(path:string,update:(xml:string)=>string)=>{
  const entry=archive.FileIndex[archive.FullPaths.indexOf('Root Entry/'+path)];
  const content=new TextEncoder().encode(update(new TextDecoder().decode(entry.content as Uint8Array)));
  entry.content=content;
  entry.size=content.length;
 };
 const lastRow=Math.max(5,values.length+4);
 const styles:Record<string,string>=template.rowStyles;
 const materialRows=values.map((row,index)=>{
  const number=index+5;
  const cells=row.map((value,column)=>{
   const letter=XLSX.utils.encode_col(column),address=letter+number;
   const style=styles[letter]===undefined?'':` s="${styles[letter]}"`;
   if(value==null||value===''||(typeof value==='number'&&!Number.isFinite(value)))return `<c r="${address}"${style}/>`;
   if(typeof value==='number')return `<c r="${address}"${style}><v>${value}</v></c>`;
   return `<c r="${address}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  });
  return `<row r="${number}">${cells.join('')}</row>`;
 }).join('');
 updatePart('xl/worksheets/sheet1.xml',xml=>xml.replace(/A1:CS\d+/,`A1:CS${lastRow}`)
  .replace('</sheetData>',()=>materialRows+'</sheetData>'));
 updatePart('xl/tables/table1.xml',xml=>xml.replace(/B5:C\d+/,`B5:C${lastRow}`));
 updatePart('xl/workbook.xml',xml=>xml.replaceAll('Dashboard 2026',`Dashboard ${stock.month.slice(0,4)}`));

 const dashboard=XLSX.read(buffer,{sheets:['Dashboard 2026']}).Sheets['Dashboard 2026'];
 const inventory=new Map(stock.rows.map(row=>[row.item_code,row]));
 const dashboardInventory=new Map<number,DeliveryStockRow>();
 for(const item of stock.rows){
  const index=dashboardMaterialIndex(item),previous=dashboardInventory.get(index);
  if(index>=0&&(!previous||(!previous.source_key&&item.source_key)))dashboardInventory.set(index,item);
 }
 const dashboardItems=(column:string)=>{
  const item=dashboardInventory.get(XLSX.utils.decode_col(column)-1);
  if(item)return [item];
  const codes=String(dashboard[column+'2']?.v??'').match(/\b\d{7,8}\b/g)??[];
  return codes.map(code=>inventory.get(code)).filter(value=>value!==undefined);
 };
 updatePart('xl/worksheets/sheet2.xml',xml=>xml
  .replace(/(<c r="BB3"[^>]*><is><t>)not using/,'$1BW')
  .replace(/(<c r="BB6"[^>]*>)<v>[^<]*<\/v>/,`$1<f>SUM('Material sheet'!BW5:BW${lastRow})</f><v>${values.reduce((total,row)=>total+(Number(row[74])||0),0)}</v>`)
  // Include controller additions below the exported rows, excluding the four header rows.
  .replace(/(<c r="AW6"[^>]*>)<v>[^<]*<\/v>/,`$1<f>SUM('Material sheet'!BR5:BR1048576)</f><v>${values.reduce((total,row)=>total+(Number(row[69])||0),0)+dashboardItems('AW').reduce((total,item)=>total+(item.cross_project_used??0),0)}</v>`)
  .replace(/(<c r="([A-Z]+)6"[^>]*>)(<f>)([^<]*)(<\/f>)/g,(cell,start:string,column:string,open:string,formula:string,close:string)=>{
   const used=dashboardItems(column).reduce((total,item)=>total+(item.cross_project_used??0),0);
   return used?`${start}${open}(${formula})+${used}${close}`:cell;
  })
  .replace(/<c\b([^>]*?\br="([A-Z]+)([578])"[^>]*?)(?:\/>|>(?:(?!<c\b|<\/c>)[\s\S])*<\/c>)/g,
  (cell,attributes:string,column:string,row:string)=>{
   if(column==='A')return cell;
   const field=row==='5'?'opening':row==='7'?'received':'faulty';
   const items=dashboardItems(column);
   const amount=items.reduce((total,item)=>total+item[field],0);
   return items.length?`<c${attributes}><v>${amount}</v></c>`:cell;
  }));
 return new Uint8Array(XLSX.CFB.write(archive,{type:'array',fileType:'zip',compression:true}));
}
