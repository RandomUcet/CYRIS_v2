import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { LdapTeamAccount } from '@cyris/contracts';
import { ldapAccountAction, isLdapStatusConfirmationValid } from './ldap-account-policy.js';

function account(overrides:Partial<LdapTeamAccount>={}):LdapTeamAccount {
  return {
    identityId:'id',userId:'user',email:'user@example.test',displayName:'User',providerName:'LDAP',
    userStatus:'ACTIVE',platformAdmin:false,otherLoginMethods:false,
    membershipStatus:'ACTIVE',units:[],assignment:{mode:'DIRECTORY'},...overrides,
  };
}

test('LDAP lifecycle UX blocks self, global admins and mixed sign-ins',()=>{
  assert.equal(ldapAccountAction(account(),'actor'),'DISABLE');
  assert.equal(ldapAccountAction(account({userId:'actor'}),'actor'),'SELF');
  assert.equal(ldapAccountAction(account({platformAdmin:true}),'actor'),'ADMIN');
  assert.equal(ldapAccountAction(account({otherLoginMethods:true}),'actor'),'MULTI_LOGIN');
  assert.equal(ldapAccountAction(account({userStatus:'DISABLED'}),'actor'),'ENABLE');
  assert.equal(ldapAccountAction(account({userStatus:'DISABLED',otherLoginMethods:true}),'actor'),'MULTI_LOGIN');
});

test('LDAP lifecycle confirmation requires exact email and sufficient audit reason',()=>{
  assert.equal(isLdapStatusConfirmationValid('user@example.test','USER@EXAMPLE.TEST','Operator approved offboarding'),true);
  assert.equal(isLdapStatusConfirmationValid('user@example.test','other@example.test','Operator approved offboarding'),false);
  assert.equal(isLdapStatusConfirmationValid('user@example.test','user@example.test','short'),false);
  assert.equal(isLdapStatusConfirmationValid('user@example.test','user@example.test','x'.repeat(501)),false);
});

test('admin access UI exposes distinct tabs and LDAP lifecycle actions',()=>{
  const page=readFileSync(new URL('../app/admin/users/page.tsx',import.meta.url),'utf8');
  const directory=readFileSync(new URL('../components/admin/LdapTeamAssignments.tsx',import.meta.url),'utf8');
  for(const tab of ['participants','ldap','admins'])assert.ok(page.includes("tab==='"+tab+"'"));
  for(const name of ['setLdapAccountEnabled','listLdapTeamAccounts','ldapAccountAction',
    'isLdapStatusConfirmationValid','onClick={()=>{setAction(lifecycle)'])assert.ok(directory.includes(name),name);
  assert.ok(directory.includes("setStatus(e.target.value as StatusFilter)"));
  assert.ok(directory.includes("account.userStatus==='ACTIVE'"));
});

test('everywhere EXCON composer requires server audience preview and a human confirmation',()=>{
  const bar=readFileSync(new URL('../components/layout/TopBar.tsx',import.meta.url),'utf8');
  const drawer=readFileSync(new URL('../components/layout/QuickBroadcastDrawer.tsx',import.meta.url),'utf8');
  assert.ok(bar.includes('<QuickBroadcastDrawer'));
  assert.ok(bar.includes("if (!canBroadcast) return;"),'shortcut must respect operator authorization');
  assert.ok(bar.includes("event.key.toLowerCase() !== 'm'"));
  assert.ok(bar.includes("setQuickBroadcastOpen(true)"));
  assert.ok(bar.includes("window.removeEventListener('keydown', openQuickComposer)"));
  assert.ok(bar.includes("hasPermission('scenario.manage',event.id)"));
  assert.ok(drawer.includes('useDialogAccessibility(open,requestClose)'));
  assert.ok(drawer.includes("previewExerciseBroadcastAudience"));
  assert.ok(drawer.includes("setStep('REVIEW')"));
  assert.ok(drawer.includes("step!=='REVIEW'"));
  assert.ok(drawer.includes("canSendNow"));
  assert.ok(drawer.includes("sendExerciseBroadcast"));
  assert.ok(drawer.includes("createExerciseBroadcastPlan"));
  assert.ok(drawer.includes("sendNonce.current??=crypto.randomUUID()"));
  assert.ok(drawer.includes("draftNonce.current??=crypto.randomUUID()"));
  assert.ok(drawer.includes("if(!requestClose())e.preventDefault()"));
});


