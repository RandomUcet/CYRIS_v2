import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveForensicReportSchema } from '@cyris/contracts';
import { buildForensicReportPatch, blocksForensicChildMutation } from './forensic-draft.js';

test('clearing saved report text produces an explicit accepted empty field',()=>{
  const patch=buildForensicReportPatch({methodology:'Old method',findings:'Keep finding',conclusion:'Old conclusion'},{methodology:'  ',findings:'Keep finding',conclusion:''});
  assert.deepEqual(patch,{methodology:'',conclusion:''});
  assert.deepEqual(SaveForensicReportSchema.parse(patch),patch);
});
test('report update changes only edited fields, not unchanged text or null fields',()=>{
  assert.deepEqual(buildForensicReportPatch({methodology:null,findings:'Stored finding',conclusion:'Old conclusion'},{methodology:'',findings:'Stored finding',conclusion:' New conclusion '}),{conclusion:'New conclusion'});
  assert.deepEqual(buildForensicReportPatch({methodology:null,findings:'Stored finding',conclusion:'Old conclusion'},{methodology:'',findings:'Stored finding',conclusion:'Old conclusion'}),{});
});
test('child record mutation requires work permission, clean saved report and no concurrent operation',()=>{
  for(const permission of [false,true])for(const dirty of [false,true])for(const busy of [false,true]){
    assert.equal(blocksForensicChildMutation(permission,dirty,busy),!(permission&&!dirty&&!busy));
  }
});
