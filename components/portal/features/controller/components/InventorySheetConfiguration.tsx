'use client';

import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Button} from '../../../components/Button';
import {Card} from '../../../components/Card';
import {Input} from '../../../components/Input';
import {LoadingState} from '../../../components/LoadingState';
import {api} from '../../assurance/api';

type Project={id:string;name:string};
type Configuration={id:string;project_id:string;month:string;sheet_url:string;tab_name:string;version:number;last_success_at:string|null;latest_error:string|null};
const url='/inventory-sheet-configurations';
const blank:{month:string;sheet_url:string;tab_name:string;version?:number}={month:'',sheet_url:'',tab_name:''};

export default function InventorySheetConfiguration({projects}:{projects:Project[]}){
 const client=useQueryClient();
 const [selected,setSelected]=useState('');
 const [form,setForm]=useState(blank);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const configs=useQuery({queryKey:['inventory-sheet-configurations'],queryFn:()=>api<Configuration[]>(url),refetchInterval:30000});
 const project=projects.find(item=>item.id===selected)||projects[0];

 function selectProject(id:string){
  setSelected(id);
  setForm(blank);
  setMessage('');
  setError('');
 }

 async function run(action:()=>Promise<string>){
  setBusy(true);setError('');setMessage('');
  try{setMessage(await action());}
  catch(error){setError((error as Error).message);}
  finally{await configs.refetch();setBusy(false);}
 }

 if(!project)return <Card>No inventory projects configured.</Card>;
 const monthly=configs.data?.filter(config=>config.project_id===project.id)??[];
 return <div className="space-y-4">
  <div role="tablist" aria-label="Inventory projects" className="flex gap-2 overflow-x-auto border-b border-neutral-200 pb-2 dark:border-neutral-700">
   {projects.map((item,index)=><button key={item.id} type="button" role="tab" id={`inventory-sheet-tab-${item.id}`}
    aria-selected={item.id===project.id} aria-controls={`inventory-sheet-panel-${item.id}`}
    tabIndex={item.id===project.id?0:-1} disabled={busy} onClick={()=>selectProject(item.id)} onKeyDown={event=>{
     const next={ArrowRight:(index+1)%projects.length,ArrowLeft:(index+projects.length-1)%projects.length,Home:0,End:projects.length-1}[event.key];
     if(next===undefined)return;
     event.preventDefault();
     const id=projects[next].id;
     selectProject(id);
     document.getElementById(`inventory-sheet-tab-${id}`)?.focus();
    }}
    className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium ${item.id===project.id?'bg-primary-600 text-white':'bg-neutral-100 dark:bg-neutral-800'}`}>
    {item.name}
   </button>)}
  </div>
  <section role="tabpanel" id={`inventory-sheet-panel-${project.id}`} aria-labelledby={`inventory-sheet-tab-${project.id}`} className="space-y-4">
   <Card title="Monthly inventory sheet">
    <form onSubmit={event=>{
     event.preventDefault();
     void run(async()=>{
      await api(url,{method:'POST',body:JSON.stringify({...form,project_id:project.id})});
      setForm(blank);
      return 'Inventory sheet saved.';
     });
    }}>
     <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Input label="Month" type="month" required disabled={form.version!==undefined} value={form.month} onChange={e=>setForm({...form,month:e.target.value})}/>
      <Input label="Google Sheet URL" type="url" required value={form.sheet_url} onChange={e=>setForm({...form,sheet_url:e.target.value})}/>
      <Input label="Sheet/Tab Name" required maxLength={100} value={form.tab_name} onChange={e=>setForm({...form,tab_name:e.target.value})}/>
      <div className="flex flex-wrap items-end gap-2"><Button type="submit" disabled={busy}>Save inventory sheet</Button>{form.version!==undefined&&<Button variant="ghost" onClick={()=>setForm(blank)}>Cancel</Button>}</div>
     </fieldset>
    </form>
    <p className="mt-3 text-sm text-neutral-500">Sync reads Start of the Month Count, Received Materials and Faulty Materials. Record each receipt or faulty quantity in one place to avoid counting it twice.</p>
   </Card>
   {message&&<p role="status" className="text-sm">{message}</p>}
   {(error||configs.error)&&<p role="alert" className="text-sm text-danger-600 dark:text-danger-400">{error||configs.error?.message}</p>}
   {configs.isPending?<LoadingState message="Loading inventory sheets…"/>:!monthly.length?<p className="text-sm text-neutral-500">No monthly inventory sheets saved for {project.name}.</p>:
   <ul className="space-y-3">
    {monthly.map(config=><li key={config.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-700">
     <div className="min-w-0 space-y-1">
      <div className="font-medium">{config.month} · {config.tab_name}</div>
      <a href={config.sheet_url} target="_blank" rel="noreferrer" className="break-all text-primary-600 underline dark:text-primary-300">{config.sheet_url}</a>
      <div>Last successful sync: {config.last_success_at?new Date(config.last_success_at).toLocaleString():'—'}</div>
      {config.latest_error&&<p className="text-danger-600 dark:text-danger-400">{config.latest_error}</p>}
     </div>
     <div className="flex gap-2">
      <Button variant="outline" disabled={busy} onClick={()=>void run(async()=>{
       const result=await api<{imported:number;withReceived:number;withFaulty:number}>(url+'?mode=sync',{method:'POST',body:JSON.stringify({id:config.id})});
       await client.invalidateQueries({queryKey:['material-inventory']});
       return `Synced ${result.imported} materials for ${config.month}. ${result.withReceived} with received stock and ${result.withFaulty} with faulty stock.`;
      })}>Sync now</Button>
      <Button variant="ghost" disabled={busy} onClick={()=>{setForm({month:config.month,sheet_url:config.sheet_url,tab_name:config.tab_name,version:config.version});setMessage('');setError('');}}>Edit</Button>
     </div>
    </li>)}
   </ul>}
  </section>
 </div>;
}
