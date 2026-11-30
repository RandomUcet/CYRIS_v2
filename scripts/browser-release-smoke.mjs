import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const base='http://127.0.0.1:3000';
const fixture=JSON.parse(await readFile(process.env.CYRIS_BROWSER_FIXTURE_PATH,'utf8'));
const password=process.env.CYRIS_BROWSER_FIXTURE_PASSWORD;
const output=process.env.CYRIS_BROWSER_ARTIFACTS;
if(process.env.GITHUB_ACTIONS!=='true'||!password||!output||!process.env.CYRIS_BROWSER_PLAYWRIGHT_PATH)throw Error('Isolated CI browser environment required');
const {chromium}=await import(pathToFileURL(process.env.CYRIS_BROWSER_PLAYWRIGHT_PATH).href);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true});
const errors=[];
async function login(email){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'en-US'});
  const page=await context.newPage();
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto(base);
  await page.locator('input[name=identifier]').fill(email);
  await page.locator('input[name=password]').fill(password);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST');
  await page.locator('button[type=submit]').click();
  assert.equal((await response).status(),200);
  return {context,page};
}
try{
  const {context:admin,page}=await login(fixture.adminEmail);
  await page.waitForURL(/\/admin(?:\/|$)/);
  await page.goto(base+'/admin/events/'+fixture.archived+'/data');
  await page.getByRole('heading',{name:/Data administration|Správa dat/,exact:true}).waitFor();
  await page.getByText('Browser archived exercise',{exact:false}).first().waitFor();
  await page.getByRole('button',{name:/Calculate database plan|Vypočítat databázový plán/}).click();
  await page.getByText(/Rows proposed for deletion|Řádky navržené k odstranění/).waitFor();
  await page.getByText(/Full execution is still blocked|Úplné provedení je zatím blokováno/).waitFor();
  await page.getByRole('radio',{name:/Remove exercise including teams and roles|Odstranit celé cvičení včetně týmů a rolí/}).check();
  await page.screenshot({path:join(output,'admin-data-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:join(output,'admin-data-mobile.png'),fullPage:true});
  const reviewEndpoint=base+'/api/events/'+fixture.event+'/team-templates/review';
  {
  // Accept the shipped administrator role review with a real, explicitly
  // selected synthetic member who initially has no operator profile.
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(base+'/admin/roles');
  const selector=page.locator('#admin-role-exercise');
  await selector.waitFor({state:'visible'});
  await selector.selectOption(fixture.event);
  await page.getByRole('button',{name:'Team role profile review',exact:true}).click();
  await page.getByRole('heading',{name:'Team role profile review',exact:true}).waitFor();
  const readRoleReview=async()=>{const r=await admin.request.get(reviewEndpoint);assert.equal(r.status(),200);const payload=await r.json();return payload.data??payload;};
  const profile=rows=>rows.find(r=>r.unitId===fixture.bpsUnit&&r.roleSlug==='team-bps-operator');
  const initial=profile(await readRoleReview());
  assert.ok(initial?.eligibleMembers.some(m=>m.membershipId===fixture.pendingMember));
  const target=page.getByRole('row').filter({has:page.locator('label').filter({hasText:'Browser pending team member'})});
  await target.locator('summary').filter({hasText:'Assign standard profile'}).click();
  const member=target.getByRole('checkbox',{name:'Browser pending team member',exact:true});
  await member.check();
  const assignment=target.getByRole('button',{name:'Assign to selected (1)',exact:true});
  const [assigned]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/team-templates/assign-operators')&&r.request().method()==='POST'),assignment.click()]);
  assert.equal(assigned.status(),200);
  await page.getByText('Assigned: 1 · Already assigned: 0',{exact:true}).waitFor();
  const after=profile(await readRoleReview());
  assert.equal(after.unitBoundCount,initial.unitBoundCount+1);
  assert.equal(after.memberCount,initial.memberCount);
  assert.ok(!after.eligibleMembers.some(m=>m.membershipId===fixture.pendingMember));
  await page.screenshot({path:join(output,'admin-team-role-review.png'),fullPage:true});
  }
  // Real signed-in navigation, active-state semantics and two locale variants.
  await page.goto(base+'/admin/users?tab=ldap');
  const sections=page.locator('.access-workspace-tabs.module-section-nav');
  await sections.getByRole('button',{name:'LDAP accounts',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.access-workspace-tabs button[aria-pressed=true]')?.textContent?.trim()==='LDAP accounts');
  await sections.getByRole('button',{name:'Administrators & preview',exact:true}).click();
  assert.equal(await sections.getByRole('button',{name:'Administrators & preview',exact:true}).getAttribute('aria-pressed'),'true');
  await page.screenshot({path:join(output,'admin-section-navigation.png'),fullPage:true});
  await page.goto(base+'/events/'+fixture.event+'/excon');
  const agenda=page.getByRole('navigation',{name:'EXCON workspaces',exact:true});
  await agenda.getByRole('link',{name:'Intelligence & AI',exact:true}).waitFor();
  assert.equal(await agenda.count(),1);
  await agenda.getByRole('link',{name:'Intelligence & AI',exact:true}).click();
  const intelligence=page.locator('.intel-workspace-nav.module-section-nav');
  await intelligence.getByRole('button',{name:'AI diagnostics',exact:true}).click();
  assert.equal(await intelligence.getByRole('button',{name:'AI diagnostics',exact:true}).getAttribute('aria-pressed'),'true');
  await page.screenshot({path:join(output,'excon-intelligence-navigation.png'),fullPage:true});
  const pref=base+'/api/preferences/me';
  try {
    assert.ok((await admin.request.patch(pref,{data:{locale:'cs'}})).ok());
    await page.goto(base+'/admin/users?tab=ldap');
    await page.waitForFunction(()=>document.documentElement.lang==='cs');
    await page.setViewportSize({width:390,height:844});
    const csSections=page.locator('.access-workspace-tabs.module-section-nav');
    await csSections.getByRole('button',{name:'LDAP účty',exact:true}).waitFor();
    assert.ok(await csSections.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'section navigation must wrap on mobile');
    await page.screenshot({path:join(output,'admin-section-navigation-cs-mobile.png'),fullPage:true});
    await page.goto(base+'/events/'+fixture.event+'/excon');
    await page.getByRole('navigation',{name:'Pracovní agendy EXCON',exact:true}).getByRole('link',{name:'Režie scénáře',exact:true}).waitFor();
    await page.screenshot({path:join(output,'excon-agenda-cs-mobile.png'),fullPage:true});
  } finally {
    assert.ok((await admin.request.patch(pref,{data:{locale:'en'}})).ok());
  }
  // Actual document upload, server-side search, native nested modal, and revision.
  // All writes target the disposable CI fixture only.
  {
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(base+'/events/'+fixture.event+'/documents');
    const title='Browser document revision acceptance';
    const endpoint=base+'/api/events/'+fixture.event+'/documents';
    const upload=page.getByRole('button',{name:'Upload file',exact:true});
    await upload.click();
    const modal=page.getByRole('dialog',{name:'Upload document',exact:true});
    await modal.waitFor();
    await page.waitForFunction(()=>document.activeElement?.closest('dialog[open]')!==null);
    await modal.getByLabel('Document title *',{exact:true}).fill(title);
    await modal.getByLabel('Select file *',{exact:true}).setInputFiles({name:'browser-report.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic CI report version 1')});
    await page.screenshot({path:join(output,'document-upload-desktop.png'),fullPage:true});
    const [created]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint+'/upload'&&r.request().method()==='POST'),modal.getByRole('button',{name:'Upload file',exact:true}).click()]);
    assert.ok(created.ok(),'Document upload HTTP '+created.status());
    const payload=await created.json(),doc=payload.data??payload;
    assert.ok(doc.id);
    await modal.waitFor({state:'hidden'});
    await page.getByRole('searchbox',{name:'Search title, filename or document number',exact:true}).fill(title);
    const [searched]=await Promise.all([page.waitForResponse(r=>{const url=new URL(r.url());return url.pathname===new URL(endpoint).pathname&&url.searchParams.get('q')===title&&r.request().method()==='GET';}),page.getByRole('button',{name:'Apply',exact:true}).click()]);
    assert.ok(searched.ok());
    const response=await searched.json(),results=response.data??response;
    assert.ok(results.items.some(d=>d.id===doc.id));
    const row=page.getByRole('row').filter({hasText:title});
    await row.waitFor();
    await row.focus();
    await row.press('Enter');
    const detail=page.getByRole('dialog',{name:title,exact:true});
    await detail.waitFor();
    const newVersion=detail.getByRole('button',{name:'New version',exact:true});
    await newVersion.click();
    const revision=page.getByRole('dialog',{name:'New version',exact:true});
    await revision.waitFor();
    await revision.getByLabel('Revision note',{exact:true}).fill('Cancelled draft');
    assert.equal(await revision.evaluate(el=>el.matches(':modal')),true);
    await page.keyboard.press('Escape');
    await revision.waitFor({state:'hidden'});
    await detail.waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='New version');
    await newVersion.click();
    await revision.waitFor();
    assert.equal(await revision.getByLabel('Revision note',{exact:true}).inputValue(),'');
    await revision.getByLabel('Revision note',{exact:true}).fill('CI second revision');
    await revision.getByLabel('Select updated file *',{exact:true}).setInputFiles({name:'browser-report-v2.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic CI report version 2')});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:join(output,'document-version-mobile.png'),fullPage:true});
    const [saved]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint+'/'+doc.id+'/versions'&&r.request().method()==='POST'),revision.getByRole('button',{name:'Save version',exact:true}).click()]);
    assert.ok(saved.ok(),'Document version HTTP '+saved.status());
    await revision.waitFor({state:'hidden'});
    await detail.getByText('Version 2 · browser-report-v2.txt',{exact:true}).waitFor();
    await page.screenshot({path:join(output,'document-detail-mobile.png'),fullPage:true});
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
  }
  await admin.close();
  const {context:participant,page:work}=await login(fixture.participantEmail);
  await work.waitForURL(/\/events\/.+\/my-work/);
  await work.goto(base+'/events/'+fixture.event+'/my-work');
  await work.getByText('Browser assigned report review',{exact:true}).waitFor();
  assert.equal(await work.getByText('Foreign hidden report',{exact:true}).count(),0);
  await work.screenshot({path:join(output,'participant-my-work.png'),fullPage:true});
  await work.getByRole('button',{name:/My requests and results|Moje žádanky a výsledky/}).click();
  await work.getByText('Browser assigned report review',{exact:true}).waitFor();
  await work.screenshot({path:join(output,'participant-outgoing.png'),fullPage:true});
  const forbidden=await participant.request.get(base+'/api/events/'+fixture.archived+'/retention-plan');
  assert.equal(forbidden.status(),403);
  assert.equal((await participant.request.get(reviewEndpoint)).status(),403);
  assert.equal((await participant.request.post(base+'/api/events/'+fixture.event+'/team-templates/assign-operators',{data:{unitId:fixture.bpsUnit,roleSlug:'team-bps-operator',membershipIds:[fixture.pendingMember]}})).status(),403);
  const outside=await participant.request.get(base+'/api/events/'+fixture.foreign+'/tasks/my-work');
  assert.equal(outside.status(),403);
  await work.goto(base+'/admin/events/'+fixture.archived+'/data');
  await work.getByText('Platform administrator access required.',{exact:false}).waitFor();
  await work.screenshot({path:join(output,'participant-admin-denied.png'),fullPage:true});
  // Keep the original browser session: a separate admin changes event membership.
  const revocationAdmin=await login(fixture.adminEmail);
  const membershipEndpoint=base+'/api/events/'+fixture.event+'/memberships/'+fixture.membership;
  const taskEndpoint=base+'/api/events/'+fixture.event+'/tasks/'+fixture.task;
  const myWorkEndpoint=base+'/api/events/'+fixture.event+'/tasks/my-work';
  const searchEndpoint=base+'/api/search?'+new URLSearchParams({q:'BROWSER-001',eventId:fixture.event,types:'operational_task'});
  const searchTask=async()=>{
    const response=await participant.request.get(searchEndpoint);
    assert.equal(response.status(),200);
    const payload=await response.json();
    return payload.data??payload;
  };
  const assertSearchVisible=async()=>{
    const result=await searchTask();
    assert.equal(result.total,1,'Positive control: actual canonical task is indexed and discoverable');
    assert.equal(result.results[0]?.canonicalId,fixture.task);
  };
  await assertSearchVisible();
  assert.equal((await participant.request.get(taskEndpoint)).status(),200);
  assert.equal((await participant.request.get(base+'/api/auth/me')).status(),200);
  try {
    const revoke=await revocationAdmin.context.request.patch(membershipEndpoint,{data:{status:'INACTIVE'}});
    assert.ok(revoke.ok(),'Membership deactivation HTTP '+revoke.status());
    const denied=await participant.request.get(taskEndpoint);
    assert.ok([403,404].includes(denied.status()),'Revoked participant direct task access HTTP '+denied.status());
    assert.equal((await participant.request.get(myWorkEndpoint)).status(),403);
    const hidden=await searchTask();
    assert.equal(hidden.total,0,'Revoked membership must not leak search hit counts');
    assert.deepEqual(hidden.results,[],'Revoked membership must not leak indexed documents');
    assert.equal((await participant.request.get(base+'/api/auth/me')).status(),200,'Global login survives event membership revocation');
  } finally {
    const restore=await revocationAdmin.context.request.patch(membershipEndpoint,{data:{status:'ACTIVE'}});
    assert.ok(restore.ok(),'Membership restoration HTTP '+restore.status());
    await revocationAdmin.context.close();
  }
  assert.equal((await participant.request.get(taskEndpoint)).status(),200,'Restored membership grants access without signing in again');
  await assertSearchVisible();
  await participant.close();

  // Canonical profiles, real browser sessions, no administrator impersonation.
  // Requester creates a request through the authenticated API; the examiner
  // finds it in the actual queue and performs the workflow in Chromium.
  const requester=await login(fixture.requesterEmail);
  await requester.page.waitForURL(/\/events\/.+\/my-work/);
  const eventRoot=base+'/events/'+fixture.event,apiRoot=base+'/api/events/'+fixture.event;
  await requester.page.goto(eventRoot + '/forensics');
  const requestButton = requester.page.getByRole('button', { name: /^(Request forensic analysis|Zadat forenzní rozbor)$/i, exact: true }).first();
  await requestButton.click();
  const requestForm = requester.page.getByRole('dialog', { name: /^(Request forensic analysis|Zadat forenzní rozbor)$/i });
  const picker = requestForm.getByRole('combobox', { name: 'Evidence item (optional)', exact: true });
  await picker.fill('EV-BROWSER-USB');
  const choice = requestForm.getByRole('option', { name: /Browser USB sample/ });
  await choice.waitFor();
  await picker.press('ArrowDown');
  assert.equal(await picker.getAttribute('aria-activedescendant'), await choice.getAttribute('id'));
  await picker.press('Escape');
  await choice.waitFor({ state: 'hidden' });
  assert.equal(await requestForm.isVisible(), true, 'Escape dismisses the list before the request dialog');
  assert.equal(await picker.inputValue(), 'EV-BROWSER-USB');
  await picker.press('ArrowDown');
  await picker.press('Enter');
  const clearSelection = requestForm.getByRole('button', { name: /Clear Evidence item/ });
  await clearSelection.waitFor();
  assert.equal(await clearSelection.evaluate(button => button === document.activeElement), true);
  await clearSelection.press('Enter');
  assert.equal(await picker.evaluate(input => input === document.activeElement), true);
  await picker.press('Escape');
  await requestForm.waitFor({ state: 'hidden' });

  const purpose='Browser USB examination request',conclusion='Browser verified synthetic USB report';
  const submission=await requester.context.request.post(apiRoot+'/forensics',{data:{
    purpose,analysisType:'DISK_IMAGE',priority:'MEDIUM',visibility:'EVENT',
    requestedFromUnitId:fixture.bpsUnit,assignedUnitId:fixture.cyberUnit,evidenceIds:[fixture.usb],
  }});
  assert.equal(submission.status(),201,'BPS requester can create a digital analysis');
  const submitted=await submission.json(),analysis=submitted.data??submitted;
  assert.ok(analysis.id);assert.equal(analysis.assignedToUserId,fixture.analyst);
  const endpoint=apiRoot+'/forensics/'+analysis.id,detail=eventRoot+'/forensics/'+analysis.id;
  const read=async(context)=>{const response=await context.request.get(endpoint);assert.equal(response.status(),200);const payload=await response.json();return payload.data??payload;};
  assert.equal((await read(requester.context)).reportAvailable,false);
  assert.equal((await requester.context.request.patch(endpoint+'/status',{data:{status:'APPROVED'}})).status(),403);

  const examiner=await login(fixture.analystEmail),ex=examiner.page;
  await ex.waitForURL(/\/events\/.+\/my-work/);
  await ex.goto(eventRoot+'/forensics');
  await ex.getByText(purpose,{exact:true}).waitFor();
  const sidebar=ex.locator('.workspace-nav-scroll');
  const forensicNav=sidebar.locator('a[href="/events/'+fixture.event+'/forensics"]');
  await forensicNav.waitFor();
  assert.equal(await forensicNav.count(),1,'No duplicated forensic navigation links');
  assert.equal(await sidebar.locator('a[href^="/admin"]').count(),0);
  assert.equal(await sidebar.locator('a[href="/events/'+fixture.event+'/excon"]').count(),0);
  assert.equal(await forensicNav.getAttribute('aria-current'),'page','Active specialist route is marked');
  assert.ok(await sidebar.locator('button[aria-expanded="true"]').count()<=1,'Only one navigation group is expanded by default');
  const ownGroup=forensicNav.locator('xpath=ancestor::section[1]');
  const ownDisclosure=ownGroup.locator('button[aria-expanded]');
  if(await ownDisclosure.count()){
    await ownDisclosure.click();
    await forensicNav.waitFor({state:'hidden'});
    await ownDisclosure.click();
    await forensicNav.waitFor({state:'visible'});
  }
  const moduleFilter=ex.getByRole('textbox',{name:/Filter modules|Filtrovat moduly/});
  const forensicLabel=await forensicNav.getAttribute('title');
  assert.ok(forensicLabel);
  await moduleFilter.fill(forensicLabel);
  await forensicNav.waitFor({state:'visible'});
  assert.equal(await sidebar.locator('a[href^="/admin"]').count(),0,'Module search must not expose administration');
  await moduleFilter.press('Escape');
  assert.equal(await moduleFilter.inputValue(),'');
  assert.ok(await sidebar.locator('button[aria-expanded="true"]').count()<=1);
  await forensicNav.waitFor({state:'visible'});
  await ex.screenshot({path:join(output,'specialist-forensics-queue.png'),fullPage:true});
  await ex.goto(detail);
  await ex.getByRole('button',{name:'Accept Analysis Request'}).waitFor();
  await ex.getByText('Evidence & Devices',{exact:false}).first().click();
  await ex.getByText('Browser USB sample',{exact:false}).first().waitFor();
  await ex.getByText('Submitted input · limited manifest',{exact:true}).waitFor();
  assert.equal(await ex.getByRole('link',{name:'View Evidence',exact:true}).count(),0);
  assert.equal((await examiner.context.request.get(apiRoot+'/evidence/'+fixture.usb)).status(),403);
  const manifest=await read(examiner.context);
  assert.equal(manifest.evidenceLinks.find(e=>e.id===fixture.usb)?.canOpen,false);
  assert.equal(manifest.evidenceLinks.find(e=>e.id===fixture.usb)?.description,'');
  await ex.screenshot({path:join(output,'specialist-forensics-input.png'),fullPage:true});
  await ex.getByRole('button',{name:'Accept Analysis Request'}).click();
  await ex.getByRole('button',{name:'Start Examination'}).click();
  await ex.getByText('Overview',{exact:true}).last().click();
  await ex.locator('#forensic-methodology').fill('Browser fixture methodology');
  await ex.locator('#forensic-findings').fill('Synthetic fixture findings');
  await ex.getByRole('button',{name:'Complete Analysis'}).click();
  await ex.getByRole('alert').filter({hasText:'Enter the report conclusion before completing.'}).waitFor();
  assert.equal((await read(examiner.context)).status,'IN_PROGRESS');
  assert.equal(await ex.locator('#forensic-methodology').inputValue(),'Browser fixture methodology');
  await ex.locator('#forensic-conclusion').fill(conclusion);
  await ex.getByRole('button',{name:'Complete Analysis'}).click();
  await ex.getByRole('button',{name:'Complete Analysis'}).waitFor({state:'hidden'});
  assert.equal((await read(examiner.context)).status,'COMPLETED');
  assert.equal((await read(requester.context)).conclusion,null,'Draft remains private');
  assert.equal((await examiner.context.request.patch(endpoint+'/status',{data:{status:'APPROVED'}})).status(),403);
  assert.equal((await examiner.context.request.get(base+'/api/events/'+fixture.foreign+'/forensics/'+analysis.id)).status(),404);
  await ex.setViewportSize({width:390,height:844});
  const header=ex.locator('.record-header');
  assert.ok(await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Shared record header reflows without horizontal overflow');
  await ex.screenshot({path:join(output,'specialist-forensics-mobile.png'),fullPage:true});
  await examiner.context.close();

  const supervisor=await login(fixture.leadEmail);
  await supervisor.page.waitForURL(/\/events\/.+\/my-work/);
  await supervisor.page.goto(detail);
  await supervisor.page.getByRole('button',{name:'Approve Forensic Report'}).click();
  await supervisor.page.getByRole('button',{name:'Approve Forensic Report'}).waitFor({state:'hidden'});
  assert.equal((await read(supervisor.context)).status,'APPROVED');
  await supervisor.context.close();
  assert.equal((await read(requester.context)).conclusion,conclusion);
  await requester.page.goto(eventRoot+'/my-work');
  await requester.page.getByRole('button',{name:/My requests and results|Moje žádanky a výsledky/}).click();
  const outgoing=requester.page.locator('.my-work-item').filter({has:requester.page.getByText(analysis.analysisNumber,{exact:true})});
  await outgoing.waitFor();
  assert.equal(await outgoing.getAttribute('href'),'/events/'+fixture.event+'/forensics/'+analysis.id);
  await outgoing.getByText('Approved report',{exact:false}).waitFor();
  await requester.page.screenshot({path:join(output,'specialist-requester-result.png'),fullPage:true});
  // Independent chemical laboratory workflow, using real canonical roles.
  const labPurpose='Browser fingerprint comparison request',labConclusion='Synthetic fingerprint comparison report';
  const registration=await requester.context.request.post(apiRoot+'/evidence',{data:{title:'Browser registered fingerprint sample',evidenceType:'FINGERPRINT',status:'SECURED',owningUnitId:fixture.bpsUnit,currentHolderType:'USER',currentHolderId:fixture.requesterId,visibility:'EVENT'}});
  assert.equal(registration.status(),201);
  const registrationPayload=await registration.json(),sampleRecord=registrationPayload.data??registrationPayload;
  assert.ok(sampleRecord.id);assert.equal(sampleRecord.currentHolderId,fixture.requesterId);
  const evidenceEndpoint=apiRoot+'/evidence/'+sampleRecord.id,evidenceDetail=eventRoot+'/evidence/'+sampleRecord.id;
  const readEvidence=async()=>{const r=await requester.context.request.get(evidenceEndpoint);assert.equal(r.status(),200);const payload=await r.json();return payload.data??payload;};
  await requester.page.goto(evidenceDetail);
  await requester.page.getByRole('button',{name:'Dispatch evidence',exact:true}).first().click();
  await requester.page.getByLabel('Reason for transfer (required)',{exact:false}).fill('Synthetic sample dispatch to laboratory');
  await requester.page.getByLabel('Recipient type',{exact:true}).selectOption('UNIT');
  await requester.page.getByLabel('Recipient team',{exact:true}).fill(fixture.chemicalUnitName);
  await requester.page.getByRole('group',{name:'Matching recipients',exact:true}).getByRole('button',{name:fixture.chemicalUnitName,exact:true}).click();
  const [dispatchedResponse]=await Promise.all([
    requester.page.waitForResponse(r=>r.url().endsWith('/evidence/'+sampleRecord.id+'/dispatches')&&r.request().method()==='POST'),
    requester.page.getByRole('button',{name:'Dispatch for receipt',exact:true}).click(),
  ]);
  assert.equal(dispatchedResponse.status(),201);
  await requester.page.getByText('Awaiting receipt',{exact:true}).waitFor();
  const dispatched=await readEvidence();
  assert.equal(dispatched.currentHolderId,fixture.requesterId);assert.equal(dispatched.owningUnitId,fixture.bpsUnit);
  assert.equal(dispatched.custodyHistory.length,1);
  assert.equal(dispatched.pendingCustody.toHolderId,fixture.chemicalUnit);
  assert.equal(dispatched.pendingCustody.canAccept,false);
  assert.equal(await requester.page.getByRole('button',{name:'Confirm physical receipt',exact:true}).count(),0);
  await requester.page.screenshot({path:join(output,'specialist-evidence-dispatched.png'),fullPage:true});
  const labSubmission=await requester.context.request.post(apiRoot+'/lab',{data:{
    analysisType:'Fingerprint comparison',purpose:labPurpose,evidenceIds:[sampleRecord.id],
    requestedFromUnitId:fixture.bpsUnit,assignedUnitId:fixture.chemicalUnit,visibility:'EVENT',
  }});
  assert.equal(labSubmission.status(),201);
  const labPayload=await labSubmission.json(),lab=labPayload.data??labPayload;
  assert.equal(lab.requestedFromUnitId,fixture.bpsUnit);assert.equal(lab.assignedUnitId,fixture.chemicalUnit);
  assert.equal(lab.assignedToUserId,fixture.labAnalyst);
  const labEndpoint=apiRoot+'/lab/'+lab.id,labDetail=eventRoot+'/lab/'+lab.id;
  const readLab=async(context)=>{const response=await context.request.get(labEndpoint);assert.equal(response.status(),200);const payload=await response.json();return payload.data??payload;};
  assert.equal((await readLab(requester.context)).reportAvailable,false);
  assert.equal((await requester.context.request.patch(labEndpoint,{data:{status:'ACCEPTED'}})).status(),403);
  const chem=await login(fixture.labAnalystEmail),cp=chem.page;
  await cp.waitForURL(/\/events\/.+\/my-work/);
  await cp.goto(eventRoot+'/lab');
  await cp.getByText(labPurpose,{exact:true}).waitFor();
  await cp.screenshot({path:join(output,'specialist-lab-queue.png'),fullPage:true});
  await cp.goto(labDetail);
  await cp.getByRole('button',{name:'Accept request',exact:true}).waitFor();
  assert.equal(await cp.getByRole('button',{name:'Reopen / correct',exact:true}).count(),0);
  assert.equal((await chem.context.request.post(labEndpoint+'/correct',{data:{status:'REQUESTED',reason:'Unauthorized fixture'}})).status(),403);
  const labRecord=await readLab(chem.context);
  assert.ok(labRecord.requestingUnitName&&labRecord.unitName&&labRecord.requestingUnitName!==labRecord.unitName);
  assert.equal(labRecord.evidenceItems.find(e=>e.id===sampleRecord.id)?.canOpen,false);
  assert.equal((await chem.context.request.get(apiRoot+'/evidence/'+sampleRecord.id)).status(),403);
  await cp.getByText('Evidence Input',{exact:false}).first().click();
  await cp.getByText('Browser registered fingerprint sample',{exact:false}).first().waitFor();
  await cp.getByLabel('Observed condition of received sample').fill('Synthetic intact package');
  await cp.getByRole('button',{name:'Confirm physical receipt',exact:true}).click();
  await cp.getByText('Physical receipt confirmed',{exact:true}).waitFor();
  const received=await readEvidence();
  assert.equal(received.currentHolderType,'UNIT');assert.equal(received.currentHolderId,fixture.chemicalUnit);
  assert.equal(received.custodyHistory.length,2);assert.equal(received.pendingCustody,null);
  assert.equal(received.custodyHistory.find(x=>x.id===dispatched.pendingCustody.dispatchId)?.transferredByUserId,fixture.labAnalyst);
  assert.equal((await chem.context.request.get(evidenceEndpoint)).status(),403);
  assert.equal((await readLab(requester.context)).evidenceItems.find(e=>e.id===sampleRecord.id)?.receipt?.condition,'Synthetic intact package');
  await cp.screenshot({path:join(output,'specialist-lab-input.png'),fullPage:true});
  await cp.getByRole('button',{name:'Accept request',exact:true}).click();
  await cp.getByRole('button',{name:'Start analysis',exact:true}).click();
  await cp.getByText('Protocol & Findings',{exact:true}).click();
  await cp.getByRole('button',{name:'Complete analysis',exact:true}).waitFor();
  await cp.locator('#lab-method').fill('Synthetic fixture method');
  await cp.locator('#lab-findings').fill('Synthetic fixture observations');
  await cp.locator('#lab-conclusion').fill(labConclusion);
  await cp.getByRole('button',{name:'Complete analysis',exact:true}).click();
  await cp.getByRole('button',{name:'Complete analysis',exact:true}).waitFor({state:'hidden'});
  assert.equal((await readLab(chem.context)).status,'COMPLETED');
  assert.equal((await readLab(requester.context)).conclusion,null);
  assert.equal((await chem.context.request.patch(labEndpoint,{data:{status:'APPROVED'}})).status(),403);
  assert.equal((await chem.context.request.get(base+'/api/events/'+fixture.foreign+'/lab/'+lab.id)).status(),404);
  await cp.setViewportSize({width:390,height:844});
  const tabsGroup=cp.getByRole('group',{name:'Record sections'});
  await tabsGroup.waitFor();
  assert.equal(await tabsGroup.locator('button[aria-pressed="true"]').count(),1);
  assert.ok(await tabsGroup.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Record sections must reflow within mobile viewport');
  await cp.screenshot({path:join(output,'specialist-lab-mobile.png'),fullPage:true});
  await chem.context.close();
  const labSupervisor=await login(fixture.labLeadEmail);
  await labSupervisor.page.waitForURL(/\/events\/.+\/my-work/);
  await labSupervisor.page.goto(labDetail);
  await labSupervisor.page.getByRole('button',{name:'Approve & Certify Report'}).click();
  await labSupervisor.page.getByRole('button',{name:'Approve & Certify Report'}).waitFor({state:'hidden'});
  assert.equal((await readLab(labSupervisor.context)).status,'APPROVED');
  await labSupervisor.context.close();
  const labResult=await readLab(requester.context);
  assert.equal(labResult.reportAvailable,true);assert.equal(labResult.conclusion,labConclusion);
  await requester.page.goto(labDetail);
  await requester.page.locator('#lab-conclusion').waitFor();
  await requester.page.waitForFunction(value=>document.querySelector('#lab-conclusion')?.value===value,labConclusion);
  await requester.page.screenshot({path:join(output,'specialist-lab-requester-result.png'),fullPage:true});
  await requester.context.close();

  // Exercise the new actual organizer controls after the specialist report
  // has been independently approved and returned. No mock successful writes.
  const organizer=await login(fixture.adminEmail),op=organizer.page;
  await op.waitForURL(/\/admin(?:\/|$)/);
  await op.goto(labDetail);
  const reopen=op.getByRole('button',{name:'Reopen / correct',exact:true});
  await reopen.waitFor();
  await reopen.focus();
  await op.keyboard.press('Enter');
  const correction=op.getByRole('form',{name:'Reopen request',exact:true});
  const reason=correction.getByLabel('Correction reason (required)',{exact:true});
  await reason.waitFor();
  await op.waitForFunction(()=>document.activeElement?.id==='lab-correction-reason');
  await correction.getByRole('button',{name:'Cancel',exact:true}).click();
  await correction.waitFor({state:'hidden'});
  assert.equal(await reopen.evaluate(el=>document.activeElement===el),true,'Cancel restores keyboard focus');
  await reopen.click();
  await reason.fill('   ');
  await correction.getByRole('button',{name:'Confirm reopening',exact:true}).click();
  await correction.getByRole('alert').filter({hasText:'Enter a reason of at least three characters.'}).waitFor();
  assert.equal((await readLab(organizer.context)).status,'APPROVED','Invalid reason must not alter approved state');
  await reason.fill('Synthetic organizer correction for acceptance');
  await op.setViewportSize({width:390,height:844});
  assert.ok(await correction.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Correction form fits narrow viewport');
  await op.screenshot({path:join(output,'organizer-lab-correction-mobile.png'),fullPage:true});
  // Keep the mobile layout check separate from the desktop write acceptance.
  await op.setViewportSize({width:1440,height:1000});
  assert.equal(await reason.inputValue(),'Synthetic organizer correction for acceptance');
  assert.equal(await correction.evaluate(el=>el.checkValidity()),true,'Correction form must satisfy native validation');
  const confirmCorrection=correction.getByRole('button',{name:'Confirm reopening',exact:true});
  assert.equal(await confirmCorrection.isEnabled(),true,'Correction submit must be enabled');
  const correctionRequests=[];
  op.on('request',r=>{if(r.method()==='POST')correctionRequests.push(new URL(r.url()).pathname);});
  const [correctedResponse]=await Promise.all([
    op.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/lab/'+lab.id+'/correct')&&r.request().method()==='POST').catch(async error=>{throw new Error('Correction response missing; POST paths: '+correctionRequests.join(', ')+'; form: '+await correction.innerText().catch(()=>'(closed)'),{cause:error});}),
    confirmCorrection.click(),
  ]);
  assert.ok(correctedResponse.ok(),'Correction HTTP '+correctedResponse.status());
  await correction.waitFor({state:'hidden'});
  assert.equal((await readLab(organizer.context)).status,'REQUESTED');

  const assignment=op.getByRole('form',{name:'Request assignment',exact:true});
  await assignment.waitFor();
  await assignment.getByLabel('Destination laboratory',{exact:true}).selectOption(fixture.chemicalUnit);
  const worker=assignment.getByLabel('Worker',{exact:true});
  await worker.locator('option[value="'+fixture.labLead+'"]').waitFor({state:'attached'});
  await worker.selectOption(fixture.labLead);
  await assignment.getByLabel('Reason (required)',{exact:true}).fill('Synthetic reassignment for acceptance');
  await op.screenshot({path:join(output,'organizer-lab-assignment-mobile.png'),fullPage:true});
  const assignedResponse=op.waitForResponse(r=>r.url().endsWith('/lab/'+lab.id+'/reassign')&&r.request().method()==='POST');
  await assignment.getByRole('button',{name:'Assign worker',exact:true}).click();
  assert.ok((await assignedResponse).ok());
  assert.equal((await readLab(organizer.context)).assignedToUserId,fixture.labLead);
  await organizer.context.close();

  // Canonical medical operator: synthetic encounter, private record and a
  // deliberate triage change in the real UI, with negative role/event checks.
  const medical=await login(fixture.medicEmail),mp=medical.page;
  await mp.waitForURL(/\/events\/.+\/my-work/);
  const complaint='Synthetic browser medical intake';
  const intake=await medical.context.request.post(apiRoot+'/medical',{data:{chiefComplaint:complaint,assignedUnitId:fixture.medicalUnit,triageCategory:'UNKNOWN',visibility:'UNIT'}});
  assert.equal(intake.status(),201);
  const intakePayload=await intake.json(),patient=intakePayload.data??intakePayload;
  assert.ok(patient.id);assert.equal(patient.assignedUnitId,fixture.medicalUnit);
  assert.equal(patient.status,'RECEIVED');
  const medicalEndpoint=apiRoot+'/medical/'+patient.id;
  const readMedical=async()=>{const result=await medical.context.request.get(medicalEndpoint);assert.equal(result.status(),200);const payload=await result.json();return payload.data??payload;};
  await mp.goto(eventRoot+'/medical');
  await mp.getByText(complaint,{exact:true}).waitFor();
  await mp.screenshot({path:join(output,'specialist-medical-queue.png'),fullPage:true});
  await mp.getByText(complaint,{exact:true}).click();
  await mp.waitForURL('**/medical/'+patient.id);
  await mp.getByRole('button',{name:'Set Triage',exact:true}).click();
  const triage=mp.getByRole('dialog',{name:'Assign Triage Category'});
  const category=triage.getByLabel('Triage Category',{exact:true});
  await category.waitFor();
  assert.equal(await category.inputValue(),'UNKNOWN','Do not default to an unrelated high-priority category');
  await category.selectOption('MINOR');
  await triage.getByLabel('Clinical Justification / Note',{exact:true}).fill('Synthetic instructor-assigned test category');
  await mp.setViewportSize({width:390,height:844});
  assert.ok(await triage.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Medical triage dialog reflows');
  await mp.screenshot({path:join(output,'specialist-medical-triage-mobile.png'),fullPage:true});
  await triage.getByRole('button',{name:'Set Triage',exact:true}).click();
  await triage.waitFor({state:'hidden'});
  const triaged=await readMedical();
  assert.equal(triaged.triageCategory,'MINOR');assert.equal(triaged.status,'TRIAGED');
  await mp.getByRole('button',{name:'Set Triage',exact:true}).click();
  await category.waitFor();
  assert.equal(await category.inputValue(),'MINOR','Reopening preserves current category');
  await triage.getByRole('button',{name:'Cancel',exact:true}).click();
  // Preserve actual medical workflow and canonical authorization after registry pagination.
  assert.equal((await medical.context.request.get(apiRoot+'/registry/persons')).status(),403,'Medical operator must not gain general registry access');
  const destinationsEndpoint=medicalEndpoint+'/transfer-destinations';
  const destinationPreflight=await medical.context.request.get(destinationsEndpoint+'?limit=50');
  assert.equal(destinationPreflight.status(),200);
  const destinationPayload=await destinationPreflight.json(),destinationPage=destinationPayload.data??destinationPayload;
  assert.equal(destinationPage.total,56,'Destination count excludes restricted and foreign rows');
  assert.equal(destinationPage.items.length,50);
  await mp.getByRole('button',{name:'Transfer',exact:true}).click();
  const handoff=mp.getByRole('dialog',{name:'Transfer Casualty Disposition',exact:true});
  const destination=handoff.getByLabel('Destination location',{exact:true});
  await handoff.getByText('Locations 1–50 of 56',{exact:true}).waitFor();
  assert.equal(await destination.locator('option').filter({hasText:'Browser remote destination'}).count(),0);
  await handoff.getByRole('button',{name:'Next',exact:true}).click();
  await handoff.getByText('Locations 51–56 of 56',{exact:true}).waitFor();
  await destination.selectOption({label:'Browser remote destination'});
  await handoff.getByLabel('Search all accessible destination locations',{exact:true}).fill('Browser remote destination');
  await handoff.getByRole('button',{name:'Apply',exact:true}).click();
  await handoff.getByText('Locations 1–1 of 1',{exact:true}).waitFor();
  assert.equal(await destination.inputValue(),'','Changing search clears prior selection');
  assert.equal(await destination.locator('option').filter({hasText:'Browser remote destination'}).count(),1);
  assert.equal(await destination.locator('option').filter({hasText:/foreign|restricted/}).count(),0);
  await destination.selectOption({label:'Browser remote destination'});
  assert.equal(await handoff.getByRole('button',{name:'Execute Transfer',exact:true}).isEnabled(),true);
  await mp.screenshot({path:join(output,'medical-handoff-destination-mobile.png'),fullPage:true});
  await handoff.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal((await readMedical()).status,'TRIAGED','Cancelled handoff must not mutate record');
  assert.equal((await medical.context.request.get(base+'/api/events/'+fixture.foreign+'/medical/'+patient.id)).status(),404);
  const unrelated=await login(fixture.requesterEmail);
  assert.equal((await unrelated.context.request.get(medicalEndpoint)).status(),403);
  assert.equal((await unrelated.context.request.get(destinationsEndpoint)).status(),403);
  assert.equal((await unrelated.context.request.post(medicalEndpoint+'/triage',{data:{triageCategory:'DELAYED'}})).status(),403);
  // Print uses the same canonical record access, not an unrestricted export.
  const medicalPrint=eventRoot+'/medical/'+patient.id+'/print';
  await mp.setViewportSize({width:1440,height:1000});
  await mp.goto(medicalPrint);
  await mp.getByRole('heading',{name:'Zdravotnická zpráva / Medical record',exact:true}).waitFor();
  const printed=mp.locator('.cyris-print-root');
  await printed.getByText(complaint,{exact:true}).waitFor();
  await printed.getByText('MINOR',{exact:true}).first().waitFor();
  await printed.getByText(/SIMULACE \/ EXERCISE ONLY/).waitFor();
  await printed.getByRole('button',{name:/Tisknout \/ uložit jako PDF/}).waitFor();
  await mp.screenshot({path:join(output,'specialist-medical-print.png'),fullPage:true});
  await unrelated.page.goto(medicalPrint);
  await unrelated.page.getByRole('alert').filter({hasText:'Nelze otevřít zdravotnický tiskový náhled'}).waitFor();
  assert.equal(await unrelated.page.locator('.cyris-print-root').count(),0);
  assert.equal(await unrelated.page.getByText(complaint,{exact:true}).count(),0);
  await mp.goto(base+'/events/'+fixture.foreign+'/medical/'+patient.id+'/print');
  await mp.getByRole('alert').filter({hasText:'Nelze otevřít zdravotnický tiskový náhled'}).waitFor();
  assert.equal(await mp.locator('.cyris-print-root').count(),0);
  assert.equal(await mp.getByText(complaint,{exact:true}).count(),0);
  await unrelated.context.close();
  await medical.context.close();
  // Separate canonical legal roles: prosecution and judicial authority never
  // share an administrator session or a synthetic permission override.
  const prosecutor=await login(fixture.prosecutorEmail);
  const judicial=await login(fixture.judgeEmail);
  try {
    const legalTitle='Synthetic browser court matter';
    const legalSubmission=await prosecutor.context.request.post(apiRoot+'/court',{data:{title:legalTitle,visibility:'EVENT'}});
    assert.equal(legalSubmission.status(),201,'Canonical prosecutor may open a case');
    const legalPayload=await legalSubmission.json(),legal=legalPayload.data??legalPayload;
    assert.ok(legal.id);
    const courtEndpoint=apiRoot+'/court/'+legal.id,courtDetail=eventRoot+'/court/'+legal.id;
    const readCourt=async(context)=>{const response=await context.request.get(courtEndpoint);assert.equal(response.status(),200);const payload=await response.json();return payload.data??payload;};
    const charge={title:'Synthetic exercise charge',description:'Synthetic role separation fixture'};
    assert.equal((await prosecutor.context.request.post(courtEndpoint+'/charges',{data:charge})).status(),201);
    assert.equal((await judicial.context.request.post(courtEndpoint+'/charges',{data:charge})).status(),403);
    const ruling='Synthetic interim order for acceptance';
    const decision={decisionType:'INTERLOCUTORY_ORDER',summary:ruling};
    assert.equal((await prosecutor.context.request.post(courtEndpoint+'/decisions',{data:decision})).status(),403);
    const jp=judicial.page;
    await jp.goto(courtDetail);
    await jp.getByRole('button',{name:/^Decisions(?:\s|$)/}).click();
    await jp.getByRole('button',{name:'Issue decision',exact:true}).first().click();
    const modal=jp.getByRole('dialog',{name:'Judicial decision'});
    await modal.waitFor();
    assert.equal(await modal.locator('#court-decision-type').inputValue(),'','Judicial outcome must be explicitly selected');
    await modal.locator('#court-decision-type').selectOption('INTERLOCUTORY_ORDER');
    await modal.locator('#court-decision-ruling').fill(ruling);
    await jp.screenshot({path:join(output,'specialist-court-judicial-decision.png'),fullPage:true});
    const [issued]=await Promise.all([
      jp.waitForResponse(r=>r.url().endsWith('/court/'+legal.id+'/decisions')&&r.request().method()==='POST'),
      modal.getByRole('button',{name:'Issue decision',exact:true}).click(),
    ]);
    assert.equal(issued.status(),201);
    await modal.waitFor({state:'hidden'});
    const after=await readCourt(prosecutor.context);
    assert.equal(after.status,legal.status,'Interim ruling preserves procedural state');
    assert.equal(after.decisions.length,1);
    assert.equal(after.decisions[0].decidedByUserId,fixture.judge);
    assert.equal(after.decisions[0].summary,ruling);
    await prosecutor.page.goto(courtDetail);
    await prosecutor.page.getByRole('button',{name:/^Decisions(?:\s|$)/}).click();
    await prosecutor.page.getByText(ruling,{exact:true}).waitFor();
    assert.equal(await prosecutor.page.getByRole('button',{name:'Issue decision',exact:true}).count(),0);
    await prosecutor.page.screenshot({path:join(output,'specialist-court-prosecutor-result.png'),fullPage:true});
    assert.equal((await judicial.context.request.get(base+'/api/events/'+fixture.foreign+'/court/'+legal.id)).status(),404);
    const printUrl=courtDetail+'/print';
    for(const actor of [judicial,prosecutor]){
      await actor.page.goto(printUrl);
      const sheet=actor.page.locator('.cyris-print-root');
      await sheet.getByRole('heading',{name:'Soudní spis / Judicial case file',exact:true}).waitFor();
      await sheet.getByText(ruling,{exact:true}).waitFor();
      await sheet.getByText(/SIMULACE \/ EXERCISE ONLY/).waitFor();
    }
    await jp.screenshot({path:join(output,'specialist-court-print.png'),fullPage:true});
    const unrelatedCourt=await login(fixture.requesterEmail);
    try {
      await unrelatedCourt.page.goto(printUrl);
      await unrelatedCourt.page.getByRole('alert').filter({hasText:'Nelze zobrazit tiskový náhled'}).waitFor();
      assert.equal(await unrelatedCourt.page.locator('.cyris-print-root').count(),0);
      assert.equal(await unrelatedCourt.page.getByText(ruling,{exact:true}).count(),0);
    } finally {await unrelatedCourt.context.close();}
    await jp.goto(base+'/events/'+fixture.foreign+'/court/'+legal.id+'/print');
    await jp.getByRole('alert').filter({hasText:'Nelze zobrazit tiskový náhled'}).waitFor();
    assert.equal(await jp.locator('.cyris-print-root').count(),0);
    assert.equal(await jp.getByText(ruling,{exact:true}).count(),0);

  } finally {await prosecutor.context.close();await judicial.context.close();}
  assert.deepEqual(errors,[],'Unexpected browser JavaScript errors');
  console.log('Real-browser admin, participant and canonical specialist workflow smoke passed; 23 screenshots captured.');
}finally{await browser.close();}
