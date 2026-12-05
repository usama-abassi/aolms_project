import {expect,it} from 'vitest';
import {responseFields} from '../service-delivery/model';
import {readDeliveryResponses} from './delivery-response-sync';

it('keeps the latest response per order, technician and month',()=>{
 const header=responseFields.map(field=>field.label);
 const rows=[header,[46327,' TECH@example.com ','Team','00123','New'],[46327.5,'tech@example.com','Team','00123','New with FTTR'],[46327.25,'tech@example.com','Team','00123','Older']];
 const [result]=readDeliveryResponses(rows,'Asia/Bahrain');
 expect(readDeliveryResponses(rows,'Asia/Bahrain')).toHaveLength(1);
 expect(result).toMatchObject({email:'tech@example.com',order:'00123',timestamp:'2026-11-01T09:00:00.000Z',fields:{E:'New with FTTR'}});
 expect(()=>readDeliveryResponses([['Timestamp']],'UTC')).toThrow('headers have changed');
});
