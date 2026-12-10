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

it('keeps sparse Received and Faulty rows aligned with the Service Delivery dashboard materials',()=>{
 const dashboard=[
  ['Delivery Material Dashboard'],
  ['Item No',10000276,1000187,'None',1000186],
  ['Unite','Meter','piece','Meter','Q AB AN AY'],
  ['Materials','Cable','Quick SC/UPC Connector','20mm Piping','Quick SC/APC Connector'],
  ['Start of the Month Count',6008.673,287,311,900],
  ['Used Materials',2659,97,0,145],
  ['Received Materials'],
  ['Faulty Materials',undefined,25,undefined,24],
  ['Remain Materials',3349.673,165,311,731]
 ];
 expect(readInventorySheet(dashboard)).toMatchObject([
  {code:'10000276',opening:6008.673,received:0,faulty:0},
  {code:'1000187',opening:287,received:0,faulty:25},
  {code:'',opening:311,received:0,faulty:0},
  {code:'1000186',opening:900,received:0,faulty:24}
 ]);
});
