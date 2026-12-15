import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('canonical availability requires platform admin and excludes participant previews',()=>{
 const s=read('app/events/[eventId]/excon/availability/page.tsx');
 assert.match(s,/viewAs\|\|!isPlatformAdmin\|\|!hasPermission\('scenario.manage',eventId\)/);
 assert.match(s,/<OperationalHoldsPanel eventId=\{eventId\}/);
 assert.match(s,/<ModuleAvailabilityPanel eventId=\{eventId\}/);
 const legacy=read('app/admin/settings/modules/page.tsx');
 assert.match(legacy,/\/excon\/availability/);
 assert.doesNotMatch(legacy,/<OperationalHoldsPanel|<ModuleAvailabilityPanel/);
 assert.doesNotMatch(read('app/events/[eventId]/service-status/page.tsx'),/OperationalHoldsPanel|ModuleAvailabilityPanel/);
});
test('clock mutations use scoped existing endpoint, confirmation and freshness guard',()=>{
 const s=read('app/events/[eventId]/excon/page.tsx');
 for(const term of ['clockMutation.current','freshness===\'fresh\'','!clockReadOnly','clockConfirmAction','apiClient.updateScenarioClock(eventId,{action})',"['CLOSED','ARCHIVED']"])assert.ok(s.includes(term),term);
});
test('generation summary is scope-filtered and never reports stale data as current',()=>{
 const s=read('components/excon/ExconGenerationJobs.tsx');
 for(const term of ['row.eventId===eventId','document.hidden','setRows(null);setFailed(true)','QUEUED','RUNNING','getScenarioDataBatches(eventId)'])assert.ok(s.includes(term),term);
 for(const guard of ['!allowed','!writable','readOnly','mutation.current','window.confirm','row.eventId!==eventId','row.generation?.pauseRequested','Date.now()-lastCheck.current>60000','apiClient.pauseScenarioDraft(eventId,row.id)'])assert.ok(s.includes(guard),guard);
 assert.doesNotMatch(s,/apiClient\.(?:generate|publish|cleanup)/);
});
