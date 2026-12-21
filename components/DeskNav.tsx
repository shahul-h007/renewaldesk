'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, BarChart2, Settings, Wrench, MessagesSquare, CreditCard, Upload, ScanLine, ShieldCheck, Headphones, LockKeyhole, LogOut, LogIn } from 'lucide-react';
import { useRenewalDesk } from '@/lib/store';
import { useAuth } from '@/lib/auth-context';

export const primary = [
  ['Today','/dashboard',LayoutDashboard], ['Customers','/customers',Users],
  ['Results','/results',BarChart2], ['Settings','/settings',Settings],
] as const;
export const tools = [
  ['SmartTags','/smarttags',ScanLine],
  ['Services','/services',Wrench], ['Templates','/templates',MessagesSquare],
  ['Import CSV','/import',Upload], ['Billing','/billing',CreditCard],
] as const;

export function DeskLinks({secondary=false, close}:{secondary?:boolean;close?:()=>void}) {
  const path = usePathname().replace(/\/$/, '') || '/';
  const {services} = useRenewalDesk();
  const {supervisor, business, opsOwner, packPilot} = useAuth();
  const showTags=packPilot || (supervisor?.active && supervisor.businessId===business?.id);
  const due = services.filter(s=>s.followUpStatus !== 'COMPLETED' && ['DUE_TODAY','OVERDUE'].includes(s.urgency)).length;
  return <>
    {secondary && opsOwner && <a href="/admin" onClick={close}><LockKeyhole size={20}/><span>Admin</span></a>}
    {secondary && business && business.role!=='staff' && <Link href="/support" onClick={close} aria-current={path==='/support'?'page':undefined}><Headphones size={20}/><span>Help & support</span></Link>}
    {secondary && supervisor && <Link href="/supervisor" onClick={close} aria-current={path==='/supervisor'?'page':undefined}>
      <ShieldCheck size={20}/><span>Supervisor</span></Link>}
    {(secondary ? tools.filter(([,href])=>href!=='/smarttags'||showTags) : primary).map(([label,href,Icon]) =>
    <Link href={href} key={href} aria-current={path===href?'page':undefined} onClick={close} title={label}>
      <Icon size={20}/><span>{label}</span>
      {href==='/dashboard' && due>0 && <b aria-label={due+' need attention'}>{due>99?'99+':due}</b>}
    </Link>)}</>;
}

export function DeskAccount(){
  const {business} = useRenewalDesk();
  const {user,signOut} = useAuth();
  const name=business.name || 'My workspace';
  return <div className="rd-account">
    <span aria-hidden="true">{name.slice(0,1).toUpperCase()}</span>
    <div><b title={name}>{name}</b><small>{user?.email || 'Sample workspace'}</small></div>
    {user ? <button type="button" className="rd-icon" onClick={()=>void signOut()} aria-label="Sign out" title="Sign out"><LogOut size={18}/></button>
          : <Link className="rd-icon" href="/login" aria-label="Log in"><LogIn size={18}/></Link>}
  </div>;
}
