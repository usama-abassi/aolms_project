import {endpoint,body} from '@/lib/api';
import {getServiceDeliveryController} from '@/lib/services/registry';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const POST=endpoint(["admin","controller"],async({request})=>{const input=await body(request);return getServiceDeliveryController().date(input.selectedDate,input.selectedOnly===true);},201);
