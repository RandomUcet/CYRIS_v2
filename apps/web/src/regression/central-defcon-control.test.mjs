import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EXCON shares canonical DEFCON panel only with scoped read and change rights',()=>{
 const s=read('app/events/[eventId]/excon/page.tsx');
 assert.match(s,/canControlDefcon=allowed&&hasPermission\('command.read',eventId\)&&hasPermission\('command.defcon.change',eventId\)/);
 assert.match(s,/canControlDefcon&&showDefcon&&<DefconPanel/);
 assert.doesNotMatch(s,/apiClient.changeDefcon/);
 const panel=read('components/command/DefconPanel.tsx');
 for(const guard of ['!viewAs','!readOnly','command.defcon.change','command.read','expectedRevision: snapshot.revision','window.confirm','reason.trim().length < 3'])assert.ok(panel.includes(guard),guard);
 assert.match(read('app/events/[eventId]/command/page.tsx'),/<DefconPanel eventId=\{eventId\}/);
});
