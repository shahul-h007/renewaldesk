'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { initial, practiceKey, restore, Practice } from '@/lib/practice';

interface Guide {
  state: Practice;
  open: boolean;
  available: boolean;
  persistent: boolean;
  start: (restart?: boolean) => void;
  close: () => void;
  update: (value: Practice) => void;
}
const TutorialContext = createContext<Guide | null>(null);

export function TutorialProvider({ children }: { children: ReactNode }) {
  const { user, business, isConfigured } = useAuth();
  const path = usePathname().replace(/\/$/, '') || '/';
  const key = path === '/demo' || !isConfigured
    ? practiceKey('demo', path === '/demo' ? 'public' : 'local')
    : user && business ? practiceKey(user.id, business.id) : '';
  const [session,setSession] = useState({ key: '', state: initial, persistent: true });
  const [route,setRoute] = useState('');
  useEffect(() => {
    setRoute('');
    if (!key) return;
    try { setSession({key, state: restore(localStorage.getItem(key)), persistent: true}); }
    catch { setSession({key, state: initial, persistent: false}); }
  }, [key]);
  useEffect(() => { setRoute(''); }, [path]);
  const available = Boolean(key && session.key === key);
  const state = available ? session.state : initial;

  function update(value: Practice) {
    if (!available) return;
    let persistent = true;
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { persistent = false; }
    setSession({key, state: value, persistent});
  }
  function start(restart=false) {
    if (!available) return;
    update({...((restart || state.finished) ? initial : state), started:true, dismissed:false});
    setRoute(path);
  }
  return <TutorialContext.Provider value={{ state, open: available && route === path, available,
    persistent: session.persistent, update, start, close: () => setRoute('') }}>
    {children}
  </TutorialContext.Provider>;
}

export function useTutorial() {
  const ctx = useContext(TutorialContext);
  if (!ctx) throw new Error('Missing TutorialProvider');
  return ctx;
}
