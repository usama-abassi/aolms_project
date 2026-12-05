import {endpoint} from '@/lib/api';
import {deliveryResponseSyncStatus,syncDeliveryResponses} from '@/lib/services/google-sheets/delivery-response-sync';

export const maxDuration=300;
export const GET=endpoint(['admin','controller'],()=>deliveryResponseSyncStatus());
export const POST=endpoint(['admin','controller'],()=>syncDeliveryResponses());
