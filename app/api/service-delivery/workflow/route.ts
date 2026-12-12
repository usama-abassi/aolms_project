import {endpoint,body} from '@/lib/api';
import {db} from '@/lib/db';
import {ServiceDelivery} from '@/lib/services/service-delivery/service';
import {translateDatabaseError} from '@/lib/services/assurance-tickets/assurance-tickets.service';
import {readRecordMonth,recordMonthBounds} from '@/lib/services/record-month';
const service=new ServiceDelivery(db);
export const GET=endpoint(['admin','controller'],async({query,actor})=>{
 const mode=query.get('mode'),project=query.get('project_id')||'';
 if(mode==='metadata')return service.metadata(actor);
 if(mode==='months'||mode==='audit-months')return service.months(project,actor,mode==='audit-months');
 if(mode==='responses')return service.technicianResponses(project,actor,{
  date:query.get('date')||'',order:query.get('order')||'',page:Number(query.get('page')??1)
 });
 const {from,to}=recordMonthBounds(readRecordMonth(query.get('month')));
 return mode==='audit'?service.audit(project,actor,to,from):service.list(project,actor,to,from,query.get('order_id'));
});
export const POST=endpoint(['admin','controller'],async({request,actor})=>service.saveOrder(await body(request),actor).catch(translateDatabaseError));
