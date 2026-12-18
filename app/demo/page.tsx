'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { PublicHeader } from '@/components/PublicHeader';
import { QueueHeader, QueueStats } from '@/components/Queue';
import { GuideButton } from '@/components/TutorialCoach';
import { BrandLogo } from '@/components/BrandLogo';
import {
  Sparkles,
  AlertCircle,
  Clock,
  Calendar,
  CheckCircle2,
  DollarSign,
  Search,
  RotateCcw,
  LogIn,
  UserPlus,
  ArrowRight,
  ShieldAlert,
  MessageSquare,
  Home,
} from 'lucide-react';
import { FollowUpRow } from '@/components/FollowUpRow';
import { WhatsAppModal } from '@/components/WhatsAppModal';
import { CompleteServiceModal } from '@/components/CompleteServiceModal';
import { formatINR } from '@/lib/format';
import { calculateDueStatus, calculateNextDueDate } from '@/lib/due-date-engine';
import { Customer, Asset, ServiceRecord, FollowUpStatus, IntervalUnit, WhatsAppTemplate } from '@/lib/types';
import { DEFAULT_TEMPLATES } from '@/lib/whatsapp';

// Isolated sample dataset for public exploration
const DEMO_BUSINESS = {
  name: 'Kochi Chill AC Care',
  phone: '+91 98460 11223',
  industry: 'Air Conditioning Maintenance',
  city: 'Kochi',
  currency: '₹',
  defaultIntervalMonths: 6,
};

const INITIAL_DEMO_CUSTOMERS: Customer[] = [
  { id: 'c-1', name: 'Mohammed Faisal', phone: '+91 98471 23456', address: 'Edappally, Kochi', locality: 'Edappally', createdAt: '2026-01-10' },
  { id: 'c-2', name: 'Priya Nambiar', phone: '+91 98472 34567', address: 'Kakkanad, Kochi', locality: 'Kakkanad', createdAt: '2026-01-15' },
  { id: 'c-3', name: 'Dr. Thomas Mathew', phone: '+91 98473 45678', address: 'Palarivattom, Kochi', locality: 'Palarivattom', createdAt: '2026-01-20' },
  { id: 'c-4', name: 'Fathima Beevi', phone: '+91 98474 56789', address: 'Panampilly Nagar, Kochi', locality: 'Panampilly Nagar', createdAt: '2026-02-01' },
  { id: 'c-5', name: 'Rajesh Nair', phone: '+91 98475 67890', address: 'Aluva, Kochi', locality: 'Aluva', createdAt: '2026-02-10' },
  { id: 'c-6', name: 'Anjali Menon', phone: '+91 98476 78901', address: 'Vyttila, Kochi', locality: 'Vyttila', createdAt: '2026-02-15' },
  { id: 'c-7', name: 'George Varghese', phone: '+91 98477 89012', address: 'Ravipuram, Kochi', locality: 'Ravipuram', createdAt: '2026-02-20' },
  { id: 'c-8', name: 'Deepa Suresh', phone: '+91 98478 90123', address: 'Thripunithura, Kochi', locality: 'Thripunithura', createdAt: '2026-03-01' },
];

