'use client';
import { BrandLogo } from './BrandLogo';
import { DeskLinks, DeskAccount } from './DeskNav';
import { GuideButton } from './TutorialCoach';

export function Sidebar() {
  return <aside className="rd-rail">
    <div className="rd-brand"><BrandLogo variant="mark" size="lg" href="/dashboard" priority/></div>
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
