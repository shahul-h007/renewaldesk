'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { ArrowLeft, Check, GraduationCap, RotateCcw, X } from 'lucide-react';
import { useTutorial } from './TutorialContext';
import { choose, examples, intervals, lessons, nextStep, schedule, validAmount } from '@/lib/practice';
import { formatINR } from '@/lib/format';

const dateLabel = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB',
  {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'});

export function GuideButton() {
  const { state, available, start } = useTutorial();
  return <button type="button" className="rd-guide-link" disabled={!available} onClick={() => start()}>
    <GraduationCap size={19}/>{state.finished ? 'Replay tutorial' : state.started ? 'Resume tutorial' : 'Start tutorial'}
  </button>;
}

export function GuideInvite({ permanent=false }: { permanent?: boolean }) {
  const {state, available, update, start} = useTutorial();
  if (!available || (!permanent && (state.dismissed || state.finished))) return null;
  return <aside className="rd-invite" aria-label="Optional tutorial">
    <Image src="/desk/desk0.webp" width={98} height={80} alt="" unoptimized/>
    <div>
      <h2>{state.finished ? 'Tutorial complete' : state.started ? 'Pick up where you left off' : 'Try a service follow-up'}</h2>
      <p>{state.started && !state.finished ? 'Step '+(state.step+1)+' of '+lessons.length+' · '+lessons[state.step][0] : 'Practice with a sample customer. No messages or account changes.'}</p>
    </div>
    <GuideButton/>
    {permanent && state.started && !state.finished && <button className="rd-quiet" onClick={()=>start(true)}>Restart</button>}
    {!permanent && <button type="button" className="rd-icon" onClick={() => update({...state,dismissed:true})} aria-label="Dismiss tutorial suggestion"><X size={18}/></button>}
  </aside>;
}

export function TutorialCoach() {
  const { open } = useTutorial();
  return open ? <PracticeDialog/> : null;
}

function PracticeDialog() {
  const { state, update, close, persistent } = useTutorial();
  const {step, example, months, amount, short} = state;
  const {user} = useAuth();
  const [page, destination] = [
    ['Customers','/customers'], ['Services','/services'], ['Templates','/templates'],
    ['Today','/dashboard'], ['Today','/dashboard'], ['Results','/results']
  ][step];
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [reply, setReply] = useState('');
  const item = examples[example];
  const dates = schedule(months);
  const due = dateLabel(dates.due);
  const [title,description] = lessons[step];
  const labels = ['Use this customer','Preview reminder','Simulate sending','Mark as booked','Record completion','Finish tutorial'];

  useEffect(() => {
    const el = dialog.current!;
    const trigger = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
  }, []);
  useEffect(() => {
    heading.current?.focus({preventScroll:true});
    heading.current?.parentElement?.scrollTo(0,0);
    setReply('');
  }, [step]);

  function advance() {
    const next = nextStep(state);
    update(next);
    if (next.finished) close();
  }

  return <dialog className="rd-guide" ref={dialog} aria-labelledby="guide-heading" aria-describedby="guide-summary"
    onCancel={e=>{e.preventDefault(); close();}}
    onClick={e=>{if (e.target===e.currentTarget) close();}}>
    <div className="rd-guide-panel">
      <header>
        <div><GraduationCap size={21}/> Practice · {step+1} of {lessons.length}</div>
        <button type="button" onClick={close} className="rd-icon" aria-label="Close tutorial"><X size={21}/></button>
      </header>
      <progress value={step+1} max={lessons.length} aria-label="Tutorial progress"/>
      <div className="rd-guide-body">
        <h2 ref={heading} id="guide-heading" tabIndex={-1}>{title}</h2>
        <p id="guide-summary">{description}</p>
        {step===0 ? <div className="rd-choices" role="group" aria-label="Sample customer">
          {examples.map((entry,i)=><button type="button" key={entry.name} aria-pressed={example===i} onClick={()=>update(choose(i))}>
            <Image src={'/desk/item'+i+'.webp'} width={76} height={76} unoptimized alt=""/>
            <b>{entry.customer}</b><span>{entry.name}</span>
            {example===i && <Check size={17}/>}
          </button>)}
        </div> : <div className="rd-sample">
          <Image src={'/desk/item'+example+'.webp'} width={60} height={60} unoptimized alt=""/>
          <div><b>{item.customer}</b><span>{item.job} · {months} months</span></div>
        </div>}
        {step===1 && <>
          <div className="rd-switch" role="group" aria-label="Service interval">
            {intervals.map(m=><button key={m} aria-pressed={months===m} onClick={()=>update({...state,months:m})}>{m} mo</button>)}
          </div>
          <div className="rd-outcome" aria-live="polite">Due on <strong>{due}</strong></div>
        </>}
        {step===2 && <>
          <div className="rd-switch" role="group" aria-label="Reminder template">
            {[false,true].map(value=><button key={String(value)} aria-pressed={short===value} onClick={()=>update({...state,short:value})}>{value?'Short':'Friendly'}</button>)}
          </div>
          <p className="rd-bubble" aria-live="polite">{short
            ? 'Hi '+item.customer+', your '+item.job+' is due on '+due+'. Shall we book it?'
            : 'Hello '+item.customer+'! It’s time for your '+item.job+'. Can we arrange a visit for '+due+'? Let us know what time works for you.'}</p>
        </>}
        {step===3 && <>
          <p className="rd-bubble">“Yes, please book me in for {due}.”</p>
          <div className="rd-switch" role="group" aria-label="Response status">
            {['No response','Booked'].map(value=><button key={value} aria-pressed={reply===value} onClick={()=>setReply(value)}>{value}</button>)}
          </div>
          <p role="status">{reply==='No response' ? 'Use this when a customer has not replied. This customer confirmed a visit, so choose Booked.' : reply ? 'Correct. Record revenue only after completing the visit.' : 'Choose a status above.'}</p>
        </>}
        {step===4 && <label className="rd-amount">Amount collected (₹)
          <input value={amount} inputMode="numeric" autoComplete="off" maxLength={7} aria-invalid={!validAmount(amount)}
            onChange={e=>{if (/^\d{0,7}$/.test(e.target.value)) update({...state,amount:e.target.value})}}/>
          {!validAmount(amount) && <span role="alert">Enter a whole amount above ₹0.</span>}
        </label>}
        {step===5 && <div className="rd-recap">
          <div>Sample revenue <strong>₹{formatINR(Number(amount))}</strong></div>
          <div>Visit completed <strong>{due}</strong></div>
          <div>Next service <strong>{dateLabel(dates.next)}</strong></div>
          <p>To start tracking your own visits, <Link href="/customers" prefetch={false} onClick={advance}>open Customers</Link> or <Link href="/import" prefetch={false} onClick={advance}>import a CSV</Link>.</p>
        </div>}
        {user && <Link className="rd-practice-link" href={destination} prefetch={false}
          onClick={step===5 ? advance : close}>Open {page} in my workspace →</Link>}
      </div>
      <footer>
        <small>Sample only · No messages sent · {persistent?'Progress saved here':'Session only'}</small>
        <div>
          <button type="button" className="rd-quiet" onClick={()=>step===0?close():update({...state,step:step-1})}>{step>0 && <ArrowLeft size={17}/>}{step===0?'Exit':'Back'}</button>
          <button className="rd-cta" type="button" onClick={advance} disabled={(step===3 && reply!=='Booked') || (step===4 && !validAmount(amount))}>{labels[step]}</button>
        </div>
        <div>
          {step>0 && <button className="rd-quiet" type="button" onClick={()=>update(choose(0))}><RotateCcw size={14}/>Restart</button>}
          {step>0 && <button type="button" className="rd-quiet" onClick={close}>{persistent?'Save & exit':'Exit tutorial'}</button>}
        </div>
      </footer>
    </div>
  </dialog>;
}
