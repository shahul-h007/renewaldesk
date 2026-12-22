// Local-only HTTP fixture. Exercise real Next middleware, session cookies and page navigation.
import { checkWelcome } from './welcome-qa.mjs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const origin='http://127.0.0.1:54489';
const app='http://localhost:3013';
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,origin,'Use the local workspace test build');
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'local-fixture-anon');
const user={id:'user-test',email:'owner@example.invalid',user_metadata:{full_name:'Test owner'},app_metadata:{provider:'email'},aud:'authenticated',role:'authenticated'};
const business={id:'shop-test',name:'Fixture Workshop',address:'Test city',phone:'0000000000',currency:'₹',business_type:'AC Service'};
const token=['header','payload','local'].map(s=>Buffer.from(s).toString('base64url')).join('.');
const member={business_id:business.id,user_id:user.id,role:'owner',business};
const tables={
  profiles:[],business_members:[member],businesses:[business],
  customers:[{id:'customer-test',name:'Test Customer',phone:'09847123456',address:'Test city'}],
  assets:[{id:'asset-test',asset_type:'Office AC',customer_id:'customer-test'}],
  service_types:[{id:'type-test',name:'Filter service',interval_unit:'MONTHS',interval_value:6,typical_fee:800,is_active:true}],
  service_schedules:[{id:'schedule-test',customer_id:'customer-test',asset_id:'asset-test',service_name:'Filter service',last_service_date:'2023-01-10',next_due_date:'2023-07-10',interval_unit:'MONTHS',interval_value:6}],
  reminders:[{id:'reminder-test',schedule_id:'schedule-test',status:'NOT_CONTACTED'}],
  message_templates:[{id:'template-test',name:'Service reminder',template_type:'OVERDUE',message_body:'Hi {{customer_name}}, your service is due.'}],
  service_records:[{id:'record-test',customer_id:'customer-test',asset_id:'asset-test',service_name:'Filter service',service_date:'2023-01-10',status:'COMPLETED',fee_charged:1550}],
  business_subscriptions:[],payment_transactions:[]
};
let membershipOffline=false;
let newBusiness=false;
let complimentary=null;
// A second workspace becomes available only after the fixture authorizes this session.
let supervisor=null;
const supervisedShop={...business,id:'supervisor-shop',name:'SmartTag test shop'};
const testLabels=Object.fromEntries(Array.from({length:50},(_,i)=>[
  'RD-ABCD'+String(i+1).padStart(4,'0'),String(i+1).padStart(32,'0')]));
