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
// recipient mixed with a failure, or any transport abort/interruption, is
// ambiguous at batch level and must never trigger automatic resending.
export async function attemptOutboundBatch(
  targets:readonly string[],
  send:(to:string,signal?:AbortSignal)=>Promise<DeliveryResult>,
  options?:{signal?:AbortSignal},
):Promise<BatchResult>{
  let accepted=0,failed=0,lastError:string|null=null;
  if(!targets.length)return {status:'FAILED',lastError:'no_recipients'};
  for(const to of targets){
    if(options?.signal?.aborted){
      return {
        status:'UNKNOWN',
        lastError:accepted?'partial_delivery_interrupted':'attempt_interrupted',
      };
    }
    let result:DeliveryResult;
    try{result=await send(to,options?.signal);}catch{
      return {status:'UNKNOWN',lastError:options?.signal?.aborted?'transport_aborted':'delivery_uncertain'};
    }
    if(result.outcome==='unknown')return {status:'UNKNOWN',lastError:result.reason??'connection'};
    if(result.outcome==='accepted'){accepted++;continue;}
    if(options?.signal?.aborted){
      // Never classify a post-abort failure as retryable FAILED; external delivery outcome is uncertain.
      return {status:'UNKNOWN',lastError:'transport_aborted'};
    }
    failed++;lastError=result.reason??'unavailable';
  }
  if(accepted&&failed)return {status:'UNKNOWN',lastError:'partial_delivery'};
  return failed?{status:'FAILED',lastError}:{status:'ACCEPTED',lastError:null};
}
