import {createHash} from 'node:crypto';

import type { SmtpDeliveryResult } from '../mail/mail.service.js';
type DeliveryResult=SmtpDeliveryResult;
type BatchResult={status:'ACCEPTED'|'FAILED'|'UNKNOWN';lastError:string|null};

// Bind retry to the original audience and delivery mode. Ordering is immaterial.
export function outboundRecipientFingerprint(type:string,id:string,mailboxes:readonly string[],mode:string,deliveryTargets:readonly string[]):string{
  const canonical=(values:readonly string[])=>[...new Set(values)].sort();
  return createHash('sha256').update(JSON.stringify([type,id,canonical(mailboxes),mode,canonical(deliveryTargets)])).digest('hex');
}

// Only a wholly and definitively failed batch may be retried. Any accepted
// recipient mixed with a failure is ambiguous at batch level; never resend all.
export async function attemptOutboundBatch(targets:readonly string[],send:(to:string)=>Promise<DeliveryResult>):Promise<BatchResult>{
  let accepted=0,failed=0,lastError:string|null=null;
  if(!targets.length)return {status:'FAILED',lastError:'no_recipients'};
  for(const to of targets){
    let result:DeliveryResult;
    try{result=await send(to);}catch{return {status:'UNKNOWN',lastError:'delivery_uncertain'};}
    if(result.outcome==='unknown')return {status:'UNKNOWN',lastError:result.reason??'connection'};
    if(result.outcome==='accepted'){accepted++;continue;}
    failed++;lastError=result.reason??'unavailable';
  }
  if(accepted&&failed)return {status:'UNKNOWN',lastError:'partial_delivery'};
  return failed?{status:'FAILED',lastError}:{status:'ACCEPTED',lastError:null};
}
