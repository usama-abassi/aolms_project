'use client';
import {LoadingState} from '@/components/portal/components/LoadingState';
import {useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useSearchParams,useRouter,usePathname} from 'next/navigation';
import {api} from '../../assurance/api';
import {Button} from '../../../components/Button';
import {Modal} from '../../../components/Modal';
import {Table,type Column} from '../../../components/Table';
import {randomId} from '../../../lib/uuid';
import {inventoryItemLabel,inventoryQuantityLabel,inventoryStep} from '@/lib/inventory-units';
import type {MaterialOrderUsage} from '@/lib/services/service-delivery/dashboard-materials';

type Project={id:string;name:string;code:string};
type Material={id:string;item_code:string;name:string;unit:string;opening:number;received:number;used:number;faulty:number;remaining:number};
type Entry={id:string;item_code:string;name:string;unit:string;kind:string;quantity:number;date:string;reference:string};
type RequestEntry={id:string;created_at:string;technician:string;project:string;item_code:string;name:string;unit:string;quantity:number;reference:string};
type ProjectUsage=Entry&{mutation_id:string;material_id:string;used_by_project_id:string;project:string};
type InventoryData={rows:Material[]};
const field='block w-full rounded-lg border border-neutral-300 bg-white p-2 text-neutral-900 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-100';
const number=(value:number)=>value.toLocaleString(undefined,{maximumFractionDigits:4});
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
export default function Inventory(){
 const params=useSearchParams(),router=useRouter(),path=usePathname();
 const [historyOpen,setHistoryOpen]=useState(false);
 const projects=useQuery({queryKey:['controller-projects'],staleTime:30_000,queryFn:()=>api<Project[]>('/projects')});
 const list=projects.data||[];
 const project=list.find(p=>p.id===params.get('project'))||list.find(p=>p.code==='SERVICE_ASSURANCE')||list[0];
 return <div className="space-y-5"><div><h1 className="text-h2 font-semibold">Inventory</h1><p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Monthly material stock by project</p></div>
 {projects.isPending&&<LoadingState message="Loading projects…"/>}{projects.error&&<p role="alert">{projects.error.message}</p>}
 <div className="flex items-center gap-3 border-b pb-2 dark:border-neutral-700"><div role="tablist" aria-label="Inventory projects" className="flex min-w-0 flex-1 gap-2 overflow-x-auto">{list.map(p=><button key={p.id} role="tab" aria-selected={p.id===project?.id} onClick={()=>{setHistoryOpen(false);router.push(path+'?'+new URLSearchParams({project:p.id}));}} className={`shrink-0 rounded-lg px-4 py-2 text-sm ${p.id===project?.id?'bg-primary-600 text-white':'bg-neutral-100 dark:bg-neutral-800'}`}>{p.name}</button>)}</div><Button className="shrink-0" variant="outline" disabled={!project} onClick={()=>setHistoryOpen(true)}>Request history</Button></div>
 {project&&<ProjectInventory key={project.id} project={project} projects={list} historyOpen={historyOpen} onCloseHistory={()=>setHistoryOpen(false)}/>}
 {!projects.isPending&&!projects.error&&!project&&<p>No projects configured.</p>}
 </div>;
}
function ProjectInventory({project,projects,historyOpen,onCloseHistory}:{project:Project;projects:Project[];historyOpen:boolean;onCloseHistory:()=>void}){
 const client=useQueryClient();
 const [month,setMonth]=useState(today().slice(0,7)),[search,setSearch]=useState('');
 const [stockOpen,setStockOpen]=useState(false);
 const [usageOpen,setUsageOpen]=useState(false);
 const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
 const [mode,setMode]=useState<'entry'|'material'|'adjustment'|'project_usage'|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const [form,setForm]=useState({material_id:'',kind:'received',date:today(),quantity:'',reference:'',name:'',unit:'',item_code:''});
 const [editingUsage,setEditingUsage]=useState<ProjectUsage|null>(null);
 const [usageMaterialId,setUsageMaterialId]=useState<string|null>(null);
 const [destination,setDestination]=useState('');
 const mutation=useRef(''),saving=useRef(false);
 const path=`/material-inventory/${project.id}?month=${month}`;
 const query=useQuery({queryKey:['material-inventory',project.id,month],queryFn:({signal})=>api<InventoryData>(path+'&mode=balances',{signal}),enabled:!!month,refetchInterval:30000});
 const stockHistory=useQuery({queryKey:['material-inventory',project.id,month,'stock-history'],
  queryFn:({signal})=>api<Entry[]>(path+'&mode=stock-history',{signal}),enabled:!!month&&stockOpen,refetchInterval:30000});
 const requestHistory=useQuery({queryKey:['material-inventory',project.id,month,'request-history'],
  queryFn:({signal})=>api<RequestEntry[]>(path+'&mode=request-history',{signal}),enabled:!!month&&historyOpen,refetchInterval:30000});
 const projectUsage=useQuery({queryKey:['material-inventory',project.id,month,'project-usage'],
  queryFn:({signal})=>api<ProjectUsage[]>(path+'&mode=project-usage',{signal}),enabled:!!month&&usageOpen,refetchInterval:30000});
 const rows=query.data?.rows||[],selected=rows.find(r=>r.id===form.material_id);
 const usageMaterial=rows.find(row=>row.id===usageMaterialId);
 const filtered=rows.filter(r=>`${r.item_code} ${r.name}`.toLowerCase().includes(search.toLowerCase()));
 const open=(next:'entry'|'material'|'adjustment'|'project_usage',item?:Material,usage?:ProjectUsage)=>{
  setError('');setSuccess('');mutation.current=randomId();
  setEditingUsage(usage??null);
  setDestination(usage?.used_by_project_id??'');
  setForm({material_id:usage?.material_id||item?.id||rows[0]?.id||'',kind:'received',date:usage?.date??(month===today().slice(0,7)?today():month+'-01'),quantity:usage?String(usage.quantity):'',reference:usage?.reference??'',name:'',unit:'',item_code:''});setMode(next);
 };
 const change=(key:string,value:string)=>{setForm(f=>({...f,[key]:value}));mutation.current=randomId();};
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving.current)return;saving.current=true;setBusy(true);setError('');
  try{
   const body=mode==='material'?{kind:'material',name:form.name,unit:form.unit,item_code:form.item_code}:{kind:mode==='adjustment'||mode==='project_usage'?mode:form.kind,direction:form.kind==='received'?'add':'deduct',material_id:form.material_id,date:form.date,quantity:Number(form.quantity),reference:form.reference,mutation_id:mutation.current,...(mode==='project_usage'?{used_by_project_id:destination,id:editingUsage?.id,previous_mutation_id:editingUsage?.mutation_id}:{})};
   await api(`/material-inventory/${project.id}`,{method:'POST',body:JSON.stringify(body)});
   setMode(null);setSuccess(mode==='material'?'Material added. You can now record its stock.':'Stock entry saved.');
   if(mode!=='material')setMonth(form.date.slice(0,7));
   await client.invalidateQueries({queryKey:['material-inventory',project.id]});
  }catch(err){setError(err instanceof Error?err.message:'Unable to save inventory');}finally{setBusy(false);saving.current=false;}
 };
 async function downloadInventory(){
  if(exporting)return;setExporting(true);setExportError('');
  try{
   const [{exportInventory},data]=await Promise.all([import('@/lib/inventory-export'),api<InventoryData>(path+'&mode=balances')]);
   const bytes=exportInventory(month,data.rows,project.name);
   const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   const link=document.createElement('a');link.href=url;link.download=`${project.name.replace(/[\/:*?"<>|]/g,'_')} Material Consumption Report ${month}.xlsx`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(err){setExportError(err instanceof Error?err.message:'Unable to export inventory');}finally{setExporting(false);}
 }
 const columns:Column[]=[{key:'name',label:'Material',render:(_v:unknown,row:Material)=>inventoryItemLabel(row)},{key:'unit',label:'Unit',render:v=>v||'Not specified'},...(['opening','received','used','faulty','remaining'] as const).map(key=>({key,label:{opening:'Opening stock',received:'Received',used:'Used',faulty:'Faulty',remaining:'Remaining'}[key],render:(v:number,row:Material)=>key==='remaining'&&v<0&&project.code==='SERVICE_ASSURANCE'
  ?<button type="button" aria-label={`View order usage for ${row.name}, ${number(v)} remaining`} className="font-semibold tabular-nums text-red-700 underline dark:text-red-300" onClick={()=>setUsageMaterialId(row.id)}>{number(v)}</button>
  :<span className={`tabular-nums ${key==='remaining'?'font-semibold':''}`}>{number(v)}</span>})),{key:'id',label:'',render:(_v:unknown,row:Material)=><div className="flex gap-2">{project.code==='SERVICE_ASSURANCE'&&row.item_code==='10000522'&&<Button size="sm" onClick={()=>setUsageMaterialId(row.id)}>Controller quantities</Button>}<Button variant="outline" size="sm" onClick={()=>open('entry',row)}>Add entry</Button><Button variant="outline" size="sm" onClick={()=>open('adjustment',row)}>Edit stock</Button></div>}];
 return <section aria-label={`${project.name} inventory`} className="space-y-4">
 <div className="flex flex-wrap items-end gap-3"><label className="text-sm">Month<input type="month" required className={field} value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label><Button variant="outline" disabled={month===today().slice(0,7)} onClick={()=>setMonth(today().slice(0,7))}>Current month</Button><label className="min-w-48 flex-1 text-sm">Search materials<input className={field} placeholder="Material name or item code" value={search} onChange={e=>setSearch(e.target.value)}/></label><Button variant="outline" disabled={exporting||!month||query.isPending||!!query.error} onClick={downloadInventory}>{exporting?'Exporting…':'Export Excel'}</Button><Button variant="outline" onClick={()=>open('material')}>New material</Button><Button disabled={!rows.length||query.isPending||!!query.error} onClick={()=>open('entry')}>Add stock</Button><Button variant="outline" disabled={!rows.length||projects.length<2} onClick={()=>open('project_usage')}>Use in another project</Button></div>
 <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800"><p className="font-medium">Opening stock + received − used − faulty = remaining</p><p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Opening stock equals the remaining balance after the last entry of the previous month. It carries forward automatically, including months with no entries. Enter initial stock only when starting a material. Technician inventory requests deduct stock from the selected project.</p></div>
 {exportError&&<p role="alert" className="text-red-600">{exportError}</p>}
 {success&&<p role="status" className="text-emerald-700 dark:text-emerald-300">{success}</p>}
 {query.error?<div role="alert"><p>{query.error.message}</p><Button variant="outline" onClick={()=>query.refetch()}>Retry</Button></div>:<><Table columns={columns} data={filtered} rowKey="id" isLoading={query.isPending} emptyMessage="No materials match your search."/><p className="text-sm text-neutral-500">{filtered.length} of {rows.length} materials · Quantities are shown in each material’s unit.</p></>}
 {usageMaterial&&<OrderMaterialUsage key={`${month}:${usageMaterial.id}`} path={path} material={usageMaterial} projectId={project.id} month={month} onClose={()=>setUsageMaterialId(null)}/>}
 <details className="rounded-xl border p-4 dark:border-neutral-700" onToggle={event=>setUsageOpen(event.currentTarget.open)}>
  <summary className="cursor-pointer font-medium">Cross-project usage for {month}</summary>
  <p className="my-3 text-sm text-neutral-500">Stock used by another project is deducted from {project.name}.</p>
  <Table columns={[{key:'date',label:'Date'},{key:'project',label:'Used by'},{key:'name',label:'Material',render:(_v,row:ProjectUsage)=>inventoryItemLabel(row)},{key:'quantity',label:'Quantity',render:number},{key:'reference',label:'Note'},{key:'id',label:'Actions',render:(_v,row:ProjectUsage)=><Button variant="outline" size="sm" onClick={()=>open('project_usage',undefined,row)}>Edit usage</Button>}]} data={projectUsage.data||[]} rowKey="id" isLoading={projectUsage.isPending} emptyMessage="No cross-project usage this month."/>
  {projectUsage.error&&<p role="alert">{projectUsage.error.message}</p>}
 </details>
 <details className="rounded-xl border p-4 dark:border-neutral-700" onToggle={event=>setStockOpen(event.currentTarget.open)}><summary className="cursor-pointer font-medium">Stock history for {month}</summary><p className="my-3 text-sm text-neutral-500">Latest 100 entries in this month</p><Table columns={[{key:'date',label:'Date'},{key:'name',label:'Material',render:(_v:unknown,row:Entry)=>inventoryItemLabel(row)},{key:'kind',label:'Entry'},{key:'quantity',label:'Quantity',render:number},{key:'unit',label:'Unit',render:v=>v||'Not specified'},{key:'reference',label:'Reference / note'}]} data={stockHistory.data||[]} rowKey="id" isLoading={stockHistory.isPending} emptyMessage="No stock entries for this month."/>{stockHistory.error&&<p role="alert">{stockHistory.error.message}</p>}</details>
 <Modal isOpen={historyOpen} onClose={onCloseHistory} title={`Request history for ${month}`} size="xl"><p className="my-3 text-sm text-neutral-500">Latest 100 requested items · Times shown in Bahrain time · Updates every 30 seconds</p><Table columns={[{key:'created_at',label:'Requested at',render:v=>new Date(v).toLocaleString('en-GB',{timeZone:'Asia/Bahrain'})},{key:'technician',label:'Technician'},{key:'project',label:'Project'},{key:'name',label:'Inventory item',render:(_v:unknown,row:RequestEntry)=>inventoryItemLabel(row)},{key:'quantity',label:'Quantity / length',render:number},{key:'unit',label:'Unit',render:v=>v||'Not specified'},{key:'reference',label:'Request',render:v=>String(v).replace('inventory-request:','')}]} data={requestHistory.data||[]} rowKey="id" isLoading={requestHistory.isPending} emptyMessage="No inventory requests for this month."/>{requestHistory.error&&<p role="alert" className="mt-3 text-red-600">{requestHistory.error.message}</p>}</Modal>
 <Modal isOpen={mode!==null} onClose={()=>{if(!busy)setMode(null);}} title={mode==='material'?'New material':mode==='adjustment'?'Edit stock':mode==='project_usage'?(editingUsage?'Edit project usage':'Use in another project'):'Add inventory entry'} size="xl">
 <form onSubmit={save} className="space-y-4">{mode==='adjustment'&&<p className="text-sm text-neutral-500">Enter the amount to add or deduct, not the new total. The correction and reason will be recorded in stock history.</p>}<fieldset disabled={busy} className="space-y-4">
 {mode==='material'?<><label className="block text-sm">Material name<input required maxLength={300} className={field} value={form.name} onChange={e=>change('name',e.target.value)}/></label><label className="block text-sm">Item code (optional)<input maxLength={100} className={field} value={form.item_code} onChange={e=>change('item_code',e.target.value)}/></label><label className="block text-sm">Unit<input required maxLength={40} placeholder="e.g. Meter, piece, box" className={field} value={form.unit} onChange={e=>change('unit',e.target.value)}/></label></>:<>
 <label className="block text-sm">Material<select required className={field} disabled={!!editingUsage} value={form.material_id} onChange={e=>change('material_id',e.target.value)}>{rows.map(r=><option key={r.id} value={r.id}>{inventoryItemLabel(r)}</option>)}</select></label>
 {mode==='project_usage'?<label className="block text-sm">Project using the stock<select required className={field} value={destination} onChange={e=>{setDestination(e.target.value);mutation.current=randomId();}}><option value="">Choose project</option>{projects.filter(p=>p.id!==project.id).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>:<label className="block text-sm">{mode==='adjustment'?'Correction type':'Entry type'}<select className={field} value={form.kind} onChange={e=>change('kind',e.target.value)}>{mode==='adjustment'?<><option value="received">Add to stock</option><option value="used">Deduct from stock / used elsewhere</option></>:<><option value="received">Received stock</option><option value="opening">Opening stock (first entry only)</option><option value="faulty">Faulty material</option></>}</select></label>}
 <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"><label className="text-sm">Date<input type="date" required className={field} value={form.date} onChange={e=>change('date',e.target.value)}/></label><label className="text-sm">{inventoryQuantityLabel(selected?.unit)}{mode==='adjustment'?' to add / deduct':''}<input type="number" min={inventoryStep(selected?.unit)} max="999999999999.9999" step={inventoryStep(selected?.unit)} required className={field} value={form.quantity} onChange={e=>change('quantity',e.target.value)}/></label></div>
 {!selected?.unit&&<p className="text-sm text-amber-700 dark:text-amber-300">The reference workbook does not specify a valid unit for this material.</p>}
 <label className="block text-sm">{mode==='adjustment'?'Reason for correction':'Reference / note (optional)'}<input required={mode==='adjustment'} maxLength={mode==='adjustment'?480:500} placeholder={mode==='adjustment'?'Wrong quantity, used elsewhere, or other reason':'Delivery note or receipt number'} className={field} value={form.reference} onChange={e=>change('reference',e.target.value)}/></label></>}
 </fieldset>{error&&<p role="alert" className="text-red-600 dark:text-red-300">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>setMode(null)}>Cancel</Button><Button type="submit" disabled={busy}>{busy?'Saving…':'Save'}</Button></div></form>
 </Modal></section>;
}

function OrderMaterialUsage({path,material,projectId,month,onClose}:{path:string;material:Material;projectId:string;month:string;onClose:()=>void}){
 const client=useQueryClient();
 const endpoint=path+`&mode=order-usage&material_id=${material.id}`;
 const query=useQuery({queryKey:['material-inventory',projectId,month,'order-usage',material.id],
  queryFn:({signal})=>api<MaterialOrderUsage[]>(endpoint,{signal})});
 const [search,setSearch]=useState('');
 const [editing,setEditing]=useState<MaterialOrderUsage|null>(null);
 const [quantities,setQuantities]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const saving=useRef(false);
 const [preview,setPreview]=useState<{row:MaterialOrderUsage;quantity:number}[]|null>(null);
 async function loadReport(file:File){
  setPreview(null);setError('');setSuccess('');setBusy(true);
  try{
   const {read}=await import('xlsx');
   const {controllerQuantities}=await import('@/lib/services/service-delivery/controller-quantities');
   const data=controllerQuantities(read(await file.arrayBuffer(),{sheets:['Material sheet']}),month);
   const changes=(query.data??[]).flatMap(row=>{
    if(!row.date.startsWith(month+'-'))return [];
    const quantity=data.get(row.orderNumber.trim());
    if(quantity===undefined)return [];
    data.delete(row.orderNumber.trim());
    return quantity===row.quantity?[]:[{row,quantity}];
   });
   setPreview(changes);
   setSuccess(changes.length+' changes for '+month+'. '+data.size+' unmatched orders will be skipped.');
  }catch(e){setError(e instanceof Error?e.message:'Unable to read report');}
  finally{setBusy(false);}
 }
 async function applyReport(){
  if(!preview||saving.current)return;
  saving.current=true;setBusy(true);setSuccess('');setError('');
  let saved=0;
  try{
   for(const {row,quantity} of preview){
    const {id,version,submissionId,submissionVersion}=row;
    await api(endpoint,{method:'PATCH',body:JSON.stringify({orderId:id,version,submissionId,submissionVersion,quantities:{74:quantity}})});
    saved++;
   }
   setSuccess(saved+' controller quantities saved.');
  }catch{setError(saved+' saved. Import stopped. Refresh and reload the report to retry.');}
  finally{
   setPreview(null);
   await Promise.all([client.invalidateQueries({queryKey:['material-inventory',projectId]}),client.invalidateQueries({queryKey:['delivery-audit',projectId]})]);
   saving.current=false;setBusy(false);
  }
 }
 const orderRows=(query.data??[]).filter(row=>row.orderNumber.toLowerCase().includes(search.trim().toLowerCase()));
 const open=(row:MaterialOrderUsage)=>{
  setEditing(row);setError('');setSuccess('');
  setQuantities(Object.fromEntries(row.parts.filter(part=>part.editable).map(part=>[part.column,String(part.quantity)])));
 };
 async function save(event:React.FormEvent){
  event.preventDefault();
  if(!editing||saving.current)return;
  saving.current=true;setBusy(true);setError('');
  try{
   const {id,version,submissionId,submissionVersion,orderNumber}=editing;
   await api(endpoint,{method:'PATCH',body:JSON.stringify({orderId:id,version,submissionId,submissionVersion,
    quantities:Object.fromEntries(Object.entries(quantities).map(([key,value])=>[key,Number(value)])),
   })});
   setEditing(null);setSuccess(`Quantity saved for order ${orderNumber}.`);
   await Promise.all([
    client.invalidateQueries({queryKey:['material-inventory',projectId]}),
    client.invalidateQueries({queryKey:['delivery-audit',projectId]}),
   ]);
  }catch(err){setError(err instanceof Error?err.message:'Unable to correct quantity');}
  finally{saving.current=false;setBusy(false);}
 }
 return <Modal isOpen onClose={()=>{if(!busy)onClose();}} title="Order material usage" size="xl">
  <div className="space-y-4">
   <div><p className="font-medium">{inventoryItemLabel(material)}</p><p className="text-sm text-neutral-600 dark:text-neutral-300">{month} remaining {number(material.remaining)} {material.unit}. Earlier orders are shown when their usage carries forward.</p></div>
   {material.item_code==='10000522'&&!editing&&<div className="space-y-2">
    <label className="block">Controller material report · {month}
     <input type="file" accept=".xlsx" className="block" disabled={busy||!query.data||query.isFetching} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadReport(file);}}/>
    </label>
    <p className="text-sm">Column BW supplies the quantity. Blank cells count as zero. Only matching export-ready orders are updated.</p>
    {error&&<p role="alert">{error}</p>}
    {!!preview?.length&&<><div className="max-h-40 overflow-auto">{preview.map(({row,quantity})=><p key={row.id}>{row.orderNumber} · {row.quantity} → {quantity}</p>)}</div>
    <Button disabled={busy} onClick={applyReport}>Save {preview.length} changes</Button> <Button variant="outline" disabled={busy} onClick={()=>{setPreview(null);setSuccess('');}}>Cancel</Button></>}
   </div>}
   <label className="block text-sm">Search order number<input className={field} value={search} onChange={e=>setSearch(e.target.value)}/></label>
   {query.error&&<div role="alert"><p>{query.error.message}</p><Button variant="outline" onClick={()=>query.refetch()}>Retry</Button></div>}
   {success&&<p role="status" className="text-emerald-700 dark:text-emerald-300">{success}</p>}
   {editing&&<form onSubmit={save} className="space-y-3 rounded-lg border p-3 dark:border-neutral-700">
    <p className="font-medium">Edit quantity for order {editing.orderNumber}</p>
    <fieldset disabled={busy} className="space-y-2">
     {editing.parts.filter(part=>part.editable).map(part=><label key={part.column} className="block text-sm">
      {editing.parts.length===1?inventoryQuantityLabel(material.unit):part.label}
      <input type="number" min="0" max="999999999999.9999" step={inventoryStep(material.unit)} required className={field}
       value={quantities[part.column]} onChange={event=>setQuantities(current=>({...current,[part.column]:event.target.value}))}/>
     </label>)}
    </fieldset>
    {error&&<p role="alert" className="text-red-600 dark:text-red-300">{error}</p>}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>setEditing(null)}>Cancel</Button><Button type="submit" disabled={busy}>{busy?'Saving…':'Save quantity'}</Button></div>
   </form>}
   {!query.error&&<Table columns={[
    {key:'orderNumber',label:'Order'},{key:'date',label:'Work date'},{key:'technician',label:'Technician'},
    {key:'quantity',label:'Used',render:number},
    {key:'id',label:'',render:(_value:unknown,row:MaterialOrderUsage)=>row.parts.some(part=>part.editable)
     ?<Button size="sm" variant="outline" disabled={busy||!!preview?.length} onClick={()=>open(row)}>Edit quantity</Button>
     :<span className="text-sm text-neutral-500">From device serials</span>},
   ]} data={orderRows} rowKey="id" isLoading={query.isPending}
    emptyMessage={search?'No orders match your search.':'No order quantities contribute to this material’s balance in this period.'}/>}
  </div>
 </Modal>;
}
