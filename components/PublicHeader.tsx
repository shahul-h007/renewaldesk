'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { BrandLogo } from './BrandLogo';

export function PublicHeader() {
  const [open,setOpen]=useState(false);
  const path=usePathname().replace(/\/$/, '') || '/';
  const {user}=useAuth();
  return <header className="rd-public-head" onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
    <BrandLogo href="/" variant="mark" priority size="lg"/>
    <nav data-open={open} id="public-links">
      {Object.entries({'/':'Home','/demo':'Live demo','/demo/smarttags':'SmartTags','/pricing':'Pricing','/privacy':'Privacy','/terms':'Terms'}).map(([href,name])=>
        <Link key={href} href={href} onClick={()=>setOpen(false)} aria-current={path===href?'page':undefined}>{name}</Link>)}
      {!user && <Link className="rd-mobile-login" href="/login">Log in</Link>}
    </nav>
    <div>{!user && <Link className="rd-desktop-login" href="/login">Log in</Link>}
      <Link className="rd-cta" href={user?'/dashboard':'/signup'}>{user?'Dashboard':'Start free'}</Link>
      <button className="rd-icon" aria-controls="public-links" aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
    </div>
  </header>;
}
