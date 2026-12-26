'use client';
import {LoadingState} from '@/components/portal/components/LoadingState';
import {Fragment,useEffect,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import RecordMonthSelect from '../../assurance/RecordMonthSelect';
import {recordMonths,inRecordMonth} from '../../assurance/record-months';
import {api} from '../../assurance/api';
import {monthPath,useRecordMonths} from '../../assurance/useRecordMonths';
import type {DeliveryStockRow} from '@/lib/services/service-delivery/export';
import {auditSerialLabels,deliveryMaterialReportRow,deliveryTemplate,type AuditOrder,type AuditSerialField} from '@/lib/services/service-delivery/model';
import {Button} from '../../../components/Button';
import {Modal} from '../../../components/Modal';
const exportReasons=(row:AuditOrder)=>row.submitted?[...new Set([...row.issues,...row.mappingIssues])]: [];
const reasonLabel=(reason:string)=>({
 'ONT Lookup Issue: Serial not found':'ONT serial not found in inventory',
 'ONT Lookup Issue: Ambiguous serial':'Multiple matches for the ONT serial',
 'ONT Lookup Issue: Missing Nce SN':'Missing NCE serial number',
 'ONT Lookup Issue: Missing PO Number':'ONT has no PO number',
}[reason]??reason);
export default function ServiceDeliveryAudit({projectId}:{projectId:string}){
 const client=useQueryClient();
 const [filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[preview,setPreview]=useState(false),[page,setPage]=useState(0),[edit,setEdit]=useState<{row:AuditOrder;field?:AuditSerialField}|null>(null),[history,setHistory]=useState<string|null>(null),[error,setError]=useState('');
 const [exporting,setExporting]=useState<'material'|'cpe'|null>(null);
 const [downloads,setDownloads]=useState<Array<{url:string;name:string}>>([]);
 useEffect(()=>()=>{for(const file of downloads)URL.revokeObjectURL(file.url);},[downloads]);
 const [blocker,setBlocker]=useState('');
 const [selectedMonth,setSelectedMonth]=useState<string|null>(null);
 const availableMonths=useRecordMonths(`/service-delivery/workflow?mode=audit-months&project_id=${projectId}`);
 const months=availableMonths.data??[];
 const month=selectedMonth??months[0]??'';
 const path=monthPath(`/service-delivery/workflow?mode=audit&project_id=${projectId}`,month);
 const query=useQuery({queryKey:['delivery-audit',projectId,month],enabled:availableMonths.isSuccess||selectedMonth!==null,
  queryFn:({signal})=>api<AuditOrder[]>(path,{signal}),refetchInterval:15000});
 const monthRows=(query.data||[]).filter(r=>inRecordMonth(r.order.work_date,month));
 const monthFilter=<RecordMonthSelect months={months} value={month} onChange={value=>{setSelectedMonth(value);setBlocker('');setFrom('');setTo('');setPage(0);}}/>;
 const scope=monthRows.filter(r=>(!from||r.order.work_date.slice(0,10)>=from)&&(!to||r.order.work_date.slice(0,10)<=to)&&[r.order.ticket_number,r.technician,...Object.values(r.order)].some(v=>v.toLowerCase().includes(search.toLowerCase())));
 const candidates=scope.filter(r=>(filter==='all'||(filter==='submitted'?r.submitted:!r.submitted)));
 const submittedBlocked=candidates.filter(r=>r.submitted&&!r.ready).length;
 const readyCount=candidates.filter(r=>r.ready).length;
 const counts=new Map<string,number>();
 for(const row of candidates)if(!row.ready)for(const reason of exportReasons(row))counts.set(reason,(counts.get(reason)??0)+1);
 const reasons=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 const activeBlocker=counts.has(blocker)?blocker:'';
 const rows=activeBlocker?candidates.filter(r=>!r.ready&&exportReasons(r).includes(activeBlocker)):candidates;
 const current=Math.min(page,Math.max(0,Math.ceil(rows.length/25)-1)),visible=rows.slice(current*25,current*25+25);
 const histories=useQuery({queryKey:['delivery-history',history],enabled:!!history,queryFn:()=>api<any[]>(`/service-delivery/workflow/${history}?mode=history`)});
 async function download(kind:'material'|'cpe'){
  if(exporting)return;
  setExporting(kind);setError('');setDownloads([]);
  try{
   const fresh=await api<AuditOrder[]>(path);
   const selected=new Set(rows.map(r=>r.id)),valid=fresh.filter(r=>selected.has(r.id)&&r.ready);
   if(!valid.length)throw new Error('No records in this selection are ready for export. Resolve the listed issues first.');
   const exportMonths=recordMonths(valid.map(r=>r.order.work_date));
   if(!exportMonths.length)throw new Error('The selected records need a valid work date before they can be exported.');
   let files:Array<{bytes:Uint8Array;name:string}>;
   if(kind==='cpe'){
    const {cpeDatabaseFile}=await import('@/lib/services/service-delivery/cpe-export');
    files=exportMonths.map(month=>({bytes:cpeDatabaseFile(valid,month),name:`CPE Database - ${month}.xlsx`}));
   }else{
    const [{deliveryFile,deliveryReportName},stock]=await Promise.all([
     import('@/lib/services/service-delivery/export'),
     Promise.all(exportMonths.map(async month=>{
      try{
       const {rows}=await api<{rows:DeliveryStockRow[]}>(`/material-inventory/${projectId}?month=${month}&mode=balances`);
       return {month,rows};
      }catch(error){
       throw new Error(`Could not load inventory for ${month}. ${(error as Error).message}`);
      }
     })),
    ]);
    files=stock.map(month=>({bytes:deliveryFile(valid,month),name:deliveryReportName(month.month)}));
   }
   const links=files.map(({bytes,name})=>({name,url:URL.createObjectURL(new Blob(
    [bytes as BlobPart],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}
   ))}));
   setDownloads(links);
   for(const file of links){
    const link=document.createElement('a');
    link.href=file.url;link.download=file.name;
    document.body.append(link);link.click();link.remove();
   }
   await query.refetch();
  }catch(e){setError((e as Error).message);}finally{setExporting(null);}
 }

 return <div className="space-y-4"><h2 className="text-xl font-semibold">Service Delivery Audit</h2><div className="flex flex-wrap gap-2">{availableMonths.isSuccess&&monthFilter}<input aria-label="Search audit" placeholder="Search orders" className="rounded border bg-transparent p-2" value={search} onChange={e=>setSearch(e.target.value)}/><label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To <input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><Button variant="outline" onClick={()=>{setSelectedMonth(null);setBlocker('');setFilter('all');setSearch('');setFrom('');setTo('');setPage(0);}}>Clear filters</Button><Button variant="outline" onClick={()=>void query.refetch()}>Refresh</Button></div>
 <div className="flex flex-wrap gap-3">{[['all','Total Orders',scope.length],['submitted','Submitted',scope.filter(r=>r.submitted).length],['pending','Not Submitted',scope.filter(r=>!r.submitted).length]].map(([key,label,count])=><button key={key} aria-pressed={filter===key} onClick={()=>{setFilter(String(key));setPage(0);}} className={`rounded border p-4 ${filter===key?'bg-primary-600 text-white':''}`}><span className="block">{label}</span><strong className="text-2xl">{count}</strong></button>)}</div>
 <div className="flex gap-3"><Button variant="outline" onClick={()=>setPreview(!preview)}>{preview?'Back to Audit':'Delivery preview'}</Button><Button onClick={()=>void download('material')} isLoading={exporting==='material'} disabled={!!exporting||!rows.some(r=>r.ready)}>Export ready records ({rows.filter(r=>r.ready).length})</Button><Button variant="outline" onClick={()=>void download('cpe')} isLoading={exporting==='cpe'} disabled={!!exporting||!rows.some(r=>r.ready)}>Export CPE Database</Button></div>
 {error&&<p role="alert">{error}</p>}
 {!!downloads.length&&<ul className="space-y-1 text-sm" aria-label="Export downloads">
  {downloads.map(file=><li key={file.url}><a href={file.url} download={file.name} className="break-words text-primary-600 underline dark:text-primary-300">{file.name}</a></li>)}
 </ul>}
 {!query.isPending&&!query.error&&<section aria-label="Export Issues" className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-700">
 <h3 className="font-semibold">Export Issues</h3>
 <p className="text-sm"><strong>{readyCount} ready</strong> · {submittedBlocked} submitted with blockers</p>
 {!!reasons.length&&<>
  <p className="text-sm text-neutral-600 dark:text-neutral-400">Select a reason to see affected orders. An order can appear under more than one reason.</p>
  <div className="flex flex-wrap gap-2">
   {reasons.map(([reason,count])=><Button key={reason} className="max-w-full whitespace-normal break-all text-left" size="sm" variant={activeBlocker===reason?'primary':'outline'} aria-pressed={activeBlocker===reason} onClick={()=>{setBlocker(activeBlocker===reason?'':reason);setPage(0);}}>{reasonLabel(reason)}: {count}</Button>)}
   {activeBlocker&&<Button size="sm" variant="ghost" onClick={()=>{setBlocker('');setPage(0);}}>Clear reason filter</Button>}
  </div>
 </>}
 </section>}
 {(availableMonths.error||query.error)&&<p role="alert">{availableMonths.error?.message||query.error?.message}</p>}{query.isPending&&!availableMonths.error?<LoadingState message="Loading audit…"/>:<div className="max-h-[65vh] overflow-auto"><table className="w-full border-collapse text-sm"><thead className="sticky top-0 bg-neutral-100 dark:bg-neutral-800"><tr>{(preview?['Readiness',...deliveryTemplate.headers[3].map((h,i)=>h||`Blank column ${i+1}`)]:['Order / Date','Team / Actioned','Submission','Controller Order Type','Technician Order Type','Order Type validation','Controller Close Type','Technician Close Type','Close Type validation','ONT / PO','Issues / Readiness','Actions']).map((h,i)=><th key={i} className="min-w-40 border p-2 text-left">{h}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.id}>{preview?<><td className="border p-2">{r.ready?'Ready for Export':[...r.issues,...r.mappingIssues].join('; ')}</td>{deliveryMaterialReportRow(r).map((v,i)=><td key={i} className="border p-2">{String(v)}</td>)}</>:<><td className="border p-2">{r.order.ticket_number}<div>{r.order.work_date.slice(0,10)}</div><details><summary>Controller details</summary>{Object.entries(r.order).map(([k,v])=><div key={k}>{k}: {v}</div>)}</details></td><td className="border p-2">{r.technician}<div>{r.order.actioned}</div></td><td className="border p-2">{r.submitted?'Submitted':'Not Submitted'}<div>{r.submission?.submitted_at?new Date(r.submission.submitted_at).toLocaleString():''}</div></td>{[
 {key:'order-type',values:[r.controllerOrderType??r.order.order_type,r.response.E],result:r.orderType},
 {key:'close-type',values:[r.order.connection_type,r.response.G],result:r.closeType},
].map(({key,values,result})=><Fragment key={key}>{values.map((value,index)=><td key={index} className={`border p-2 ${result==='Issue'?'bg-danger-50 font-medium text-danger-800 dark:bg-danger-950 dark:text-danger-300':''}`}>{value||'—'}</td>)}<td className="border p-2">{result}</td></Fragment>)}<td className="border p-2">{r.ontStatus}<div className="break-all">{r.order.nce_sn}</div><div>{r.poNumber}</div>{r.extenders?.map(device=><div className="break-all" key={device.serial}>AP{device.slot}: {device.serial} · PO {device.poNumber}</div>)}{r.material&&<p>{r.material.code}: quantity {r.material.quantity}</p>}</td><td className="border p-2">{r.ready?'Ready for Export':[...r.issues,...r.mappingIssues].join('; ')}
 {r.submitted&&!!r.serialIssues?.length&&<div className="mt-2 flex flex-wrap gap-1">
  {r.serialIssues.map(field=><Button key={field} size="sm" variant="outline" onClick={()=>setEdit({row:r,field})}>Edit {auditSerialLabels[field]}</Button>)}
 </div>}
 </td><td className="border p-2"><Button variant="outline" onClick={()=>setEdit({row:r})}>Edit</Button><Button variant="ghost" onClick={()=>setHistory(r.id)}>History</Button></td></>}</tr>)}</tbody></table></div>}
 <div className="flex gap-3"><Button disabled={!current} onClick={()=>setPage(current-1)}>Previous</Button><span>{rows.length} records · Page {current+1}</span><Button disabled={(current+1)*25>=rows.length} onClick={()=>setPage(current+1)}>Next</Button></div>
 {edit&&<Correction row={edit.row} initialField={edit.field} close={()=>setEdit(null)} saved={async()=>{setEdit(null);await query.refetch();void client.invalidateQueries({queryKey:['delivery-orders']});void client.invalidateQueries({queryKey:['delivery-history']});}}/>}
 {history&&<Modal isOpen onClose={()=>setHistory(null)} title="Correction and save history" size="lg">{histories.error&&<p role="alert">{histories.error.message}</p>}{histories.isPending?<LoadingState/>:histories.data?.map(h=><details key={h.id} className="border-b p-2"><summary>{new Date(h.created_at).toLocaleString()} · {h.modified_by||h.user_id} · {h.table_name==='assurance_tickets'?'Controller':'Technician'} · {h.new_values?.field||'Save'}</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify({previous:h.old_values,current:h.new_values},null,2)}</pre></details>)}</Modal>}
 </div>;
}
function Correction({row,initialField='order_type',close,saved}:{
 row:AuditOrder;
 initialField?:AuditSerialField|'order_type';
 close:()=>void;
 saved:()=>Promise<void>;
}){
 const [source,setSource]=useState('controller'),[field,setField]=useState<string>(initialField),[value,setValue]=useState(row.order[initialField]||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const responseKey=(field:string)=>field==='order_type'?'E':field==='connection_type'?'G':'';
 const previous=(source:string,field:string)=>source==='controller'?row.order[field]||'':row.response[responseKey(field)]||'';
 const isSerial=Object.hasOwn(auditSerialLabels,field);
 return <Modal isOpen onClose={close} title={`Correct order ${row.order.ticket_number}`}>
  <form onSubmit={async event=>{
   event.preventDefault();setBusy(true);setError('');
   try{
    await api(`/service-delivery/workflow/${row.id}`,{method:'PATCH',body:JSON.stringify({source,field,value,previous:previous(source,field),submission_id:row.submission?.id})});
    await saved();
   }catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }}>
   <fieldset disabled={busy} className="space-y-3">
    <label className="block">Source<select aria-label="Source" value={source} onChange={event=>{
     const nextSource=event.target.value,nextField=nextSource==='technician'&&isSerial?'order_type':field;
     setSource(nextSource);setField(nextField);setValue(previous(nextSource,nextField));
    }}>
     <option value="controller">Controller</option><option value="technician" disabled={!row.submitted}>Technician</option>
    </select></label>
    <label className="block">Field<select aria-label="Field" value={field} onChange={event=>{
     setField(event.target.value);setValue(previous(source,event.target.value));
    }}>
     <option value="order_type">Order Type</option><option value="connection_type">Connection Type</option>
     {source==='controller'&&row.serialIssues?.map(field=><option key={field} value={field}>{auditSerialLabels[field]}</option>)}
    </select></label>
    <p>Current Controller: {previous('controller',field)||'—'}</p>
    {!isSerial&&<p>Current Technician: {previous('technician',field)||'—'}</p>}
    <label className="block">Corrected value<input required className="block w-full rounded border bg-transparent p-2" value={value} onChange={event=>setValue(event.target.value)}/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit">Save correction</Button><Button type="button" variant="outline" onClick={close}>Cancel</Button></div>
   </fieldset>
  </form>
 </Modal>;
}
