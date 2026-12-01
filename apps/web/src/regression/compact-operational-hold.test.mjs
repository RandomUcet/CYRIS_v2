import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('hold status is a persistent event provider and uses the existing toolbar instead of a page-flow banner',()=>{
 const layout=read('app/events/[eventId]/layout.tsx');
 const notice=read('components/layout/EventOperationalHoldNotice.tsx');
 const bar=read('components/layout/TopBar.tsx');
 const css=read('components/layout/OperationalHoldNotice.module.css');
 assert.match(layout,/<EventOperationalHoldNotice[^>]*><EventServiceAvailability/);
 assert.match(bar,/<OperationalHoldSlot\s*\/>/);
 assert.match(notice,/createPortal\(indicator,host\)/);
 assert.match(css,/\.slot\{[^}]*flex:0 0 124px/);
 assert.match(css,/\.floating\{position:fixed/);
 assert.match(css,/\.panel\{position:absolute/);
 assert.doesNotMatch(notice,/<aside/);
 for(const [name,source] of [['notice.tsx',notice],['bar.tsx',bar],['layout.tsx',layout]])assert.deepEqual(ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX).parseDiagnostics,[]);
});
test('unknown is distinct from clear, stale data stays scoped, and existing admin recovery remains guarded',()=>{
 const s=read('components/layout/EventOperationalHoldNotice.tsx');
 for(const term of ['buildScopeKey(userId,viewAs?.id,eventId)','record.scope===scopeKey?record:null','response.data?.eventId!==eventId','prev.scope===scopeKey?prev.status:null',"record?.unavailable?'unknown'","aria-live=\"polite\"","hold.expiresAt","admin&&hasPermission('scenario.manage',eventId)","customEvents:['cyris:operational-hold-updated']"])assert.ok(s.includes(term),term);
 assert.equal((read('components/admin/OperationalHoldsPanel.tsx').match(/dispatchEvent\(new Event\('cyris:operational-hold-updated'\)\)/g)||[]).length,2);
});
