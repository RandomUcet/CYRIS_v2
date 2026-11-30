import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('health view never presents failed or expired samples as verified and pauses background polling',()=>{
 const page=readFileSync(new URL('../app/admin/health/page.tsx',import.meta.url),'utf8');
 assert.match(page,/!isFresh\(snapshot\)\|\|snapshot.problem/);
 assert.match(page,/!stale&&snapshot\?\.health\?\.status==='ok'/);
 assert.match(page,/if\(waiting\|\|document.hidden\)return/);
 assert.match(page,/visibilitychange/);
 assert.match(page,/setClock\(n=>n\+1\)/);
 assert.match(page,/setRevision\(n=>n\+1\)/);
});
