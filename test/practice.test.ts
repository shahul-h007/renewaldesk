import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {choose,examples,initial,intervals,lessons,nextStep,practiceKey,restore,schedule,validAmount} from '../lib/practice';

test('different users and workspaces never share a practice key',()=>{
  const keys=[practiceKey('u','b'),practiceKey('x','b'),practiceKey('u','a'),practiceKey('u:b','a'),practiceKey('u','b:a')];
  assert.equal(new Set(keys).size,keys.length);
});
test('corrupt or obsolete storage cannot reopen a broken tutorial',()=>{
  for(const value of [null,'{','null','{}','[]',...[
    {step:-1},{step:6},{step:1.5},{example:9},{months:2},{amount:'-1'},{step:5,amount:''},{short:'false'}
  ].map(x=>JSON.stringify({...initial,...x}))]){
    assert.deepEqual(restore(value),initial);
  }
});
test('all sample customers survive pause, reload, finish and restart',()=>{
  for(const [i,item] of examples.entries()){
    let p=choose(i);
    assert.equal(p.amount,String(item.fee));
    assert.equal(p.months,item.months);
    for(let step=0;step<lessons.length;step++){
      assert.equal(p.step,step);
      assert.equal(p.finished,false);
      assert.deepEqual(restore(JSON.stringify({...p,phone:'unexpected field'})),p);
      p=nextStep(p);
    }
    assert.ok(p.finished && p.dismissed);
    assert.equal(choose(i).step,0);
    assert.equal(choose(i).finished,false);
  }
});
test('service dates roll over correctly for each interval',()=>{
  assert.deepEqual(intervals.map(months=>schedule(months)),[
    {due:'2026-07-24',next:'2026-08-24'},
    {due:'2026-09-24',next:'2026-12-24'},
    {due:'2026-12-24',next:'2027-06-24'},
    {due:'2027-06-24',next:'2028-06-24'},
  ]);
});
test('a fee must be a valid positive whole number before recording',()=>{
  for(const amount of ['','0','-12','12345678','2.5','NaN','3e4']){
    assert.equal(validAmount(amount),false);
    assert.equal(nextStep({...choose(1),step:4,amount}).step,4);
  }
  const charged=nextStep({...choose(1),step:4,amount:'2100'});
  assert.equal(charged.step,5);
  assert.equal(restore(JSON.stringify(charged)).amount,'2100');
});
test('practice code has no customer store, messaging, database or route coupling',()=>{
  for(const file of ['components/TutorialContext.tsx','components/TutorialCoach.tsx','lib/practice.ts']){
    const source=readFileSync(file,'utf8');
    assert.doesNotMatch(source,/useRenewalDesk|addCustomer\(|deleteCustomer\(|hardDelete|window\.open\(|fetch\(|supabase\.|wa\.me|router\.push|__rd_tutorial/i);
  }
  for (const name of ['FollowUpRow','AddCustomerModal','CompleteServiceModal','WhatsAppModal']){
    assert.doesNotMatch(readFileSync('components/'+name+'.tsx','utf8'), /advanceTutorial|setPracticeCustomer|useTutorial\(/);
  }
});
