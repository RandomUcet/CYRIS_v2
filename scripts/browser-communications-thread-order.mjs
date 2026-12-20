import assert from 'node:assert/strict';

// Standalone synthetic operation. Never forward a request to the real API.
export async function checkCommunicationsThreads(browser, base, width = 390) {
  const context=await browser.newContext({serviceWorkers:'block',locale:'en-US',viewport:{width:1440,height:1000}});
  const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now=new Date().toISOString();
  const operation={id:event,name:'Isolated communication fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
  const item=(id,subject)=>({threadId:id,draftMessageId:null,subject,preview:'Synthetic message',status:'SENT',senderName:'Fixture sender',recipientSummary:['Fixture receiver'],messageCount:1,unread:false,archived:false,lastMessageAt:now});
  let releaseSlow, seenSlow;
  const slow=new Promise(r=>releaseSlow=r), started=new Promise(r=>seenSlow=r);
  const errors=[];let released=false;
  let currentStatus=200;
  let folderStatus=200;
  let pageTwoStatus=503;
  let releaseFolder, seenFolder;
  const heldFolder=new Promise(r=>releaseFolder=r), startedFolder=new Promise(r=>seenFolder=r);
  const folderReads=[];

  const detailReads=[];
  try {
   await context.addCookies([{name:'cyris_session',value:'only-isolated-browser-fixture',url:base}]);
   const page=await context.newPage();
   page.on('pageerror',err=>errors.push(err.message));
   await page.route(base+'/api/**',async route=>{
     const url=new URL(route.request().url()),path=url.pathname;
     if(route.request().method()!=='GET'){
       errors.push('Unexpected write from the Communications fixture');
       return route.abort();
     }
     if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture operator'},memberships:[],platformPermissions:['platform.manage']}});
     if(path==='/api/events')return route.fulfill({json:[operation]});
     if(path==='/api/preferences/me')return route.fulfill({json:{locale:'en',timezone:'Europe/Prague'}});
     if(path==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
     if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
     if(path.endsWith('/communications/directory'))return route.fulfill({json:{users:[],units:[],attachableResources:[{id:'one-case',resourceType:'CASE',label:'Fixture case 41'},{id:'one-doc',resourceType:'DOCUMENT',label:'Fixture document 42'},{id:'one-doc-other',resourceType:'DOCUMENT',label:'Fixture document 43'}],canSendOutboundEmail:false,smtpAvailable:true,smtpMode:'capture'}});
     if(path.endsWith('/communications/threads')){
       const folder=url.searchParams.get('folder'), q=url.searchParams.get('q');
       folderReads.push([folder,q,url.searchParams.get('page')]);
       if(folder==='INBOX' && q==='hold'){seenFolder();await heldFolder;}
       if(folder==='DRAFTS' && folderStatus!==200) return route.fulfill({status:folderStatus,json:{message:'Synthetic folder response'}});
       if(folder==='INBOX' && q==='paged') {
         const pageNumber=Number(url.searchParams.get('page'));
         if(pageNumber===2 && pageTwoStatus===503) return route.fulfill({status:503,json:{message:'Synthetic page outage'}});
         const total=pageTwoStatus===503?21:1;
         const items=pageNumber===2?[]:Array.from({length:Math.min(total,20)},(_,i)=>item('paged-'+i,'Remaining search result '+(i+1)));
         return route.fulfill({json:{unreadCount:0,items,folderCounts:{inbox:total,unread:0,sent:0,drafts:0,archived:0},
           page:pageNumber,limit:20,total,hasMore:pageNumber*20<total}});
       }
       const items=folder==='DRAFTS'
         ? (q==='none'?[]:[
             {...item('draft','Draft row for '+q),status:'DRAFT',draftMessageId:'draft-msg'},
             {...item('draft-second','Other draft row'),status:'DRAFT',draftMessageId:'draft-second-msg'},
           ])
         : q==='hold'?[item('slow','Obsolete inbox row')]:[item('earlier','Earlier row'),item('current','Current row')];
       return route.fulfill({json:{unreadCount:0,items,folderCounts:{inbox:2,unread:0,sent:0,drafts:0,archived:0},
         page:Number(url.searchParams.get('page')),limit:Number(url.searchParams.get('limit')),total:items.length,hasMore:false}});
     }
     if(path.includes('/communications/threads/')){
       const id=path.split('/').at(-1);
       detailReads.push(id);
       if(id==='earlier' && !released){seenSlow();await slow;}
       if(id==='current' && currentStatus!==200) return route.fulfill({status:currentStatus,json:{message:'Synthetic thread error'}});
       const isDraft=id.startsWith('draft');
       const subject=id==='earlier'?'Earlier detail':isDraft?'Saved '+id:'Current detail';
       const message={id:id+'-msg',threadId:id,status:isDraft?'DRAFT':'SENT',senderUserId:user,senderName:'Fixture sender',subject,body:'Fixture content',recipients:[],links:[],sentAt:now,createdAt:now,updatedAt:now};
       return route.fulfill({json:{threadId:id,subject,archived:false,messages:[message]}}).catch(()=>{});
     }
     return route.fulfill({status:404,json:{message:'Endpoint intentionally not mocked'}});
   });
   await page.goto(base+'/events/'+event+'/communications',{timeout:45000,waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'Internal Communications',exact:true}).waitFor();
   const earlier=page.getByRole('button',{name:/Earlier row/});
   const current=page.getByRole('button',{name:/Current row/});
   const back=page.getByRole('button',{name:/Back to list/});
   const ensureList=async()=>{if(await back.isVisible())await back.click();};
   const currentTitle=page.getByRole('heading',{name:'Current detail',exact:true});
   const oldTitle=page.getByRole('heading',{name:'Earlier detail',exact:true});
   const draft=page.getByRole('textbox',{name:'Reply to thread',exact:true});
   const links=page.getByRole('combobox',{name:'Scoped record links (never copies confidential text)',exact:true});
   const removeCase=page.getByRole('button',{name:'Remove link: Fixture case 41',exact:true});
   const removeDoc=page.getByRole('button',{name:'Remove link: Fixture document 42',exact:true});
   await earlier.waitFor();
   await earlier.click();
   await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error('older thread request did not start')),5000))]);
   await current.click();await currentTitle.waitFor();
   await draft.fill('Only for current thread');
   await links.selectOption('one-case');
   await removeCase.waitFor();
   const oldResponse=page.waitForResponse(r=>r.url().endsWith('/communications/threads/earlier'),{timeout:3000});
   released=true;releaseSlow();await oldResponse;
   const stale=await oldTitle.waitFor({timeout:1700}).then(()=>true).catch((err)=>{
     if(err.name!=='TimeoutError')throw err;
     return false;
   });
   assert.equal(stale,false,'The late response must not replace the selected thread');
   await currentTitle.waitFor();assert.equal(await draft.inputValue(),'Only for current thread');
   await page.setViewportSize({width,height:844});
   await ensureList();
   await earlier.click();await oldTitle.waitFor();assert.equal(await draft.inputValue(),'');
   assert.equal(await removeCase.count(),0);
   await draft.fill('Only for earlier thread');
   const attachmentSearch = page.getByRole('searchbox',{name:'Search recent available records',exact:true});
   await attachmentSearch.fill('42 fíxture document');
   assert.deepEqual(await links.locator('option').evaluateAll(options => options.map(option => option.value)),['','one-doc']);
   await links.selectOption('one-doc');
   await removeDoc.waitFor();
   await ensureList();
   await current.click();await currentTitle.waitFor();assert.equal(await draft.inputValue(),'Only for current thread');
   assert.equal(await removeDoc.count(),0);
   assert.equal(await attachmentSearch.inputValue(),'','Another reply does not reuse this search');
   await removeCase.focus();
   await page.keyboard.press('Enter');
   await removeCase.waitFor({state:'hidden'});
   assert(await links.evaluate(el=>document.activeElement===el),'After removal the link selector regains focus');
   await ensureList();
   await earlier.click();await oldTitle.waitFor();assert.equal(await draft.inputValue(),'Only for earlier thread');
   await removeDoc.waitFor();
   currentStatus=503;
   await ensureList();
   await current.click();
   await page.getByRole('alert').getByText('The conversation could not be loaded.',{exact:true}).waitFor();
   assert.equal(await draft.count(),0);
   assert.equal(await oldTitle.count(),0);
   await back.waitFor({state:'visible'});
   const retry=page.getByRole('button',{name:'Try again',exact:true});
   const beforeRetry=detailReads.length;
   currentStatus=200;
   await retry.click();
   await currentTitle.waitFor();
   assert.deepEqual(detailReads.slice(beforeRetry),['current']);
   assert.equal(await draft.inputValue(),'Only for current thread');
   await page.waitForFunction(()=>document.activeElement?.textContent==='Current detail');
   assert.equal(await removeDoc.count(),0);
   currentStatus=403;
   await ensureList();
   await current.click();
   await page.getByRole('alert').getByText('This conversation is unavailable.',{exact:true}).waitFor();
   assert.equal(await retry.count(),0);
   assert.equal(await draft.count(),0);
   await ensureList();
   await page.getByRole('button',{name:'New message',exact:true}).click();
   await page.getByRole('heading',{name:'Compose internal message',exact:true}).waitFor();
   const composeBody = page.getByRole('textbox',{name:'Message body',exact:true});
   await composeBody.fill('Synthetic unsent text');
   await attachmentSearch.fill('missing');
   await page.getByRole('status').getByText('No other recent record matches the search.',{exact:true}).waitFor();
   assert.deepEqual(await links.locator('option').evaluateAll(options => options.map(option => option.value)),['']);
   await attachmentSearch.fill('41 case');
   await links.selectOption('one-case');
   assert.equal(await composeBody.inputValue(),'Synthetic unsent text');
   await removeCase.focus();
   await page.keyboard.press('Enter');
   await removeCase.waitFor({state:'hidden'});
   assert(await links.evaluate(el=>document.activeElement===el),'Removing a new-message link restores its own selector focus');
   const filter=page.getByRole('searchbox',{name:'Search messages…',exact:true});
   const drafts=page.getByRole('tab',{name:'Drafts',exact:true});
   const inbox=page.getByRole('tab',{name:/^Inbox/});
   const empty=page.getByText('No messages in this folder.',{exact:true});
   await ensureList();
   await filter.fill('hold');
   await Promise.race([startedFolder,new Promise((_,reject)=>setTimeout(()=>reject(new Error('older folder request did not start')),5000))]);
   assert.equal(await earlier.count(),0,'The new search must not present rows from the old query');
   folderStatus=503;
   await drafts.click();
   await page.getByRole('alert').getByText('The folder could not be loaded.',{exact:true}).waitFor();
   assert.equal(await empty.count(),0);
   assert.equal(await current.count(),0);
   const releasedFolder=page.waitForResponse(r=>new URL(r.url()).searchParams.get('folder')==='INBOX' && new URL(r.url()).searchParams.get('q')==='hold');
   releaseFolder();
   await releasedFolder;
   assert.equal(await page.getByRole('button',{name:/Obsolete inbox row/}).count(),0);
   folderStatus=200;
   await page.getByRole('button',{name:'Retry folder',exact:true}).click();
   await page.getByRole('button',{name:/Draft row for hold/}).waitFor();
   assert.equal(await filter.inputValue(),'hold');
   assert.deepEqual(folderReads.at(-1),['DRAFTS','hold','1']);
   const firstDraft=page.getByRole('button',{name:/Draft row for hold/});
   const otherDraft=page.getByRole('button',{name:/Other draft row/});
   const editDraft=page.getByRole('button',{name:'Edit draft',exact:true});
   const subjectField=page.getByRole('textbox',{name:'Subject',exact:true});
   const bodyField=page.getByRole('textbox',{name:'Message body',exact:true});
   await firstDraft.click();
   await editDraft.click();
   await subjectField.fill('Only the first revised subject');
   await bodyField.fill('First draft, not yet saved');
   await ensureList();
   await otherDraft.click();
   await editDraft.click();
   assert.equal(await subjectField.inputValue(),'Saved draft-second');
   assert.equal(await bodyField.inputValue(),'Fixture content');
   await bodyField.fill('Second draft, not yet saved');
   await inbox.click();
   await filter.fill('');
   await current.click();
   await page.getByRole('alert').getByText('This conversation is unavailable.',{exact:true}).waitFor();
   await drafts.click();
   await filter.fill('hold');
   await firstDraft.click();
   await page.getByRole('button',{name:'Save changes',exact:true}).waitFor();
   assert.equal(await subjectField.inputValue(),'Only the first revised subject');
   assert.equal(await bodyField.inputValue(),'First draft, not yet saved');
   await page.getByRole('button',{name:'Cancel',exact:true}).click();
   await editDraft.click();
   assert.equal(await subjectField.inputValue(),'Saved draft');
   assert.equal(await bodyField.inputValue(),'Fixture content');
   await ensureList();
   await otherDraft.click();
   await page.getByRole('button',{name:'Save changes',exact:true}).waitFor();
   assert.equal(await bodyField.inputValue(),'Second draft, not yet saved');
   console.log('Unsaved edits to saved drafts survive folder and thread switches independently; Cancel resets only that draft.');
   await ensureList();
   await filter.fill('none');
   await empty.waitFor();
   folderStatus=403;
   await filter.fill('denied');
   await page.getByRole('alert').getByText('This folder is unavailable.',{exact:true}).waitFor();
   assert.equal(await empty.count(),0);
   assert.equal(await page.getByRole('button',{name:'Retry folder',exact:true}).count(),0);
   await inbox.click();
   await earlier.waitFor();
   await page.getByRole('button',{name:'New message',exact:true}).click();
   const compose=page.getByRole('textbox',{name:'Message body',exact:true});
   await compose.fill('Unsent text must survive folder recovery');
   await ensureList();
   await filter.fill('paged');
   await page.getByText('Page 1 of 2 (21)',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Next',exact:true}).click();
   await page.getByRole('alert').getByText('The folder could not be loaded.',{exact:true}).waitFor();
   assert.equal(await empty.count(),0,'An outage does not prove that the page disappeared');
   assert.deepEqual(folderReads.at(-1),['INBOX','paged','2']);
   pageTwoStatus=200;
   const beforePageRetry=folderReads.length;
   await page.getByRole('button',{name:'Retry folder',exact:true}).click();
   await page.getByRole('button',{name:/Remaining search result 1\b/}).waitFor();
   assert.deepEqual(folderReads.slice(beforePageRetry),[['INBOX','paged','2'],['INBOX','paged','1']]);
   assert.equal(await filter.inputValue(),'paged');
   await page.getByRole('button',{name:'New message',exact:true}).click();
   assert.equal(await compose.inputValue(),'Unsent text must survive folder recovery');
   await ensureList();
   assert.equal(await empty.count(),0);
   assert.deepEqual(errors,[]);
   console.log('Communications folders: late results cannot replace another folder; retry preserves the folder and search.');
   console.log('Communications browser regression passed: late details ignored and unsent replies and links stay in their own thread; keyboard removal restores focus.');
  } finally {releaseSlow();releaseFolder();await context.close();}
}
