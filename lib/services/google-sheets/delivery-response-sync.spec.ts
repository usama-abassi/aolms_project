import {expect,it} from 'vitest';
import {responseFields} from '../service-delivery/model';
import {readDeliveryResponses} from './delivery-response-sync';

it('keeps the latest response per order regardless of email',()=>{
 const header=responseFields.map(field=>field.label);
 const rows=[header,
  [46327,' TECH@example.com ','Team','00123','New','','Home Pass'],
  [46327.5,'','Team','00123','New with FTTR','','Home Connect'],
  [46327.25,'tech@example.com','Team','00123','Older','','Home Pass']];
 const [result]=readDeliveryResponses(rows,'Asia/Bahrain');
 expect(readDeliveryResponses(rows,'Asia/Bahrain')).toHaveLength(1);
 expect(result).toMatchObject({order:'00123',timestamp:'2026-11-01T09:00:00.000Z',fields:{E:'New with FTTR'}});
 expect(readDeliveryResponses([['Timestamp'],[46327]],'UTC')).toEqual([]);
});

it('keeps the latest valid 2913199 response when incomplete duplicates have blank or newer timestamps',()=>{
 const rows=[
  ['Timestamp','Order Number','FTTR Order Type','Connection Type','Installed ONT'],
  ['12/9/2026 17:00:00','2913199','External - Shift (Modify)','Home Pass'],
  ['12/9/2026 19:32:06','2913199','External - Shift (Modify) with FTTR','Overhead'],
  ['',2913199],
  ['12/10/2026 08:00:00',2913199,'',''],
  ['12/10/2026 09:00:00',2913199,'New','  ']
 ];
 expect(readDeliveryResponses(rows,'Asia/Bahrain','en_US')).toMatchObject([
  {order:'2913199',timestamp:'2026-12-09T16:32:06.000Z',fields:{E:'External - Shift (Modify) with FTTR',G:'Overhead'}}
 ]);
});

it('uses the spreadsheet locale for text timestamps and rejects impossible dates',()=>{
 const rows=[['Timestamp','Order Number','FTTR Order Type','Connection Type'],
  ['09/12/2026 7:32:06 PM','001','New','Overhead'],
  ['31/02/2027 08:00:00','001','New','Home Pass']];
 expect(readDeliveryResponses(rows,'Asia/Bahrain','en_GB')).toMatchObject([
  {order:'001',timestamp:'2026-12-09T16:32:06.000Z',fields:{G:'Overhead'}}
 ]);
});

it('imports reordered known fields and ignores extra columns and accepts blank emails',()=>{
 const rows=[['Internal notes','Order No.','Email','Connection Type','Timestamp','FTTR  Order Type'],
  ['ignore me','00123','tech@example.com','Home Pass',46327,'New'],['ignore me','00124','','Home Pass',46327,'New']];
 const records=readDeliveryResponses(rows,'Asia/Bahrain');
 expect(records).toHaveLength(2);
 expect(records[0]).toMatchObject({order:'00123',fields:{D:'00123',E:'New',G:'Home Pass'}});
 expect(Object.values(records[0].fields)).not.toContain('ignore me');
});

it.each([true,false])('maps the four technician ATB2120 quantities and ignores the calculated total (numbered headers: %s)',numbered=>{
 const label='ATB2120-T-1-SA for fiber & drum storing (1000522)';
 const columns=Array.from({length:5},(_,i)=>label+(numbered&&i?` ${i+1}`:''));
 const rows=[['Timestamp','Order Number','FTTR Order Type','Connection Type','ATB 2121 SC/APC (1000524)',...columns],
  ['12/14/2026 08:00:00','2913914','New','Home Pass',900,5,5,5,5,20],
  ['12/14/2026 19:41:44','2913914','New','Home Pass',999,1,2,3,4,100],
  ['', '2913914','','',999,9,9,9,9,999],
 ];
 const [record]=readDeliveryResponses(rows,'Asia/Bahrain');
 expect(record.fields).toMatchObject({atb2120_hc:'1',atb2120_hp:'2',atb2120_oh:'3',atb2120_rp:'4'});
 expect(Object.values(record.fields)).not.toContain('999');
 expect(Object.values(record.fields)).not.toContain('100');
});

it.each([true,false])('maps cable, connector and splitter slots without totals (numbered: %s)',numbered=>{
 const labels=['Invisible Optical cable (1000525)','Quick SC/APC Connector Green HC (1000186)','ATB2121-S-5U-SC/APC indoor wall mounted (10000524) Splitter'];
 const columns=[0,1,2,3].flatMap(i=>labels.map(label=>label+(numbered&&i?' '+(i+1):'')));
 const [result]=readDeliveryResponses([
  ['Timestamp','Order Number','FTTR Order Type','Connection Type',...columns,'Total Invisible Optical cable (1000525)','Total ATB 2121 SC/APC (1000524)'],
  [46327,'123','New','Home Pass',1,2,3,4,5,6,7,8,9,10,11,12,999,999],
 ],'UTC');
 expect(result.fields).toMatchObject({S:'1',Q:'2',BJ:'3',AA:'4',AB:'5',BK:'6',AR:'7',AN:'8',BL:'9',BA:'10',AY:'11',BM:'12'});
 expect(Object.values(result.fields)).not.toContain('999');
});
