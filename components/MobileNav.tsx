'use client';
import { useRef } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, X, GraduationCap } from 'lucide-react';
import { DeskAccount, DeskLinks, useDeskDestinations } from './DeskNav';
import { useTutorial } from './TutorialContext';

export function MobileNav() {
  const ref = useRef<HTMLDialogElement>(null);
  const path = usePathname().replace(/\/$/, '') || '/';
  const {manage} = useDeskDestinations();
  const guide = useTutorial();
  const close = () => ref.current?.close();
  return <>
    <nav className="rd-dock" aria-label="Mobile navigation">
      <DeskLinks/>
      <button onClick={()=>ref.current?.showModal()} aria-haspopup="dialog" aria-current={manage.some(([,href])=>href===path)?'true':undefined}>
        <Menu size={20}/>More
      </button>
    </nav>
    <dialog ref={ref} aria-label="Workspace tools" className="rd-more" onClick={e=>{if(e.target===e.currentTarget) close()}}>
      <div>
        <header><b>Workspace tools</b><button onClick={close} className="rd-icon" aria-label="Close menu"><X/></button></header>
        <nav><DeskLinks secondary close={close}/></nav>
        <button className="rd-guide-link" disabled={!guide.available} onClick={()=>{close();guide.start()}}>
          <GraduationCap size={19}/> {guide.state.started&&!guide.state.finished?'Resume tutorial':'Practice tutorial'}
        </button>
        <DeskAccount/>
      </div>
    </dialog>
  </>;
}
