import {endpoint,body} from '@/lib/api';
import {db} from '@/lib/db';
import {MaterialInventory} from '@/lib/services/material-inventory';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const inventory=new MaterialInventory(db);
export const GET=endpoint(['admin','controller'],({params,query,actor})=>{
 const month=query.get('month')||'',mode=query.get('mode'),project=params.projectId;
 if(mode==='project-usage')return inventory.projectUsage(project,month);
 if(mode==='stock-history'||mode==='request-history')return inventory.history(project,month,mode==='stock-history'?'stock':'requests');
 return inventory.list(project,month,actor,mode!=='balances');
});
export const POST=endpoint(['admin','controller'],async({params,request,actor})=>inventory.create(params.projectId,await body(request),actor.userId),201);
