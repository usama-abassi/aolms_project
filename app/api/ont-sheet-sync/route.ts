import {endpoint} from '@/lib/api';
import {OntSheetSyncService} from '@/lib/services/google-sheets/ont-sheet-sync';
export const maxDuration=300;
const service=new OntSheetSyncService();
export const GET=endpoint(['admin','controller'],()=>service.status());
export const POST=endpoint(['admin','controller'],({actor})=>service.run(actor));
