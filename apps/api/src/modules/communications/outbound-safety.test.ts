import test from 'node:test';
import assert from 'node:assert/strict';
import {attemptOutboundBatch,outboundRecipientFingerprint} from './outbound-safety.js';

test('partial group acceptance cannot be retried as a wholly failed batch',async()=>{
  for(const order of [['a','b'],['b','a']]){
    assert.deepEqual(await attemptOutboundBatch(order,async to=>to==='a'?{outcome:'accepted'}:{outcome:'failed',reason:'rejected'}),{status:'UNKNOWN',lastError:'partial_delivery'});
  }
});
test('only all definitive failures are retryable, and unknown or thrown outcome stops batch',async()=>{
  assert.equal((await attemptOutboundBatch(['a','b'],async()=>({outcome:'failed'}))).status,'FAILED');
  assert.equal((await attemptOutboundBatch(['a','b'],async()=>({outcome:'retry',reason:'dns'}))).status,'FAILED');
  assert.deepEqual(await attemptOutboundBatch(['a','b'],async to=>to==='a'?{outcome:'accepted'}:{outcome:'retry',reason:'dns'}),{status:'UNKNOWN',lastError:'partial_delivery'});
  assert.equal((await attemptOutboundBatch(['a','b'],async()=>({outcome:'accepted'}))).status,'ACCEPTED');
  let calls=0;
  assert.equal((await attemptOutboundBatch(['a','b'],async()=>{calls++;return {outcome:'unknown'};})).status,'UNKNOWN');
  assert.equal(calls,1);
  assert.equal((await attemptOutboundBatch(['a'],async()=>{throw Error('transport');})).status,'UNKNOWN');
  assert.equal((await attemptOutboundBatch([],async()=>({outcome:'accepted'}))).status,'FAILED');
});
test('recipient fingerprint rejects membership, address or transport changes, not ordering',()=>{
  const f=(members:string[],mode='relay',targets=members)=>outboundRecipientFingerprint('UNIT','unit',members,mode,targets);
  assert.equal(f(['a','b']),f(['b','a']));
  assert.notEqual(f(['a','b']),f(['a','c']));
  assert.notEqual(f(['a','b']),f(['a','b'],'capture',['capture']));
  assert.notEqual(f(['a','b'],'capture',['capture']),f(['a','b'],'capture',['other']));
});
test('abort signal stops remaining recipients and forces conservative UNKNOWN on post-abort failure',async()=>{
  const preAborted=new AbortController();
  preAborted.abort();
  let calls=0;
  assert.deepEqual(
    await attemptOutboundBatch(['a','b'],async()=>{calls++;return {outcome:'accepted'};},{signal:preAborted.signal}),
    {status:'UNKNOWN',lastError:'attempt_interrupted'},
  );
  assert.equal(calls,0);

  const midBatch=new AbortController();
  const seen:string[]=[];
  assert.deepEqual(
    await attemptOutboundBatch(['a','b'],async to=>{seen.push(to);midBatch.abort();return {outcome:'accepted'};},{signal:midBatch.signal}),
    {status:'UNKNOWN',lastError:'partial_delivery_interrupted'},
  );
  assert.deepEqual(seen,['a']);

  const failedAfterAbort=new AbortController();
  assert.deepEqual(
    await attemptOutboundBatch(['a'],async()=>{failedAfterAbort.abort();return {outcome:'failed',reason:'connection'};},{signal:failedAfterAbort.signal}),
    {status:'UNKNOWN',lastError:'transport_aborted'},
  );
});
