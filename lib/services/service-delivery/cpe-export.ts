import * as XLSX from 'xlsx';
import {norm,usesFttrExtenders,type AuditOrder} from './model';
import rates from './cpe-po-rates.json';

const annualHeaders=['Sr','New Quantity \n/ Old Quantity','Service','Order Number','Installation Date','Cost Center','Exchange','Block','Road','House','Flat','Asset description','Quantity','PO','Asset Class','Serial Number','Contractor','Connection Type','LOs','Labor Charge','CPE Charge'];
const fttrHeaders=['New Quantity / Old Quantity','Service (Assurance or Delivery)',...annualHeaders.slice(3,11),'Asset description (Primary or Edge)','Quantity','PO (Reservation Number)',...annualHeaders.slice(14)];
const labor:Record<string,number>={'home pass':32,overhead:32,'home connect':19,reprovide:15,'re-provide':15};
// Rates come from the most recent dated Service Delivery entry for each PO in the CPE workbook.
const poRates:Record<string,Array<string|number>>=rates;

export function cpeDatabaseFile(orders:AuditOrder[],month:string):Uint8Array{
 const mainRows=[];
 const fttrRows=[];
 const ready=orders.filter(audit=>audit.ready&&audit.order.work_date.slice(0,7)===month)
  .sort((a,b)=>a.order.work_date.localeCompare(b.order.work_date));
 const fttrOrders=new Set(ready.filter(audit=>audit.extenders.length>0||audit.poNumber&&usesFttrExtenders(audit.order))
  .map(audit=>audit.order.ticket_number));
 const primarySerials=new Set(ready.filter(audit=>audit.poNumber).map(audit=>norm(audit.order.nce_sn)));
 const exportedSerials=new Set<string>();
 for(const audit of ready){
  const {order}=audit;
  const date=Date.parse(order.work_date.slice(0,10))/86400000+25569;
  const location=[order.ticket_number,date,'',order.exchange,order.block,order.road,order.building,order.flat];
  const upgradeCloseType=norm(order.connection_type)==='upgrade';
  const connection=upgradeCloseType||norm(order.order_type)==='upgrade'?'Upgrade':'New';
  const primarySerial=norm(order.nce_sn);
  if(primarySerial&&audit.poNumber&&!exportedSerials.has(primarySerial)){
   exportedSerials.add(primarySerial);
   if(fttrOrders.has(order.ticket_number)){
    fttrRows.push(['New','Delivery',...location,'Primary',1,audit.poNumber,'',order.nce_sn.trim(),'Whitepearls',connection,order.lo_name,15,62.742]);
   }else{
    const [description,charge]=poRates[audit.poNumber]??[audit.material?.description||audit.ontModel,''];
    mainRows.push([mainRows.length+1,'New Quantity','Service Delivery',...location,description,1,audit.poNumber,'',order.nce_sn.trim(),'Whitepearls',audit.resolvedCloseType,order.lo_name,labor[norm(audit.resolvedCloseType)]??'',charge]);
   }
  }
  for(const extender of audit.extenders){
   const serial=norm(extender.serial);
   if(primarySerials.has(serial)||exportedSerials.has(serial))continue;
   exportedSerials.add(serial);
   fttrRows.push(['New','Delivery',...location,'Edge',1,extender.poNumber,'',extender.serial,'Whitepearls',connection,order.lo_name,5,29.75]);
  }
 }
 const book=XLSX.utils.book_new();
 const address=Array(21).fill('');address[5]='Address';
 const main=XLSX.utils.aoa_to_sheet([address,annualHeaders,...mainRows]);
 main['!merges']=[XLSX.utils.decode_range('F1:K1')];
 const fttr=XLSX.utils.aoa_to_sheet([[],fttrHeaders,...fttrRows]);
 for(const [sheet,rows,dateColumn] of [[main,mainRows,'E'],[fttr,fttrRows,'D']] as const){
  for(let index=0;index<rows.length;index++)sheet[dateColumn+(index+3)].z='dd-mmm-yyyy';
 }
 XLSX.utils.book_append_sheet(book,main,month.slice(0,4)+' Delivery Assurance');
 XLSX.utils.book_append_sheet(book,fttr,'FTTR');
 return XLSX.write(book,{type:'array',bookType:'xlsx'});
}
