import {endpoint} from '@/lib/api';
import {db} from '@/lib/db';
import {ServiceAssurance} from '@/lib/services/service-assurance';
import {readRecordMonth} from '@/lib/services/record-month';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=endpoint(['controller','admin'],({query})=>{
 const service=new ServiceAssurance(db);
 const project=query.get('project_id')||'';
 if(query.get('mode')==='months')return service.responseMonths(project);
 const month=readRecordMonth(query.get('month'));
 return service.audit(project,month);
});
