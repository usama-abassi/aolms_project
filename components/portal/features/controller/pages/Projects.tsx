'use client';
import dynamic from 'next/dynamic';
import {RouteSkeleton} from '@/components/portal/components/PageSkeleton';
import {LoadingState} from '@/components/portal/components/LoadingState';
import { useQuery } from '@tanstack/react-query';
import {useSearchParams,useRouter,usePathname} from 'next/navigation';
import { api, currentUserId } from '../../assurance/api';
import RecordMonthSelect from '../../assurance/RecordMonthSelect';
import {monthPath,useRecordMonths} from '../../assurance/useRecordMonths';
const DeliverySpreadsheet=dynamic(()=>import('../components/DeliverySpreadsheet'),{loading:RouteSkeleton});
const AssuranceSpreadsheet=dynamic(()=>import('../components/AssuranceSpreadsheet'),{loading:RouteSkeleton});
import {type SyncColumn} from '@/lib/services/google-sheets/sync-model';
import { Card } from '../../../components/Card';
import TechnicianResponses from '../components/TechnicianResponses';

export default function ControllerProjects(){
 const params=useSearchParams();const router=useRouter();const pathname=usePathname();const setParams=(values:Record<string,string>)=>router.push(pathname+'?'+new URLSearchParams(values));
 const projects=useQuery({queryKey:['controller-projects'],staleTime:30_000,queryFn:()=>api<Array<{id:string;name:string;code:string;is_active:boolean}>>('/projects'),refetchInterval:30000});
 const user=useQuery({queryKey:['session-user-id'],queryFn:currentUserId});
 const list=projects.data||[];
 const project=list.find(p=>p.id===params.get('project'))||list[0];
 const delivery=project?.code==='SERVICE_ASSURANCE';
 const supported=delivery||project?.code==='SERVICE_DELIVERY';
 const availableMonths=useRecordMonths(
  `${delivery?'/service-delivery/workflow':'/service-assurance'}?mode=months&project_id=${project?.id??''}`,
  !!project&&!!user.data&&supported);
 const months=availableMonths.data??[];
 const requestedMonth=params.get('month');
 const month=requestedMonth??months[0]??'';
 const waitingForMonths=supported&&requestedMonth===null&&availableMonths.isPending;
 const configuredMonths=useRecordMonths(`/sheet-configurations?mode=months&project_id=${project?.id??''}`,!!project&&supported);
 const columns=useQuery({
  queryKey:['sheet-configuration-grid',project?.id,month],enabled:!!project&&supported&&!!month,staleTime:30_000,
  queryFn:({signal})=>api<SyncColumn[]>(monthPath(`/sheet-configurations?mode=grid&project_id=${project?.id}`,month),{signal})
 });
 // Fetch the grid's records and optional column configuration together.
 const records=useQuery({
  queryKey:delivery?['delivery-orders',project?.id,month]:['/service-assurance',user.data,project?.id,month],
  enabled:!!project&&!!user.data&&supported&&!waitingForMonths&&(requestedMonth!==null||availableMonths.isSuccess),
  queryFn:({signal})=>api(monthPath(`${delivery?'/service-delivery/workflow':'/service-assurance'}?project_id=${project?.id}`,month),{signal}),
  staleTime:15_000
 });
 const options=[...months,...(configuredMonths.data??[])];
 if(projects.isPending||user.isPending)return <LoadingState message="Loading projects…"/>;
 if(projects.error||user.error)return <p role="alert">{projects.error?.message||user.error?.message}</p>;
 return <div className="space-y-4"><h1 className="text-h2 font-semibold">Projects</h1>
 <div role="tablist" aria-label="Projects" className="flex min-w-0 gap-2 overflow-x-auto border-b border-neutral-200 pb-2 dark:border-neutral-700">
 {list.map(p=><button key={p.id} role="tab" aria-selected={p.id===project?.id} onClick={()=>{setParams({project:p.id});}} className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm sm:px-4 ${p.id===project?.id?'bg-primary-600 text-white':'bg-neutral-100 dark:bg-neutral-800'}`}>{p.name}</button>)}
 </div>
 <div className="flex flex-wrap items-end gap-3">
 {!waitingForMonths&&<RecordMonthSelect months={options} value={month} onChange={month=>setParams({project:project?.id||'',month})}/>}
 {delivery&&project&&user.data&&<TechnicianResponses key={project.id} projectId={project.id} userId={user.data}/>}
 </div>
 {(configuredMonths.error||columns.error)&&<p role="alert">Sheet configuration unavailable: {configuredMonths.error?.message||columns.error?.message}</p>}
 {(waitingForMonths||(supported&&!!month&&columns.isPending))?<LoadingState message="Loading record months…"/>:supported&&availableMonths.error&&requestedMonth===null?<p role="alert">{availableMonths.error.message}</p>:supported&&records.isPending?<LoadingState message="Loading records…"/>:supported&&records.error?<p role="alert">{records.error.message}</p>:!project?<Card>No projects configured.</Card>:project.code==='SERVICE_ASSURANCE'?<DeliverySpreadsheet key={`${user.data}:${project.id}:${month}:${JSON.stringify(columns.data)}`} projectId={project.id} userId={user.data!} month={month} columns={columns.data}/>:project.code==='SERVICE_DELIVERY'?<AssuranceSpreadsheet key={`${user.data}:${project.id}:${month}:${JSON.stringify(columns.data)}`} projectId={project.id} userId={user.data!} month={month} columns={columns.data} serviceAssurance/>:<Card title={project.name}>This project workflow is not available yet.</Card>}
 </div>;
}
