'use client';
import { usePathname } from 'next/navigation';
import { AuthProvider } from '@/lib/auth-context';
import { RenewalDeskProvider } from '@/lib/store';
import { ToastProvider } from '@/components/ui/Toast';
import { TutorialProvider } from '@/components/TutorialContext';
import { TutorialCoach } from '@/components/TutorialCoach';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { Analytics } from '@vercel/analytics/next';

export default function Providers({ children }: { children: React.ReactNode }) {
  // Public sticker visits must not load shop sessions, tutorials or third-party analytics.
  const path = usePathname();
  if (path.startsWith('/t/') || path === '/admin' || path.startsWith('/admin/')) return <>{children}</>;
  return (
    <>
      <AuthProvider>
        <RenewalDeskProvider>
          <ToastProvider>
            <TutorialProvider>
              {children}
              <TutorialCoach />
            </TutorialProvider>
          </ToastProvider>
        </RenewalDeskProvider>
      </AuthProvider>
      {path !== '/support' && <><SpeedInsights /><Analytics /></>}
    </>
  );
}
