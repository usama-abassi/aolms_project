import {endpoint} from '@/lib/api';
import {db} from '@/lib/db';
import {ServiceAssurance} from '@/lib/services/service-assurance';
import {readRecordMonth} from '@/lib/services/record-month';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=endpoint(['technician'],({query,actor})=>{
 const service=new ServiceAssurance(db);
 const view=query.get('view');
 if(query.get('mode')==='months')return service.responseMonths(null,actor,view);
 const month=readRecordMonth(query.get('month'));
 return service.tasks(actor,month,view);
});
