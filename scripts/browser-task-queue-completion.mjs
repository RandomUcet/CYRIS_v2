import assert from 'node:assert/strict';

export async function checkTaskQueueCompletion(browser, base) {
  const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:320,height:780}});
  const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const id='0edc0b10-2a56-45a1-8678-7d93c1e3be34';
  const path='/events/'+event+'/tasks';
  const now=new Date().toISOString();
  const operation={id:event,name:'Ukázková operace',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
  const task={id,eventId:event,taskNumber:'T-042',title:'Ověřit servisní záznam',sourceIdentifier:'CAS-042',assignedUnitName:'Łódź',status:'IN_PROGRESS',priority:'HIGH',createdAt:now,updatedAt:now,availableActions:['complete','block']};
  const other={...task,id:'0edc0b10-2a56-45a1-8678-7d93c1e3be35',taskNumber:'T-043',title:'Založit nový záznam'};
  let finished=false,reconciledReads=0;
  const posts=[];
  const detailGate=Promise.withResolvers();
  const finalRecord=()=>({...task,status:'COMPLETED',availableActions:[],completionNote:'Potvrzeno v záznamu'});
  try {
   await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
   const page=await context.newPage(),errors=[];
   page.setDefaultTimeout(15000);
   page.on('pageerror',err=>errors.push(err.message));
   await context.route(base+'/api/**',async route=>{
    const p=new URL(route.request().url()).pathname, method=route.request().method();
    if(p==='/api'+path+'/'+id+'/complete'&&method==='POST'){
     posts.push(route.request().postDataJSON()); finished=true;
     return route.fulfill({status:503,json:{message:'Synthetic failed response after accepted submission'}});
    }
    if(method!=='GET'){errors.push('Unexpected request: '+method+' '+p);return route.abort();}
    if(p==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Ukázkový účastník'},memberships:[{eventId:event,status:'ACTIVE',permissions:['task.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
    if(p==='/api/events')return route.fulfill({json:[operation]});
    if(p==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
    if(p==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
    if(p.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
    if(/\/(units|memberships)$/.test(p))return route.fulfill({json:[]});
    if(p==='/api'+path) return route.fulfill({json:[finished?finalRecord():task,other]});
    if(p==='/api'+path+'/'+id){
     if(finished){reconciledReads++;await detailGate.promise;}
     return route.fulfill({json:finished?finalRecord():task});
    }
    return route.fulfill({status:404,json:{message:'Not mocked'}});
   });
   await page.goto(base+path+'?q=cas-042+overit+lodz&priority=HIGH',{timeout:55000,waitUntil:'domcontentloaded'});
   const main=page.locator('#workspace-main');
   const results=main.getByRole('list',{name:'Úkoly',exact:true});
   const selected=results.getByRole('link',{name:task.title,exact:true});
   await selected.waitFor();
   assert(await results.getByText('Łódź',{exact:true}).isVisible());
   assert(await results.getByText('Vysoká',{exact:true}).isVisible());
   assert.equal(await results.getByRole('listitem').count(),1);
   await selected.focus();
   await page.keyboard.press('Enter');
   await page.waitForURL(url=>url.origin===base&&url.pathname===path+'/'+id&&
     url.searchParams.get('from')==='task-queue'&&url.searchParams.get('q')==='cas-042 overit lodz'&&
     url.searchParams.get('priority')==='HIGH');
   const finish=main.getByRole('button',{name:'Dokončit',exact:true});
   await finish.click();
   await main.getByRole('textbox',{name:'Výsledek práce (nepovinné)',exact:true}).fill('Testovací poznámka.');
   const confirm=main.getByRole('button',{name:'Potvrdit',exact:true});
   await Promise.all([
     page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname === '/api'+path+'/'+id, { timeout: 12000 }),
     confirm.click(),
   ]);
   await main.getByText('Ověřuji aktuální stav úkolu…',{exact:true}).waitFor();
   assert(await confirm.isDisabled());
   assert.equal(posts.length,1);
   detailGate.resolve();
   await main.getByText('Potvrzeno v záznamu',{exact:true}).waitFor();
   assert.equal(await confirm.count(),0);
   assert.equal(reconciledReads,1);
   await page.goBack();
   await page.waitForURL(url=>url.pathname===path&&url.searchParams.get('q')==='cas-042 overit lodz'&&url.searchParams.get('priority')==='HIGH');
   await selected.waitFor();
   await results.getByText('Dokončeno',{exact:true}).waitFor();
   assert.equal(await results.getByRole('listitem').count(),1);
   assert.deepEqual(posts,[{completionNote:'Testovací poznámka.'}]);
   assert.deepEqual(errors,[]);
   console.log('PASS 320px cs: combined search → exact task by keyboard → accepted action despite 503, one POST → browser Back restores filters and shows completed card.');
  } finally {detailGate.resolve();await context.close();}
}
