import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {NotificationListResponseSchema} from '../../../../packages/contracts/src/notifications.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('event list labels are localized and lifecycle labels derive from status',()=>{
 const s=read('app/admin/events/page.tsx');
 assert.match(s,/t\('status\.'\+opt.value.toLowerCase\(\)\)/);
 assert.match(s,/t\('events.lifecycle.'\+opt.value\)/);
 assert.match(s,/disabled=\{createSubmitting\} aria-label=\{t\('action.close'\)\}/);
});
test('notification panel identifies scope and bounded results, avoids false empty status',()=>{
 const s=read('components/layout/NotificationCenter.tsx');
 assert.match(s,/notification.scopeExercise/);
 assert.match(s,/notification.recent/);
 assert.match(s,/loadError\?t\('notification.unavailable'\):t\('notification.empty'\)/);
 assert.match(s,/searchRef.current\?\.focus\(\)/);
 assert.match(s,/const actionsUnavailable=busy\|\|loading\|\|Boolean\(loadError\)/);
 assert.equal((s.match(/disabled=\{actionsUnavailable\}/g)??[]).length,3);
 assert.match(s,/loadError\?t\('notification.cachedNoMatches'\):t\('notification.noMatches'\)/);
 assert.match(s,/notification.unknownStatus/);
});
test('notification panel verifies the response before replacing its list',()=>{
 const source=read('components/layout/NotificationCenter.tsx');
 assert.match(source,/const parsed=NotificationListResponseSchema\.safeParse\(res\.data\)/);
 assert.match(source,/if\(!res\.ok \|\| !parsed\.success\)throw/);
 assert.match(source,/setData\(parsed\.data\)/);
 const valid={unreadCount:0,newItems:[],earlierItems:[]};
 assert.deepEqual(NotificationListResponseSchema.parse(valid),valid);
 assert.equal(NotificationListResponseSchema.safeParse({unreadCount:0}).success,false);
 assert.equal(NotificationListResponseSchema.safeParse({...valid,newItems:{}}).success,false);
 assert.equal(NotificationListResponseSchema.safeParse({...valid,earlierItems:[{title:'Incomplete fixture'}]}).success,false);
 assert.equal(NotificationListResponseSchema.safeParse({...valid,unreadCount:-1}).success,false);
});
test('new keys are present in all four catalogs',()=>{
 const dict=read('lib/i18n.ts');
 for(const key of ["events.selected","events.enterHint","events.exconHint","events.broadcastHint","events.broadcast","events.reportHint","events.report","events.dataHint","events.data","events.edit","events.teamsHint","events.teams","events.duplicate","events.archive","events.create","events.filters","events.search","events.searchHint","events.allStatuses","events.clear","events.count","events.loading","events.none","events.noneHelp","events.noMatch","events.editLifecycle","events.inspect","events.name","events.code","events.initialStatus","events.lifecycle","events.language","events.timezone","events.start","events.end","events.descriptionHint","events.creating","events.duplicating","events.duplicateTemplate","events.lifecycle.DRAFT","events.lifecycle.PREPARATION","events.lifecycle.ACTIVE","events.lifecycle.CLOSED","events.lifecycle.ARCHIVED","notification.receiptRequired","notification.receiptConfirmed","notification.dispatchCancelled","notification.scopeExercise","notification.scopeAll","notification.recent","notification.unknown","notification.unknownStatus","notification.unavailable","notification.cachedNoMatches","notification.accessUnavailable","notification.severity.INFO","notification.severity.ACTION","notification.severity.URGENT"]) assert.equal(dict.split("'"+key+"':").length-1,4,key);
});