test('identity provider manager can edit OIDC without overwriting hidden configuration',()=>{
  const page=readFileSync(new URL('../app/admin/settings/identity/page.tsx',import.meta.url),'utf8');
  assert.ok(page.includes('openOidc(p)'),'existing OIDC providers need an edit action');
  assert.ok(page.includes('id:editingOidc?.id'),'OIDC edits must preserve provider identity');
  for(const option of ['scopes','allowedEmailDomains','claimMappings']){
    assert.ok(page.includes('previousConfig?.'+option),'OIDC edit should preserve '+option);
  }
  for(const field of ['oidc-name','oidc-issuer','oidc-client','oidc-secret']){
    assert.ok(page.includes('htmlFor="'+field+'"'),'accessible OIDC label: '+field);
    assert.ok(page.includes('id="'+field+'"'),'OIDC control: '+field);
  }
  assert.ok(page.includes('disabled={Boolean(providerBusy)||Boolean(testingId)}'));
  assert.ok(page.includes('href="/admin/users?tab=ldap"'),
    'identity provider settings must link directly to the LDAP tab');
});

test('global LDAP account list works without exercise while event-team assignment stays scoped',()=>{
  const page=readFileSync(new URL('../app/admin/users/page.tsx',import.meta.url),'utf8');
  const directory=readFileSync(new URL('../components/admin/LdapTeamAssignments.tsx',import.meta.url),'utf8');
  const client=readFileSync(new URL('./api-client.ts',import.meta.url),'utf8');
  assert.ok(page.includes("key={currentEvent?.id??'global'}"),'global LDAP list should mount without an exercise');
  assert.ok(page.includes("disabled={tab!=='ldap'}"),'LDAP view should allow clearing selected event');
  assert.ok(directory.includes('event?:EventResponse'),'account editor must accept no event');
  assert.ok(directory.includes('event?.id,query.trim()'),'global list must omit eventId');
  assert.ok(directory.includes('disabled={saving||!event}'),'team filters are event-scoped');
  assert.ok(directory.includes('if (busy || !event || !canAssign'),'team changes require explicit event');
  assert.ok(client.includes('if(eventId)params.set(\'eventId\',eventId)'));
  assert.ok(client.includes("page: String(page)"),'account endpoint must request the selected page');
  assert.ok(directory.includes("const [page,setPage]=useState(1)"));
  assert.ok(directory.includes("setPage(p=>Math.min(1000,p+1))"));
  assert.ok(directory.includes("setPage(p=>Math.max(1,p-1))"));
});

test('exercise membership pause is distinct from global account deactivation',()=>{
  const page=readFileSync(new URL('../app/admin/users/page.tsx',import.meta.url),'utf8');
  const copy=readFileSync(new URL('../app/admin/users/admin-users-copy.ts',import.meta.url),'utf8');
  const api=readFileSync(new URL('./api-client.ts',import.meta.url),'utf8');
  assert.ok(page.includes('pauseMembership(member)'));
  assert.ok(page.includes('activateMembership(member.eventId, member.id)'));
  assert.ok(page.includes('deactivateMembership(member.eventId,member.id)'));
  assert.ok(page.includes('copy.confirmPause(') && copy.includes('Účet CYRIS zůstane aktivní.'));
  assert.ok(api.includes("status: 'INACTIVE'"));
  assert.ok(api.includes("status: 'ACTIVE'"));
});

test('LDAP admin details explain provider outages separately from account disablement',()=>{
  const directory=readFileSync(new URL('../components/admin/LdapTeamAssignments.tsx',import.meta.url),'utf8');
  assert.ok(directory.includes("account.providerEnabled===false"));
  assert.ok(directory.includes("account.lastLoginAt ? formatTime(account.lastLoginAt)"));
  assert.ok(directory.includes("setAccounts([]);setHasMore(false);setSelected('')"));
});

