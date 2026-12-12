import {useQuery} from '@tanstack/react-query';
import {api} from './api';

export function monthPath(path:string,month:string){
 return path+(path.includes('?')?'&':'?')+'month='+encodeURIComponent(month);
}

export function useRecordMonths(path:string,enabled=true){
 return useQuery({
  queryKey:['record-month-options',path],enabled,staleTime:60_000,refetchInterval:60_000,
  queryFn:({signal})=>api<string[]>(path,{signal})
 });
}
