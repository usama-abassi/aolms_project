import {endpoint} from '@/lib/api';
import {getAssuranceSubmissionsService} from '@/lib/services/registry';
import {readRecordMonth,recordMonthBounds} from '@/lib/services/record-month';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const GET=endpoint(['technician'],({query,actor})=>{
 const service=getAssuranceSubmissionsService();
 const view=query.get('view');
 if(query.get('mode')==='months')return service.taskMonths(actor,view);
 const {from,to}=recordMonthBounds(readRecordMonth(query.get('month')));
 return service.tasks(actor,view,from,to);
});
