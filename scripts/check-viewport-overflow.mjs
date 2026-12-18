// Use an optional signed-in Playwright storage state for protected pages.
// Never registers users, writes customer records or logs browser storage.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const baseURL=process.env.RD_BASE_URL || 'http://localhost:3000';
const storageState=process.env.RD_TEST_STORAGE;
const paths=['/','/demo','/demo/smarttags','/t/inactive','/pricing','/login','/signup','/forgot-password','/terms','/privacy'];
const workspace=['/dashboard','/customers','/results','/services','/templates','/settings','/billing','/import','/smarttags'];
const browser=await chromium.launch({executablePath:process.env.RD_BROWSER});
const failures=[];
try{
  // The full price list and the intended sign-in destination must arrive before hydration.
  const firstPaint=await browser.newPage({baseURL,javaScriptEnabled:false,viewport:{width:390,height:844}});
  for(const [query,period] of [['','monthly'],['?plan=business_v2_annual','annual'],['?plan=starter','monthly']]){
    const response=await firstPaint.goto('/pricing'+query);
    assert.ok(response?.ok());
    const prices=await firstPaint.locator('#plans').innerText({timeout:5000});
    for(const price of ['₹299','₹2,990','₹499'])assert.ok(prices.includes(price),'Missing price '+price);
    const id='business_v2_'+period;
    assert.equal(await firstPaint.locator('#plans input:checked').getAttribute('value'),id);
    const href=await firstPaint.locator('#plans a[href^="/login"]').getAttribute('href');
    assert.equal(new URL(href,baseURL).searchParams.get('redirectTo'),'/billing?plan='+id+'#plans');
  }
  await firstPaint.close();
  console.log('Verified pricing and plan selection before JavaScript loads');
  for(const [width,height] of [[320,640],[360,800],[390,844],[768,1024],[1024,768],[1440,900]]){
    for(const signedIn of (storageState?[false,true]:[false])){
      const page=await browser.newPage({baseURL,viewport:{width,height},storageState:signedIn?storageState:undefined});
      page.on('pageerror', err=>failures.push([width,new URL(page.url()).pathname,err.message]));
      for(const route of (signedIn?workspace:paths)){
        const res=await page.goto(route,{waitUntil:'domcontentloaded'});
        assert.ok(res?.ok() && new URL(page.url()).pathname===route,route+' did not open');
        await page.locator('h1,h2').first().waitFor({state:'attached'});
        await page.evaluate(()=>document.fonts.ready.then(()=>true));
        const errors=await page.evaluate(()=>{
          const el=document.documentElement;
          const issues=el.scrollWidth>el.clientWidth+1?['Horizontal page overflow']:[];
          for(const elem of document.querySelectorAll('main button,main input,nav a,.rd-heading,.rd-queue-grid,.rd-actions')){
            const box=elem.getBoundingClientRect();
            if(!box.width || !box.height) continue;
            if(box.right>el.clientWidth+1 || box.left< -1){
              if(!elem.closest('.overflow-x-auto')) issues.push(elem.tagName+' outside viewport');
            }
          }
          return issues;
        });
        if(errors.length) failures.push([width,route,...errors]);
        if(route==='/pricing'){
          const plans=page.locator('#plans');
          for(const interval of ['annual','monthly']){
            await plans.locator('input[value="business_v2_'+interval+'"]').check();
            await plans.getByRole('heading',{name:'Business '+interval}).waitFor({timeout:5000});
            const href=await plans.locator('a[href^="/login"]').getAttribute('href');
            assert.equal(new URL(href,baseURL).searchParams.get('redirectTo'),'/billing?plan=business_v2_'+interval+'#plans');
          }
        }
      }
      console.log('Checked',width,height,signedIn?'workspace':'public pages');
      await page.close();
    }
  }
}finally{await browser.close()}
if(!storageState)console.log('Protected pages skipped. Set RD_TEST_STORAGE to check a test account.');
assert.deepEqual(failures,[]);
