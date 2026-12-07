import test from 'node:test';
import assert from 'node:assert/strict';
import { CreateTechnicalIndicatorRequestSchema, IndicatorVerificationState } from '@cyris/contracts';
import { DEFAULT_INDICATOR_VERIFICATION, INDICATOR_VERIFICATION_OPTIONS, indicatorVerificationLabel, matchesIndicatorVerification } from './indicator-verification.js';

test('verification filter options use canonical values and find each corresponding state',()=>{
  assert.deepEqual(INDICATOR_VERIFICATION_OPTIONS,Object.values(IndicatorVerificationState));
  const states=[...INDICATOR_VERIFICATION_OPTIONS,'LEGACY_UNKNOWN'];
  for(const filter of INDICATOR_VERIFICATION_OPTIONS)assert.deepEqual(states.filter(state=>matchesIndicatorVerification(state,filter)),[filter]);
  assert.deepEqual(states.filter(state=>matchesIndicatorVerification(state,'')),states);
});
test('new indicator starts unverified, consistent with the API default',()=>{
  assert.equal(DEFAULT_INDICATOR_VERIFICATION,CreateTechnicalIndicatorRequestSchema.parse({indicatorType:'IP',value:'192.0.2.7'}).verificationState);
  assert.equal(DEFAULT_INDICATOR_VERIFICATION,'UNVERIFIED');
});
test('canonical states have localized labels and unknown states are not misclassified',()=>{
  for(const state of INDICATOR_VERIFICATION_OPTIONS)for(const locale of ['en','cs','de','pl'])assert.ok(indicatorVerificationLabel(state,locale).length>0);
  assert.equal(indicatorVerificationLabel('UNVERIFIED','cs'),'Neověřeno');
  assert.equal(indicatorVerificationLabel('SUSPICIOUS','de'),'Verdächtig');
  assert.equal(indicatorVerificationLabel('BENIGN','pl'),'Nieszkodliwy');
  assert.equal(indicatorVerificationLabel('LEGACY_UNKNOWN','cs'),'LEGACY_UNKNOWN');
});