const INITIAL_DEMO_ASSETS: Asset[] = [
  { id: 'a-1', customerId: 'c-1', name: 'Daikin Inverter Split AC', capacity: '1.5 Ton', location: 'Living Room', model: 'FTKF50TV16U' },
  { id: 'a-2', customerId: 'c-2', name: 'Voltas Window AC', capacity: '1.0 Ton', location: 'Bedroom 1', model: '122 LZD' },
  { id: 'a-3', customerId: 'c-3', name: 'Mitsubishi Heavy Industries 5-Star Split AC', capacity: '2.0 Ton', location: 'Consultation Room', model: 'SRK20CRS-S6' },
  { id: 'a-4', customerId: 'c-4', name: 'Panasonic Twin Cool Split AC', capacity: '1.5 Ton', location: 'Master Bedroom', model: 'CS-KU18WKYXF' },
  { id: 'a-5', customerId: 'c-5', name: 'LG Dual Inverter Split AC', capacity: '1.5 Ton', location: 'Dining Area', model: 'RS-Q19ENZE' },
  { id: 'a-6', customerId: 'c-6', name: 'Carrier Split AC', capacity: '1.5 Ton', location: 'Home Office', model: 'CAI18ER3R30F0' },
  { id: 'a-7', customerId: 'c-7', name: 'Blue Star Inverter Split AC', capacity: '2.0 Ton', location: 'Conference Room', model: 'IC524DATU' },
  { id: 'a-8', customerId: 'c-8', name: 'Hitachi Shizen Split AC', capacity: '1.5 Ton', location: 'Drawing Room', model: 'RAU518HTE' },
];

function generateDemoServices(): ServiceRecord[] {
  const today = new Date();
  const formatYMD = (d: Date) => d.toISOString().split('T')[0];
  const daysAgo = (n: number) => {
    const d = new Date();
    d.setDate(today.getDate() - n);
    return formatYMD(d);
  };
  const daysFromNow = (n: number) => {
    const d = new Date();
    d.setDate(today.getDate() + n);
    return formatYMD(d);
  };
  const monthsAgo = (m: number) => {
    const d = new Date();
    d.setMonth(today.getMonth() - m);
    return formatYMD(d);
  };

  const raw = [
    { id: 's-1', customerId: 'c-1', assetId: 'a-1', serviceName: 'AC Periodic General Service', lastServiceDate: monthsAgo(6), nextDueDate: daysAgo(5), intervalMonths: 6, serviceAmount: 1200, followUpStatus: 'NOT_CONTACTED' as FollowUpStatus, notes: 'Filter cleaning + drainage flush' },
    { id: 's-2', customerId: 'c-2', assetId: 'a-2', serviceName: 'AC Periodic General Service', lastServiceDate: monthsAgo(6), nextDueDate: formatYMD(today), intervalMonths: 6, serviceAmount: 1200, followUpStatus: 'NOT_CONTACTED' as FollowUpStatus, notes: 'Condenser coil inspection' },
    { id: 's-3', customerId: 'c-3', assetId: 'a-3', serviceName: 'Deep Jet Chemical Foam Wash', lastServiceDate: monthsAgo(12), nextDueDate: daysFromNow(3), intervalMonths: 12, serviceAmount: 1800, followUpStatus: 'NOT_CONTACTED' as FollowUpStatus, notes: 'High cooling load room' },
    { id: 's-4', customerId: 'c-4', assetId: 'a-4', serviceName: 'AC Periodic General Service', lastServiceDate: monthsAgo(6), nextDueDate: daysFromNow(5), intervalMonths: 6, serviceAmount: 1200, followUpStatus: 'NOT_CONTACTED' as FollowUpStatus, notes: 'Window unit bracket check' },
    { id: 's-5', customerId: 'c-5', assetId: 'a-5', serviceName: 'AC Periodic General Service', lastServiceDate: monthsAgo(6), nextDueDate: daysAgo(12), intervalMonths: 6, serviceAmount: 1400, followUpStatus: 'NOT_CONTACTED' as FollowUpStatus, notes: 'Cooling slightly reduced' },
    { id: 's-6', customerId: 'c-6', assetId: 'a-6', serviceName: 'Deep Jet Chemical Foam Wash', lastServiceDate: monthsAgo(12), nextDueDate: daysAgo(2), intervalMonths: 12, serviceAmount: 1800, followUpStatus: 'CONTACTED' as FollowUpStatus, lastContactedAt: daysAgo(1), notes: 'WhatsApp sent yesterday, waiting for reply' },
    { id: 's-7', customerId: 'c-7', assetId: 'a-7', serviceName: 'AC Periodic General Service', lastServiceDate: monthsAgo(6), nextDueDate: daysAgo(1), intervalMonths: 6, serviceAmount: 2000, followUpStatus: 'BOOKED' as FollowUpStatus, bookingDate: daysFromNow(1), notes: 'Customer booked for tomorrow 11 AM' },
    { id: 's-8', customerId: 'c-8', assetId: 'a-8', serviceName: 'AC Periodic General Service', lastServiceDate: daysAgo(7), nextDueDate: daysFromNow(173), intervalMonths: 6, serviceAmount: 1200, followUpStatus: 'COMPLETED' as FollowUpStatus, completedDate: daysAgo(7), notes: 'Payment ₹1,200 collected via UPI' },
  ];

  return raw.map(s => ({
    ...s,
    urgency: calculateDueStatus(s.nextDueDate).urgency,
  }));
}

