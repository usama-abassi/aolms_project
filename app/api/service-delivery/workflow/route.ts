import {endpoint,body} from '@/lib/api';
import {db} from '@/lib/db';
import {ServiceDelivery} from '@/lib/services/service-delivery/service';
import {translateDatabaseError} from '@/lib/services/assurance-tickets/assurance-tickets.service';
const service=new ServiceDelivery(db);
export const GET=endpoint(['admin','controller'],async({query,actor})=>{
 const mode=query.get('mode'),project=query.get('project_id')||'';
 if(mode==='metadata')return service.metadata(actor);
 if(mode==='audit')return service.audit(project,actor);
 if(mode==='responses')return service.technicianResponses(project,actor,{
  date:query.get('date')||'',order:query.get('order')||'',page:Number(query.get('page')??1)
 });
 return service.list(project,actor);
});
export const POST=endpoint(['admin','controller'],async({request,actor})=>service.saveOrder(await body(request),actor).catch(translateDatabaseError));
