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
      }
      console.log('Checked',width,height,signedIn?'workspace':'public pages');
      await page.close();
    }
  }
}finally{await browser.close()}
if(!storageState)console.log('Protected pages skipped. Set RD_TEST_STORAGE to check a test account.');
assert.deepEqual(failures,[]);
