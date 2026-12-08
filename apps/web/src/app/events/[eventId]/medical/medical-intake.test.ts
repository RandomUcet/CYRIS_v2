import test from 'node:test';
import assert from 'node:assert/strict';
import { canSubmitMedicalIntake, medicalTeamScope } from './medical-intake.js';

const one={id:'a',name:'Team A'},two={id:'b',name:'Team B'};
const ready={canCreate:true,submitting:false,teamsReady:true,teams:[one,two]};

test('unresolved or foreign workspace is not an empty medical team scope',()=>{
  assert.equal(medicalTeamScope('a',null),null);
  assert.equal(medicalTeamScope('a',{eventId:'b',unitIds:[]}),null);
  assert.equal(medicalTeamScope('a',{eventId:'a',unitIds:[]}), '[]');
  assert.equal(medicalTeamScope('a',{eventId:'a',unitIds:['b','a','b']}),'["a","b"]');
});
test('failed or pending team lookup cannot be mistaken for a successful empty lookup',()=>{
  assert.equal(canSubmitMedicalIntake({...ready,teams:[],teamsReady:false}),false);
  assert.equal(canSubmitMedicalIntake({...ready,teams:[]}),true);
  assert.equal(canSubmitMedicalIntake({...ready,teams:[one]}),true);
});
test('ambiguous intake requires an eligible selected team and current create permission',()=>{
  assert.equal(canSubmitMedicalIntake(ready),false);
  assert.equal(canSubmitMedicalIntake({...ready,selected:'outside'}),false);
  assert.equal(canSubmitMedicalIntake({...ready,selected:'a'}),true);
  assert.equal(canSubmitMedicalIntake({...ready,selected:'a',canCreate:false}),false);
  assert.equal(canSubmitMedicalIntake({...ready,selected:'a',submitting:true}),false);
});
