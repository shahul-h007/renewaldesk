'use client';
import { useState, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { AddCustomerModal } from './AddCustomerModal';
import { Plus, Search } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { GuideButton } from './TutorialCoach';

export function TopHeader({ title, subtitle, headerActions, findPage }: { findPage:()=>void; title:string; subtitle?:string; headerActions?:ReactNode }) {
  const path = usePathname().replace(/\/$/, '') || '/';
  const [adding,setAdding] = useState(false);
  const canAdd = ['/dashboard','/customers'].includes(path);
  return <>
    <div className="rd-phone-head"><BrandLogo variant="mark" size="md" href="/dashboard" priority/>
      <button className="rd-icon" aria-label="Find a page" onClick={findPage} aria-haspopup="dialog"><Search size={20}/></button>
      <GuideButton/></div>
    <header className="rd-heading">
      <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      {(headerActions || canAdd) && <div className="rd-actions">
        {headerActions}
        {canAdd && <button className="rd-cta" onClick={()=>setAdding(true)}><Plus size={18}/>Add customer</button>}
      </div>}
    </header>
    {adding && <AddCustomerModal isOpen onClose={()=>setAdding(false)}/>}
  </>;
}
