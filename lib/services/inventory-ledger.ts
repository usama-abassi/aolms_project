import 'server-only';
import type {Database} from '@/lib/db';

export async function hasInventorySheetSchema(db:Database){
 const [schema]=await db.query(`SELECT to_regclass('public.inventory_effective_entries') IS NOT NULL
  AND to_regclass('public.inventory_sheet_configurations') IS NOT NULL AS enabled`);
 return schema.enabled===true;
}

export async function inventoryLedger(db:Database){
 return await hasInventorySheetSchema(db)
  ? {entries:'inventory_effective_entries',reportedQuantity:'reported_quantity',sheetOpeningLimit:`
     AND day < COALESCE((SELECT min(month) FROM inventory_sheet_balances
      WHERE material_id=$1 AND month>$2::date AND opening IS NOT NULL),'infinity'::date)`}
  : {entries:'inventory_entries',reportedQuantity:'quantity',sheetOpeningLimit:''};
}
