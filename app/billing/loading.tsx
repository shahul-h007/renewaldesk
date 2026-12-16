import { AppShell } from '@/components/AppShell';

export default function LoadingBilling() {
  return (
    <AppShell title="Billing">
      <div className="bg-white border rounded-2xl p-6 animate-pulse min-h-36" role="status">Opening billing…</div>
    </AppShell>
  );
}
