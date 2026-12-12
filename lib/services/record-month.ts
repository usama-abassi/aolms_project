import {BadRequestException} from '@/lib/http';

export function readRecordMonth(month:string|null){
 if(!month)return null;
 if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))throw new BadRequestException('Choose a valid month');
 return month;
}

export function recordMonthBounds(month:string|null){
 if(!month)return {from:null,to:null};
 const from=month+'-01';
 const next=new Date(from+'T00:00:00Z');
 next.setUTCMonth(next.getUTCMonth()+1);
 return {from,to:next.getUTCFullYear()===10000?'10000-01-01':next.toISOString().slice(0,10)};
}
