import {expect,it} from 'vitest';
import {readInventorySheet} from './inventory-sheet-sync';

it('reads opening, received and faulty stock from the material dashboard',()=>{
 const dashboard=[
  ['Delivery Material Dashboard'],
  ['Item No','00123','00124'],
  ['Unite','Meter','piece'],
  ['Materials','Cable','Connector'],
  ['Start of the Month Count',10.125,0],
  ['Used Materials',3,2],
  ['Received Materials',4,8],
  ['Faulty Materials',2,1],
  ['Remain Materials',9,5]
 ];
 expect(readInventorySheet(dashboard)).toEqual([
  {code:'00123',name:'Cable',unit:'Meter',opening:10.125,received:4,faulty:2},
  {code:'00124',name:'Connector',unit:'piece',opening:0,received:8,faulty:1}
 ]);
});

it('accepts row-oriented inventory and rejects invalid quantities before importing',()=>{
 const headers=['Material','Opening stock','Received','Faulty','Item code','Unit'];
 expect(readInventorySheet([headers,['Cable','',2,'','123','Meter']])).toEqual([
  {code:'123',name:'Cable',unit:'Meter',opening:null,received:2,faulty:0}
 ]);
 expect(()=>readInventorySheet([headers,['Cable',10,3,-1]])).toThrow('Faulty stock');
 expect(()=>readInventorySheet([headers])).toThrow('no inventory quantities');
});
