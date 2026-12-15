// Run against a running Next instance. Uses an isolated public demo context only.
import { chromium, Page } from 'playwright-core';
import assert from 'node:assert/strict';
const baseURL = process.env.RD_BASE_URL || 'http://localhost:3000';
async function tour(page:Page) {
  const errors:string[]=[];
  page.on('pageerror', err=>errors.push(err.message));
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog');
  const click=async(name:string)=>button(name).click();
  const checkStep=async(title:string)=>{
    await dialog.getByRole('heading',{name:title,exact:true}).waitFor();
    const fit=await dialog.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.top>=-1 && rect.bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1;
    });
    assert.ok(fit,title+' should fit');
  };
  await page.goto('/demo');
  await page.locator('.rd-guide-link:enabled').waitFor();
  await page.locator('.rd-queue').getByRole('button', {name:'WhatsApp',exact:true}).first().waitFor();
  const before=await page.locator('.rd-stats').innerText();
  const writes:string[]=[];
  page.on('request',req=>{
    if (/wa\.me|whatsapp\.com/.test(req.url()) ||
        (req.method()!=='GET' && /\/api\/|\/rest\/v1\//.test(req.url()))) writes.push(req.url().split('?')[0]);
  });
  await click('Start tutorial');
  await checkStep('Choose a customer');
  await click('Priya Water purifiers');
  await click('Use this customer');
  await checkStep('Set a reminder');
  await click('6 mo');
  await click('Preview reminder');
  await checkStep('Prepare a message');
  await click('Short');
  await click('Save & exit');
  await page.reload();
  await click('Resume tutorial');
  await checkStep('Prepare a message');
  assert.match(await dialog.innerText(),/Hi Priya.*24 December 2026/);
  await click('Back');
  await checkStep('Set a reminder');
  await click('Preview reminder');
  await click('Simulate sending');
  await checkStep('Record the reply');
  await click('No response');
  assert.ok(await button('Mark as booked').isDisabled());
  await click('Booked');
  await click('Mark as booked');
  await checkStep('Complete the job');
  await dialog.getByRole('textbox').fill('');
  assert.ok(await button('Record completion').isDisabled());
  await dialog.getByRole('textbox').fill('2100');
  await click('Record completion');
  await checkStep('Your next visit is ready');
  assert.match(await dialog.innerText(),/₹2,100/);
  assert.match(await dialog.innerText(),/24 June 2027/);
  await click('Finish tutorial');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await page.locator('.rd-stats').innerText(),before);
  await click('Replay tutorial');
  await checkStep('Choose a customer');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
}
async function run(){
  const browser=await chromium.launch({executablePath:process.env.RD_BROWSER});
  try{
    for(const [width,height] of [[320,640],[390,844],[768,1024],[1440,900]]){
      const page=await browser.newPage({baseURL,viewport:{width,height}});
      await tour(page);
      console.log('Passed tutorial',width,height);
      await page.close();
    }
  }finally{await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1});
