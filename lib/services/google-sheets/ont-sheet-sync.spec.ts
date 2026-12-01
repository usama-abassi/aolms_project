import {describe,expect,it} from 'vitest';
import {ontSources,parseOntSourceRanges} from './ont-sheet-sync';

describe('ONT inventory Sheet synchronization',()=>{
 it('uses the customer ONT Check source order and keeps the first match per serial',()=>{
  const ranges=ontSources.map(()=>({values:[] as unknown[][]}));
  ranges[0].values=[['same00000001','10000471','Wi-Fi 6','PO-W6'],['w6only000001','10000471','Wi-Fi 6','PO-1']];
  ranges[4].values=[['same00000001','','PO-AMWAJ']];
  ranges[6].values=[['same00000001','10000471','Wi-Fi 6','PO-RETRIEVED']];
  const records=parseOntSourceRanges(ranges);
  expect(records).toHaveLength(2);
  expect(records[0]).toMatchObject({source_sheet:'W6',source_row:2,data:{serial_number:'SAME00000001',po_number:'PO-W6',model:'W6',item_code:'10000471'}});
  expect(records.some(record=>record.source_sheet==='Amwaj'||record.source_sheet==='W6 Retrived')).toBe(false);
 });
 it('imports only valid serial and PO pairs and preserves formula source rows',()=>{
  const ranges=ontSources.map(()=>({values:[] as unknown[][]}));
  ranges[7].values=[['10000646','F50 ONT',1,'serialnumber01','4910004965'],['10000646','F50 ONT',1,'serialnumber02','']];
  expect(parseOntSourceRanges(ranges)).toEqual([{
   source_sheet:'FTTRF50',source_row:2,
   data:{serial_number:'SERIALNUMBER01',po_number:'4910004965',model:'FTTRF50',quantity:1,item_code:'10000646'},
   original_data:{source_sheet:'FTTR F50',source_range:'D2:H5940',description:'F50 ONT'},
  }]);
 });
});
