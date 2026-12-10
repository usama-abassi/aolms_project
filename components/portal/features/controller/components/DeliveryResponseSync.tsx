'use client';
import {useState} from 'react';
import {useMutation,useQuery} from '@tanstack/react-query';
import {api} from '../../assurance/api';
import {Button} from '../../../components/Button';
import {LoadingState} from '../../../components/LoadingState';
import {Modal} from '../../../components/Modal';
import {responseSpreadsheetUrl,responseTab} from '@/lib/services/google-sheets/delivery-response-source';

type Status={sync_status:string;last_attempt_at:string|null;last_success_at:string|null;latest_error:string|null;imported:number|null};
const time=(value:string|null)=>value?new Date(value).toLocaleString():'—';

export default function DeliveryResponseSync(){
 const [open,setOpen]=useState(false);
 const status=useQuery({queryKey:['delivery-response-sync'],queryFn:()=>api<Status>('/delivery-response-sync'),enabled:open,refetchInterval:5000});
 const sync=useMutation({mutationFn:()=>api('/delivery-response-sync',{method:'POST'}),onSettled:()=>status.refetch()});
 const data=status.data;
 const error=status.error?.message||data?.latest_error||sync.error?.message;
 return <>
  <Button variant="outline" onClick={()=>{sync.reset();setOpen(true);}}>Response Sync</Button>
  <Modal isOpen={open} onClose={()=>setOpen(false)} title="Technician Response Sync" footer={
   <Button onClick={()=>sync.mutate()} isLoading={sync.isPending} disabled={status.isPending||data?.sync_status==='running'}>Sync Now</Button>
  }>
   <div className="space-y-3 text-sm">
    <p>Service Delivery technician responses from <strong>{responseTab}</strong>.</p>
    <p><a className="break-all text-primary-600 underline dark:text-primary-300" href={responseSpreadsheetUrl} target="_blank" rel="noreferrer">{responseSpreadsheetUrl}</a></p>
    {status.isPending&&!status.isError&&<LoadingState message="Loading sync status…"/>}
    {data&&<dl className="grid gap-3 sm:grid-cols-2" aria-live="polite">
     <div><dt className="font-medium">Status</dt><dd className="capitalize">{data.sync_status.replace(/_/g,' ')}</dd></div>
     <div><dt className="font-medium">Last attempt</dt><dd>{time(data.last_attempt_at)}</dd></div>
     <div><dt className="font-medium">Last successful sync</dt><dd>{time(data.last_success_at)}</dd></div>
     <div><dt className="font-medium">Imported on last success</dt><dd>{data.imported??'—'}</dd></div>
    </dl>}
    {error&&<p role="alert" className="text-danger-600 dark:text-danger-400">{error}</p>}
   </div>
  </Modal>
 </>;
}
