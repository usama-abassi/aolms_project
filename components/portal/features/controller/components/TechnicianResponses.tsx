'use client';

import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {responseFields} from '@/lib/services/service-delivery/model';
import {Button} from '../../../components/Button';
import {LoadingState} from '../../../components/LoadingState';
import {Modal} from '../../../components/Modal';
import {api} from '../../assurance/api';

type ResponseRow={
 id:string;
 orderNumber:string;
 workDate:string|null;
 technician:string|null;
 responseAt:string|null;
 status:'draft'|'submitted'|'locked';
 values:Record<string,string>;
};
type ResponsePage={rows:ResponseRow[];hasMore:boolean};

const bahrainTime=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bahrain'});
const formatTime=(value:string|null)=>value?bahrainTime.format(new Date(value)):'—';
const inputStyle='w-full rounded-lg border-neutral-300 bg-transparent text-sm dark:border-neutral-600';

export default function TechnicianResponses({projectId,userId}:{projectId:string;userId:string}){
 const [open,setOpen]=useState(false);
 const [date,setDate]=useState('');
 const [order,setOrder]=useState('');
 const [search,setSearch]=useState({date:'',order:'',page:1});
 const responses=useQuery({
  queryKey:['technician-responses',userId,projectId,search],
  enabled:open,
  queryFn:({signal})=>api<ResponsePage>('/service-delivery/workflow?'+new URLSearchParams({
   mode:'responses',project_id:projectId,date:search.date,order:search.order,page:String(search.page)
  }),{signal})
 });

 return <>
  <Button variant="outline" onClick={()=>setOpen(true)}>Technicians response</Button>
  <Modal isOpen={open} onClose={()=>setOpen(false)} title="Technicians response" size="full">
   <div className="space-y-4 text-sm">
    <form className="flex flex-wrap items-end gap-3" onSubmit={event=>{
     event.preventDefault();
     setSearch({date,order:order.trim(),page:1});
    }}>
     <label className="grid gap-1">
      <span>Response date (Bahrain)</span>
      <input type="date" className={inputStyle} value={date} onChange={event=>setDate(event.target.value)}/>
     </label>
     <label className="grid gap-1">
      <span>Order number</span>
      <input className={inputStyle} value={order} onChange={event=>setOrder(event.target.value)}/>
     </label>
     <Button type="submit">Search</Button>
     <Button variant="ghost" onClick={()=>{setDate('');setOrder('');setSearch({date:'',order:'',page:1});}}>Clear</Button>
    </form>
    {responses.isPending&&<LoadingState message="Loading technician responses…"/>}
    {responses.error&&<p role="alert">Couldn’t load technician responses. {responses.error.message}</p>}
    {responses.data?.rows.length===0&&<p role="status">No saved technician responses match. If the order is in the response sheet, check Response Sync in Configuration and compare the technician email and submission month with the saved order.</p>}
    {responses.data?.rows.map(row=><details key={row.id} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-700">
     <summary className="cursor-pointer break-words">
      <strong>Order {row.orderNumber}</strong>
      {' · '}{row.technician||row.values.C||'Unknown technician'}
      {' · '}{row.status==='draft'?'Draft (pending submission)':row.status==='locked'?'Submitted (locked)':'Submitted'}
      {' · '}{formatTime(row.responseAt)}
     </summary>
     <dl className="mt-3 grid gap-3 sm:grid-cols-2">
      <div><dt className="font-medium">Order work date</dt><dd>{row.workDate||'—'}</dd></div>
      {responseFields.filter(field=>field.key!=='A'&&row.values[field.key]?.trim()).map(field=>
       <div key={field.key} className="min-w-0">
        <dt className="font-medium">{field.label.trim()}</dt>
        <dd className="whitespace-pre-wrap break-words">{row.values[field.key]}</dd>
       </div>
      )}
     </dl>
    </details>)}
    {(search.page>1||responses.data?.hasMore)&&<div className="flex items-center gap-3">
     <Button variant="outline" disabled={search.page===1} onClick={()=>setSearch(current=>({...current,page:current.page-1}))}>Previous</Button>
     <span>Page {search.page}</span>
     <Button variant="outline" disabled={!responses.data?.hasMore} onClick={()=>setSearch(current=>({...current,page:current.page+1}))}>Next</Button>
    </div>}
   </div>
  </Modal>
 </>;
}