test('provider editor keeps LDAP Save/Cancel accessible with long group mappings',()=>{
  const provider=readFileSync(new URL('../app/admin/settings/identity/LdapProviderForm.tsx',import.meta.url),'utf8');
  const css=readFileSync(new URL('../components/admin/LdapTeams.module.css',import.meta.url),'utf8');
  assert.ok(provider.includes("styles.ldapEditorDialog"));
  assert.ok(provider.includes('className={styles.ldapEditorBody}'));
  assert.ok(provider.includes('className={styles.ldapEditorFooter}'));
  assert.ok(css.includes('.ldapEditorDialog[open]'));
  assert.ok(css.includes('.ldapEditorBody{display:grid;gap:17px;min-height:0;overflow-y:auto'));
  assert.ok(css.includes('.ldapEditorFooter{display:flex'));
  assert.ok(provider.includes("if (!saving) onClose()"),'form must not be dismissed during save');
  assert.ok(provider.includes('className={styles.full+\' \'+styles.ldapAttributes}'));
  assert.ok(!provider.includes('<details className={styles.full}>'),
    'required LDAP attributes should not be hidden in a collapsed details element');
  assert.ok(css.includes('.ldapAttributes{display:grid;gap:9px;'));
});

test('access management handles network failures and confirms command or membership changes',()=>{
  const users=readFileSync(new URL('../app/admin/users/page.tsx',import.meta.url),'utf8');
  const admins=readFileSync(new URL('../components/admin/PlatformAdministrators.tsx',import.meta.url),'utf8');
  assert.match(users, /\.catch\(\(\) => finishFailure\(copyRef\.current\.membersUnavailable, false\)\)/, 'a transport error must settle the request and discard an unverified roster');
  assert.ok(users.includes("setChangingRole(true);"),'role operations still available');
  assert.ok(users.includes("setConfirmDialog({\n        message: operation + targetName"),'exercise-command grant requires confirmation');
  assert.ok(users.includes("setConfirmDialog({\n      message: copy.confirmReactivate("),'membership activation requires confirmation');
  assert.ok(users.includes('role="alertdialog"'),'confirmation must use accessible modal dialog');
  assert.ok(admins.includes("if (active) setLoading(false)"),'spinner must stop even if the admin API throws');
  assert.ok(admins.includes("} catch (err) {"),'platform admin role updates need error feedback');
  assert.ok(admins.includes('{copy.retry}'));
});

test('account audit drilldown uses server resource ID filtering and paginated history',()=>{
  const directory=readFileSync(new URL('../components/admin/LdapTeamAssignments.tsx',import.meta.url),'utf8');
  const audit=readFileSync(new URL('../app/admin/audit/page.tsx',import.meta.url),'utf8');
  const api=readFileSync(new URL('./api-client.ts',import.meta.url),'utf8');
  assert.ok(directory.includes("href={'/admin/audit?resourceId='+encodeURIComponent(account.userId)}"));
  assert.ok(audit.includes("new URLSearchParams(window.location.search)"));
  assert.ok(audit.includes("setResourceFilter(valid(params.get('resourceId')))"));
  assert.ok(audit.includes("setEventFilter(platformAdmin?valid(params.get('eventId')):'')"));
  assert.ok(audit.includes("resourceId: resourceFilter || undefined"));
  assert.ok(audit.includes("if (resourceFilter===null||eventFilter===null) return"),'avoid unfiltered load until both direct-link filters are initialized');
  assert.ok(audit.includes('const request = ++auditRequest.current'), 'audit queries need an in-flight request guard');
  assert.ok(audit.includes('if (request !== auditRequest.current) return'));
  assert.ok(audit.includes('if (request === auditRequest.current && !correctingPage) setLoading(false)'),
    'only the active request may stop loading, and a corrective request is still loading');
  assert.ok(audit.includes('setPage(lastPage)'), 'a confirmed smaller result set must recover the last available page');
  assert.ok(audit.includes('page,'),'audit history must use backend pages');
  assert.ok(audit.includes("setPage(value=>value+1)"));
  assert.ok(api.includes("params.set('resourceId', filters.resourceId)"));
  assert.ok(api.includes("params.set('page', String(filters.page))"));
});

test('security audit category dropdown matches backend and clear-filter actually resets state',()=>{
  const audit=readFileSync(new URL('../app/admin/audit/page.tsx',import.meta.url),'utf8');
  for(const category of ['identity','authorization','integrations','membership','scenario','medical','support']) {
    assert.ok(audit.includes("value: '"+category+"'"),category);
  }
  for(const bogus of ["value: 'AUTH'","value: 'ADMIN'","value: 'INVESTIGATION'"]) {
    assert.ok(!audit.includes(bogus),'old invented audit category '+bogus);
  }
  assert.ok(audit.includes("onClick={()=>{setResourceFilter('');setEventFilter('');setPage(1);setSelectedEntry(null);"),
    'clear account audit must reset both filters, paging and inspector as well as the URL');
  assert.ok(audit.includes("if(resourceFilter||eventFilter){setResourceFilter('');setEventFilter('');window.history.replaceState(null,'','/admin/audit');}"),
    'global filter reset must remove both deep-link filters');
});