const testLabel=testLabels['RD-ABCD0001'];
let activations=0;
const writes=[];
const server=createServer((req,res)=>{
  res.setHeader('access-control-allow-origin',app);
  res.setHeader('access-control-allow-headers','*');
  res.setHeader('access-control-allow-methods','GET,POST,OPTIONS,HEAD');
  res.setHeader('content-type','application/json');
  const send=(data,status=200)=>{res.statusCode=status;res.end(JSON.stringify(data))};
  if(req.method==='OPTIONS') return send({});
  const {pathname,searchParams}=new URL(req.url,origin);
  if(pathname==='/auth/v1/token'&&req.method==='POST')return send({access_token:token,refresh_token:'test-session',expires_in:3600,token_type:'bearer',user});
  if(req.headers.authorization!=='Bearer '+token)return send({message:'Sign in required'},401);
  if(pathname==='/auth/v1/user')return send(user);
  if(pathname==='/rest/v1/rpc/check_customer_capacity' && req.method==='POST'){
    let body='';
    req.on('data',chunk=>body+=chunk);
    req.on('end',()=>{
      const args=JSON.parse(body);
      if(args.p_business_id!==business.id || args.p_incoming_count!==null){
        writes.push(pathname);return send({},405);
      }
      return send(complimentary?[complimentary]:[]);
    });
    return;
  }
  if(pathname==='/rest/v1/rpc/rd_pack_access')return send(false);
  if(pathname==='/rest/v1/rpc/rd_admin_access')return send(null);
  if(pathname==='/rest/v1/rpc/rd_supervisor_status' && req.method==='POST')return send(supervisor);
  if(pathname==='/rest/v1/rpc/rd_start_supervisor_test' && req.method==='POST' && supervisor){
    let text='';
    req.on('data',chunk=>text+=chunk);
    req.on('end',()=>{
      if(Object.keys(JSON.parse(text||'{}')).length) {writes.push(pathname);return send({},400)}
      activations++;
      supervisor={businessId:supervisedShop.id,active:true,started:true,expires:'2027-12-18T00:00:00Z'};
      return send(supervisor);
    });
    return;
  }
  if(pathname==='/rest/v1/rpc/rd_tag_desk' && req.method==='POST'){
    let body='';
    req.on('data',chunk=>body+=chunk);
    req.on('end',()=>{
      const input=JSON.parse(body);
      if(supervisor?.active && input.b===supervisedShop.id && input.op==='list'){
        return send({invites:[],paid:true,manager:true,welcome:false,contact:{label:'Test shop',phone:'9000000000'},
          testLabels,pack:null,tags:Object.keys(testLabels).map(code=>({state:'unused',code,asset:null})),requests:[]});
      }
      if(input.op!=='list'||input.b!==business.id){writes.push(pathname);return send({},405)}
      return send({invites:[],paid:true,manager:true,welcome:false,contact:{label:'Fixture Workshop',phone:'9000000000'},pack:null,
        tags:[{state:'unused',code:'RD-1234ABCD',asset:null}],requests:[]});
    });
    return;
  }
  if(!['GET','HEAD'].includes(req.method)){writes.push(pathname);return send({},405)}
  const table=pathname.split('/').pop();
  if(table==='business_members' && membershipOffline)return send({message:'Test membership unavailable'},403);
  if(newBusiness && table==='business_members')return send([]);
  let rows=tables[table];
  if(supervisor?.active){
    const inTest=searchParams.get('business_id')==='eq.'+supervisedShop.id;
    if(table==='business_members')rows=[member,{...member,business_id:supervisedShop.id,business:supervisedShop}].filter(r=>!searchParams.has('business_id')||'eq.'+r.business_id===searchParams.get('business_id'));
    if(inTest && table==='business_subscriptions')rows=[{business_id:supervisedShop.id,plan_id:'business_v2_annual',
      is_supervisor_test:true,status:'active',billing_type:'annual_subscription',max_active_customers:1000,
      cancel_at_period_end:true,current_period_end:supervisor.expires,trial_status:'converted'}];
    if(inTest && table==='customers')rows=[{...rows[0],name:'Pilot Customer'}];
  }
  if(!rows)return send({},404);
  if(table==='customers'&&searchParams.get('archived_at')==='not.is.null')rows=[];
  res.setHeader('content-range','*/'+rows.length);
  return send(req.headers.accept?.includes('vnd.pgrst.object')?rows[0]||null:rows);
});
async function navigate(browser,width){
  const p=await browser.newPage({baseURL:app,viewport:{width,height:850},hasTouch:width<900,
    ...(width<900 ? {userAgent:'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36'} : {})});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',err=>{errors.push(err.message);console.log('Page error',err.message.slice(0,160))});
  await p.route('**/*',route=>{
    const u=new URL(route.request().url());
    if([origin,app].includes(u.origin))return route.continue();
    // Let the browser navigate, but never transmit the fixture number or draft.
    if(u.origin==='https://api.whatsapp.com' && u.pathname==='/send' &&
        route.request().isNavigationRequest() && route.request().method()==='GET'){
      return route.fulfill({status:200,contentType:'text/html',body:'<h1>Local WhatsApp destination</h1>'});
    }
    return route.abort();
  });
  const button=name=>p.getByRole('button',{name,exact:true});
  const mobile=width<900;
  const menu=async(route,extra=false)=>{
    if(extra&&mobile)await button('More').click();
    const root=mobile?(extra?'.rd-more':'.rd-dock'):'.rd-rail';
    const link=p.locator(root+' nav a[href="/'+route+'"], '+root+'>a[href="/'+route+'"]');
    if(mobile)await link.tap();
    else await link.click();
    await p.waitForURL(app+'/'+route);
    await p.locator('main:not(:has(.animate-pulse))').waitFor();
    assert.equal(await p.locator('h1').count(),1);
    assert.ok(await p.locator('main').innerText());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' is too wide');
  };
  try{
    if(width===390){
      await p.goto('/t/'+testLabel);
      await p.getByRole('heading',{name:'This is a test sticker'}).waitFor();
      assert.equal(await p.getByRole('link',{name:'Try a sample scan'}).getAttribute('href'),'/demo/smarttags');
      assert.equal(await p.locator('input').count(),0);
    }
    membershipOffline=width===390;
    await p.goto('/supervisor',{waitUntil:'domcontentloaded'});
    assert.equal(new URL(p.url()).pathname,'/login');
    assert.equal(new URL(p.url()).searchParams.get('redirectTo'),'/supervisor');
    await p.goto('/smarttags?asset=asset-test',{waitUntil:'domcontentloaded'});
    assert.equal(new URL(p.url()).pathname,'/login');
    assert.equal(new URL(p.url()).searchParams.get('redirectTo'),'/smarttags?asset=asset-test');
    await p.goto('/dashboard');
    assert.equal(new URL(p.url()).pathname,'/login');
    const anonymousUsage=await p.request.get(app+'/api/billing/usage?businessId='+business.id);
    assert.equal(anonymousUsage.status(),401);
    assert.equal(new URL(p.url()).searchParams.get('redirectTo'),'/dashboard');
    assert.equal(await p.locator('.rd-workspace').count(),0);
    await p.locator('input[type=email]').fill(user.email);
    await p.locator('input[type=password]').fill('local-fixture-only');
    await p.locator('form button[type=submit]').click();
    await p.waitForURL(app+'/dashboard');
    if(membershipOffline){
      await button('Retry sign-in').waitFor();
      assert.equal(await p.locator('.rd-workspace').count(),0);
      membershipOffline=false;
      await button('Retry sign-in').click();
      console.log('Verified membership failure and retry');
    }
    await button('Test Customer').waitFor();
    if(process.env.RD_QA_CAPTURE)await p.screenshot({path:process.env.RD_QA_CAPTURE+'/dashboard-'+width+'.png'});
    const finder=p.getByRole('dialog',{name:'Find a page'});
    if(mobile)await button('Find a page').tap();
    else await p.keyboard.press('Control+k');
    await finder.locator('a[href="/customers"]').waitFor();
    assert.equal(await finder.locator('a[href="/admin"],a[href="/supervisor"],a[href="/smarttags"]').count(),0);
    await finder.getByRole('textbox').fill('nothing matches this');
    await finder.getByRole('status').waitFor();
    await finder.getByRole('textbox').fill('repeat intervals');
    await p.keyboard.press('ArrowDown');
    assert.equal(await finder.locator('a:focus').getAttribute('href'),'/services');
    await p.keyboard.press('Enter');
    await p.waitForURL(app+'/services');
    await button('Find a page').click();
    await finder.locator('a[href="/dashboard"]').waitFor();
    await p.keyboard.press('Escape');
    await finder.waitFor({state:'hidden'});
    await menu('dashboard');
    await button('Test Customer').waitFor();
    const dlg=p.getByRole('dialog');
    const close=async()=>{
      await dlg.getByRole('button',{name:'Close dialog',exact:true}).click();
      await dlg.waitFor({state:'hidden'});
    };
    const open=async(name,heading)=>{
      await button(name).click();
      await dlg.getByText(heading,{exact:true}).first().waitFor();
      await close();
    };
    const queueSearch=p.getByLabel('Search queue');
    await queueSearch.fill('+91 98471 23456');
    await button('Test Customer').waitFor();
    await queueSearch.fill('  Filter service ');
    await button('Test Customer').waitFor();
    await queueSearch.clear();
    await open('Add customer','Add New Customer');
    // Inspect the user-initiated handoff without launching any messaging app.
    await button('WhatsApp').click();
    const draft=dlg.getByLabel('Reminder message');
    assert.equal(await draft.inputValue(),'Hi Test Customer, your service is due.');
    const text='നമസ്കാരം 👋\nService ₹1,200 & 50% + #2?';
    await draft.fill(text);
    const direct=dlg.getByRole('link',{name:'Open WhatsApp',exact:true});
    const chatUrl='https://api.whatsapp.com/send?phone=919847123456&text=';
    async function checkHandoff(from, message) {
      const expected=chatUrl+encodeURIComponent(message);
      assert.equal(await direct.getAttribute('href'),expected);
      assert.equal(await direct.getAttribute('target'),null);
      const alternate=dlg.getByRole('link',{name:mobile?'Try app directly':'Use WhatsApp Web'});
      const prefix=mobile?'whatsapp://send?phone=':'https://web.whatsapp.com/send?phone=';
      assert.equal(await alternate.getAttribute('href'),prefix+'919847123456&text='+encodeURIComponent(message));
      await button('Mark contacted').waitFor();
      if(mobile)await direct.tap();else await direct.click();
      await p.getByRole('heading',{name:'Local WhatsApp destination'}).waitFor();
      assert.equal(p.url(),expected);
      assert.equal(new URL(p.url()).searchParams.get('text'),message);
      assert.equal(p.context().pages().length,1);
      await p.goBack();
      await p.waitForURL(app+from);
      await p.locator('main:not(:has(.animate-pulse))').waitFor();
      if(await dlg.isVisible())await close();
      assert.deepEqual(writes,[]);
      console.log('Passed same-tab WhatsApp navigation and return',from,width);
    }
    await checkHandoff('/dashboard',text);
    await button('More actions').click();
    await p.getByRole('button',{name:width<1280?'Mark Completed & Set Next Due Date':'Completed',exact:true}).click();
    await dlg.getByText('Mark Service Completed').waitFor();
    await close();
    await p.locator('.rd-stats').getByRole('button',{name:/Completed/}).click();
    await p.locator('.rd-history-line').getByText('₹1,550',{exact:true}).waitFor();
    await button('Test Customer').click();
    await dlg.getByRole('button',{name:'Edit',exact:true}).click();
    await dlg.locator('input').first().waitFor();
    await close();
    await p.locator('.rd-history-total a').click();
    await p.waitForURL(app+'/results');
    await button('This Month').click();
    await button('All Time').click();
    assert.match(await p.locator('main').innerText(),/1,550/);
    await menu('customers');
    const directory=p.getByLabel('Search customers',{exact:true});
    await directory.fill('No match');
    await button('Clear search').click();
    assert.equal(await directory.inputValue(),'');
    await directory.fill('+91 98471 23456');
    await p.getByText('Test Customer',{exact:true}).filter({visible:true}).first().waitFor();
    await directory.clear();
    if(width<1280)await button('WhatsApp').click();
    else await p.getByTitle('WhatsApp Customer',{exact:true}).click();
    await checkHandoff('/customers','Hi Test Customer, your service is due.');
    await button('More customer options').click();
    await button('View / Edit Details').click();
    await dlg.getByRole('button',{name:'Edit',exact:true}).waitFor();
    await close();
    await button('Add customer').click();
    await dlg.getByText('Add New Customer',{exact:true}).waitFor();
    const save=dlg.getByRole('button',{name:'Save customer'});
    const customer=dlg.locator('input[name=customerName]');
    const phone=dlg.locator('input[name=phone]');
    const due=dlg.locator('input[name=nextDue]');
    const last=dlg.locator('input[name=lastService]');
    await customer.fill('Sample Customer');
    await phone.fill('123');
    await phone.blur();
    await dlg.getByRole('alert').waitFor();
    assert.ok(await save.isDisabled());
    await phone.fill('+91 98471 23456');
    await dlg.getByText(/already uses this number/).waitFor();
    await phone.fill('9000000000');
    await last.fill('2026-01-31');
    assert.equal(await due.inputValue(),'2026-07-31');
    await dlg.locator('select[name=interval]').selectOption({label:'3 months'});
    assert.equal(await due.inputValue(),'2026-04-30');
    await due.fill('2026-05-02');
    await button('Use calculated date').click();
    assert.equal(await due.inputValue(),'2026-04-30');
    assert.ok(await save.isEnabled());
    await p.evaluate(()=>document.fonts.ready);
    if(process.env.RD_QA_CAPTURE)await p.screenshot({path:process.env.RD_QA_CAPTURE+'/customer-'+width+'.png'});
    const more=dlg.getByRole('button',{name:/Address, equipment/});
    await more.click();
    await dlg.getByLabel('Landmark').fill('Test landmark');
    const fee=dlg.getByLabel(/Standard fee/);
    await fee.scrollIntoViewIfNeeded();
    assert.equal(await fee.isEditable(),false);
    assert.equal(await save.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),true);
    assert.ok(await dlg.locator('form').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await more.click();
    await more.click();
    assert.equal(await dlg.getByLabel('Landmark').inputValue(),'Test landmark');
    if(width===390){
      // Intercept only this synthetic save, including the capacity check. No database is changed.
      const created={};
      const match=origin+'/rest/v1/**';
      const capture=async route=>{
        const req=route.request();
        if(req.method()!=='POST')return route.fallback();
        const table=new URL(req.url()).pathname.split('/').pop();
        if(table==='check_customer_capacity')return route.fulfill({json:[{allowed:true,plan_id:'free_trial'}]});
        if(!['customers','assets','service_schedules','reminders','activities'].includes(table))return route.fallback();
        created[table]=req.postDataJSON();
        return route.fulfill({json:{...created[table],id:'new-'+table}});
      };
      await p.route(match,capture);
      await save.click();
      await dlg.waitFor({state:'hidden'});
      await p.unroute(match,capture);
      assert.equal(created.customers.landmark,'Test landmark');
      assert.equal(created.service_schedules.interval_value,3);
      assert.equal(created.service_schedules.next_due_date,'2026-04-30');
      assert.equal(created.reminders.due_date,'2026-04-30');
    }else await close();
    await button('Add customer').click();
    assert.equal(await customer.inputValue(),'');
    await close();
    console.log('Passed customer form, phone, interval, due date override, optional fields and footer',width);
    await p.locator('.rd-actions a[href="/import"]').click();
    await p.waitForURL(app+'/import');
    await button('Download blank CSV template').waitFor();
    const previewRows=['Customer Name,Mobile,Appliance Model,Last Service,Next Due Date,Fee',
      ...Array.from({length:5},(_,i)=>`Test customer ${i+1},900000000${i},Test AC,2026-09-01,2027-03-01,600`),
    ];
    await p.locator('input[type="file"]').setInputFiles({
      name:'offline-fixture.csv',mimeType:'text/csv',buffer:Buffer.from(previewRows.join('\n')),
    });
    await p.getByText('Match Columns to RenewalDesk').waitFor();
    await button('Review Records (5)').click();
    await button('Review Records (5)').waitFor({state:'hidden'});
    for(const route of ['services','templates','import','billing']){
      await menu('settings');
      await p.locator('.rd-settings-links a[href="/'+route+'"]').click();
      await p.waitForURL(app+'/'+route);
      if(route==='services'){
        await button('Add service').click();
        await p.getByText('Add New Service Type').waitFor();
        await button('Cancel').click();
      }
      if(route==='templates'){
        await open(width<640?'New':'New Template','Create New Message Template');
      }
      if(route==='billing'){
        await button('Start 14-Day Free Trial').waitFor();
        await p.getByRole('link',{name:'Compare plans'}).click();
        await p.waitForURL(app+'/billing#plans');
        const plans=p.locator('#plans');
        assert.equal(await plans.getByRole('radio').count(),6);
        await plans.getByRole('radio',{name:/Founding Lifetime/}).check();
        await plans.getByRole('heading',{name:'Founding Lifetime'}).waitFor();
        assert.match(await plans.locator('[aria-live]').innerText(),/₹599 one time/);
        const soon=p.getByRole('region',{name:'Coming soon'});
        assert.match(await soon.innerText(),/₹149/);
        assert.match(await soon.innerText(),/₹299/);
        assert.equal(await soon.locator('button,a,input').count(),0);
        assert.equal(await p.locator('a[href="/pricing"]').count(),0);
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      if(route==='import')await p.locator('input[type=file]').waitFor({state:'attached'});
    }
    if(width===390){
      for(const [id,period,name,remaining] of [
        ['business_v2_annual','annual','Business annual',999],
        ['business_v2_monthly','monthly','Business monthly',999],
        ['business_v2_annual','annual','Business annual',0],
      ]){
        const end=remaining?'2032-12-18T00:00:00Z':'2020-01-01T00:00:00Z';
        tables.business_subscriptions=[{business_id:business.id,plan_id:id,status:'active',trial_status:'converted',
          billing_type:period+'_subscription',max_active_customers:1000,current_period_end:end}];
        const res=await p.request.get(app+'/api/billing/usage?businessId='+business.id);
        assert.ok(res.ok());
        const {usage}=await res.json();
        assert.equal(usage.planName,name);
        assert.equal(usage.isTrial,false);
        assert.equal(usage.status,remaining?'active':'expired');
        assert.equal(usage.remainingCapacity,remaining);
      }
      tables.business_subscriptions=[];
      complimentary={plan_id:'complimentary_250',max_capacity:250,trial_expires_at:'2032-01-01T00:00:00Z'};
      const grantUsage=await p.request.get(app+'/api/billing/usage?businessId='+business.id);
      assert.ok(grantUsage.ok());
      const grant=await grantUsage.json();
      assert.equal(grant.subscription,null);
      assert.equal(grant.usage.planId,'complimentary_250');
      assert.equal(grant.usage.remainingCapacity,249);
      assert.equal(grant.usage.currentPeriodEnd,complimentary.trial_expires_at);
      assert.equal(grant.usage.isTrial,false);
      assert.equal(grant.trial.canStartTrial,false);
      complimentary=null;
      console.log('Verified complimentary, monthly and annual Business usage, including expiry.');
    }
    for(const route of ['services','templates','import','billing'])await menu(route,true);
    assert.equal(await p.locator('a[href="/smarttags"]').count(),0);
    await p.goto('/smarttags');
    await p.getByText('This workspace does not have access to the private SmartTag pilot.').waitFor();
    assert.equal(await p.getByText('Tag inventory').count(),0);
    await menu('dashboard');
    await p.getByRole('button',{name:'Start tutorial',exact:true}).first().click();
    await dlg.getByRole('link',{name:/Open Customers/}).click();
    await p.waitForURL(app+'/customers');
    await dlg.waitFor({state:'hidden'});
    await p.goto('/');
    const nav=p.getByRole('navigation',{name:'Main navigation'});
    const toggle=button('Open menu');
    await p.getByRole('link',{name:'Open dashboard',exact:true}).waitFor();
    if(await toggle.isVisible())await toggle.click();
    await nav.getByRole('link',{name:'Services',exact:true}).click();
    await p.waitForURL(app+'/services');
    await p.goto('/');
    await p.getByRole('link',{name:'Open dashboard',exact:true}).click();
    await p.waitForURL(app+'/dashboard');
    await p.goto('/demo/smarttags');
    await button('Upstairs purifier').click();
    await button('Attach sample sticker').click();
    await p.getByRole('heading',{name:'Upstairs purifier'}).waitFor();
    await button('Scan sample sticker').click();
    await button('WhatsApp the shop').click();
    await p.getByText(/WhatsApp preview/).waitFor();
    await button('View service dates').click();
    await p.getByLabel('One-time code').fill('DEMO');
    await button('Check code').click();
    await p.getByText(/Next check · 3 Jul/).waitFor();
    await button('Close private view').click();
    await button('Request service').click();
    assert.equal(await p.locator('input[name="phone"]').count(),0);
    await p.getByRole('combobox',{name:'What do you need?'}).selectOption('Water leak');
    await p.getByRole('checkbox').check();
    await button('Send sample request').click();
    await p.getByText('Asha · Upstairs purifier',{exact:true}).waitFor();
    await button('Confirm sample booking').click();
    await button('Finish visit').click();
    await p.getByText('WhatsApp draft · Unsent').waitFor();
    await button('Start over').click();
    await button('Attach sample sticker').waitFor();
    assert.deepEqual(writes,[]);
    console.log('Passed SmartTag assignment review and isolated service demo',width);
    await p.goto('/demo');
    await p.getByRole('button',{name:'WhatsApp',exact:true}).first().click();
    await button('Simulate sending').waitFor();
    assert.equal(await dlg.getByRole('link').count(),0);
    await close();
    await p.getByRole('link',{name:'Open my dashboard'}).click();
    await p.waitForURL(app+'/dashboard');
    await button('Test Customer').waitFor();
    await p.reload();
    await button('Test Customer').waitFor();
    await menu('results');
    console.log('Passed workspace navigation and actions',width);
    if([320,390,1440].includes(width)){
      assert.equal(await p.locator('a[href="/supervisor"]').count(),0);
      await p.goto('/supervisor',{waitUntil:'domcontentloaded'});
      await p.getByRole('heading',{name:'Supervisor access required'}).waitFor();
      assert.equal(await button('Create test workspace').count(),0);
      supervisor={businessId:null,started:false,active:false,expires:null};
      activations=0;
      await p.goto('/dashboard');
      await button('Test Customer').waitFor();
      await menu('supervisor',true);
      await button('Create test workspace').waitFor();
      if(process.env.RD_QA_CAPTURE && width===390)await p.screenshot({path:process.env.RD_QA_CAPTURE+'/supervisor.png',fullPage:true});
      await button('Create test workspace').click();
      await p.waitForURL(app+'/smarttags');
      await button('Show QR for RD-ABCD0001').waitFor();
      const serial=await p.getByText('RD-ABCD0001',{exact:true}).filter({visible:true}).first().boundingBox();
      const invite=await button('Invite customer').first().boundingBox();
      assert.ok(serial && invite && invite.y >= serial.y + serial.height + 4, 'Leave room below each sticker code');
      assert.equal(await p.locator('a[href*="invalidvalid"]').count(),0);
      await p.getByRole('combobox',{name:'Appliance',exact:true}).selectOption('asset-test');
      await p.getByLabel('Unused sticker code or QR link').fill('bad-code');
      assert.ok(await button('Review assignment').isDisabled());
      assert.equal(activations,1);
      await p.getByLabel('Choose a test sticker').selectOption('RD-ABCD0001');
      assert.equal(await p.getByLabel('Unused sticker code or QR link').inputValue(),'RD-ABCD0001');
      await button('Review assignment').click();
      await button('Confirm assignment').waitFor();
      await button('Cancel').click();
      await button('Show QR for RD-ABCD0001').click();
      assert.equal(await dlg.locator('svg[height="232"]').count(),1);
      assert.equal(await dlg.getByRole('link',{name:'Check inactive page'}).getAttribute('href'),app+'/t/'+testLabel);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await dlg.getByRole('link',{name:'Check inactive page'}).click({trial:true});
      await dlg.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)).then(()=>true));
      const qrBox=await dlg.locator('svg[height="232"]').boundingBox();
      assert.ok(qrBox && qrBox.y>=0 && qrBox.y+qrBox.height<=850,'Test QR must be fully visible');
      if(process.env.RD_QA_CAPTURE && width===390)await p.screenshot({path:process.env.RD_QA_CAPTURE+'/sticker.png'});
      await close();
      await button('Shop & packs').click();
      await p.getByText('50 digital test stickers included').waitFor();
      await button('Requests').click();
      await p.getByText('Open requests',{exact:true}).waitFor();
      assert.equal(await button('Request 50 stickers').count(),0);
      await menu('billing',true);
      await p.getByText('₹0 · No charges or automatic renewal').waitFor();
      assert.equal(await p.getByRole('radio').count(),0);
      assert.equal(await button('Cancel subscription').count(),0);
      if(process.env.RD_QA_CAPTURE && width===390)await p.screenshot({path:process.env.RD_QA_CAPTURE+'/annual.png'});
      await p.getByRole('link',{name:'Switch workspace'}).first().click();
      await button('Open test workspace').waitFor();
      await button('Fixture Workshop').click();
      await p.waitForURL(app+'/dashboard');
      await button('Test Customer').waitFor();
      assert.equal(await p.getByText('Annual test workspace · No charges').count(),0);
      supervisor=null;
      console.log('Passed supervisor activation, private QR, disabled payments and shop switch',width);
    }
    newBusiness=true;
    await p.goto('/onboarding');
    await p.getByRole('heading',{name:'Set up your business'}).waitFor();
    const trial=p.getByRole('checkbox',{name:/14-day free trial/});
    assert.ok(await trial.isChecked());
    await p.getByLabel('Business name').fill('Kochi Aqua Care');
    await p.getByLabel('Business type').selectOption({label:'RO Water Purifier Service'});
    if(width<=830)await p.getByText('Preview suggested services').click();
    await p.getByText('Periodic Filter Replacement',{exact:true}).filter({visible:true}).waitFor();
    await p.evaluate(()=>document.fonts.ready);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(process.env.RD_QA_CAPTURE)await p.screenshot({path:process.env.RD_QA_CAPTURE+'/setup-'+width+'.png',fullPage:true});
    await trial.uncheck();
    assert.equal(await trial.isChecked(),false);
    assert.ok(await button('Create workspace').isEnabled());
    if(width===390||width===1440){
      const startsTrial=width===1440;
      if(startsTrial)await trial.check();
      let trialCalls=0,submitted;
      await p.route(origin+'/rest/v1/rpc/create_business_and_owner',route=>{
        submitted=route.request().postDataJSON();
        newBusiness=false;
        return route.fulfill({json:{id:business.id}});
      });
      await p.route(app+'/api/billing/trial/start',route=>{
        trialCalls++;
        return route.fulfill({json:{success:true}});
      });
      await button('Create workspace').click();
      await p.waitForURL(app+'/dashboard');
      assert.equal(submitted.p_name,'Kochi Aqua Care');
      assert.equal(submitted.p_business_type,'RO Water Purifier Service');
      assert.equal(trialCalls,startsTrial?1:0);
    }
    newBusiness=false;
    console.log('Passed onboarding presets, trial choice and viewport',width);
    assert.deepEqual(errors,[]);
  }catch(e){console.log(p.url(),(await p.locator('body').innerText()).slice(0,350));throw e}
  finally{await p.close()}
}
await new Promise((resolve,reject)=>server.on('error',reject).listen(54489,'127.0.0.1',resolve));
try{
  const browser=await chromium.launch({executablePath:process.env.RD_BROWSER});
  try{await checkWelcome(browser,app,origin);for(const w of [320,390,768,1024,1440])await navigate(browser,w)}
  finally{await browser.close()}
  assert.deepEqual(writes,[]);
}finally{server.close()}
