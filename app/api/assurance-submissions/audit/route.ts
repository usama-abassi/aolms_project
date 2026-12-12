import {endpoint} from '@/lib/api';
import {getAssuranceSubmissionsService} from '@/lib/services/registry';
import {readRecordMonth,recordMonthBounds} from '@/lib/services/record-month';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const GET=endpoint(['admin','controller'],({query,actor})=>{
 const service=getAssuranceSubmissionsService();
 const project=query.get('project_id')??undefined;
 if(query.get('mode')==='months')return service.auditMonths(actor,project);
 const {from,to}=recordMonthBounds(readRecordMonth(query.get('month')));
 return service.audit(actor,project,from,to);
});
