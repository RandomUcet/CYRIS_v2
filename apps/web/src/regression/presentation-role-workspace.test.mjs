import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('presentation keeps freshness and access guards, shows exercise DEFCON without conflating infrastructure',()=>{
 const s=read('app/events/[eventId]/excon/intelligence/presentation/page.tsx');
 assert.match(s,/viewAs\|\|!hasPermission\('scenario.manage',eventId\)/);
 assert.match(s,/const value=data&&!stale\?data:null/);
 assert.match(s,/r.data\?\.eventId===eventId/);
 assert.match(s,/value\?\.defcon.level/);
 assert.match(s,/wall.defconHint/);
 assert.match(s,/if\(inFlight\|\|document.hidden\)return/);
});
test('role catalog and review are separate, review remains gated',()=>{
 const s=read('app/admin/roles/page.tsx');
 assert.match(s,/const canReview=isPlatformAdmin&&!viewAs/);
 assert.match(s,/const activeSection=canReview\?section:'catalog'/);
 assert.match(s,/currentEvent\?\.id&&canReview&&/);
 assert.match(s,/hidden=\{activeSection!=='catalog'\}/);
});
test('all new presentation and role catalog keys exist in four locales',()=>{
 const dict=read('lib/i18n.ts');
 for(const key of ["wall.title","wall.fullscreen","wall.exitFullscreen","wall.fullscreenError","wall.unavailable","wall.waiting","wall.current","wall.phase","wall.completed","wall.memberships","wall.membershipHint","wall.provider","wall.attempts","wall.recorded","wall.successful","wall.last24","wall.slots","wall.platform","wall.queue","wall.notGpu","wall.providerTime","wall.network","wall.admissionTime","wall.waitTime","wall.aiOperations","wall.byOperation","wall.noRecords","wall.private","wall.notSet","wall.noPhase","wall.unknown","wall.defconHint","roles.catalog","roles.review","roles.sections","roles.title","roles.description","roles.exercise","roles.select","roles.count","roles.entries","roles.searchHint","roles.search","roles.loading","roles.selectHelp","roles.noRoles","roles.noRolesHelp","roles.noMatch","roles.noMatchHelp","roles.name","roles.code","roles.scope","roles.grants","roles.none","roles.noPermissions","roles.permissions","roles.displayed","roles.loadError","roles.scope.PLATFORM","roles.scope.EVENT","roles.scope.UNIT","roles.scope.OWN","roles.scope.ASSIGNED"]) assert.equal(dict.split("'"+key+"':").length-1,4,key);
});