test('admin user tabs can open directly from provider settings and survive refresh',()=>{
  const users=readFileSync(new URL('../app/admin/users/page.tsx',import.meta.url),'utf8');
  assert.ok(users.includes("new URLSearchParams(window.location.search).get('tab')"));
  assert.ok(users.includes("setTab(requested)"));
  assert.ok(users.includes("url.searchParams.set('tab',next)"));
  assert.ok(users.includes("onClick={()=>switchTab('ldap')}"));
  assert.ok(users.includes("onClick={()=>switchTab('admins')}"));
});
test('LDAP accounts remain administrable when their original directory provider was deleted',()=>{
  const directory=readFileSync(new URL('../components/admin/LdapTeamAssignments.tsx',import.meta.url),'utf8');
  assert.ok(directory.includes('account.providerMissing&&'));
  assert.ok(directory.includes('&& !account.providerMissing'));
  assert.ok(directory.includes('Platné relace uživateli přístup neumožní.'));
});

test('audit search is server-wide with debouncing, proper counts and stable requests',()=>{
  const page=readFileSync(new URL('../app/admin/audit/page.tsx',import.meta.url),'utf8');
  const client=readFileSync(new URL('./api-client.ts',import.meta.url),'utf8');
  assert.ok(page.includes('setDebouncedSearch(search.trim()),300'),'text input should be debounced');
  assert.ok(page.includes('q: debouncedSearch || undefined'),'send query to the backend');
  assert.ok(page.includes('}, [categoryFilter,outcomeFilter,page,resourceFilter,eventFilter,debouncedSearch])'));
  assert.ok(page.includes('const filteredEntries = entries;'),'avoid second local-only search');
  assert.ok(page.includes('totalResults={!loading && !error && !searchPending ? total : undefined}'),
    'show the total server-matched count only when the current request has settled successfully');
  assert.ok(page.includes('const searchPending=search.trim()!==debouncedSearch'));
  assert.ok(page.includes('{loading||searchPending ? ('),'avoid stale audit data while query is pending');
  assert.ok(page.includes('setCategoryFilter(value);setPage(1);setSelectedEntry(null);'),
    'category switching must close the old record inspector');
  assert.ok(client.includes("params.set('q', filters.q.trim())"),'server must receive the query');
});

test('LDAP group mappings expose whole-exercise role scope explicitly',()=>{
  const provider=readFileSync(new URL('../app/admin/settings/identity/LdapProviderForm.tsx',import.meta.url),'utf8');
  assert.ok(provider.includes('checked={rule.allowEventWide}'));
  assert.ok(provider.includes("onChange={e => editRule(rule.key, { allowEventWide:e.target.checked, unitSlug:'' })}"));
  assert.ok(provider.includes('allowEventWide={rule.allowEventWide}'));
  assert.ok(provider.includes('Role platí pro celé cvičení'));
  assert.ok(provider.includes('if (result.ok) onSaved();'));
  assert.ok(provider.includes("catch (err)"));
});

test('historical exercise audit preserves server filtering and platform-only navigation',()=>{
  const page=readFileSync(new URL('../app/admin/audit/page.tsx',import.meta.url),'utf8');
  const api=readFileSync(new URL('./api-client.ts',import.meta.url),'utf8');
  assert.ok(page.includes("platformAdmin={permissions.includes('platform.manage')}"));
  assert.ok(page.includes("setEventFilter(platformAdmin?valid(params.get('eventId')):'')"));
  assert.ok(page.includes('eventId:eventFilter||undefined'));
  assert.ok(api.includes("params.set('eventId', filters.eventId)"));
  assert.ok(page.includes("platformAdmin&&selectedEntry.originalEventId"));
  assert.ok(page.includes("setEventFilter(id);setResourceFilter('');setPage(1);setSelectedEntry(null);"));
  assert.ok(page.includes("if(resourceFilter!==null&&eventFilter!==null) void fetchAudit()"));
  assert.ok(page.includes("encodeURIComponent(id)"));
});
