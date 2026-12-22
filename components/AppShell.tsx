'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PageFinder } from './PageFinder';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';
import { MobileNav } from './MobileNav';

import { useRenewalDesk } from '@/lib/store';
import { useAuth } from '@/lib/auth-context';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface AppShellProps {
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({ title, subtitle, headerActions, children }: AppShellProps) {
  const { dbError, reloadFromDb } = useRenewalDesk();
  const { user, business, supervisor, isConfigured, isLoading: isAuthLoading, authError, refreshBusinessContext } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const finder = React.useRef<HTMLDialogElement>(null);
  const findPage = () => finder.current?.showModal();

  // Do not let an authenticated cloud user operate against transient/local data
  // when no tenant workspace has been resolved yet.
  useEffect(() => {
    if (isConfigured && !isAuthLoading && user && !business && !authError && pathname !== '/onboarding') {
      router.replace('/onboarding');
    }
  }, [isConfigured, isAuthLoading, user, business, authError, pathname, router]);

  // Keep all operational controls out of reach until the membership is resolved.
  if (isConfigured && (isAuthLoading || !user || !business || authError)) {
    const waiting = isAuthLoading || (user && !authError);
    return <main className="rd-access mx-auto max-w-lg px-5 py-16">
      <h1 className="text-2xl font-bold">RenewalDesk</h1>
      {waiting ? <p role="status" className="mt-4">Opening your workspace…</p>
        : user ? <div className="mt-4 space-y-5">
          <p role="alert">We couldn’t verify access to your workspace. Check your connection and retry.</p>
          <button type="button" className="rd-cta" onClick={()=>void refreshBusinessContext()}>Retry sign-in</button>
        </div> : <div className="mt-4 space-y-5">
          <p>Your session has ended. Log in to continue.</p>
          <Link className="rd-cta" href={'/login?redirectTo='+encodeURIComponent(pathname)}>Log in</Link>
        </div>}
    </main>;
  }

  return (
    <div className="rd-workspace" data-page={pathname.split('/')[1]}>
      <a className="rd-skip" href="#workspace-main">Skip to content</a>
      <PageFinder ref={finder} />
      {/* Desktop & Tablet Sidebar */}
      <Sidebar findPage={findPage} />

      {/* Main Viewport Container */}
      <div className="rd-stage">
        <TopHeader findPage={findPage} title={title} subtitle={subtitle} headerActions={headerActions} />

        {pathname !== '/billing' && supervisor?.businessId && supervisor.businessId === business?.id && (
          <div className="mx-4 sm:mx-8 my-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-950 flex flex-wrap items-center justify-between gap-2">
            <strong>{supervisor.active ? 'Annual test workspace · No charges' : 'Test access ended'}</strong>
            <Link href="/supervisor" className="font-semibold underline underline-offset-2 py-2">Switch workspace</Link>
          </div>
        )}

        {dbError && (
          <div role="alert" className="mx-4 sm:mx-8 mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Connection needs attention</p>
                  <p className="mt-1 text-xs leading-relaxed text-red-800">Please check your network connection and retry.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void reloadFromDb?.()}
                className="inline-flex items-center justify-center gap-1.5 shrink-0 rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 min-h-[44px] min-w-[44px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry sync
              </button>
            </div>
          </div>
        )}

        <main className="rd-main" id="workspace-main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <MobileNav />
    </div>
  );
}
