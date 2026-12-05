import {expect,it} from 'vitest';
import {responseFields} from '../service-delivery/model';
import {readDeliveryResponses} from './delivery-response-sync';

it('keeps the latest response per order, technician and month',()=>{
 const header=responseFields.map(field=>field.label);
 const rows=[header,[46327,' TECH@example.com ','Team','00123','New'],[46327.5,'tech@example.com','Team','00123','New with FTTR'],[46327.25,'tech@example.com','Team','00123','Older']];
 const [result]=readDeliveryResponses(rows,'Asia/Bahrain');
 expect(readDeliveryResponses(rows,'Asia/Bahrain')).toHaveLength(1);
 expect(result).toMatchObject({email:'tech@example.com',order:'00123',timestamp:'2026-11-01T09:00:00.000Z',fields:{E:'New with FTTR'}});
 expect(readDeliveryResponses([['Timestamp'],[46327]],'UTC')).toEqual([]);
});

it('imports reordered known fields and ignores extra columns and incomplete rows',()=>{
 const rows=[['Internal notes','Order No.','Email','Connection Type','Timestamp','FTTR  Order Type'],
  ['ignore me','00123','tech@example.com','Home Pass',46327,'New'],['ignore me','00124','','Home Pass',46327,'New']];
 const records=readDeliveryResponses(rows,'Asia/Bahrain');
 expect(records).toHaveLength(1);
 expect(records[0]).toMatchObject({order:'00123',fields:{D:'00123',E:'New',G:'Home Pass'}});
 expect(Object.values(records[0].fields)).not.toContain('ignore me');
});
