'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRenewalDesk } from '@/lib/store';
import { useAuth } from '@/lib/auth-context';
import { AppShell } from '@/components/AppShell';
import { FollowUpRow } from '@/components/FollowUpRow';
import { AddCustomerModal } from '@/components/AddCustomerModal';
import { TrialBanner } from '@/components/TrialBanner';
import { GuideInvite } from '@/components/TutorialCoach';
import { QueueHeader, QueueStats, QueueTab, queueNames } from '@/components/Queue';
import { EmptyState } from '@/components/ui/EmptyState';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import {
  AlertCircle,
  Clock,
  Calendar,
  CheckCircle2,
  Upload,
  Search,
  Sparkles,
  RefreshCw,
  Users,
  Plus,
  MessageSquare,
  ArrowRight,
} from 'lucide-react';
import { formatINR } from '@/lib/format';
import { calculateResultsAnalytics } from '@/lib/analytics-utils';
import { formatReadableDate } from '@/lib/due-date-engine';
import { CustomerDetailsModal } from '@/components/CustomerDetailsModal';

type TabKey = QueueTab;

export default function DashboardPage() {
  const router = useRouter();
  const { services: schedules, serviceHistory, customers, assets, business, isLoaded } = useRenewalDesk();
  const { user, business: authBiz, isConfigured, isLoading: isAuthLoading, authError } = useAuth();
  const [selectedTab, setActiveTab] = useState<TabKey | null>(null);
  const [selectedId,setSelectedId] = useState<string | null>(null);
  const selected = customers.find(c=>c.id===selectedId) ?? null;
  const byCustomer = new Map(customers.map(c=>[c.id,c]));
  const services = schedules.filter(s=>byCustomer.has(s.customerId));
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [billingUsage, setBillingUsage] = useState<any>(null);

  const fetchUsage = React.useCallback(() => {
    if (!authBiz?.id) return;
    fetch(`/api/billing/usage?businessId=${authBiz.id}`)
      .then((res) => res.json())
      .then((data) => {
        if (!data.error) {
          setBillingUsage(data);
        }
      })
      .catch((err) => console.warn('Could not load billing usage on dashboard:', err));
  }, [authBiz?.id]);

  useEffect(() => {
    fetchUsage();
  }, [fetchUsage]);

  // Metrics
  const overdueServices = services.filter(s => s.urgency === 'OVERDUE' && s.followUpStatus !== 'COMPLETED');
  const todayServices = services.filter(s => s.urgency === 'DUE_TODAY' && s.followUpStatus !== 'COMPLETED');
  const weekServices = services.filter(s => s.urgency === 'DUE_THIS_WEEK' && s.followUpStatus !== 'COMPLETED');
  const activeTab = selectedTab ?? (overdueServices.length ? 'OVERDUE' : todayServices.length ? 'TODAY' : weekServices.length ? 'WEEK' : 'ALL');
  // Completed visits are immutable history. The schedule now represents a different visit.
  const {completedRecordsInPeriod: completedServices,confirmedRevenue: recoveredRevenue} =
    calculateResultsAnalytics({customers, services, serviceHistory, period:'ALL_TIME'});
  const query = searchQuery.trim().toLowerCase();
  const history = completedServices.filter(record=>{
    const c = byCustomer.get(record.customerId);
    return !query || [c?.name,c?.phone,c?.locality,c?.address,c?.city,record.serviceName]
      .some(value=>value?.toLowerCase().includes(query));
  }).sort((a,b)=>b.serviceDate.localeCompare(a.serviceDate));
  const potentialRecoverableRevenue = [...overdueServices, ...todayServices, ...weekServices].reduce(
    (sum, s) => sum + (s.serviceAmount || 0), 0
  );

  // Filtered queue by active tab
  let filtered = services.filter(s => {
    if (activeTab === 'OVERDUE') return s.urgency === 'OVERDUE' && s.followUpStatus !== 'COMPLETED';
    if (activeTab === 'TODAY') return s.urgency === 'DUE_TODAY' && s.followUpStatus !== 'COMPLETED';
    if (activeTab === 'WEEK') return s.urgency === 'DUE_THIS_WEEK' && s.followUpStatus !== 'COMPLETED';
    if (activeTab === 'COMPLETED') return false;
    return s.followUpStatus !== 'COMPLETED';
  });

  // Search filter
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter(s => {
      const c = customers.find(cust => cust.id === s.customerId);
      const a = assets.find(ast => ast.id === s.assetId);
      return (
        c?.name.toLowerCase().includes(q) ||
        c?.phone.includes(q) ||
        c?.locality?.toLowerCase().includes(q) ||
        c?.city?.toLowerCase().includes(q) ||
        c?.address?.toLowerCase().includes(q) ||
        c?.landmark?.toLowerCase().includes(q) ||
        a?.name.toLowerCase().includes(q)
      );
    });
  }

  // Sort: Overdue first, then Due Today, then chronological
  filtered.sort((a, b) => {
    if (a.urgency === 'OVERDUE' && b.urgency !== 'OVERDUE') return -1;
    if (b.urgency === 'OVERDUE' && a.urgency !== 'OVERDUE') return 1;
    return a.nextDueDate.localeCompare(b.nextDueDate);
  });

  const isCloudLoading = isConfigured && (isAuthLoading || !isLoaded);

  if (isCloudLoading) {
    return (
      <AppShell
        title="Today’s follow-ups"
        subtitle="Track upcoming service cycles and send 1-click WhatsApp reminders."
      >
        <DashboardSkeleton />
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Today’s follow-ups"
      subtitle="Choose a list to review upcoming visits and follow up on WhatsApp."
    >
      <div className="space-y-4 sm:space-y-6">
        <GuideInvite/>
        {/* 14-Day Free Trial Banner */}
        {billingUsage?.trial && (
          <TrialBanner
            businessId={authBiz?.id}
            isOwner={billingUsage.role === 'owner'}
            trial={billingUsage.trial}
            activeCount={billingUsage.usage?.activeCount ?? customers.length}
            maxCapacity={billingUsage.usage?.maxCapacity ?? 25}
            onTrialStarted={() => fetchUsage()}
          />
        )}

        <QueueStats active={activeTab} onChange={setActiveTab} currency={business.currency}
          counts={[overdueServices.length,todayServices.length,weekServices.length,completedServices.length]} amount={recoveredRevenue}/>
        <div className="rd-queue">
          <QueueHeader history={activeTab==='COMPLETED'} active={activeTab} count={activeTab==='COMPLETED'?history.length:filtered.length} search={searchQuery} setSearch={setSearchQuery} all={()=>setActiveTab('ALL')}/>
          {/* List Content */}
          <div className="divide-y divide-gray-100">
            {activeTab==='COMPLETED' ? <>
              <div className="rd-history-total">
                <span>Completed visits · All time</span>
                <Link href="/results">View results →</Link>
              </div>
              {history.map(record=>{
                const customer=byCustomer.get(record.customerId);
                return <div className="rd-history-line" key={record.id}>
                  <div>{customer ? <button type="button" onClick={()=>setSelectedId(customer.id)}>{customer.name}</button> : <b>Archived customer</b>}
                    <p>{record.serviceName}</p></div>
                  <time dateTime={record.serviceDate}>{formatReadableDate(record.serviceDate)}</time>
                  <b>{business.currency}{formatINR(Number(record.feeCharged))}</b>
                </div>;
              })}
              {!history.length && <p className="p-6">{query?'No matching visits.':'No completed visits yet.'}</p>}
            </> : filtered.length > 0 ? (
              filtered.map((service) => {
                const customer = customers.find(c => c.id === service.customerId);
                const asset = assets.find(a => a.id === service.assetId);
                return (
                  <FollowUpRow
                    key={service.id}
                    service={service}
                    customer={customer}
                    asset={asset}
                  />
                );
              })
            ) : customers.length === 0 ? (
              /* First-Run Empty State */
              <div className="p-6 sm:p-12">
                <EmptyState
                  icon={Users}
                  title="Add your first customer"
                  description="Add your first customer or import your customer list via CSV to automatically track recurring maintenance dates and send WhatsApp reminders."
                  primaryAction={{
                    label: 'Add customer',
                    onClick: () => setShowAddModal(true),
                    icon: Plus,
                  }}
                  secondaryAction={{
                    label: 'Import from CSV',
                    onClick: () => router.push('/import'),
                    icon: Upload,
                  }}
                  tip="You can practice first using the tutorial."
                />
              </div>
            ) : (
              /* Tab Caught-Up Empty State */
              <div className="p-6 sm:p-12">
                <EmptyState
                  icon={CheckCircle2}
                  title={searchQuery ? 'No matching customers found' : "No visits in this list"}
                  description={
                    searchQuery
                      ? 'Try searching with a different name, phone number, or locality.'
                      : `Your ${queueNames[activeTab].toLowerCase()} list is empty.`
                  }
                  secondaryAction={
                    searchQuery
                      ? {
                          label: 'Clear search',
                          onClick: () => setSearchQuery(''),
                        }
                      : activeTab !== 'OVERDUE' && overdueServices.length > 0
                      ? {
                          label: `View Overdue (${overdueServices.length})`,
                          onClick: () => setActiveTab('OVERDUE'),
                          icon: AlertCircle,
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>

        {/* Opportunity Banner */}
        {potentialRecoverableRevenue > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Sparkles className="w-4 h-4 text-yellow-300" />
                <h3 className="text-sm font-bold">Estimated value of pending visits</h3>
              </div>
              <p className="text-xs text-blue-200">
                <span suppressHydrationWarning className="font-bold text-white">{business.currency}{formatINR(potentialRecoverableRevenue)}</span> in overdue and upcoming work.
              </p>
            </div>
            <Link
              href="/results"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-white text-blue-900 hover:bg-blue-50 transition-colors shadow-xs shrink-0"
            >
              <span>View results</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}
      </div>

      <CustomerDetailsModal key={selectedId} customer={selected} isOpen={!!selected} onClose={()=>setSelectedId(null)}/>
      <AddCustomerModal
        isOpen={showAddModal}
        onClose={() => {
          setShowAddModal(false);
        }}
      />
    </AppShell>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-2xl bg-white border border-gray-200 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-3 w-16 bg-gray-200 rounded" />
              <div className="w-8 h-8 rounded-lg bg-gray-100" />
            </div>
            <div className="h-8 w-14 bg-gray-200 rounded" />
            <div className="h-2.5 w-32 bg-gray-100 rounded" />
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden p-6 space-y-4">
        <div className="h-10 w-full bg-gray-100 rounded-xl" />
        <div className="space-y-3 pt-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-16 bg-gray-50 rounded-xl border border-gray-100" />
          ))}
        </div>
      </div>
    </div>
  );
}
