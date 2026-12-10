import {expect,it} from 'vitest';
import {applyDeliveryUsage,dashboardMaterialIndex} from './dashboard-materials';
import {auditOrder} from './model';

const order=(work_date:string,ready=true)=>auditOrder({
 work_date,spreadsheet_fields:{delivery:{actioned:'Delivered',connection_type:'Home Connect',order_type:'External'}}
},ready?[{
 status:'submitted',submitted_at:work_date+'T12:00:00Z',
 delivery_fields:{E:'External',G:'Home Connect',AD:'10',R:'2',Q:'3'}
}]:[],[]);

it('uses ready Audit records by work month and carries usage across months without another sheet opening',()=>{
 const rows=[
  {id:'cable',source_key:'dashboard-02',item_code:'10000276',name:'Cable',opening:100,used:9,received:10,faulty:5,remaining:96},
  {id:'connector',item_code:'1000186',name:'Quick SC/APC Connector',opening:900,used:0,received:0,faulty:24,remaining:876},
  {id:'custom',item_code:'123',name:'Custom material',opening:9,used:1,received:0,faulty:0,remaining:8}
 ];
 const ledger=new Map([
  ['cable',{openingMonth:'2026-11',quantity:7}],
  ['connector',{openingMonth:'2026-12',quantity:0}]
 ]);
 const result=applyDeliveryUsage(rows,[order('2026-10-03'),order('2026-11-03'),order('2026-12-07'),
  order('2026-12-08',false),order('2027-01-01')],'2026-12',ledger);
 expect(result).toMatchObject([
  {opening:95,used:12,remaining:88},
  {opening:900,used:3,faulty:24,remaining:873},
  {opening:9,used:1,remaining:8}
 ]);
 expect(dashboardMaterialIndex({item_code:'10000471 / 10000646',name:''})).toBe(16);
});
