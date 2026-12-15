import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('EXCON and broadcast literal classes have scoped CSS coverage',()=>{
 const css=read('../app/excon-workspace.css')+read('../app/workspace-legacy.css');
 for(const path of ['../app/events/[eventId]/excon/page.tsx','../app/events/[eventId]/broadcast/page.tsx']){
   const source=read(path);assert.match(source,/className=(?:"|\{\s*['"])(?:excon|broadcast)-optimized /);
   for(const token of new Set([...source.matchAll(/className="([^"]+)"/g)].flatMap(m=>m[1].split(/\s+/)))){
     if(['excon-optimized','broadcast-optimized'].includes(token))continue;
     assert.ok(css.includes('.'+token.replace(/[^a-zA-Z0-9_-]/g,'\\$&')),path+': missing '+token);
   }
 }
 assert.match(read('../app/globals.css'),/@import '\.\/excon-workspace\.css'/);
});

test('document detail uses consistent surface tokens and guards outdated responses',()=>{
 const doc=read('../app/events/[eventId]/documents/page.tsx');
 assert.doesNotMatch(doc,/background: '#(?:111827|0f172a)'/);
 assert.doesNotMatch(doc,/color: '#f3f4f6'/);
 assert.match(doc,/request!==detailRequest\.current/);
 assert.match(doc,/uploadLock\.current/);
});
test('legal inbox is top-aligned and EXCON white text is scoped to readable colors',()=>{
 const legal=read('../app/events/[eventId]/legal-requests/page.tsx');
 const css=read('../app/globals.css');
 assert.match(legal,/className="legal-inbox-workspace"/);
 assert.match(css,/\.legal-inbox-workspace\{[^}]*margin:0 auto/);
 assert.match(css,/\.workspace-content :is\(\.excon-optimized,\.broadcast-optimized\) \.text-white\{color:var\(--text-primary\)/);
});

test('EXCON attention precedes quick actions and scope changes cancel old requests',()=>{
 const source=read('../app/events/[eventId]/excon/page.tsx');
 assert.match(read('../app/events/[eventId]/excon/excon-ops-copy.ts'),/needsAttention: 'Vyžaduje pozornost'/);
 assert.match(source,/className=\{styles.attentionBar\}\s+aria-label=\{copy.needsAttention\}/);
 assert.match(source,/snapshot && \(attention\.length > 0 \|\| snapshot\.holds\.active > 0\) && \(/);
 assert.ok(source.indexOf('className={styles.attentionBar}')<source.indexOf('className={styles.contextLinks}'));
 assert.equal((source.match(/className=\{styles.contextLinks\}/g)||[]).length,1);
 assert.ok(source.indexOf('className={styles.contextLinks}')<source.indexOf('{authLoading||loading&&!snapshot?'));
 assert.match(read('../components/layout/AppShell.tsx'),/<OperationControlNav \/>/);
 assert.match(source,/controllerRef\.current\?\.abort\(\)/);
 assert.match(source,/ExconDashboardResponseSchema\.safeParse\(result\.data\)/);
 assert.match(source,/parsed\?\.success && parsed\.data\.event\.id === eventId/);
 assert.match(source,/setSnapshot\(parsed\.data\)/);
});
