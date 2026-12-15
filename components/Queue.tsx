import { AlertCircle, CalendarDays, Clock, CheckCircle2, Search } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { Input } from './ui/Input';
export type QueueTab = 'OVERDUE'|'TODAY'|'WEEK'|'COMPLETED'|'ALL';
export const queueNames = {OVERDUE:'Overdue',TODAY:'Due today',WEEK:'This week',COMPLETED:'Completed',ALL:'All pending'};

export function QueueStats({active,onChange,counts,amount,currency='₹'}: {
  active:QueueTab; onChange:(tab:QueueTab)=>void; counts:number[];amount:number;currency?:string;
}) {
  return <div className="rd-stats" role="group" aria-label="Filter by service status">
    {(['OVERDUE','TODAY','WEEK','COMPLETED'] as const).map((key,i)=>{
      const Icon = [AlertCircle,Clock,CalendarDays,CheckCircle2][i];
      return <button type="button" key={key} aria-pressed={active===key} onClick={()=>onChange(key)}>
        <span><Icon size={19}/>{queueNames[key]}</span>
        <strong>{counts[i]}</strong>
        <small>{['Past the due date','Due for a visit','Coming up in 7 days',currency+formatINR(amount)+' collected'][i]}</small>
      </button>;
    })}
  </div>;
}

export function QueueHeader({active,count,search,setSearch,all,history=false}:{history?:boolean; active:QueueTab; count:number; search:string;setSearch:(q:string)=>void;all:()=>void}) {
  return <>
    <div className="rd-filter">
      <div><h2 aria-live="polite">{queueNames[active]} <span>{count}</span></h2>
        {active!=='ALL' && <button type="button" onClick={all}>All pending</button>}</div>
      <Input type="search" aria-label="Search queue" placeholder="Name, phone or area" leftIcon={Search} value={search} onChange={e=>setSearch(e.target.value)}/>
    </div>
    {!history && <div className="rd-queue-grid rd-columns" aria-hidden="true">
      <span>Customer</span><span>Service</span><span>Due date</span><span>Fee</span><span>Actions</span>
    </div>}
  </>;
}
