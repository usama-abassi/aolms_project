'use client';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {api} from '../../assurance/api';
import {Button} from '../../../components/Button';
import {Card} from '../../../components/Card';
import {LoadingState} from '../../../components/LoadingState';
type Status={sheet_url:string;sync_status:string;last_attempt_at:string|null;last_success_at:string|null;latest_error:string|null;details:{records?:number;inserted_or_updated?:number;removed?:number}};
const time=(value:string|null)=>value?new Date(value).toLocaleString():'—';
export default function OntSheetSync(){
 const status=useQuery({queryKey:['ont-sheet-sync'],queryFn:()=>api<Status>('/ont-sheet-sync'),refetchInterval:30000});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function sync(){setBusy(true);setError('');try{await api('/ont-sheet-sync',{method:'POST'});await status.refetch();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Card title="ONT Inventory Google Sheet"><div className="space-y-4 text-sm">
  <p className="text-neutral-500">AOLMS imports the customer-defined ONT source ranges from the fixed inventory workbook. The first matching ONT Check category is used for each serial number. Removed source rows are removed from the synchronized inventory.</p>
  {status.isPending?<LoadingState message="Loading ONT sync status…"/>:status.data&&<>
   <p><a className="break-all text-primary-600 underline dark:text-primary-300" href={status.data.sheet_url} target="_blank" rel="noreferrer">{status.data.sheet_url}</a></p>
   <dl className="grid gap-2 sm:grid-cols-2"><div><dt className="font-medium">Status</dt><dd>{status.data.sync_status.replace(/_/g,' ')}</dd></div><div><dt className="font-medium">Last successful sync</dt><dd>{time(status.data.last_success_at)}</dd></div><div><dt className="font-medium">Last attempt</dt><dd>{time(status.data.last_attempt_at)}</dd></div><div><dt className="font-medium">Inventory records</dt><dd>{status.data.details.records??'—'}</dd></div></dl>
   {status.data.latest_error&&<p className="text-danger-600 dark:text-danger-400">{status.data.latest_error}</p>}
   <Button onClick={()=>void sync()} disabled={busy}>{busy?'Synchronizing…':'Sync now'}</Button>
  </>}
  {(error||status.error)&&<p role="alert" className="text-danger-600 dark:text-danger-400">{error||status.error?.message}</p>}
 </div></Card>;
}
