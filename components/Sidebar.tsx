'use client';
import { BrandLogo } from './BrandLogo';
import { DeskLinks, DeskAccount } from './DeskNav';
import { GuideButton } from './TutorialCoach';

import { Search } from 'lucide-react';

export function Sidebar({findPage}:{findPage:()=>void}) {
  return <aside className="rd-rail">
    <div className="rd-brand"><BrandLogo variant="mark" size="lg" invertText href="/dashboard" priority/></div>
    <button className="rd-find" onClick={findPage} aria-haspopup="dialog">
      <Search size={17}/> Find a page <kbd aria-hidden="true">Ctrl K</kbd>
    </button>
    <nav aria-label="Workspace navigation">
      <p>Workspace</p>
      <DeskLinks/>
      <p>Manage</p>
      <DeskLinks secondary/>
    </nav>
    <div className="rd-rail-bottom">
      <GuideButton/>
      <DeskAccount/>
    </div>
  </aside>;
}
