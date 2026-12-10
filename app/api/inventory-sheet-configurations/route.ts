import {body,endpoint} from '@/lib/api';
import {db} from '@/lib/db';
import {HttpException} from '@/lib/http';
import {hasInventorySheetSchema} from '@/lib/services/inventory-ledger';
import {InventorySheetSync} from '@/lib/services/google-sheets/inventory-sheet-sync';

export const maxDuration=300;

async function inventorySheetService(){
 if(!await hasInventorySheetSchema(db))throw new HttpException('Apply the Inventory sheet sync database migration to configure or sync Google Sheets.',503);
 return new InventorySheetSync(db);
}

export const GET=endpoint(['admin','controller'],async()=>(await inventorySheetService()).list());
export const POST=endpoint(['admin','controller'],async({query,request,actor})=>{
 const input=await body(request);
 const service=await inventorySheetService();
 return query.get('mode')==='sync'?service.run(input?.id,actor.userId):service.save(input,actor);
});
