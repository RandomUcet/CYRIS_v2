import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../lib/operation-control-navigation.ts',import.meta.url),'utf8');
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {operationControlLinks,operationControlEvent,isPrivateControlShortcut}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const access=(rights=[],platform=false,viewAs=null)=>({isPlatformAdmin:platform,viewAs,hasPermission:(p,e)=>e==='a'&&(platform||rights.includes(p))});
test('controller navigation is scoped and independent of command, DEFCON and participant views',()=>{
 const links=operationControlLinks('a',access(['scenario.manage','scenario.read','evaluation.read']));
 assert.equal(links.length,6);
 assert.ok(links.every(l=>l.href.startsWith('/events/a/')));
 assert.ok(!links.some(l=>l.href.endsWith('/command')));
 for(const p of ['/command','/command/wallboard','/support','/service-status','/my-work','/excon/intelligence/presentation'])assert.equal(operationControlEvent('/events/a'+p),null,p);
 assert.equal(operationControlEvent('/events/a/scenario-data'),'a');
 assert.equal(operationControlEvent('/admin/events/a/report'),'a');
 assert.ok(isPrivateControlShortcut('/events/a/scenario-data','a'));
 assert.ok(!isPrivateControlShortcut('/events/a/command','a'));
});
test('permission scope, delegated access, platform-only functions and View As',()=>{
 assert.deepEqual(operationControlLinks('a',access(['command.read','command.manage'])),[]);
 assert.deepEqual(operationControlLinks('b',access(['scenario.manage'])),[]);
 assert.deepEqual(operationControlLinks('a',access([],true,{id:'preview'})),[]);
 const delegated=operationControlLinks('a',access(['scenario.manage']));
 assert.equal(delegated.length,4);
 assert.ok(!delegated.some(l=>l.href.startsWith('/admin')));
 assert.equal(operationControlLinks('a',access([],true)).length,8);
});