export default function DemoPage() {
  const {user} = useAuth();
  const [customers] = useState<Customer[]>(INITIAL_DEMO_CUSTOMERS);
  const [assets] = useState<Asset[]>(INITIAL_DEMO_ASSETS);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  React.useEffect(() => { setServices(generateDemoServices()); }, []);
  const [activeTab, setActiveTab] = useState<'ALL' | 'OVERDUE' | 'TODAY' | 'WEEK' | 'COMPLETED'>('OVERDUE');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [whatsappModalState, setWhatsappModalState] = useState<{
    isOpen: boolean;
    customer?: Customer;
    asset?: Asset;
    service?: ServiceRecord;
  }>({ isOpen: false });

  const [completeModalState, setCompleteModalState] = useState<{
    isOpen: boolean;
    service?: ServiceRecord;
    customer?: Customer;
  }>({ isOpen: false });

  const resetDemoState = () => {
    setServices(generateDemoServices());
    setSearchQuery('');
    setActiveTab('OVERDUE');
    setWhatsappModalState({isOpen:false});
    setCompleteModalState({isOpen:false});
  };

  const handleUpdateStatus = (serviceId: string, status: FollowUpStatus) => {
    setServices(prev =>
      prev.map(s => (s.id === serviceId ? { ...s, followUpStatus: status, lastContactedAt: new Date().toISOString() } : s))
    );
  };

  const handleCompleteService = (
    serviceId: string,
    completedDate: string,
    amount: number,
    intervalValue: number,
    intervalUnit: IntervalUnit
  ) => {
    const todayStr = completedDate || new Date().toISOString().split('T')[0];
    const s = services.find(item => item.id === serviceId);
    if (!s) return;

    const nextDue = calculateNextDueDate(todayStr, intervalValue || s.intervalMonths || 6, intervalUnit || 'MONTHS');

    setServices(prev =>
      prev.map(item =>
        item.id === serviceId
          ? {
              ...item,
              followUpStatus: 'COMPLETED' as FollowUpStatus,
              completedDate: todayStr,
              lastServiceDate: todayStr,
              nextDueDate: nextDue,
              urgency: calculateDueStatus(nextDue).urgency,
              serviceAmount: amount !== undefined ? amount : item.serviceAmount,
            }
          : item
      )
    );
  };

  // Metrics
  const overdueServices = services.filter(s => s.urgency === 'OVERDUE' && s.followUpStatus !== 'COMPLETED');
  const todayServices = services.filter(s => s.urgency === 'DUE_TODAY' && s.followUpStatus !== 'COMPLETED');
  const weekServices = services.filter(s => s.urgency === 'DUE_THIS_WEEK' && s.followUpStatus !== 'COMPLETED');
  const completedServices = services.filter(s => s.followUpStatus === 'COMPLETED');

  const recoveredRevenue = completedServices.reduce((sum, s) => sum + (s.serviceAmount || 0), 0);


  // Filter queue
  let filtered = services.filter(s => {
    if (activeTab === 'OVERDUE') return s.urgency === 'OVERDUE' && s.followUpStatus !== 'COMPLETED';
    if (activeTab === 'TODAY') return s.urgency === 'DUE_TODAY' && s.followUpStatus !== 'COMPLETED';
    if (activeTab === 'WEEK') return s.urgency === 'DUE_THIS_WEEK' && s.followUpStatus !== 'COMPLETED';
    if (activeTab === 'COMPLETED') return s.followUpStatus === 'COMPLETED';
    return s.followUpStatus !== 'COMPLETED';
  });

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

  filtered.sort((a, b) => {
    if (a.urgency === 'OVERDUE' && b.urgency !== 'OVERDUE') return -1;
    if (b.urgency === 'OVERDUE' && a.urgency !== 'OVERDUE') return 1;
    return a.nextDueDate.localeCompare(b.nextDueDate);
  });

  return (
    <div className="rd-public rd-demo">
      <PublicHeader/>
      <main className="rd-main">
        <div className="rd-heading">
          <div><h1>Try the follow-up queue</h1><p>Kochi Chill AC Care · Sample data only. No messages will be sent.</p></div>
          <div className="rd-actions">
            <button className="rd-quiet" onClick={resetDemoState}><RotateCcw size={16}/>Reset demo</button>
            <GuideButton/>
          </div>
        </div>
        <Link href="/demo/smarttags" className="rd-guide-link mb-4">Try a SmartTag request <ArrowRight size={16}/></Link>
        <nav className="rd-demo-access" aria-label="Real workspace">
          <span>{user?'Your business records are in your workspace.':'Already have a business account?'}</span>
          <Link href="/dashboard" prefetch={false}>{user?'Open my dashboard':'Log in to my workspace'} <ArrowRight size={16}/></Link>
        </nav>
        <QueueStats active={activeTab} onChange={setActiveTab} counts={[overdueServices.length,todayServices.length,weekServices.length,completedServices.length]} amount={recoveredRevenue}/>
        <div className="rd-queue">
          <QueueHeader active={activeTab} count={filtered.length} search={searchQuery} setSearch={setSearchQuery} all={()=>setActiveTab('ALL')}/>
          {filtered.length === 0 ? (
            <div className="p-12 text-center text-slate-400 space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No customers in this queue</p>
              <p className="text-xs">{searchQuery ? 'Try another name or clear the search.' : 'Select another list to see more visits.'}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map(service => {
                const customer = customers.find(c => c.id === service.customerId);
                const asset = assets.find(a => a.id === service.assetId);
                if (!customer) return null;

                return (
                  <div key={service.id} className="min-w-0">
                    <FollowUpRow sample
                      service={service}
                      customer={customer}
                      asset={asset}
                      onUpdateStatus={status => handleUpdateStatus(service.id, status)}
                      onOpenWhatsApp={() =>
                        setWhatsappModalState({
                          isOpen: true,
                          customer,
                          asset,
                          service,
                        })
                      }
                      onOpenComplete={() =>
                        setCompleteModalState({
                          isOpen: true,
                          service,
                          customer,
                        })
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Interactive WhatsApp Modal in Demo */}
      <WhatsAppModal
        sample={{business:DEMO_BUSINESS, templates:DEFAULT_TEMPLATES,contacted:()=>{if(whatsappModalState.service) handleUpdateStatus(whatsappModalState.service.id,"CONTACTED")}}}
        isOpen={whatsappModalState.isOpen}
        onClose={() => setWhatsappModalState({ isOpen: false })}
        customer={whatsappModalState.customer}
        asset={whatsappModalState.asset}
        service={whatsappModalState.service}
      />

      {/* Interactive Complete Service Modal in Demo */}
      {completeModalState.isOpen && completeModalState.service && (
        <CompleteServiceModal
          isOpen={completeModalState.isOpen}
          onClose={() => setCompleteModalState({ isOpen: false })}
          service={completeModalState.service}
          customer={completeModalState.customer}
          onComplete={handleCompleteService}
        />
      )}
    </div>
  );
}
