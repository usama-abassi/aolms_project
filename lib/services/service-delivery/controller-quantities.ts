import {utils,type WorkBook} from 'xlsx';

export function controllerQuantities(book:WorkBook,month:string){
 const sheet=book.Sheets['Material sheet'];
 if(!sheet?.['!ref']||String(sheet.BW2?.v)!=='10000522'||!/^order number$/i.test(String(sheet.C4?.v).trim())||!/^date$/i.test(String(sheet.A4?.v).trim())){
  throw new Error('Choose the controller material report with material 10000522 in BW2.');
 }
 const quantities=new Map<string,number>();
 const end=utils.decode_range(sheet['!ref']).e.r+1;
 for(let i=5;i<=end;i++){
  const order=String(sheet['C'+i]?.v??'').trim();
  if(!order||/^assurance$/i.test(order))continue;
  const date=sheet['A'+i]?.v;
  if(typeof date!=='number'||!Number.isFinite(date)||date<1||date>2958465)throw new Error('Check the date in A'+i);
  const day=utils.format_cell({t:'n',v:date,z:'yyyy-mm'},undefined,{date1904:!!book.Workbook?.WBProps?.date1904});
  if(day!==month)continue;
  const cell=sheet['BW'+i];
  const value=String(cell?.v??'').trim();
  if(cell?.t==='e'||(cell?.f&&!value)||!/^\d*$/.test(value)||Number(value)>=1e12)throw new Error('Check the quantity in BW'+i);
  if(quantities.has(order))throw new Error('Duplicate order '+order+' in '+month);
  quantities.set(order,Number(value));
 }
 if(!quantities.size)throw new Error('No orders found for '+month);
 return quantities;
}
