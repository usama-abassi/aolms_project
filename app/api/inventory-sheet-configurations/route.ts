import {body,endpoint} from '@/lib/api';
import {db} from '@/lib/db';
import {InventorySheetSync} from '@/lib/services/google-sheets/inventory-sheet-sync';

export const maxDuration=300;

export const GET=endpoint(['admin','controller'],()=>new InventorySheetSync(db).list());
export const POST=endpoint(['admin','controller'],async({query,request,actor})=>{
 const input=await body(request);
 const service=new InventorySheetSync(db);
 return query.get('mode')==='sync'?service.run(input?.id,actor.userId):service.save(input,actor);
});
